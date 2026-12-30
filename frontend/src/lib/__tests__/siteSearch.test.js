// skipcq: JS-0833
import { describe, it, expect } from 'vitest';
import { matchesSearch } from '../siteSearch.js';

const site = ['CA-9001', 'Phoenix Market, Lake View', 'Pune', null, 'Asha Rao'];

describe('matchesSearch', () => {
  it.each([
    '', '   ', '-', 'CA-9001', 'ca9001', 'ca 9001', '9001', 'LAKE', 'lakeview', 'view phoenix', 'pune asha', 'phoen',
    'pheonix', 'phoenx', 'phoeenix', 'phoemix', 'pphoenix',
  ])('finds the site for %j', (query) => expect(matchesSearch(query, site)).toBe(true));

  it.each(['CA-9002', 'ca9010', 'lake noida', 'zzzzz', 'peonxi', 'pine'])(
    'does not find it for %j', (query) => expect(matchesSearch(query, site)).toBe(false),
  );

  it('also finds a saved name that is misspelt', () => {
    expect(matchesSearch('phoenix', ['Pheonix Tower'])).toBe(true);
    expect(matchesSearch('lakeside', ['Lakkeside'])).toBe(true);
  });
});
