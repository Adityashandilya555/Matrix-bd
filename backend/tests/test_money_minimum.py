"""Rupee amounts typed in lakhs (2.40 for 2,40,000) are refused wherever they are entered."""
import re
from types import SimpleNamespace

import pytest
from fastapi import HTTPException
from pydantic import ValidationError

from app.domain.money import check_rupees
from app.domain.schemas.design import SubmitDeliverableRequest
from app.domain.schemas.financial_closure import FCBudgetItemIn
from app.domain.schemas.launch import LaunchRentFieldsRequest
from app.domain.schemas.project_excellence import PEBudgetItemIn, PEBudgetItemOut
from app.domain.schemas.site import CreateDraftRequest
from app.routers.sites import _FinanceDraftBody
from app.services.bd_service import _check_saved_amounts, _normalise_detail_keys


@pytest.mark.parametrize("value", [0, 1000, 3837, 240000, 34000000])
def test_full_amounts_and_zero_pass(value):
    assert check_rupees(value) == value


@pytest.mark.parametrize("value", [0.1, 2.4, 23.2, 999.99, -5000, float("nan")])
def test_amounts_in_lakhs_are_refused(value):
    with pytest.raises(ValueError):
        check_rupees(value)


def _draft(**kw):
    return CreateDraftRequest(name="s", city="Pune", visit_date="2026-12-21", **kw)


@pytest.mark.parametrize("make", [
    lambda v: _draft(expected_rent=v),
    lambda v: _draft(expected_rent=240000, rent_type="staggered", staggered_escalation=[{"year": 1, "percent": 5, "mg": v}]),
    lambda v: LaunchRentFieldsRequest(expected_rent=v),
    lambda v: LaunchRentFieldsRequest(security_deposit=v),
    lambda v: PEBudgetItemIn(idx=1, amount=v),
    lambda v: FCBudgetItemIn(idx=1, amount=v),
    lambda v: SubmitDeliverableRequest(estimated_amount=v),
    lambda v: _FinanceDraftBody(finance_amount=v),
])
def test_every_request_with_an_amount_checks_it(make):
    make(240000)
    with pytest.raises(ValidationError, match="too small"):
        make(2.4)


@pytest.mark.parametrize("details", [
    {"estSales": "23.2"}, {"nearestStarbucks": 16}, {"nearestTWC": "20"}, {"cam": "28"}, {"rent": 2.4},
    {"cadex": "45"}, {"rent": "25L"}, {"deposit": "9.2"}, {"brokerage": 1.15}, {"staggered_escalation": [{"year": 1, "percent": 5, "mg": 2.4}]},
])
def test_details_name_the_field_that_is_too_small(details):
    with pytest.raises(HTTPException) as e:
        _normalise_detail_keys(details)
    assert e.value.status_code == 422
    assert re.match(r"[A-Z][A-Za-z ]+: (₹|type the full amount)", e.value.detail)


def test_details_with_full_amounts_zero_or_blank_pass():
    out = _normalise_detail_keys({"estSales": "2320000", "cam": 0, "deposit": "", "rent": None})
    assert out["est_sales"] == "2320000"


async def test_review_checks_the_saved_amounts_too(make_session, fake_result):
    site = SimpleNamespace(id="s", expected_rent=240000, staggered_escalation=None)
    good, old = (SimpleNamespace(estimated_monthly_sales=v, cam_charges=0) for v in (2320000, 23.2))
    await _check_saved_amounts(make_session(fake_result(scalar=good)), site)
    await _check_saved_amounts(make_session(fake_result(scalar=None)), site)
    with pytest.raises(HTTPException, match="Estimated sales"):
        await _check_saved_amounts(make_session(fake_result(scalar=old)), site)
    site.expected_rent = 2.4
    with pytest.raises(HTTPException, match="Rent"):
        await _check_saved_amounts(make_session(fake_result(scalar=good)), site)


def test_a_small_budget_line_saved_earlier_can_still_be_read():
    assert PEBudgetItemOut(idx=1, amount=4.2).amount == 4.2
