"""Vendor fit-out on a template: POs with a vendor on each stage, daily updates,
stage approvals, payments, the checklist and the business admin's notifications.

``overview`` returns every site in the shape the screens use
(frontend/src/modules/project/fitout), dates and money as they were entered; the
screens work out progress, moved dates and lateness from them. Every write
returns the site as it now is and one sentence that says what was done, which is
also its line in the site's history (audit_logs).

Who does what, checked here against the role the person is acting in, because
the route guards let the business admin through everywhere:

* a project executive prepares a PO; the one allocated to the site files its
  daily updates, asks for payments and sends a stage back for approval;
* the project supervisor approves POs, stages and payments, deletes a PO nothing
  was paid on, and picks the executive and each stage's vendor;
* the business admin releases payments, closes notifications and keeps the
  template and the vendor list.

Every write first locks the site's row, so two people can never act on the same
state. POs from before the template (``template_version`` empty) belong to
vendor_project_service and never appear here.
"""
from __future__ import annotations

import json
import uuid
from datetime import date, datetime
from decimal import Decimal
from typing import Any, Iterable, Optional
from uuid import UUID
from zoneinfo import ZoneInfo

from fastapi import HTTPException, status
from sqlalchemy import select, text
from sqlalchemy.ext.asyncio import AsyncSession

from app.db import models
from app.db.session import transaction
from app.domain import fitout_plan as rules
from app.services import vendor_service
from app.services._common import actor_is_business_admin
from app.services.audit_service import write_audit_event
from app.services.auth_repo import IN_PROJECT

HELD = "held"           # the amount held back until handover: stage 0 in the database
_LOG = "vendor_fitout"  # audit_logs.entity_type of the lines that make up a site's history
_TYPE = {"non_mall": "Non-mall", "mall": "Mall"}
_ONLY = {"executive": "Only a project executive does this.", "supervisor": "Only the project supervisor does this.",
         "business_admin": "Only the business admin does this."}


def _refuse(code: int, detail: str) -> HTTPException:
    return HTTPException(status_code=code, detail=detail)


def _conflict(detail: str) -> HTTPException:
    return _refuse(status.HTTP_409_CONFLICT, detail)


def _invalid(detail: str) -> HTTPException:
    return _refuse(status.HTTP_422_UNPROCESSABLE_ENTITY, detail)


def _need(actor: dict, *roles: str) -> None:
    if actor.get("role") not in roles:
        raise _refuse(status.HTTP_403_FORBIDDEN, _ONLY[roles[0]])


def _need_executive_of(actor: dict, site: dict) -> None:
    if actor.get("role") != "executive" or str(actor["sub"]) != site["executiveId"]:
        raise _refuse(status.HTTP_403_FORBIDDEN, "Only the executive allocated to this site does this.")


def _brand(model: Optional[str]) -> Optional[str]:
    """The brand of a site's model: GotTea is GOT, any other named one BTC."""
    name = (model or "").strip().lower()
    return "GOT" if name.startswith("got") else "BTC" if name and name != "others" else None


def _reason(value: Any, ask: str = "Say why it goes back.") -> str:
    reason = vendor_service.clean_text(value, 500)
    if not reason:
        raise _invalid(ask)
    return reason


def _named(number: str) -> str:
    """'PO CA-365/1'; a number that already says PO is left as it is."""
    return number if number.lower().startswith("po") else f"PO {number}"


async def _rows(session: AsyncSession, sql: str, **params: Any) -> list[Any]:
    # Every sql here is a constant of this file, never request data.
    return list((await session.execute(text(sql), params)).mappings().all())


def _json(value: Any) -> Any:
    return json.loads(value) if isinstance(value, str) else value


async def _zone(session: AsyncSession, tenant_id: str | UUID) -> ZoneInfo:
    try:
        return ZoneInfo((await vendor_service.get_settings(session, tenant_id))["timezone"])
    except Exception:  # noqa: BLE001 — a bad zone name falls back, never breaks
        return ZoneInfo("Asia/Kolkata")


# ── Reading ──────────────────────────────────────────────────────────────────

# Sites with a PO, and those on the way to one: GFC in review or approved, not
# done or launched, and without a PO of the earlier kind.
_SITES = """
    SELECT s.id, s.ca_code, s.name, s.city, s.model, COALESCE(d.gfc_decided_at, s.design_approved_at) AS gfc_at, s.design_status,
           r.initialization_date, r.initialization_status, b.budget_total,
           p.id AS po_id, p.status, p.po_number, p.site_type, p.brand, p.budget_amount, p.po_date, p.start_date, p.template_version,
           p.approved_at, p.closed_at, p.closed_note, ex.id AS executive_id, ex.name AS executive, ex.email AS executive_email,
           (SELECT count(*) FROM vendor_projects n WHERE n.site_id = s.id AND n.tenant_id = s.tenant_id AND n.template_version IS NOT NULL) AS pos,
           COALESCE(asker.name, asker.email) AS issued_by, COALESCE(ok.name, ok.email) AS approved_by, COALESCE(no.name, no.email) AS closed_by
      FROM sites s
      LEFT JOIN project_reviews r ON r.site_id = s.id AND r.tenant_id = s.tenant_id
      LEFT JOIN design_reviews d ON d.site_id = s.id AND d.tenant_id = s.tenant_id AND d.gfc_status = 'approved'
      LEFT JOIN site_budgets b ON b.site_id = s.id AND b.tenant_id = s.tenant_id AND b.phase = 'gfc' AND b.status = 'approved'
      LEFT JOIN LATERAL (
            SELECT * FROM vendor_projects vp
             WHERE vp.site_id = s.id AND vp.tenant_id = s.tenant_id AND vp.template_version IS NOT NULL
             ORDER BY (vp.status = 'cancelled'), vp.created_at DESC LIMIT 1) p ON true
      -- The executive on the PO. Before there is one, whoever has the site in the Project module now
      -- (project_reviews.allocated_to still names someone it was taken back from).
      LEFT JOIN users ex ON ex.id = CASE WHEN p.status <> 'cancelled' THEN p.executive_id ELSE (
                            SELECT g.delegate_user_id FROM site_delegations g
                             WHERE g.site_id = s.id AND g.tenant_id = s.tenant_id AND g.module = 'project' AND g.revoked_at IS NULL
                             ORDER BY g.granted_at DESC LIMIT 1) END
                        AND (p.status <> 'cancelled' OR (ex.role = 'executive' AND ex.is_active))
      LEFT JOIN users asker ON asker.id = p.created_by
      LEFT JOIN users ok ON ok.id = p.approved_by
      LEFT JOIN users no ON no.id = p.closed_by
     WHERE s.tenant_id = :tid AND (CAST(:sid AS uuid) IS NULL OR s.id = CAST(:sid AS uuid))
       AND (p.status <> 'cancelled'
            OR (s.archived_at IS NULL AND s.status NOT IN ('rejected', 'archived') AND NOT s.is_launched
                AND s.design_status IN ('gfc_pending', 'approved') AND COALESCE(r.project_status, s.project_status) <> 'done'
                AND NOT EXISTS (SELECT 1 FROM vendor_projects old
                                 WHERE old.site_id = s.id AND old.tenant_id = s.tenant_id AND old.template_version IS NULL
                                   AND old.status IN ('pending', 'active'))))
     ORDER BY s.name, s.id
"""

