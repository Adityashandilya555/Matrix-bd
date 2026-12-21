"""Vendor platform — fit-out projects (sites allocated to a vendor) and daily updates.

Blue Tokai's Project team allocates a site to a vendor company once the
project start date is accepted. The business admin approves it ('pending' until
then, and hidden from the vendor) or sends it back, and may later move the site
to another vendor or roll the PO back. The vendor accepts it and fills in the
initiation details once; Blue Tokai staff of the vendor (vendor_role
'client_staff') change them from then on and file the daily update with
per-phase progress. The vendor team files its own daily report too; each side
edits only its own, and Blue Tokai's report is the one that counts for a day
(the vendor's when Blue Tokai filed none). Every initiation change is kept in audit_logs. Every progress,
status, delay and forecast figure is computed here from the tenant's plan
template (app/domain/vendor_schedule.py), never in the browser.

Vendor-portal callers are scoped by ``_portal_scope``: the vendor owner sees the
company's sites, the vendor's staff those the owner chose for them, Blue Tokai
staff those allocated to them, whichever vendors they belong to
(vendor_project_members). Any other project is a 404, never a 403, so its
existence is not confirmed. Their ``audience`` ('vendor' for the vendor team,
'client' for Blue Tokai staff) decides which checklist items they see and what
they may do.
"""
from __future__ import annotations

import uuid
from datetime import date, datetime, timedelta
from typing import Any, Optional, Sequence
from uuid import UUID
from zoneinfo import ZoneInfo

from fastapi import HTTPException, status
from sqlalchemy import select, text
from sqlalchemy.ext.asyncio import AsyncSession

from app.db import models
from app.db.session import transaction
from app.domain.vendor_schedule import (
    compute, elapsed_day, is_past_cutoff, overall_pct, phase_delays, planned_fraction, planned_pct,
)
from app.services import vendor_service
from app.services._common import actor_is_business_admin
from app.services.audit_service import write_audit_event
from app.services.vendor_allocation_service import CLIENT_SIDE, people_on_sites

BRANDS = ("BTC", "GOT")
# Statuses in which a site is being worked and can fall behind.
_WORKING = ("ontrack", "risk", "late")
# A site has at most one PO in one of these.
_OPEN = ("pending", "active")

_PROJECT_COLUMNS = """
    p.id, p.vendor_id, v.name AS vendor_name, p.site_id, p.ca_code, p.name, p.city, p.brand, p.model,
    p.site_type, p.po_number, p.po_value, p.budget_amount, p.po_date, p.start_date, p.accepted_at,
    p.supervisor_name, p.supervisor_phone, p.crew_size, p.delivery_plan, p.status, p.handed_over_on,
    p.created_at, p.approved_at, p.closed_at, p.closed_note, asker.name AS requested_by, closer.name AS closed_by
"""


# The initiation details, with the label the change history shows.
_INITIATION = {"supervisor_name": "Site supervisor", "supervisor_phone": "Phone", "crew_size": "Crew size",
               "delivery_plan": "Material delivery plan"}
# One audit_logs row per changed detail or tick; schema.sql has a partial index on this action.
_INITIATION_CHANGED = "vendor_initiation_changed"


def initiation_locked(p: Any) -> bool:
    """The vendor fills in the initiation once: with every detail in, only Blue
    Tokai staff change it, checklist included."""
    return all(p[f] for f in _INITIATION)


def audience_for(user: dict) -> str:
    """'client' for Blue Tokai staff signed in to the vendor portal, else 'vendor'."""
    return "client" if user.get("vendor_role") == "client_staff" else "vendor"


def _portal_scope(user: dict) -> dict:
    """Which projects a portal user may open, as _project_rows filters.
    vendor_id and vendor_role come from app/core/deps.py, never the request.
    A PO that is not approved, or was rolled back, is nobody's in the portal."""
    if audience_for(user) == "client":
        return {"member_id": str(user["sub"]), "portal": True}
    if not user.get("vendor_id"):                    # never an unscoped list
        raise _not_found()
    scope = {"vendor_id": str(user["vendor_id"]), "portal": True}
    return scope if user.get("vendor_role") == "owner" else {**scope, "member_id": str(user["sub"])}


def _now_local(settings: dict) -> datetime:
    try:
        return datetime.now(ZoneInfo(settings.get("timezone") or "Asia/Kolkata"))
    except Exception:  # noqa: BLE001 — a bad zone name falls back, never breaks
        return datetime.now(ZoneInfo("Asia/Kolkata"))


def _duration(settings: dict, site_type: str) -> int:
    return int(settings["mall_duration_days" if site_type == "mall" else "non_mall_duration_days"])


def _not_found() -> HTTPException:
    return HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Site not found.")


def _unprocessable(detail: str) -> HTTPException:
    return HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail=detail)


def _forbidden(detail: str) -> HTTPException:
    return HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail=detail)


def _num(v: Any) -> Optional[float]:
    return float(v) if v is not None else None


async def _project_rows(session: AsyncSession, tenant_id, *, vendor_id: Optional[str] = None,
                        member_id: Optional[str] = None, project_id: Optional[str] = None,
                        portal: bool = False, lock: bool = False) -> Sequence[Any]:
    """The tenant's vendor projects. ``lock`` holds the rows until commit, so
    moving a start date and filing a daily update can never overlap."""
    if project_id is not None:
        try:
            UUID(str(project_id))
        except ValueError:
            return []
    # _PROJECT_COLUMNS and the lock clause are constants, never request data.
    return (await session.execute(
        text(f"""
            SELECT {_PROJECT_COLUMNS}
              FROM vendor_projects p JOIN vendors v ON v.id = p.vendor_id
              LEFT JOIN users asker ON asker.id = p.created_by
              LEFT JOIN users closer ON closer.id = p.closed_by
             WHERE p.tenant_id = :tid
               AND (NOT CAST(:portal AS boolean) OR p.status IN ('active', 'handed_over'))
               AND (CAST(:vid AS text) IS NULL OR CAST(p.vendor_id AS text) = CAST(:vid AS text))
               AND (CAST(:mid AS uuid) IS NULL OR EXISTS (
                    SELECT 1 FROM vendor_project_members m WHERE m.project_id = p.id AND m.user_id = CAST(:mid AS uuid)))
               AND (CAST(:pid AS text) IS NULL OR CAST(p.id AS text) = CAST(:pid AS text))
             ORDER BY p.start_date DESC, p.created_at DESC
             {"FOR UPDATE OF p" if lock else ""}
        """),  # skipcq: BAN-B608
        {"tid": tenant_id, "vid": vendor_id, "mid": member_id, "pid": project_id, "portal": portal},
    )).mappings().all()


# Which side's report counts for a day when both filed: Blue Tokai's first.
SIDES = ("client", "vendor")


def _counted(reports: dict[str, dict]) -> dict:
    """The day's report that counts, carrying every side's report under 'reports'.
    ``reports`` always holds at least one side (it is built from filed rows)."""
    for side in SIDES:
        if side in reports:
            return {**reports[side], "reports": reports}
    raise ValueError("a day with no report has nothing to count")


