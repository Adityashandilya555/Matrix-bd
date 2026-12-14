"""Data-access helpers for the auth router (#234, 12.2; #378).

Centralises the auth SQL so the routes stay thin and never build SQL directly.
Originally just the two most common primitives — resolve a tenant by
workspace_code, resolve a user by (tenant, email) — which were copy-pasted
across the auth + tenancy routers, so the case-folding contract
(``upper(workspace_code)`` / ``lower(email)``, which the unique indexes rely on)
was duplicated and could drift. #378 moved the remaining auth-router SQL here
too (login/refresh reads, reset + signup reads/writes). The read helpers only
execute; the writers below do NOT commit — the router owns the transaction
boundary so its commit/rollback stays visible at the call site.

SECURITY: ``columns`` is interpolated into the SQL string, so it MUST only ever
receive a hard-coded, developer-supplied column list — NEVER request/user data.
Every call site in this repo passes a string literal; keep it that way.
"""
from __future__ import annotations

from typing import Any, Mapping, Optional

from sqlalchemy import text
from sqlalchemy.engine import Result, RowMapping
from sqlalchemy.ext.asyncio import AsyncSession


async def get_tenant_by_workspace_code(
    db: AsyncSession, code: str, *, columns: str = "id"
) -> Optional[Mapping[str, Any]]:
    """Resolve a tenant by its (case-insensitive) workspace_code.

    ``columns`` must be a hard-coded literal column list (see module docstring).
    """
    return (await db.execute(
        # `columns` is a hard-coded developer literal, never request/user data
        # (enforced by the module SECURITY contract); value params are bound.
        text(f"SELECT {columns} FROM tenants WHERE upper(workspace_code) = upper(:code)"),  # skipcq: BAN-B608
        {"code": code},
    )).mappings().first()


async def get_user_by_tenant_email(
    db: AsyncSession, tenant_id: Any, email: str, *, columns: str = "id"
) -> Optional[Mapping[str, Any]]:
    """Resolve a user within a tenant by (case-insensitive) email.

    ``columns`` must be a hard-coded literal column list (see module docstring).
    """
    return (await db.execute(
        # `columns` is a hard-coded developer literal, never request/user data
        # (enforced by the module SECURITY contract); value params are bound.
        text(f"SELECT {columns} FROM users WHERE tenant_id = :tid AND lower(email) = lower(:email)"),  # skipcq: BAN-B608
        {"tid": tenant_id, "email": email},
    )).mappings().first()


# ── Login / refresh reads ──────────────────────────────────────────────────

async def get_login_row(
    db: AsyncSession, *, workspace_code: str, email: str,
) -> Optional[Mapping[str, Any]]:
    """Resolve workspace → tenant AND the (tenant, email) user in ONE round trip.

    A LEFT JOIN anchored on tenants collapses two serial pooler round-trips into
    one while keeping the two distinct "no tenant" vs "no user" branches
    distinguishable (#234). Returns None only when the workspace_code is unknown;
    a known code with an unknown email yields a row whose ``user_id`` is NULL.
    """
    return (await db.execute(
        text("""
            SELECT t.id   AS tenant_id,
                   t.name AS tenant_name,
                   t.seat_limit,
                   u.id   AS user_id,
                   u.email,
                   u.name AS user_name,
                   u.role,
                   u.is_active,
                   u.assigned_city,
                   u.password_hash
              FROM tenants t
              LEFT JOIN users u
                ON u.tenant_id = t.id AND lower(u.email) = lower(:email)
             WHERE upper(t.workspace_code) = upper(:code)
        """),
        {"code": workspace_code, "email": email},
    )).mappings().first()


async def get_primary_membership(db: AsyncSession, user_id: Any) -> Mapping[str, Any]:
    """The user's deterministic primary module membership (or an empty mapping).

    ORDER BY module keeps the chosen module — and therefore the JWT's module
    claim — stable across logins (#124).
    """
    return (await db.execute(
        text("""
            SELECT module, role_in_module, supervisor_id
              FROM user_module_memberships
             WHERE user_id = :uid
             -- supervisor_id too: an executive can have several rows per module
             -- now, and without it the claim would vary between logins.
             --
             -- NULLS LAST, not FIRST. The FK is ON DELETE SET NULL, so a row
             -- with no supervisor is an ORPHANED link — preferring it would mint
             -- a JWT with no supervisor_id for someone who still has a perfectly
             -- good team in that module.
             ORDER BY module, supervisor_id NULLS LAST
             LIMIT 1
        """),
        {"uid": user_id},
    )).mappings().first() or {}


