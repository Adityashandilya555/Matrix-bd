"""Site allocation and the initiation history against a real Postgres (schema.sql loaded).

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
from app.services import auth_repo, vendor_service
from app.services import vendor_allocation_service as allocation
from app.services import vendor_project_service as projects
from app.services.vendor_watch_service import _recipients
from tests.test_vendor_fitout_v2_pg import PG_URL, _allocate_to, _world, engine, maker  # noqa: F401 (fixtures)

pytestmark = pytest.mark.skipif(not PG_URL, reason="MATRIX_TEST_PG_URL not set")
MIGRATION = Path(__file__).resolve().parents[1] / "database/migrations/20261215_vendor_site_allocation.sql"


async def _person(s, tid, role, *, module="project", grant=None, vendor=None, vendor_role=None) -> uuid.UUID:
    uid = uuid.uuid4()
    await s.execute(text("insert into users (id, tenant_id, email, name, role) values (:u, :t, :e, :n, :r)"),
                    {"u": uid, "t": tid, "e": f"{uid.hex[:8]}@example.com", "n": f"{role} {uid.hex[:4]}", "r": role})
    if vendor:
        await s.execute(text("insert into vendor_users (user_id, tenant_id, vendor_id, vendor_role) values (:u, :t, :v, :r)"),
                        {"u": uid, "t": tid, "v": vendor, "r": vendor_role})
    elif module:
        await s.execute(text("insert into user_module_memberships (user_id, tenant_id, module, role_in_module) values (:u, :t, :m, :r)"),
                        {"u": uid, "t": tid, "m": module, "r": role})
    if grant:
        await s.execute(text("insert into supervisor_module_access_grants (supervisor_id, tenant_id, module, status) values (:u, :t, :m, 'approved')"),
                        {"u": uid, "t": tid, "m": grant})
    return uid


async def _site(s, w, vendor, name) -> uuid.UUID:
    """A fit-out site of `vendor`, accepted and ten days in."""
    pid = uuid.uuid4()
    await s.execute(text("insert into vendor_projects (id, tenant_id, vendor_id, name, city, site_type, po_date, start_date, accepted_at) "
                         "values (:p, :t, :v, :n, 'Bengaluru', 'mall', :d, :d, now())"),
                    {"p": pid, "t": w["tid"], "v": vendor, "n": name, "d": date.today() - timedelta(days=10)})
    return pid


def _actor(uid, role, **over):
    return {"sub": str(uid), "name": role, "role": role, "real_role": role, **over}


async def _sites_of(s, w, user) -> set[str]:
    return {p["name"] for p in (await projects.vendor_home(s, tenant_id=w["tid"], user=user))["projects"]}


async def test_a_new_vendor_keeps_its_details(engine, maker):  # noqa: F811
    async with maker() as s:
        w = await _world(engine)
        details = {"vendor_code": "V/7", "zone": "North", "contact_name": "Asha", "contact_phone": "9800000000",
                   "contact_email": "asha@example.com", "pan": "AAAAA0000A", "address": "1 Main Road\nDelhi"}
        await vendor_service.create_vendor(s, tenant_id=w["tid"], actor=w["sup"],
                                           body={"name": "Beta", "gstin": "07AAAAA0000A1Z5", **details})
        by_name = {v["name"]: v for v in await vendor_service.list_vendors(s, w["tid"], details=True)}
        assert {k: by_name["Beta"][k] for k in details} == details
        assert by_name["Shreeji"]["vendor_code"] is None            # a vendor from before still lists


async def test_each_person_sees_the_sites_allocated_to_them(engine, maker):  # noqa: F811
    w = await _world(engine)
    tid, one = w["tid"], uuid.UUID(w["vid"])
    async with maker() as s:
        two = uuid.uuid4()
        await s.execute(text("insert into vendors (id, tenant_id, name) values (:v, :t, 'Acme')"), {"v": two, "t": tid})
        x, x2, y = await _site(s, w, one, "X"), await _site(s, w, one, "X2"), await _site(s, w, two, "Y")
        boss = await _person(s, tid, "business_admin", module=None)
        sup, execu = await _person(s, tid, "supervisor"), await _person(s, tid, "executive")
        borrowed = await _person(s, tid, "supervisor", module="bd", grant="project")
        outsider = await _person(s, tid, "executive", module="bd")
        joined = await _person(s, tid, "vendor", vendor=one, vendor_role="client_staff")
        ravi = await _person(s, tid, "vendor", vendor=one, vendor_role="site_supervisor")
        owner = await _person(s, tid, "vendor", vendor=one, vendor_role="owner")
        admin, lead = _actor(boss, "business_admin"), _actor(sup, "supervisor")

        # To pick from: whoever works in Project, plus staff who joined with a Blue Tokai code.
        seen = await allocation.overview(s, tenant_id=tid, actor=admin)
        assert {p["id"] for p in seen["people"]} == {str(p) for p in (sup, execu, borrowed, joined)}
        for nobody in (outsider, ravi):
            with pytest.raises(HTTPException) as e:
                await allocation.allocate(s, tenant_id=tid, actor=admin, project_id=x, user_id=nobody)
            assert e.value.status_code == 422

        # The admin keeps the choice for vendor one and hands X to a supervisor, who hands it on.
        await allocation.set_choice(s, tenant_id=tid, actor=admin, vendor_id=one, choice="admin")
        await allocation.allocate(s, tenant_id=tid, actor=admin, project_id=x, user_id=sup)
        for _ in range(2):
            await allocation.allocate(s, tenant_id=tid, actor=lead, project_id=x, user_id=execu)
        await allocation.allocate(s, tenant_id=tid, actor=lead, project_id=x, user_id=joined)
        for site, who in ((x, borrowed), (x2, execu)):              # a supervisor; a site that is not theirs
            with pytest.raises(HTTPException) as e:
                await allocation.allocate(s, tenant_id=tid, actor=lead, project_id=site, user_id=who)
            assert e.value.status_code == 403
        # Vendor two is left to Project, so any Project supervisor picks.
        await allocation.allocate(s, tenant_id=tid, actor=lead, project_id=y, user_id=execu)
        await allocation.allocate(s, tenant_id=tid, actor=lead, project_id=y, user_id=joined)

        # One page with their sites of both vendors, whether by Matrix account or by join code.
        exec_portal = _actor(execu, "vendor", vendor_role="client_staff", vendor_id=None)
        joined_portal = _actor(joined, "vendor", vendor_role="client_staff", vendor_id=str(one))
        assert await _sites_of(s, w, exec_portal) == await _sites_of(s, w, joined_portal) == {"X", "Y"}
        with pytest.raises(HTTPException) as e:
            await projects.vendor_project_detail(s, tenant_id=tid, user=exec_portal, project_id=str(x2))
        assert e.value.status_code == 404

        # The owner sees every site of the company and chooses what their staff see.
        boss_portal = _actor(owner, "vendor", vendor_role="owner", vendor_id=str(one))
        ravi_portal = _actor(ravi, "vendor", vendor_role="site_supervisor", vendor_id=str(one))
        assert await _sites_of(s, w, boss_portal) == {"X", "X2"} and await _sites_of(s, w, ravi_portal) == set()
        pick = {"tenant_id": tid, "actor": boss_portal, "vendor_id": str(one), "user_id": ravi}
        await allocation.set_staff_sites(s, **pick, project_ids=[x, x2])
        await allocation.set_staff_sites(s, **pick, project_ids=[x2])
        assert await _sites_of(s, w, ravi_portal) == {"X2"}
        with pytest.raises(HTTPException) as e:                     # another vendor's site
            await allocation.set_staff_sites(s, **pick, project_ids=[y])
        assert e.value.status_code == 422
        with pytest.raises(HTTPException) as e:                     # the owner does not place Blue Tokai's people
            await allocation.set_staff_sites(s, **{**pick, "user_id": joined}, project_ids=[x2])
        assert e.value.status_code == 404
        await allocation.remove(s, tenant_id=tid, actor=admin, project_id=x2, user_id=ravi)
        assert await _sites_of(s, w, ravi_portal) == {"X2"}         # nor the admin the vendor's

        team = await vendor_service.owner_staff_view(s, tenant_id=tid, vendor_id=str(one))
        assert {p["name"] for p in team["sites"]} == {"X", "X2"}
        assert [p["site_ids"] for p in team["staff"] if p["id"] == str(ravi)] == [[str(x2)]]
        assert {p["id"]: p["site_ids"] for p in team["client_team"]} == {str(p): [str(x)] for p in (sup, execu, joined)}
        counts = {v["name"]: v["client_count"] for v in await vendor_service.list_vendors(s, tid)}
        assert counts == {"Shreeji": 3, "Acme": 2}
        told = {str(r) for r in await _recipients(s, tid, str(x2), str(one))}
        assert told == {str(boss), str(owner)}                      # nobody of Blue Tokai's is on X2
        assert {str(execu), str(joined)} <= {str(r) for r in await _recipients(s, tid, str(x), str(one))}

        # The bell: today's update is due on both, until it is filed.
        bell = await projects.my_allocated_sites(s, tenant_id=tid, user_id=execu)
        assert {b["name"]: b["update_due"] for b in bell} == {"X": True, "Y": True} and bell[0]["missed"] >= 1
        await projects.submit_today(s, tenant_id=tid, actor=exec_portal, project_id=str(x), body={})
        bell = await projects.my_allocated_sites(s, tenant_id=tid, user_id=execu)
        assert [(b["name"], b["update_due"]) for b in bell] == [("Y", True), ("X", False)]
        assert await projects.my_allocated_sites(s, tenant_id=tid, user_id=outsider) == []

        # Their Vendor-side sign-in lasts while they have a site and work in Project.
        who = {"tenant_id": tid, "role": "executive"}
        assert (await auth_repo.get_portal_link(s, user_id=execu, **who))["vendor_role"] == "client_staff"
        assert await auth_repo.get_portal_link(s, user_id=outsider, **who) is None
        await s.execute(text("delete from user_module_memberships where user_id = :u"), {"u": execu})
        assert await auth_repo.get_portal_link(s, user_id=execu, **who) is None
        await allocation.remove(s, tenant_id=tid, actor=lead, project_id=y, user_id=joined)
        assert await _sites_of(s, w, joined_portal) == {"X"}
        await s.rollback()


async def test_initiation_is_filled_once_and_its_changes_are_kept(engine, maker):  # noqa: F811
    w = await _world(engine)
    async with maker() as s:
        made = await projects.create_project(s, tenant_id=w["tid"], actor=w["sup"], body={"vendor_id": w["vid"], "site_id": str(w["sid"])})
        await _allocate_to(s, made, w)
        await s.commit()
    at = {"tenant_id": w["tid"], "project_id": made["id"]}
    ravi = {**w["staff"], "name": "Ravi", "vendor_role": "owner", "vendor_id": w["vid"]}

    async def save(actor, body):
        async with maker() as s:
            out = await projects.save_initiation(s, **at, actor=actor, body=body)
            await s.commit()
            return out

    part = await save(ravi, {"supervisor_name": "Dev", "supervisor_phone": "98", "crew_size": 12})
    assert part["initiation_locked"] is False and len(part["initiation_history"]) == 3
    item = [i["item_id"] for i in part["checklist"] if i["kind"] == "mobilisation_vendor"][0]
    assert (await save(ravi, {"delivery_plan": "Monday"}))["initiation_locked"] is True
    with pytest.raises(HTTPException) as e:
        await save(ravi, {"delivery_plan": "Tuesday"})
    assert e.value.status_code == 409

    after = await save(w["staff"], {"delivery_plan": "Friday", "checks": {item: True}})
    newest = after["initiation_history"][:2]
    assert {(h["by"], h["from"], h["to"]) for h in newest} == {("Asha", "Monday", "Friday"), ("Asha", "Not ticked", "Ticked")}
    assert newest[0]["at"] == newest[1]["at"] > after["initiation_history"][2]["at"]
    assert after["supervisor_name"] == "Dev" and [i["checked"] for i in after["checklist"] if i["item_id"] == item] == [True]

    # The same history on the vendor's side and the business admin's.
    async with maker() as s:
        seen = await projects.vendor_project_detail(s, **at, user=ravi)
        admin = await projects.project_detail_admin(s, w["tid"], made["id"])
    assert seen["initiation_history"] == admin["initiation_history"] == after["initiation_history"]


async def test_the_migration_keeps_everyones_sites_and_never_gives_one_back(engine, maker):  # noqa: F811
    w = await _world(engine)
    statements = _parse_sql_statements(MIGRATION.read_text())
    async with maker() as s:                                        # rolled back: it touches every workspace
        vid = uuid.UUID(w["vid"])
        site = await _site(s, w, vid, "X")
        people = {r: await _person(s, w["tid"], "vendor", vendor=vid, vendor_role=r) for r in ("owner", "site_supervisor", "client_staff")}
        await s.execute(text("delete from vendor_project_members"))

        async def run() -> set:
            for stmt in statements:
                await (await s.connection()).exec_driver_sql(stmt)
            return set((await s.execute(text("select user_id from vendor_project_members where project_id = :p"), {"p": site})).scalars())
        assert await run() == {people["site_supervisor"], people["client_staff"]}
        await s.execute(text("delete from vendor_project_members where user_id = :u"), {"u": people["client_staff"]})
        assert await run() == {people["site_supervisor"]}
        await s.rollback()
