"""FastAPI dependencies: get_db, get_current_user, get_tenant."""
from __future__ import annotations

import logging
from typing import Annotated, Optional

from fastapi import Depends, Header, HTTPException, Request, status
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import settings
from app.core.security import AuthError, decode_token
from app.rbac.roles import Role
from app.db.session import get_db
from app.services import auth_repo


_log = logging.getLogger("matrix.deps")

DbDep = Annotated[AsyncSession, Depends(get_db)]


# Demo user used only when ALLOW_ANON_DEMO_USER=true. Must be off in prod.
_DEMO_USER = {
    "sub": "00000000-0000-0000-0000-000000000001",
    "name": "Riya Sharma (demo)",
    "email": "demo@bluetokai.local",
    "role": "executive",
    "tenant_id": "00000000-0000-0000-0000-000000000099",
    "city": "Mumbai",
}


# HTTP methods an observer may use. OPTIONS is included so CORS preflight is
# never refused; HEAD because it is a GET without a body.
_READ_METHODS = frozenset({"GET", "HEAD", "OPTIONS"})


# Roles an observer may present as while reading a module. Deliberately NOT
# business_admin: services/_common.py's actor_is_business_admin() accepts either
# `real_role` OR `role`, so admitting it here would let an observer satisfy an
# admin-tier check on any read path. Supervisor and executive are the two the
# Workspace Access panel offers, and neither is an escalation — an observer
# already reads everything through the guard bypasses; this only decides which
# shape a module page renders in.
_OBSERVER_OVERRIDE_ROLES = frozenset({Role.SUPERVISOR.value, Role.EXECUTIVE.value})


# Marker left on the claims when a supervisor sends an X-Override-Module it holds
# no approved grant for. A marker rather than a raise because
# _apply_workspace_override runs BEFORE the db.rollback() below, and raising
# there leaves the read transaction open — the #103 savepoint regression.
# _assert_workspace_access pops it after the rollback.
_OVERRIDE_REFUSED = "_override_refused"


# /auth/whoami is exempt from that refusal on purpose. It is the bootstrap probe,
# and SessionContext treats a 403 there as an auth rejection — on first load it
# CLEARS THE TOKEN. So 403-ing a stale override would sign a supervisor out
# instead of merely dropping the override. Reporting the refusal in the claims
# instead is what lets the client self-correct. /auth/refresh and /auth/logout
# need no entry: neither reaches this dependency.
#
# Matched with `in`, never endswith: a suffix test would exempt ANY path ending
# in /auth/whoami, turning the refusal back into the silent drop it exists to
# prevent. No route ends that way today, which is exactly the kind of thing that
# stops being true without anyone noticing. Both forms are listed because the
# routers are mounted under settings.api_prefix while tests address the bare path.
_OVERRIDE_EXEMPT_PATHS = frozenset({
    f"{settings.api_prefix}/auth/whoami",
    "/auth/whoami",
})


def _assert_may_write(claims: dict, request: Request) -> None:
    """Refuse any state-changing request from a read-only `observer`.

    Enforced here because every one of the 106 tenant-scoped mutating routes
    reaches get_current_user (via require_role, require_module, CurrentUser or
    TenantId), so this is the only place the rule has to exist. The 16 routes
    that do NOT reach it are pre-session auth or platform-admin-key tenancy
    endpoints — not observer surface. tests/test_observer_readonly.py enumerates
    and asserts exactly that.

    Keyed on real_role, never role: role is rewritten by the X-Override-Role
    header, so an observer viewing a module "as supervisor" would otherwise lift
    its own restriction.

    NOTE for anyone moving this call — it must stay AFTER the db.rollback() in
    get_current_user. The is_active SELECT autobegins a transaction, and raising
    before it is released leaves it open; that is the #103 regression where every
    write was silently rolled back into a savepoint.
    """
    if claims.get("real_role") == Role.OBSERVER.value and request.method not in _READ_METHODS:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Observer access is read-only.",
        )