# What hangs on a PO. The first column is the PO it belongs to.
_STAGES = """
    SELECT g.project_id, g.stage, g.vendor_id, g.status, g.decided_at, g.reason, COALESCE(u.name, u.email) AS decided_by
      FROM vendor_project_stages g LEFT JOIN users u ON u.id = g.decided_by
     WHERE g.project_id = ANY(:pos) ORDER BY g.stage
"""
_PAYMENTS = """
    SELECT m.project_id, m.stage, m.vendor_id, m.earlier, m.amount, m.note, m.asked_at, m.checked_at, m.released_at, m.back_at, m.back_reason,
           COALESCE(a.name, a.email) AS asked_by, COALESCE(c.name, c.email) AS checked_by,
           COALESCE(r.name, r.email) AS released_by, COALESCE(b.name, b.email) AS back_by
      FROM vendor_stage_payments m LEFT JOIN users a ON a.id = m.asked_by LEFT JOIN users c ON c.id = m.checked_by
      LEFT JOIN users r ON r.id = m.released_by LEFT JOIN users b ON b.id = m.back_by
     WHERE m.project_id = ANY(:pos) ORDER BY m.earlier DESC, m.released_at
"""
_CHECKS = """
    SELECT k.project_id, k.item, k.checked_at, COALESCE(u.name, u.email) AS checked_by
      FROM vendor_fitout_checks k LEFT JOIN users u ON u.id = k.checked_by WHERE k.project_id = ANY(:pos)
"""
_NOTICES = """
    SELECT n.project_id, n.id, n.title, n.vendor, n.stage, n.body, n.sent_at, n.closed_at, COALESCE(u.name, u.email) AS sent_by
      FROM vendor_notices n LEFT JOIN users u ON u.id = n.sent_by WHERE n.project_id = ANY(:pos) ORDER BY n.sent_at DESC
"""
_REPORTS = """
    SELECT d.project_id, d.report_date, d.submitted_at, d.activities, d.answers, COALESCE(u.name, u.email) AS submitted_by
      FROM vendor_daily_updates d LEFT JOIN users u ON u.id = d.submitted_by
     WHERE d.project_id = ANY(:pos) ORDER BY d.report_date DESC
"""
# Reads idx_audit_logs_vendor_fitout.
_HISTORY = """
    SELECT l.entity_id AS project_id, l.created_at, l.detail, COALESCE(l.actor_name, u.name, u.email) AS by_name
      FROM audit_logs l LEFT JOIN users u ON u.id = l.actor_id
     WHERE l.entity_id = ANY(:pos) AND l.entity_type = 'vendor_fitout' ORDER BY l.created_at DESC, l.id
"""


async def _of_pos(session: AsyncSession, sql: str, pos: list[UUID]) -> dict[UUID, list[Any]]:
    out: dict[UUID, list[Any]] = {}
    for r in await _rows(session, sql, pos=pos) if pos else []:
        out.setdefault(r["project_id"], []).append(r)
    return out


def _payment_out(m: Any, step: Any) -> dict:
    return {
        "vendorId": str(m["vendor_id"]), "amount": float(m["amount"]), "note": m["note"] or "", "asked": step(m["asked_by"], m["asked_at"]),
        "checked": step(m["checked_by"], m["checked_at"]),
        "back": {**step(m["back_by"], m["back_at"]), "reason": m["back_reason"]} if m["back_at"] else None,
        **({"releasedOn": step(None, m["released_at"])["on"], "by": m["released_by"]} if m["released_at"] else {}),
    }


def _payments_out(rows: list[Any], step: Any) -> dict:
    """{stage: the payment it is at now}, each with those before it, to vendors the stage was taken from."""
    before: dict[Any, list[dict]] = {}
    now = {}
    for m in rows:
        key, p = m["stage"] or HELD, _payment_out(m, step)
        if m["earlier"]:
            before.setdefault(key, []).append(p)
        else:
            now[key] = {**p, "before": before.get(key, [])}
    return now


