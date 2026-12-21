"""#504 — a pin is coordinates, and a Maps link is stored with the coordinates
read from it. The accepted and refused links match googleMaps.test.js."""
from types import SimpleNamespace

import httpx
import pytest
from fastapi import HTTPException
from pydantic import ValidationError

from app.domain.google_pin import clean_location
from app.domain.schemas.site import CreateDraftRequest
from app.integrations.maps_links import expand_maps_link
from app.routers.sites import router as sites_router
from app.services import bd_service
from app.services.bd_service import _apply_incoming_pipeline_fields, _normalise_detail_keys, _pipeline_before_incoming

PIN = "19.1183, 72.9089"
LINK = "https://maps.app.goo.gl/abc123"

GOOD_LINKS = [
    LINK,
    "https://maps.app.goo.gl/abc123?g_st=ic",
    "https://goo.gl/maps/abc123",
    "https://www.google.com/maps/place/Powai/@19.1183,72.9089,17z",
    "https://www.google.co.in/maps?q=19.1183,72.9089",
    "https://maps.google.com/?q=19.1183,72.9089",
]
BAD_LINKS = [
    "https://maps.app.googl/abc123",  # the production one: no dot in goo.gl
    "https://maps.app.goo.gl/",
    "https://maps.app.goo.gl",
    "https://maps.app.goo.gl/abchttps://maps.app.goo.gl/def",
    "https://www.google.com/maps",
    "https://evil.example/?u=https://maps.app.goo.gl/abc123",
    "https://share.google/abc123",
    "javascript:alert(1)//google.com/maps/x",
]


@pytest.mark.parametrize("link", GOOD_LINKS)
def test_pin_and_link_are_both_kept(link):
    assert clean_location(f" {PIN} ", f" {link} ") == (PIN, link)


def test_scheme_is_added_and_blank_is_not_sent():
    assert clean_location(PIN, "maps.app.goo.gl/abc123") == (PIN, LINK)
    assert clean_location("  ", "") == (None, None)
    assert clean_location(PIN, None) == (PIN, None)


@pytest.mark.parametrize("link", BAD_LINKS)
def test_half_links_are_refused(link):
    with pytest.raises(ValueError):
        clean_location(PIN, link)


@pytest.mark.parametrize("pin", [*GOOD_LINKS, *BAD_LINKS, "Powai", "19.1183", "95.1, 72.9", "19.1, 190.5"])
def test_only_coordinates_are_a_pin(pin):
    with pytest.raises(ValueError):
        clean_location(pin, None)


def test_a_link_without_its_coordinates_is_refused():
    with pytest.raises(ValueError):
        clean_location(None, LINK)
    with pytest.raises(ValidationError):
        CreateDraftRequest(name="s", city="Mumbai", visit_date="2026-12-21", google_maps_url=LINK)


def test_details_are_checked_on_the_raw_dict_path():
    # What the form's "submit for review" sends: camelCase, no schema.
    with pytest.raises(HTTPException) as e:
        _normalise_detail_keys({"googlePin": "https://maps.app.googl/abc123"})
    assert e.value.status_code == 422
    out = _normalise_detail_keys({"googlePin": PIN, "googleMapsUrl": LINK})
    assert (out["google_pin"], out["google_maps_url"]) == (PIN, LINK)
    assert _normalise_detail_keys({}) == {}


def _save(site_pin, site_url, **details):
    fields = dict.fromkeys(("name", "city", "model", "spoc_name", "expected_rent", "rent_type", "area_sqft",
                            "revshare_dinein_pct", "revshare_delivery_pct"))
    site = SimpleNamespace(**fields, google_maps_pin=site_pin, google_maps_url=site_url)
    _, incoming = _pipeline_before_incoming(site, _normalise_detail_keys(details))
    _apply_incoming_pipeline_fields(site, incoming)
    return site.google_maps_pin, site.google_maps_url


def test_saving_details_keeps_pin_and_link_together():
    new_link = "https://maps.app.goo.gl/new"
    assert _save("1.5, 2.5", LINK, googlePin=PIN, googleMapsUrl=new_link) == (PIN, new_link)
    assert _save("1.5, 2.5", LINK, googlePin=PIN) == (PIN, None)  # edited by hand: the old link no longer matches
    assert _save(PIN, LINK, googlePin=PIN) == (PIN, LINK)
    assert _save("1.5, 2.5", LINK, city="Pune") == ("1.5, 2.5", LINK)


FULL = "https://www.google.com/maps/place/Powai/@19.1,72.8,17z/data=!3m1!8m2!3d19.1183!4d72.9089"


async def _expand(link, redirects):
    """Run expand_maps_link against a fake Google; also returns the hosts asked."""
    asked = []

    def google(request):
        asked.append(request.url.host)
        to = redirects.get(str(request.url))
        return httpx.Response(302, headers={"location": to}) if to else httpx.Response(404)

    async with httpx.AsyncClient(transport=httpx.MockTransport(google)) as client:
        return await expand_maps_link(client, link), asked


async def test_a_short_link_opens_to_the_full_one():
    assert await _expand("maps.app.goo.gl/abc123", {LINK: FULL}) == (FULL, ["maps.app.goo.gl"])
    assert await _expand("https://goo.gl/maps/x", {"https://goo.gl/maps/x": LINK, LINK: FULL}) == (
        FULL, ["goo.gl", "maps.app.goo.gl"])
    assert await _expand(FULL, {}) == (FULL, [])


async def test_only_short_link_hosts_are_ever_requested():
    assert await _expand(LINK, {}) == (None, ["maps.app.goo.gl"])                          # dead link
    assert await _expand(LINK, {LINK: "http://169.254.169.254/x"}) == (None, ["maps.app.goo.gl"])
    assert await _expand(LINK, {LINK: LINK}) == (None, ["maps.app.goo.gl"] * 3)            # loop
    for bad in [*BAD_LINKS, "http://169.254.169.254/", "https://maps.app.goo.gl@evil.example/x"]:
        assert await _expand(bad, {}) == (None, []), bad


def test_the_route_is_not_shadowed_by_site_id():
    paths = [r.path for r in sites_router.routes if "GET" in r.methods]
    assert paths.index("/sites/maps-link") < paths.index("/sites/{site_id}")


@pytest.mark.asyncio
@pytest.mark.parametrize("saved_pin", ["https://maps.app.googl/abc", None])
async def test_review_needs_a_good_saved_pin_even_when_none_is_sent(monkeypatch, make_session, saved_pin):
    site = SimpleNamespace(
        id="s", status="shortlisted", submitted_by="u", assigned_to=None,
        google_maps_pin=saved_pin, details_submitted_at=None,
    )

    async def fetch(*_args, **_kwargs):
        return site

    monkeypatch.setattr(bd_service, "fetch_site_for_update_or_404", fetch)
    monkeypatch.setattr(bd_service, "_assert_can_edit_details", lambda *_: None)
    with pytest.raises(HTTPException) as err:
        await bd_service.svc_submit_details(
            make_session(), tenant_id="t", actor={"sub": "u", "name": "n", "role": "executive"}, site_id="s",
        )
    assert err.value.status_code == 422
    assert site.status == "shortlisted"