async def _updates_for(session: AsyncSession, project_ids: list) -> dict[str, list[dict]]:
    """Daily updates grouped by project, oldest first: ONE entry per day, the
    report that counts (Blue Tokai's, else the vendor's), with both sides'
    reports under ``reports`` ({side: report}). Every progress, delay and
    missed-day figure reads only the counted report."""
    if not project_ids:
        return {}
    rows = (await session.execute(
        text("""
            SELECT d.id, d.project_id, d.report_date, d.day_no, d.manpower, d.supervisor_on_site, d.ppe_ok,
                   d.material, d.note, d.hindrance_text, d.submitted_at, d.submitted_late, d.side,
                   u.name AS submitted_by_name, g.phase_key, g.percent
              FROM vendor_daily_updates d
              LEFT JOIN users u ON u.id = d.submitted_by
              LEFT JOIN vendor_update_progress g ON g.update_id = d.id
             WHERE CAST(d.project_id AS text) = ANY(:ids)
             ORDER BY d.report_date, d.id
        """),
        {"ids": [str(i) for i in project_ids]},
    )).mappings().all()
    out: dict[str, dict[str, dict]] = {}
    for r in rows:
        per = out.setdefault(str(r["project_id"]), {})
        u = per.setdefault(str(r["id"]), {k: r[k] for k in r.keys() if k not in ("phase_key", "percent")} | {"progress": {}})
        if r["phase_key"] is not None:
            u["progress"][r["phase_key"]] = int(r["percent"])
    result: dict[str, list[dict]] = {}
    for pid, reports in out.items():
        by_day: dict[date, dict[str, dict]] = {}
        for u in reports.values():
            by_day.setdefault(u["report_date"], {})[u["side"]] = u
        result[pid] = [_counted(by_day[d]) for d in sorted(by_day)]
    return result


def _side_report(u: dict, phases, dn: int, duration: int) -> dict:
    """One side's report for the log, with its own overall %."""
    return {k: u[k] for k in ("side", "manpower", "supervisor_on_site", "ppe_ok", "material", "note", "hindrance_text",
                              "submitted_at", "submitted_late", "submitted_by_name")} | {
        "actual_pct": round(overall_pct(phases, u["progress"]), 2),
        "planned_pct": round(planned_pct(phases, min(dn, duration)), 2),
    }


def _today_for(ctx: "_Ctx", ups: list[dict], audience: str) -> Optional[dict]:
    """Today's report for the Daily update form: the caller's OWN side's report
    (portal), or the counted one (admin). None when there isn't one."""
    counted = ups[-1] if ups and ups[-1]["report_date"] == ctx.today else None
    if counted is None:
        return None
    up = counted["reports"].get(audience) if audience in SIDES else counted
    if up is None:
        return None
    return {**{k: v for k, v in up.items() if k != "reports"}, "id": str(up["id"]), "project_id": str(up["project_id"])}


def _sides_today(ctx: "_Ctx", ups: list[dict]) -> list[str]:
    """Which sides have filed today's report."""
    if ups and ups[-1]["report_date"] == ctx.today:
        return [s for s in SIDES if s in ups[-1]["reports"]]
    return []


class _Ctx:
    """Settings, phases and 'now' resolved once per request for a tenant."""

    def __init__(self, settings: dict, phases_by_type: dict[str, list], now_local: datetime):
        self.settings = settings
        self.phases_by_type = phases_by_type
        self.now = now_local
        self.today = now_local.date()
        self.past_cutoff = is_past_cutoff(now_local, settings["update_cutoff_local"])


async def tenant_context(session: AsyncSession, tenant_id) -> _Ctx:
    """Load a tenant's settings, phases and local time once for a request or a scan."""
    settings = await vendor_service.get_settings(session, tenant_id)
    rows = await vendor_service.get_phases(session, tenant_id)
    by_type = {
        t: vendor_service.phases_as_domain([r for r in rows if r["site_type"] == t]) for t in vendor_service.SITE_TYPES
    }
    return _Ctx(settings, by_type, _now_local(settings))


def _schedule(ctx: _Ctx, p: Any, ups: list[dict]):
    phases = ctx.phases_by_type[p["site_type"]]
    duration = _duration(ctx.settings, p["site_type"])
    latest = ups[-1]["progress"] if ups else {}
    return phases, duration, compute(
        phases=phases, duration=duration, start_date=p["start_date"], today=ctx.today,
        accepted=p["accepted_at"] is not None, handed_over_on=p["handed_over_on"],
        cancelled=p["status"] == "cancelled", latest_progress=latest,
        update_dates={u["report_date"] for u in ups}, past_cutoff=ctx.past_cutoff,
    )


def _delays(ctx: _Ctx, p: Any, ups: list[dict], phases, s) -> dict[str, int]:
    """{phase key: days late} while the site is being worked; empty otherwise."""
    if s.schedule_status not in _WORKING:
        return {}
    latest = ups[-1]["progress"] if ups else {}
    elapsed = elapsed_day(today=ctx.today, start_date=p["start_date"], updated_today=s.updated_today)
    return phase_delays(phases, latest, elapsed)


def _flags(s, delays: dict[str, int]) -> list[str]:
    """What makes a site need attention: a day without an update, a late phase."""
    out = []
    if s.schedule_status in _WORKING and s.missed_in_row >= 1:
        out.append("update_missing")
    if delays:
        out.append("phase_delayed")
    return out


def _shown_status(p: Any, s) -> str:
    """The schedule status, or where the PO stands when it is not with the vendor."""
    if p["status"] == "pending":
        return "approval"
    if p["status"] == "cancelled" and p["approved_at"] is None:
        return "sent_back"
    return s.schedule_status


def _summary(ctx: _Ctx, p: Any, ups: list[dict]) -> dict:
    phases, _, s = _schedule(ctx, p, ups)
    delays = _delays(ctx, p, ups, phases, s)
    names = {ph.key: ph.name for ph in phases}
    flags = _flags(s, delays)
    return {
        "id": str(p["id"]), "vendor_id": str(p["vendor_id"]), "vendor_name": p["vendor_name"],
        "site_id": str(p["site_id"]) if p["site_id"] else None,
        "ca_code": p["ca_code"], "name": p["name"], "city": p["city"], "brand": p["brand"], "model": p["model"],
        "site_type": p["site_type"], "po_number": p["po_number"], "po_value": _num(p["po_value"]),
        "budget": _num(p["budget_amount"]),
        "start_date": p["start_date"], "status": p["status"], "schedule_status": _shown_status(p, s),
        "day": s.day, "duration": s.duration, "actual_pct": s.actual_pct, "planned_pct": s.planned_pct,
        "slip_days": s.slip_days, "target_date": s.target_date, "updated_today": s.updated_today,
        "missed": s.missed_in_row, "last_update": ups[-1]["report_date"] if ups else None,
        "sides_today": _sides_today(ctx, ups),
        "delayed_phases": [{"phase_key": k, "name": names.get(k, k), "days": d} for k, d in delays.items()],
        "flags": flags, "attention": bool(flags),
    }


