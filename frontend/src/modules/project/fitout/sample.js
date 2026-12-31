// Sample data for the fit-out screens in development (VITE_USE_MOCK), with a site at
// every stage. Made-up names and amounts; edits stay in this browser. It answers the
// same as the API: see useFitout.js.
import React from 'react';
import { fmtDate, inr } from '../../vendor-portal/format.js';
import { approvePayment, approvePo, approveStage, askPayment, deletePo, HELD, heldShare, overText, overTitle, payables, resendStage, returnPayment, returnPo, returnStage } from './approvals.js';
import { check } from './DailyReport.jsx';
import { addDays, daysBetween, daysLate, derive, lateText, localToday, named, payment, plural, schedule, SITE_TYPE, vendorsOf, workOf } from './plan.js';
import { DEFAULTS, numbered } from './template.js';

const KEY = 'zm:fitout-sample';
// Raise this when the shape of the sample changes. It is kept inside the data, so a
// tab that was open during the change cannot pass old data off as new.
const VERSION = 12;
// Made up, like everything here: never put a real vendor's phone, email, GST number or PAN in this file.
const vendor = (name, vendorCode, zone, contactName, n, address) => ({ id: `v${n}`, name, vendorCode, zone, contactName, contactPhone: `00000 0000${n}`, contactEmail: `vendor${n}@example.com`,
  gstin: `${zone === 'North' ? '07' : '29'}AAAAA000${n}A1Z${n}`, pan: `AAAAA000${n}A`, address });
// PURE lets a production build, which never uses the sample, leave these out.
const VENDORS = /* @__PURE__ */ (() => [
  vendor('Sample Interiors', 'Vend/0001', 'North', 'Rohan Mehta', 1, '1 Sample Street, New Delhi 110001'),
  vendor('Northline Fitouts', 'Vend/0002', 'PAN India', 'Anita Desai', 2, '2 Sample Street, Bengaluru 560001'),
  vendor('Kaveri Contracts', 'Vend/0003', 'South', 'Suresh Kumar', 3, '3 Sample Street, Bengaluru 560001'),
])();
const BY = 'Neha Rao'; // project supervisor
const ADMIN = 'Business admin';
// The supervisor puts one of them on each site. Signed in as an executive, you are the first.
const KABIR = 'Kabir Sethi';
const MEERA = 'Meera Nair';
const EXECUTIVES = [{ id: 'e1', name: KABIR }, { id: 'e2', name: MEERA }, { id: 'e3', name: 'Arjun Pillai' }];
const idOf = (list, name) => list.find((x) => x.name === name)?.id;

const ticks = (upTo, on) => Object.fromEntries(Array.from({ length: upTo }, (_, i) => [i + 1, { by: BY, on }]));
const assign = (vendor, others = {}) => ({ ...Object.fromEntries(DEFAULTS.stages.map((s) => [s.id, vendor])), ...others });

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
// Unfinished work grows with its days, some of it faster than the rest.
function past(siteType, startDate, { delays = {}, early = {}, blocked = {}, missed = [], open = [], by = KABIR }) {
  const today = localToday();
  const ago = (list, on) => list.find((n) => addDays(today, -n) === on);
  const reports = [];
  for (let on = startDate; on < today; on = addDays(on, 1)) {
    const tasks = schedule({ template: DEFAULTS, siteType, startDate }, workOf(reports)).tasks.filter((t) => !t.doneOn);
    if (!tasks.length) break;
    const first = tasks.filter((t) => t.start === on && FIRST_DAY[t.id]);
    if (ago(missed, on) === undefined) {
      reports.unshift({ on, filledOn: on, by,
        answers: { people: 8 + ((reports.length * 3) % 7), material: first.map((t) => FIRST_DAY[t.id][1]).filter(Boolean).join(', '),
          blocker: blocked[ago(Object.keys(blocked), on)] || '', note: '', supervisor: reports.length % 9 !== 5, ppe: true },
        tasks: tasks.filter((t) => t.start <= on).map((t, i) => {
          const due = addDays(t.end, -(early[t.id] || 0)) <= on && !open.includes(t.id);
          const late = due && delays[t.id] && !t.delays.length;
          const pace = [90, 60, 75, 45][i % 4] * Math.min(1, (daysBetween(t.start, on) + 1) / t.days);
          return { id: t.id, pct: due && !late ? 100 : Math.max(t.pct, Math.round(pace / 5) * 5), ...(late ? { extra: delays[t.id][0], comment: delays[t.id][1] } : { comment: first.includes(t) ? FIRST_DAY[t.id][0] : '' }) };
        }) });
    }
  }
  return { reports, executive: by };
}

