// skipcq: JS-0833
// What a site shows wherever it is opened: its money, dates and stages, and the
// approvals waiting for whoever is looking. Used by the business admin's drawer
// and by the site page. `s` is derived in plan.js; `act(step, args, done)` saves
// (useFitout.js), and `done` gets what was done in words.
import React from 'react';
import { useSearchParams } from 'react-router-dom';
import Icon from '../../shared/primitives/Icon.jsx';
import MoneyInput, { isTooSmall } from '../../shared/primitives/MoneyInput.jsx';
import { fmtDate, inr } from '../../vendor-portal/format.js';
import { allApproved, HELD, mostFor, payables, stageState, todo } from './approvals.js';
import { answersOf, daysBetween, money, named, payment, plural, SITE_TYPE, whole } from './plan.js';
import { Popup, StatusPill } from './ui.jsx';

export const approved = (s) => s.po?.status === 'active';
export const Status = ({ s }) => <StatusPill dot tone={s.status[0]}>{s.status[1]}</StatusPill>;
export const place = (s) => [s.caCode, s.po && named(s.po), s.city, SITE_TYPE[s.siteType]].filter(Boolean).join(' · ');
export const wentBack = ({ by, reason, deleted }) => `${deleted ? 'PO deleted' : 'Sent back'} by ${by}: ${reason}`;
export const initials = (name) => name.trim().split(/\s+/).slice(0, 2).map((w) => w[0]).join('').toUpperCase();
// Who runs the site for Blue Tokai: the supervisor allocates them with the PO.
export const Lead = ({ s }) => (
  <p className="fo-lead">{s.executive ? <><span className="fo-face" aria-hidden="true">{initials(s.executive)}</span><span><b>{s.executive}{s.mine && ' (you)'}</b><span className="vp-muted">Blue Tokai executive</span></span></>
    : <span className="vp-muted">No Blue Tokai executive yet</span>}</p>
);
export const Boxes = ({ items, className = '' }) => (
  <dl className={`fo-boxes ${className}`}>{items.filter(Boolean).map(([label, value, note, tone]) => (
    <div key={label} className={tone || undefined}><dt>{label}</dt><dd>{value}</dd>{note && <dd className="fo-box-note">{note}</dd>}</div>))}</dl>
);

export const Money = ({ s }) => (
  <Boxes className="money" items={[['Budget', s.budget ? money(s.budget) : 'Not set'],
    ...(approved(s) ? [['Paid', s.paid ? money(s.paid) : 'Nothing yet', s.overBy > 0 && `${money(s.overBy)} over limit`, s.overBy > 0 ? 'over' : 'paid'], s.budget && ['Left', money(s.budget - s.paid), null, 'left']] : [])]} />
);

export function Dates({ s, moved = false }) {
  const { handover, launch, base } = s.expected || {};
  const later = s.startDate ? 'Set with the PO' : 'After the initiation date'; // the site type decides them
  const from = (k) => s.expected && s.expected[k] !== base[k] && `Baseline ${fmtDate(base[k])}`;
  return (
    <Boxes className="dates" items={[
      !moved && ['GFC date', s.gfcOn ? fmtDate(s.gfcOn, true) : 'In review with Design'],
      !moved && ['Project initiation date', s.startDate ? fmtDate(s.startDate, true) : 'Not set', s.startDate && s.startStatus !== 'approved' && 'Proposed, not accepted'],
      ['Handover', handover ? fmtDate(handover, true) : later, from('handover')],
      ['Launch', launch ? fmtDate(launch, true) : later, from('launch')]]} />
  );
}

export function Latest({ s }) {
  const last = s.reports[0];
  if (!last) return <p className="vp-muted">No daily update yet.</p>;
  return (<>
    <p><b>{fmtDate(last.on, true)}</b> <span className="vp-muted">by {last.by}</span></p>
    <Answers s={s} r={last} />
  </>);
}

