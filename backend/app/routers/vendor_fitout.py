"""Vendor fit-out on a template — the Project module's tab and the business
admin's Vendors tab (/vendor-admin/fitout).

``GET`` returns everything both screens show; every other route takes one step
on one site and answers {site, text}: the site as it now is, and what was done.
The guards let project supervisors, project executives and the business admin
in. Which of them may take a step is checked in vendor_fitout_service.
"""
from __future__ import annotations

from datetime import date
from typing import Annotated, Literal
from uuid import UUID

from fastapi import APIRouter, Depends

from app.core.deps import DbDep
from app.domain.schemas.vendor import (
    FitoutAmountIn, FitoutAskIn, FitoutExecutiveIn, FitoutPoChangeIn, FitoutPoIn, FitoutReportIn, FitoutReturnPaymentIn,
    FitoutTemplateIn, FitoutTickIn, FitoutVendorIn, ReasonIn,
)
from app.rbac.guards import require_module, require_role
from app.rbac.roles import Role
from app.services import vendor_fitout_service as svc

router = APIRouter(prefix="/vendor-admin/fitout", tags=["Vendor fit-out"], dependencies=[Depends(require_module("project"))])

ProjectTeam = Annotated[dict, Depends(require_role(Role.SUPERVISOR, Role.EXECUTIVE))]
BusinessAdmin = Annotated[dict, Depends(require_role(Role.BUSINESS_ADMIN))]


def _on(user: dict, site_id: UUID) -> dict:
    return {"tenant_id": user["tenant_id"], "actor": user, "site_id": site_id}


@router.get("")
async def overview(user: ProjectTeam, db: DbDep) -> dict:
    """Every site with its PO, stages, payments, updates and history, and the lists the screens choose from."""
    return await svc.overview(db, tenant_id=user["tenant_id"], user=user)


@router.post("/template")
async def save_template(body: FitoutTemplateIn, user: BusinessAdmin, db: DbDep) -> dict:
    """Save the template as a new version (business admin)."""
    return await svc.save_template(db, tenant_id=user["tenant_id"], actor=user, base=body.base, body=body.model_dump(exclude={"base"}))


@router.post("/sites/{site_id}/po")
async def issue_po(site_id: UUID, body: FitoutPoIn, user: ProjectTeam, db: DbDep) -> dict:
    """Issue a PO. An executive's waits for the supervisor."""
    return await svc.issue_po(db, **_on(user, site_id), body=body.model_dump())


@router.post("/sites/{site_id}/po/approve")
async def approve_po(site_id: UUID, user: ProjectTeam, db: DbDep) -> dict:
    """Approve a waiting PO (supervisor)."""
    return await svc.approve_po(db, **_on(user, site_id))


@router.post("/sites/{site_id}/po/send-back")
async def return_po(site_id: UUID, body: ReasonIn, user: ProjectTeam, db: DbDep) -> dict:
    """Send a waiting PO back (supervisor)."""
    return await svc.return_po(db, **_on(user, site_id), reason=body.reason)


@router.post("/sites/{site_id}/po/delete")
async def delete_po(site_id: UUID, body: ReasonIn, user: ProjectTeam, db: DbDep) -> dict:
    """Delete an approved PO nothing was paid on (supervisor)."""
    return await svc.delete_po(db, **_on(user, site_id), reason=body.reason)


@router.put("/sites/{site_id}/po")
async def change_po(site_id: UUID, body: FitoutPoChangeIn, user: ProjectTeam, db: DbDep) -> dict:
    """Change the PO's number, site type or brand (supervisor)."""
    return await svc.change_po(db, **_on(user, site_id), **body.model_dump())


@router.put("/sites/{site_id}/executive")
async def set_executive(site_id: UUID, body: FitoutExecutiveIn, user: ProjectTeam, db: DbDep) -> dict:
    """Allocate an executive to the site (supervisor)."""
    return await svc.set_executive(db, **_on(user, site_id), executive_id=body.executive_id)


@router.put("/sites/{site_id}/vendor")
async def set_vendor(site_id: UUID, body: FitoutVendorIn, user: ProjectTeam, db: DbDep) -> dict:
    """Give stages to another vendor, at any time (supervisor)."""
    return await svc.set_vendor(db, **_on(user, site_id), stages=body.stages, vendor_id=body.vendor_id)


@router.post("/sites/{site_id}/stages/{stage}/send-back")
async def return_stage(site_id: UUID, stage: int, body: ReasonIn, user: ProjectTeam, db: DbDep) -> dict:
    """Send a finished stage back (supervisor)."""
    return await svc.decide_stage(db, **_on(user, site_id), stage=stage, step="back", reason=body.reason)


@router.post("/sites/{site_id}/stages/{stage}/{step}")
async def decide_stage(site_id: UUID, stage: int, step: Literal["approve", "resend"], user: ProjectTeam, db: DbDep) -> dict:
    """Approve a finished stage (supervisor), or send it for approval again (the site's executive)."""
    return await svc.decide_stage(db, **_on(user, site_id), stage=stage, step=step)


@router.post("/sites/{site_id}/payments/{stage}")
async def ask_payment(site_id: UUID, stage: int, body: FitoutAskIn, user: ProjectTeam, db: DbDep) -> dict:
    """Ask for a stage's payment (the site's executive). Stage 0 is the amount held back."""
    return await svc.ask_payment(db, **_on(user, site_id), stage=stage, amount=body.amount, note=body.note)


@router.post("/sites/{site_id}/payments/{stage}/approve")
async def approve_payment(site_id: UUID, stage: int, body: FitoutAmountIn, user: ProjectTeam, db: DbDep) -> dict:
    """Approve a payment: the supervisor first, then the business admin, which releases it."""
    return await svc.approve_payment(db, **_on(user, site_id), stage=stage, amount=body.amount)


@router.post("/sites/{site_id}/payments/{stage}/send-back")
async def return_payment(site_id: UUID, stage: int, body: FitoutReturnPaymentIn, user: ProjectTeam, db: DbDep) -> dict:
    """Send a payment back instead of approving it."""
    return await svc.return_payment(db, **_on(user, site_id), stage=stage, amount=body.amount, reason=body.reason)


@router.put("/sites/{site_id}/reports/{on}")
async def save_report(site_id: UUID, on: date, body: FitoutReportIn, user: ProjectTeam, db: DbDep) -> dict:
    """Save the daily update of a day (the site's executive)."""
    return await svc.save_report(db, **_on(user, site_id), on=on, tasks=[t.model_dump() for t in body.tasks], answers=body.answers)


@router.put("/sites/{site_id}/checklist/{item}")
async def tick(site_id: UUID, item: int, body: FitoutTickIn, user: ProjectTeam, db: DbDep) -> dict:
    """Tick a checklist item, or take the tick off (supervisor, or the site's executive)."""
    return await svc.tick(db, **_on(user, site_id), item=item, done=body.done)


@router.post("/sites/{site_id}/notices/{notice_id}/close")
async def close_notice(site_id: UUID, notice_id: UUID, user: BusinessAdmin, db: DbDep) -> dict:
    """Close a notification that was read (business admin)."""
    return await svc.close_notice(db, **_on(user, site_id), notice_id=notice_id)
