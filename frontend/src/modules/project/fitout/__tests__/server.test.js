// The server works out the same dates and limits in Python (backend/app/domain/
// fitout_plan.py). This writes down what these screens make of a few simulated
// sites; tests/test_fitout_plan.py holds the server to the same file. After changing
// a rule on both sides, write it again: WRITE=1 npx vitest run server.test.js
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { expect, it } from 'vitest';
import { check } from '../DailyReport.jsx';
import { addDays, daysLate, forecast, overdue, payment, schedule, workOf } from '../plan.js';
import { DEFAULTS, numbered } from '../template.js';

const backend = (path) => resolve(process.cwd(), '../backend', path); // tests run in frontend/
const CASES = backend('tests/fixtures/fitout_plan.json');
const read = (path) => JSON.parse(readFileSync(path, 'utf8'));

function random(seed) {
  let a = seed;
  return () => { a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

// Someone fills in the daily update most days, finishes some work early and some
// late, starts work ahead of its turn, and fills in the missed days at the end.
function simulate(siteType, template, seed) {
  const next = random(seed);
  const some = (n) => Math.floor(next() * n);
  const site = { template, siteType, startDate: '2026-11-20', reports: [], me: '' };
  const saves = [];
  const fill = (on) => {
    const open = check(site, on, []).seen.tasks.filter((t) => !t.doneOn);
    const rows = open.map((t) => {
      const due = t.end <= on;
      const pct = due ? (next() < 0.75 ? 100 : 80) : next() < 0.05 ? 100 : Math.min(95, t.pct + 5 * some(5));
      return { id: t.id, added: t.start > on && next() < 0.01, pct: String(pct), comment: 'It rained' };
    });
    const { checked, tasks, now } = check(site, on, rows);
    saves.push({ on, tasks, slow: checked.filter((r) => r.why).map((r) => r.id), launch: now.launch, handover: now.handover, late: daysLate(now) });
    site.reports = [{ on, tasks }, ...site.reports.filter((r) => r.on !== on)].sort((a, b) => (a.on < b.on ? 1 : -1));
  };
  const missed = [];
  for (let on = site.startDate, days = 0; days < 75 && !schedule(site, workOf(site.reports)).tasks.every((t) => t.doneOn); on = addDays(on, 1), days += 1) {
    if (next() < 0.12) missed.push(on); else fill(on);
  }
  const half = site.reports.slice(Math.floor(site.reports.length / 2));
  const today = addDays(half[0].on, 9);
  const work = workOf(half);
  const plan = forecast(site, work, today);
  const ahead = { reports: half.length, today, launch: plan.launch, late: daysLate(plan), overdue: overdue(schedule(site, work), today).map((t) => t.id) };
  missed.slice(0, 3).forEach(fill);
  return { siteType, start: site.startDate, template: template === DEFAULTS ? null : template, saves, ahead };
}

const small = numbered({ stages: [DEFAULTS.stages[0], DEFAULTS.stages[4]], checklist: [], fields: [] });
const cases = () => ({
  sites: [simulate('non_mall', DEFAULTS, 1), simulate('mall', DEFAULTS, 2), simulate('non_mall', small, 3)],
  payments: [[2840000, 5, 142000], [2840000, 5, 142000.01], [2840000, 5, 852000], [3333333.33, 7, 233333.33], [3333333.33, 7, 233333.34], [100000, 100, 100000]]
    .map(([budget, limit, amount]) => ({ budget, limit, amount, over: payment(amount, budget, limit).over })),
});

it('agrees with the server on dates, daily updates and limits', () => {
  if (process.env.WRITE) writeFileSync(CASES, `${JSON.stringify(cases())}\n`);
  expect(JSON.parse(JSON.stringify(cases()))).toEqual(read(CASES));
});

it('starts from the same template as the server', () => {
  expect(read(backend('app/domain/fitout_template.json'))).toEqual(DEFAULTS);
});
