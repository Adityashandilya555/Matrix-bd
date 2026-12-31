// Dates, progress and payments of a fit-out, worked out from a site's template
// (template.js). Pure functions, no I/O. Dates are 'YYYY-MM-DD' strings.

export const SITE_TYPE = { non_mall: 'Non-mall', mall: 'Mall' };
export const BRANDS = ['BTC', 'GOT'];

const DAY = 86400000;
const utc = (iso) => Date.parse(`${String(iso).slice(0, 10)}T00:00:00Z`);
export const addDays = (iso, n) => new Date(utc(iso) + n * DAY).toISOString().slice(0, 10);
export const daysBetween = (from, to) => Math.round((utc(to) - utc(from)) / DAY);
export const localToday = () => new Date().toLocaleDateString('en-CA');

export const plural = (n, word, many = `${word}s`) => `${n} ${n === 1 ? word : many}`;
// Three figures are enough to compare amounts: ₹1.08 Cr, ₹20.6 L, ₹7.75 L.
export const money = (n) => { const [unit, name] = n >= 1e7 ? [1e7, 'Cr'] : [1e5, 'L']; return `₹${(n / unit).toLocaleString('en-IN', { maximumSignificantDigits: 3 })} ${name}`; };
export const sum = (list, pick) => list.reduce((n, x) => n + (Number(pick(x)) || 0), 0);

// What the daily reports say about each activity: { [id]: { pct, doneOn, delays } }.
// At 100% it is finished, on the day of that report.
// Reports are the only record, so a missed day filled in later, or a changed
// report, is worked in at its own date.
export function workOf(reports) {
  const work = {};
  [...reports].sort((a, b) => (a.on < b.on ? -1 : 1)).forEach(({ on, by, tasks }) => tasks.forEach(({ id, pct, extra, comment }) => {
    const w = work[id] || (work[id] = { pct: 0, delays: [] });
    if (w.doneOn) return;
    w.pct = pct;
    if (pct >= 100) w.doneOn = on;
    else if (extra) w.delays.push({ days: extra, on, by, reason: comment });
  }));
  return work;
}

// Every date of a site, counted from its initiation date. An activity without
// days runs on the dates of the timed one above it. `base` is the template
// as it stands: the baseline, which never moves. The other dates follow the work:
// an activity lasts its baseline days plus the days added to it, or until the day
// it was finished, and what comes after it moves later or earlier to match.
// `lost` and `saved` are the days steps took over and under their baseline, and
// `moved` says which: each step's days with the activities that finished it.
// The last activity is the launch; handover is the day before it.
export function schedule({ template, siteType, startDate: start }, work = {}) {
  const date = (day) => addDays(start, day - 1);
  let [base, baseFrom, baseTo, from, to, lost, saved, step] = [0, 1, 0, 1, 0, 0, 0, []];
  const moved = [];
  const count = () => {
    const over = to - from + 1 - base;
    lost += Math.max(0, over); saved += Math.max(0, -over);
    // The last to finish decided the step. Work done ahead of its turn has none.
    const last = step.filter((x) => x.lastDay === to).map((x) => x.id);
    if (over) moved.push({ days: over, ids: last.length ? last : [step[0].id] });
    step = [];
  };
  const stages = template.stages.map((s) => {
    const [first, baseFirst] = [to + 1, baseTo + 1];
    const tasks = s.tasks.map(({ id, name, boq, days, weight = 1 }) => {
      const own = days[siteType];
      if (own) { count(); base = own; baseFrom = baseTo + 1; baseTo += own; from = to + 1; }
      const { doneOn, delays = [], pct = 0 } = work[id] || {};
      const doneDay = doneOn && daysBetween(start, doneOn) + 1;
      const firstDay = doneDay ? Math.min(from, doneDay) : from;
      const lastDay = doneDay || from + base + sum(delays, (d) => d.days) - 1;
      to = Math.max(to, lastDay);
      step.push({ id, lastDay });
      return { id, name, boq, weight, stage: s.id, pct: doneOn ? 100 : pct, doneOn, delays, days: lastDay - firstDay + 1, start: date(firstDay), end: date(lastDay),
        base: { days: base, start: date(baseFrom), end: date(baseTo) } };
    });
    const start1 = tasks.reduce((d, t) => (t.start < d ? t.start : d), date(first));
    return { ...s, tasks, done: tasks.every((t) => t.doneOn), days: daysBetween(start1, date(to)) + 1, start: start1, end: date(to),
      base: { startDay: baseFirst, days: baseTo - baseFirst + 1, start: date(baseFirst), end: date(baseTo) } };
  });
  count();
  const last = stages.at(-1).tasks.at(-1);
  return { stages, tasks: stages.flatMap((s) => s.tasks), days: to, start, handover: addDays(last.start, -1), launch: last.start, lost, saved, moved,
    base: { days: baseTo, handover: addDays(last.base.start, -1), launch: last.base.start } };
}

