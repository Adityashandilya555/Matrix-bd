"""Vendor platform administration — Blue Tokai's side.

Business admin: settings, templates, vendor companies, codes, owner invites
and approvals, of people and of POs (business-admin portal → Vendors). Project
module: the vendor project list and asking for a PO (Project → Vendor fit-out). A vendor token never
reaches this router: /vendor-admin is outside the vendor allow-list in
app/core/deps.py, and every route here also carries a Matrix role guard.
"""
from __future__ import annotations

from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Depends, File, HTTPException, Query, UploadFile, status

from app.core.deps import DbDep
from app.core.uploads import read_upload_capped
from app.domain.schemas.vendor import (
    ChangeVendorIn, ChecklistIn, HandlerChoiceIn, OwnerInviteIn, PhasesIn, PoCloseIn, ProjectCreateIn, StartDateIn,
    VendorCreateIn, VendorSettingsIn, VendorUpdateIn,
)
from app.rbac.guards import require_module, require_role
from app.rbac.roles import Role
from app.services import vendor_allocation_service as allocation
from app.services import vendor_fitout_service as fitout
from app.services import vendor_project_service as projects
from app.services import vendor_service as svc
from app.services.storage_service import safe_object_name, upload_bytes

router = APIRouter(prefix="/vendor-admin", tags=["Vendor admin"])

BusinessAdmin = Annotated[dict, Depends(require_role(Role.BUSINESS_ADMIN))]
# Project module members (business admin and observer pass through the
# READ_ALL bypass in require_role/require_module; observers cannot write).
ProjectTeam = Annotated[dict, Depends(require_role(Role.SUPERVISOR, Role.EXECUTIVE))]
InProjectModule = Annotated[dict, Depends(require_module("project"))]
ProjectSupervisor = Annotated[dict, Depends(require_role(Role.SUPERVISOR))]

_LOGO_TYPES = {"image/png", "image/jpeg", "image/jpg", "image/webp"}


@router.get("/settings")
async def get_settings(user: BusinessAdmin, db: DbDep) -> dict:
    """The workspace's vendor settings."""
    return {"settings": await svc.settings_out(await svc.get_settings(db, user["tenant_id"]))}


@router.put("/settings")
async def put_settings(body: VendorSettingsIn, user: BusinessAdmin, db: DbDep) -> dict:
    """Save the workspace's vendor settings."""
    saved = await svc.update_settings(db, tenant_id=user["tenant_id"], actor=user, body=body.model_dump())
    return {"settings": await svc.settings_out(saved)}


@router.post("/settings/logo")
async def post_logo(user: BusinessAdmin, db: DbDep, file: UploadFile = File(...)) -> dict:  # noqa: B008 — FastAPI idiom
    """Upload the vendor portal logo (PNG, JPEG or WebP)."""
    if (file.content_type or "").lower() not in _LOGO_TYPES:
        raise HTTPException(status_code=status.HTTP_415_UNSUPPORTED_MEDIA_TYPE, detail="Use a PNG, JPEG or WebP image.")
    body = await read_upload_capped(file, max_bytes=2 * 1024 * 1024)
    path = f"vendor-branding/{user['tenant_id']}/{safe_object_name(file.filename or 'logo.png')}"
    await upload_bytes(path=path, body=body, content_type=file.content_type or "image/png")
    await svc.set_logo_path(db, tenant_id=user["tenant_id"], actor=user, path=path)
    return {"settings": await svc.settings_out(await svc.get_settings(db, user["tenant_id"]))}


@router.get("/templates/phases")
async def get_phases(user: BusinessAdmin, db: DbDep) -> dict:
    """Plan phases for both site types."""
    return {"phases": await svc.get_phases(db, user["tenant_id"])}


@router.put("/templates/phases")
async def put_phases(body: PhasesIn, user: BusinessAdmin, db: DbDep) -> dict:
    """Replace one site type's plan (and, when given, its programme length)."""
    rows = await svc.save_phases(
        db, tenant_id=user["tenant_id"], actor=user, site_type=body.site_type,
        phases=[p.model_dump() for p in body.phases], duration_days=body.duration_days,
    )
    return {"phases": rows, "settings": await svc.settings_out(await svc.get_settings(db, user["tenant_id"]))}


