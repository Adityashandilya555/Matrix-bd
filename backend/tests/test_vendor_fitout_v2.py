"""Vendor fit-out v2 (docs/15-vendor-platform/fitout-v2-plan.md).

Short join codes of two kinds, each approved by whoever issued it; the mall
70-day plan; per-phase delays; checklist visibility; allocating a site only
once its project start date is accepted (and moving that date with it); and
who in the portal may do what (Blue Tokai staff file the daily update).
"""
from __future__ import annotations

import re
import uuid
from datetime import date, timedelta
from pathlib import Path
from types import SimpleNamespace

import pytest
from fastapi import HTTPException

from app.domain.vendor_schedule import (
    DEFAULT_MALL_DAYS, DEFAULT_MALL_PHASES, DEFAULT_NON_MALL_DAYS, DEFAULT_NON_MALL_PHASES,
    elapsed_day, phase_delays, scale_phases, validate_phases,
)
from app.routers import auth
from app.services import vendor_project_service as projects
from app.services import vendor_service

TENANT = str(uuid.uuid4())
VENDOR = str(uuid.uuid4())
SITE = uuid.uuid4()
SUPERVISOR = {"sub": str(uuid.uuid4()), "name": "Sup", "role": "supervisor"}
VENDOR_STAFF = {"sub": str(uuid.uuid4()), "name": "Ravi", "vendor_role": "site_supervisor"}
CLIENT_STAFF = {"sub": str(uuid.uuid4()), "name": "Asha", "vendor_role": "client_staff"}


def _params_of(db, needle: str) -> dict:
    """The bound params of the one statement containing `needle`."""
    found = [p for q, p in zip(db.executed, db.execute_params) if needle in q]
    assert len(found) == 1, f"expected one statement with {needle!r}, got {len(found)}"
    return found[0]


# ── Codes and admission ──────────────────────────────────────────────────────

def test_codes_are_short_and_readable():
    code = vendor_service.new_vendor_code("Shreeji Interiors")
    assert re.fullmatch(r"SHR-\d{4}", code)
    assert re.fullmatch(r"XXX-\d{4}", vendor_service.new_vendor_code("12 & Co"[:2]))
    assert re.fullmatch(r"[A-Z]{3}-\d{4}", vendor_service.new_vendor_code(None))


def test_each_code_kind_is_approved_by_whoever_issued_it():
    assert vendor_service.CODE_ROLE == {"staff": "site_supervisor", "client": "client_staff"}
    # Blue Tokai staff: the business admin, whatever the admission mode.
    assert vendor_service.approver_for("owner_approves_staff", "client_staff") == "admin"
    assert vendor_service.approver_for("admin_approves_all", "client_staff") == "admin"
    # The vendor's own staff: the owner by default.
    assert vendor_service.approver_for("owner_approves_staff", "site_supervisor") == "owner"


def _settings_row():
    from datetime import time
    return {"admission_mode": "owner_approves_staff", "update_cutoff_local": time(19, 0), "timezone": "Asia/Kolkata",
            "mall_duration_days": 70, "non_mall_duration_days": 45, "portal_title": None, "accent_color": None,
            "welcome_text": None, "support_contact": None, "logo_path": None}


async def test_owner_cannot_see_or_decide_blue_tokai_staff(make_session, fake_result):
    pending = {"id": str(uuid.uuid4()), "email": "asha@bluetokai.example", "vendor_id": VENDOR, "vendor_role": "client_staff"}
    db = make_session(fake_result(mappings_rows=[_settings_row()]), fake_result(mappings_rows=[pending]))
    with pytest.raises(HTTPException) as e:
        await vendor_service.decide_pending(db, tenant_id=TENANT, actor={"sub": "o"}, user_id=pending["id"],
                                            approve=True, as_owner_of=VENDOR)
    assert e.value.status_code == 404
    # ...and the business admin decides it.
    db = make_session(fake_result(mappings_rows=[_settings_row()]), fake_result(mappings_rows=[pending]))
    assert (await vendor_service.decide_pending(db, tenant_id=TENANT, actor={"sub": "a"}, user_id=pending["id"],
                                                approve=True)) == {"ok": True}


