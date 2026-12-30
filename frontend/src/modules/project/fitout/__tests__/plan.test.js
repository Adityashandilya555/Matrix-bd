import { describe, expect, it } from 'vitest';
import { daysLate, forecast, overdue, payment, plannedPct, schedule, sum, workOf } from '../plan.js';
import { DEFAULTS, numbered, problems, totalDays } from '../template.js';

const START = '2026-12-01';
const site = (siteType, template = DEFAULTS) => ({ template, siteType, startDate: START });

describe('the Projects Tracker template', () => {
  it.each([['non_mall', 45, [4, 25, 4, 5, 7]], ['mall', 60, [7, 35, 4, 7, 7]]])('%s runs %i days', (type, days, perStage) => {
    const plan = schedule(site(type));
    expect(plan.days).toBe(days);
    expect(plan.stages.map((s) => s.days)).toEqual(perStage);
    expect(sum(plan.stages, (s) => s.limit)).toBe(100);
    expect(sum(plan.stages, (s) => s.planned)).toBe(90);
  });
  it('dates every stage from the initiation date', () => {
    const plan = schedule(site('non_mall'));
    expect(plan.stages.map((s) => [s.start, s.end])).toEqual([
      ['2026-12-01', '2026-12-04'], ['2026-12-05', '2026-12-29'], ['2026-12-30', '2027-01-02'],
      ['2027-01-03', '2027-01-07'], ['2027-01-08', '2027-01-14']]);
    expect([plan.handover, plan.launch]).toEqual(['2027-01-12', '2027-01-13']);
  });
  it('has all 65 checklist items, numbered without gaps', () => {
    expect(DEFAULTS.checklist.flatMap((g) => g.items).map((i) => i.id)).toEqual(Array.from({ length: 65 }, (_, i) => i + 1));
  });
});

describe('a template the business admin changed', () => {
  const edit = (fn) => { const t = structuredClone(DEFAULTS); fn(t); return t; };
  it('can be saved as it comes from the sheet, and says what is wrong when it cannot', () => {
    expect(problems(DEFAULTS)).toEqual([]);
    expect(problems(edit((t) => { t.stages[0].limit = 4; }))).toEqual(['Progress limits total 99%. They must total 100%.']);
    expect(problems(edit((t) => { t.stages[1].tasks[0].days.mall = null; }))).toEqual(['Stage 2’s first activity needs days for both site types.']);
    expect(problems(edit((t) => { t.stages[4].tasks.at(-1).days.mall = null; }))).toEqual(['The last activity is the launch, so it needs its own days.']);
    expect(problems(edit((t) => { t.stages[2].tasks[0].days.mall = 1.5; t.fields[0].label = ' '; }))).toHaveLength(2);
    expect(problems(edit((t) => { t.stages = []; }))).toEqual(['Add at least one stage.']);
    expect(problems(edit((t) => { t.stages[3].tasks = []; }))).toEqual(['Stage 4 needs at least one activity.']);
  });
  it('dates a site from its own stages, days and launch', () => {
    const t = numbered(edit((x) => {
      x.stages = [x.stages[0], x.stages[4]];
      x.stages[0].tasks.push({ id: 'new', name: 'Site survey', boq: '', days: { non_mall: 2, mall: 2 } });
      x.stages[1].tasks.at(-1).days.non_mall = 1;
    }));
    const plan = schedule(site('non_mall', t));
    expect(plan.tasks.map((x) => x.id)).toEqual(['1.1', '1.2', '1.3', '2.1', '2.2', '2.3', '2.4', '2.5', '2.6']);
    expect([plan.days, totalDays(t, 'non_mall'), plan.handover, plan.launch]).toEqual([12, 12, '2026-12-11', '2026-12-12']);
    // The checklist's payment links follow their stage, and go when it goes.
    const links = t.checklist.flatMap((g) => g.items).filter((i) => i.stage);
    expect(links.map((i) => [i.id, i.stage])).toEqual([[22, 1]]);
  });
});

describe('stage payment against the project budget', () => {
  it('is within the limit up to and including it, and over by the first paisa', () => {
    expect(payment(142000, 2840000, 5)).toMatchObject({ pct: 5, limitAmount: 142000, over: false, overBy: 0 });
    expect(payment(142000.01, 2840000, 5).over).toBe(true);
    expect(payment(852000, 2840000, 5)).toMatchObject({ pct: 30, over: true, overBy: 710000 });
  });
  it('reads an empty amount as nothing paid, and any payment without a budget as over', () => {
    expect(payment('', 2840000, 5)).toMatchObject({ pct: 0, over: false });
    expect(payment(1000, 0, 5)).toMatchObject({ pct: 0, over: true });
  });
});

