import { describe, expect, it } from 'vitest';
import { approvePayment, askPayment, mostFor, payables, returnPayment, stageState, todo } from '../approvals.js';
import { addDays, answersOf, daysLate, derive, doneOf, forecast, history, localToday, movedOf, overdue, paidTo, payment, plannedPct, schedule, sum, whole, workOf } from '../plan.js';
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
    expect(problems(edit((t) => { t.stages[0].tasks[1].weight = 0; }))).toEqual(['Stage 1 has a weight that is not a whole number from 1 to 100.']);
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
    expect(p.moved).toEqual([{ days: 3, ids: ['1.2'] }, { days: -3, ids: ['2.4'] }]);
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
    const late = { on: '2026-12-11', by: 'A', tasks: [{ id: '2.2', pct: 60, extra: 2, comment: 'Rain' }] };
    const done = { on: '2026-12-12', by: 'A', tasks: [{ id: '2.2', pct: 100 }] };
    expect(workOf([late])['2.2'].pct).toBe(60);
    expect(workOf([done, late])['2.2']).toEqual({ pct: 100, doneOn: '2026-12-12', delays: [{ days: 2, on: '2026-12-11', by: 'A', reason: 'Rain' }] });
    expect(workOf([done, late, { on: '2026-12-10', by: 'B', tasks: [{ id: '2.2', pct: 100 }] }])['2.2']).toEqual({ pct: 100, doneOn: '2026-12-10', delays: [] });
  });
  it('counts overdue work as late until it is reported, but not on its last day', () => {
    const work = { 1.1: { doneOn: '2026-12-01' } }; // 1.2 ends on 4 Dec, 2.1 on 7 Dec
    const late = (today) => daysLate(forecast(site('non_mall'), work, today));
    expect(overdue(plan(work), '2026-12-04')).toHaveLength(0);
    expect([late('2026-12-04'), late('2026-12-07'), late('2026-12-20')]).toEqual([0, 3, 16]);
  });
  it('says which activities lost the days, all of those that ran over on the same dates, and why', () => {
    const p = plan();
    // 1.2 took 2 more days. 2.6, 2.7 and 2.8 share their dates: 2.7 is done, the others are overdue.
    const work = Object.fromEntries(p.tasks.filter((t) => t.start < find(p, '2.6').start).map((t) => [t.id, { doneOn: addDays(t.end, t.id === '1.1' ? 0 : 2) }]));
    work['2.7'] = { doneOn: addDays(find(p, '2.7').end, 2) };
    const today = addDays(find(p, '2.6').end, 5);
    const reports = [{ on: '2026-12-04', by: 'A', tasks: [{ id: '1.2', pct: 50, extra: 2, comment: 'Rain' }] }];
    const s = { plan: plan(work), expected: forecast(site('non_mall'), work, today), overdue: overdue(plan(work), today), reports };
    expect(movedOf(s).map((m) => [m.task.id, m.days, m.task.past, m.also, m.task.why.map((w) => w.text)])).toEqual([
      ['2.6', 3, true, expect.arrayContaining([find(p, '2.8').name]), []], ['1.2', 2, false, [], ['Rain']]]);
    expect(s.expected.lost).toBe(5);
  });
});

describe('progress of a stage', () => {
  const tasks = (...pcts) => pcts.map((pct) => ({ pct, weight: 1 }));
  it('adds up what each vendor was paid, whoever has the stage by now', () => {
    const s = { vendorIds: { 1: 'C', 2: 'B' }, payments: { 1: { vendorId: 'B', amount: 2, releasedOn: START, before: [{ vendorId: 'A', amount: 5, releasedOn: START }] }, 2: { vendorId: 'B', amount: 7 }, held: { vendorId: 'B', amount: 3, releasedOn: START } } };
    expect([paidTo(s, 'A'), paidTo(s, 'B'), paidTo(s, 'C')]).toEqual([5, 5, 0]);
  });
  it('holds a stage to its limit with what earlier vendors were paid on it', () => {
    expect(payment(40, 1000, 10, 60)).toMatchObject({ pct: 4, over: false });
    expect(payment(41, 1000, 10, 60)).toMatchObject({ over: true, overBy: 1 });
  });
  it('sets apart the answers the template warns about', () => {
    const f = (id, type) => ({ id, type, label: id, warn: true });
    const fields = [f('accidents', 'number'), f('blocker', 'long'), f('gear', 'tick')];
    expect(answersOf(fields, { answers: { accidents: '0', gear: true } }).bad).toEqual([]);
    expect(answersOf(fields, { answers: { accidents: '2', blocker: 'No power', gear: false } }).bad).toEqual(['accidents: 2', 'blocker: No power', 'gear: no']);
  });
  it('counts every activity equally, unless the template weighs them', () => {
    expect(doneOf({ tasks: tasks(100, 50, 0, 0) })).toBe(0.375);
    expect(doneOf({ tasks: [{ pct: 100, weight: 3 }, { pct: 0, weight: 1 }] })).toBe(0.75);
    const heavy = structuredClone(DEFAULTS);
    heavy.stages[0].tasks[1].weight = 4;
    const plan = schedule(site('non_mall', heavy), workOf([{ on: START, tasks: [{ id: '1.2', pct: 50 }] }]));
    expect(doneOf(plan.stages[0])).toBe(0.4);
  });
  it('never shows 100% before everything is finished', () => {
    expect([whole(99.7), whole(100), whole(0.4)]).toEqual([99, 100, 0]);
  });
  it('adds up what each day reported', () => {
    const reports = [{ on: '2026-12-02', tasks: [{ id: '1.2', pct: 50 }] }, { on: START, tasks: [{ id: '1.1', pct: 100 }] }];
    expect(history({ plan: schedule(site('non_mall')), reports, startDate: START }).map((d) => [d.day, d.done])).toEqual([[1, 2.5], [2, 3.75]]);
  });
});