async def test_owner_team_page_hides_the_blue_tokai_code_and_queue(make_session, fake_result):
    owner, site = uuid.uuid4(), uuid.uuid4()
    people = [{"id": owner, "email": "o@v.example", "name": "Owner", "vendor_role": "owner", "approved_at": None}]
    on_site = [{"project_id": site, "id": uuid.uuid4(), "name": "Asha", "email": "asha@bt.example"}]
    codes = [{"vendor_id": VENDOR, "kind": "staff", "code": "SHR-1111"}, {"vendor_id": VENDOR, "kind": "client", "code": "SHR-2222"}]
    db = make_session(fake_result(mappings_rows=[_settings_row()]), fake_result(mappings_rows=people),
                      fake_result(mappings_rows=[{"id": site, "ca_code": None, "name": "Indiranagar", "city": "Bengaluru"}]),
                      fake_result(mappings_rows=on_site), fake_result(mappings_rows=codes), fake_result(mappings_rows=[]))
    out = await vendor_service.owner_staff_view(db, tenant_id=TENANT, vendor_id=VENDOR)
    assert out["staff_code"] == "SHR-1111" and "SHR-2222" not in str(out)
    assert [p["vendor_role"] for p in out["staff"]] == ["owner"]
    assert [(p["name"], p["site_ids"]) for p in out["client_team"]] == [("Asha", [str(site)])]
    assert db.execute_params[5]["team"] is True          # pending list leaves out Blue Tokai joiners


async def test_signup_with_the_blue_tokai_code_joins_as_client_staff(make_session, fake_result):
    code_row = {"vendor_id": VENDOR, "tenant_id": TENANT, "kind": "client", "vendor_status": "active"}
    db = make_session(fake_result(mappings_rows=[{"id": TENANT}]), fake_result(mappings_rows=[code_row]), fake_result(mappings_rows=[]))
    await auth.signup_vendor(auth.VendorSignupIn(email="asha@bt.example", workspace_code="BT-ABCDEF0123456789", code="SHR-2222"), db)
    link = _params_of(db, "INSERT INTO vendor_users")
    assert link["vrole"] == "client_staff"


async def test_a_pending_person_retrying_with_another_teams_code_is_told_so(make_session, fake_result):
    """Answering "already pending" would leave them waiting on the wrong approver."""
    waiting = {"id": uuid.uuid4(), "is_active": False, "role": "vendor", "notes": f"pending_vendor:{VENDOR}|vendor_role:site_supervisor"}

    def retry(kind):
        code_row = {"vendor_id": VENDOR, "tenant_id": TENANT, "kind": kind, "vendor_status": "active"}
        db = make_session(fake_result(mappings_rows=[{"id": TENANT}]), fake_result(mappings_rows=[code_row]), fake_result(mappings_rows=[waiting]))
        return db, auth.signup_vendor(auth.VendorSignupIn(email="asha@bt.example", workspace_code="BT-ABCDEF0123456789", code="SHR-2222"), db)

    _, same = retry("staff")
    assert "already pending" in (await same).message
    db, other = retry("client")
    with pytest.raises(HTTPException) as e:
        await other
    assert e.value.status_code == 409 and "another team's code" in e.value.detail
    assert not any(q.lstrip().startswith(("INSERT", "UPDATE")) for q in db.executed)


# ── Plans and delays ─────────────────────────────────────────────────────────

def test_default_plans_are_45_and_70_days():
    assert DEFAULT_NON_MALL_DAYS == 45 and DEFAULT_MALL_DAYS == 70
    assert validate_phases(DEFAULT_NON_MALL_PHASES, 45) is None
    assert validate_phases(DEFAULT_MALL_PHASES, 70) is None
    assert [(p.start_day, p.end_day) for p in DEFAULT_MALL_PHASES] == [(1, 4), (5, 20), (20, 35), (35, 55), (55, 63), (63, 70)]
    assert [p.weight for p in DEFAULT_MALL_PHASES] == [p.weight for p in DEFAULT_NON_MALL_PHASES]
    assert vendor_service._DEFAULTS["mall_duration_days"] == 70


