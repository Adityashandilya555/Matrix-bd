"""A vendor token reaches only /vendor/* and the auth routes.

The default-deny lives in get_current_user (app/core/deps.py), the one
dependency every authenticated route passes through, and the vendor portal's
own routes use require_real_role so business admins and observers (who bypass
require_role) cannot drive a vendor's portal.
"""
from __future__ import annotations

import inspect
import uuid
from types import SimpleNamespace

import pytest
from fastapi import HTTPException

from app.core import deps
from app.core.security import AuthError
from app.rbac.roles import READ_ALL_ROLES, Role
from app.routers import vendor_admin, vendor_portal
from app.services import vendor_project_service as projects
from app.services.vendor_service import VENDOR_DETAILS


def _req(path: str, method: str = "GET"):
    return SimpleNamespace(url=SimpleNamespace(path=path), method=method)


def _vendor_claims(**over):
    c = {"sub": str(uuid.uuid4()), "tenant_id": str(uuid.uuid4()), "role": "vendor", "real_role": "vendor"}
    c.update(over)
    return c


@pytest.mark.parametrize("path", ["/api/vendor/home", "/api/vendor/projects/x/updates/today", "/api/auth/whoami", "/vendor/me", "/auth/refresh"])
def test_vendor_allowed_paths(path):
    deps._assert_vendor_scope(_vendor_claims(), _req(path))


@pytest.mark.parametrize("path", [
    "/api/sites", "/api/vendor-admin/settings", "/api/vendor", "/api/business-admin/org", "/api/users/me",
    "/api/notifications", "/api/project/queue", "/api/tenancy/workspace-info", "/api/vendorx/home",
])
def test_vendor_refused_everywhere_else(path):
    with pytest.raises(HTTPException) as e:
        deps._assert_vendor_scope(_vendor_claims(), _req(path))
    assert e.value.status_code == 403


def test_scope_keys_on_real_role_not_role():
    # An override can never lift it, and a Matrix user is never affected.
    with pytest.raises(HTTPException):
        deps._assert_vendor_scope(_vendor_claims(role="supervisor"), _req("/api/sites"))
    deps._assert_vendor_scope({"role": "supervisor", "real_role": "supervisor"}, _req("/api/sites"))


@pytest.mark.parametrize("real_role, role, sees", [
    ("business_admin", "business_admin", True), ("business_admin", "supervisor", True),   # viewing as a supervisor
    ("supervisor", "supervisor", False), ("executive", "executive", False), ("observer", "observer", False),
])
async def test_only_the_business_admin_reads_vendor_contact_and_tax_details(make_session, fake_result, real_role, role, sees):
    row = {"id": uuid.uuid4(), "name": "Acme", "legal_name": None, "gstin": None, "status": "active", "user_count": 0,
           "client_count": 0, "pending_count": 0, "project_count": 0, **dict.fromkeys(VENDOR_DETAILS, "private")}
    db = make_session(fake_result(mappings_rows=[row]), fake_result(mappings_rows=[]))
    out = await vendor_admin.list_vendors({"tenant_id": uuid.uuid4(), "real_role": real_role, "role": role}, None, db)
    assert out["vendors"][0]["name"] == "Acme"
    assert ("private" in out["vendors"][0].values()) is sees


def test_unlinked_or_suspended_vendor_is_signed_out():
    with pytest.raises(AuthError):
        deps._assert_vendor_scope(_vendor_claims(**{deps._VENDOR_REFUSED: True}), _req("/api/vendor/home"))


async def test_link_is_read_from_the_db_and_non_vendors_cost_no_query(make_session, fake_result):
    db = make_session()
    claims = {"sub": "u", "tenant_id": "t", "vendor_id": "forged"}
    await deps._load_vendor_link(db, claims, "supervisor")
    assert db.executed == [] and claims["vendor_id"] is None

    vid = str(uuid.uuid4())
    db = make_session(fake_result(mappings_rows=[{"vendor_id": vid, "vendor_role": "owner", "vendor_status": "active"}]))
    claims = _vendor_claims(vendor_id="forged-in-token")
    await deps._load_vendor_link(db, claims, "vendor")
    assert claims["vendor_id"] == vid and claims["vendor_role"] == "owner"

    db = make_session(fake_result(mappings_rows=[{"vendor_id": vid, "vendor_role": "owner", "vendor_status": "suspended"}]))
    claims = _vendor_claims()
    await deps._load_vendor_link(db, claims, "vendor")
    assert claims["vendor_id"] is None and claims[deps._VENDOR_REFUSED] is True


