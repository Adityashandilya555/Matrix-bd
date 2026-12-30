// Sample data for the localhost version of the fit-out tab, with a site at every
// stage. Made-up names and amounts; edits stay in this browser. The real build
// replaces this one hook with API calls (docs/15-vendor-platform/fitout-v3-plan.md).
import React from 'react';
import { inr } from '../../vendor-portal/format.js';
import { addDays, localToday, payment, schedule, vendorsOf, workOf } from './plan.js';
import { DEFAULTS, numbered } from './template.js';

const KEY = 'zm:fitout-sample:v5';
const VENDORS = ['Sample Interiors', 'Northline Fitouts', 'Kaveri Contracts'];
const BY = 'Neha Rao'; // project supervisor
const RAISED_BY = 'Kabir Sethi'; // project executive

const ticks = (upTo, on) => Object.fromEntries(Array.from({ length: upTo }, (_, i) => [i + 1, { by: BY, on }]));
const assign = (vendor, others = {}) => ({ ...Object.fromEntries(DEFAULTS.stages.map((s) => [s.id, vendor])), ...others });

export const overText = (stageId, amount, vendor, overBy, note) => `Stage ${stageId} payment of ${inr(amount)} to ${vendor} is ${inr(overBy)} over its limit.${note ? ` ${note}` : ''}`;

// What people wrote on the day an activity started: [comment, material received].
const FIRST_DAY = {
  1.1: ['Hoarding and floor protection are up.', 'Hoarding sheets, floor protection rolls'],
  1.2: ['The old counter came out in one piece. Malba pickup is booked.', ''],
  2.1: ['Block work started from the pantry wall.', 'Cement 60 bags, blocks 900'],
  2.2: ['Pantry and washroom first, then the wash area.', 'Waterproofing compound, 6 drums'],
  2.3: ['Points marked on the wall against the GFC drawing.', 'Conduit, wire and junction boxes'],
  2.4: ['Tile lot 1 is on site. Laying started from the counter side.', 'Floor tiles, lot 1'],
  2.5: ['Dado height confirmed with the design team.', 'Wall tiles, 48 boxes'],
  2.6: ['Welding only after 10 pm, as the landlord asked.', 'MS sections, 1.2 tonnes'],
  2.7: ['Drain slope checked before closing.', ''],
  2.8: ['Grid level checked with the HVAC team.', 'Ceiling channels and hangers'],
  2.9: ['Sprinkler drops marked, pressure test next week.', ''],
  3.1: ['Counter carcass fixed. Shutters come tomorrow.', 'Plywood and laminate'],
  3.3: ['Primer done on all walls, first coat tomorrow.', 'Paint, 80 litres'],
  3.5: ['Audit booked with Project Excellence.', ''],
  4.1: ['Sink and taps fitted, no leaks.', 'Sanitary fixtures'],
  4.3: ['Pendant height set to 2.1 m.', 'Lights, 64 pieces'],
  4.4: ['Peacock logo mounted. Power connection is pending.', 'Signage and ACP sheets'],
  4.6: ['Coffee machine position marked with Ops.', 'Coffee machine, grinder, under-counter fridge'],
  5.1: ['32 snags listed, most are paint touch-ups.', ''],
  5.4: ['Deep cleaning starts from the ceiling down.', ''],
  5.6: ['Store opened at 9 am.', ''],
};

// Daily reports up to yesterday, or until everything is finished: every activity
// finished on its last day, except those in `open`. `delays` is { id: [days, why] },
// `early` { id: days saved }, `blocked` { days ago: text }, `missed` days ago.
function past(siteType, startDate, { delays = {}, early = {}, blocked = {}, missed = [], open = [], progress }) {
  const today = localToday();
  const ago = (list, on) => list.find((n) => addDays(today, -n) === on);
  const reports = [];
  for (let on = startDate; on < today; on = addDays(on, 1)) {
    const tasks = schedule({ template: DEFAULTS, siteType, startDate }, workOf(reports)).tasks.filter((t) => !t.doneOn);
    if (!tasks.length) break;
    const first = tasks.filter((t) => t.start === on && FIRST_DAY[t.id]);
    if (ago(missed, on) === undefined) {
      reports.unshift({ on, filledOn: on, by: BY,
        answers: { people: 8 + ((reports.length * 3) % 7), material: first.map((t) => FIRST_DAY[t.id][1]).filter(Boolean).join(', '),
          blocker: blocked[ago(Object.keys(blocked), on)] || '', note: '', supervisor: reports.length % 9 !== 5, ppe: true },
        tasks: tasks.filter((t) => t.start <= on).map((t) => {
          const due = addDays(t.end, -(early[t.id] || 0)) <= on && !open.includes(t.id);
          const late = due && delays[t.id] && !t.delays.length;
          return { id: t.id, done: due && !late, ...(late ? { extra: delays[t.id][0], comment: delays[t.id][1] } : { comment: first.includes(t) ? FIRST_DAY[t.id][0] : '' }) };
        }) });
    }
  }
  if (progress) reports[0].progress = progress;
  return { reports };
}