async def _sites(session: AsyncSession, tenant_id: str | UUID, zone: ZoneInfo, *, site_id: str | UUID | None = None) -> list[dict]:
    """The tenant's sites, or one, as the screens use them."""
    # ponytail: every report and history line of every site is sent. Leave out those of
    # launched sites, to be loaded when one is opened, if the page gets slow.
    rows = await _rows(session, _SITES, tid=tenant_id, sid=site_id)
    pos = [r["po_id"] for r in rows if r["po_id"] and r["status"] != "cancelled"]
    stages, payments, checks, notices, reports, history = [
        await _of_pos(session, sql, pos) for sql in (_STAGES, _PAYMENTS, _CHECKS, _NOTICES, _REPORTS, _HISTORY)]

    def on(at: Optional[datetime]) -> Optional[date]:
        return at.astimezone(zone).date() if at else None

    def step(by: Optional[str], at: Optional[datetime]) -> Optional[dict]:
        return {"by": by or "A former user", "on": on(at)} if at else None

    def out(r: Any) -> dict:
        po = r["po_id"] if r["po_id"] and r["status"] != "cancelled" else None
        of = {name: found.get(po, []) for name, found in
              (("stages", stages), ("payments", payments), ("checks", checks), ("notices", notices), ("reports", reports), ("history", history))}
        budget = r["budget_amount"] if po and r["budget_amount"] is not None else r["budget_total"]
        return {
            "id": str(r["id"]), "caCode": r["ca_code"] or None, "name": r["name"], "city": r["city"],
            "siteType": r["site_type"], "brand": r["brand"] or _brand(r["model"]), "budget": float(budget) if budget else None,
            "gfcOn": on(r["gfc_at"]) if po or r["design_status"] == "approved" else None,
            "startDate": r["start_date"] if po else r["initialization_date"],
            "startStatus": "approved" if po else r["initialization_status"] or "pending",
            "po": {"id": str(po), "number": r["po_number"], "status": r["status"], "issuedOn": r["po_date"], "issuedBy": r["issued_by"], "template": r["template_version"],
                   "approvedOn": on(r["approved_at"]), "approvedBy": r["approved_by"]} if po else None,
            # What the next PO is called unless they type another number.
            "nextNumber": f"{r['ca_code']}/{r['pos'] + 1}" if r["ca_code"] and not po else "",
            "sentBack": None if po or not r["po_id"] else {**step(r["closed_by"], r["closed_at"]), "reason": r["closed_note"], "deleted": bool(r["approved_at"])},
            "executiveId": str(r["executive_id"]) if r["executive_id"] else None,
            "executive": r["executive"] or r["executive_email"],
            "vendorIds": {g["stage"]: str(g["vendor_id"]) for g in of["stages"]},
            "signoff": {g["stage"]: {"status": g["status"], **step(g["decided_by"], g["decided_at"]), "reason": g["reason"]}
                        for g in of["stages"] if g["status"]},
            "payments": _payments_out(of["payments"], step),
            "checks": {k["item"]: step(k["checked_by"], k["checked_at"]) for k in of["checks"]},
            "notices": [{"id": str(n["id"]), **step(n["sent_by"], n["sent_at"]), "title": n["title"], "vendor": n["vendor"], "stage": n["stage"],
                         "text": n["body"], "closedOn": on(n["closed_at"])} for n in of["notices"]],
            "reports": [{"on": d["report_date"], "filledOn": on(d["submitted_at"]), "by": d["submitted_by"] or "A former user",
                         "tasks": _json(d["activities"]) or [], "answers": _json(d["answers"]) or {}} for d in of["reports"]],
            "log": [{**step(h["by_name"], h["created_at"]), "text": h["detail"]} for h in of["history"]],
        }

    return [out(r) for r in rows]


async def _templates(session: AsyncSession, tenant_id: str | UUID, zone: ZoneInfo) -> list[dict]:
    """The versions some PO follows and the latest, oldest first. Version 1 is the
    Projects Tracker sheet, written the first time anyone looks."""
    found = await _rows(session, """
        SELECT t.version, t.body, t.saved_at, COALESCE(u.name, u.email) AS saved_by
          FROM vendor_fitout_templates t LEFT JOIN users u ON u.id = t.saved_by
         WHERE t.tenant_id = :tid
           AND (t.version = (SELECT max(version) FROM vendor_fitout_templates WHERE tenant_id = :tid)
                OR t.version IN (SELECT template_version FROM vendor_projects WHERE tenant_id = :tid))
         ORDER BY t.version
    """, tid=tenant_id)
    if not found:
        async with transaction(session):
            await session.execute(text("""
                INSERT INTO vendor_fitout_templates (tenant_id, version, body) VALUES (:tid, 1, CAST(:body AS jsonb))
                ON CONFLICT DO NOTHING
            """), {"tid": tenant_id, "body": json.dumps(rules.SHEET)})
        return [{**rules.SHEET, "version": 1}]
    return [{**_json(t["body"]), "version": t["version"], "by": t["saved_by"],
             "savedOn": t["saved_at"].astimezone(zone).date() if t["saved_at"] else None} for t in found]


async def _vendors(session: AsyncSession, tenant_id: str | UUID, *, details: bool) -> list[dict]:
    """The vendor list. Contacts, tax numbers and addresses go to the business admin only."""
    return [{
        "id": str(v["id"]), "name": v["name"], "removed": v["status"] != "active",
        **({"vendorCode": v["vendor_code"] or "", "zone": v["zone"] or "", "contactName": v["contact_name"] or "",
            "contactPhone": v["contact_phone"] or "", "contactEmail": v["contact_email"] or "", "gstin": v["gstin"] or "",
            "pan": v["pan"] or "", "address": v["address"] or ""} if details else {}),
    } for v in await _rows(session, "SELECT * FROM vendors WHERE tenant_id = :tid ORDER BY lower(name), id", tid=tenant_id)]


async def _executives(session: AsyncSession, tenant_id: str | UUID) -> list[dict]:
    """The project executives a site can be allocated to."""
    found = await _rows(session, f"""
        SELECT u.id, COALESCE(u.name, u.email) AS name FROM users u
         WHERE u.tenant_id = :tid AND u.role = 'executive' AND ({IN_PROJECT}) ORDER BY 2, 1
    """, tid=tenant_id)  # skipcq: BAN-B608
    return [{"id": str(u["id"]), "name": u["name"]} for u in found]


async def overview(session: AsyncSession, *, tenant_id: str | UUID, user: dict) -> dict:
    """Everything the fit-out screens show. ``earlier`` counts the POs from before
    the template, and those of them that wait for the business admin."""
    zone = await _zone(session, tenant_id)
    earlier = await _rows(session, """
        SELECT count(*) AS count, count(*) FILTER (WHERE status = 'pending') AS waiting FROM vendor_projects
         WHERE tenant_id = :tid AND template_version IS NULL
    """, tid=tenant_id)
    return {
        "me": {"id": str(user["sub"]), "name": user.get("name") or user.get("email") or "You"},
        "today": datetime.now(zone).date(), "earlier": dict(earlier[0]),
        "sites": await _sites(session, tenant_id, zone), "templates": await _templates(session, tenant_id, zone),
        "vendors": await _vendors(session, tenant_id, details=actor_is_business_admin(user)),
        "executives": await _executives(session, tenant_id),
    }


async def waiting_for_admin(session: AsyncSession, tenant_id: str | UUID) -> int:
    """How many payments wait for the business admin's release and notifications for their reading."""
    found = await _rows(session, """
        SELECT (SELECT count(*) FROM vendor_stage_payments m JOIN vendor_projects p ON p.id = m.project_id
                 WHERE p.tenant_id = :tid AND p.status = 'active' AND m.checked_at IS NOT NULL AND m.back_at IS NULL AND m.released_at IS NULL)
             + (SELECT count(*) FROM vendor_notices n JOIN vendor_projects p ON p.id = n.project_id
                 WHERE p.tenant_id = :tid AND p.status <> 'cancelled' AND n.closed_at IS NULL) AS n
    """, tid=tenant_id)
    return found[0]["n"]


