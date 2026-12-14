"""Vendor platform — who works on which vendor site (vendor_project_members).

Follows the site delegation pattern (delegation_service.py): allocation is per
site, a supervisor hands on, an executive only receives, and every change is
audited.

Blue Tokai side (``overview``, ``allocate``, ``remove``). A site's people are
Project supervisors and executives, who sign in on the Vendor side with their
usual email and password, and staff who joined with a Blue Tokai code. Each sees
every site allocated to them, from any vendor, on one page. Who may allocate:

* the business admin: anyone, on any site;
* a Project supervisor: anyone, while the vendor's choice is left to Project
  (``vendors.handler_choice = 'project'``); otherwise only executives and site
  staff, and only on a site they are allocated to themselves.

Vendor side (``set_staff_sites``): the vendor owner chooses which of the
company's sites each of their own staff sees.
"""
from __future__ import annotations

from typing import Any, Sequence
from uuid import UUID

from fastapi import HTTPException, status
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession

from app.db.session import transaction
from app.services._common import actor_is_business_admin
from app.services.audit_service import write_audit_event
from app.services.auth_repo import IN_PROJECT

# 'vendor' is a vendor-portal account: here only ever Blue Tokai site staff.
ALL_ROLES = ("supervisor", "executive", "vendor")

# A `users u` row on Blue Tokai's side, and one who may be allocated a site now.
# Constants, never request data.
CLIENT_SIDE = """
    (u.role <> 'vendor' OR EXISTS (SELECT 1 FROM vendor_users cu WHERE cu.user_id = u.id AND cu.vendor_role = 'client_staff'))
"""
_AVAILABLE = f"(({IN_PROJECT}) OR (u.role = 'vendor' AND u.is_active AND {CLIENT_SIDE}))"


def may_allocate(actor: dict, *, handler_choice: str, on_site: set[str]) -> tuple[str, ...]:
    """The roles this person may put on a site, or take off it."""
    if actor_is_business_admin(actor):
        return ALL_ROLES
    if actor.get("role") != "supervisor":
        return ()
    if handler_choice == "project":
        return ALL_ROLES
    return ("executive", "vendor") if str(actor["sub"]) in on_site else ()


def _person(r: Any) -> dict:
    return {"id": str(r["id"]), "name": r["name"], "email": r["email"], "role": r["role"]}


async def people_on_sites(session: AsyncSession, tenant_id: str | UUID) -> dict[str, list[dict]]:
    """{project id: the Blue Tokai people on it}. Whoever can no longer be
    allocated, say because they left Project, is marked not available."""
    rows = (await session.execute(
        text(f"""
            SELECT m.project_id, u.id, u.name, u.email, u.role, {_AVAILABLE} AS available
              FROM vendor_project_members m JOIN users u ON u.id = m.user_id
             WHERE m.tenant_id = :tid AND {CLIENT_SIDE} ORDER BY u.name, u.email
        """),  # skipcq: BAN-B608
        {"tid": tenant_id},
    )).mappings().all()
    out: dict[str, list[dict]] = {}
    for m in rows:
        out.setdefault(str(m["project_id"]), []).append({**_person(m), "available": bool(m["available"])})
    return out


async def overview(session: AsyncSession, *, tenant_id: str | UUID, actor: dict) -> dict:
    """Every vendor's open sites with the Blue Tokai people on each and whom this
    person may add, plus the people to pick from."""
    vendors = (await session.execute(
        text("SELECT id, name, status, handler_choice FROM vendors WHERE tenant_id = :tid ORDER BY name"), {"tid": tenant_id},
    )).mappings().all()
    sites = (await session.execute(
        text("""
            SELECT id, vendor_id, ca_code, name, city FROM vendor_projects
             WHERE tenant_id = :tid AND status = 'active' ORDER BY start_date DESC, name
        """),
        {"tid": tenant_id},
    )).mappings().all()
    on_site = await people_on_sites(session, tenant_id)
    people = (await session.execute(
        text(f"""
            SELECT u.id, u.name, u.email, u.role FROM users u
             WHERE u.tenant_id = :tid AND {_AVAILABLE} ORDER BY u.name, u.email
        """),  # skipcq: BAN-B608
        {"tid": tenant_id},
    )).mappings().all()
    return {
        "people": [_person(r) for r in people],
        "vendors": [{
            "id": str(v["id"]), "name": v["name"], "status": v["status"], "handler_choice": v["handler_choice"],
            "sites": [{
                "id": str(p["id"]), "ca_code": p["ca_code"], "name": p["name"], "city": p["city"],
                "people": on_site.get(str(p["id"]), []),
                "may_allocate": list(may_allocate(actor, handler_choice=v["handler_choice"],
                                                  on_site={x["id"] for x in on_site.get(str(p["id"]), [])})),
            } for p in sites if p["vendor_id"] == v["id"]],
        } for v in vendors],
    }