def _assert_workspace_access(claims: dict, request: Request) -> None:
    """Refuse a supervisor or executive whose X-Override-Module has no approved grant.

    MUST stay AFTER the db.rollback() in get_current_user, exactly like
    _assert_may_write — the membership SELECT autobegins a transaction and
    raising before it is released is the #103 savepoint regression, where every
    later write was silently rolled back.

    The private marker is popped, not read, so it never reaches a response body;
    only the public `workspace_access_refused` survives, and only on the exempt
    path.
    """
    refused = claims.pop(_OVERRIDE_REFUSED, None)
    if not refused:
        return
    if request.url.path in _OVERRIDE_EXEMPT_PATHS:
        claims["workspace_access_refused"] = refused
        return
    raise HTTPException(
        status_code=status.HTTP_403_FORBIDDEN,
        detail=f"You do not have approved workspace access to '{refused}'.",
    )


# ── Vendor platform (migration 20261104) ─────────────────────────────────────
# A vendor token may reach only its own portal and the auth routes. Everything
# else in the API was built for Blue Tokai staff, and a few routes check only
# that the caller is signed in to the tenant, so the rule is default-deny here,
# at the one dependency every authenticated route passes through, rather than
# opt-in per route. Matched with startswith on a trailing slash, so
# /vendor-admin (Blue Tokai's side) is NOT admitted.
_VENDOR_ALLOWED_PREFIXES = tuple(
    f"{base}{suffix}"
    for base in (settings.api_prefix, "")
    for suffix in ("/vendor/", "/auth/")
)
_VENDOR_REFUSED = "_vendor_refused"


async def _load_vendor_link(db: AsyncSession, claims: dict, db_role: str) -> str:
    """Attach the CURRENT vendor link to a Vendor-side session's claims, read
    from the DB, and return the role the session runs with.

    Two kinds of session qualify. A vendor account always runs as 'vendor'. A
    Project person allocated to vendor sites runs as 'vendor' only on a token
    issued by the Vendor side of the login; their ordinary Matrix token is
    untouched. Running as 'vendor' is a step DOWN for them: the session is
    confined to /vendor/* like any other and ignores the override headers.

    The token's vendor_id is only a hint for the UI; this re-read makes
    suspending a vendor, moving a user or taking someone off their last site take
    effect on the next request. Never raises — a refusal is flagged and raised by
    _assert_vendor_scope after the db.rollback(), exactly like _OVERRIDE_REFUSED
    (#103).
    """
    if db_role != Role.VENDOR.value and claims.get("platform") != "vendor":
        claims["vendor_id"] = None
        claims["platform"] = None
        return db_role
    link = await auth_repo.get_portal_link(db, user_id=claims["sub"], tenant_id=claims["tenant_id"], role=db_role)
    if link and link["vendor_status"] == "active":
        claims["vendor_id"] = str(link["vendor_id"]) if link["vendor_id"] else None
        claims["vendor_role"] = link["vendor_role"]
        claims["platform"] = "vendor"
    else:
        claims["vendor_id"] = None
        claims[_VENDOR_REFUSED] = True
    return Role.VENDOR.value


def _assert_vendor_scope(claims: dict, request: Request) -> None:
    """Confine a vendor session to /vendor/* and the auth routes.

    Keyed on real_role (never role), and must stay AFTER the db.rollback() in
    get_current_user, like _assert_may_write.
    """
    if claims.get("real_role") != Role.VENDOR.value:
        return
    if claims.pop(_VENDOR_REFUSED, None):
        raise AuthError("Your vendor account is suspended or no longer linked. Sign in again.")
    path = getattr(getattr(request, "url", None), "path", "")
    if not path.startswith(_VENDOR_ALLOWED_PREFIXES):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Vendor accounts can only use the vendor portal.",
        )