// What a daily update says besides the activities: problems first, then the
// numbers and ticks as pills, then anything written.
export function Answers({ s, r }) {
  const { bad, rest } = answersOf(s.template.fields, r);
  const short = rest.filter((f) => ['tick', 'number'].includes(f.type));
  return (<>
    {bad.map((x) => <p key={x} className="fo-alert"><Icon name="alertTriangle" size={16} stroke={2} />{x}</p>)}
    {short.length > 0 && <p className="fo-answers">{short.map((f) => (f.type === 'tick' ? <StatusPill key={f.id} tone="ok"><Icon name="check" size={13} stroke={2.6} />{f.label}</StatusPill> : <StatusPill key={f.id} tone="info">{f.label}: {f.value}</StatusPill>))}</p>}
    {rest.filter((f) => !short.includes(f)).map((f) => <p key={f.id}><span className="vp-muted">{f.label}:</span> {f.value}</p>)}
  </>);
}

// Which stage is open, and a way to go to one. `?stage=` opens it straight away.
export function useOpenStage() {
  const [params] = useSearchParams();
  const asked = Number(params.get('stage')) || params.get('stage');
  const [open, setOpen] = React.useState(asked);
  const toStage = (id) => {
    setOpen(id);
    requestAnimationFrame(() => {
      const row = document.getElementById(`fo-stage-${id}`);
      row?.scrollIntoView?.({ block: 'start' });
      row?.querySelector('button').focus({ preventScroll: true });
    });
  };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  React.useEffect(() => { if (asked) toStage(asked); }, []);
  return [open, setOpen, toStage];
}

// What a list to choose from offers: vendors or people. `now` is the one chosen, who
// may have left the list since.
export const Options = ({ list, now }) => [...(!now || list.some((x) => x.id === now.id) ? [] : [now]), ...list].map((x) => <option key={x.id} value={x.id}>{x.name}</option>);

// Who does which stages, or just the vendor when there is one.
export const Vendors = ({ s }) => (
  <ul className="fo-who">{s.vendorNames.map((v) => {
    const ids = s.plan.stages.filter((st) => s.vendors[st.id] === v).map((st) => st.id);
    return <li key={v}>{v}{s.vendorNames.length > 1 && <span className="vp-muted"> {ids.length > 1 ? 'Stages' : 'Stage'} {ids.join(', ')}</span>}</li>;
  })}</ul>
);

// Asks why something goes back, or whatever `yes` does. `onSend` gets the reason.
export function Reason({ title, text, yes = 'Send back', onClose, onSend }) {
  const [reason, setReason] = React.useState('');
  return (
    <Popup title={title} onClose={onClose}>
      <form className="vp-stack" onSubmit={(e) => { e.preventDefault(); onSend(reason.trim()); }}>
        <p>{text}</p>
        <label className="vp-field" htmlFor="fo-reason">Reason
          <textarea id="fo-reason" className="vp-input" required maxLength={500} value={reason} onChange={(e) => setReason(e.target.value)} /></label>
        <div className="fo-pop-foot"><button type="button" className="vp-btn big" onClick={onClose}>Cancel</button>
          <button type="submit" className="vp-btn primary big" disabled={!reason.trim()}>{yes}</button></div>
      </form>
    </Popup>
  );
}