async def _site_and_roles(session: AsyncSession, *, tenant_id, actor: dict, project_id: UUID) -> tuple[dict, tuple[str, ...]]:
    site = (await session.execute(
        text("""
            SELECT p.id, p.site_id, p.ca_code, p.name, v.handler_choice,
                   ARRAY(SELECT CAST(m.user_id AS text) FROM vendor_project_members m WHERE m.project_id = p.id) AS on_site
              FROM vendor_projects p JOIN vendors v ON v.id = p.vendor_id
             WHERE p.id = :pid AND p.tenant_id = :tid AND p.status = 'active'
        """),
        {"pid": project_id, "tid": tenant_id},
    )).mappings().first()
    if not site:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Vendor site not found, or no longer open.")
    roles = may_allocate(actor, handler_choice=site["handler_choice"], on_site=set(site["on_site"] or ()))
    if not roles:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="The business admin picks who handles this site.")
    return dict(site), roles


def _refuse_role(role: str, roles: Sequence[str]) -> None:
    if role not in roles:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN,
                            detail="You can hand this site to executives and site staff only. The business admin picks its supervisors.")


async def _add(session: AsyncSession, *, tenant_id, actor: dict, project_id, user_id) -> bool:
    return bool((await session.execute(
        text("""
            INSERT INTO vendor_project_members (project_id, user_id, tenant_id, assigned_by)
            VALUES (:pid, :uid, :tid, :by) ON CONFLICT DO NOTHING RETURNING user_id
        """),
        {"pid": project_id, "uid": user_id, "tid": tenant_id, "by": actor["sub"]},
    )).scalar())


async def _take_off(session: AsyncSession, *, tenant_id, project_id, user_id) -> None:
    await session.execute(
        text("DELETE FROM vendor_project_members WHERE project_id = :pid AND user_id = :uid AND tenant_id = :tid"),
        {"pid": project_id, "uid": user_id, "tid": tenant_id},
    )


async def _audit(session: AsyncSession, *, tenant_id, actor: dict, site: Any, person: Any, added: bool) -> None:
    await write_audit_event(
        session, tenant_id=tenant_id, site_id=site["site_id"], actor_id=actor["sub"], actor_name=actor.get("name"),
        action="vendor_site_allocated" if added else "vendor_site_unallocated", entity_type="vendor_project", entity_id=site["id"],
        detail=f"{person['name'] or person['email']} {'to' if added else 'from'} {site['ca_code'] or ''} {site['name']}".replace("  ", " "),
    )


async def allocate(session: AsyncSession, *, tenant_id: str | UUID, actor: dict, project_id: UUID, user_id: UUID) -> None:
    """Put a Blue Tokai person on a site. Allocating them again changes nothing."""
    async with transaction(session):
        site, roles = await _site_and_roles(session, tenant_id=tenant_id, actor=actor, project_id=project_id)
        person = (await session.execute(
            text(f"""
                SELECT u.id, u.name, u.email, u.role FROM users u
                 WHERE u.id = :uid AND u.tenant_id = :tid AND {_AVAILABLE}
            """),  # skipcq: BAN-B608
            {"uid": user_id, "tid": tenant_id},
        )).mappings().first()
        if not person:
            raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                                detail="Pick someone who works in Project, or Blue Tokai site staff.")
        _refuse_role(person["role"], roles)
        if await _add(session, tenant_id=tenant_id, actor=actor, project_id=project_id, user_id=user_id):
            await _audit(session, tenant_id=tenant_id, actor=actor, site=site, person=person, added=True)