describe('baseline and moved dates', () => {
  const plan = (work) => schedule(site('non_mall'), work);
  const find = (p, id) => p.tasks.find((t) => t.id === id);
  const dates = (t) => [t.start, t.end];
  it('gives all 29 activities real dates, blank durations sharing the timed row above', () => {
    const p = plan();
    expect(p.tasks).toHaveLength(29);
    expect(p.tasks.every((t) => t.start >= START && t.end >= t.start)).toBe(true);
    expect(dates(find(p, '2.8'))).toEqual(dates(find(p, '2.6')));
    expect([plannedPct(p, 0), plannedPct(p, 4), plannedPct(p, 45)]).toEqual([0, 5, 100]);
  });
  it('moves everything after an activity by the days added to it, and keeps the baseline', () => {
    const p = plan({ 2.2: { delays: [{ days: 2 }, { days: 1 }] } }); // 8 to 10 Dec becomes 8 to 13 Dec
    expect(dates(find(p, '2.1'))).toEqual(['2026-12-05', '2026-12-07']);
    expect(dates(find(p, '2.2'))).toEqual(['2026-12-08', '2026-12-13']);
    expect(find(p, '2.3')).toMatchObject({ start: '2026-12-14', base: { start: '2026-12-11' } });
    expect([p.launch, p.base.launch, p.stages[1].days, p.stages[1].base.days, p.lost]).toEqual(['2027-01-16', '2027-01-13', 28, 25, 3]);
  });
  it('moves later work only as far as the longest activity on the same dates', () => {
    expect(plan({ 2.6: { delays: [{ days: 4 }] }, 2.8: { delays: [{ days: 1 }] } }).launch).toBe('2027-01-17');
  });
  it('starts later work early when a step finishes early', () => {
    const p = plan({ 2.2: { doneOn: '2026-12-08' } }); // planned 8 to 10 Dec
    expect(dates(find(p, '2.3'))).toEqual(['2026-12-09', '2026-12-11']);
    expect([p.launch, daysLate(p), p.lost, p.saved]).toEqual(['2027-01-11', -2, 0, 2]);
  });
  it('is not late when one step loses 3 days and another saves 3, and still records both', () => {
    // 1.2 takes 6 days instead of 3; 2.4 takes 1 day instead of 4.
    const p = plan({ 1.1: { doneOn: '2026-12-01' }, 1.2: { doneOn: '2026-12-07' }, 2.1: { doneOn: '2026-12-10' }, 2.2: { doneOn: '2026-12-13' },
      2.3: { doneOn: '2026-12-16' }, 2.4: { doneOn: '2026-12-17' } });
    expect([find(p, '1.2').days, find(p, '2.4').days]).toEqual([6, 1]);
    expect([p.launch, daysLate(p), p.lost, p.saved]).toEqual(['2027-01-13', 0, 3, 3]);
  });
  it('keeps later work where it is until everything on the same dates is finished', () => {
    const early = Object.fromEntries(['2.6', '2.7', '2.8'].map((id) => [id, { doneOn: '2026-12-22' }]));
    expect(daysLate(plan(early))).toBe(0);
    expect(daysLate(plan({ ...early, 2.9: { doneOn: '2026-12-23' } }))).toBe(-6);
  });
  it('gives back extra days that were not needed, and copes with work done before its turn', () => {
    expect(plan({ 2.2: { delays: [{ days: 3 }], doneOn: '2026-12-11' } }).launch).toBe('2027-01-14');
    const p = plan({ 2.3: { doneOn: '2026-12-06' } }); // finished while 2.1 was still running
    expect([find(p, '2.3').start, find(p, '2.4').start]).toEqual(['2026-12-06', '2026-12-11']);
  });
  it('works a missed day in at its own date: the earliest finish counts, and days added after it do not', () => {
    const late = { on: '2026-12-11', by: 'A', tasks: [{ id: '2.2', extra: 2, comment: 'Rain' }] };
    const done = { on: '2026-12-12', by: 'A', tasks: [{ id: '2.2', done: true }] };
    expect(workOf([done, late])['2.2']).toEqual({ doneOn: '2026-12-12', delays: [{ days: 2, on: '2026-12-11', by: 'A', reason: 'Rain' }] });
    expect(workOf([done, late, { on: '2026-12-10', by: 'B', tasks: [{ id: '2.2', done: true }] }])['2.2']).toEqual({ doneOn: '2026-12-10', delays: [] });
  });
  it('counts overdue work as late until it is reported, but not on its last day', () => {
    const work = { 1.1: { doneOn: '2026-12-01' } }; // 1.2 ends on 4 Dec, 2.1 on 7 Dec
    const late = (today) => daysLate(forecast(site('non_mall'), work, today));
    expect(overdue(plan(work), '2026-12-04')).toHaveLength(0);
    expect([late('2026-12-04'), late('2026-12-07'), late('2026-12-20')]).toEqual([0, 3, 16]);
  });
});