// One thing to decide, in words: what it is, what is wrong with it, what approving
// it does, and where it goes when it is sent back.
function decision(s, { kind, stage, pay: p }) {
  const executive = s.executive;
  if (kind === 'po') return { title: `${named(s.po)}${s.budget ? ` for ${inr(s.budget)}` : ', project budget not approved yet'}`, text: `${s.vendorNames.join(' and ')}. ${SITE_TYPE[s.siteType]}, ${plural(s.plan.days, 'day')} from ${fmtDate(s.startDate, true)}, ${s.brand}. Sent by ${s.po.issuedBy} on ${fmtDate(s.po.issuedOn)}.`,
    yes: ['Approve PO', 'approvePo'], no: ['Send the PO back', `${s.name} goes back to the sites ready for a PO, with your reason beside it.`, 'returnPo'] };
  if (kind === 'stage') return s.role === 'executive'
    ? { title: `Stage ${stage.id} was sent back`, bad: `${s.signoff[stage.id].by}: ${s.signoff[stage.id].reason}`, text: `${stage.name}. Send it again once this is put right.`, args: { stage: stage.id }, yes: ['Send again', 'resendStage'] }
    : { title: `Stage ${stage.id} is finished`, text: `${stage.name}. ${plural(stage.tasks.length, 'activity is', 'activities are')} at 100%, finished ${fmtDate(stage.end)}.`, see: stage.id,
      args: { stage: stage.id }, yes: ['Approve stage', 'approveStage'], no: [`Send stage ${stage.id} back`, `${executive} sees your reason and sends the stage again.`, 'returnStage'] };
  const done = p.id === HELD ? '' : `, ${whole((s.progress[p.id] / p.limit) * 100)}% done`;
  if (s.role === 'executive') return { title: `${inr(p.amount)} for ${p.what} was sent back`, bad: `${p.back.by}: ${p.back.reason}`, text: 'Open the stage to change it and ask again.', stage: p.id };
  return { title: `${inr(p.amount)} for ${p.what}`, see: p.id, text: `To ${p.vendor}. ${p.name}${done}.${p.vendor === p.next ? '' : ` The stage is with ${p.next} now.`}`, who: `${p.id === HELD ? '' : `Stage limit ${money(p.limitAmount)}. `}Asked by ${p.asked.by}${p.checked ? `, approved by ${p.checked.by}` : ''}.`,
    bad: p.over && `${inr(p.overBy)} over the stage limit${p.note ? `: ${p.note}` : '.'}`, note: !p.over && p.note,
    args: { id: p.id, amount: p.amount }, yes: [s.role === 'admin' ? 'Approve and release' : 'Approve', 'approvePayment'], no: ['Send the payment back', `${executive} sees your reason, changes it and asks again.`, 'returnPayment'] };
}

// Everything waiting for the person looking, with the buttons to decide it.
export function ToDo({ s, act, onStage, title = 'Waiting for you' }) {
  const [returning, setReturning] = React.useState(null);
  const [said, setSaid] = React.useState('');
  const items = todo(s).map((t) => ({ key: t.key, ...decision(s, t) }));
  const say = (text) => setSaid(`${text}.`.replace(/([.!?])\.$/, '$1'));
  if (!items.length && !said) return null;
  return (
    <section className="fo-todo" aria-label={title}>
      <h3>{title}{items.length > 0 && <StatusPill tone="warn">{items.length}</StatusPill>}</h3>
      <p role="status" className={said ? 'fo-said' : 'fo-sr'}>{said && <Icon name="check" size={16} stroke={2.4} />}{said}</p>
      {items.length > 0 && <ul>{items.map((d) => (
        <li key={d.key}><div><b>{d.title}</b>{d.bad && <span className="vp-late">{d.bad}</span>}<span className="vp-muted">{d.text}</span>{d.who && <span className="vp-muted">{d.who}</span>}{d.note && <span className="vp-muted">{d.note}</span>}
            {d.see && <button type="button" className="fo-link" onClick={() => onStage(d.see)}>See {d.see === HELD ? 'the payment' : `stage ${d.see}`}</button>}</div>
          <span className="fo-todo-do">
            {d.no && <button type="button" className="vp-btn big" aria-label={`Send back: ${d.title}`} onClick={() => setReturning(d)}>Send back</button>}
            {d.yes && <button type="button" className="vp-btn primary big" aria-label={`${d.yes[0]}: ${d.title}`} onClick={() => act(d.yes[1], d.args, say)}>{d.yes[0]}</button>}
            {d.stage && <button type="button" className="vp-btn big" onClick={() => onStage(d.stage)}>Open {d.stage === HELD ? 'the payment' : `stage ${d.stage}`}</button>}</span></li>))}</ul>}
      {returning && <Reason title={returning.no[0]} text={returning.no[1]} onClose={() => setReturning(null)} onSend={(reason) => act(returning.no[2], { ...returning.args, reason }, (text) => { setReturning(null); say(text); })} />}
    </section>
  );
}

