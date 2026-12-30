// Dates, progress and payments of a fit-out, worked out from a site's template
// (template.js). Pure functions, no I/O. Dates are 'YYYY-MM-DD' strings.

export const SITE_TYPE = { non_mall: 'Non-mall', mall: 'Mall' };

const DAY = 86400000;
const utc = (iso) => Date.parse(`${String(iso).slice(0, 10)}T00:00:00Z`);
export const addDays = (iso, n) => new Date(utc(iso) + n * DAY).toISOString().slice(0, 10);
export const daysBetween = (from, to) => Math.round((utc(to) - utc(from)) / DAY);
export const localToday = () => new Date().toLocaleDateString('en-CA');

export const plural = (n, word, many = `${word}s`) => `${n} ${n === 1 ? word : many}`;
export const sum = (list, pick) => list.reduce((n, x) => n + (Number(pick(x)) || 0), 0);

// What the daily reports say about each activity: { [id]: { doneOn, delays } }.
// Reports are the only record, so a missed day filled in later, or a changed
// report, is worked in at its own date.
export function workOf(reports) {
  const work = {};
  [...reports].sort((a, b) => (a.on < b.on ? -1 : 1)).forEach(({ on, by, tasks }) => tasks.forEach(({ id, done, extra, comment }) => {
    const w = work[id] || (work[id] = { delays: [] });
    if (w.doneOn) return;
    if (done) w.doneOn = on;
    else if (extra) w.delays.push({ days: extra, on, by, reason: comment });
  }));
  return work;
}

// Every date of a site, counted from its initiation date. An activity without
// days runs on the dates of the timed one above it. `base` is the template
// as it stands: the baseline, which never moves. The other dates follow the work:
// an activity lasts its baseline days plus the days added to it, or until the day
// it was finished, and what comes after it moves later or earlier to match.
// `lost` and `saved` are the days steps took over and under their baseline.
// The last activity is the launch; handover is the day before it.
export function schedule({ template, siteType, startDate: start }, work = {}) {
  const date = (day) => addDays(start, day - 1);
  let [base, baseFrom, baseTo, from, to, lost, saved] = [0, 1, 0, 1, 0, 0, 0];
  const count = () => { const over = to - from + 1 - base; lost += Math.max(0, over); saved += Math.max(0, -over); };
  const stages = template.stages.map((s) => {
    const [first, baseFirst] = [to + 1, baseTo + 1];
    const tasks = s.tasks.map(({ id, name, boq, days }) => {
      const own = days[siteType];
      if (own) { count(); base = own; baseFrom = baseTo + 1; baseTo += own; from = to + 1; }
      const { doneOn, delays = [] } = work[id] || {};
      const doneDay = doneOn && daysBetween(start, doneOn) + 1;
      const firstDay = doneDay ? Math.min(from, doneDay) : from;
      const lastDay = doneDay || from + base + sum(delays, (d) => d.days) - 1;
      to = Math.max(to, lastDay);
      return { id, name, boq, stage: s.id, doneOn, delays, days: lastDay - firstDay + 1, start: date(firstDay), end: date(lastDay),
        base: { days: base, start: date(baseFrom), end: date(baseTo) } };
    });
    const start1 = tasks.reduce((d, t) => (t.start < d ? t.start : d), date(first));
    return { ...s, tasks, done: tasks.every((t) => t.doneOn), days: daysBetween(start1, date(to)) + 1, start: start1, end: date(to),
      base: { startDay: baseFirst, days: baseTo - baseFirst + 1, start: date(baseFirst), end: date(baseTo) } };
  });
  count();
  const last = stages.at(-1).tasks.at(-1);
  return { stages, tasks: stages.flatMap((s) => s.tasks), days: to, start, handover: addDays(last.start, -1), launch: last.start, lost, saved,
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
// The progress people last reported for a stage. Reports are kept newest first.
export const reported = (reports, stageId) => reports.find((r) => r.progress?.[stageId] !== undefined)?.progress[stageId] || 0;
// The vendors of a site, each once, in stage order.
export const vendorsOf = (vendors) => [...new Set(Object.values(vendors || {}))].filter(Boolean);

const clamp = (x, lo, hi) => Math.max(lo, Math.min(hi, x));
// How much of the project the baseline expects done by the end of `day`.
export const plannedOf = (stage, day) => stage.limit * clamp((day - stage.base.startDay + 1) / stage.base.days, 0, 1);
export const plannedPct = (plan, day) => sum(plan.stages, (s) => plannedOf(s, day));

// A stage payment against the project budget. The limit is compared in whole
// paise, not in rounded percentages, so "5.0% of 5%" is never wrongly over.
export function payment(amount, budget, limit) {
  const paid = Math.round((Number(amount) || 0) * 100);
  const total = Math.round((Number(budget) || 0) * 100);
  const excess = paid * 100 - total * limit;
  return {
    pct: total ? (paid / total) * 100 : 0,
    limitAmount: (total * limit) / 10000,
    over: excess > 0,
    overBy: Math.max(0, excess) / 10000,
  };
}