# ── Writing ──────────────────────────────────────────────────────────────────

class _Change:
    """One write on one site, inside the caller's transaction: the site as it
    stands with its row locked, and what every write needs around it."""

    def __init__(self, session: AsyncSession, tenant_id: str | UUID, actor: dict, zone: ZoneInfo, site: dict, templates: list[dict]):
        self.session, self.tenant_id, self.actor, self.zone, self.site = session, tenant_id, actor, zone, site
        self.today = datetime.now(zone).date()
        version = site["po"]["template"] if site["po"] else templates[-1]["version"]
        self.template = next(t for t in templates if t["version"] == version)

    @classmethod
    async def on(cls, session: AsyncSession, tenant_id: str | UUID, actor: dict, site_id: str | UUID, *, po: Optional[str] = None) -> "_Change":
        """Lock the site. ``po`` is the status its PO must have, or 'open' for either."""
        zone = await _zone(session, tenant_id)
        await session.execute(text("SELECT 1 FROM sites WHERE id = :sid AND tenant_id = :tid FOR UPDATE"), {"sid": site_id, "tid": tenant_id})
        found = await _sites(session, tenant_id, zone, site_id=site_id)
        if not found:
            raise _refuse(status.HTTP_404_NOT_FOUND, "Site not found.")
        now = found[0]["po"]["status"] if found[0]["po"] else None
        if po and (not now or po not in ("open", now)):
            raise _conflict("This site has no PO." if not now else "This PO is already approved." if now == "active"
                            else "The PO for this site is not approved yet.")
        return cls(session, tenant_id, actor, zone, found[0], await _templates(session, tenant_id, zone))

    async def run(self, sql: str, **params: Any) -> None:
        """Run a statement with the PO, the person and the tenant filled in."""
        po = UUID(self.site["po"]["id"]) if self.site["po"] else None
        await self.session.execute(text(sql), {"po": po, "uid": self.actor["sub"], "tid": self.tenant_id, **params})

    async def _audit(self, **row: Any) -> None:
        await write_audit_event(self.session, tenant_id=self.tenant_id, site_id=self.site["id"], actor_id=self.actor["sub"],
                                actor_name=self.actor.get("name"), flush=True, **row)

    async def done(self, action: str, sentence: str) -> dict:
        """Write the line in the site's history and return the site as it is now."""
        await self._audit(action=f"vendor_fitout_{action}", entity_type=_LOG, entity_id=self.site["po"]["id"], detail=sentence)
        return {"text": sentence, "site": (await _sites(self.session, self.tenant_id, self.zone, site_id=self.site["id"]))[0]}

    def plan(self) -> dict:
        """The site's dates as its reports leave them."""
        return rules.schedule(self.template, self.site["siteType"], self.site["startDate"], rules.work_of(self.site["reports"]))

    def stage(self, number: int) -> dict:
        """A stage of the site's template, or 404."""
        found = next((s for s in self.template["stages"] if s["id"] == number), None)
        if not found:
            raise _refuse(status.HTTP_404_NOT_FOUND, "This site has no such stage.")
        return found

    def budget(self) -> Decimal:
        """The approved project budget, which every payment is a share of."""
        if not self.site["budget"]:
            raise _conflict("The project budget is not approved yet, so nothing can be paid.")
        return Decimal(str(self.site["budget"]))

    async def vendor_names(self) -> dict[str, str]:
        """{id: name} of the vendors the project team can choose."""
        return {v["id"]: v["name"] for v in await _vendors(self.session, self.tenant_id, details=False) if not v["removed"]}

    async def called(self, ids: Iterable[str]) -> str:
        """The names of these vendors, each once, removed ones too."""
        every = {v["id"]: v["name"] for v in await _vendors(self.session, self.tenant_id, details=False)}
        return ", ".join(rules.names(every[v] for v in ids))

    async def number(self, given: str) -> str:
        """The number typed for the PO, if no other PO of the workspace has it."""
        number = vendor_service.clean_text(given, 40)
        if not number:
            raise _invalid("Give the PO a number.")
        # Two sites given the same number at once: the second waits here and is refused.
        await self.run("SELECT pg_advisory_xact_lock(hashtext(:key))", key=f"po:{self.tenant_id}:{number.lower()}")
        taken = await _rows(self.session, """
            SELECT name FROM vendor_projects WHERE tenant_id = :tid AND template_version IS NOT NULL AND status <> 'cancelled'
               AND lower(po_number) = lower(:number) AND site_id IS DISTINCT FROM :sid
        """, tid=self.tenant_id, number=number, sid=UUID(str(self.site["id"])))
        if taken:
            raise _conflict(f"{_named(number)} is already the PO of {taken[0]['name']}. Use another number.")
        return number

    async def close_po(self, why: str) -> None:
        """End the PO, sent back or deleted. It stays on record, and its site is ready for a PO again."""
        await self.run("""
            UPDATE vendor_projects SET status = 'cancelled', closed_at = now(), closed_by = :uid, closed_note = :why, updated_at = now() WHERE id = :po
        """, why=why)

    async def tell_admin(self, source: str, *, title: str, vendor: str, stage: int, body: str) -> None:
        """Notify the business admin. The same source replaces its notification,
        and one already closed opens again only if it now says something else."""
        await self.run("""
            INSERT INTO vendor_notices (project_id, source, title, vendor, stage, body, sent_by)
            VALUES (:po, :source, :title, :vendor, :stage, :body, :uid)
            ON CONFLICT (project_id, source) DO UPDATE SET title = EXCLUDED.title, vendor = EXCLUDED.vendor, stage = EXCLUDED.stage,
                body = EXCLUDED.body, sent_by = EXCLUDED.sent_by, sent_at = now(), closed_by = NULL, closed_at = NULL
             WHERE vendor_notices.body <> EXCLUDED.body
        """, source=source, title=title, vendor=vendor, stage=stage, body=body)

    async def _complete_by(self, review: models.ProjectReview, on: Optional[date], state: str, why: str) -> None:
        was, review.expected_completion_date, review.expected_completion_status = review.expected_completion_date, on, state
        await self._audit(action="project_expected_completion_moved", entity_type="project_review", entity_id=self.site["id"], detail=why,
                          from_value=str(was) if was else None, to_value=str(on) if on else None)

    async def review(self) -> Optional[models.ProjectReview]:
        """The site's project, locked, unless it is done. Through the ORM, which is what the NSO webhook listens to."""
        review = (await self.session.execute(
            select(models.ProjectReview).where(models.ProjectReview.site_id == UUID(str(self.site["id"])), models.ProjectReview.tenant_id == self.tenant_id)
            .with_for_update().execution_options(populate_existing=True))).scalar_one_or_none()
        return review if review and review.project_status != "done" else None

    async def move_handover(self, handover: date, *, issued: bool = False) -> None:
        """Keep the Project module's expected completion date the same as this
        site's handover. A PO just ``issued`` only fills it in: a date the project
        already approved stays until a daily update moves the handover."""
        review = await self.review()
        now = (review.expected_completion_date, review.expected_completion_status) if review else None
        if not now or now == (handover, "approved") or (issued and now[0] and now[1] == "approved"):
            return
        await self.run("UPDATE vendor_projects SET completion_before = COALESCE(completion_before, CAST(:was AS jsonb)) WHERE id = :po",
                       was=json.dumps({"date": str(now[0]) if now[0] else None, "status": now[1]}))
        await self._complete_by(review, handover, "approved", "Follows the handover date of the vendor fit-out")

    async def put_back_handover(self) -> None:
        """The expected completion date as it was before this PO moved it, unless
        someone has set another since."""
        was = _json((await _rows(self.session, "SELECT completion_before AS was FROM vendor_projects WHERE id = :po", po=UUID(self.site["po"]["id"])))[0]["was"])
        review = await self.review() if was else None
        if review and (review.expected_completion_date, review.expected_completion_status) == (self.plan()["handover"], "approved"):
            await self._complete_by(review, date.fromisoformat(was["date"]) if was["date"] else None, was["status"], "The vendor fit-out PO was deleted")


