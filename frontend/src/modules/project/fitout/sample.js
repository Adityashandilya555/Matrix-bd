// Sample sites for the localhost version of the fit-out tab. Made-up names and
// amounts; edits stay in this browser. The real build replaces this one hook
// with API calls (docs/15-vendor-platform/fitout-v3-plan.md).
import React from 'react';
import { addDays, localToday } from './plan.js';

const KEY = 'zm:fitout-sample:v1';
export const VENDORS = ['Sample Interiors', 'Northline Fitouts', 'Kaveri Contracts'];

const ticks = (upTo, on) => Object.fromEntries(Array.from({ length: upTo }, (_, i) => [i + 1, { by: 'Neha Rao', on }]));

function seed() {
  const d = (n) => addDays(localToday(), n);
  const site = (s) => ({ brand: 'BTC', startStatus: 'approved', po: null, progress: {}, payments: {}, checks: {}, log: [], ...s });
  const po = (vendor, on, status = 'active') => ({ vendor, issuedOn: on, issuedBy: 'Neha Rao', status });
  const log = (n, text, by = 'Neha Rao') => ({ on: d(n), by, text });
  return [
    site({ id: 's1', caCode: 'S-201', name: 'Baner High Street', city: 'Pune', siteType: 'non_mall', budget: 2650000, gfcOn: d(-6), startDate: d(4), checks: ticks(2, d(-5)) }),
    site({ id: 's2', caCode: 'S-202', name: 'Whitefield Galleria', city: 'Bengaluru', siteType: 'mall', budget: 4120000, gfcOn: d(-9), startDate: d(7), checks: ticks(1, d(-8)) }),
    site({ id: 's3', caCode: 'S-187', name: 'Indiranagar 12th Main', city: 'Bengaluru', siteType: 'non_mall', budget: 2840000, gfcOn: d(-31), startDate: d(-17),
      po: po('Sample Interiors', d(-24)), progress: { 1: 5, 2: 18 },
      payments: { 1: { amount: 142000, releasedOn: d(-14), by: 'Neha Rao' } }, checks: ticks(12, d(-10)),
      log: [log(-1, 'Civil and MEP first fix set to 18% of 40%'), log(-14, 'Stage 1 payment of ₹1,42,000 released'), log(-24, 'PO issued to Sample Interiors')] }),
    site({ id: 's4', caCode: 'S-192', name: 'Jubilee Hills Road 36', city: 'Hyderabad', siteType: 'non_mall', budget: 3100000, gfcOn: d(-16), startDate: d(-4),
      po: po('Kaveri Contracts', d(-10)), progress: { 1: 5 },
      payments: { 1: { amount: 930000, releasedOn: d(-4), by: 'Neha Rao', informed: { amount: 930000, on: d(-5), by: 'Neha Rao', note: 'Vendor needs a 30% mobilisation advance to book carpentry.' } } },
      checks: ticks(6, d(-3)),
      log: [log(-4, 'Stage 1 payment of ₹9,30,000 released'), log(-5, 'Business admin informed: stage 1 payment is ₹7,75,000 over its limit'), log(-10, 'PO issued to Kaveri Contracts')] }),
    site({ id: 's5', caCode: 'S-174', name: 'Saket Citywalk', city: 'New Delhi', siteType: 'mall', budget: 4480000, gfcOn: d(-58), startDate: d(-41),
      po: po('Northline Fitouts', d(-50)), progress: { 1: 5, 2: 33 },
      payments: { 1: { amount: 224000, releasedOn: d(-38), by: 'Neha Rao' }, 2: { amount: 1200000, releasedOn: d(-9), by: 'Neha Rao' } }, checks: ticks(31, d(-8)),
      log: [log(-2, 'Civil and MEP first fix set to 33% of 40%'), log(-9, 'Stage 2 payment of ₹12,00,000 released'), log(-50, 'PO issued to Northline Fitouts')] }),
    site({ id: 's6', caCode: 'S-205', name: 'Park Street', city: 'Kolkata', siteType: 'non_mall', budget: 2920000, gfcOn: d(-8), startDate: d(5),
      po: po('Sample Interiors', d(-1), 'pending'), checks: ticks(2, d(-6)), log: [log(-1, 'PO issued to Sample Interiors, waiting for the business admin')] }),
    site({ id: 's7', caCode: 'S-209', name: 'Powai Lakeside', city: 'Mumbai', siteType: 'non_mall', budget: 3350000, gfcOn: d(-3), startDate: d(9), startStatus: 'proposed' }),
    site({ id: 's8', caCode: 'S-211', name: 'Anna Nagar 2nd Avenue', city: 'Chennai', siteType: 'non_mall', budget: null, gfcOn: null, startDate: null, startStatus: 'pending' }),
  ];
}

function read() {
  try {
    const saved = JSON.parse(window.localStorage.getItem(KEY));
    return Array.isArray(saved) ? saved : seed();
  } catch { return seed(); }
}

export function useSampleSites(by) {
  const [sites, setSites] = React.useState(read);
  React.useEffect(() => { try { window.localStorage.setItem(KEY, JSON.stringify(sites)); } catch { /* private mode: edits last until reload */ } }, [sites]);
  // `patch(site)` returns the fields to change; `text` is the activity entry.
  const update = React.useCallback((id, patch, text) => setSites((all) => all.map((s) => (s.id !== id ? s
    : { ...s, ...patch(s), log: text ? [{ on: localToday(), by, text }, ...s.log] : s.log }))), [by]);
  return { sites, update, reset: () => setSites(seed()) };
}