def _apply_workspace_override(
    claims: dict,
    *,
    db_role: str,
    has_executive_access: bool,
    has_module_grant: bool,
    has_exec_module_grant: bool,
    home_module: Optional[str],
    override_role: Optional[str],
    override_module: Optional[str],
    path: str = "",
) -> None:
    """Rewrite the EFFECTIVE role/module from the X-Override-* headers.

    Five callers may drive another role or module, each for a different reason:

    * ``business_admin`` — workspace access, unrestricted, the original feature.
    * ``observer`` — read-only module switching. It already reads every module
      through the guard bypasses in rbac/guards.py, so this exists only so a
      module page renders in the shape its own supervisor (or executive) sees,
      rather than whatever shape an unrecognised role falls through to. Setting
      ``module`` is what scopes the module queries at all — an observer's token
      carries no module claim of its own. Its role is allowlisted, never
      business_admin (see _OBSERVER_OVERRIDE_ROLES).
    * a ``supervisor`` holding an APPROVED grant — may enter another module as
      that module's supervisor. The grant is re-read from
      supervisor_module_access_grants on every request, so a revoke lands on the
      next one rather than at token expiry. ``override_role`` is deliberately
      NOT read there: inside a borrowed module the caller is that module's
      supervisor and nothing else, and ``has_executive_access`` is a fact about
      their OWN module (it is computed against :own), so honouring an executive
      override here would hand out an identity nobody approved.
    * a dual-role ``supervisor`` — may drop to executive inside its own module.
    * an ``executive`` holding an APPROVED grant — may enter another module as
      an executive (executive_module_access_grants, migration 20261022). Only
      the module moves; ``override_role`` is ignored for the same reason as the
      supervisor grant. No grant is refused exactly as for a supervisor. An
      NSO grant is the exception (migration 20261023): NSO has no executive
      role, so there the executive becomes an NSO SUPERVISOR — but only on the
      NSO router's own paths. See _apply_borrowed_module.

    A supervisor who sends an override module WITHOUT a grant is refused, not
    silently ignored: the request would otherwise run against their own module
    while the UI believed it was in the other one, so a write the user thinks
    lands in Legal lands in BD — and the BD routes carry no module guard. The
    refusal is only FLAGGED here; _assert_workspace_access raises it after the
    db.rollback(), because raising from here is the #103 regression.

    Only ``role`` and ``module`` move here. ``real_role`` is set by the caller
    before this runs and is never touched, which is what keeps _assert_may_write
    (and services/_common.py's actor_is_business_admin) honest.

    Extracted from get_current_user because that function is on every single
    request and this chain pushed it past the complexity gate (PY-R1000).
    """
    if db_role == "business_admin":
        if override_role:
            claims["role"] = override_role
        if override_module:
            claims["module"] = override_module
    elif db_role == Role.OBSERVER.value:
        if override_role in _OBSERVER_OVERRIDE_ROLES:
            claims["role"] = override_role
        if override_module:
            claims["module"] = override_module
    elif db_role == Role.SUPERVISOR.value:
        if override_module and override_module != home_module:
            # Borrowed supervision of another module. claims["role"] is already
            # "supervisor" from db_role, so only the module moves.
            if has_module_grant:
                claims["module"] = override_module
                claims["borrowed_module"] = override_module
            else:
                claims[_OVERRIDE_REFUSED] = override_module
        elif has_executive_access and override_role == Role.EXECUTIVE.value:
            claims["role"] = Role.EXECUTIVE.value
    elif db_role == Role.EXECUTIVE.value:
        _apply_borrowed_module(
            claims, has_grant=has_exec_module_grant,
            home_module=home_module, override_module=override_module, path=path,
        )


# NSO is supervisor-only, so an executive's NSO grant is NSO supervisor access
# (migration 20261023). The supervisor role is applied ONLY on the NSO router's
# own paths: the BD routes carry no module guard (see the note in
# _apply_workspace_override's docstring), so a supervisor role applied to the
# whole borrowed session would let this executive drive BD's supervisor-only
# actions too. Every other path keeps the executive role.
_NSO_SUPERVISOR_MODULE = "nso"
_NSO_ROUTE_PREFIX = f"{settings.api_prefix}/nso"


def _is_nso_route(path: str) -> bool:
    """Whether `path` is one of the NSO router's own routes."""
    return path == _NSO_ROUTE_PREFIX or path.startswith(_NSO_ROUTE_PREFIX + "/")