@router.get("/templates/checklists")
async def get_checklists(user: BusinessAdmin, db: DbDep) -> dict:
    """Mobilisation checklist items."""
    return {"items": await svc.get_checklist(db, user["tenant_id"])}


@router.put("/templates/checklists")
async def put_checklists(body: ChecklistIn, user: BusinessAdmin, db: DbDep) -> dict:
    """Save the mobilisation checklists."""
    return {"items": await svc.save_checklist(db, tenant_id=user["tenant_id"], actor=user, items=[i.model_dump() for i in body.items])}


@router.get("/vendors")
async def list_vendors(user: ProjectTeam, _m: InProjectModule, db: DbDep) -> dict:
    """Vendor companies (the Project team needs the list to issue a PO). Contact,
    PAN and address go to the business admin only, whatever role they are viewing as."""
    is_admin = (user.get("real_role") or user["role"]) == Role.BUSINESS_ADMIN.value
    return {"vendors": await svc.list_vendors(db, user["tenant_id"], details=is_admin)}


@router.post("/vendors")
async def create_vendor(body: VendorCreateIn, user: BusinessAdmin, db: DbDep) -> dict:
    """Add a vendor company with fresh codes."""
    await svc.create_vendor(db, tenant_id=user["tenant_id"], actor=user, body=body.model_dump())
    return {"vendors": await svc.list_vendors(db, user["tenant_id"], details=True)}


@router.patch("/vendors/{vendor_id}")
async def update_vendor(vendor_id: str, body: VendorUpdateIn, user: BusinessAdmin, db: DbDep) -> dict:
    """Edit, suspend or reactivate a vendor company."""
    return await svc.update_vendor(db, tenant_id=user["tenant_id"], actor=user, vendor_id=vendor_id, body=body.model_dump(exclude_unset=True))


@router.post("/vendors/{vendor_id}/codes/{kind}/rotate")
async def rotate_code(vendor_id: str, kind: str, user: BusinessAdmin, db: DbDep) -> dict:
    """Rotate (or create) a vendor's join code: 'staff' (the vendor team's) or 'client' (the Blue Tokai team's)."""
    return await svc.rotate_code(db, tenant_id=user["tenant_id"], actor=user, vendor_id=vendor_id, kind=kind)


@router.post("/vendors/{vendor_id}/invite-owner")
async def invite_owner(vendor_id: str, body: OwnerInviteIn, user: BusinessAdmin, db: DbDep) -> dict:
    """Create an owner account for a vendor."""
    return await svc.invite_owner(db, tenant_id=user["tenant_id"], actor=user, vendor_id=vendor_id, email=str(body.email), name=body.name)


@router.get("/allocations")
async def list_allocations(user: ProjectSupervisor, _m: InProjectModule, db: DbDep) -> dict:
    """The Blue Tokai people on each vendor site, and whom the caller may add."""
    return await allocation.overview(db, tenant_id=user["tenant_id"], actor=user)


@router.put("/projects/{project_id}/people/{user_id}")
async def allocate_person(project_id: UUID, user_id: UUID, user: ProjectSupervisor, _m: InProjectModule, db: DbDep) -> dict:
    """Put a Blue Tokai person on a site (business admin, or a supervisor within their reach)."""
    await allocation.allocate(db, tenant_id=user["tenant_id"], actor=user, project_id=project_id, user_id=user_id)
    return await allocation.overview(db, tenant_id=user["tenant_id"], actor=user)


@router.delete("/projects/{project_id}/people/{user_id}")
async def remove_person(project_id: UUID, user_id: UUID, user: ProjectSupervisor, _m: InProjectModule, db: DbDep) -> dict:
    """Take a Blue Tokai person off a site."""
    await allocation.remove(db, tenant_id=user["tenant_id"], actor=user, project_id=project_id, user_id=user_id)
    return await allocation.overview(db, tenant_id=user["tenant_id"], actor=user)


@router.put("/vendors/{vendor_id}/handler-choice")
async def put_handler_choice(vendor_id: UUID, body: HandlerChoiceIn, user: BusinessAdmin, db: DbDep) -> dict:
    """Pick the Blue Tokai people of this vendor's sites yourself, or leave it to Project."""
    await allocation.set_choice(db, tenant_id=user["tenant_id"], actor=user, vendor_id=vendor_id, choice=body.choice)
    return await allocation.overview(db, tenant_id=user["tenant_id"], actor=user)