def test_a_phase_past_its_end_day_and_not_done_is_late_by_the_days_since():
    start = date(2026, 1, 1)
    # Day 18, today's update not in yet: 17 days of work are due. Mobilisation
    # (D1–3) at 100% is fine; civil (D4–15) at 80% is 2 days late.
    elapsed = elapsed_day(today=start + timedelta(days=17), start_date=start, updated_today=False)
    assert elapsed == 17
    delays = phase_delays(DEFAULT_NON_MALL_PHASES, {"mob": 100, "civ": 80}, elapsed)
    assert delays == {"civ": 2}
    # Past the target the delay keeps growing (elapsed is not capped).
    assert phase_delays(DEFAULT_NON_MALL_PHASES, {}, 60)["hnd"] == 15


def _summary_ctx():
    from datetime import datetime, time
    settings = {**_settings_row(), "update_cutoff_local": time(19, 0)}
    phases = {"non_mall": list(DEFAULT_NON_MALL_PHASES), "mall": list(DEFAULT_MALL_PHASES)}
    ctx = projects._Ctx(settings, phases, datetime(2026, 1, 18, 10, 0))
    return ctx


def _project(**kw):
    base = {"id": uuid.uuid4(), "vendor_id": VENDOR, "vendor_name": "Shreeji", "site_id": SITE, "ca_code": "CA-201",
            "name": "Indiranagar", "city": "Bengaluru", "brand": "BTC", "model": "BTC Cafe+", "site_type": "non_mall",
            "po_number": None, "po_value": None, "budget_amount": 2500000, "po_date": date(2025, 12, 28),
            "start_date": date(2026, 1, 1), "accepted_at": "yes", "supervisor_name": None, "supervisor_phone": None,
            "crew_size": None, "delivery_plan": None, "status": "active", "handed_over_on": None}
    return {**base, **kw}


def test_site_summary_flags_missing_updates_and_late_phases():
    ctx = _summary_ctx()
    ups = [{"report_date": date(2026, 1, 15), "day_no": 15, "progress": {"mob": 100, "civ": 80}}]
    s = projects._summary(ctx, _project(), ups)
    assert s["budget"] == 2500000 and s["po_value"] is None and s["model"] == "BTC Cafe+"
    assert set(s["flags"]) == {"update_missing", "phase_delayed"} and s["attention"]
    assert {d["phase_key"] for d in s["delayed_phases"]} == {"civ"}
    # Not yet accepted: nothing to flag.
    assert projects._summary(ctx, _project(accepted_at=None), [])["flags"] == []


# ── Checklist visibility ─────────────────────────────────────────────────────

def test_checklist_visibility():
    vis = vendor_service.visible_to
    assert vendor_service.default_visibility("mobilisation_vendor") == "all"
    assert vendor_service.default_visibility("mobilisation_brand") == "client"
    brand = {"visibility": "client"}
    assert vis(brand, "client") and vis(brand, "admin") and not vis(brand, "vendor")
    vendor_only = {"visibility": "vendor"}
    assert vis(vendor_only, "vendor") and vis(vendor_only, "admin") and not vis(vendor_only, "client")
    assert vis({"visibility": "all"}, "vendor") and vis({}, "client")


async def test_saving_a_checklist_rejects_an_unknown_visibility(make_session):
    with pytest.raises(HTTPException) as e:
        await vendor_service.save_checklist(make_session(), tenant_id=TENANT, actor={"sub": "a"},
                                            items=[{"kind": "mobilisation_brand", "label": "x", "visibility": "public"}])
    assert e.value.status_code == 422


# ── Allocating a site ────────────────────────────────────────────────────────

def _vendor_row():
    return {"id": VENDOR, "name": "Shreeji", "status": "active"}


def _site_row():
    return {"id": SITE, "ca_code": "CA-201", "name": "Indiranagar", "city": "Bengaluru", "model": "BTC Cafe+"}


