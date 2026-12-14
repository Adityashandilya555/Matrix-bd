"""The vendor fills in the initiation once; from then on only Blue Tokai staff
change it, and every change is kept. Also: who may hand a vendor site to whom.
"""
from __future__ import annotations

import uuid

import pytest
from fastapi import HTTPException

from app.services import vendor_allocation_service as allocation
from app.services import vendor_project_service as projects

TENANT, VENDOR, PROJECT = (str(uuid.uuid4()) for _ in range(3))
VENDOR_ITEM, BRAND_ITEM, HIDDEN_ITEM = (str(uuid.uuid4()) for _ in range(3))
VENDOR_STAFF = {"sub": str(uuid.uuid4()), "name": "Ravi", "vendor_role": "site_supervisor"}
CLIENT_STAFF = {"sub": str(uuid.uuid4()), "name": "Asha", "vendor_role": "client_staff"}
EMPTY = {"id": PROJECT, "site_id": None, "supervisor_name": None, "supervisor_phone": None, "crew_size": None, "delivery_plan": None}
FULL = {**EMPTY, "supervisor_name": "Dev", "supervisor_phone": "98", "crew_size": 12, "delivery_plan": "Monday"}
CHECKLIST = {
    "vendor": [{"item_id": VENDOR_ITEM, "kind": "mobilisation_vendor", "label": "Hoarding up", "checked": False}],
    "client": [{"item_id": VENDOR_ITEM, "kind": "mobilisation_vendor", "label": "Hoarding up", "checked": False},
               {"item_id": BRAND_ITEM, "kind": "mobilisation_brand", "label": "Mall NOC", "checked": False}],
}


@pytest.fixture
def save(monkeypatch, make_session):
    """Run save_initiation on one project row and return the history rows written."""
    async def run(row, actor, body):
        async def project(*_a, lock=False, **_k):
            assert lock                                  # 'from' values must be the ones replaced
            return row

        async def checklist(_s, _t, _p, audience):
            return CHECKLIST[audience]

        async def detail(*_a, **_k):
            return {}
        monkeypatch.setattr(projects, "_vendor_project", project)
        monkeypatch.setattr(projects, "_checklist_for", checklist)
        monkeypatch.setattr(projects, "vendor_project_detail", detail)
        db = make_session()
        await projects.save_initiation(db, tenant_id=TENANT, actor=actor, project_id=PROJECT, body=body)
        return [(a.field_name, a.from_value, a.to_value, a.actor_name) for a in db.added if a.action == "vendor_initiation_changed"]
    return run


def test_locked_once_every_detail_is_in():
    assert projects.initiation_locked(FULL)
    for f in projects._INITIATION:
        assert not projects.initiation_locked({**FULL, f: None})


async def test_the_vendor_fills_it_in_then_cannot_change_it(save):
    changes = await save({**FULL, "delivery_plan": None}, VENDOR_STAFF,
                         {"supervisor_name": "Dev", "delivery_plan": " Monday ", "checks": {VENDOR_ITEM: True, BRAND_ITEM: True}})
    # Unchanged values leave no trace, and Blue Tokai's item is not the vendor's to tick.
    assert changes == [("delivery_plan", None, "Monday", "Ravi"), (f"check:{VENDOR_ITEM}", "Not ticked", "Ticked", "Ravi")]
    for body in ({"crew_size": 4}, {"checks": {VENDOR_ITEM: True}}):
        with pytest.raises(HTTPException) as e:
            await save(FULL, VENDOR_STAFF, body)
        assert e.value.status_code == 409


async def test_blue_tokai_staff_change_it_once_the_vendor_is_done(save):
    changes = await save(FULL, CLIENT_STAFF, {"crew_size": 9000, "checks": {VENDOR_ITEM: True, BRAND_ITEM: True, HIDDEN_ITEM: True}})
    assert changes == [("crew_size", "12", "500", "Asha"), (f"check:{VENDOR_ITEM}", "Not ticked", "Ticked", "Asha"),
                       (f"check:{BRAND_ITEM}", "Not ticked", "Ticked", "Asha")]
    with pytest.raises(HTTPException) as e:              # blanking one would hand it back to the vendor
        await save(FULL, CLIENT_STAFF, {"delivery_plan": "  "})
    assert e.value.status_code == 422