def _log_entry(u: dict, phases, dn: int, duration: int) -> dict:
    """A filed day in the log: the counted report's figures, plus every side's report."""
    return {**{k: v for k, v in u.items() if k != "reports"},
            "id": str(u["id"]), "project_id": str(u["project_id"]),
            "actual_pct": round(overall_pct(phases, u["progress"]), 2),
            "planned_pct": round(planned_pct(phases, min(dn, duration)), 2), "missed": False,
            "counted_side": u["side"],
            "reports": [_side_report(u["reports"][sd], phases, dn, duration) for sd in SIDES if sd in u["reports"]]}


def _log_entries(ctx: _Ctx, p: Any, ups: list[dict], phases, duration: int) -> dict:
    by_date = {u["report_date"]: u for u in ups}
    entries: list[dict] = []
    start: date = p["start_date"]
    day = (ctx.today - start).days + 1
    if day >= 1:
        end = start + timedelta(days=duration - 1) if p["handed_over_on"] else ctx.today
        d, n = end, 0
        while d >= start and n < 60:
            dn = (d - start).days + 1
            u = by_date.get(d)
            if u:
                entries.append(_log_entry(u, phases, dn, duration))
            elif d != ctx.today or ctx.past_cutoff:
                entries.append({"report_date": d, "day_no": dn, "missed": True})
            d -= timedelta(days=1)
            n += 1
    updated_today = ctx.today in by_date
    expected = duration if p["handed_over_on"] else max(0, min(day if updated_today else day - 1, duration))
    return {"entries": entries, "expected_days": expected,
            "submitted_days": sum(1 for u in ups if u["day_no"] <= expected)}


async def _checklist_for(session: AsyncSession, tenant_id, project_id, audience: str) -> list[dict]:
    """The active checklist items this audience may see, with their ticks."""
    items = await vendor_service.get_checklist(session, tenant_id, active_only=True)
    ticks = (await session.execute(
        text("SELECT item_id, checked FROM vendor_project_checks WHERE project_id = CAST(:pid AS uuid)"),
        {"pid": str(project_id)},
    )).mappings().all()
    done = {str(t["item_id"]): bool(t["checked"]) for t in ticks}
    return [{"item_id": it["id"], "kind": it["kind"], "label": it["label"], "visibility": it.get("visibility") or "all",
             "checked": done.get(it["id"], False)}
            for it in items if vendor_service.visible_to(it, audience)]


async def _initiation_history(session: AsyncSession, tenant_id, project_id, checklist: list[dict], audience: str) -> list[dict]:
    """Who changed which initiation detail or tick, newest first. ``checklist``
    is what this audience sees: a change to any other item is left out, so a
    hidden item is not revealed here."""
    # ponytail: the newest 200 changes, no paging; add it when a site outgrows that.
    rows = (await session.execute(
        text("""
            SELECT actor_name, field_name, detail, from_value, to_value, created_at FROM audit_logs
             WHERE tenant_id = :tid AND entity_id = CAST(:pid AS uuid) AND action = 'vendor_initiation_changed'
             ORDER BY created_at DESC, field_name LIMIT 200
        """),
        {"tid": tenant_id, "pid": str(project_id)},
    )).mappings().all()
    seen = {f"check:{it['item_id']}" for it in checklist}
    return [{"at": r["created_at"], "by": r["actor_name"], "field": r["field_name"], "label": r["detail"],
             "from": r["from_value"], "to": r["to_value"]}
            for r in rows if audience == "admin" or r["field_name"] in _INITIATION or r["field_name"] in seen]


def _phase_rows(phases, ref_day: int, latest: dict, delays: dict[str, int]) -> list[dict]:
    """Each plan phase with its planned and reported % and its delay."""
    return [{"phase_key": ph.key, "name": ph.name, "start_day": ph.start_day, "end_day": ph.end_day,
             "weight": ph.weight, "planned_pct": round(planned_fraction(ph, ref_day) * 100, 2),
             "actual_pct": float(latest.get(ph.key, 0) or 0), "delay_days": delays.get(ph.key, 0)}
            for ph in phases]


def _curve(phases, duration: int, ups: list[dict]) -> dict:
    """Planned vs reported overall % by day, from the counted reports."""
    return {
        "planned": [[d, round(planned_pct(phases, d), 2)] for d in range(duration + 1)],
        "actual": [[0, 0]] + [[u["day_no"], round(overall_pct(phases, u["progress"]), 2)] for u in ups if u["day_no"] <= duration],
    }


async def _detail(session: AsyncSession, ctx: _Ctx, tenant_id, p: Any, ups: list[dict], audience: str) -> dict:
    phases, duration, s = _schedule(ctx, p, ups)
    latest = ups[-1]["progress"] if ups else {}
    today_up = _today_for(ctx, ups, audience)
    delays = _delays(ctx, p, ups, phases, s)
    checklist = await _checklist_for(session, tenant_id, p["id"], audience)
    return {
        **_summary(ctx, p, ups),
        "po_date": p["po_date"], "accepted_at": p["accepted_at"], "accept_by": p["po_date"] + timedelta(days=2),
        "forecast_date": s.forecast_date, "days_past_target": s.days_past_target,
        "supervisor_name": p["supervisor_name"], "supervisor_phone": p["supervisor_phone"],
        "crew_size": p["crew_size"], "delivery_plan": p["delivery_plan"],
        "phases": _phase_rows(phases, s.ref_day, latest, delays),
        "checklist": checklist,
        "initiation_locked": initiation_locked(p),
        "initiation_history": await _initiation_history(session, tenant_id, p["id"], checklist, audience),
        "curve": _curve(phases, duration, ups),
        "updates_open": p["accepted_at"] is not None and s.day >= 1 and p["status"] == "active",
        "past_cutoff": ctx.past_cutoff,
        "cutoff_local": ctx.settings["update_cutoff_local"].strftime("%H:%M"),
        "today": today_up,
        "last_progress": latest,
        "audience": audience,
        # Both sides file their own report; Blue Tokai's counts when both did.
        "can_submit_update": audience in SIDES,
    }


# ── Blue Tokai side (Project module + business admin) ────────────────────────

def _po_facts(p: Any, people: dict[str, list[dict]]) -> dict:
    """Blue Tokai's side of a site, never sent to the vendor portal: who is on
    it, who asked for the PO, and why it ended."""
    return {"people": people.get(str(p["id"]), []), "requested_by": p["requested_by"], "requested_at": p["created_at"],
            "closed_by": p["closed_by"], "closed_at": p["closed_at"], "closed_note": p["closed_note"]}


