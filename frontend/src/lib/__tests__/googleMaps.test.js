// skipcq: JS-0833
// #504: what the pin box accepts. The links match backend/tests/test_google_pin.py.
import { describe, expect, it } from 'vitest';
import { isValidPin, looksLikeMapsUrl, pickCoordsFromString, pinHref } from '../googleMaps.js';

const GOOD_LINKS = [
  'https://maps.app.goo.gl/abc123',
  'maps.app.goo.gl/abc123',
  'https://maps.app.goo.gl/abc123?g_st=ic',
  'https://goo.gl/maps/abc123',
  'https://www.google.com/maps/place/Powai/@19.1183,72.9089,17z',
  'https://www.google.co.in/maps?q=19.1183,72.9089',
  'https://maps.google.com/?q=19.1183,72.9089',
];
const BAD_LINKS = [
  'https://maps.app.googl/abc123',
  'https://maps.app.goo.gl/',
  'https://maps.app.goo.gl',
  'https://maps.app.goo.gl/abchttps://maps.app.goo.gl/def',
  'https://www.google.com/maps',
  'https://evil.example/?u=https://maps.app.goo.gl/abc123',
  'https://share.google/abc123',
  'javascript:alert(1)//google.com/maps/x',
];

describe('Google pin rules (#504)', () => {
  it('recognises whole Maps links only', () => {
    GOOD_LINKS.forEach((l) => expect(looksLikeMapsUrl(l), l).toBe(true));
    BAD_LINKS.forEach((l) => expect(looksLikeMapsUrl(l), l).toBe(false));
  });

  it('takes only coordinates as a pin', () => {
    ['19.1183, 72.9089', '19.1183,72.9089', ' -33.86, 151.2 '].forEach((p) => expect(isValidPin(p), p).toBe(true));
    [...GOOD_LINKS, ...BAD_LINKS, '', null, 'Powai', '19.1183', '95.1, 72.9', '19.1, 190.5']
      .forEach((p) => expect(isValidPin(p), String(p)).toBe(false));
  });

  it('reads the coordinates from a full link, the place before the map view', () => {
    expect(pickCoordsFromString('https://www.google.com/maps/place/X/@19.1,72.8,17z/data=!8m2!3d19.1183!4d72.9089')).toBe('19.1183, 72.9089');
    expect(pickCoordsFromString('https://www.google.com/maps/@19.1183,72.9089,17z')).toBe('19.1183, 72.9089');
    expect(pickCoordsFromString('https://maps.google.com/?q=19.1183,72.9089')).toBe('19.1183, 72.9089');
    expect(pickCoordsFromString('https://www.google.com/maps/search/19.118300,+72.908900?entry=tts')).toBe('19.118300, 72.908900');
    expect(pickCoordsFromString('https://www.google.com/maps/place/X/data=!4m2!3m1!1s0x3bcb:0xa143')).toBeNull();
    expect(pickCoordsFromString(null)).toBeNull();
  });

  it('links a stored pin: a link opens itself, coordinates open in Maps', () => {
    expect(pinHref('maps.app.goo.gl/abc123')).toBe('https://maps.app.goo.gl/abc123');
    expect(pinHref('https://share.google/abc123')).toBe('https://share.google/abc123');
    expect(pinHref('https://evil.example/x')).toMatch(/^https:\/\/www\.google\.com\/maps\/search/);
    expect(pinHref('19.1183, 72.9089')).toContain('query=19.1183%2C%2072.9089');
    expect(pinHref('')).toBeNull();
    expect(pinHref('javascript:alert(1)')).toMatch(/^https:\/\/www\.google\.com\/maps\/search/);
  });
});