function seed() {
  const d = (n) => addDays(localToday(), n);
  // `po` is how many days ago it was issued. `pay` is { stage: [amount, days ago of its
  // last step, { note, at, back, closed }] }: `at` is who it waits for, `back` why it was
  // sent back, `closed` when the notification of an over-limit payment was closed.
  // `signed` is how many stages the supervisor approved, `returned` { stage: why }.
  const site = ({ po, status = 'active', pay = {}, signed = 0, returned = {}, executive = null, vendors = {}, ...s }) => {
    const [payments, notices, log] = [{}, [], []];
    const approved = po && status === 'active' && { approvedOn: d(-po), approvedBy: BY };
    const number = `${s.caCode}/1`;
    if (po) log.unshift({ on: d(-po), by: executive, text: `PO ${number} for ${vendorsOf(vendors).join(' and ')} sent for approval` });
    if (approved) log.unshift({ on: d(-po), by: BY, text: 'PO approved' });
    Object.entries(pay).forEach(([id, [amount, ago, { note = '', at, back, closed } = {}]]) => {
      const step = (n, by) => ({ by, on: d(-ago - n) });
      const held = id === HELD;
      const { over, overBy } = payment(amount, s.budget, held ? heldShare(DEFAULTS) : DEFAULTS.stages[id - 1].limit);
      const vendor = vendors[id] || Object.values(vendors).at(-1);
      payments[id] = { vendorId: idOf(VENDORS, vendor), amount, note, asked: step(at === 'supervisor' ? 0 : at ? 1 : 2, executive), ...(at !== 'supervisor' && { checked: step(at ? 0 : 1, BY) }),
        ...(back ? { back: { ...step(0, ADMIN), reason: back } } : !at && { releasedOn: d(-ago), by: ADMIN }) };
      const { asked, checked, releasedOn } = payments[id];
      const what = held ? 'the amount held back' : `stage ${id}`;
      if (over && checked) notices.unshift({ id: `pay-${id}-${idOf(VENDORS, vendor)}-${amount}`, ...checked, title: overTitle(id, overBy), vendor, stage: Number(id), text: overText(id, { amount, vendor, overBy, note }), ...(closed && { closedOn: d(-closed) }) });
      log.unshift({ ...asked, text: `${inr(amount)} asked for ${what}` });
      if (checked) log.unshift({ ...checked, text: `Payment of ${inr(amount)} for ${what} approved, now with the business admin` });
      if (releasedOn) log.unshift({ on: releasedOn, by: ADMIN, text: `Payment of ${inr(amount)} for ${what} approved and released` });
      if (back) log.unshift({ on: d(-ago), by: ADMIN, text: `Payment of ${inr(amount)} for ${what} sent back: ${back}` });
    });
    const signoff = {};
    if (signed) schedule({ ...s, template: DEFAULTS }, workOf(s.reports)).stages.forEach(({ id, end }) => {
      if (id > signed && !returned[id]) return;
      signoff[id] = { status: returned[id] ? 'back' : 'approved', by: BY, on: end < d(-1) ? addDays(end, 1) : d(-1), ...(returned[id] && { reason: returned[id] }) };
      log.unshift({ on: signoff[id].on, by: BY, text: returned[id] ? `Stage ${id} sent back: ${returned[id]}` : `Stage ${id} approved` });
    });
    log.sort((x, y) => (x.on < y.on ? 1 : x.on > y.on ? -1 : 0));
    return { brand: 'BTC', startStatus: 'approved', checks: {}, reports: [], ...s, executive, executiveId: idOf(EXECUTIVES, executive) || null,
      vendorIds: Object.fromEntries(Object.entries(vendors).map(([stage, name]) => [stage, idOf(VENDORS, name)])), signoff, payments, notices, log, nextNumber: po ? '' : number,
      po: po ? { number, issuedOn: d(-po), issuedBy: executive, status, template: 1, ...(approved || {}) } : null };
  };
  const sites = [
    // Before a PO. The executive is the one the Project module gave the site to; whether it is a mall is not known yet.
    site({ id: 's8', caCode: 'S-211', name: 'Anna Nagar 2nd Avenue', city: 'Chennai', budget: null, gfcOn: null, startDate: null, startStatus: 'pending' }),
    site({ id: 's7', caCode: 'S-209', name: 'Powai Lakeside', city: 'Mumbai', executive: MEERA, budget: 3350000, gfcOn: d(-3), startDate: d(9), startStatus: 'proposed' }),
    site({ id: 's1', caCode: 'S-201', name: 'Baner Road', city: 'Pune', executive: MEERA, budget: 2650000, gfcOn: d(-6), startDate: d(4) }),
    site({ id: 's2', caCode: 'S-202', name: 'Whitefield Galleria', city: 'Bengaluru', brand: 'GOT', budget: 4120000, gfcOn: d(-9), startDate: d(7) }),
    // PO issued, work not started
    site({ id: 's6', caCode: 'S-205', name: 'Park Street', city: 'Kolkata', siteType: 'non_mall', budget: 2920000, gfcOn: d(-8), startDate: d(5),
      po: 1, status: 'pending', executive: KABIR, vendors: assign('Sample Interiors'), checks: ticks(2, d(-6)) }),
    site({ id: 's9', caCode: 'S-198', name: 'Banjara Hills Road 12', city: 'Hyderabad', siteType: 'mall', budget: 3980000, gfcOn: d(-12), startDate: d(3),
      po: 4, executive: KABIR, vendors: assign('Northline Fitouts', { 1: 'Kaveri Contracts' }), checks: ticks(5, d(-3)) }),
    // Stage 1: overdue work, a missed day, a payment over the limit that is not read yet
    site({ id: 's4', caCode: 'S-192', name: 'Jubilee Hills Road 36', city: 'Hyderabad', siteType: 'non_mall', budget: 3100000, gfcOn: d(-16), startDate: d(-4),
      po: 10, vendors: assign('Kaveri Contracts'), checks: ticks(6, d(-3)),
      pay: { 1: [930000, 4, { note: 'Vendor needs a 30% mobilisation advance to book carpentry.' }] },
      ...past('non_mall', d(-4), { missed: [1], open: ['1.2'], blocked: { 2: 'The malba truck is not allowed in before 9 pm.' } }) }),
    // Stage 2: one step lost a day, another saved one, so it is on time
    site({ id: 's3', caCode: 'S-187', name: 'Indiranagar 12th Main', city: 'Bengaluru', siteType: 'non_mall', budget: 2840000, gfcOn: d(-31), startDate: d(-16),
      po: 24, vendors: assign('Sample Interiors', { 4: 'Kaveri Contracts', 5: 'Kaveri Contracts' }), checks: ticks(12, d(-10)),
      signed: 1, pay: { 1: [142000, 14], 2: [710000, 1, { at: 'supervisor' }] },
      ...past('non_mall', d(-16), { missed: [6], early: { 1.2: 1 }, delays: { 2.2: [1, 'The second coat needed another day to cure.'] },
        blocked: { 3: 'Power was off for four hours.' } }) }),
    // Stage 3: late
    site({ id: 's5', caCode: 'S-174', name: 'Saket Citywalk', city: 'New Delhi', siteType: 'mall', budget: 4480000, gfcOn: d(-67), startDate: d(-50),
      po: 59, vendors: assign('Northline Fitouts'), checks: ticks(37, d(-2)),
      signed: 2, pay: { 1: [224000, 45], 2: [1200000, 3], 3: [896000, 1, { at: 'admin' }] },
      ...past('mall', d(-50), { missed: [15, 16], early: { 1.2: 2, 3.2: 2 }, blocked: { 1: 'Paint fumes: the mall wants fans running before the second coat.' },
        delays: { 2.2: [3, 'The pond test failed at the drain and was done again.'], 2.4: [5, 'Tile lot 2 arrived late.'] } }) }),
    // Stage 4: ahead, three vendors, a finished stage to approve and a payment over the limit
    site({ id: 's10', caCode: 'S-168', name: 'Koramangala 5th Block', city: 'Bengaluru', siteType: 'non_mall', budget: 3260000, gfcOn: d(-52), startDate: d(-35),
      po: 44, vendors: assign('Sample Interiors', { 2: 'Kaveri Contracts', 4: 'Northline Fitouts' }), checks: ticks(45, d(-1)),
      signed: 2, pay: { 1: [163000, 33], 2: [1140000, 7], 3: [652000, 2], 4: [750000, 1, { at: 'admin', note: 'The lights have to be paid in full before they ship.' }] },
      ...past('non_mall', d(-35), { by: MEERA, early: { 2.4: 1, 4.1: 3, 4.3: 3 }, blocked: { 1: 'Signage needs a dedicated power point.' } }) }),
    // Stage 5: a stage and a payment sent back, and an old notification the business admin closed
    site({ id: 's11', caCode: 'S-161', name: 'Lower Parel Arcade', city: 'Mumbai', siteType: 'mall', budget: 5150000, gfcOn: d(-74), startDate: d(-56),
      po: 66, vendors: assign('Northline Fitouts', { 3: 'Sample Interiors' }), checks: ticks(56, d(-1)),
      pay: { 1: [1545000, 56, { note: 'Standard 30% advance.', closed: 55 }], 2: [515000, 13], 3: [1030000, 9], 4: [515000, 2], 5: [257500, 1, { back: 'Attach the signed quantity audit first.' }] },
      signed: 3, returned: { 4: 'Two lights in the seating area flicker.' },
      ...past('mall', d(-56), { early: { 5.1: 4 }, delays: { 2.6: [2, 'The mall stopped night work for two days.'] }, blocked: { 1: 'Two snags need a glass vendor.' } }) }),
    // Finished: 3 days lost, 3 saved, launched on the baseline date
    site({ id: 's12', caCode: 'S-149', name: 'Koregaon Park Lane 6', city: 'Pune', siteType: 'non_mall', budget: 2780000, gfcOn: d(-68), startDate: d(-50),
      po: 60, vendors: assign('Kaveri Contracts'), checks: ticks(65, d(-5)),
      signed: 5, pay: { 1: [139000, 47], 2: [1112000, 20], 3: [695000, 16], 4: [417000, 11], 5: [139000, 5], held: [278000, 2] },
      ...past('non_mall', d(-50), { by: MEERA, early: { 2.4: 3 }, delays: { 2.2: [3, 'Rain kept the slab wet.'] } }) }),
  ];
  return { v: VERSION, sites, vendors: VENDORS, templates: [{ ...DEFAULTS, version: 1 }] };
}

