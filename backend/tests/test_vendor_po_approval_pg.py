"""A vendor PO through the business admin, against a real Postgres (schema.sql loaded):
approve, send back, roll back and change vendor, and what the portal shows meanwhile.

Skipped unless MATRIX_TEST_PG_URL is set; tests/test_nso_capture_pg.py has the
setup. Never point it at a shared or production database.
"""
from __future__ import annotations

import uuid
from datetime import date, timedelta
from pathlib import Path

import pytest
from fastapi import HTTPException
from sqlalchemy import text

from app.main import _parse_sql_statements
from app.services import auth_repo
from app.services import vendor_project_service as projects
from tests.test_vendor_allocation_pg import _actor, _person, _site, _sites_of
from tests.test_vendor_fitout_v2_pg import PG_URL, _world, engine, maker  # noqa: F401 (fixtures)

pytestmark = pytest.mark.skipif(not PG_URL, reason="MATRIX_TEST_PG_URL not set")
MIGRATION = Path(__file__).resolve().parents[1] / "database/migrations/20261216_vendor_po_approval.sql"


async def _setup(s, w):
    """A business admin, a second vendor, and the two vendor owners' portal sessions."""
    tid, one, two = w["tid"], uuid.UUID(w["vid"]), uuid.uuid4()
    await s.execute(text("insert into vendors (id, tenant_id, name) values (:v, :t, 'Acme')"), {"v": two, "t": tid})
    owners = [_actor(await _person(s, tid, "vendor", vendor=v, vendor_role="owner"), "vendor", vendor_role="owner", vendor_id=str(v))
              for v in (one, two)]
    return _actor(await _person(s, tid, "business_admin", module=None), "business_admin"), str(two), *owners


async def _refused(call, code):
    with pytest.raises(HTTPException) as e:
        await call
    assert e.value.status_code == code


async def _project_start(s, w):
    return (await s.execute(text("select initialization_date from project_reviews where site_id = :s"), {"s": w["sid"]})).scalar()


async def _allocate(s, w, actor):
    made = await projects.create_project(s, tenant_id=w["tid"], actor=actor, body={"vendor_id": w["vid"], "site_id": str(w["sid"])})
    return await projects.project_detail_admin(s, w["tid"], made["id"])


async def test_the_vendor_sees_a_po_only_once_it_is_approved(engine, maker):  # noqa: F811
    w = await _world(engine)
    async with maker() as s:
        admin, _, shreeji, _ = await _setup(s, w)
        at = {"tenant_id": w["tid"], "actor": admin}
        made = await _allocate(s, w, w["sup"])
        assert (made["status"], made["schedule_status"], made["requested_by"]) == ("pending", "approval", "Asha")
        assert [p["id"] for p in await projects.waiting_pos(s, w["tid"])] == [made["id"]]
        assert await _sites_of(s, w, shreeji) == set()
        await _refused(projects.vendor_project_detail(s, tenant_id=w["tid"], user=shreeji, project_id=made["id"]), 404)
        await _refused(projects.accept_po(s, tenant_id=w["tid"], actor=shreeji, project_id=made["id"]), 404)
        await _refused(_allocate(s, w, w["sup"]), 409)              # one PO at a time

        # Sent back: gone from the queue, the reason on record, the site free again.
        await _refused(projects.close_po(s, **at, project_id=made["id"], reason="  "), 422)
        back = await projects.close_po(s, **at, project_id=made["id"], reason="Use Acme here")
        assert (back["schedule_status"], back["closed_note"]) == ("sent_back", "Use Acme here") and back["closed_by"].startswith("business_admin")
        assert await projects.waiting_pos(s, w["tid"]) == []
        await _refused(projects.approve_po(s, **at, project_id=made["id"]), 409)

        again = await _allocate(s, w, w["sup"])
        await s.execute(text("update vendor_projects set po_date = po_date - 6 where id = :p"), {"p": uuid.UUID(again["id"])})
        await s.execute(text("update vendors set status = 'suspended' where id = :v"), {"v": uuid.UUID(w["vid"])})
        await _refused(projects.approve_po(s, **at, project_id=again["id"]), 422)
        await s.execute(text("update vendors set status = 'active' where id = :v"), {"v": uuid.UUID(w["vid"])})
        ok = await projects.approve_po(s, **at, project_id=again["id"])
        assert (ok["status"], ok["schedule_status"], ok["po_date"]) == ("active", "po", date.today())
        assert await _sites_of(s, w, shreeji) == {"Indiranagar"}
        await _refused(projects.approve_po(s, **at, project_id=again["id"]), 409)
        assert (await projects.accept_po(s, tenant_id=w["tid"], actor=shreeji, project_id=again["id"]))["accepted_at"]
        await s.rollback()


