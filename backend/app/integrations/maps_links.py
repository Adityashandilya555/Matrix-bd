"""Open a short Google Maps link to get the full one it stands for.

The full link carries the place's coordinates; the forms read them from it
(frontend/src/lib/googleMaps.js). Only Google's two short-link hosts are ever
requested, and the page itself is never read: for a link without coordinates it
shows a map centred on the server's own location, which would be a wrong pin.
"""
from __future__ import annotations

from typing import Optional

import httpx

from app.domain.google_pin import is_short_link, maps_link

MAX_HOPS = 3


async def expand_maps_link(client: httpx.AsyncClient, link: str) -> Optional[str]:
    """The full link behind ``link``, or None if it leads nowhere in Google Maps.
    Raises httpx.HTTPError when Google can't be reached."""
    url = maps_link(link)
    for _ in range(MAX_HOPS):
        if not url or not is_short_link(url):
            break
        resp = await client.get(url, follow_redirects=False)
        url = maps_link(resp.headers.get("location"))
    return url if url and not is_short_link(url) else None
