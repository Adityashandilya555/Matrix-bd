"""Vendor portal API — the outside fit-out vendor's own surface (/vendor).

Two kinds of people use it: the vendor team (owner, site_supervisor) and Blue
Tokai staff (client_staff), who either joined with a Blue Tokai team code or are
Project people allocated to vendor sites. The portal is VIEW ONLY for all of
them: no site data is entered here, and the routes that used to take it answer
403 (``read_only``). The rules for that data stay in vendor_project_service
(accept_po, save_initiation, submit_today) for the Project module to call. The
one thing still managed here is access: the vendor owner's own team (/staff).

Every route requires the REAL role 'vendor' (require_real_role: no
business_admin/observer bypass, no override header). Which sites a person sees
follows from who app/core/deps.py says they are on this request
(vendor_project_service._portal_scope) — never an id from the URL or body.
Anyone else's site is a 404.
"""
from __future__ import annotations

from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy import text

from app.core.deps import DbDep
from app.domain.schemas.vendor import StaffSitesIn
from app.rbac.guards import require_real_role
from app.rbac.roles import Role
from app.services import vendor_allocation_service as allocation
from app.services import vendor_project_service as projects
from app.services import vendor_service as svc

router = APIRouter(prefix="/vendor", tags=["Vendor portal"])

VendorUser = Annotated[dict, Depends(require_real_role(Role.VENDOR))]


def _owner(user: dict) -> str:
    if user.get("vendor_role") != "owner" or not user.get("vendor_id"):
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Only the vendor owner manages the team.")
    return user["vendor_id"]


@router.get("/me")
async def me(user: VendorUser, db: DbDep) -> dict:
    """The signed-in portal user, their company and the portal branding. Blue
    Tokai staff work across vendors, so they have no company here."""
    audience = projects.audience_for(user)
    row = (await db.execute(
        text("""
            SELECT t.name AS tenant_name, v.id, v.name, v.status
              FROM tenants t LEFT JOIN vendors v ON v.tenant_id = t.id AND v.id = CAST(:vid AS uuid)
             WHERE t.id = :tid
        """),
        {"vid": None if audience == "client" else user.get("vendor_id"), "tid": user["tenant_id"]},
    )).mappings().first()
    if not row or (audience == "vendor" and not row["id"]):
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Vendor not found.")
    s = await svc.settings_out(await svc.get_settings(db, user["tenant_id"]))
    return {
        "user": {"id": user["sub"], "email": user.get("email"), "name": user.get("name"),
                 "vendor_role": user.get("vendor_role"), "audience": audience},
        "vendor": {"id": str(row["id"]), "name": row["name"], "status": row["status"]} if row["id"] else None,
        "brand": {
            "tenant_name": row["tenant_name"], "portal_title": s["portal_title"], "accent_color": s["accent_color"],
            "welcome_text": s["welcome_text"], "support_contact": s["support_contact"], "logo_url": s["logo_url"],
        },
    }


@router.get("/home")
async def home(user: VendorUser, db: DbDep) -> dict:
    """KPIs, alerts and every site this person works on."""
    return await projects.vendor_home(db, tenant_id=user["tenant_id"], user=user)


@router.get("/projects/{project_id}")
async def project(project_id: str, user: VendorUser, db: DbDep) -> dict:
    """One allocated site."""
    return await projects.vendor_project_detail(db, tenant_id=user["tenant_id"], user=user, project_id=project_id)


# Kept as routes, not deleted, so a portal tab opened before this change is told
# why its save failed instead of getting a bare 404 or 405.
@router.post("/projects/{project_id}/accept")
@router.put("/projects/{project_id}/initiation")
@router.put("/projects/{project_id}/brand-checks")
@router.put("/projects/{project_id}/updates/today")
async def read_only(project_id: str, _user: VendorUser) -> None:
    """Refuse site data: the vendor portal is view only."""
    raise HTTPException(status_code=status.HTTP_403_FORBIDDEN,
                        detail="The vendor portal is view only. Site details and daily updates can't be entered here.")


@router.get("/projects/{project_id}/updates")
async def updates(project_id: str, user: VendorUser, db: DbDep) -> dict:
    """The daily-update log."""
    return await projects.vendor_update_log(db, tenant_id=user["tenant_id"], user=user, project_id=project_id)


@router.get("/staff")
async def staff(user: VendorUser, db: DbDep) -> dict:
    """The owner's Team page."""
    return await svc.owner_staff_view(db, tenant_id=user["tenant_id"], vendor_id=_owner(user))


@router.put("/staff/{user_id}/sites")
async def staff_sites(user_id: UUID, body: StaffSitesIn, user: VendorUser, db: DbDep) -> dict:
    """The owner chooses which of the company's sites one of their staff sees."""
    vendor_id = _owner(user)
    await allocation.set_staff_sites(db, tenant_id=user["tenant_id"], actor=user, vendor_id=vendor_id, user_id=user_id,
                                     project_ids=body.project_ids)
    return await svc.owner_staff_view(db, tenant_id=user["tenant_id"], vendor_id=vendor_id)


@router.post("/staff/code/rotate")
async def rotate_staff_code(user: VendorUser, db: DbDep) -> dict:
    """Rotate the company's staff code."""
    return await svc.owner_rotate_staff_code(db, tenant_id=user["tenant_id"], actor=user, vendor_id=_owner(user))


@router.post("/staff/pending/{user_id}/approve")
async def approve_staff(user_id: str, user: VendorUser, db: DbDep) -> dict:
    """Owner admits a staff member (when the admission rule lets owners decide)."""
    return await svc.decide_pending(db, tenant_id=user["tenant_id"], actor=user, user_id=user_id, approve=True, as_owner_of=_owner(user))


@router.post("/staff/pending/{user_id}/reject")
async def reject_staff(user_id: str, user: VendorUser, db: DbDep) -> dict:
    """Owner removes a staff request."""
    return await svc.decide_pending(db, tenant_id=user["tenant_id"], actor=user, user_id=user_id, approve=False, as_owner_of=_owner(user))
