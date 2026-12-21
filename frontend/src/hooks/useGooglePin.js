// skipcq: JS-0833
import { useRef, useState } from 'react';
import { isValidPin, looksLikeMapsUrl, pickCoordsFromString, PIN_ERROR } from '../lib/googleMaps.js';
import { expandMapsLink } from '../services/api/siteService.js';

// Full links carry their coordinates; short ones are opened by the backend first.
async function coordsFromLink(url) {
  const direct = pickCoordsFromString(url);
  if (direct) return { coords: direct };
  try {
    return { coords: pickCoordsFromString((await expandMapsLink(url)).url) };
  } catch (err) {
    return { coords: null, error: err?.detail || err?.message };
  }
}

// The Google pin box, shared by New pipeline and Add details. A Maps link typed
// or pasted into it is swapped for its coordinates, and the form keeps both:
// `googlePin` = "lat, lng", `googleMapsUrl` = the link they were read from. A
// link that gives no coordinates stays in the box with an error and is not kept.
export default function useGooglePin(value, setForm) {
  const [status, setStatus] = useState(null); // { tone: 'info'|'ok'|'err', msg }
  const resolving = useRef(null);

  const change = (text) => {
    resolving.current = null;
    setStatus(null);
    // The link belongs to the pin it gave, so editing the pin drops it.
    setForm((prev) => ({ ...prev, googlePin: text, googleMapsUrl: '' }));
  };

  const resolve = async (text) => {
    if (!looksLikeMapsUrl(text)) return;
    const url = text.trim();
    if (resolving.current === url) return;
    resolving.current = url;
    setForm((prev) => ({ ...prev, googlePin: url, googleMapsUrl: '' }));
    setStatus({ tone: 'info', msg: 'Resolving Google Maps link…' });
    const { coords, error } = await coordsFromLink(url);
    if (resolving.current !== url) return; // the box was edited meanwhile
    resolving.current = null;
    if (isValidPin(coords)) {
      setForm((prev) => ({ ...prev, googlePin: coords, googleMapsUrl: url }));
      setStatus({ tone: 'ok', msg: `Pin set · ${coords}` });
    } else {
      setStatus({ tone: 'err', msg: `This link gives no coordinates${error ? ` (${error})` : ''}. ${PIN_ERROR}` });
    }
  };

  // A pasted link fills in its coordinates straight away; other text pastes as usual.
  const paste = (e) => {
    const text = e.clipboardData.getData('text');
    if (!looksLikeMapsUrl(text)) return;
    e.preventDefault();
    resolve(text);
  };

  const note = status || (value && !isValidPin(value) ? { tone: 'err', msg: PIN_ERROR } : null);
  return { note, change, paste, resolve };
}
