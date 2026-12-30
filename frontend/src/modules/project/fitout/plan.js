// The Projects Tracker template as data, and the sums the fit-out tab shows.
// Pure functions, no I/O. Dates are 'YYYY-MM-DD' strings.
//
// `limit` is the template's "Progress %": what the stage is worth in the whole
// project. It is the most progress a stage can report, and the most of the
// project budget its payment may take before the business admin is told.
// `templatePayment` is the template's own "Payment %", kept for reference: at
// stages 1 and 5 it is higher than the limit.

export const SITE_TYPE = { non_mall: 'High Street', mall: 'Mall' };

// [id, activity, BOQ category, High Street days, Mall days]. No days means the
// work runs alongside the rest of its stage.
const STAGES = [
  { id: 1, name: 'Site mobilisation and demolition', limit: 5, templatePayment: 30, tasks: [
    ['1.1', 'Site mobilisation, setup and protection', 'Civil misc', 1, 1],
    ['1.2', 'Demolition and malba removal', 'Demolition', 3, 6],
  ] },
  { id: 2, name: 'Civil and MEP first fix', limit: 40, templatePayment: 10, tasks: [
    ['2.1', 'Civil masonry, plaster and partition base', 'Civil works', 3, 3],
    ['2.2', 'Waterproofing', 'Civil works', 3, 7],
    ['2.3', 'Electrical first fix, conduiting (electrical and plumbing) and tray laying', 'Civil and MEP', 3, 3],
    ['2.4', 'Flooring tile works and sub-base prep', 'Civil works', 4, 4],
    ['2.5', 'Wall and dado tile works (kitchen, counters)', 'Wall and dado tile', 3, 3],
    ['2.6', 'MS structural framework and metal supports', 'MS works', 9, 15],
    ['2.7', 'HVAC provisions and readiness (HVAC cost excluded)', 'HVAC'],
    ['2.8', 'False ceiling framing and grid fixing', 'Ceiling works'],
    ['2.9', 'Fire alarm and sprinkler system laying', 'Fire alarm'],
  ] },
  { id: 3, name: 'Interior finishes and carpentry', limit: 25, templatePayment: 20, tasks: [
    ['3.1', 'Fixed furniture and panelling joinery', 'Fixed furniture', 4, 4],
    ['3.2', 'Doors and window framing, fitments', 'Doors and windows'],
    ['3.3', 'Painting and polishing (base and final coats)', 'Painting'],
    ['3.4', 'Real plants, planters and terracotta pots', 'Plants and planters'],
    ['3.5', 'Mid-stage quality audit (civil, finishes)', 'Quality audit'],
  ] },
  { id: 4, name: 'Equipment, fixtures and second fix', limit: 20, templatePayment: 10, tasks: [
    ['4.1', 'Plumbing fixtures and sanitary second fix', 'Plumbing', 5, 7],
    ['4.2', 'Electrical panel, switches and DB dressing', 'Electrical'],
    ['4.3', 'Lighting fixture fitting (COB, profile, pendant)', 'Lighting'],
    ['4.4', 'Signage, ACP bulkhead and peacock logo mounting', 'Signage'],
    ['4.5', 'Loose furniture delivery and placement', 'Loose furniture'],
    ['4.6', 'Kitchen and café equipment readiness and position layout', 'Kitchen café equipment'],
    ['4.7', 'Final ceiling closure with HVAC high-side installation', 'HVAC'],
  ] },
  { id: 5, name: 'Quality audits, handover and launch', limit: 10, templatePayment: 20, tasks: [
    ['5.1', 'Final pre-handover quality audit', 'Quality audit', 5, 5],
    ['5.2', 'Audit points completion and snag rectification', 'Quality audit'],
    ['5.3', 'Final quantity audit and joint measurement sign-off', 'Quantity audit'],
    ['5.4', 'Final deep cleaning and site scrubbing', 'Housekeeping'],
    ['5.5', 'Final handover docket signing and retention release', 'Management'],
    ['5.6', 'Official launch, store opening', 'Milestone', 2, 2],
  ] },
];

const DAY = 86400000;
const utc = (iso) => Date.parse(`${String(iso).slice(0, 10)}T00:00:00Z`);
export const addDays = (iso, n) => new Date(utc(iso) + n * DAY).toISOString().slice(0, 10);
export const daysBetween = (from, to) => Math.round((utc(to) - utc(from)) / DAY);
export const localToday = () => new Date().toLocaleDateString('en-CA');

// Every date of a site from its initiation date: stages run one after another,
// and so do the timed activities inside them. Handover is the day before launch.
export function schedule(siteType, start) {
  let day = 1;
  const stages = STAGES.map((s) => {
    const startDay = day;
    const tasks = s.tasks.map(([id, name, boq, highStreet, mall]) => {
      const days = (siteType === 'mall' ? mall : highStreet) || 0;
      const task = { id, name, boq, days, start: days ? addDays(start, day - 1) : null, end: days ? addDays(start, day + days - 2) : null };
      day += days;
      return task;
    });
    return { ...s, tasks, startDay, endDay: day - 1, days: day - startDay, start: addDays(start, startDay - 1), end: addDays(start, day - 2) };
  });
  const launch = stages[4].tasks[5].start;
  return { stages, days: day - 1, start, handover: addDays(launch, -1), launch };
}

const clamp = (x, lo, hi) => Math.max(lo, Math.min(hi, x));
export const sum = (list, pick) => list.reduce((n, x) => n + (Number(pick(x)) || 0), 0);

// How much of the project the plan expects done by the end of `day`.
export const plannedPct = (plan, day) =>
  sum(plan.stages, (s) => s.limit * clamp((day - s.startDay + 1) / s.days, 0, 1));

// Days behind the plan (negative when ahead), counting finished days only.
export function daysBehind(plan, actual, today) {
  const done = clamp(daysBetween(plan.start, today), 0, plan.days);
  let reached = 0;
  while (reached < plan.days && plannedPct(plan, reached) < actual - 1e-6) reached += 1;
  const late = daysBetween(plan.handover, today);
  if (actual >= 100) return 0;
  return late > 0 ? Math.max(done - reached, late) : done - reached;
}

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