async def list_projects(session: AsyncSession, tenant_id: str | UUID) -> list[dict]:
    """Every vendor project in the tenant, with live progress and attention flags."""
    ctx = await tenant_context(session, tenant_id)
    rows = await _project_rows(session, tenant_id)
    ups = await _updates_for(session, [r["id"] for r in rows])
    people = await people_on_sites(session, tenant_id)
    return [{**_summary(ctx, r, ups.get(str(r["id"]), [])), **_po_facts(r, people)} for r in rows]


async def waiting_pos(session: AsyncSession, tenant_id: str | UUID) -> list[dict]:
    """The POs the business admin still has to decide, oldest first."""
    rows = [r for r in await _project_rows(session, tenant_id) if r["status"] == "pending"]
    return [{"id": str(r["id"]), "vendor_id": str(r["vendor_id"]),
             **{k: r[k] for k in ("status", "ca_code", "name", "city", "brand", "model", "site_type", "vendor_name",
                                  "start_date", "requested_by")},
             "budget": _num(r["budget_amount"]), "requested_at": r["created_at"]}
            for r in sorted(rows, key=lambda r: r["created_at"])]


async def project_detail_admin(session: AsyncSession, tenant_id: str | UUID, project_id: str) -> dict:
    """One project for the Project team and the business admin, with its log."""
    rows = await _project_rows(session, tenant_id, project_id=project_id)
    if not rows:
        raise _not_found()
    p = rows[0]
    ctx = await tenant_context(session, tenant_id)
    ups = (await _updates_for(session, [p["id"]])).get(str(p["id"]), [])
    phases, duration, _ = _schedule(ctx, p, ups)
    out = await _detail(session, ctx, tenant_id, p, ups, "admin")
    out["updates"] = [e for e in _log_entries(ctx, p, ups, phases, duration)["entries"] if not e["missed"]]
    out["can_submit_update"] = False
    return {**out, **_po_facts(p, await people_on_sites(session, tenant_id))}


def _date_or_422(value: Any, label: str) -> date:
    try:
        return date.fromisoformat(str(value)[:10])
    except (TypeError, ValueError):
        raise _unprocessable(f"{label} must be a date.") from None


def _like(q: str) -> str:
    """A user's search text as an ILIKE pattern, its own wildcards escaped."""
    return "%" + q.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_") + "%"


async def site_options(session: AsyncSession, tenant_id: str | UUID, *, q: str = "", scope: str = "pipeline") -> list[dict]:
    """Sites to allocate to a vendor, searched by CA code, site name or city.

    scope 'pipeline' is the Project module's pipeline (design GFC approved,
    project not done, not launched); 'all' is every live site, including those
    with no CA code yet. Each option carries what the form fills in: name,
    city and model from BD, the approved GFC budget, and the project start date
    with its acceptance state."""
    q = (q or "").strip()[:80]
    rows = (await session.execute(
        text("""
            SELECT s.id, s.code, s.ca_code, s.name, s.city, s.model,
                   (s.design_status = 'approved' AND COALESCE(pr.project_status, s.project_status) <> 'done'
                    AND NOT s.is_launched) AS in_pipeline,
                   pr.initialization_date, pr.initialization_status,
                   b.budget_total AS budget,
                   (SELECT count(*) FROM vendor_projects vp
                     WHERE vp.site_id = s.id AND vp.tenant_id = s.tenant_id AND vp.status IN ('pending', 'active')) AS open_projects
              FROM sites s
              LEFT JOIN project_reviews pr ON pr.site_id = s.id AND pr.tenant_id = s.tenant_id
              LEFT JOIN site_budgets b ON b.site_id = s.id AND b.tenant_id = s.tenant_id
                                      AND b.phase = 'gfc' AND b.status = 'approved'
             WHERE s.tenant_id = :tid AND s.archived_at IS NULL AND s.status NOT IN ('rejected', 'archived')
               AND (:q = '' OR s.ca_code ILIKE :like OR s.name ILIKE :like OR s.city ILIKE :like OR s.code ILIKE :like)
               AND (:scope = 'all' OR (s.design_status = 'approved'
                    AND COALESCE(pr.project_status, s.project_status) <> 'done' AND NOT s.is_launched))
             ORDER BY (s.ca_code IS NULL OR s.ca_code = ''), s.name
             LIMIT 25
        """),
        {"tid": tenant_id, "q": q, "like": _like(q), "scope": "all" if scope == "all" else "pipeline"},
    )).mappings().all()
    return [{
        "site_id": str(r["id"]), "code": r["code"], "ca_code": r["ca_code"] or None, "name": r["name"],
        "city": r["city"], "model": r["model"], "in_pipeline": bool(r["in_pipeline"]),
        "start_date": r["initialization_date"], "start_status": r["initialization_status"] or "pending",
        "budget": _num(r["budget"]), "open_projects": int(r["open_projects"] or 0),
    } for r in rows]


def _start_not_accepted(state: Optional[str]) -> HTTPException:
    if state == "proposed":
        detail = "Accept the project start date first. A site is allocated only after its start date is accepted."
    elif state == "rejected":
        detail = "The project start date was rejected. Set the final date in the Project module first."
    else:
        detail = "This site has no project start date yet. Set and accept it in the Project module first."
    return HTTPException(status_code=status.HTTP_409_CONFLICT, detail=detail)


async def _sync_project_start(session: AsyncSession, *, tenant_id, actor: dict, review: models.ProjectReview,
                              start: date, why: str) -> None:
    """Move the Project module's accepted start date to `start`. Written
    through the ORM so the NSO capture hook sees it (project_start)."""
    if review.initialization_date == start:
        return
    before = review.initialization_date
    review.initialization_date = start
    await session.flush()
    await write_audit_event(
        session, tenant_id=tenant_id, site_id=review.site_id, actor_id=actor["sub"], actor_name=actor.get("name"),
        action="project_initialization_changed", entity_type="project_review", entity_id=review.site_id,
        from_value=str(before) if before else None, to_value=str(start), detail=why,
    )


async def _lock_review(session: AsyncSession, tenant_id, site_id) -> Optional[models.ProjectReview]:
    return (await session.execute(
        select(models.ProjectReview)
        .where(models.ProjectReview.site_id == site_id, models.ProjectReview.tenant_id == tenant_id)
        .with_for_update()
    )).scalar_one_or_none()


async def _allocatable_site(session: AsyncSession, tenant_id, site_id) -> Any:
    """The picked site, locked until commit."""
    try:
        site_uuid = UUID(str(site_id))
    except (TypeError, ValueError):
        raise _unprocessable("Pick the site from the search.") from None
    site = (await session.execute(
        text("""
            SELECT id, ca_code, name, city, model FROM sites
             WHERE id = :sid AND tenant_id = :tid AND archived_at IS NULL AND status NOT IN ('rejected', 'archived')
               FOR UPDATE
        """),
        {"sid": site_uuid, "tid": tenant_id},
    )).mappings().first()
    if not site:
        raise _unprocessable("That site cannot be allocated. It is not in this workspace, or it was rejected or archived.")
    return site


