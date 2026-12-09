"""What Matrix sends to the NSO platform, and when.

Two registries live here and a test keeps them in step:

* ``WATCHED`` — which model attributes trigger an event when they change.
* ``build_snapshot`` — which values go into the payload, and from where.

Adding a field: add its source attribute to ``WATCHED``, add it to the snapshot,
add it to the field table in ``docs/16-nso-integration/receiver.md``. Never send
``tenants.workspace_code`` (it is a login credential), ``spoc_email``, phone
numbers or commercial terms.

All functions take a *sync* ``Session``: the capture hooks run inside the sync
session behind ``AsyncSession``, and async callers use ``db.run_sync(...)``.
"""
from __future__ import annotations

import re
import uuid
from datetime import date, datetime, timedelta, timezone
from typing import Any, Optional

from sqlalchemy import and_, or_, select
from sqlalchemy.orm import Session

from app.db import models

INTEGRATION = "nso_platform"
SCHEMA_VERSION = "1"

EVENT_UPDATED = "site.updated"
EVENT_DELETED = "site.deleted"
EVENT_TEST = "site.test"

# Model → attributes whose change queues a fresh snapshot of the site.
WATCHED: dict[type, frozenset[str]] = {
    models.Site: frozenset({
        "name", "city", "model", "google_maps_pin", "google_maps_url",
        "ca_code", "finance_status", "loi_uploaded_at", "launched_at", "archived_at", "status",
    }),
    models.SiteLicensing: frozenset({"fssai", "stage"}),
    models.ProjectReview: frozenset({"initialization_date", "initialization_status", "pushed_to_nso_at"}),
    models.NsoReview: frozenset({"launch_date"}),
    models.SiteDetail: frozenset({"score", "estimated_monthly_sales", "nearest_starbucks_m", "nearest_twc_m"}),
}

_PIN = re.compile(r"^\s*(-?\d{1,2}(?:\.\d+)?)\s*,\s*(-?\d{1,3}(?:\.\d+)?)\s*$")


def parse_pin(raw: Optional[str]) -> tuple[Optional[float], Optional[float]]:
    """``"12.97, 77.64"`` → ``(12.97, 77.64)``; anything else → ``(None, None)``."""
    match = _PIN.match(raw or "")
    if not match:
        return None, None
    lat, lng = float(match[1]), float(match[2])
    if not (-90 <= lat <= 90 and -180 <= lng <= 180):
        return None, None
    return lat, lng


# Finance statuses at which NSO may see the cafe code: from the supervisor's
# approval (awaiting_admin) on. A business admin's send-back returns the site to
# pending, which hides the code again.
SHARED_FINANCE_STATUSES = frozenset({"awaiting_admin", "approved"})


def shared_cafe_code(ca_code: Optional[str], finance_status: Optional[str]) -> Optional[str]:
    """The cafe code NSO may see: only once a supervisor has approved it.

    ``sites.ca_code`` is also written by executives' finance *drafts* while
    ``finance_status`` is still pending or awaiting the supervisor, so the raw
    column must not leak.
    """
    return ca_code if ca_code and finance_status in SHARED_FINANCE_STATUSES else None


def previous_cafe_code(last_site: dict[str, Any], code: Optional[str]) -> Optional[str]:
    """The cafe code NSO had for this site before ``code``, or ``None``.

    Carried forward from the ``site`` block of the last payload NSO got, so it
    survives a Finance send-back: A approved, sent back (``cafe_code`` null,
    previous A), then B approved arrives as ``cafe_code`` B with previous A.
    Re-approving the same code A leaves no previous code.
    """
    last_code = last_site.get("cafe_code")
    if last_code and last_code != code:
        return last_code
    carried = last_site.get("previous_cafe_code")
    return carried if carried != code else None


# Statuses from the Legal push onward, while the site is still in the pipeline.
# legal_rejected, rejected and archived are outside it: a site that was shared
# gets one last update showing that status, then nothing more.
PIPELINE_STATUSES = frozenset({"legal_review", "legal_approved", "pushed_to_payments", "launched"})


def is_eligible(site: dict[str, Any]) -> bool:
    """Whether a site is shared with the NSO platform, from its snapshot ``site`` dict.

    Shared from the moment it is pushed to Legal (status in ``PIPELINE_STATUSES``),
    or earlier once a supervisor has approved its cafe code (``shared_cafe_code``).
    ``eligible_clause`` is the same rule as SQL; change both together, then backfill.
    """
    return bool(site.get("cafe_code")) or site.get("status") in PIPELINE_STATUSES


def eligible_clause():
    """``is_eligible`` as a WHERE clause on ``sites``."""
    s = models.Site
    return or_(
        s.status.in_(PIPELINE_STATUSES),
        and_(s.ca_code.isnot(None), s.ca_code != "", s.finance_status.in_(SHARED_FINANCE_STATUSES)),
    )


def _num(value: Any) -> Optional[float]:
    """Numeric columns come back as Decimal, which JSON can't carry."""
    return float(value) if value is not None else None