async def issue_po(session: AsyncSession, *, tenant_id: str | UUID, actor: dict, site_id: UUID, body: dict) -> dict:
    """Issue the PO of a site whose GFC and initiation date are approved. The
    supervisor's own is approved as it is issued; an executive's waits for them."""
    _need(actor, "supervisor", "executive")
    approves = actor["role"] == "supervisor"
    async with transaction(session):
        c = await _Change.on(session, tenant_id, actor, site_id)
        site = c.site
        if site["po"]:
            raise _conflict("This site already has a PO.")
        if not site["gfcOn"]:
            raise _conflict("The GFC drawings of this site are not approved yet.")
        if site["startStatus"] != "approved" or not site["startDate"]:
            raise _conflict("Accept the project initiation date first.")
        if body["template"] != c.template["version"]:
            raise _conflict("The template was changed a moment ago. Open the PO again to see the new dates and limits.")
        chosen = {int(stage): str(v) for stage, v in body["vendor_ids"].items()}
        known = await c.vendor_names()
        if set(chosen) != {s["id"] for s in c.template["stages"]} or not set(chosen.values()) <= set(known):
            raise _invalid("Choose a vendor from the list for every stage.")
        executive = str(body.get("executive_id") or "") if approves else str(actor["sub"])
        if executive not in {e["id"] for e in await _executives(session, tenant_id)}:
            raise _invalid("Choose the project executive who fills in the daily updates.")
        po, number = uuid.uuid4(), await c.number(body["number"])
        # What was reported and ticked under the last PO of this site still holds: daily
        # updates while the dates count the same way, ticks while the checklist is the same.
        last = await _rows(session, """
            SELECT id, template_version, site_type, start_date FROM vendor_projects
             WHERE site_id = :sid AND tenant_id = :tid AND template_version IS NOT NULL ORDER BY created_at DESC LIMIT 1
        """, sid=site_id, tid=tenant_id)
        await c.run("""
            INSERT INTO vendor_projects (id, tenant_id, site_id, ca_code, name, city, model, brand, site_type, po_number, budget_amount, po_date,
                start_date, template_version, executive_id, created_by, status, approved_at, approved_by)
            SELECT :id, tenant_id, id, ca_code, name, city, model, :brand, :type, :number, :budget, :today, :start, :version, CAST(:executive AS uuid), :uid,
                   :status, CASE WHEN :status = 'active' THEN now() END, CASE WHEN :status = 'active' THEN CAST(:uid AS uuid) END
              FROM sites WHERE id = :sid AND tenant_id = :tid
        """, id=po, sid=site_id, brand=body["brand"], type=body["site_type"], number=number, budget=site["budget"], today=c.today, start=site["startDate"],
            version=c.template["version"], executive=executive, status="active" if approves else "pending")
        for stage, vendor in chosen.items():
            await c.run("INSERT INTO vendor_project_stages (project_id, stage, vendor_id) VALUES (:id, :stage, CAST(:vendor AS uuid))",
                        id=po, stage=stage, vendor=vendor)
        if last and last[0]["template_version"] == c.template["version"]:
            await c.run("""
                INSERT INTO vendor_fitout_checks (project_id, item, checked_by, checked_at)
                SELECT :id, item, checked_by, checked_at FROM vendor_fitout_checks WHERE project_id = :last
            """, id=po, last=last[0]["id"])
            if (last[0]["site_type"], last[0]["start_date"]) == (body["site_type"], site["startDate"]):
                await c.run("""
                    INSERT INTO vendor_daily_updates (tenant_id, project_id, report_date, day_no, side, activities, answers, submitted_by, submitted_at, submitted_late)
                    SELECT tenant_id, :id, report_date, day_no, side, activities, answers, submitted_by, submitted_at, submitted_late
                      FROM vendor_daily_updates WHERE project_id = :last
                """, id=po, last=last[0]["id"])
        c.site = (await _sites(session, tenant_id, c.zone, site_id=site_id))[0]
        if approves:
            await c.move_handover(c.plan()["handover"], issued=True)
        to = " and ".join(rules.names(known[v] for _, v in sorted(chosen.items())))
        return await c.done("po", f"{_named(number)} issued to {to} and approved" if approves else f"{_named(number)} for {to} sent for approval")


