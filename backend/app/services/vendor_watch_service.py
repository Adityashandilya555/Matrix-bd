"""Vendor platform scheduler — notices sites that fall behind and tells people.

The screens never depend on this: every page computes a site's attention flags
live (vendor_project_service._flags). This job adds the "tell someone" half.
Each run looks at every active site, records each flag once per site per day in
``vendor_alerts`` (the unique key makes a re-run a no-op), and for every NEW
flag queues one email through ``notification_outbox`` to:

* the workspace's business admins,
* the vendor's owner(s), and
* the Blue Tokai people allocated to that site (vendor_project_members).

app.main runs it every VENDOR_WATCH_INTERVAL_SECS (0, the default, is off).
"""
from __future__ import annotations

import logging
from typing import Any
from uuid import UUID

from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession

from app.db.session import transaction
from app.services import notification_service
from app.services import vendor_project_service as projects
from app.services.vendor_allocation_service import CLIENT_SIDE

log = logging.getLogger("matrix.vendor_watch")

_FLAG_TEXT = {
    "update_missing": "no daily update",
    "phase_delayed": "a phase is past its end day",
}


def _message(p: dict, kinds: list[str]) -> tuple[str, str]:
    """Subject and body for one site's new flags."""
    label = f"{p['ca_code'] or ''} {p['name']}".strip()
    lines = [f"{label} ({p['vendor_name']}, {p['city']}) needs attention:"]
    if "update_missing" in kinds:
        lines.append(f"- No daily update for {p['missed']} day{'s' if p['missed'] != 1 else ''}.")
    if "phase_delayed" in kinds:
        for d in p["delayed_phases"]:
            lines.append(f"- {d['name']} is {d['days']} day{'s' if d['days'] != 1 else ''} past its planned end.")
    lines.append(f"Day {p['day']} of {p['duration']} · {round(p['actual_pct'])}% done against {round(p['planned_pct'])}% planned.")
    return f"Fit-out needs attention: {label}", "\n".join(lines)


async def _recipients(session: AsyncSession, tenant_id: Any, project_id: str, vendor_id: str) -> list[UUID]:
    admins = await notification_service.recipients_for_business_admins(session, tenant_id=tenant_id)
    team = (await session.execute(
        text(f"""
            SELECT u.id FROM users u JOIN vendor_users vu ON vu.user_id = u.id
             WHERE u.tenant_id = :tid AND u.is_active AND vu.vendor_id = CAST(:vid AS uuid) AND vu.vendor_role = 'owner'
            UNION
            SELECT u.id FROM users u JOIN vendor_project_members m ON m.user_id = u.id
             WHERE u.tenant_id = :tid AND u.is_active AND m.project_id = CAST(:pid AS uuid) AND {CLIENT_SIDE}
        """),  # skipcq: BAN-B608
        {"tid": tenant_id, "vid": vendor_id, "pid": project_id},
    )).scalars().all()
    seen: dict[str, UUID] = {}
    for rid in [*admins, *team]:
        seen.setdefault(str(rid), rid)
    return list(seen.values())


async def scan_tenant(session: AsyncSession, tenant_id: Any) -> int:
    """Record today's new flags for one workspace and queue their emails.
    Returns how many new flags were recorded."""
    ctx = await projects.tenant_context(session, tenant_id)
    summaries = [p for p in await projects.list_projects(session, tenant_id) if p["status"] == "active" and p["flags"]]
    new_total = 0
    async with transaction(session):
        for p in summaries:
            fresh = []
            for kind in p["flags"]:
                got = (await session.execute(
                    text("""
                        INSERT INTO vendor_alerts (tenant_id, project_id, kind, alert_date, detail)
                        VALUES (:tid, CAST(:pid AS uuid), :k, :d, :detail)
                        ON CONFLICT (project_id, kind, alert_date) DO NOTHING
                        RETURNING id
                    """),
                    {"tid": tenant_id, "pid": p["id"], "k": kind, "d": ctx.today, "detail": _FLAG_TEXT.get(kind)},
                )).scalar()
                if got:
                    fresh.append(kind)
            if not fresh:
                continue
            new_total += len(fresh)
            subject, body = _message(p, fresh)
            recipients = await _recipients(session, tenant_id, p["id"], p["vendor_id"])
            await notification_service.enqueue(
                session, tenant_id=tenant_id, event="vendor_site_attention", recipient_ids=recipients,
                site_id=p["site_id"], channels=("email",), subject=subject, body=body,
                payload={"project_id": p["id"], "flags": fresh},
            )
    return new_total


async def scan_all() -> int:
    """One scheduler run across every workspace with an active vendor site."""
    from app.db.session import SessionLocal

    async with SessionLocal() as session:
        tenants = (await session.execute(
            text("SELECT DISTINCT tenant_id FROM vendor_projects WHERE status = 'active'"),
        )).scalars().all()
    total = 0
    for tid in tenants:
        try:
            async with SessionLocal() as session:
                total += await scan_tenant(session, tid)
                await session.commit()
        except Exception:  # noqa: BLE001 — one workspace's failure must not stop the others
            log.exception("vendor_watch: scan failed for tenant %s", tid)
    return total
