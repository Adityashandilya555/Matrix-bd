import { describe, expect, it } from 'vitest';
import { CHECKLIST_ITEMS } from '../checklist.js';
import { daysBehind, payment, plannedPct, schedule, sum } from '../plan.js';

const START = '2026-12-01';

describe('the Projects Tracker template', () => {
  it.each([['non_mall', 45, [4, 25, 4, 5, 7]], ['mall', 60, [7, 35, 4, 7, 7]]])('%s runs %i days', (type, days, perStage) => {
    const plan = schedule(type, START);
    expect(plan.days).toBe(days);
    expect(plan.stages.map((s) => s.days)).toEqual(perStage);
    expect(sum(plan.stages, (s) => s.limit)).toBe(100);
    expect(sum(plan.stages, (s) => s.templatePayment)).toBe(90);
  });
  it('dates every stage from the initiation date', () => {
    const plan = schedule('non_mall', START);
    expect(plan.stages.map((s) => [s.start, s.end])).toEqual([
      ['2026-12-01', '2026-12-04'], ['2026-12-05', '2026-12-29'], ['2026-12-30', '2027-01-02'],
      ['2027-01-03', '2027-01-07'], ['2027-01-08', '2027-01-14']]);
    expect([plan.handover, plan.launch]).toEqual(['2027-01-12', '2027-01-13']);
  });
  it('has all 65 checklist items, numbered without gaps', () => {
    expect(CHECKLIST_ITEMS.map((i) => i.id)).toEqual(Array.from({ length: 65 }, (_, i) => i + 1));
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

describe('days behind the plan', () => {
  const plan = schedule('non_mall', START);
  it('expects 5% after stage 1 and 100% at the end', () => {
    expect([plannedPct(plan, 0), plannedPct(plan, 4), plannedPct(plan, 45)]).toEqual([0, 5, 100]);
  });
  it('counts finished days, and keeps growing after the handover date', () => {
    expect(daysBehind(plan, 5, '2026-12-05')).toBe(0);
    expect(daysBehind(plan, 5, '2026-12-08')).toBe(3);
    expect(daysBehind(plan, 45, '2026-12-25')).toBe(-5);
    expect(daysBehind(plan, 99, '2027-04-12')).toBe(90);
  });
});
