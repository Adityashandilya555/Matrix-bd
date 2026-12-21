"""The two halves of a site's location: the pin (``lat, lng``) and the Google Maps
link it was read from. ``frontend/src/lib/googleMaps.js`` applies the same rules
in the forms; keep the two in step.
"""
from __future__ import annotations

import re
from typing import Optional

_PIN = re.compile(r"^\s*(-?\d{1,2}(?:\.\d+)?)\s*,\s*(-?\d{1,3}(?:\.\d+)?)\s*$")

_SHORT = r"(?:maps\.app\.goo\.gl|goo\.gl/maps)/[a-z0-9_-]+/?(?:\?\S*)?"
_SHORT_LINK = re.compile(rf"https?://{_SHORT}", re.IGNORECASE)
_MAPS_LINK = re.compile(
    rf"(?:https?://)?(?:{_SHORT}"
    r"|(?:www\.)?google\.[a-z]{2,3}(?:\.[a-z]{2})?/maps[/?]\S+"
    r"|maps\.google\.[a-z]{2,3}(?:\.[a-z]{2})?[/?]\S+)",
    re.IGNORECASE,
)


def parse_pin(raw: Optional[str]) -> tuple[Optional[float], Optional[float]]:
    """``"12.97, 77.64"`` → ``(12.97, 77.64)``; anything else → ``(None, None)``."""
    match = _PIN.match(raw or "")
    if not match:
        return None, None
    lat, lng = float(match[1]), float(match[2])
    if not (-90 <= lat <= 90 and -180 <= lng <= 180):
        return None, None
    return lat, lng


def is_short_link(url: str) -> bool:
    """A maps.app.goo.gl or goo.gl/maps link, which has to be opened to be read."""
    return bool(_SHORT_LINK.fullmatch(url))


def maps_link(value: Optional[str]) -> Optional[str]:
    """The value as an https Google Maps link, or None if it is not a whole one."""
    value = str(value or "").strip()
    if not _MAPS_LINK.fullmatch(value):
        return None
    return value if value.lower().startswith("http") else f"https://{value}"


def clean_location(pin: Optional[str], url: Optional[str]) -> tuple[Optional[str], Optional[str]]:
    """Trim and check a pin and the Maps link it was read from (#504).

    The pin must be coordinates, the link a whole Google Maps link, and a link
    must come with its coordinates so both are stored. Accepting only Maps links
    also keeps javascript: and other unsafe schemes out of the hrefs the link is
    shown in (#87). A link pasted without a scheme gets https://. Blank means
    "not sent" and comes back as None. Raises ValueError with a message to show.
    """
    pin, url = str(pin or "").strip() or None, str(url or "").strip() or None
    if pin and parse_pin(pin) == (None, None):
        raise ValueError("Google pin must be coordinates like 19.1183, 72.9089.")
    if url and not maps_link(url):
        raise ValueError("That is not a full Google Maps link.")
    if url and not pin:
        raise ValueError("That Google Maps link gave no coordinates, so it can't be saved.")
    return pin, maps_link(url)