const KINDS = [['po', 'PO', 'POs'], ['stage', 'stage'], ['pay', 'payment']];

// The same across all sites: a line with a button, and a popup to decide them in.
export function Waiting({ sites, act, onOpen }) {
  const [open, setOpen] = React.useState(false);
  // Sites stay in the popup after their last decision, so its result can be read.
  const [listed, setListed] = React.useState([]);
  const all = sites.flatMap((s) => todo(s));
  const show = () => { setListed(sites.filter((s) => todo(s).length).map((s) => s.id)); setOpen(true); };
  const counts = KINDS.map(([k, ...words]) => [all.filter((t) => t.kind === k).length, words]).filter(([n]) => n).map(([n, words]) => plural(n, ...words));
  return (<>
    {all.length > 0 && (
      <div className="fo-strip"><Icon name="clock" size={18} /><span><b>{new Intl.ListFormat('en-GB', { type: 'conjunction' }).format(counts)}</b> {sites[0].role === 'executive' ? 'sent back to you' : `${all.length === 1 ? 'waits' : 'wait'} for your approval`}</span>
        <button type="button" className="vp-btn primary big" onClick={show}>Review</button></div>)}
    {open && (
      <Popup title="Waiting for you" onClose={() => setOpen(false)}>
        <div className="vp-stack">{sites.filter((s) => listed.includes(s.id)).map((s) => (
          <ToDo key={s.id} s={s} title={s.name} act={(...x) => act(s.id, ...x)} onStage={(stage) => { setOpen(false); onOpen(s.id, stage); }} />))}</div>
      </Popup>)}
  </>);
}

export const STAYS = 'Money already asked for or paid stays with the vendor it was for. The next payment goes to the new one.';
const WITH = { supervisor: 'the supervisor', admin: 'the business admin' };

function PayPill({ s, p, soon }) {
  const sum = money(p.amount || 0);
  if (p.state === 'paid') return <StatusPill tone={p.over ? 'bad' : 'paid'}>{sum} paid{p.over && ' · over limit'}</StatusPill>;
  if (p.state === 'back') return <StatusPill tone="bad">{sum} sent back</StatusPill>;
  if (p.state) return <StatusPill tone="warn">{sum} {p.state === s.role ? 'to approve' : `with ${WITH[p.state]}`}</StatusPill>;
  if (p.paidBefore) return <StatusPill tone={p.over ? 'bad' : 'paid'}>{money(p.paidBefore)} paid{p.over && ' · over limit'}</StatusPill>;
  return !soon && <StatusPill>Not paid</StatusPill>;
}

// Who asked, who checked, who releases. The step it is at stands out.
function Trail({ p, executive }) {
  const at = { supervisor: 1, admin: 2, back: p.checked ? 2 : 1, paid: 3 }[p.state];
  const steps = [['Executive', p.asked, 'Asked'], ['Project supervisor', p.checked, 'Approved'], ['Business admin', p.releasedOn && { by: p.by, on: p.releasedOn }, 'Released']];
  return (
    <ol className="fo-trail">{steps.map(([who, did, verb], i) => {
      const back = i === at && p.state === 'back';
      return (
        <li key={who} className={back ? 'bad' : i < at ? 'done' : i === at ? 'now' : undefined}>
          <span className="fo-chip" aria-hidden="true">{i < at ? <Icon name="check" size={14} stroke={2.4} /> : back ? <Icon name="x" size={14} stroke={2.4} /> : i + 1}</span>
          <div><b>{who}</b><span className="vp-muted">{back ? `Sent back by ${p.back.by} on ${fmtDate(p.back.on)}: ${p.back.reason}` : i < at ? `${verb} by ${did.by} on ${fmtDate(did.on)}` : i === at ? 'Has to approve it' : 'Next'}{back && `. ${executive} can ask again.`}</span></div></li>);
    })}</ol>
  );
}