async def test_changing_the_vendor_hides_the_old_ones_work_from_the_new(engine, maker):  # noqa: F811
    w = await _world(engine)
    async with maker() as s:
        admin, acme_id, shreeji, acme = await _setup(s, w)
        at = {"tenant_id": w["tid"], "actor": admin}
        made = await _allocate(s, w, admin)
        assert made["status"] == "active"                           # their own needs no second approval
        execu = await _person(s, w["tid"], "executive")
        ravi = await _person(s, w["tid"], "vendor", vendor=uuid.UUID(w["vid"]), vendor_role="site_supervisor")
        await s.execute(text("insert into vendor_project_members (project_id, user_id, tenant_id) values (:p, :a, :t), (:p, :b, :t)"),
                        {"p": uuid.UUID(made["id"]), "a": execu, "b": ravi, "t": w["tid"]})
        await _refused(projects.change_vendor(s, **at, project_id=made["id"], body={"vendor_id": w["vid"]}), 422)

        # Nothing reported yet: the project start date follows the new one.
        later = w["start"] + timedelta(days=2)
        moved = await projects.change_vendor(s, **at, project_id=made["id"], body={"vendor_id": acme_id, "start_date": later.isoformat()})
        assert (moved["vendor_name"], moved["start_date"], moved["status"], moved["accepted_at"]) == ("Acme", later, "active", None)
        assert [p["id"] for p in moved["people"]] == [str(execu)]   # Blue Tokai's person stays, the old vendor's does not
        assert await _project_start(s, w) == later
        assert await _sites_of(s, w, acme) == {"Indiranagar"} and await _sites_of(s, w, shreeji) == set()
        old = await projects.project_detail_admin(s, w["tid"], made["id"])
        assert (old["status"], old["closed_note"], old["people"]) == ("cancelled", "Moved to Acme.", [])

        # Work reported: the project did start, so only the new vendor's date moves.
        await projects.accept_po(s, tenant_id=w["tid"], actor=acme, project_id=moved["id"])
        portal = _actor(execu, "vendor", vendor_role="client_staff", vendor_id=None)
        await projects.submit_today(s, tenant_id=w["tid"], actor=portal, project_id=moved["id"], body={})
        today = date.today()
        back = await projects.change_vendor(s, **at, project_id=moved["id"],
                                            body={"vendor_id": w["vid"], "start_date": today.isoformat(), "reason": "Too slow"})
        assert back["start_date"] == today and await _project_start(s, w) == later
        assert back["updates"] == [] and back["initiation_history"] == []
        await projects.change_start_date(s, tenant_id=w["tid"], actor=w["sup"], project_id=back["id"], start_date=today + timedelta(days=3))
        assert await _project_start(s, w) == later

        # Rolled back: nobody's site any more, and the site can be allocated again.
        who = {"user_id": execu, "tenant_id": w["tid"], "role": "executive"}
        assert await auth_repo.get_portal_link(s, **who)
        gone = await projects.close_po(s, **at, project_id=back["id"], reason="Lease fell through")
        assert (gone["schedule_status"], gone["closed_note"]) == ("cancelled", "Lease fell through")
        assert await auth_repo.get_portal_link(s, **who) is None
        assert await _sites_of(s, w, portal) == await _sites_of(s, w, shreeji) == set()
        assert (await _allocate(s, w, w["sup"]))["status"] == "pending"
        assert len(await projects.list_projects(s, w["tid"])) == 4
        await s.rollback()


async def test_the_migration_counts_existing_pos_as_approved(engine, maker):  # noqa: F811
    w = await _world(engine)
    async with maker() as s:                                        # rolled back: it touches every workspace
        pid = await _site(s, w, uuid.UUID(w["vid"]), "X")
        waiting = uuid.UUID((await _allocate(s, w, w["sup"]))["id"])
        for _ in range(2):
            for stmt in _parse_sql_statements(MIGRATION.read_text()):
                await (await s.connection()).exec_driver_sql(stmt)
        rows = dict((await s.execute(text("select id, approved_at is not null from vendor_projects where tenant_id = :t"), {"t": w["tid"]})).all())
        assert rows == {pid: True, waiting: False}
        await s.rollback()