@pytest.mark.parametrize("review,phrase", [
    (None, "no project start date"),
    (SimpleNamespace(initialization_status="proposed", initialization_date=date(2026, 1, 5), site_id=SITE), "Accept the project start date first"),
    (SimpleNamespace(initialization_status="rejected", initialization_date=date(2026, 1, 5), site_id=SITE), "was rejected"),
])
async def test_no_allocation_before_the_start_date_is_accepted(make_session, fake_result, review, phrase):
    db = make_session(fake_result(mappings_rows=[_vendor_row()]), fake_result(mappings_rows=[_site_row()]),
                      fake_result(scalar=review))
    with pytest.raises(HTTPException) as e:
        await projects.create_project(db, tenant_id=TENANT, actor=SUPERVISOR,
                                      body={"vendor_id": VENDOR, "site_id": str(SITE), "site_type": "mall"})
    assert e.value.status_code == 409 and phrase in e.value.detail
    assert not any("INSERT INTO vendor_projects" in q for q in db.executed)


async def test_allocation_takes_site_facts_and_budget_and_moves_the_project_start(make_session, fake_result):
    review = SimpleNamespace(initialization_status="approved", initialization_date=date(2026, 1, 5), site_id=SITE)
    db = make_session(fake_result(mappings_rows=[_vendor_row()]), fake_result(mappings_rows=[_site_row()]),
                      fake_result(scalar=review), fake_result(all_rows=[]), fake_result(scalar=2500000))
    await projects.create_project(db, tenant_id=TENANT, actor=SUPERVISOR, body={
        "vendor_id": VENDOR, "site_id": str(SITE), "site_type": "mall", "brand": "GOT", "start_date": "2026-01-09"})
    assert review.initialization_date == date(2026, 1, 9)            # the system's date moved with it
    insert = _params_of(db, "INSERT INTO vendor_projects")
    assert (insert["name"], insert["city"], insert["model"], insert["ca"]) == ("Indiranagar", "Bengaluru", "BTC Cafe+", "CA-201")
    assert insert["budget"] == 2500000 and insert["start"] == date(2026, 1, 9) and insert["brand"] == "GOT"


async def test_allocation_defaults_to_the_accepted_start_and_rejects_other_brands(make_session, fake_result):
    review = SimpleNamespace(initialization_status="approved", initialization_date=date(2026, 1, 5), site_id=SITE)
    db = make_session(fake_result(mappings_rows=[_vendor_row()]), fake_result(mappings_rows=[_site_row()]),
                      fake_result(scalar=review), fake_result(all_rows=[]), fake_result(scalar=None))
    await projects.create_project(db, tenant_id=TENANT, actor=SUPERVISOR, body={"vendor_id": VENDOR, "site_id": str(SITE)})
    insert = _params_of(db, "INSERT INTO vendor_projects")
    assert insert["start"] == date(2026, 1, 5) and insert["budget"] is None
    assert not any("project_initialization_changed" in str(p) for p in db.execute_params)
    with pytest.raises(HTTPException) as e:
        await projects.create_project(make_session(fake_result(mappings_rows=[_vendor_row()]), fake_result(mappings_rows=[_site_row()])),
                                      tenant_id=TENANT, actor=SUPERVISOR, body={"vendor_id": VENDOR, "site_id": str(SITE), "brand": "Acme"})
    assert e.value.status_code == 422


async def test_a_site_must_come_from_the_search(make_session, fake_result):
    with pytest.raises(HTTPException) as e:
        await projects.create_project(make_session(fake_result(mappings_rows=[_vendor_row()])), tenant_id=TENANT,
                                      actor=SUPERVISOR, body={"vendor_id": VENDOR, "site_id": "CA-201"})
    assert e.value.status_code == 422


def test_site_search_escapes_wildcards():
    assert projects._like("50%_off") == "%50\\%\\_off%"


# ── Who does what in the portal ──────────────────────────────────────────────