async def remove(session: AsyncSession, *, tenant_id: str | UUID, actor: dict, project_id: UUID, user_id: UUID) -> None:
    """Take a Blue Tokai person off a site: it leaves their page on the next
    request. The vendor's own staff are the owner's to remove, so not found here."""
    async with transaction(session):
        site, roles = await _site_and_roles(session, tenant_id=tenant_id, actor=actor, project_id=project_id)
        person = (await session.execute(
            text(f"""
                SELECT u.name, u.email, u.role FROM vendor_project_members m JOIN users u ON u.id = m.user_id
                 WHERE m.project_id = :pid AND m.user_id = :uid AND m.tenant_id = :tid AND {CLIENT_SIDE}
            """),  # skipcq: BAN-B608
            {"pid": project_id, "uid": user_id, "tid": tenant_id},
        )).mappings().first()
        if not person:
            return
        if not actor_is_business_admin(actor):
            _refuse_role(person["role"], roles)
        await _take_off(session, tenant_id=tenant_id, project_id=project_id, user_id=user_id)
        await _audit(session, tenant_id=tenant_id, actor=actor, site=site, person=person, added=False)


async def set_choice(session: AsyncSession, *, tenant_id: str | UUID, actor: dict, vendor_id: UUID, choice: str) -> None:
    """Keep the choice of a vendor's Blue Tokai people with the business admin, or
    leave it to the Project supervisors. People already allocated stay."""
    async with transaction(session):
        done = (await session.execute(
            text("UPDATE vendors SET handler_choice = :c, updated_at = now() WHERE id = :vid AND tenant_id = :tid RETURNING id"),
            {"c": choice, "vid": vendor_id, "tid": tenant_id},
        )).scalar()
        if not done:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Vendor not found.")
        await write_audit_event(
            session, tenant_id=tenant_id, site_id=None, actor_id=actor["sub"], actor_name=actor.get("name"),
            action="vendor_handler_choice_changed", entity_type="vendor", entity_id=vendor_id, to_value=choice,
        )


async def set_staff_sites(session: AsyncSession, *, tenant_id: str | UUID, actor: dict, vendor_id: str, user_id: UUID,
                          project_ids: Sequence[UUID]) -> None:
    """The vendor owner chooses exactly which of the company's open sites one of
    their site staff sees. Sites that are closed stay as they were."""
    async with transaction(session):
        person = (await session.execute(
            text("""
                SELECT u.name, u.email FROM users u JOIN vendor_users vu ON vu.user_id = u.id
                 WHERE u.id = :uid AND u.tenant_id = :tid AND u.is_active
                   AND vu.vendor_id = CAST(:vid AS uuid) AND vu.vendor_role = 'site_supervisor'
            """),
            {"uid": user_id, "tid": tenant_id, "vid": vendor_id},
        )).mappings().first()
        if not person:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="That person is not on your site staff.")
        sites = (await session.execute(
            text("""
                SELECT p.id, p.site_id, p.ca_code, p.name,
                       EXISTS (SELECT 1 FROM vendor_project_members m WHERE m.project_id = p.id AND m.user_id = :uid) AS has
                  FROM vendor_projects p
                 WHERE p.tenant_id = :tid AND p.vendor_id = CAST(:vid AS uuid) AND p.status = 'active'
            """),
            {"uid": user_id, "tid": tenant_id, "vid": vendor_id},
        )).mappings().all()
        wanted = set(project_ids)
        if wanted - {p["id"] for p in sites}:
            raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail="Choose from your company's open sites.")
        for p in sites:
            want = p["id"] in wanted
            if want == p["has"]:
                continue
            if want:
                await _add(session, tenant_id=tenant_id, actor=actor, project_id=p["id"], user_id=user_id)
            else:
                await _take_off(session, tenant_id=tenant_id, project_id=p["id"], user_id=user_id)
            await _audit(session, tenant_id=tenant_id, actor=actor, site=p, person=person, added=want)