def _iso(value: date | datetime | None) -> Optional[str]:
    if value is None:
        return None
    if isinstance(value, datetime):
        return value.isoformat().replace("+00:00", "Z")
    return value.isoformat()


# India has no DST, so a fixed offset is exact and needs no tz database.
IST = timezone(timedelta(hours=5, minutes=30))


def _day(value: Optional[datetime]) -> Optional[str]:
    """Calendar date in IST (a 01:00 IST push is that day, not the UTC day before)."""
    return value.astimezone(IST).date().isoformat() if value else None


def build_snapshot(
    session: Session, site_id: uuid.UUID, last: Optional[dict[str, Any]] = None,
) -> Optional[dict[str, Any]]:
    """Full snapshot of one site for the payload, or ``None`` if the site is gone.

    ``last`` is the last payload NSO got for the site (``previous_cafe_code``
    is carried forward from it).

    Reads columns with plain SELECTs (after the caller has flushed), so it sees
    this transaction's own changes and never loads or expires ORM objects.
    """
    s = models.Site
    row = session.execute(
        select(
            s.id, s.tenant_id, s.name, s.city, s.model, s.status, s.archived_at,
            s.ca_code, s.finance_status, s.google_maps_pin, s.google_maps_url, s.loi_uploaded_at, s.launched_at,
            models.Tenant.name.label("tenant_name"),
        )
        .join(models.Tenant, models.Tenant.id == s.tenant_id)
        .where(s.id == site_id)
    ).first()
    if row is None:
        return None

    licence = session.execute(
        select(models.SiteLicensing.fssai, models.SiteLicensing.stage).where(models.SiteLicensing.site_id == site_id)
    ).first()
    # Only Legal-published values: executives' drafts (stage draft /
    # pending_review) are unreviewed. Published rows never return to draft.
    fssai = licence.fssai if licence and licence.stage == "published" else None
    pr = models.ProjectReview
    project = session.execute(
        select(pr.initialization_date, pr.initialization_status, pr.pushed_to_nso_at).where(pr.site_id == site_id)
    ).first()
    live_planned = session.execute(
        select(models.NsoReview.launch_date).where(models.NsoReview.site_id == site_id)
    ).scalar_one_or_none()
    # LOI "Score + adjacency sales". The nearest_*_m columns hold monthly sales
    # in rupees (the form was relabelled from distance), not metres.
    score, est_sales, starbucks, twc = session.execute(
        select(
            models.SiteDetail.score, models.SiteDetail.estimated_monthly_sales,
            models.SiteDetail.nearest_starbucks_m, models.SiteDetail.nearest_twc_m,
        ).where(models.SiteDetail.site_id == site_id)
    ).first() or (None, None, None, None)

    lat, lng = parse_pin(row.google_maps_pin)
    code = shared_cafe_code(row.ca_code, row.finance_status)
    project_start = (
        project.initialization_date
        if project and project.initialization_status == "approved"
        else None
    )
    return {
        "company": {"id": str(row.tenant_id), "name": row.tenant_name},
        "site": {
            "id": str(row.id),
            "cafe_code": code,
            "previous_cafe_code": previous_cafe_code((last or {}).get("site") or {}, code),
            "name": row.name,
            "city": row.city,
            "model": row.model,
            "status": row.status,
            "archived": row.archived_at is not None,
            "google_pin": row.google_maps_pin,
            "lat": lat,
            "lng": lng,
            "google_maps_url": row.google_maps_url,
            # No source in Matrix yet (open question 2): always null in v1.
            "work_email": None,
        },
        "loi": {"uploaded": row.loi_uploaded_at is not None, "uploaded_at": _iso(row.loi_uploaded_at)},
        # Canonical licence status lives in site_licensing (legal module);
        # nso_reviews.fssai_status is never synced, so it is not used.
        "licences": {"fssai_status": fssai},
        "scorecard": {
            "score": _num(score),
            "estimated_sales": _num(est_sales),
            "nearest_starbucks_sales": _num(starbucks),
            "nearest_twc_sales": _num(twc),
        },
        "dates": {
            "project_start": _iso(project_start),
            "handover": _day(project.pushed_to_nso_at) if project else None,
            "live_planned": _iso(live_planned),
            "live_actual": _day(row.launched_at),
        },
    }


def tombstone(tenant_id: uuid.UUID, site_id: uuid.UUID, cafe_code: Optional[str], name: Optional[str]) -> dict[str, Any]:
    """Payload for ``site.deleted``: just enough for NSO to find and drop the site."""
    return {
        "company": {"id": str(tenant_id)},
        "site": {"id": str(site_id), "cafe_code": cafe_code, "name": name},
        "deleted": True,
    }


def sample_payload(tenant_id: uuid.UUID, tenant_name: str) -> dict[str, Any]:
    """Payload for the admin's "send test" button. The site id is all zeros."""
    return {
        "company": {"id": str(tenant_id), "name": tenant_name},
        "site": {"id": str(uuid.UUID(int=0)), "name": "Matrix test event"},
        "test": True,
    }