async def approve_po(session: AsyncSession, *, tenant_id: str | UUID, actor: dict, site_id: UUID) -> dict:
    """The supervisor approves a PO an executive prepared. Daily updates and payments open."""
    _need(actor, "supervisor")
    async with transaction(session):
        c = await _Change.on(session, tenant_id, actor, site_id, po="pending")
        if not set(c.site["vendorIds"].values()) <= set(await c.vendor_names()):
            raise _conflict("A vendor on this PO was removed from the list. Choose another for their stages first.")
        await c.run("UPDATE vendor_projects SET status = 'active', approved_at = now(), approved_by = :uid, updated_at = now() WHERE id = :po")
        await c.move_handover(c.plan()["handover"], issued=True)
        return await c.done("po", "PO approved")


async def return_po(session: AsyncSession, *, tenant_id: str | UUID, actor: dict, site_id: UUID, reason: str) -> dict:
    """The supervisor sends a PO back; the site is ready for a PO again, with the reason beside it."""
    _need(actor, "supervisor")
    why = _reason(reason)
    async with transaction(session):
        c = await _Change.on(session, tenant_id, actor, site_id, po="pending")
        await c.close_po(why)
        return await c.done("po", f"PO sent back: {why}")


async def delete_po(session: AsyncSession, *, tenant_id: str | UUID, actor: dict, site_id: UUID, reason: str) -> dict:
    """The supervisor deletes an approved PO; the site is ready for a PO again, with
    the reason beside it. A payment still being asked for goes with it. Money that
    was released does not: such a PO stays, and only its vendors can change."""
    _need(actor, "supervisor")
    why = _reason(reason, "Say why the PO is deleted.")
    async with transaction(session):
        c = await _Change.on(session, tenant_id, actor, site_id, po="active")
        paid = _total(p for now in c.site["payments"].values() for p in [*now["before"], now] if p.get("releasedOn"))
        if paid:
            raise _conflict(f"{rules.rupees(paid)} was already paid on this PO, so it cannot be deleted. Change the vendor instead.")
        await c.put_back_handover()
        await c.close_po(why)
        return await c.done("po", f"{_named(c.site['po']['number'])} deleted: {why}")


async def change_po(session: AsyncSession, *, tenant_id: str | UUID, actor: dict, site_id: UUID, number: str, site_type: str, brand: str) -> dict:
    """The supervisor puts the PO's number, site type or brand right, at any time.
    Another site type gives every stage other dates; what was reported stays."""
    _need(actor, "supervisor")
    async with transaction(session):
        c = await _Change.on(session, tenant_id, actor, site_id, po="open")
        site, number, before = c.site, await c.number(number), c.plan()["handover"]
        said = [f"{what} changed from {was} to {now}" for what, was, now in (
            ("PO number", site["po"]["number"], number), ("Site type", _TYPE[site["siteType"]], _TYPE[site_type]), ("Brand", site["brand"], brand)) if was != now]
        if not said:
            raise _conflict("Nothing was changed.")
        await c.run("UPDATE vendor_projects SET po_number = :number, site_type = :type, brand = :brand, updated_at = now() WHERE id = :po",
                    number=number, type=site_type, brand=brand)
        if site["siteType"] != site_type and site["po"]["status"] == "active":
            site["siteType"], review = site_type, await c.review()
            # A completion date the project set itself stays, as when the PO was issued.
            await c.move_handover(c.plan()["handover"], issued=not review or review.expected_completion_date != before)
        return await c.done("po", ". ".join(said))


async def set_executive(session: AsyncSession, *, tenant_id: str | UUID, actor: dict, site_id: UUID, executive_id: UUID) -> dict:
    """The supervisor allocates another executive to the site."""
    _need(actor, "supervisor")
    async with transaction(session):
        c = await _Change.on(session, tenant_id, actor, site_id, po="open")
        name = next((e["name"] for e in await _executives(session, tenant_id) if e["id"] == str(executive_id)), None)
        if not name:
            raise _invalid("Choose a project executive.")
        await c.run("UPDATE vendor_projects SET executive_id = :executive, updated_at = now() WHERE id = :po", executive=executive_id)
        return await c.done("executive", f"{name} now fills in the daily updates")


async def set_vendor(session: AsyncSession, *, tenant_id: str | UUID, actor: dict, site_id: UUID, stages: list[int], vendor_id: UUID) -> dict:
    """The supervisor gives stages to another vendor, at any time. Money asked for
    or paid stays with the vendor it was for; the next payment is the new one's."""
    _need(actor, "supervisor")
    async with transaction(session):
        c = await _Change.on(session, tenant_id, actor, site_id, po="open")
        moving = [n for n in sorted(set(stages)) if c.stage(n) and c.site["vendorIds"][n] != str(vendor_id)]
        name = (await c.vendor_names()).get(str(vendor_id))
        if not name:
            raise _invalid("Choose a vendor from the list.")
        if not moving:
            raise _conflict(f"{name} already has {'this stage' if len(stages) == 1 else 'these stages'}.")
        was = await c.called(c.site["vendorIds"][n] for n in moving)
        await c.run("UPDATE vendor_project_stages SET vendor_id = :vendor WHERE project_id = :po AND stage = ANY(:stages)", vendor=vendor_id, stages=moving)
        return await c.done("vendor", f"Vendor of {'stage' if len(moving) == 1 else 'stages'} {', '.join(map(str, moving))} changed from {was} to {name}")


async def decide_stage(session: AsyncSession, *, tenant_id: str | UUID, actor: dict, site_id: UUID, stage: int, step: str, reason: str = "") -> dict:
    """The answer on a finished stage: the supervisor's 'approve' or 'back', or the
    executive's 'resend' once what was wrong is put right."""
    async with transaction(session):
        c = await _Change.on(session, tenant_id, actor, site_id, po="active")
        c.stage(stage)
        if step == "resend":
            _need_executive_of(actor, c.site)
        else:
            _need(actor, "supervisor")
        why = _reason(reason) if step == "back" else None
        now = c.site["signoff"].get(stage, {}).get("status")
        if not rules.finished(c.plan(), stage) or now != ("back" if step == "resend" else None):
            raise _conflict(f"Stage {stage} is not waiting for this. Someone may have decided it already.")
        await c.run("""
            UPDATE vendor_project_stages SET status = :status, reason = :why, decided_by = CAST(:by AS uuid),
                   decided_at = CASE WHEN CAST(:by AS uuid) IS NOT NULL THEN now() END
             WHERE project_id = :po AND stage = :stage
        """, stage=stage, status={"approve": "approved", "back": "back", "resend": None}[step], why=why, by=None if step == "resend" else actor["sub"])
        return await c.done("stage", {"approve": f"Stage {stage} approved", "back": f"Stage {stage} sent back: {why}",
                                      "resend": f"Stage {stage} sent for approval again"}[step])