function Ask({ s, p, act }) {
  const [amount, setAmount] = React.useState(String(p.amount || (p.id === HELD ? mostFor(s, HELD) : '')));
  const [note, setNote] = React.useState(p.note || '');
  const n = Number(amount) || 0;
  const pay = payment(n, s.budget, p.limit, p.paidBefore);
  const most = mostFor(s, p.id);
  const tooMuch = n > most;
  const held = p.id === HELD;
  const id = `fo-pay-${p.id}`;
  return (
    <form className="fo-ask" onSubmit={(e) => { e.preventDefault(); if (n && !tooMuch && !isTooSmall(n)) act('askPayment', { id: p.id, amount: n, note: note.trim() }); }}>
      <label className="vp-field" htmlFor={id}>Amount for {p.next}
        <span className={`fo-money zm-money-frame${pay.over || tooMuch ? ' over' : ''}`}><span aria-hidden="true">₹</span>
          <MoneyInput framed id={id} placeholder="Full amount in rupees" aria-describedby={`${id}-is`} value={amount} onChange={(e) => setAmount(e.target.value)} /></span></label>
      <p id={`${id}-is`} role="status">
        {tooMuch ? <span className="vp-late">{held ? `Only ${inr(most)} is held back.` : `Only ${inr(Math.max(0, most))} is left for the stages. The rest is held back until handover.`}</span>
          : n > 0 && pay.over ? <span className="vp-late">{inr(pay.overBy)} over this stage&#39;s limit of {inr(pay.limitAmount)}.</span>
            : <span className="vp-muted">{n > 0 && `${Number(pay.pct.toFixed(1))}% of the project budget. `}{held ? 'Held back from the whole budget.' : `Planned ${inr((s.budget * p.planned) / 100)}, limit ${inr(pay.limitAmount)}${p.paidBefore ? `, of which ${inr(p.paidBefore)} is paid` : ''}.`}</span>}</p>
      <label className="vp-field" htmlFor={`${id}-note`}>{pay.over && !held ? <span>Why it is over the limit <span className="vp-muted">(required)</span></span> : 'Note (optional)'}
        <textarea id={`${id}-note`} className="vp-input" required={pay.over && !held} maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} /></label>
      {!held && !s.progress[p.id] && <p className="fo-early">No work is recorded on this stage yet.</p>}
      <div className="fo-ask-foot"><button type="submit" className="vp-btn primary big" disabled={!n || tooMuch || isTooSmall(n) || (pay.over && !held && !note.trim())}>Ask for {n ? inr(n) : 'payment'}</button>
        <span className="vp-muted">Goes to the project supervisor, then to the business admin.</span></div>
    </form>
  );
}

// What was paid or asked, and who has it. The executive of the site asks here.
function Payment({ s, p, act }) {
  const canAsk = s.mine && act && ['', 'back'].includes(p.state) && (p.id !== HELD || allApproved(s));
  return (
    <section className="fo-part"><h4>Payment</h4>
      {p.before.map((b) => <p key={`${b.vendorId}-${b.releasedOn}-${b.amount}`}><b className="fo-amount">{inr(b.amount)}</b> <span className="vp-muted">paid to {b.vendor} on {fmtDate(b.releasedOn, true)}, before {p.next} took the stage over</span></p>)}
      {p.state && <p><b className="fo-amount">{inr(p.amount)}</b> <span className="vp-muted">to {p.vendor}, {Number(p.pct.toFixed(1))}% of the budget</span></p>}
      {p.state && p.over && <p className="vp-late">{inr(p.overBy)} over the stage limit{p.note ? `: ${p.note}` : '.'}</p>}
      {p.state && !p.over && p.note && <p className="vp-muted">{p.note}</p>}
      {p.state && <Trail p={p} executive={s.executive} />}
      {canAsk && !s.budget ? <p className="vp-muted">The project budget is not approved yet, so nothing can be asked for.</p>
        : canAsk ? <Ask key={p.state} s={s} p={p} act={act} />
        : !p.state && <p className="vp-muted">{p.id === HELD ? 'It can be asked for once every stage is approved.' : `Nothing asked for yet. ${s.executive || 'The executive'} asks for it.`}</p>}
    </section>
  );
}