async def create_project(session: AsyncSession, *, tenant_id: str | UUID, actor: dict, body: dict) -> dict:
    """Allocate a site to an active vendor company (issue the PO). It waits for
    the business admin's approval, unless the business admin is the one issuing it.

    The site comes from BD (name, city, model, CA code); the budget is the
    site's approved GFC budget; the start date is the accepted project start
    date. A different start date entered here moves the project start date too.
    """
    vendor = await vendor_service.fetch_vendor(session, tenant_id, body.get("vendor_id"))
    if vendor["status"] != "active":
        raise _unprocessable("Pick an active vendor.")
    site = await _allocatable_site(session, tenant_id, body.get("site_id"))
    brand = body.get("brand") or None
    if brand is not None and brand not in BRANDS:
        raise _unprocessable("Choose BTC or GOT as the brand.")
    po_status = "active" if actor_is_business_admin(actor) else "pending"
    site_type = body.get("site_type") if body.get("site_type") in vendor_service.SITE_TYPES else "non_mall"
    project_id = uuid.uuid4()
    async with transaction(session):
        review = await _lock_review(session, tenant_id, site["id"])
        if review is None or review.initialization_status != "approved" or review.initialization_date is None:
            raise _start_not_accepted(review.initialization_status if review else None)
        start = _date_or_422(body.get("start_date"), "Start date") if body.get("start_date") else review.initialization_date
        busy = (await session.execute(
            text("SELECT 1 FROM vendor_projects WHERE site_id = :sid AND tenant_id = :tid AND status IN ('pending', 'active')"),
            {"sid": site["id"], "tid": tenant_id},
        )).first()
        if busy:
            raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="This site is already allocated to a vendor, or waiting for approval.")
        budget = (await session.execute(
            text("""
                SELECT budget_total FROM site_budgets
                 WHERE site_id = :sid AND tenant_id = :tid AND phase = 'gfc' AND status = 'approved'
            """),
            {"sid": site["id"], "tid": tenant_id},
        )).scalar()
        await _sync_project_start(session, tenant_id=tenant_id, actor=actor, review=review, start=start,
                                  why=f"changed while allocating the site to {vendor['name']}")
        await session.execute(
            text("""
                INSERT INTO vendor_projects (id, tenant_id, vendor_id, site_id, ca_code, name, city, brand, model,
                    site_type, budget_amount, po_date, start_date, created_by, status, approved_at, approved_by)
                VALUES (:id, :tid, CAST(:vid AS uuid), :sid, :ca, :name, :city, :brand, :model,
                    :st, :budget, :pod, :start, :uid, :status,
                    CASE WHEN :status = 'active' THEN now() END, CASE WHEN :status = 'active' THEN CAST(:uid AS uuid) END)
            """),
            {"id": project_id, "tid": tenant_id, "vid": str(vendor["id"]), "sid": site["id"],
             "ca": site["ca_code"] or None, "name": site["name"], "city": site["city"], "brand": brand,
             "model": site["model"], "st": site_type, "budget": budget, "pod": date.today(), "start": start,
             "uid": actor["sub"], "status": po_status},
        )
        await write_audit_event(
            session, tenant_id=tenant_id, site_id=site["id"], actor_id=actor["sub"], actor_name=actor.get("name"),
            action="vendor_po_issued" if po_status == "active" else "vendor_po_requested", entity_type="vendor_project", entity_id=project_id,
            detail=f"{site['name']} to {vendor['name']} starting {start.isoformat()}",
        )
    return {"id": str(project_id), "status": po_status}


async def _lock_open_po(session: AsyncSession, tenant_id, project_id: str) -> Any:
    """The PO's row, locked until commit; refused once it is closed or handed over."""
    rows = await _project_rows(session, tenant_id, project_id=project_id, lock=True)
    if not rows:
        raise _not_found()
    if rows[0]["status"] not in _OPEN:
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="This site is no longer open.")
    return rows[0]


async def _work_started(session: AsyncSession, tenant_id, site_id) -> bool:
    """Whether a daily update was ever filed for the site, under any of its vendors."""
    return (await session.execute(
        text("""
            SELECT 1 FROM vendor_daily_updates d JOIN vendor_projects p ON p.id = d.project_id
             WHERE p.site_id = :sid AND p.tenant_id = :tid LIMIT 1
        """),
        {"sid": site_id, "tid": tenant_id},
    )).first() is not None


async def _audit_po(session: AsyncSession, *, tenant_id, actor: dict, p: Any, action: str, **more) -> None:
    await write_audit_event(
        session, tenant_id=tenant_id, site_id=p["site_id"], actor_id=actor["sub"], actor_name=actor.get("name"),
        action=action, entity_type="vendor_project", entity_id=p["id"], **more,
    )


async def approve_po(session: AsyncSession, *, tenant_id: str | UUID, actor: dict, project_id: str) -> dict:
    """The business admin approves a PO: the vendor sees the site from now on,
    and their time to accept it starts today."""
    async with transaction(session):
        p = await _lock_open_po(session, tenant_id, project_id)
        if p["status"] != "pending":
            raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="This PO is already approved.")
        if (await vendor_service.fetch_vendor(session, tenant_id, p["vendor_id"]))["status"] != "active":
            raise _unprocessable(f"{p['vendor_name']} is suspended. Reactivate it or change the vendor first.")
        await session.execute(
            text("""
                UPDATE vendor_projects SET status = 'active', approved_at = now(), approved_by = :uid, po_date = :d, updated_at = now()
                 WHERE id = :pid AND tenant_id = :tid
            """),
            {"uid": actor["sub"], "d": date.today(), "pid": p["id"], "tid": tenant_id},
        )
        await _audit_po(session, tenant_id=tenant_id, actor=actor, p=p, action="vendor_po_approved", detail=f"{p['name']} to {p['vendor_name']}")
    return await project_detail_admin(session, tenant_id, project_id)


async def _close(session: AsyncSession, *, tenant_id, actor: dict, p: Any, note: str) -> None:
    """End a PO. Its updates and history stay on record; everyone on it is taken
    off, so it leaves their pages and a sign-in that rested on it ends."""
    await session.execute(
        text("""
            UPDATE vendor_projects SET status = 'cancelled', closed_at = now(), closed_by = :uid, closed_note = :note, updated_at = now()
             WHERE id = :pid AND tenant_id = :tid
        """),
        {"uid": actor["sub"], "note": note, "pid": p["id"], "tid": tenant_id},
    )
    await session.execute(text("DELETE FROM vendor_project_members WHERE project_id = :pid AND tenant_id = :tid"),
                          {"pid": p["id"], "tid": tenant_id})


async def close_po(session: AsyncSession, *, tenant_id: str | UUID, actor: dict, project_id: str, reason: str) -> dict:
    """The business admin sends a waiting PO back to Project, or rolls back one
    the vendor already has. Either way the site can be allocated again."""
    note = vendor_service.clean_text(reason, 500)
    if not note:
        raise _unprocessable("Say why, so Project knows what to change.")
    async with transaction(session):
        p = await _lock_open_po(session, tenant_id, project_id)
        await _close(session, tenant_id=tenant_id, actor=actor, p=p, note=note)
        await _audit_po(session, tenant_id=tenant_id, actor=actor, p=p, from_value=p["vendor_name"], detail=note,
                        action="vendor_po_sent_back" if p["status"] == "pending" else "vendor_po_rolled_back")
    return await project_detail_admin(session, tenant_id, project_id)