function read() {
  try {
    const saved = JSON.parse(window.localStorage.getItem(KEY));
    return saved?.v === VERSION ? saved : seed();
  } catch { return seed(); }
}

// What each step changes, as [patch, text]. The server does the same (vendor_fitout_service.py).
const payable = (s, id) => payables(s).find((p) => p.id === id);
const STEPS = {
  issuePo: (s, f, { me, vendors }) => {
    const to = vendorsOf(f.vendorIds).map((id) => vendors.find((v) => v.id === id).name).join(' and ');
    const approves = s.role === 'supervisor';
    const who = EXECUTIVES.find((e) => e.id === (approves ? f.executiveId : me.id));
    return [(x) => ({ siteType: f.siteType, brand: f.brand, vendorIds: f.vendorIds, sentBack: null, nextNumber: '', executive: who.name, executiveId: who.id,
      ...(x.kept?.siteType === f.siteType && x.kept.template === f.template && { reports: x.kept.reports }),
      po: { number: f.number, issuedOn: s.today, issuedBy: s.me, template: f.template, ...(approves ? { status: 'active', approvedOn: s.today, approvedBy: s.me } : { status: 'pending' }) } }),
    approves ? `${named(f)} issued to ${to} and approved` : `${named(f)} for ${to} sent for approval`];
  },
  approvePo,
  returnPo: (s, { reason }) => returnPo(s, reason),
  deletePo: (s, { reason }) => deletePo(s, reason),
  changePo: (s, { number, siteType, brand }) => [(x) => ({ siteType, brand, po: { ...x.po, number } }),
    [['PO number', s.po.number, number], ['Site type', SITE_TYPE[s.siteType], SITE_TYPE[siteType]], ['Brand', s.brand, brand]].filter(([, was, now]) => was !== now)
      .map(([what, was, now]) => `${what} changed from ${was} to ${now}`).join('. ')],
  setExecutive: (s, { executiveId }) => {
    const { name } = EXECUTIVES.find((e) => e.id === executiveId);
    return [() => ({ executiveId, executive: name }), `${name} now fills in the daily updates`];
  },
  setVendor: (s, { stages, vendorId }) => {
    const moving = stages.filter((id) => s.vendorIds[id] !== vendorId);
    return [(x) => ({ vendorIds: { ...x.vendorIds, ...Object.fromEntries(moving.map((id) => [id, vendorId])) } }),
      `Vendor of ${moving.length === 1 ? 'stage' : 'stages'} ${moving.join(', ')} changed from ${[...new Set(moving.map((id) => s.vendors[id]))].join(', ')} to ${s.called(vendorId)}`];
  },
  approveStage: (s, { stage }) => approveStage(s, { id: stage }),
  returnStage: (s, { stage, reason }) => returnStage(s, { id: stage }, reason),
  resendStage: (s, { stage }) => resendStage(s, { id: stage }),
  askPayment: (s, { id, amount, note }) => askPayment(s, payable(s, id), amount, note),
  approvePayment: (s, { id }) => approvePayment(s, payable(s, id)),
  returnPayment: (s, { id, reason }) => returnPayment(s, payable(s, id), reason),
  tick: (s, { item, done }) => [(x) => {
    const { [item]: _, ...checks } = x.checks;
    return { checks: done ? { ...checks, [item]: { by: s.me, on: s.today } } : checks };
  }, `Checklist ${item} ${done ? 'done' : 'reopened'}: ${s.template.checklist.flatMap((g) => g.items).find((i) => i.id === item).label}`],
  report: (s, { on, tasks, answers }) => {
    const { checked, now } = check(s, on, tasks.map((t) => ({ ...t, added: true, pct: String(t.pct) })));
    const slow = checked.filter((r) => r.why);
    const late = `The site is ${lateText(daysLate(now))}.`;
    const what = slow.map(({ t, ask, extra, least, comment }) => `${t.id} ${t.name} ${ask ? `needs ${plural(Number(extra), 'more day', 'more days')}` : `finished ${plural(least - 1, 'day')} late`}: ${comment.trim().replace(/[.!?]?$/, '.')}`);
    const id = `report-${on}`;
    const text = `${what.join(' ')} ${late}`;
    return [(x) => ({
      reports: [{ on, filledOn: s.today, by: s.me, tasks, answers }, ...x.reports.filter((r) => r.on !== on)].sort((a, b) => (a.on < b.on ? 1 : -1)),
      // One notice per report. Saving it again replaces the notice, and a closed
      // one comes back only if it now says something else.
      notices: what.length ? [{ id, on: s.today, by: s.me, title: daysLate(now) > 0 ? late.slice(0, -1) : 'Work slipped, launch not late', vendor: vendorsOf(slow.map(({ t }) => s.vendors[t.stage])).join(', '), stage: slow[0].t.stage, text, ...x.notices.find((n) => n.id === id && n.text === text) }, ...x.notices.filter((n) => n.id !== id)]
        : x.notices.filter((n) => n.id !== id),
    }), [`Daily update for ${fmtDate(on)} ${s.reports.some((r) => r.on === on) ? 'changed' : 'saved'}.`, ...what, daysBetween(s.plan.launch, now.launch) !== 0 && `Handover moved to ${fmtDate(now.handover, true)}. ${late}`].filter(Boolean).join(' ')];
  },
  closeNotice: (s, { id }) => [(x) => ({ notices: x.notices.map((n) => (n.id === id ? { ...n, closedOn: s.today } : n)) }), 'Read and closed a notification'],
};