describe('payments: executive, then project supervisor, then business admin', () => {
  let saved;
  const as = (role, me = role) => derive(saved, { me: { id: me, name: me }, today: localToday(), templates: [{ ...DEFAULTS, version: 1 }], vendors: [{ id: 'v1', name: 'Kaveri' }] }, role);
  const save = ([patch]) => { saved = { ...saved, ...patch(saved) }; };
  const stage = (s, id) => payables(s).find((p) => p.id === id);
  const start = () => { saved = { gfcOn: START, startDate: START, startStatus: 'approved', siteType: 'non_mall', budget: 1000000, executive: 'Kabir', executiveId: 'Kabir', po: { status: 'active', template: 1 },
    vendorIds: Object.fromEntries([1, 2, 3, 4, 5].map((id) => [id, 'v1'])), payments: {}, signoff: {}, reports: [], notices: [], log: [] }; };
  const waiting = () => [as('executive', 'Kabir'), as('supervisor'), as('admin')].map((s) => todo(s).map((t) => t.key).join());

  it('is paid only after both approve it, and tells the business admin when it is over the limit', () => {
    start();
    const exec = as('executive', 'Kabir');
    save(askPayment(exec, stage(exec, 1), 300000, 'Advance'));
    expect([waiting(), as('admin').paid]).toEqual([['', 'pay-1', ''], 0]);
    save(approvePayment(as('supervisor'), stage(as('supervisor'), 1)));
    expect([waiting(), as('admin').paid, saved.notices.map((n) => n.text)]).toEqual([['', '', 'pay-1'], 0, ['Stage 1 payment of ₹3,00,000 to Kaveri is ₹2,50,000 over its limit. Advance']]);
    save(approvePayment(as('admin'), stage(as('admin'), 1)));
    expect([waiting(), as('admin').paid, as('admin').overBy]).toEqual([['', '', ''], 300000, 250000]);
  });
  it('goes back to the executive from either step, and starts again from the supervisor', () => {
    start();
    const ask = (n) => { const s = as('executive', 'Kabir'); save(askPayment(s, stage(s, 1), n, '')); };
    ask(40000);
    save(returnPayment(as('supervisor'), stage(as('supervisor'), 1), 'Wrong amount'));
    expect([waiting(), todo(as('executive', 'Meera'))]).toEqual([['pay-1', '', ''], []]);
    ask(50000);
    save(approvePayment(as('supervisor'), stage(as('supervisor'), 1)));
    save(returnPayment(as('admin'), stage(as('admin'), 1), 'Attach the audit'));
    expect(waiting()).toEqual(['pay-1', '', '']);
    ask(45000);
    expect([waiting(), saved.notices, as('admin').paid]).toEqual([['', 'pay-1', ''], [], 0]);
  });
  it('keeps the last 10% out of reach of the stages', () => {
    start();
    saved.payments = { 1: { amount: 500000, releasedOn: START }, 2: { amount: 200000 }, 3: { amount: 90000, back: { reason: 'x' } } };
    expect([mostFor(as('admin'), 4), mostFor(as('admin'), 'held')]).toEqual([200000, 100000]);
  });
  it('asks the supervisor to approve a stage once every activity is at 100%', () => {
    start();
    saved.reports = [{ on: START, tasks: [{ id: '1.1', pct: 100 }, { id: '1.2', pct: 95 }] }];
    expect(waiting()).toEqual(['', '', '']);
    saved.reports = [{ on: START, tasks: [{ id: '1.1', pct: 100 }, { id: '1.2', pct: 100 }] }];
    expect([waiting(), stageState(as('admin'), as('admin').plan.stages[0])]).toEqual([['', 'stage-1', ''], 'waiting']);
    saved.signoff = { 1: { status: 'back', by: 'supervisor', on: START, reason: 'Clean up' } };
    expect(waiting()).toEqual(['stage-1', '', '']);
  });
});