# ── Payments ─────────────────────────────────────────────────────────────────

def _total(payments: Iterable[dict]) -> Decimal:
    return sum((Decimal(str(p["amount"])) for p in payments), Decimal(0))


def _paying(stage: int) -> str:
    return f"stage {stage}" if stage else "the amount held back"


async def ask_payment(session: AsyncSession, *, tenant_id: str | UUID, actor: dict, site_id: UUID, stage: int, amount: float, note: str) -> dict:
    """The executive of the site asks for a stage's payment, or again after it was
    sent back. Stage 0 is the amount held back, once every stage is approved. A
    vendor who took the stage over after the last one was paid asks for their own
    part, inside the same limit."""
    async with transaction(session):
        c = await _Change.on(session, tenant_id, actor, site_id, po="active")
        _need_executive_of(actor, c.site)
        if stage:
            limit = c.stage(stage)["limit"]
        else:
            limit = rules.held_share(c.template)
            plan = c.plan()
            if not all(rules.finished(plan, s["id"]) and c.site["signoff"].get(s["id"], {}).get("status") == "approved" for s in c.template["stages"]):
                raise _conflict("The amount held back can be asked for once every stage is approved.")
        payments, vendor = c.site["payments"], c.site["vendorIds"][stage or c.template["stages"][-1]["id"]]
        now = payments.get(stage or HELD)
        taken_over = bool(stage and now and now.get("releasedOn") and now["vendorId"] != vendor)
        if now and not now["back"] and not taken_over:
            raise _conflict(f"A payment for {_paying(stage)} was already asked for.")
        budget, sum_, why = c.budget(), Decimal(str(amount)).quantize(Decimal("0.01")), vendor_service.clean_text(note, 500)
        asked = {k: _total([*p["before"], *([] if p["back"] else [p])]) for k, p in payments.items() if k != HELD}
        most = rules.most_for(c.template, budget, stage, asked.values())
        if not 0 < sum_ <= most:
            raise _invalid(f"Only {rules.rupees(max(most, Decimal(0)))} {'is left for the stages. The rest is held back until handover' if stage else 'is held back'}.")
        if not why and rules.over_limit(asked.get(stage, Decimal(0)) + sum_, budget, limit) > 0:
            raise _invalid("Say why it is over the stage's limit.")
        if taken_over:
            await c.run("UPDATE vendor_stage_payments SET earlier = true WHERE project_id = :po AND stage = :stage AND NOT earlier", stage=stage)
        await c.run("""
            INSERT INTO vendor_stage_payments (project_id, stage, vendor_id, amount, note, asked_by) VALUES (:po, :stage, CAST(:vendor AS uuid), :amount, :note, :uid)
            ON CONFLICT (project_id, stage) WHERE NOT earlier DO UPDATE SET vendor_id = EXCLUDED.vendor_id, amount = EXCLUDED.amount, note = EXCLUDED.note,
                asked_by = EXCLUDED.asked_by, asked_at = now(), checked_by = NULL, checked_at = NULL, back_by = NULL, back_at = NULL, back_reason = NULL
        """, stage=stage, vendor=vendor, amount=sum_, note=why)
        return await c.done("payment", f"{rules.rupees(sum_)} asked for {_paying(stage)}")


async def _payment_to_decide(c: _Change, stage: int, amount: float) -> tuple[dict, bool]:
    """The payment waiting for this person, and whether it is the last step. Refused
    when it is not theirs to decide, or is no longer the amount they saw."""
    p = c.site["payments"].get(stage or HELD)
    if not p or p["back"] or p.get("releasedOn"):
        raise _conflict("This payment is not waiting for approval. Someone may have decided it already.")
    last = bool(p["checked"])
    _need(c.actor, "business_admin" if last else "supervisor")
    if Decimal(str(amount)) != Decimal(str(p["amount"])):
        raise _conflict(f"The amount is now {rules.rupees(Decimal(str(p['amount'])))}. Check it again.")
    return p, last


async def approve_payment(session: AsyncSession, *, tenant_id: str | UUID, actor: dict, site_id: UUID, stage: int, amount: float) -> dict:
    """The supervisor's approval passes a payment on to the business admin, whose
    approval releases it. One over its stage's limit notifies them."""
    async with transaction(session):
        c = await _Change.on(session, tenant_id, actor, site_id, po="active")
        p, last = await _payment_to_decide(c, stage, amount)
        what = f"Payment of {rules.rupees(Decimal(str(p['amount'])))} for {_paying(stage)} approved"
        if last:
            await c.run("UPDATE vendor_stage_payments SET released_by = :uid, released_at = now() WHERE project_id = :po AND stage = :stage AND NOT earlier", stage=stage)
            return await c.done("payment", f"{what} and released")
        await c.run("UPDATE vendor_stage_payments SET checked_by = :uid, checked_at = now() WHERE project_id = :po AND stage = :stage AND NOT earlier", stage=stage)
        paid, before = Decimal(str(p["amount"])), _total(p["before"])
        over = rules.over_limit(before + paid, c.budget(), c.stage(stage)["limit"]) if stage else 0
        if over:
            vendor = await c.called([p["vendorId"]])
            after = f", after {rules.rupees(before)} to {await c.called(x['vendorId'] for x in p['before'])}," if before else ""
            await c.tell_admin(f"payment:{stage}:{p['vendorId']}:{paid}", title=f"{rules.short_rupees(over)} over stage {stage} limit", vendor=vendor, stage=stage,
                               body=f"Stage {stage} payment of {rules.rupees(paid)} to {vendor}{after} is {rules.rupees(over)} over its limit. {p['note']}".strip())
        return await c.done("payment", f"{what}, now with the business admin")


async def return_payment(session: AsyncSession, *, tenant_id: str | UUID, actor: dict, site_id: UUID, stage: int, amount: float, reason: str) -> dict:
    """Whoever has to approve a payment sends it back to the executive instead."""
    why = _reason(reason)
    async with transaction(session):
        c = await _Change.on(session, tenant_id, actor, site_id, po="active")
        p, _ = await _payment_to_decide(c, stage, amount)
        await c.run("""
            UPDATE vendor_stage_payments SET back_by = :uid, back_at = now(), back_reason = :why WHERE project_id = :po AND stage = :stage AND NOT earlier
        """, stage=stage, why=why)
        what = _paying(stage)
        return await c.done("payment", f"{what[0].upper()}{what[1:]} payment of {rules.rupees(Decimal(str(p['amount'])))} sent back: {why}")


