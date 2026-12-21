// skipcq: JS-0833
import React from 'react';
import { pinHref } from '../../../lib/googleMaps.js';

// A site's Google pin as a link that opens in Maps, so a dead one is easy to spot.
export default function PinLink({ pin }) {
  const href = pinHref(pin);
  if (!href) return pin || '—';
  return <a href={href} target="_blank" rel="noopener noreferrer" aria-label={`${pin}, opens in Google Maps in a new tab`} style={{ color: 'var(--zm-accent)' }}>{pin}</a>;
}