async def test_before_that_blue_tokai_staff_tick_their_own_items_only(save):
    changes = await save(EMPTY, CLIENT_STAFF, {"checks": {VENDOR_ITEM: True, BRAND_ITEM: True}})
    assert [c[0] for c in changes] == [f"check:{BRAND_ITEM}"]
    with pytest.raises(HTTPException) as e:
        await save(EMPTY, CLIENT_STAFF, {"supervisor_name": "Asha's pick"})
    assert e.value.status_code == 409


async def test_history_never_shows_an_item_the_audience_cannot_see(make_session, fake_result):
    def rows():
        return fake_result(mappings_rows=[
            {"actor_name": "Asha", "field_name": f, "detail": f, "from_value": None, "to_value": "x", "created_at": None}
            for f in ("crew_size", f"check:{VENDOR_ITEM}", f"check:{HIDDEN_ITEM}")])
    seen = await projects._initiation_history(make_session(rows()), TENANT, PROJECT, CHECKLIST["vendor"], "vendor")
    assert [h["field"] for h in seen] == ["crew_size", f"check:{VENDOR_ITEM}"]
    assert len(await projects._initiation_history(make_session(rows()), TENANT, PROJECT, CHECKLIST["client"], "admin")) == 3


# ── Who may hand a site to whom ──────────────────────────────────────────────

EVERYONE, FIELD = ("supervisor", "executive", "vendor"), ("executive", "vendor")


@pytest.mark.parametrize("role,choice,theirs,expected", [
    ("business_admin", "admin", False, EVERYONE),
    ("supervisor", "project", False, EVERYONE),
    ("supervisor", "admin", True, FIELD),                     # handing on a site of their own
    ("supervisor", "admin", False, ()),
    ("executive", "project", True, ()),
])
def test_who_may_allocate(role, choice, theirs, expected):
    me = {"sub": "me", "role": role, "real_role": role}
    assert allocation.may_allocate(me, handler_choice=choice, on_site={"me"} if theirs else {"someone"}) == expected


async def test_a_supervisor_hands_on_their_own_site_but_not_to_a_supervisor(make_session, fake_result):
    me = {"sub": str(uuid.uuid4()), "name": "Sup", "role": "supervisor", "real_role": "supervisor"}
    site = {"id": uuid.UUID(PROJECT), "site_id": None, "ca_code": "CA-1", "name": "Indiranagar", "handler_choice": "admin", "on_site": [me["sub"]]}
    ids = {"tenant_id": TENANT, "actor": me, "project_id": uuid.UUID(PROJECT), "user_id": uuid.uuid4()}

    def person(role):
        return fake_result(mappings_rows=[{"id": ids["user_id"], "name": "Asha", "email": "asha@example.com", "role": role}])
    db = make_session(fake_result(mappings_rows=[site]), person("executive"), fake_result(scalar=ids["user_id"]))
    await allocation.allocate(db, **ids)
    assert "INSERT INTO vendor_project_members" in db.executed[2] and db.added[0].action == "vendor_site_allocated"
    with pytest.raises(HTTPException) as e:
        await allocation.allocate(make_session(fake_result(mappings_rows=[site]), person("supervisor")), **ids)
    assert e.value.status_code == 403
    with pytest.raises(HTTPException) as e:              # not someone on Blue Tokai's side
        await allocation.allocate(make_session(fake_result(mappings_rows=[site]), fake_result(mappings_rows=[])), **ids)
    assert e.value.status_code == 422
    with pytest.raises(HTTPException) as e:              # not their site, and the admin keeps the choice
        await allocation.allocate(make_session(fake_result(mappings_rows=[{**site, "on_site": []}])), **ids)
    assert e.value.status_code == 403