async def test_a_project_person_is_vendor_staff_only_on_a_vendor_side_token(make_session, fake_result):
    link = {"vendor_id": None, "vendor_role": "client_staff", "vendor_name": None, "vendor_status": "active"}
    claims = _vendor_claims(platform="vendor", vendor_id="forged-in-token")
    role = await deps._load_vendor_link(make_session(fake_result(mappings_rows=[link])), claims, "executive")
    assert (role, claims["vendor_id"], claims["vendor_role"]) == ("vendor", None, "client_staff")

    claims = _vendor_claims(platform="vendor")                        # no site left, or no longer in Project
    role = await deps._load_vendor_link(make_session(fake_result(mappings_rows=[])), claims, "executive")
    assert role == "vendor" and claims[deps._VENDOR_REFUSED] is True

    # Their ordinary Matrix token keeps their Matrix role and costs no query.
    db = make_session()
    claims = {"sub": "u", "tenant_id": "t", "role": "executive", "platform": None, "vendor_id": None}
    assert await deps._load_vendor_link(db, claims, "executive") == "executive" and db.executed == []


def test_which_sites_a_portal_user_may_open():
    me = {"sub": "u1", "vendor_id": "v1"}
    assert projects._portal_scope({**me, "vendor_role": "owner"}) == {"vendor_id": "v1", "portal": True}
    assert projects._portal_scope({**me, "vendor_role": "site_supervisor"}) == {"vendor_id": "v1", "member_id": "u1", "portal": True}
    # Blue Tokai staff: their own sites from any vendor, even when they joined through one vendor's code.
    assert projects._portal_scope({**me, "vendor_role": "client_staff"}) == {"member_id": "u1", "portal": True}
    for role in ("owner", "site_supervisor", None):                   # never an unscoped list
        with pytest.raises(HTTPException):
            projects._portal_scope({"sub": "u1", "vendor_id": None, "vendor_role": role})


def test_override_headers_never_change_a_vendor():
    claims = {"role": "vendor", "real_role": "vendor"}
    deps._apply_workspace_override(
        claims, db_role="vendor", has_executive_access=False, has_module_grant=True, has_exec_module_grant=True,
        home_module=None, override_role="business_admin", override_module="bd",
    )
    assert claims["role"] == "vendor" and "module" not in claims


def test_scope_check_runs_after_the_rollback():
    """#103: raising before db.rollback() leaves the read transaction open."""
    src = inspect.getsource(deps.get_current_user)
    assert src.index("await db.rollback()") < src.index("_assert_vendor_scope(")
    assert src.index("_load_vendor_link(") < src.index("await db.rollback()")


def test_vendor_is_not_a_read_all_role():
    assert Role.VENDOR.value not in READ_ALL_ROLES


def test_every_vendor_portal_route_requires_the_real_vendor_role():
    def names(dependant):
        for d in dependant.dependencies:
            yield getattr(d.call, "__qualname__", "")
            yield from names(d)

    for route in vendor_portal.router.routes:
        assert any(n.startswith("require_real_role") for n in names(route.dependant)), route.path


# ── The portal is view only ──────────────────────────────────────────────────

def _portal_writes() -> dict[str, object]:
    return {f"{m} {r.path}": r.endpoint for r in vendor_portal.router.routes for m in r.methods if m not in ("GET", "HEAD")}


def test_the_only_portal_writes_are_the_owners_team():
    """A new write route must be the owner's own team, or refuse like the rest."""
    open_writes = {k for k, fn in _portal_writes().items() if fn is not vendor_portal.read_only}
    assert open_writes == {
        "PUT /vendor/staff/{user_id}/sites", "POST /vendor/staff/code/rotate",
        "POST /vendor/staff/pending/{user_id}/approve", "POST /vendor/staff/pending/{user_id}/reject",
    }


@pytest.mark.parametrize("route", [
    "POST /vendor/projects/{project_id}/accept", "PUT /vendor/projects/{project_id}/initiation",
    "PUT /vendor/projects/{project_id}/brand-checks", "PUT /vendor/projects/{project_id}/updates/today",
])
async def test_site_data_is_refused_for_everyone_in_the_portal(route):
    with pytest.raises(HTTPException) as e:
        await _portal_writes()[route]("p1", _vendor_claims(vendor_role="owner"))
    assert e.value.status_code == 403 and "view only" in e.value.detail


def test_alert_emails_are_off_until_someone_can_enter_the_data():
    from app.core.config import Settings

    assert Settings.model_fields["vendor_watch_interval_secs"].default == 0