export function Comments({ s, id }) {
  const all = s.reports.flatMap((r) => r.tasks.filter((t) => t.id === id && t.comment).map((t) => ({ ...t, on: r.on, by: r.by })));
  if (!all.length) return null;
  return (
    <details className="fo-comments"><summary>{plural(all.length, 'comment')}<Icon name="chevronDown" size={14} /></summary>
      <ul>{all.map((c) => <li key={c.on}><b>{fmtDate(c.on)}, {c.by}.</b> {c.extra ? `${plural(c.extra, 'day')} added: ` : ''}{c.comment}</li>)}</ul></details>
  );
}

// "28 to 31 Dec", or both months when they differ.
export const span = (a, b) => (a === b ? fmtDate(a) : `${a.slice(0, 7) === b.slice(0, 7) ? Number(a.slice(8)) : fmtDate(a)} to ${fmtDate(b)}`);

function Activity({ s, t }) {
  const past = s.running && !t.doneOn ? daysBetween(t.end, s.today) : 0;
  const over = t.days - t.base.days;
  return (
    <li><div><span className="fo-task">{t.name}</span>
      <span className="vp-muted">{[t.boq, span(t.start, t.end)].filter(Boolean).join(' · ')}{(t.end !== t.base.end || t.start !== t.base.start) && ` (baseline ${span(t.base.start, t.base.end)})`}</span>
      {over > 0 && <span className="vp-late">{plural(over, 'day')} added</span>}
      <Comments s={s} id={t.id} /></div>
    <span className="fo-task-now">{past > 0 && <StatusPill tone="bad">{plural(past, 'day')} past its date</StatusPill>}<StatusPill tone={t.pct ? 'ok' : 'muted'}>{t.doneOn ? 'Finished' : `${t.pct}% done`}</StatusPill></span></li>
  );
}

