// Who approves what. A PO and every finished stage go to the project supervisor.
// A payment is asked for by the site's executive, checked by the project supervisor
// and released by the business admin. Each of them can send it back with a reason.
// The server takes and checks these steps (vendor_fitout_service.py). The functions below
// that change something, returned as [patch, text], are the sample's version of them.
import { inr } from '../../vendor-portal/format.js';
import { money, named, payment, sum } from './plan.js';

// The part of the budget no stage may use: what the template's planned payments
// leave over. It is paid like a stage, once every stage is approved.
export const HELD = 'held';
export const heldShare = (template) => Math.max(0, 100 - sum(template.stages, (s) => s.planned));

// Whose turn it is: '' nothing asked, 'supervisor', 'admin', 'back' with the executive, or 'paid'.
export const payState = (p) => (!p ? '' : p.back ? 'back' : p.releasedOn ? 'paid' : p.checked ? 'admin' : 'supervisor');
// '' still at work, 'waiting' for the supervisor, 'back' with the executive, or 'approved'.
export const stageState = (s, stage) => (!stage.done ? '' : s.signoff[stage.id]?.status || 'waiting');
export const allApproved = (s) => s.plan.stages.every((st) => stageState(s, st) === 'approved');

// What can be paid on a site, stage by stage, then the amount held back. A payment
// is for the vendor who had the stage when it was asked for (`vendor`); `next` is who
// it would be for if it was asked for now. Once it is paid, a vendor who took the
// stage over since has their own to ask for, and it moves to those `before`.
// ponytail: the held amount is one payment to the last stage's vendor; split it per vendor if they settle separately.
export function payables(s) {
  const held = heldShare(s.template);
  const last = s.plan.stages.at(-1);
  return [...s.plan.stages, ...(held ? [{ id: HELD, name: 'Held back until handover', limit: held, planned: held }] : [])].map((st) => {
    const now = s.payments[st.id];
    const vendorId = s.vendorIds[st.id] || s.vendorIds[last.id];
    const taken = st.id !== HELD && now?.releasedOn && now.vendorId !== vendorId;
    const p = taken ? null : now;
    const before = [...(now?.before || []), ...(taken ? [now] : [])].map((x) => ({ ...x, id: st.id, name: st.name, vendor: s.called(x.vendorId) }));
    const paidBefore = sum(before, (x) => x.amount);
    return { ...p, id: st.id, name: st.name, planned: st.planned, limit: st.limit, state: payState(p), vendor: s.called(p?.vendorId || vendorId), next: s.called(vendorId), before, paidBefore,
      what: st.id === HELD ? 'the amount held back' : `stage ${st.id}`, ...payment(p?.amount, s.budget, st.limit, paidBefore) };
  });
}

// Every payment that was released, those to earlier vendors too.
export const paidLines = (s) => payables(s).flatMap((p) => [...p.before, ...(p.state === 'paid' ? [p] : [])]);

// The most a payment may still ask for. Stages may go over their own limit, with a
// reason, but together they never touch the amount held back.
export function mostFor(s, id) {
  const held = heldShare(s.template);
  if (id === HELD) return (s.budget * held) / 100;
  return (s.budget * (100 - held)) / 100 - sum(payables(s), (p) => (p.id === HELD ? 0 : p.paidBefore + (p.id === id || p.state === 'back' ? 0 : p.amount || 0)));
}

// What waits for the person looking at the site (`s.role`, and `s.mine` for its executive).
export function todo(s) {
  if (s.role === 'supervisor' && s.po?.status === 'pending') return [{ kind: 'po', key: 'po' }];
  if (s.po?.status !== 'active' || (s.role === 'executive' && !s.mine)) return [];
  const stageAt = { supervisor: 'waiting', executive: 'back' }[s.role];
  return [
    ...s.plan.stages.filter((st) => stageAt && stageState(s, st) === stageAt).map((stage) => ({ kind: 'stage', key: `stage-${stage.id}`, stage })),
    ...payables(s).filter((p) => p.state === (s.role === 'executive' ? 'back' : s.role)).map((pay) => ({ kind: 'pay', key: `pay-${pay.id}`, pay })),
  ];
}