async def change_vendor(session: AsyncSession, *, tenant_id: str | UUID, actor: dict, project_id: str, body: dict) -> dict:
    """The business admin gives a site to another vendor.

    The current PO is closed and a new one opened, already approved, instead of
    renaming the vendor on it: the new company starts with empty initiation
    details and never sees the previous one's people, history or updates. The
    Blue Tokai people on the site stay on it. The project start date follows a
    new start only while no work has been reported on the site.
    """
    new_id = uuid.uuid4()
    async with transaction(session):
        p = await _lock_open_po(session, tenant_id, project_id)
        vendor = await vendor_service.fetch_vendor(session, tenant_id, body.get("vendor_id"))
        if vendor["status"] != "active" or str(vendor["id"]) == str(p["vendor_id"]):
            raise _unprocessable("Pick another active vendor.")
        start = _date_or_422(body["start_date"], "Start date") if body.get("start_date") else p["start_date"]
        here = {"new": new_id, "old": p["id"], "tid": tenant_id, "uid": actor["sub"]}
        await session.execute(
            text("""
                INSERT INTO vendor_projects (id, tenant_id, vendor_id, site_id, ca_code, name, city, brand, model, site_type,
                    budget_amount, po_date, start_date, created_by, status, approved_at, approved_by)
                SELECT :new, tenant_id, CAST(:vid AS uuid), site_id, ca_code, name, city, brand, model, site_type,
                       COALESCE(budget_amount, po_value), :pod, :start, :uid, 'active', now(), :uid
                  FROM vendor_projects WHERE id = :old AND tenant_id = :tid
            """),
            {**here, "vid": str(vendor["id"]), "pod": date.today(), "start": start},
        )
        await session.execute(
            text(f"""
                INSERT INTO vendor_project_members (project_id, user_id, tenant_id, assigned_by)
                SELECT :new, m.user_id, m.tenant_id, :uid FROM vendor_project_members m JOIN users u ON u.id = m.user_id
                 WHERE m.project_id = :old AND m.tenant_id = :tid AND {CLIENT_SIDE}
            """),  # skipcq: BAN-B608
            here,
        )
        why = vendor_service.clean_text(body.get("reason"), 500)
        await _close(session, tenant_id=tenant_id, actor=actor, p=p, note=f"Moved to {vendor['name']}.{f' {why}' if why else ''}")
        if p["site_id"] and start != p["start_date"] and not await _work_started(session, tenant_id, p["site_id"]):
            review = await _lock_review(session, tenant_id, p["site_id"])
            if review is not None:
                await _sync_project_start(session, tenant_id=tenant_id, actor=actor, review=review, start=start,
                                          why=f"changed while moving the site to {vendor['name']}")
        await _audit_po(session, tenant_id=tenant_id, actor=actor, p={**p, "id": new_id}, action="vendor_changed",
                        from_value=p["vendor_name"], to_value=vendor["name"], detail=why)
    return await project_detail_admin(session, tenant_id, str(new_id))


async def change_start_date(session: AsyncSession, *, tenant_id: str | UUID, actor: dict, project_id: str, start_date: Any) -> dict:
    """Move an allocated site's start date, and the project start date with it.
    Only before the first daily update, so day numbers already on record never
    shift. Once work was reported under an earlier vendor, the project did start,
    so only this vendor's date moves."""
    p = await _lock_open_po(session, tenant_id, project_id)
    start = _date_or_422(start_date, "Start date")
    async with transaction(session):
        has_updates = (await session.execute(
            text("SELECT 1 FROM vendor_daily_updates WHERE project_id = :pid LIMIT 1"), {"pid": p["id"]},
        )).first()
        if has_updates:
            raise HTTPException(status_code=status.HTTP_409_CONFLICT,
                                detail="Daily updates have started, so the start date can no longer move.")
        await session.execute(
            text("UPDATE vendor_projects SET start_date = :s, updated_at = now() WHERE id = :pid AND tenant_id = :tid"),
            {"s": start, "pid": p["id"], "tid": tenant_id},
        )
        if p["site_id"] and not await _work_started(session, tenant_id, p["site_id"]):
            review = await _lock_review(session, tenant_id, p["site_id"])
            if review is not None:
                await _sync_project_start(session, tenant_id=tenant_id, actor=actor, review=review, start=start,
                                          why="changed on the vendor fit-out site")
        await write_audit_event(
            session, tenant_id=tenant_id, site_id=p["site_id"], actor_id=actor["sub"], actor_name=actor.get("name"),
            action="vendor_start_changed", entity_type="vendor_project", entity_id=p["id"],
            from_value=str(p["start_date"]), to_value=str(start),
        )
    return await project_detail_admin(session, tenant_id, project_id)


# ── Vendor portal ────────────────────────────────────────────────────────────

def _label(p: dict) -> str:
    return f"{p['ca_code'] or ''} {p['name']}".strip()


def _days(n: int) -> str:
    return f"{n} day{'' if n == 1 else 's'}"


def _delay_alert(p: dict) -> dict:
    worst = max(p["delayed_phases"], key=lambda d: d["days"])
    more = len(p["delayed_phases"]) - 1
    rest = f" (+{more} more phase{'' if more == 1 else 's'})" if more else ""
    return {"kind": "delay", "project_id": p["id"], "tone": "bad", "tab": None, "action": "Open",
            "title": "Behind schedule:",
            "text": f"{_label(p)}. {worst['name']} is {_days(worst['days'])} past its end day{rest}."}


def _update_alert(p: dict, *, audience: str, past_cutoff: bool, cutoff: str) -> Optional[dict]:
    """Each side is told to file its own report for today until it has. A day
    counts as missed only when neither side filed."""
    if audience not in SIDES or audience in p["sides_today"]:
        return None
    missed = p["missed"]
    tail = f" {_days(missed)} missed in a row." if missed else ""
    due = "overdue" if past_cutoff else f"due by {cutoff}"
    return {"kind": "update", "project_id": p["id"], "tone": "bad" if past_cutoff else "", "tab": "update",
            "action": "Update now", "title": f"Daily update {due}:", "text": f"{_label(p)}.{tail}"}


def _home_alerts(p: dict, *, audience: str, past_cutoff: bool, cutoff: str) -> list[dict]:
    """The to-dos and warnings a site shows on the portal home."""
    if p["schedule_status"] == "po":
        if audience != "vendor":
            return []
        return [{"kind": "po", "project_id": p["id"], "tone": "warn", "tab": "init", "action": "Open",
                 "title": "New site allocated:", "text": f"{_label(p)}. Accept it to confirm you will start on the agreed date."}]
    if p["status"] != "active" or p["day"] < 1:
        return []
    out = [_delay_alert(p)] if p["delayed_phases"] else []
    update = _update_alert(p, audience=audience, past_cutoff=past_cutoff, cutoff=cutoff)
    return [*out, update] if update else out