def test_audience():
    assert projects.audience_for(CLIENT_STAFF) == "client"
    assert projects.audience_for(VENDOR_STAFF) == "vendor"
    assert projects.audience_for({"vendor_role": "owner"}) == "vendor"


# Both sides file their own daily report now (see the _pg tests), so
# submit_today is no longer refused for the vendor team.
@pytest.mark.parametrize("call,actor", [
    (lambda db, a: projects.accept_po(db, tenant_id=TENANT, actor=a, project_id=str(uuid.uuid4())), CLIENT_STAFF),
])
async def test_portal_permissions(make_session, call, actor):
    db = make_session()
    with pytest.raises(HTTPException) as e:
        await call(db, actor)
    assert e.value.status_code == 403
    assert db.executed == []                 # refused before touching any data


def test_home_alerts_by_audience():
    p = {"id": "p1", "ca_code": "CA-201", "name": "Indiranagar", "schedule_status": "late", "status": "active",
         "day": 18, "updated_today": False, "missed": 2, "sides_today": [],
         "delayed_phases": [{"phase_key": "civ", "name": "Civil & MEP first fix", "days": 2}]}
    client = projects._home_alerts(p, audience="client", past_cutoff=True, cutoff="19:00")
    vendor = projects._home_alerts(p, audience="vendor", past_cutoff=True, cutoff="19:00")
    # Each side is asked for its own report until it has filed one.
    assert {a["kind"] for a in client} == {"delay", "update"} and any(a["action"] == "Update now" for a in client)
    assert {a["kind"] for a in vendor} == {"delay", "update"} and any(a["action"] == "Update now" for a in vendor)
    vendor_filed = {**p, "sides_today": ["vendor"]}
    assert {a["kind"] for a in projects._home_alerts(vendor_filed, audience="vendor", past_cutoff=True, cutoff="19:00")} == {"delay"}
    assert {a["kind"] for a in projects._home_alerts(vendor_filed, audience="client", past_cutoff=True, cutoff="19:00")} == {"delay", "update"}
    po = {**p, "schedule_status": "po"}
    assert [a["kind"] for a in projects._home_alerts(po, audience="vendor", past_cutoff=False, cutoff="19:00")] == ["po"]
    assert projects._home_alerts(po, audience="client", past_cutoff=False, cutoff="19:00") == []


# ── Scheduler ────────────────────────────────────────────────────────────────

def test_watch_message_names_the_late_phases():
    from app.services.vendor_watch_service import _message
    p = {"ca_code": "CA-201", "name": "Indiranagar", "vendor_name": "Shreeji", "city": "Bengaluru", "missed": 2,
         "day": 18, "duration": 45, "actual_pct": 21.0, "planned_pct": 40.0,
         "delayed_phases": [{"name": "Civil & MEP first fix", "days": 2}]}
    subject, body = _message(p, ["update_missing", "phase_delayed"])
    assert "CA-201 Indiranagar" in subject
    assert "No daily update for 2 days" in body and "Civil & MEP first fix is 2 days past" in body


def test_migration_is_idempotent_and_matches_the_new_defaults():
    sql = (Path(__file__).resolve().parents[1] / "database/migrations/20261214_vendor_fitout_v2.sql").read_text()
    assert "CREATE TABLE IF NOT EXISTS public.vendor_alerts" in sql
    assert "ADD COLUMN IF NOT EXISTS visibility" in sql and "ADD COLUMN IF NOT EXISTS budget_amount" in sql
    assert "DROP CONSTRAINT IF EXISTS chk_vendor_codes_kind" in sql
    for p in DEFAULT_MALL_PHASES:
        assert f"('{p.key}', '{p.name}', {p.start_day}, {p.end_day}, {p.weight}," in sql
    assert "ALTER COLUMN mall_duration_days SET DEFAULT 70" in sql
    # Only the exact plan the app used to seed (45 days scaled to 40) is replaced.
    for p in scale_phases(DEFAULT_NON_MALL_PHASES, 45, 40):
        assert f"{p.key}|{p.name}|{p.start_day}|{p.end_day}|{p.weight}" in sql