@router.get("/pending")
async def list_pending(user: BusinessAdmin, db: DbDep) -> dict:
    """What waits for the business admin: people joining a vendor workspace, POs
    from before the template, and how many payments and notifications of the others."""
    return {"pending": await svc.list_pending(db, user["tenant_id"]), "pos": await projects.waiting_pos(db, user["tenant_id"]),
            "fitout": await fitout.waiting_for_admin(db, user["tenant_id"])}


@router.post("/pending/{user_id}/approve")
async def approve_pending(user_id: str, user: BusinessAdmin, db: DbDep) -> dict:
    """Admit a vendor person the admission rule routes to the business admin."""
    return await svc.decide_pending(db, tenant_id=user["tenant_id"], actor=user, user_id=user_id, approve=True)


@router.post("/pending/{user_id}/reject")
async def reject_pending(user_id: str, user: BusinessAdmin, db: DbDep) -> dict:
    """Remove a pending vendor request."""
    return await svc.decide_pending(db, tenant_id=user["tenant_id"], actor=user, user_id=user_id, approve=False)


@router.get("/projects")
async def list_projects(user: ProjectTeam, _m: InProjectModule, db: DbDep) -> dict:
    """Every vendor project with live progress."""
    return {"projects": await projects.list_projects(db, user["tenant_id"])}


@router.get("/site-options")
async def site_options(
    user: ProjectTeam, _m: InProjectModule, db: DbDep,
    q: str = Query("", max_length=80), scope: str = Query("pipeline", pattern="^(pipeline|all)$"),
) -> dict:
    """Sites to allocate, searched by CA code, name or city: the Project pipeline or all sites."""
    return {"sites": await projects.site_options(db, user["tenant_id"], q=q, scope=scope)}


@router.post("/projects")
async def create_project(body: ProjectCreateIn, user: ProjectSupervisor, _m: InProjectModule, db: DbDep) -> dict:
    """Allocate a site to a vendor company. A project supervisor's waits for the
    business admin's approval. Refused until the site's project start date is accepted."""
    made = await projects.create_project(db, tenant_id=user["tenant_id"], actor=user, body=body.model_dump())
    return {**made, "projects": await projects.list_projects(db, user["tenant_id"])}


@router.post("/projects/{project_id}/approve")
async def approve_po(project_id: str, user: BusinessAdmin, db: DbDep) -> dict:
    """Approve a PO, which puts the site in the vendor's portal."""
    return await projects.approve_po(db, tenant_id=user["tenant_id"], actor=user, project_id=project_id)


@router.post("/projects/{project_id}/close")
async def close_po(project_id: str, body: PoCloseIn, user: ProjectSupervisor, _m: InProjectModule, db: DbDep) -> dict:
    """Send a waiting PO back to Project, or roll back one the vendor has. The
    project supervisor may too, to issue the site's PO on the template instead."""
    return await projects.close_po(db, tenant_id=user["tenant_id"], actor=user, project_id=project_id, reason=body.reason)


@router.post("/projects/{project_id}/change-vendor")
async def change_vendor(project_id: str, body: ChangeVendorIn, user: BusinessAdmin, db: DbDep) -> dict:
    """Give the site to another vendor. Answers with the new PO."""
    return await projects.change_vendor(db, tenant_id=user["tenant_id"], actor=user, project_id=project_id, body=body.model_dump())


@router.patch("/projects/{project_id}/start-date")
async def change_start(project_id: str, body: StartDateIn, user: ProjectSupervisor, _m: InProjectModule, db: DbDep) -> dict:
    """Move an allocated site's start date; the project start date moves with it."""
    return await projects.change_start_date(db, tenant_id=user["tenant_id"], actor=user, project_id=project_id,
                                            start_date=body.start_date)


@router.get("/projects/{project_id}")
async def get_project(project_id: str, user: ProjectTeam, _m: InProjectModule, db: DbDep) -> dict:
    """One vendor project with its daily-update log."""
    return await projects.project_detail_admin(db, user["tenant_id"], project_id)