export const overdue = (plan, today) => plan.tasks.filter((t) => !t.doneOn && t.end < today);

// The dates if overdue work finishes today, so a delay keeps growing until
// someone reports on it. One at a time: what follows overdue work is not overdue.
export function forecast(site, work, today) {
  const now = { ...work };
  let plan = schedule(site, now);
  for (let [t] = overdue(plan, today); t; [t] = overdue(plan, today)) {
    now[t.id] = { ...now[t.id], doneOn: today };
    plan = schedule(site, now);
  }
  return plan;
}

// A site is judged only by its launch against the baseline: a step that ran late
// and another that made up the days leave it on time. Negative is ahead.
export const daysLate = (plan) => daysBetween(plan.base.launch, plan.launch);

export const lateText = (n) => (n > 0 ? `${plural(n, 'day')} late` : n < 0 ? `${plural(-n, 'day')} ahead` : 'on time');
// Where a site under way lost and made up days: the activity, how many days, and what
// was written about it. The most lost days first. `past` is work that should be finished by now,
// and `also` names the others that ran just as long on the same dates.
export function movedOf(s) {
  return s.expected.moved.map(({ days, ids: [id, ...others] }) => {
    const [now, then] = [s.plan, s.expected].map((plan) => plan.tasks.find((t) => t.id === id));
    const why = s.reports.flatMap((r) => r.tasks.filter((t) => t.id === id && t.comment && (t.extra || (days > 0 && t.pct === 100))).map((t) => ({ on: r.on, by: r.by, text: t.comment })));
    return { days, also: others.map((x) => s.plan.tasks.find((t) => t.id === x).name), task: { ...then, doneOn: now.doneOn, pct: now.pct, due: now.end, past: s.overdue.some((t) => t.id === id), why: why.reverse() } };
  }).sort((a, b) => b.days - a.days);
}

// How much of a stage is done, 0 to 1. Its activities count equally unless the
// template gives them other weights.
export const doneOf = ({ tasks }) => sum(tasks, (t) => t.pct * t.weight) / (100 * sum(tasks, (t) => t.weight));
// A percentage to show. Nothing reads 100% before it is finished.
export const whole = (n) => (n >= 100 ? 100 : Math.min(99, Math.round(n)));
// Less work done than planned by today, as the two percentages on screen show it.
export const behind = (s) => whole(s.actual) < whole(s.planned);
// The vendors of a site, each once, in stage order.
export const vendorsOf = (vendors) => [...new Set(Object.values(vendors || {}))].filter(Boolean);
// Every payment that was released, [{ id, ...payment }]. `before` holds those of a
// stage to the vendors it was taken from.
const paidOut = ({ payments }) => Object.entries(payments).flatMap(([id, p]) => [...(p.before || []), p].map((x) => ({ ...x, id }))).filter((p) => p.releasedOn);
// What a vendor was paid on a site, also for a stage someone else has by now.
export const paidTo = (site, vendor) => sum(paidOut(site), (p) => (p.vendorId === vendor ? p.amount : 0));

const clamp = (x, lo, hi) => Math.max(lo, Math.min(hi, x));
// How much of the project the baseline expects done by the end of `day`.
export const plannedOf = (stage, day) => stage.limit * clamp((day - stage.base.startDay + 1) / stage.base.days, 0, 1);
export const plannedPct = (plan, day) => sum(plan.stages, (s) => plannedOf(s, day));

// Work done on each day with a report, oldest first, beside the plan for that day.
export function history({ plan, reports, startDate }) {
  const pct = {};
  return [...reports].reverse().map(({ on, tasks }) => {
    tasks.forEach((t) => { pct[t.id] = t.pct; });
    const day = daysBetween(startDate, on) + 1;
    return { on, day, planned: plannedPct(plan, day), done: sum(plan.stages, (s) => s.limit * doneOf({ tasks: s.tasks.map((t) => ({ ...t, pct: pct[t.id] || 0 })) })) };
  });
}

// A stage payment against the project budget. The limit is compared in whole
// paise, not in rounded percentages, so "5.0% of 5%" is never wrongly over. It is
// for the whole stage: `before` is what earlier vendors were already paid on it.
export function payment(amount, budget, limit, before = 0) {
  const [paid, total, earlier] = [amount, budget, before].map((n) => Math.round((Number(n) || 0) * 100));
  const excess = (earlier + paid) * 100 - total * limit;
  return {
    pct: total ? (paid / total) * 100 : 0,
    limitAmount: (total * limit) / 10000,
    over: excess > 0,
    overBy: Math.max(0, excess) / 10000,
  };
}

