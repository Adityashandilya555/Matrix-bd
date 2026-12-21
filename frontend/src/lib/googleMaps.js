// Between the two numbers: a comma, then maybe a space (dropped pins use "+").
const COORD_RE = /(-?\d{1,3}\.\d{4,})(?:,|%2C)(?:\s|\+|%20)*(-?\d{1,3}\.\d{4,})/;

// The coordinates written in a full Maps link, as "lat, lng".
// skipcq: JS-0833
export function pickCoordsFromString(s) {
  if (!s) return null;
  let m = s.match(/!3d(-?\d+\.\d+)!4d(-?\d+\.\d+)/);
  if (m) return `${m[1]}, ${m[2]}`;
  m = s.match(/[?&](?:q|ll|query|destination|center)=(-?\d+\.\d+)(?:,|%2C)(?:\s|\+|%20)*(-?\d+\.\d+)/);
  if (m) return `${m[1]}, ${m[2]}`;
  m = s.match(/@(-?\d+\.\d+),(-?\d+\.\d+)/);
  if (m) return `${m[1]}, ${m[2]}`;
  m = s.match(COORD_RE);
  if (m) return `${m[1]}, ${m[2]}`;
  return null;
}

// Same rules as backend/app/domain/google_pin.py; keep the two in step.
const MAPS_LINK_RE = /^(?:https?:\/\/)?(?:(?:maps\.app\.goo\.gl|goo\.gl\/maps)\/[a-z0-9_-]+\/?(?:\?\S*)?|(?:www\.)?google\.[a-z]{2,3}(?:\.[a-z]{2})?\/maps[/?]\S+|maps\.google\.[a-z]{2,3}(?:\.[a-z]{2})?[/?]\S+)$/i;
const PIN_RE = /^(-?\d{1,2}(?:\.\d+)?)\s*,\s*(-?\d{1,3}(?:\.\d+)?)$/;

export const PIN_ERROR = 'Enter coordinates like 19.1183, 72.9089 or paste a full Google Maps link.';

// The whole text is a Google Maps link (with or without https://).
export function looksLikeMapsUrl(s) {
  return MAPS_LINK_RE.test(String(s ?? '').trim());
}

// A pin is a "lat, lng" pair. A link is only the way to get one.
export function isValidPin(s) {
  const m = String(s ?? '').trim().match(PIN_RE);
  return Boolean(m) && Math.abs(Number(m[1])) <= 90 && Math.abs(Number(m[2])) <= 180;
}

// Where a stored pin opens: a Google link opens itself, anything else is searched
// in Maps, so text saved before pins were checked can't lead to another site.
export function pinHref(pin) {
  const text = String(pin ?? '').trim();
  if (!text || text === '—') return null;
  if (looksLikeMapsUrl(text)) return /^https?:/i.test(text) ? text : `https://${text}`;
  if (/^https:\/\/share\.google\/[\w-]+$/i.test(text)) return text;
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(text)}`;
}
