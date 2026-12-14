"""Vendor fit-out v2 against a real Postgres (schema.sql loaded): what the
recorded-SQL tests cannot show — row locks, the site status filter and the data
the migration rewrites.

Skipped unless MATRIX_TEST_PG_URL is set; tests/test_nso_capture_pg.py has the
setup. Never point it at a shared or production database.
"""
from __future__ import annotations

import asyncio
import os
import uuid
from dataclasses import replace
from datetime import date, timedelta
from pathlib import Path

import pytest
from fastapi import HTTPException
from sqlalchemy import text
from sqlalchemy.ext.asyncio import async_sessionmaker, create_async_engine
from sqlalchemy.pool import NullPool

from app.db.session import MatrixSession
from app.domain.vendor_schedule import DEFAULT_MALL_PHASES, DEFAULT_NON_MALL_PHASES, scale_phases
from app.main import _parse_sql_statements
from app.services import vendor_project_service as projects

PG_URL = os.environ.get("MATRIX_TEST_PG_URL")
pytestmark = pytest.mark.skipif(not PG_URL, reason="MATRIX_TEST_PG_URL not set")
MIGRATION = Path(__file__).resolve().parents[1] / "database/migrations/20261214_vendor_fitout_v2.sql"


@pytest.fixture
async def engine():
    eng = create_async_engine(PG_URL, poolclass=NullPool)
    yield eng
    await eng.dispose()


@pytest.fixture
def maker(engine):
    return async_sessionmaker(engine, sync_session_class=MatrixSession, expire_on_commit=False, autoflush=False)


async def _tenant(conn) -> uuid.UUID:
    tid = uuid.uuid4()
    await conn.execute(text("insert into tenants (id, name, slug, workspace_code) values (:t, 'Example', :s, :w)"),
                       {"t": tid, "s": f"ex-{tid.hex[:10]}", "w": f"WS{tid.hex[:10]}".upper()})
    return tid


async def _world(engine, *, site_status="approved"):
    """A workspace with one site (start date accepted) and one vendor."""
    uid, sid, vid = uuid.uuid4(), uuid.uuid4(), uuid.uuid4()
    start = date.today() - timedelta(days=5)
    async with engine.begin() as conn:
        tid = await _tenant(conn)
        await conn.execute(text("insert into users (id, tenant_id, email, name, role) values (:u, :t, :e, 'Asha', 'supervisor')"),
                           {"u": uid, "t": tid, "e": f"{uid.hex[:8]}@example.com"})
        await conn.execute(text("insert into sites (id, tenant_id, name, city, submitted_by, status) "
                                "values (:s, :t, 'Indiranagar', 'Bengaluru', :u, :st)"), {"s": sid, "t": tid, "u": uid, "st": site_status})
        await conn.execute(text("insert into project_reviews (site_id, tenant_id, initialization_date, initialization_status) "
                                "values (:s, :t, :d, 'approved')"), {"s": sid, "t": tid, "d": start})
        await conn.execute(text("insert into vendors (id, tenant_id, name) values (:v, :t, 'Shreeji')"), {"v": vid, "t": tid})
    return {"tid": tid, "sid": sid, "vid": str(vid), "start": start,
            "sup": {"sub": uid, "name": "Asha", "role": "supervisor"},
            "staff": {"sub": uid, "name": "Asha", "vendor_role": "client_staff"}}


async def _allocate_to(s, made, w):
    """Approve the PO and put the world's Blue Tokai person on the site."""
    await projects.approve_po(s, tenant_id=w["tid"], actor=w["sup"], project_id=made["id"])
    await s.execute(text("insert into vendor_project_members (project_id, user_id, tenant_id) values (:p, :u, :t)"),
                    {"p": uuid.UUID(made["id"]), "u": w["staff"]["sub"], "t": w["tid"]})


async def test_a_start_date_cannot_move_under_a_daily_update_being_saved(engine, maker):
    w = await _world(engine)
    async with maker() as s:
        made = await projects.create_project(s, tenant_id=w["tid"], actor=w["sup"],
                                             body={"vendor_id": w["vid"], "site_id": str(w["sid"])})
        await _allocate_to(s, made, w)
        await s.execute(text("update vendor_projects set accepted_at = now() where id = :p"), {"p": uuid.UUID(made["id"])})
        await s.commit()

    async with maker() as filing, maker() as moving:
        # The update is written but not committed when the start date is moved.
        await projects.submit_today(filing, tenant_id=w["tid"], actor=w["staff"], project_id=made["id"], body={})
        move = asyncio.create_task(projects.change_start_date(
            moving, tenant_id=w["tid"], actor=w["sup"], project_id=made["id"], start_date=w["start"] + timedelta(days=2)))
        await asyncio.sleep(0.5)
        assert not move.done()                       # waits for the update
        await filing.commit()
        with pytest.raises(HTTPException) as e:
            await move
        assert e.value.status_code == 409
        await moving.rollback()

    async with maker() as s:
        start, day = (await s.execute(text("select p.start_date, d.day_no from vendor_projects p "
                                           "join vendor_daily_updates d on d.project_id = p.id where p.id = :p"),
                                      {"p": uuid.UUID(made["id"])})).one()
    assert start == w["start"] and day >= 5


async def test_a_rejected_site_cannot_be_allocated_by_id(engine, maker):
    w = await _world(engine, site_status="rejected")
    async with maker() as s:
        with pytest.raises(HTTPException) as e:
            await projects.create_project(s, tenant_id=w["tid"], actor=w["sup"], body={"vendor_id": w["vid"], "site_id": str(w["sid"])})
        assert e.value.status_code == 422


async def test_migration_moves_only_untouched_mall_plans_to_70_days(engine):
    old = scale_phases(DEFAULT_NON_MALL_PHASES, 45, 40)
    edited = [replace(p, name="Our civil phase") if p.key == "civ" else p for p in old]   # still ends on day 40
    statements = _parse_sql_statements(MIGRATION.read_text())
    async with engine.connect() as conn:
        tx = await conn.begin()                      # rolled back: the migration touches every workspace
        made = {}
        for name, plan, length in (("default", old, 40), ("default, no row", old, None), ("edited", edited, 40), ("edited, no row", edited, None)):
            tid = made[name] = await _tenant(conn)
            if length:
                await conn.execute(text("insert into vendor_settings (tenant_id, mall_duration_days) values (:t, :d)"), {"t": tid, "d": length})
            for site_type in ("mall", "non_mall"):
                for i, p in enumerate(plan):
                    await conn.execute(text("insert into vendor_plan_phases (tenant_id, site_type, phase_key, name, start_day, end_day, weight, sort_order) "
                                            "values (:t, :st, :k, :n, :s, :e, :w, :o)"),
                                       {"t": tid, "st": site_type, "k": p.key, "n": p.name, "s": p.start_day, "e": p.end_day, "w": p.weight, "o": i})
        for _ in range(2):                           # and again: a re-run changes nothing
            for stmt in statements:
                await conn.exec_driver_sql(stmt)
            for name, tid in made.items():
                days = [tuple(r) for r in await conn.execute(text(
                    "select start_day, end_day from vendor_plan_phases where tenant_id = :t and site_type = 'mall' order by sort_order"), {"t": tid})]
                length = (await conn.execute(text("select mall_duration_days from vendor_settings where tenant_id = :t"), {"t": tid})).scalar()
                plan = old if name.startswith("edited") else DEFAULT_MALL_PHASES
                assert days == [(p.start_day, p.end_day) for p in plan], name
                # No settings row means the app default, which is 70 now.
                assert length == {"default": 70, "default, no row": None}.get(name, 40), name
        await tx.rollback()