const sentence = (text) => text[0].toUpperCase() + text.slice(1);
const stamp = (s) => ({ by: s.me, on: s.today });
const pay = (id, fields) => (x) => ({ payments: { ...x.payments, [id]: { ...x.payments[id], ...fields } } });
const sign = (id, value) => (x) => ({ signoff: { ...x.signoff, [id]: value } });

// What the business admin is told about a payment over its stage's limit.
export const overTitle = (id, overBy) => `${money(overBy)} over stage ${id} limit`;
export const overText = (id, { amount, vendor, overBy, note, before = [] }) => `Stage ${id} payment of ${inr(amount)} to ${vendor}${before.length ? `, after ${inr(sum(before, (b) => b.amount))} to ${[...new Set(before.map((b) => b.vendor))].join(', ')},` : ''} is ${inr(overBy)} over its limit.${note ? ` ${note}` : ''}`;

export const askPayment = (s, p, amount, note) => [
  pay(p.id, { vendorId: s.vendorIds[p.id] || Object.values(s.vendorIds).at(-1), before: p.before, amount, note, asked: stamp(s), checked: null, back: null, releasedOn: null }), `${inr(amount)} asked for ${p.what}`];

// The supervisor's approval passes it on, and tells the business admin when it is
// over the stage's limit. The business admin's approval releases it.
export function approvePayment(s, p) {
  if (s.role === 'admin') return [pay(p.id, { releasedOn: s.today, by: s.me }), `Payment of ${inr(p.amount)} for ${p.what} approved and released`];
  const id = `pay-${p.id}-${p.vendorId}-${p.amount}`;
  const notice = { id, ...stamp(s), title: overTitle(p.id, p.overBy), vendor: p.vendor, stage: p.id, text: overText(p.id, p) };
  return [(x) => ({ ...pay(p.id, { checked: stamp(s) })(x), ...(p.over && { notices: [notice, ...x.notices.filter((n) => n.id !== id)] }) }),
    `Payment of ${inr(p.amount)} for ${p.what} approved, now with the business admin`];
}

export const returnPayment = (s, p, reason) => [pay(p.id, { back: { ...stamp(s), reason } }), `${sentence(p.what)} payment of ${inr(p.amount)} sent back: ${reason}`];

export const approveStage = (s, stage) => [sign(stage.id, { status: 'approved', ...stamp(s) }), `Stage ${stage.id} approved`];
export const returnStage = (s, stage, reason) => [sign(stage.id, { status: 'back', ...stamp(s), reason }), `Stage ${stage.id} sent back: ${reason}`];
export const resendStage = (s, stage) => [sign(stage.id, undefined), `Stage ${stage.id} sent for approval again`];

export const approvePo = (s) => [(x) => ({ po: { ...x.po, status: 'active', approvedOn: s.today, approvedBy: s.me } }), 'PO approved'];
// The sample's next number is one more: S-201/1, S-201/2.
const after = (number) => number.replace(/\d+$/, (n) => Number(n) + 1);
export const returnPo = (s, reason) => [() => ({ po: null, nextNumber: after(s.po.number), sentBack: { ...stamp(s), reason } }), `PO sent back: ${reason}`];
// What was reported is kept for the next PO on the same dates (`kept`).
export const deletePo = (s, reason) => [(x) => ({ po: null, nextNumber: after(s.po.number), sentBack: { ...stamp(s), reason, deleted: true }, kept: { siteType: x.siteType, template: x.po.template, reports: x.reports },
  vendorIds: {}, executive: null, executiveId: null, reports: [], payments: {}, signoff: {}, notices: [] }), `${named(s.po)} deleted: ${reason}`];