function Stage({ s, stage, p, vendors, act, open, onToggle }) {
  const state = stageState(s, stage);
  const { by, on, reason } = s.signoff[stage.id] || {};
  const pct = whole((s.progress[stage.id] / stage.limit) * 100);
  const current = s.plan.stages.find((st) => !st.done);
  const begun = stage.done || pct > 0 || (s.running && stage === current);
  const wait = daysBetween(s.today, stage.start);
  const past = s.running && !stage.done ? daysBetween(stage.end, s.today) : 0;
  const tone = { approved: 'ok', waiting: 'warn', back: 'bad' }[state] || (past > 0 ? 'bad' : '');
  return (
    <li id={`fo-stage-${stage.id}`} className={open ? 'open' : undefined}>
      <button type="button" className="fo-stage-top" aria-expanded={open} aria-controls={`fo-body-${stage.id}`} onClick={onToggle}>
        <span className={`fo-chip ${tone}`} aria-hidden="true">{state === 'approved' ? <Icon name="check" size={16} stroke={2.2} /> : stage.id}</span>
        <span className="fo-stage-title">{stage.name}</span>
        <span className="fo-stage-pills">
          {approved(s) && <StatusPill tone={pct ? 'ok' : 'muted'}>{pct}% done</StatusPill>}
          {state === 'waiting' && <StatusPill tone="warn">{s.role === 'supervisor' ? 'To approve' : 'Waiting for approval'}</StatusPill>}
          {state === 'back' && <StatusPill tone="bad">Sent back</StatusPill>}
          {past > 0 && <StatusPill tone="bad">{plural(past, 'day')} past its date</StatusPill>}
          {!begun && <StatusPill tone="info">{wait > 0 ? `Starts in ${plural(wait, 'day')}` : `Waiting for stage ${current.id}`}</StatusPill>}
          {approved(s) && <PayPill s={s} p={p} soon={!begun} />}
          <StatusPill>{s.budget ? money(p.limitAmount) : `${p.limit}%`} limit</StatusPill></span>
        <Icon name="chevronDown" size={18} />
      </button>
      {open && (
        <div id={`fo-body-${stage.id}`} className="fo-stage-more">
          <Boxes items={[['Stage progress', `${pct}%`], ['Planned payment', s.budget ? money((s.budget * stage.planned) / 100) : 'No budget yet', `${stage.planned}% of the budget${stage.planned > stage.limit ? `, above the ${stage.limit}% limit` : ''}`, stage.planned > stage.limit && 'warn'], ['Dates', span(stage.start, stage.end), (stage.start !== stage.base.start || stage.end !== stage.base.end) && `Baseline ${span(stage.base.start, stage.base.end)}`]]} />
          {state === 'approved' && <p className="fo-ok"><Icon name="check" size={16} stroke={2.4} />Approved by {by} on {fmtDate(on)}.</p>}
          {state === 'waiting' && <p>Finished. The project supervisor has to approve it.</p>}
          {state === 'back' && <p className="vp-late">Sent back by {by} on {fmtDate(on)}: {reason}</p>}
          <section className="fo-part"><h4>Stage activities</h4><ul className="fo-acts">{stage.tasks.map((t) => <Activity key={t.id} s={s} t={t} />)}</ul></section>
          {vendors && s.role === 'supervisor' && (
            <label className="vp-field fo-part" htmlFor={`fo-vendor-${stage.id}`}>Vendor for this stage
              <select id={`fo-vendor-${stage.id}`} className="vp-input" value={s.vendorIds[stage.id]} onChange={(e) => act('setVendor', { stages: [stage.id], vendorId: e.target.value })}>
                <Options list={vendors} now={{ id: s.vendorIds[stage.id], name: s.vendors[stage.id] }} /></select>
              {(p.state || p.paidBefore > 0) && <span className="vp-muted">{STAYS}</span>}</label>)}
          {approved(s) && <Payment s={s} p={p} act={act} />}
        </div>)}
    </li>
  );
}

function Held({ s, p, act, open, onToggle }) {
  return (
    <li id={`fo-stage-${HELD}`} className={open ? 'open' : undefined}>
      <button type="button" className="fo-stage-top" aria-expanded={open} aria-controls="fo-body-held" onClick={onToggle}>
        <span className={`fo-chip ${p.state === 'paid' ? 'ok' : ''}`} aria-hidden="true"><Icon name={p.state === 'paid' ? 'check' : 'lock'} size={15} stroke={2} /></span>
        <span className="fo-stage-title">{p.name}</span>
        <span className="fo-stage-pills">{p.state ? <PayPill s={s} p={p} /> : <StatusPill tone="info">{s.budget ? `${money(p.limitAmount)} held back` : 'Held back'}</StatusPill>}<StatusPill>{p.limit}% of the budget</StatusPill></span>
        <Icon name="chevronDown" size={18} /></button>
      {open && <div id="fo-body-held" className="fo-stage-more"><Payment s={s} p={p} act={act} /></div>}
    </li>
  );
}

// `open` is the stage shown in full. `vendors` and `act` come with the site page;
// without them the list is for reading.
export function Stages({ s, vendors, act, open, setOpen }) {
  const all = payables(s);
  const toggle = (id) => () => setOpen(open === id ? null : id);
  return (
    <ol className="fo-stages">{all.map((p) => (p.id === HELD
      ? approved(s) && <Held key={p.id} s={s} p={p} act={act} open={open === p.id} onToggle={toggle(p.id)} />
      : <Stage key={p.id} s={s} p={p} stage={s.plan.stages.find((st) => st.id === p.id)} vendors={vendors} act={act} open={open === p.id} onToggle={toggle(p.id)} />))}</ol>
  );
}
