// The fit-out template: stages with their activities, the checklist and what the
// daily report asks. The business admin edits it; the defaults come from the
// Projects Tracker sheet. Every save is a new version, and a site keeps the
// version its PO was issued with, so an edit never moves work under way.
//
// `limit` is the sheet's "Progress %": what the stage is worth in the project, and
// the most of the budget its payment may take before the business admin is told.
// `planned` is the sheet's "Payment %". An activity's `weight` is how much it counts
// towards its stage; without one it counts as 1, like the others.
import { CHECKLIST } from './checklist.js';
import { sum } from './plan.js';

// [activity, BOQ category, non-mall days (the sheet's "High Street"), mall days].
// The sheet leaves some days blank: that work shares the dates of the timed row above.
const STAGES = [
  { name: 'Site mobilisation and demolition', limit: 5, planned: 30, tasks: [
    ['Site mobilisation, setup and protection', 'Civil misc', 1, 1],
    ['Demolition and malba removal', 'Demolition', 3, 6],
  ] },
  { name: 'Civil and MEP first fix', limit: 40, planned: 10, tasks: [
    ['Civil masonry, plaster and partition base', 'Civil works', 3, 3],
    ['Waterproofing', 'Civil works', 3, 7],
    ['Electrical first fix, conduiting (electrical and plumbing) and tray laying', 'Civil and MEP', 3, 3],
    ['Flooring tile works and sub-base prep', 'Civil works', 4, 4],
    ['Wall and dado tile works (kitchen, counters)', 'Wall and dado tile', 3, 3],
    ['MS structural framework and metal supports', 'MS works', 9, 15],
    ['HVAC provisions and readiness (HVAC cost excluded)', 'HVAC'],
    ['False ceiling framing and grid fixing', 'Ceiling works'],
    ['Fire alarm and sprinkler system laying', 'Fire alarm'],
  ] },
  { name: 'Interior finishes and carpentry', limit: 25, planned: 20, tasks: [
    ['Fixed furniture and panelling joinery', 'Fixed furniture', 4, 4],
    ['Doors and window framing, fitments', 'Doors and windows'],
    ['Painting and polishing (base and final coats)', 'Painting'],
    ['Real plants, planters and terracotta pots', 'Plants and planters'],
    ['Mid-stage quality audit (civil, finishes)', 'Quality audit'],
  ] },
  { name: 'Equipment, fixtures and second fix', limit: 20, planned: 10, tasks: [
    ['Plumbing fixtures and sanitary second fix', 'Plumbing', 5, 7],
    ['Electrical panel, switches and DB dressing', 'Electrical'],
    ['Lighting fixture fitting (COB, profile, pendant)', 'Lighting'],
    ['Signage, ACP bulkhead and peacock logo mounting', 'Signage'],
    ['Loose furniture delivery and placement', 'Loose furniture'],
    ['Kitchen and café equipment readiness and position layout', 'Kitchen café equipment'],
    ['Final ceiling closure with HVAC high-side installation', 'HVAC'],
  ] },
  { name: 'Quality audits, handover and launch', limit: 10, planned: 20, tasks: [
    ['Final pre-handover quality audit', 'Quality audit', 5, 5],
    ['Audit points completion and snag rectification', 'Quality audit'],
    ['Final quantity audit and joint measurement sign-off', 'Quantity audit'],
    ['Final deep cleaning and site scrubbing', 'Housekeeping'],
    ['Final handover docket signing and retention release', 'Management'],
    ['Official launch, store opening', 'Milestone', 2, 2],
  ] },
];

// The sheet has no daily report. These are the fields of today's daily update.
// `warn` shows an answer in red: text that was filled in, or a box left unticked.
const FIELDS = [
  { id: 'people', label: 'People on site', type: 'number', required: true },
  { id: 'material', label: 'Material received', type: 'text' },
  { id: 'blocker', label: 'Anything blocking work', type: 'long', warn: true },
  { id: 'note', label: 'Other comments', type: 'long' },
  { id: 'supervisor', label: 'The vendor’s supervisor was on site all day', type: 'tick', warn: true },
  { id: 'ppe', label: 'Everyone wore safety gear', type: 'tick', warn: true },
];
export const FIELD_TYPE = { number: 'Number', text: 'Short text', long: 'Long text', tick: 'Tick box' };

// Activities are numbered by their place (2.3 is the third of stage 2), and so are
// checklist items. Reports, payments and ticks refer to these numbers within a
// site's own version, so they can change from one version to the next.
export function numbered(t) {
  const place = new Map(t.stages.map((s, i) => [s.id, i + 1]));
  let n = 0;
  return {
    stages: t.stages.map((s, i) => ({ ...s, id: i + 1, tasks: s.tasks.map((x, j) => ({ ...x, id: `${i + 1}.${j + 1}` })) })),
    checklist: t.checklist.map((g) => ({ ...g, items: g.items.map((x) => { n += 1; return { ...x, id: n, stage: place.get(x.stage) }; }) })),
    fields: t.fields,
  };
}

export const DEFAULTS = numbered({
  stages: STAGES.map((s, i) => ({ ...s, id: i + 1, tasks: s.tasks.map(([name, boq, nonMall = null, mall = null]) => ({ name, boq, days: { non_mall: nonMall, mall } })) })),
  checklist: CHECKLIST,
  fields: FIELDS,
});

export const totalDays = (t, siteType) => sum(t.stages, (s) => sum(s.tasks, (x) => x.days[siteType]));

const whole = (n, lo, hi) => Number.isInteger(n) && n >= lo && n <= hi;

// What stops a template from being saved, in the words the editor shows.
export function problems(t) {
  const out = [];
  const limits = sum(t.stages, (s) => s.limit);
  const planned = sum(t.stages, (s) => s.planned);
  if (!t.stages.length) return ['Add at least one stage.'];
  if (limits !== 100) out.push(`Progress limits total ${limits}%. They must total 100%.`);
  if (planned > 100) out.push(`Planned payments total ${planned}%. They cannot pass 100%.`);
  t.stages.forEach((s, i) => {
    const at = `Stage ${i + 1}`;
    if (!s.name.trim()) out.push(`${at} needs a name.`);
    if (!whole(s.limit, 1, 100)) out.push(`${at} needs a progress limit from 1 to 100%.`);
    if (!whole(s.planned, 0, 100)) out.push(`${at} needs a planned payment from 0 to 100%.`);
    if (!s.tasks.length) { out.push(`${at} needs at least one activity.`); return; }
    if (s.tasks.some((x) => !x.name.trim())) out.push(`${at} has an activity without a name.`);
    if (s.tasks.some((x) => Object.values(x.days).some((d) => d !== null && !whole(d, 1, 365)))) out.push(`${at} has days that are not a whole number from 1 to 365.`);
    if (s.tasks.some((x) => !whole(x.weight ?? 1, 1, 100))) out.push(`${at} has a weight that is not a whole number from 1 to 100.`);
    if (Object.values(s.tasks[0].days).includes(null)) out.push(`${at}’s first activity needs days for both site types.`);
  });
  if (Object.values(t.stages.at(-1).tasks.at(-1)?.days || {}).includes(null)) out.push('The last activity is the launch, so it needs its own days.');
  if (t.checklist.some((g) => !g.title.trim())) out.push('A checklist section has no title.');
  if (t.checklist.some((g) => g.items.some((x) => !x.label.trim()))) out.push('A checklist item is empty.');
  if (t.fields.some((f) => !f.label.trim())) out.push('A daily report field has no label.');
  return out;
}