function seed() {
  const d = (n) => addDays(localToday(), n);
  // `po` is how many days ago it was issued. `pay` is { stage: [amount, days ago,
  // { note, closed }] }; the third part is there when the payment was over its limit.
  const site = ({ po, status = 'active', pay = {}, ...s }) => {
    const [payments, notices, log] = [{}, [], []];
    const approved = po && status === 'active' && { approvedOn: d(-po), approvedBy: BY };
    if (po) log.unshift({ on: d(-po), by: RAISED_BY, text: `PO for ${vendorsOf(s.vendors).join(' and ')} sent for approval` });
    if (approved) log.unshift({ on: d(-po), by: BY, text: 'PO approved' });
    Object.entries(pay).forEach(([id, [amount, ago, told]]) => {
      payments[id] = { amount, releasedOn: d(-ago), by: BY };
      if (told) {
        const on = d(-ago - 1);
        const { overBy } = payment(amount, s.budget, DEFAULTS.stages[id - 1].limit);
        payments[id].informed = { amount, on, by: BY, note: told.note };
        notices.unshift({ id: `pay-${id}-${amount}`, on, by: BY, text: overText(id, amount, s.vendors[id], overBy, told.note), ...(told.closed && { closedOn: d(-told.closed) }) });
        log.unshift({ on, by: BY, text: `Business admin informed: stage ${id} payment is ${inr(overBy)} over its limit` });
      }
      log.unshift({ on: d(-ago), by: BY, text: `Stage ${id} payment of ${inr(amount)} released` });
    });
    return { brand: 'BTC', startStatus: 'approved', vendors: {}, checks: {}, reports: [], ...s, payments, notices, log,
      po: po ? { issuedOn: d(-po), issuedBy: RAISED_BY, status, template: 1, ...(approved || {}) } : null };
  };
  const sites = [
    // Before a PO
    site({ id: 's8', caCode: 'S-211', name: 'Anna Nagar 2nd Avenue', city: 'Chennai', siteType: 'non_mall', budget: null, gfcOn: null, startDate: null, startStatus: 'pending' }),
    site({ id: 's7', caCode: 'S-209', name: 'Powai Lakeside', city: 'Mumbai', siteType: 'non_mall', budget: 3350000, gfcOn: d(-3), startDate: d(9), startStatus: 'proposed' }),
    site({ id: 's1', caCode: 'S-201', name: 'Baner Road', city: 'Pune', siteType: 'non_mall', budget: 2650000, gfcOn: d(-6), startDate: d(4) }),
    site({ id: 's2', caCode: 'S-202', name: 'Whitefield Galleria', city: 'Bengaluru', siteType: 'mall', budget: 4120000, gfcOn: d(-9), startDate: d(7) }),
    // PO issued, work not started
    site({ id: 's6', caCode: 'S-205', name: 'Park Street', city: 'Kolkata', siteType: 'non_mall', budget: 2920000, gfcOn: d(-8), startDate: d(5),
      po: 1, status: 'pending', vendors: assign('Sample Interiors'), checks: ticks(2, d(-6)) }),
    site({ id: 's9', caCode: 'S-198', name: 'Banjara Hills Road 12', city: 'Hyderabad', siteType: 'mall', budget: 3980000, gfcOn: d(-12), startDate: d(3),
      po: 4, vendors: assign('Northline Fitouts', { 1: 'Kaveri Contracts' }), checks: ticks(5, d(-3)) }),
    // Stage 1: overdue work, a missed day, a payment over the limit that is not read yet
    site({ id: 's4', caCode: 'S-192', name: 'Jubilee Hills Road 36', city: 'Hyderabad', siteType: 'non_mall', budget: 3100000, gfcOn: d(-16), startDate: d(-4),
      po: 10, vendors: assign('Kaveri Contracts'), checks: ticks(6, d(-3)),
      pay: { 1: [930000, 4, { note: 'Vendor needs a 30% mobilisation advance to book carpentry.' }] },
      ...past('non_mall', d(-4), { progress: { 1: 3 }, missed: [1], open: ['1.2'], blocked: { 2: 'The malba truck is not allowed in before 9 pm.' } }) }),
    // Stage 2: one step lost a day, another saved one, so it is on time
    site({ id: 's3', caCode: 'S-187', name: 'Indiranagar 12th Main', city: 'Bengaluru', siteType: 'non_mall', budget: 2840000, gfcOn: d(-31), startDate: d(-16),
      po: 24, vendors: assign('Sample Interiors', { 4: 'Kaveri Contracts', 5: 'Kaveri Contracts' }), checks: ticks(12, d(-10)),
      pay: { 1: [142000, 14] },
      ...past('non_mall', d(-16), { progress: { 2: 18 }, missed: [6], early: { 1.2: 1 }, delays: { 2.2: [1, 'The second coat needed another day to cure.'] },
        blocked: { 3: 'Power was off for four hours.' } }) }),
    // Stage 3: late
    site({ id: 's5', caCode: 'S-174', name: 'Saket Citywalk', city: 'New Delhi', siteType: 'mall', budget: 4480000, gfcOn: d(-67), startDate: d(-50),
      po: 59, vendors: assign('Northline Fitouts'), checks: ticks(37, d(-2)),
      pay: { 1: [224000, 45], 2: [1200000, 3] },
      ...past('mall', d(-50), { progress: { 3: 12 }, missed: [15, 16], early: { 1.2: 2, 3.2: 2 }, blocked: { 1: 'Paint fumes: the mall wants fans running before the second coat.' },
        delays: { 2.2: [3, 'The pond test failed at the drain and was done again.'], 2.4: [5, 'Tile lot 2 arrived late.'] } }) }),
    // Stage 4: ahead, three vendors
    site({ id: 's10', caCode: 'S-168', name: 'Koramangala 5th Block', city: 'Bengaluru', siteType: 'non_mall', budget: 3260000, gfcOn: d(-52), startDate: d(-35),
      po: 44, vendors: assign('Sample Interiors', { 2: 'Kaveri Contracts', 4: 'Northline Fitouts' }), checks: ticks(45, d(-1)),
      pay: { 1: [163000, 33], 2: [1140000, 7], 3: [652000, 2] },
      ...past('non_mall', d(-35), { progress: { 4: 11 }, early: { 2.4: 1, 4.1: 3, 4.3: 3 }, blocked: { 1: 'Signage needs a dedicated power point.' } }) }),
    // Stage 5: a payment over the limit that the business admin read and closed
    site({ id: 's11', caCode: 'S-161', name: 'Lower Parel Arcade', city: 'Mumbai', siteType: 'mall', budget: 5150000, gfcOn: d(-74), startDate: d(-56),
      po: 66, vendors: assign('Northline Fitouts', { 3: 'Sample Interiors' }), checks: ticks(56, d(-1)),
      pay: { 1: [1545000, 56, { note: 'Standard 30% advance.', closed: 55 }], 2: [515000, 13], 3: [1030000, 9], 4: [515000, 2] },
      ...past('mall', d(-56), { progress: { 5: 4 }, early: { 5.1: 4 }, delays: { 2.6: [2, 'The mall stopped night work for two days.'] }, blocked: { 1: 'Two snags need a glass vendor.' } }) }),
    // Finished: 3 days lost, 3 saved, launched on the baseline date
    site({ id: 's12', caCode: 'S-149', name: 'Koregaon Park Lane 6', city: 'Pune', siteType: 'non_mall', budget: 2780000, gfcOn: d(-68), startDate: d(-50),
      po: 60, vendors: assign('Kaveri Contracts'), checks: ticks(65, d(-5)),
      pay: { 1: [139000, 47], 2: [1112000, 20], 3: [695000, 16], 4: [556000, 11], 5: [278000, 5] },
      ...past('non_mall', d(-50), { early: { 2.4: 3 }, delays: { 2.2: [3, 'Rain kept the slab wet.'] } }) }),
  ];
  return { sites, vendors: VENDORS, templates: [{ ...DEFAULTS, version: 1 }] };
}