def _apply_borrowed_module(
    claims: dict, *, has_grant: bool,
    home_module: Optional[str], override_module: Optional[str], path: str = "",
) -> None:
    """Enter a borrowed module on a grant, or flag the override as refused.

    The executive branch of _apply_workspace_override, split out to keep that
    function under the complexity gate. Same contract as the supervisor branch:
    only ``module`` moves, and a missing grant is flagged for
    _assert_workspace_access rather than silently ignored — except on an NSO
    route under an NSO grant, where ``role`` becomes supervisor as well.
    ``real_role`` is never touched, so it still reads executive everywhere.
    """
    if not override_module or override_module == home_module:
        return
    if has_grant:
        claims["module"] = override_module
        claims["borrowed_module"] = override_module
        if override_module == _NSO_SUPERVISOR_MODULE and _is_nso_route(path):
            claims["role"] = Role.SUPERVISOR.value
    else:
        claims[_OVERRIDE_REFUSED] = override_module


async def get_current_user(
    request: Request,
    db: Annotated[AsyncSession, Depends(get_db)],
    authorization: Annotated[Optional[str], Header()] = None,
    x_override_role: Annotated[Optional[str], Header(alias="X-Override-Role")] = None,
    x_override_module: Annotated[Optional[str], Header(alias="X-Override-Module")] = None,
) -> dict:
    """Extract + verify the current user from the Authorization header.

    Production: requires a valid Supabase Bearer token. Missing / invalid
    tokens raise 401.

    Tokens live 24h with role/tenant baked in at login. Claims alone are
    therefore stale (#103): a deactivated or demoted user would keep full
    access until expiry, with no revocation. So every request re-checks
    `users.is_active` and takes the CURRENT role from the DB — flipping
    is_active=false is now an immediate kill switch.

    Local dev: if ALLOW_ANON_DEMO_USER=true and no header is sent, falls back
    to a fixed demo user so the UI can be driven without a real Supabase
    project.
    """
    if not authorization:
        if settings.allow_anon_demo_user:
            # Boot-time validator (#224) already confined this flag to
            # insecure-dev mode; log each time the bypass is actually exercised
            # so an accidental dev-mode deploy is visible in the request logs.
            _log.warning(
                "ALLOW_ANON_DEMO_USER bypass taken — header-less request "
                "authenticated as demo executive on tenant %s",
                _DEMO_USER["tenant_id"],
            )
            return _DEMO_USER
        raise AuthError("Missing Authorization header")

    if not authorization.startswith("Bearer "):
        raise AuthError("Authorization header must use the Bearer scheme")

    token = authorization.split(" ", 1)[1].strip()
    if not token:
        raise AuthError("Empty bearer token")

    claims = decode_token(token)

    # The JWT's OWN module, never rewritten by a header. Every fact about this
    # user as themselves — their membership row, their executive-access flag and
    # pending request — is keyed on it, so entering another module cannot move
    # them. `module_to_check` is the module being ASKED for, which is what the
    # grant is checked against.
    home_module = claims.get("module")
    claims["home_module"] = home_module
    module_to_check = x_override_module or home_module

    # :own answers "what is true of this user in their own module"; :mod answers
    # "may they act in the module this request is for". Keeping them separate is
    # what stops an override header sourcing the dual-role flag from one module
    # and applying it to another.
    _FULL_QUERY = """\
        SELECT u.role, u.is_active,
               COALESCE(umm.has_executive_access, false) AS has_executive_access,
               EXISTS(
                 SELECT 1 FROM supervisor_executive_requests req
                 WHERE req.supervisor_id = u.id
                   AND req.tenant_id = :tid
                   AND req.module = :own
                   AND req.status = 'pending'
               ) AS has_pending_executive_request,
               EXISTS(
                 SELECT 1 FROM supervisor_module_access_grants g
                 WHERE g.supervisor_id = u.id
                   AND g.tenant_id = :tid
                   AND g.module = :mod
                   AND g.status = 'approved'
               ) AS has_module_grant,
               EXISTS(
                 SELECT 1 FROM executive_module_access_grants eg
                 WHERE eg.executive_id = u.id
                   AND eg.tenant_id = :tid
                   AND eg.module = :mod
                   AND eg.status = 'approved'
                   -- The chosen supervisor must still be an active supervisor.
                   -- target_supervisor_id is ON DELETE SET NULL, and a
                   -- deactivated supervisor's Team page is unreachable, so in
                   -- either case the grant has no reporting line left — nobody
                   -- can delegate to or supervise the executive — and must stop
                   -- admitting them. (A NULL id matches no users row.)
                   -- NSO supervisor access (migration 20261023) names no
                   -- supervisor, so it is exempt.
                   AND (eg.module = 'nso' OR EXISTS (
                     SELECT 1 FROM users ts
                     WHERE ts.id = eg.target_supervisor_id
                       AND ts.role = 'supervisor' AND ts.is_active
                   ))
               ) AS has_exec_module_grant
        FROM users u
        LEFT JOIN user_module_memberships umm
          ON u.id = umm.user_id
         AND umm.module = :own
         AND umm.tenant_id = :tid
        WHERE u.id = :uid
        -- An executive can hold several membership rows in one module (one per
        -- supervisor, migration 20260818), so this LEFT JOIN can match more than
        -- once and .first() would pick arbitrarily. has_executive_access is a
        -- supervisor flag and false on every executive row, so nothing moves
        -- today — but order it so the permissive row always wins rather than
        -- whichever the planner happened to emit.
        ORDER BY COALESCE(umm.has_executive_access, false) DESC
        LIMIT 1
    """
    params = {
        "uid": claims["sub"], "mod": module_to_check,
        "own": home_module, "tid": claims["tenant_id"],
    }
    # The migration adding supervisor_executive_requests / has_executive_access
    # landed long ago (the ledger runner guarantees migrations on boot), so the
    # old try/except fallback only masked genuine DB errors behind a warning +
    # second query. Removed (#373) — a real failure now surfaces to the caller.
    row = (await db.execute(text(_FULL_QUERY), params)).mappings().first()

    if not row or not row["is_active"]:
        raise AuthError("Account is inactive or no longer exists. Sign in again.")

    db_role = await _load_vendor_link(db, claims, row["role"])
    claims["role"] = db_role
    claims["real_role"] = db_role
    claims["has_executive_access"] = row.get("has_executive_access", False)
    claims["has_pending_executive_request"] = row.get("has_pending_executive_request", False)
    _apply_workspace_override(
        claims,
        db_role=db_role,
        has_executive_access=bool(row.get("has_executive_access")),
        has_module_grant=bool(row.get("has_module_grant")),
        has_exec_module_grant=bool(row.get("has_exec_module_grant")),
        home_module=home_module,
        override_role=x_override_role,
        override_module=x_override_module,
        # getattr: a stub request with no URL (several auth tests use one)
        # simply never matches the NSO prefix.
        path=getattr(getattr(request, "url", None), "path", ""),
    )

    # The is_active SELECT above AUTO-BEGAN a transaction on the request-scoped
    # session (SQLAlchemy 2.0 autobegin). If left open, the service-layer
    # transaction() helper sees in_transaction()==True and opens a SAVEPOINT
    # (begin_nested) inside it instead of a real transaction — and releasing a
    # savepoint does NOT commit the outer txn, so EVERY write was silently
    # rolled back when the session closed (regression from adding this
    # per-request check, #103). Release the read-only txn here so the write path
    # opens a real, committing transaction. Rolling back a read discards nothing.
    await db.rollback()

    _assert_workspace_access(claims, request)
    _assert_may_write(claims, request)
    _assert_vendor_scope(claims, request)

    return claims


CurrentUser = Annotated[dict, Depends(get_current_user)]


async def get_tenant(current_user: CurrentUser) -> str:
    """Extract tenant_id from the current user's claims."""
    return current_user["tenant_id"]


TenantId = Annotated[str, Depends(get_tenant)]