def _home_kpis(projects: list[dict], alerts: list[dict]) -> dict:
    """The four counters at the top of the portal home."""
    return {
        "active_sites": sum(1 for p in projects if p["status"] == "active" and p["schedule_status"] != "po"),
        "updates_due": sum(1 for a in alerts if a["kind"] == "update"),
        "pos_to_accept": sum(1 for p in projects if p["schedule_status"] == "po"),
        "late_sites": sum(1 for p in projects if p["schedule_status"] == "late" or p["delayed_phases"]),
    }


async def vendor_home(session: AsyncSession, *, tenant_id: str | UUID, user: dict) -> dict:
    """KPIs, today's to-dos and every site this person works on."""
    audience = audience_for(user)
    ctx = await tenant_context(session, tenant_id)
    rows = await _project_rows(session, tenant_id, **_portal_scope(user))
    ups = await _updates_for(session, [r["id"] for r in rows])
    projects = [_summary(ctx, r, ups.get(str(r["id"]), [])) for r in rows]
    cutoff = ctx.settings["update_cutoff_local"].strftime("%H:%M")
    alerts = [a for p in projects for a in _home_alerts(p, audience=audience, past_cutoff=ctx.past_cutoff, cutoff=cutoff)]
    return {"kpis": _home_kpis(projects, alerts), "alerts": alerts, "projects": projects, "audience": audience}


async def my_allocated_sites(session: AsyncSession, *, tenant_id: str | UUID, user_id: str | UUID) -> list[dict]:
    """The open sites a Blue Tokai person is allocated to, for the bell in the
    Matrix header, with today's update still to file first."""
    rows = [r for r in await _project_rows(session, tenant_id, member_id=str(user_id)) if r["status"] == "active"]
    if not rows:
        return []
    ctx = await tenant_context(session, tenant_id)
    ups = await _updates_for(session, [r["id"] for r in rows])
    out = []
    for r in rows:
        p = _summary(ctx, r, ups.get(str(r["id"]), []))
        waiting = p["schedule_status"] == "po"
        out.append({**{k: p[k] for k in ("id", "ca_code", "name", "city", "vendor_name", "missed", "start_date", "updated_today")},
                    "waiting_for_vendor": waiting,
                    "update_due": not waiting and p["day"] >= 1 and "client" not in p["sides_today"]})
    return sorted(out, key=lambda p: not p["update_due"])


async def _vendor_project(session: AsyncSession, tenant_id, user: dict, project_id: str, *, lock: bool = False) -> Any:
    rows = await _project_rows(session, tenant_id, **_portal_scope(user), project_id=project_id, lock=lock)
    if not rows:
        raise _not_found()
    return rows[0]


async def vendor_project_detail(session: AsyncSession, *, tenant_id: str | UUID, user: dict, project_id: str) -> dict:
    """One of this person's sites."""
    p = await _vendor_project(session, tenant_id, user, project_id)
    ctx = await tenant_context(session, tenant_id)
    ups = (await _updates_for(session, [p["id"]])).get(str(p["id"]), [])
    return await _detail(session, ctx, tenant_id, p, ups, audience_for(user))


async def vendor_update_log(session: AsyncSession, *, tenant_id: str | UUID, user: dict, project_id: str) -> dict:
    """The daily-update log, including days with no update."""
    p = await _vendor_project(session, tenant_id, user, project_id)
    ctx = await tenant_context(session, tenant_id)
    ups = (await _updates_for(session, [p["id"]])).get(str(p["id"]), [])
    phases, duration, _ = _schedule(ctx, p, ups)
    return _log_entries(ctx, p, ups, phases, duration)


async def accept_po(session: AsyncSession, *, tenant_id: str | UUID, actor: dict, project_id: str) -> dict:
    """The vendor team accepts the allocation. The start date is the accepted
    project start date set by the client; the vendor does not change it."""
    if audience_for(actor) != "vendor":
        raise _forbidden("The vendor accepts the site.")
    p = await _vendor_project(session, tenant_id, actor, project_id)
    if p["accepted_at"] is not None:
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="This site is already accepted.")
    if p["status"] != "active":
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="This site is no longer open.")
    async with transaction(session):
        res = await session.execute(
            text("""
                UPDATE vendor_projects SET accepted_at = now(), accepted_by = :uid, updated_at = now()
                 WHERE id = CAST(:pid AS uuid) AND tenant_id = :tid AND accepted_at IS NULL AND status = 'active'
            """),
            {"uid": actor["sub"], "pid": str(p["id"]), "tid": tenant_id},
        )
        if getattr(res, "rowcount", 0) == 0:
            raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="This site was accepted or taken back just now. Reload the page.")
        await write_audit_event(
            session, tenant_id=tenant_id, site_id=p["site_id"], actor_id=actor["sub"], actor_name=actor.get("name"),
            action="vendor_po_accepted", entity_type="vendor_project", entity_id=p["id"],
            detail=f"start={p['start_date'].isoformat()}",
        )
    return await vendor_project_detail(session, tenant_id=tenant_id, user=actor, project_id=project_id)


async def _change_initiation(session: AsyncSession, *, tenant_id, actor: dict, p: Any, fields: dict, ticks: dict[str, bool],
                             labels: dict[str, str]) -> None:
    """Write the changed details and ticks with one history entry each, plus one
    line for the site's activity feed. The caller holds the project row lock, so
    the 'from' values are the ones being replaced."""
    if not fields and not ticks:
        return
    by = {"tenant_id": tenant_id, "actor_id": actor["sub"], "actor_name": actor.get("name"),
          "entity_type": "vendor_project", "entity_id": p["id"]}
    async with transaction(session):
        if fields:
            await session.execute(
                text("""
                    UPDATE vendor_projects SET supervisor_name = :supervisor_name, supervisor_phone = :supervisor_phone,
                           crew_size = :crew_size, delivery_plan = :delivery_plan, updated_at = now()
                     WHERE id = CAST(:pid AS uuid) AND tenant_id = :tid
                """),
                {**{f: p[f] for f in _INITIATION}, **fields, "pid": str(p["id"]), "tid": tenant_id},
            )
        for f, value in fields.items():
            await write_audit_event(
                session, **by, site_id=None, action=_INITIATION_CHANGED, field_name=f, detail=_INITIATION[f],
                from_value=None if p[f] is None else str(p[f]), to_value=None if value is None else str(value),
            )
        for item_id, checked in ticks.items():
            await session.execute(
                text("""
                    INSERT INTO vendor_project_checks (project_id, item_id, checked, checked_by, checked_at)
                    VALUES (CAST(:pid AS uuid), CAST(:iid AS uuid), :c, :uid, now())
                    ON CONFLICT (project_id, item_id) DO UPDATE SET checked = EXCLUDED.checked,
                        checked_by = EXCLUDED.checked_by, checked_at = now()
                """),
                {"pid": str(p["id"]), "iid": item_id, "c": checked, "uid": actor["sub"]},
            )
            await write_audit_event(
                session, **by, site_id=None, action=_INITIATION_CHANGED, field_name=f"check:{item_id}", detail=labels[item_id],
                from_value="Not ticked" if checked else "Ticked", to_value="Ticked" if checked else "Not ticked",
            )
        await write_audit_event(session, **by, site_id=p["site_id"], action="vendor_initiation_saved")