function read() {
  try {
    const saved = JSON.parse(window.localStorage.getItem(KEY));
    return saved?.templates ? saved : seed();
  } catch { return seed(); }
}

export function useSample(by) {
  const [state, setState] = React.useState(read);
  React.useEffect(() => { try { window.localStorage.setItem(KEY, JSON.stringify(state)); } catch { /* private mode: edits last until reload */ } }, [state]);
  // The project team's page and the business admin's can be open side by side.
  React.useEffect(() => {
    const follow = (e) => { if (e.key === KEY) setState(read()); };
    window.addEventListener('storage', follow);
    return () => window.removeEventListener('storage', follow);
  }, []);
  // `patch(site)` returns the fields to change; `text` is the activity entry.
  const update = React.useCallback((id, patch, text) => setState((all) => ({ ...all, sites: all.sites.map((s) => (s.id !== id ? s
    : { ...s, ...patch(s), log: text ? [{ on: localToday(), by, text }, ...s.log] : s.log })) })), [by]);
  return {
    ...state, update, reset: () => setState(seed()),
    setVendors: (vendors) => setState((all) => ({ ...all, vendors })),
    saveTemplate: (t) => setState((all) => ({ ...all, templates: [...all.templates, { ...numbered(t), version: all.templates.length + 1, savedOn: localToday(), by }] })),
  };
}