async def get_active_user_for_refresh(db: AsyncSession, user_id: Any) -> Optional[Mapping[str, Any]]:
    """User + tenant row for a refresh, gated on ``is_active = true`` so a
    deactivated/deleted account cannot re-mint a token."""
    return (await db.execute(
        text("""
            SELECT u.id, u.email, u.name, u.role, u.assigned_city,
                   t.id AS tenant_id, t.name AS tenant_name
              FROM users u
              JOIN tenants t ON t.id = u.tenant_id
             WHERE u.id = :uid AND u.is_active = true
        """),
        {"uid": user_id},
    )).mappings().first()


# ── Password-reset reads / writes ──────────────────────────────────────────

async def get_pending_reset_request(
    db: AsyncSession, *, tenant_id: Any, email: str,
) -> Optional[Mapping[str, Any]]:
    """An existing pending reset request for (tenant, email), if any (dedupe)."""
    return (await db.execute(
        text("""SELECT id FROM password_reset_requests
                 WHERE tenant_id = :tid AND lower(email) = lower(:email) AND status = 'pending'"""),
        {"tid": tenant_id, "email": email},
    )).mappings().first()


async def insert_password_reset_request(
    db: AsyncSession, *, tenant_id: Any, user_id: Any, email: str,
) -> None:
    """Enqueue a pending reset request (does not commit)."""
    await db.execute(
        text("""INSERT INTO password_reset_requests (tenant_id, user_id, email)
                VALUES (:tid, :uid, :email)"""),
        {"tid": tenant_id, "uid": user_id, "email": email},
    )


async def get_approved_reset_request(
    db: AsyncSession, *, tenant_id: Any, user_id: Any,
) -> Optional[Mapping[str, Any]]:
    """The newest still-valid approved reset request for a user, if any."""
    return (await db.execute(
        text("""SELECT id, reset_token_hash FROM password_reset_requests
                 WHERE tenant_id = :tid AND user_id = :uid AND status = 'approved'
                   AND (token_expires_at IS NULL OR token_expires_at > now())
                 ORDER BY created_at DESC LIMIT 1"""),
        {"tid": tenant_id, "uid": user_id},
    )).mappings().first()


async def update_user_password(db: AsyncSession, *, user_id: Any, password_hash: str) -> None:
    """Set a user's password_hash unconditionally (does not commit)."""
    await db.execute(
        text("UPDATE users SET password_hash = :h WHERE id = :uid"),
        {"h": password_hash, "uid": user_id},
    )


async def mark_reset_completed(db: AsyncSession, req_id: Any) -> None:
    """Mark a reset request completed (does not commit)."""
    await db.execute(
        text("UPDATE password_reset_requests SET status = 'completed', completed_at = now() WHERE id = :id"),
        {"id": req_id},
    )


async def set_first_password_if_null(
    db: AsyncSession, *, user_id: Any, password_hash: str,
) -> Result:
    """Guarded first-password write — only lands when password_hash IS NULL.

    Returns the Result so the caller can inspect ``rowcount`` and 409 on a lost
    race (never overwrite an existing password). Does not commit.
    """
    return await db.execute(
        text("""UPDATE users SET password_hash = :h
                 WHERE id = :uid AND password_hash IS NULL"""),
        {"h": password_hash, "uid": user_id},
    )


# ── Signup reads / writes ──────────────────────────────────────────────────

async def get_module_code(db: AsyncSession, code: str) -> Optional[Mapping[str, Any]]:
    """A non-revoked supervisor dept_code → (tenant_id, module)."""
    return (await db.execute(
        text("""
            SELECT tenant_id, module
              FROM module_codes
             WHERE code = :code AND revoked_at IS NULL
        """),
        {"code": code},
    )).mappings().first()


async def get_observer_code(db: AsyncSession, code: str) -> Optional[Mapping[str, Any]]:
    """A non-revoked workspace observer code → (tenant_id,).

    No module column by design: an observer is workspace-wide. Rotation revokes
    the old row, so a stale code returns None here rather than a stale tenant.
    """
    return (await db.execute(
        text("""
            SELECT tenant_id
              FROM observer_codes
             WHERE code = :code AND revoked_at IS NULL
        """),
        {"code": code},
    )).mappings().first()


async def get_supervisor_invite_code(db: AsyncSession, code: str) -> Optional[Mapping[str, Any]]:
    """A non-revoked executive supervisor_code → (tenant_id, supervisor_id, module)."""
    return (await db.execute(
        text("""
            SELECT tenant_id, supervisor_id, module
              FROM supervisor_invite_codes
             WHERE code = :code AND revoked_at IS NULL
        """),
        {"code": code},
    )).mappings().first()


