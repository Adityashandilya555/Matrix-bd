// Sample sites for the localhost version of the fit-out tab. Made-up names and
// amounts; edits stay in this browser. The real build replaces this one hook
// with API calls (docs/15-vendor-platform/fitout-v3-plan.md).
import React from 'react';
import { addDays, localToday, schedule, workOf } from './plan.js';

const KEY = 'zm:fitout-sample:v3';
// Stands in for the vendor list the business admin keeps (Business admin, Vendors).
export const VENDORS = ['Sample Interiors', 'Northline Fitouts', 'Kaveri Contracts'];

const ticks = (upTo, on) => Object.fromEntries(Array.from({ length: upTo }, (_, i) => [i + 1, { by: 'Neha Rao', on }]));

const assign = (vendor, others = {}) => ({ 1: vendor, 2: vendor, 3: vendor, 4: vendor, 5: vendor, ...others });

// Daily reports up to yesterday: every activity finished on its last day, except
// those in `open`. `delays` is { id: [days, why] }, `early` { id: days saved },
// `comments` { id: text } on the activity's first day, `missed` days ago.
function past(siteType, startDate, { delays = {}, early = {}, comments = {}, missed = [], open = [], progress }) {
  const today = localToday();
  const reports = [];
  for (let on = startDate; on < today; on = addDays(on, 1)) {
    const { tasks } = schedule(siteType, startDate, workOf(reports));
    const skip = missed.some((n) => addDays(today, -n) === on);
    if (!skip) reports.unshift({ on, filledOn: on, by: 'Neha Rao', people: 8 + ((reports.length * 3) % 7), material: '', blocker: '', note: '', supervisor: true, ppe: true,
      tasks: tasks.filter((t) => !t.doneOn && t.start <= on).map((t) => {
        const due = addDays(t.end, -(early[t.id] || 0)) <= on && !open.includes(t.id);
        const late = due && delays[t.id] && !t.delays.length;
        return { id: t.id, done: due && !late, ...(late ? { extra: delays[t.id][0], comment: delays[t.id][1] } : { comment: t.start === on ? comments[t.id] || '' : '' }) };
      }) });
  }
  if (progress) reports[0].progress = progress;
  return { reports };
}

function seed() {
  const d = (n) => addDays(localToday(), n);
  const site = (s) => ({ brand: 'BTC', startStatus: 'approved', po: null, vendors: {}, payments: {}, checks: {}, reports: [], notices: [], log: [], ...s });
  const po = (on, status = 'active') => ({ issuedOn: on, issuedBy: 'Neha Rao', status });
  const log = (n, text, by = 'Neha Rao') => ({ on: d(n), by, text });
  return [
    site({ id: 's1', caCode: 'S-201', name: 'Baner Road', city: 'Pune', siteType: 'non_mall', budget: 2650000, gfcOn: d(-6), startDate: d(4), checks: ticks(2, d(-5)) }),
    site({ id: 's2', caCode: 'S-202', name: 'Whitefield Galleria', city: 'Bengaluru', siteType: 'mall', budget: 4120000, gfcOn: d(-9), startDate: d(7), checks: ticks(1, d(-8)) }),
    site({ id: 's3', caCode: 'S-187', name: 'Indiranagar 12th Main', city: 'Bengaluru', siteType: 'non_mall', budget: 2840000, gfcOn: d(-31), startDate: d(-16),
      po: po(d(-24)), vendors: assign('Sample Interiors', { 4: 'Kaveri Contracts', 5: 'Kaveri Contracts' }),
      payments: { 1: { amount: 142000, releasedOn: d(-14), by: 'Neha Rao' } }, checks: ticks(12, d(-10)),
      ...past('non_mall', d(-16), { progress: { 2: 18 }, missed: [6], early: { 1.2: 1 }, delays: { 2.2: [1, 'The second coat needed another day to cure.'] },
        comments: { 1.2: 'Two crews on demolition, so it should finish a day early.', 2.4: 'Tile lot 1 is on site. Laying started from the counter side.' } }),
      log: [log(-1, 'Daily report saved.'), log(-14, 'Stage 1 payment of ₹1,42,000 released'), log(-24, 'PO issued to Sample Interiors and Kaveri Contracts')] }),
    site({ id: 's4', caCode: 'S-192', name: 'Jubilee Hills Road 36', city: 'Hyderabad', siteType: 'non_mall', budget: 3100000, gfcOn: d(-16), startDate: d(-4),
      po: po(d(-10)), vendors: assign('Kaveri Contracts'),
      payments: { 1: { amount: 930000, releasedOn: d(-4), by: 'Neha Rao', informed: { amount: 930000, on: d(-5), by: 'Neha Rao', note: 'Vendor needs a 30% mobilisation advance to book carpentry.' } } },
      checks: ticks(6, d(-3)),
      notices: [{ id: 'pay-1-930000', on: d(-5), by: 'Neha Rao', text: 'Stage 1 payment of ₹9,30,000 to Kaveri Contracts is ₹7,75,000 over its limit. Vendor needs a 30% mobilisation advance to book carpentry.' }],
      ...past('non_mall', d(-4), { progress: { 1: 3 }, comments: { 1.2: 'The old counter came out in one piece. Malba pickup is booked.' }, missed: [1], open: ['1.2'] }),
      log: [log(-4, 'Stage 1 payment of ₹9,30,000 released'), log(-5, 'Business admin informed: stage 1 payment is ₹7,75,000 over its limit'), log(-10, 'PO issued to Kaveri Contracts')] }),
    site({ id: 's5', caCode: 'S-174', name: 'Saket Citywalk', city: 'New Delhi', siteType: 'mall', budget: 4480000, gfcOn: d(-58), startDate: d(-41),
      po: po(d(-50)), vendors: assign('Northline Fitouts'),
      payments: { 1: { amount: 224000, releasedOn: d(-38), by: 'Neha Rao' }, 2: { amount: 1200000, releasedOn: d(-9), by: 'Neha Rao' } }, checks: ticks(31, d(-8)),
      ...past('mall', d(-41), { progress: { 2: 33 }, missed: [15, 16], early: { 1.2: 2 },
        delays: { 2.2: [3, 'The pond test failed at the drain and was done again.'], 2.4: [5, 'Tile lot 2 arrived late.'] },
        comments: { 2.6: 'The mall allows welding only after 10 pm.', 2.8: 'Grid level checked with the HVAC team.' } }),
      log: [log(-1, 'Daily report saved.'), log(-9, 'Stage 2 payment of ₹12,00,000 released'), log(-50, 'PO issued to Northline Fitouts')] }),
    site({ id: 's6', caCode: 'S-205', name: 'Park Street', city: 'Kolkata', siteType: 'non_mall', budget: 2920000, gfcOn: d(-8), startDate: d(5),
      po: po(d(-1), 'pending'), vendors: assign('Sample Interiors'), checks: ticks(2, d(-6)), log: [log(-1, 'PO issued to Sample Interiors, waiting for the business admin')] }),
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