def _sent_details(p: Any, body: dict, *, client: bool) -> dict:
    """The details in ``body``, cleaned, once this side may change them: the
    vendor team until every detail is in, Blue Tokai staff from then on."""
    locked = initiation_locked(p)
    if locked and not client:
        raise HTTPException(status_code=status.HTTP_409_CONFLICT,
                            detail="These details are complete. Only the client's team can change them now.")
    sent = {f: body[f] for f in _INITIATION if f in body}
    if sent and client and not locked:
        raise HTTPException(status_code=status.HTTP_409_CONFLICT,
                            detail="The vendor has not filled in these details yet. You can change them once they are complete.")
    for f, limit in (("supervisor_name", 120), ("supervisor_phone", 40), ("delivery_plan", 4000)):
        if f in sent:
            sent[f] = vendor_service.clean_text(sent[f], limit)
    if sent.get("crew_size") is not None:
        sent["crew_size"] = max(1, min(500, sent["crew_size"]))
    blank = next((f for f, v in sent.items() if v is None), None)
    if blank and client:
        raise _unprocessable(f"{_INITIATION[blank]} cannot be empty.")
    return sent


async def save_initiation(session: AsyncSession, *, tenant_id: str | UUID, actor: dict, project_id: str, body: dict) -> dict:
    """People on site, delivery plan and the mobilisation checklist. Only what
    ``body`` holds and what differs is written.

    The vendor team fills in the details and ticks its own items until every
    detail is in. From then on only Blue Tokai staff change them, and they may
    not blank one (that would hand it back to the vendor). Blue Tokai staff tick
    their own items at any time. Ticks on any other item are ignored.
    """
    audience = audience_for(actor)
    client = audience == "client"
    p = await _vendor_project(session, tenant_id, actor, project_id, lock=True)
    sent = _sent_details(p, body, client=client)
    kinds = {"mobilisation_brand"} if client else {"mobilisation_vendor"}
    if client and initiation_locked(p):
        kinds.add("mobilisation_vendor")
    items = {it["item_id"]: it for it in await _checklist_for(session, tenant_id, p["id"], audience) if it["kind"] in kinds}
    await _change_initiation(
        session, tenant_id=tenant_id, actor=actor, p=p,
        fields={f: v for f, v in sent.items() if v != p[f]},
        ticks={i: bool(c) for i, c in (body.get("checks") or {}).items() if i in items and bool(c) != items[i]["checked"]},
        labels={i: it["label"] for i, it in items.items()},
    )
    return await vendor_project_detail(session, tenant_id=tenant_id, user=actor, project_id=project_id)


async def submit_today(session: AsyncSession, *, tenant_id: str | UUID, actor: dict, project_id: str, body: dict) -> dict:
    """Create or edit the caller's side's report for TODAY (no backfill). Blue
    Tokai staff file the client report, the vendor team the vendor report; each
    side edits only its own. Progress is cumulative % per phase, clamped to
    0..100; phases not sent keep their last counted value."""
    side = audience_for(actor)
    # Locked: the day number below comes from the start date, which must not
    # move (change_start_date) before this update is saved.
    p = await _vendor_project(session, tenant_id, actor, project_id, lock=True)
    ctx = await tenant_context(session, tenant_id)
    ups = (await _updates_for(session, [p["id"]])).get(str(p["id"]), [])
    phases, _, s = _schedule(ctx, p, ups)
    if not (p["accepted_at"] is not None and s.day >= 1 and p["status"] == "active"):
        raise _unprocessable("Daily updates are not open for this site.")
    sent = body.get("progress") or {}
    last = ups[-1]["progress"] if ups else {}
    progress = {}
    for ph in phases:
        raw = sent.get(ph.key, last.get(ph.key, 0))
        try:
            progress[ph.key] = max(0, min(100, int(round(float(raw)))))
        except (TypeError, ValueError):
            progress[ph.key] = int(last.get(ph.key, 0) or 0)
    try:
        manpower = max(0, min(5000, int(body.get("manpower") or 0)))
    except (TypeError, ValueError):
        manpower = 0
    params = {
        "tid": tenant_id, "pid": str(p["id"]), "d": ctx.today, "dn": s.day, "mp": manpower,
        "sup": bool(body.get("supervisor_on_site")), "ppe": bool(body.get("ppe_ok")),
        "mat": vendor_service.clean_text(body.get("material"), 300),
        "note": vendor_service.clean_text(body.get("note"), 1000) or "Work in progress",
        "hin": vendor_service.clean_text(body.get("hindrance_text"), 1000),
        "uid": actor["sub"], "late": ctx.past_cutoff, "side": side,
    }
    async with transaction(session):
        update_id = (await session.execute(
            text("""
                INSERT INTO vendor_daily_updates (tenant_id, project_id, report_date, day_no, manpower, supervisor_on_site,
                    ppe_ok, material, note, hindrance_text, submitted_at, submitted_by, submitted_late, side)
                VALUES (:tid, CAST(:pid AS uuid), :d, :dn, :mp, :sup, :ppe, :mat, :note, :hin, now(), :uid, :late, :side)
                ON CONFLICT (project_id, report_date, side) DO UPDATE SET
                    manpower = EXCLUDED.manpower, supervisor_on_site = EXCLUDED.supervisor_on_site, ppe_ok = EXCLUDED.ppe_ok,
                    material = EXCLUDED.material, note = EXCLUDED.note,
                    hindrance_text = COALESCE(EXCLUDED.hindrance_text, vendor_daily_updates.hindrance_text),
                    submitted_at = now(), submitted_by = EXCLUDED.submitted_by, submitted_late = EXCLUDED.submitted_late
                RETURNING id
            """),
            params,
        )).scalar()
        for key, pct in progress.items():
            await session.execute(
                text("""
                    INSERT INTO vendor_update_progress (update_id, phase_key, percent) VALUES (:uid, :k, :p)
                    ON CONFLICT (update_id, phase_key) DO UPDATE SET percent = EXCLUDED.percent
                """),
                {"uid": update_id, "k": key, "p": pct},
            )
        await write_audit_event(
            session, tenant_id=tenant_id, site_id=p["site_id"], actor_id=actor["sub"], actor_name=actor.get("name"),
            action="vendor_daily_update", entity_type="vendor_project", entity_id=p["id"],
            detail=f"side={side} day={s.day} overall={round(overall_pct(phases, progress), 1)}",
        )
    return await vendor_project_detail(session, tenant_id=tenant_id, user=actor, project_id=project_id)