// The sample signs both project roles in as one person, so an executive is played by the first one.
export function useSample(role, user) {
  const me = role === 'admin' ? { id: 'admin', name: ADMIN } : role === 'executive' ? EXECUTIVES[0] : { id: 'me', name: user?.name || 'You' };
  const [state, setState] = React.useState(read);
  React.useEffect(() => { try { window.localStorage.setItem(KEY, JSON.stringify(state)); } catch { /* private mode: edits last until reload */ } }, [state]);
  // The project team's page and the business admin's can be open side by side.
  React.useEffect(() => {
    const follow = (e) => { if (e.key === KEY) setState(read()); };
    window.addEventListener('storage', follow);
    return () => window.removeEventListener('storage', follow);
  }, []);
  const today = localToday();
  const data = { ...state, me, today, executives: EXECUTIVES };
  // A vendor added gets the next number. A removed one keeps their details, and can be added back.
  const keep = (v) => setState((all) => ({ ...all, vendors: v.id ? all.vendors.map((x) => (x.id === v.id ? { ...x, ...v } : x)) : [...all.vendors, { ...v, id: `v${all.vendors.length + 1}` }] }));
  return {
    ...data, sample: true, reset: () => setState(seed()),
    act: (id, step, args, done) => {
      const [patch, text] = STEPS[step](derive(state.sites.find((s) => s.id === id), data, role), args, data);
      setState((all) => ({ ...all, sites: all.sites.map((s) => (s.id !== id ? s : { ...s, ...patch(s), log: [{ on: today, by: me.name, text }, ...s.log] })) }));
      done?.(text);
    },
    saveVendor: (v, done) => { keep(v); done(); },
    removeVendor: (id, removed, done) => { keep({ id, removed }); done(); },
    saveTemplate: (t, done) => {
      setState((all) => ({ ...all, templates: [...all.templates, { ...numbered(t), version: all.templates.length + 1, savedOn: today, by: me.name }] }));
      done();
    },
  };
}