# ── Daily updates, checklist, notifications ──────────────────────────────────

async def save_report(session: AsyncSession, *, tenant_id: str | UUID, actor: dict, site_id: UUID, on: date, tasks: list[dict], answers: dict) -> dict:
    """The executive's daily update for today or a day that was missed, or a change
    to one. Extra days and late finishes notify the business admin, one
    notification per report, and a moved handover goes to the Project module."""
    async with transaction(session):
        c = await _Change.on(session, tenant_id, actor, site_id, po="active")
        _need_executive_of(actor, c.site)
        site, before = c.site, c.plan()
        if not site["startDate"] <= on <= c.today:
            raise _invalid("A daily update is for today or an earlier day, from the initiation date on.")
        known = any(r["on"] == on for r in site["reports"])
        try:
            checked = rules.check_report({"template": c.template, "site_type": site["siteType"], "start": site["startDate"]},
                                         [r for r in site["reports"] if r["on"] != on], on, tasks)
            said = rules.check_answers(c.template["fields"], answers)
        except rules.RuleError as e:
            raise _invalid(str(e)) from None
        plan, slow = checked["plan"], checked["slow"]
        for stage, sign in site["signoff"].items():
            if sign["status"] == "approved" and not rules.finished(plan, stage):
                raise _conflict(f"Stage {stage} is approved, so its activities stay finished.")
        await c.run("""
            INSERT INTO vendor_daily_updates (tenant_id, project_id, report_date, day_no, side, activities, answers, submitted_by, submitted_late)
            VALUES (:tid, :po, :day, :no, 'client', CAST(:tasks AS jsonb), CAST(:answers AS jsonb), :uid, :late)
            ON CONFLICT (project_id, report_date, side) DO UPDATE SET activities = EXCLUDED.activities, answers = EXCLUDED.answers,
                submitted_by = EXCLUDED.submitted_by, submitted_at = now(), submitted_late = EXCLUDED.submitted_late
        """, day=on, no=(on - site["startDate"]).days + 1, tasks=json.dumps(checked["tasks"]), answers=json.dumps(said), late=on < c.today)
        late = f"The site is {rules.late_text(plan['late'])}."
        sentence = [f"Daily update for {rules.day(on)} {'changed' if known else 'saved'}.", *[x["text"] for x in slow]]
        if slow:
            await c.tell_admin(f"report:{on}", title=late[:-1] if plan["late"] > 0 else "Work slipped, launch not late",
                               vendor=await c.called(c.site["vendorIds"][x["stage"]] for x in slow), stage=slow[0]["stage"], body=" ".join([*[x["text"] for x in slow], late]))
        else:
            await c.run("DELETE FROM vendor_notices WHERE project_id = :po AND source = :source", source=f"report:{on}")
        if plan["handover"] != before["handover"]:
            sentence += [f"Handover moved to {rules.day(plan['handover'], year=True)}.", late]
            await c.move_handover(plan["handover"])
        return await c.done("report", " ".join(sentence))


async def tick(session: AsyncSession, *, tenant_id: str | UUID, actor: dict, site_id: UUID, item: int, done: bool) -> dict:
    """Tick a checklist item, or take the tick off: the supervisor or the executive of the site."""
    async with transaction(session):
        c = await _Change.on(session, tenant_id, actor, site_id, po="open")
        if actor.get("role") != "supervisor":
            _need_executive_of(actor, c.site)
        label = next((x["label"] for g in c.template["checklist"] for x in g["items"] if x["id"] == item), None)
        if not label:
            raise _refuse(status.HTTP_404_NOT_FOUND, "The checklist has no such item.")
        await c.run("INSERT INTO vendor_fitout_checks (project_id, item, checked_by) VALUES (:po, :item, :uid) ON CONFLICT DO NOTHING" if done
                    else "DELETE FROM vendor_fitout_checks WHERE project_id = :po AND item = :item", item=item)
        return await c.done("checklist", f"Checklist {item} {'done' if done else 'reopened'}: {label}")


async def close_notice(session: AsyncSession, *, tenant_id: str | UUID, actor: dict, site_id: UUID, notice_id: UUID) -> dict:
    """The business admin has read a notification."""
    _need(actor, "business_admin")
    async with transaction(session):
        c = await _Change.on(session, tenant_id, actor, site_id, po="open")
        if not any(n["id"] == str(notice_id) and not n["closedOn"] for n in c.site["notices"]):
            raise _conflict("This notification is already closed.")
        await c.run("UPDATE vendor_notices SET closed_by = :uid, closed_at = now() WHERE id = :id AND project_id = :po", id=notice_id)
        return await c.done("notice", "Read and closed a notification")


async def save_template(session: AsyncSession, *, tenant_id: str | UUID, actor: dict, body: dict, base: int) -> dict:
    """Save the template as a new version, for new POs only. ``base`` is the version
    the changes were made on: refused when someone saved another meanwhile."""
    _need(actor, "business_admin")
    wrong = rules.template_problems(body)
    if wrong:
        raise _invalid(wrong[0])
    zone = await _zone(session, tenant_id)
    async with transaction(session):
        saved = base == (await _templates(session, tenant_id, zone))[-1]["version"] and (await session.execute(text("""
            INSERT INTO vendor_fitout_templates (tenant_id, version, body, saved_by, saved_at)
            VALUES (:tid, :version, CAST(:body AS jsonb), :uid, now()) ON CONFLICT DO NOTHING RETURNING version
        """), {"tid": tenant_id, "version": base + 1, "body": json.dumps(rules.numbered(body)), "uid": actor["sub"]})).scalar()
        if not saved:
            raise _conflict("Someone else saved the template meanwhile. Reload the page to see their version.")
        await write_audit_event(session, tenant_id=tenant_id, site_id=None, actor_id=actor["sub"], actor_name=actor.get("name"),
                                action="vendor_fitout_template_saved", entity_type="vendor_fitout_template", detail=f"version {base + 1}")
        return {"templates": await _templates(session, tenant_id, zone)}