// Late or not is decided by the baseline launch date alone.
function statusOf(site, plan, actual, late, today) {
  if (!site.gfcOn) return ['warn', 'GFC pending'];
  if (site.startStatus !== 'approved') return ['warn', site.startDate ? 'Date not accepted' : 'No initiation date'];
  if (!site.po) return ['info', 'Ready for a PO'];
  if (site.po.status === 'pending') return ['warn', 'PO waiting for approval'];
  if (actual >= 100) return late > 0 ? ['bad', `Finished · ${lateText(late)}`] : ['ok', 'Finished'];
  const wait = daysBetween(today, plan.start);
  if (wait > 0) return ['warn', `Starts in ${plural(wait, 'day')}`];
  return late > 0 ? ['bad', `Late · ${plural(late, 'day')}`] : ['ok', late ? lateText(late) : 'On time'];
}

// Working days without a report, newest first, up to yesterday or the last finish.
function missingDays(site, plan, today) {
  const end = plan.tasks.every((t) => t.doneOn) ? plan.tasks.map((t) => t.doneOn).sort().at(-1) : addDays(today, -1);
  const out = [];
  for (let on = end; on >= site.startDate; on = addDays(on, -1)) if (!site.reports.some((r) => r.on === on)) out.push(on);
  return out;
}

// Everything the screens show about a site, worked out from what was entered.
// A site follows the template version its PO was issued with; before that, the latest.
// Its site type comes with the PO, so before that there may be no dates to work out.
// `data` is what useFitout.js answers. `role` is who is looking: executive, supervisor or admin.
export function derive(saved, { me, today, templates, vendors }, role) {
  const called = (id) => vendors.find((v) => v.id === id)?.name;
  const site = { ...saved, called, template: templates.find((t) => t.version === saved.po?.template) || templates.at(-1),
    vendors: Object.fromEntries(Object.entries(saved.vendorIds).map(([stage, id]) => [stage, called(id)])) };
  const work = workOf(site.reports);
  const plan = site.startDate && site.siteType ? schedule(site, work) : null;
  const progress = plan ? Object.fromEntries(plan.stages.map((s) => [s.id, s.limit * doneOf(s)])) : {};
  const actual = plan?.stages.every((s) => s.done) ? 100 : sum(Object.values(progress), (x) => x);
  const out = paidOut(site);
  // The stages something was paid on, each with all of it.
  const released = plan ? plan.stages.map((stage) => [stage, sum(out, (p) => (p.id === String(stage.id) ? p.amount : 0))]).filter(([, amount]) => amount)
    .map(([stage, amount]) => ({ stage, amount, ...payment(amount, site.budget, stage.limit) })) : [];
  const day = plan ? daysBetween(plan.start, today) + 1 : 0;
  const begun = site.po?.status === 'active' && day >= 1;
  const running = begun && actual < 100;
  const expected = begun ? forecast(site, work, today) : plan;
  const late = begun ? daysLate(expected) : 0;
  const paid = sum(out, (p) => p.amount);
  return {
    ...site, me: me.name, role, mine: role === 'executive' && site.executiveId === me.id, today, plan, expected, progress, actual, day, released, running, late,
    lost: expected?.lost || 0, saved: expected?.saved || 0, vendorNames: vendorsOf(site.vendors),
    overdue: running ? overdue(plan, today) : [],
    missing: begun ? missingDays(site, plan, today) : [],
    paid,
    overBy: sum(released, (p) => p.overBy),
    paidPct: site.budget ? (paid / site.budget) * 100 : 0,
    planned: plan ? plannedPct(plan, day) : 0,
    status: statusOf(site, plan, actual, late, today),
    canIssue: !site.po && Boolean(site.gfcOn) && site.startStatus === 'approved',
  };
}

// "PO CA-365/1". A number that already says PO is left as it is.
export const named = ({ number }) => (/^po/i.test(number) ? number : `PO ${number}`);

export const matches = (s, q) => [s.caCode, s.po && named(s.po), s.name, s.city, s.executive, ...s.vendorNames].some((v) => (v || '').toLowerCase().includes(q));

// A report's answers in words, the ones the template marks as warnings apart. A 0 is no warning.
export function answersOf(fields, report) {
  const given = fields.map((f) => ({ ...f, value: report.answers[f.id] }));
  const bad = given.filter((f) => f.warn && (f.type === 'tick' ? !f.value : f.type === 'number' ? Number(f.value) : f.value));
  return { bad: bad.map((f) => `${f.label}: ${f.type === 'tick' ? 'no' : f.value}`), rest: given.filter((f) => !bad.includes(f) && f.value) };
}