async def insert_pending_signup(
    db: AsyncSession, *, user_id: Any, tenant_id: Any, role: str, email: str, name: str, notes: str,
) -> None:
    """Insert an inactive pending signup row (does not commit)."""
    await db.execute(
        text("""
            INSERT INTO users (id, tenant_id, role, email, name, is_active, notes)
            VALUES (:id, :tid, :role, :email, :name, false, :notes)
        """),
        {
            "id":    user_id,
            "tid":   tenant_id,
            "role":  role,
            "email": email,
            "name":  name,
            "notes": notes,
        },
    )


# ── Vendor platform (migration 20261104) ────────────────────────────────────
# Vendor accounts are vendor-role users of the tenant; they sign in on the
# Vendor side of the login fork with the tenant's own workspace code, so the
# tenant lookups above serve them too. These are the vendor-specific reads.

async def get_vendor_join_code(db: AsyncSession, code: str, tenant_id: Any) -> Optional[RowMapping]:
    """A live vendor join code of THIS tenant (either kind: the vendor team's
    'staff' code or the Blue Tokai team's 'client' code), with the vendor's
    status. Used only by /auth/signup/vendor; another tenant's code never
    matches."""
    return (await db.execute(
        text("""
            SELECT vc.vendor_id, vc.tenant_id, vc.kind, v.status AS vendor_status
              FROM vendor_codes vc
              JOIN vendors v ON v.id = vc.vendor_id
             WHERE upper(vc.code) = upper(:code) AND vc.kind IN ('staff', 'client')
               AND vc.revoked_at IS NULL AND vc.tenant_id = :tid
        """),
        {"code": code, "tid": tenant_id},
    )).mappings().first()


async def get_vendor_link(db: AsyncSession, user_id: Any, tenant_id: Any) -> Optional[RowMapping]:
    """The vendor company a vendor user belongs to, with its name and status."""
    return (await db.execute(
        text("""
            SELECT vu.vendor_id, vu.vendor_role, v.name AS vendor_name, v.status AS vendor_status
              FROM vendor_users vu
              JOIN vendors v ON v.id = vu.vendor_id
             WHERE vu.user_id = :uid AND vu.tenant_id = :tid
        """),
        {"uid": user_id, "tid": tenant_id},
    )).mappings().first()


# Who works in Project, as a condition on a `users u` row: an active supervisor
# or executive who belongs to the module or holds an approved grant into it.
# Read on every use, so leaving Project ends their vendor portal access too. A
# constant, never request data.
IN_PROJECT = """
    u.is_active AND u.role IN ('supervisor', 'executive') AND (
        EXISTS (SELECT 1 FROM user_module_memberships um
                 WHERE um.user_id = u.id AND um.tenant_id = u.tenant_id AND um.module = 'project')
        OR EXISTS (SELECT 1 FROM supervisor_module_access_grants g
                    WHERE g.supervisor_id = u.id AND g.tenant_id = u.tenant_id
                      AND g.module = 'project' AND g.status = 'approved')
        OR EXISTS (SELECT 1 FROM executive_module_access_grants eg
                     JOIN users ts ON ts.id = eg.target_supervisor_id AND ts.role = 'supervisor' AND ts.is_active
                    WHERE eg.executive_id = u.id AND eg.tenant_id = u.tenant_id
                      AND eg.module = 'project' AND eg.status = 'approved'))
"""


async def get_portal_link(db: AsyncSession, *, user_id: Any, tenant_id: Any, role: str) -> Optional[Mapping[str, Any]]:
    """The link a Vendor-side session runs on, in the shape of get_vendor_link.

    A vendor account has its own company. A Project person allocated to at least
    one vendor site signs in there with their Matrix account: they are Blue Tokai
    staff of those sites, whichever vendors they belong to, so no vendor is named.
    """
    if role == "vendor":
        return await get_vendor_link(db, user_id, tenant_id)
    return (await db.execute(
        text(f"""
            SELECT NULL AS vendor_id, 'client_staff' AS vendor_role, NULL AS vendor_name, 'active' AS vendor_status
              FROM users u
             WHERE u.id = :uid AND u.tenant_id = :tid AND {IN_PROJECT}
               AND EXISTS (SELECT 1 FROM vendor_project_members m WHERE m.user_id = u.id AND m.tenant_id = u.tenant_id)
        """),  # skipcq: BAN-B608
        {"uid": user_id, "tid": tenant_id},
    )).mappings().first()


async def insert_vendor_link(
    db: AsyncSession, *, user_id: Any, tenant_id: Any, vendor_id: Any, vendor_role: str,
) -> None:
    """Link a (pending or active) user to a vendor company (does not commit)."""
    await db.execute(
        text("""
            INSERT INTO vendor_users (user_id, tenant_id, vendor_id, vendor_role)
            VALUES (:uid, :tid, :vid, :vrole)
            ON CONFLICT (user_id) DO NOTHING
        """),
        {"uid": user_id, "tid": tenant_id, "vid": vendor_id, "vrole": vendor_role},
    )
