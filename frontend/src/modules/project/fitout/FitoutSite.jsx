// skipcq: JS-0833
// One site with a vendor: its dates, where the money stands, the daily report,
// the stages with their activities and payment, the checklist (Projects'
// and NSO's items) and what changed. `s` is derived in FitoutTab; `update(patch, text)` saves a change.
import React from 'react';
import Icon from '../../shared/primitives/Icon.jsx';
import MoneyInput, { isTooSmall } from '../../shared/primitives/MoneyInput.jsx';
import { Dialog } from '../../vendor-portal/FitoutParts.jsx';
import { fmtDate, inr, lakh } from '../../vendor-portal/format.js';
import DailyReport, { ActivityCells, Comments } from './DailyReport.jsx';
import { daysBetween, lateText, payment, plural, schedule, SITE_TYPE } from './plan.js';
import { overText } from './sample.js';

const pct = (n) => `${Number(n).toFixed(1).replace(/\.0$/, '')}%`;
const away = (n) => (n === 0 ? 'Today' : n > 0 ? `In ${plural(n, 'day')}` : `${plural(-n, 'day')} ago`);

function ChangeStart({ s, onClose, onSave }) {
  const [date, setDate] = React.useState(s.startDate);
  const next = date ? schedule({ ...s, startDate: date }) : null;
  return (
    <Dialog title="Change the initiation date" onClose={onClose}>
      <form className="vp-stack" onSubmit={(e) => { e.preventDefault(); onSave(date); }}>
        <label className="vp-field" htmlFor="fo-start">Initiation date
          <input id="fo-start" type="date" className="vp-input" required value={date} onChange={(e) => setDate(e.target.value)} /></label>
        {next && <p>Handover moves to <b>{fmtDate(next.handover, true)}</b> and launch to <b>{fmtDate(next.launch, true)}</b>. The project start date changes with it.</p>}
        <div><button type="submit" className="vp-btn primary" disabled={!date || date === s.startDate}>Save date</button></div>
      </form>
    </Dialog>
  );
}

function Milestones({ s, onChangeStart }) {
  const left = (d) => daysBetween(s.today, d);
  const at = s.expected;
  const note = (k) => (at[k] === at.base[k] ? away(left(at[k])) : `Baseline ${fmtDate(at.base[k])}, ${plural(Math.abs(daysBetween(at.base[k], at[k])), 'day')} ${at[k] > at.base[k] ? 'later' : 'earlier'}`);
  const items = [
    ['GFC approved', s.gfcOn, away(left(s.gfcOn))],
    [s.po.status === 'pending' ? 'PO sent' : 'PO issued', s.po.issuedOn, s.po.status === 'pending' ? 'Waiting for approval' : `Approved by ${s.po.approvedBy}`],
    ['Initiation', s.startDate, s.day >= 1 ? `Day ${Math.min(s.day, s.plan.days)} of ${s.plan.days}` : away(left(s.startDate))],
    ['Handover', at.handover, note('handover')],
    ['Launch', at.launch, note('launch')],
  ];
  return (
    <ol className="fo-miles">{items.map(([label, date, note]) => {
      const done = left(date) <= 0;
      return (
        <li key={label} className={done ? 'done' : undefined}>
          <span className="fo-dot" aria-hidden="true">{done && <Icon name="check" size={11} stroke={3} />}</span>
          <span className="vp-small">{label}</span><b className="vp-num">{fmtDate(date, true)}</b>
          <span className="vp-small vp-muted">{note}{label === 'Initiation' && onChangeStart && <> <button type="button" className="fo-link" onClick={onChangeStart}>Change</button></>}</span>
        </li>);
    })}</ol>
  );
}

// One segment per stage, as wide as the stage is worth. Each fills with its own
// share, so a payment over stage 1's limit never looks like money for stage 2.
function Track({ stages, fill }) {
  return stages.map((st) => {
    const [share, over] = fill(st);
    return <span key={st.id} className="fo-seg" style={{ width: `${st.limit}%` }}><i className={over ? 'over' : undefined} style={{ width: `${Math.min(1, share) * 100}%` }} /></span>;
  });
}

function Standing({ s }) {
  const { stages } = s.plan;
  const over = s.released.filter((p) => p.over);
  return (
    <section className="vp-card fo-standing" aria-label="Progress and payments so far">
      <div className="fo-scale">
        <div className="fo-nums vp-small vp-muted vp-num" aria-hidden="true">{stages.map((st) => <span key={st.id} style={{ width: `${st.limit}%` }}>{st.id}</span>)}</div>
        <span className="fo-l1">Progress</span>
        <div className="fo-track fo-t1" aria-hidden="true"><Track stages={stages} fill={(st) => [(s.progress[st.id] || 0) / st.limit]} />{s.day >= 1 && <em style={{ left: `${s.planned}%` }} />}</div>
        <b className="vp-num fo-v1">{Math.round(s.actual)}%</b>
        <span className="fo-l2">Paid</span>
        <div className="fo-track fo-t2 money" aria-hidden="true"><Track stages={stages} fill={(st) => {
          const p = s.released.find((x) => x.stage.id === st.id);
          return p ? [p.amount / p.limitAmount, p.over] : [0];
        }} /></div>
        <b className="vp-num fo-v2">{pct((s.paid / s.budget) * 100)}</b>
        <span className="fo-scale-note vp-small vp-muted">Stages 1 to {stages.length}, each as wide as its share of the project. {s.day >= 1 ? `The upright line is the baseline for today, ${Math.round(s.planned)}%.` : 'Work has not started.'}
          {over.map((p) => <span key={p.stage.id} className="vp-late fo-block">Stage {p.stage.id} was paid {inr(p.overBy)} over its limit.</span>)}</span>
      </div>
      <dl className="fo-facts">
        <div><dt>Project budget</dt><dd>{inr(s.budget)}</dd></div>
        <div><dt>Paid to vendor</dt><dd>{inr(s.paid)}</dd></div>
        <div><dt>Left to pay</dt><dd>{inr(s.budget - s.paid)}</dd></div>
      </dl>
    </section>
  );
}

// What the supervisor is asked to approve: the budget, who does which stage, when, and up to how much.
function PoSummary({ s }) {
  const { end } = s.plan.stages.at(-1);
  return (
    <section className="vp-card" aria-label="What this PO covers">
      <dl className="fo-facts">
        <div><dt>Project budget</dt><dd>{inr(s.budget)}</dd></div>
        <div><dt>{s.vendorNames.length > 1 ? 'Vendors' : 'Vendor'}</dt><dd>{s.vendorNames.join(', ')}</dd></div>
        <div><dt>Time for the work</dt><dd>{plural(s.plan.days, 'day')}, {SITE_TYPE[s.siteType].toLowerCase()}</dd></div>
      </dl>
      <ol className="fo-flow">{s.plan.stages.map((st) => (
        <li key={st.id} className="fo-step"><b>{st.id}. {st.name}</b><span className="fo-step-status">{fmtDate(st.start)} to {fmtDate(st.end)}</span>
          <span className="fo-step-cost vp-num">Pays up to <b>{lakh((s.budget * st.limit) / 100)}</b></span>
          {s.vendorNames.length > 1 && <span className="vp-muted">{s.vendors[st.id]}</span>}</li>))}</ol>
      <p className="vp-small vp-muted">Daily reports and payments open once the PO is approved. Each stage can be paid up to its share of the progress.{end > s.plan.launch && ` The launch takes ${plural(daysBetween(s.plan.launch, end) + 1, 'day')}, so the last stage ends on ${fmtDate(end)}.`}</p>
    </section>
  );
}

function Inform({ s, stage, vendor, amount, pay, onClose, onSend }) {
  const [note, setNote] = React.useState('');
  return (
    <Dialog title="Inform the business admin" onClose={onClose}>
      <form className="vp-stack" onSubmit={(e) => { e.preventDefault(); onSend(note.trim()); }}>
        <p>They get a notification with these details and a link to {s.name}, and close it once read. You do not need their approval. {s.payments[stage.id]?.releasedOn ? 'The payment stays as released.' : 'Nothing is paid until you release it.'}</p>
        <dl className="vp-kv">
          <dt>Vendor</dt><dd>{vendor}</dd>
          <dt>Stage</dt><dd>{stage.id}. {stage.name}</dd>
          <dt>Payment</dt><dd>{inr(amount)}, {pct(pay.pct)} of the budget</dd>
          <dt>Stage limit</dt><dd>{inr(pay.limitAmount)}, {stage.limit}%</dd>
          <dt>Over by</dt><dd className="vp-late">{inr(pay.overBy)}</dd>
        </dl>
        <label className="vp-field" htmlFor="fo-why">Reason (optional)
          <textarea id="fo-why" className="vp-input" maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} /></label>
        <div><button type="submit" className="vp-btn primary">Inform business admin</button></div>
      </form>
    </Dialog>
  );
}

function SendBack({ s, onClose, onSend }) {
  const [reason, setReason] = React.useState('');
  return (
    <Dialog title="Send the PO back" onClose={onClose}>
      <form className="vp-stack" onSubmit={(e) => { e.preventDefault(); onSend(reason.trim()); }}>
        <p>{s.name} goes back to the sites ready for a PO, with your reason beside it.</p>
        <label className="vp-field" htmlFor="fo-back">Reason
          <textarea id="fo-back" className="vp-input" required maxLength={500} value={reason} onChange={(e) => setReason(e.target.value)} /></label>
        <div><button type="submit" className="vp-btn primary" disabled={!reason.trim()}>Send back</button></div>
      </form>
    </Dialog>
  );
}

function PaymentForm({ s, stage, locked, update }) {
  const saved = s.payments[stage.id];
  const vendor = s.vendors[stage.id];
  const [editing, setEditing] = React.useState(!saved?.releasedOn);
  const [amount, setAmount] = React.useState(saved?.amount ? String(saved.amount) : '');
  const [asking, setAsking] = React.useState(false);
  const n = Number(amount) || 0;
  const pay = payment(editing ? n : saved.amount, s.budget, stage.limit);
  const told = saved?.informed && saved.informed.amount === (editing ? n : saved.amount) ? saved.informed : null;
  const notice = told && s.notices.find((x) => x.id === `pay-${stage.id}-${told.amount}`);
  const save = (fields, text, more) => update((x) => ({ ...more?.(x), payments: { ...x.payments, [stage.id]: { ...x.payments[stage.id], ...fields } } }), text);
  const release = (e) => {
    e.preventDefault();
    if (!n || isTooSmall(n)) return;
    save({ amount: n, releasedOn: s.today, by: s.me }, saved?.releasedOn
      ? `Stage ${stage.id} payment changed from ${inr(saved.amount)} to ${inr(n)}` : `Stage ${stage.id} payment of ${inr(n)} released`);
    setEditing(false);
  };
  const inform = (note) => {
    // A payment already released keeps its amount until the new one is released.
    save({ ...(saved?.releasedOn ? {} : { amount: n }), informed: { amount: editing ? n : saved.amount, on: s.today, by: s.me, note } },
      `Business admin informed: stage ${stage.id} payment is ${inr(pay.overBy)} over its limit`,
      (x) => { const of = editing ? n : saved.amount; const id = `pay-${stage.id}-${of}`; return { notices: [{ id, on: s.today, by: s.me,
        text: overText(stage.id, of, vendor, pay.overBy, note) }, ...x.notices.filter((y) => y.id !== id)] }; });
    setAsking(false);
  };
  // The dialog has its own form, so it stays outside this one: nested, its submit
  // would release the payment too.
  return (<>
    <form onSubmit={release}><fieldset className="fo-field" disabled={locked}>
      <legend>Payment to {vendor}</legend>
      {editing ? (
        <div className={`fo-money zm-money-frame${pay.over ? ' over' : ''}`}><span aria-hidden="true">₹</span>
          <MoneyInput framed placeholder="Full amount in rupees" aria-label={`Payment for ${stage.name} in rupees`} aria-describedby={`fo-pay-${stage.id}`} value={amount} onChange={(e) => setAmount(e.target.value)} /></div>
      ) : <p className="fo-paid"><b className="vp-num">{inr(saved.amount)}</b> <span className="vp-muted">released {fmtDate(saved.releasedOn, true)}</span></p>}
      <div id={`fo-pay-${stage.id}`} role="status" className="vp-small">
        {n || !editing ? (<>
          <b className="vp-num">{editing && `${inr(n)} is `}{pct(pay.pct)} of the project budget.</b>{' '}
          {pay.over ? <span className="vp-late">{inr(pay.overBy)} over this stage&#39;s limit of {inr(pay.limitAmount)} ({stage.limit}%).</span>
            : <span className="vp-muted">The limit is {stage.limit}%, {inr(pay.limitAmount)}.</span>}
        </>) : <span className="vp-muted">Planned {inr((s.budget * stage.planned) / 100)}, {stage.planned}% of the project budget. The limit is {inr(pay.limitAmount)}, {stage.limit}%.</span>}
      </div>
      {editing && pay.over && !told && <p className="vp-small vp-muted">You can still release it. Inform the business admin so they know why.</p>}
      {told && <div className="vp-note warn">Business admin informed on {fmtDate(told.on, true)}.{told.note && ` “${told.note}”`} {notice?.closedOn ? `They read and closed it on ${fmtDate(notice.closedOn, true)}.` : 'They have not closed it yet.'}</div>}
      <div className="vp-row">
        {pay.over && !told && !isTooSmall(n) && <button type="button" className="vp-btn primary" onClick={() => setAsking(true)}>Inform business admin</button>}
        {editing && <button type="submit" className={`vp-btn${pay.over && !told ? '' : ' primary'}`} disabled={!n || isTooSmall(n)}>Release {n ? inr(n) : 'payment'}</button>}
        {!editing && <button type="button" className="vp-btn" onClick={() => setEditing(true)}>Change amount</button>}
        {editing && saved?.releasedOn && <button type="button" className="vp-btn" onClick={() => { setAmount(String(saved.amount)); setEditing(false); }}>Cancel</button>}
      </div>
    </fieldset></form>
    {asking && <Inform s={s} stage={stage} vendor={vendor} amount={editing ? n : saved.amount} pay={pay} onClose={() => setAsking(false)} onSend={inform} />}
  </>);
}

export function stageState(s, stage) {
  if (stage.done) return ['fo-ok', 'Complete'];
  const finished = `${stage.tasks.filter((t) => t.doneOn).length} of ${stage.tasks.length} activities finished`;
  const wait = daysBetween(s.today, stage.start);
  if (wait > 0) return ['vp-muted', `Starts in ${plural(wait, 'day')}`];
  const late = daysBetween(stage.end, s.today);
  return late > 0 ? ['vp-late', `${plural(late, 'day')} past its end date`] : ['vp-muted', finished];
}

function Stage({ s, stage, vendors, open, onToggle, locked, update, onReport }) {
  const progress = s.progress[stage.id] || 0;
  const paid = s.payments[stage.id];
  const pay = paid?.releasedOn ? payment(paid.amount, s.budget, stage.limit) : null;
  const [tone, text] = stageState(s, stage);
  return (
    <li id={`fo-stage-${stage.id}`} className={open ? 'fo-stage open' : 'fo-stage'}>
      <div className="fo-stage-head">
        <div className="fo-stage-name"><h3><button type="button" className="vp-srow-open" aria-expanded={open} aria-controls={`fo-body-${stage.id}`} onClick={onToggle}>{stage.id}. {stage.name}</button></h3>
          <span className={`vp-small ${tone}`}>{text}</span><span className="vp-small vp-muted">{s.vendors[stage.id]}</span></div>
        <div className="fo-cell"><span className="fo-cell-label">Dates</span><span className="vp-num">{fmtDate(stage.start)} to {fmtDate(stage.end)}</span>
          <span className="vp-small vp-muted">{plural(stage.days, 'day')}{(stage.start !== stage.base.start || stage.end !== stage.base.end) && `. Baseline ${fmtDate(stage.base.start)} to ${fmtDate(stage.base.end)}`}</span></div>
        <div className="fo-cell"><span className="fo-cell-label">Progress</span><span className="vp-num"><b>{progress}</b> <span className="vp-muted">of {stage.limit}%</span></span>
          <span className="vp-small vp-muted vp-num">{Math.round((progress / stage.limit) * 100)}% of the stage</span>
          <span className="vp-bar" aria-hidden="true"><i style={{ width: `${(progress / stage.limit) * 100}%` }} /></span></div>
        <div className="fo-cell"><span className="fo-cell-label">Payment</span>{pay
          ? <><span className="vp-num"><b>{inr(paid.amount)}</b> <span className="vp-muted">{pct(pay.pct)}</span></span>
            <span className={`vp-small ${pay.over ? 'vp-late' : 'vp-muted'}`}>{pay.over ? `Over the ${stage.limit}% limit` : `Within the ${stage.limit}% limit`}</span></>
          : <><span className="vp-muted">Not paid</span><span className="vp-small vp-muted">Limit {lakh((s.budget * stage.limit) / 100)}</span></>}</div>
        <span className="fo-chev" aria-hidden="true"><Icon name="chevronDown" size={16} stroke={2} /></span>
      </div>
      {open && (
        <div id={`fo-body-${stage.id}`} className="fo-stage-body">
          <div className="fo-table fo-work">
            <div className="fo-work-row fo-head" aria-hidden="true"><span>Activity</span><span>Baseline</span><span>Now</span><span>Status</span></div>
            <ul aria-label={`Activities of ${stage.name}`}>{stage.tasks.map((t) => (
              <li key={t.id} className="fo-work-row"><ActivityCells t={t} today={s.today}><Comments s={s} id={t.id} /></ActivityCells></li>))}</ul></div>
          {s.running && !stage.done && stage.start <= s.today && <p className="vp-small vp-muted">Progress and dates come from the <button type="button" className="fo-link" onClick={onReport}>daily report</button>.</p>}
          <div className="fo-pay">
            <label className="vp-field" htmlFor={`fo-vendor-${stage.id}`}>Vendor for this stage
              <select id={`fo-vendor-${stage.id}`} className="vp-input" disabled={locked || stage.done || Boolean(paid?.releasedOn)} value={s.vendors[stage.id]}
                onChange={(e) => { const v = e.target.value; update((x) => ({ vendors: { ...x.vendors, [stage.id]: v } }), `Stage ${stage.id} vendor changed from ${s.vendors[stage.id]} to ${v}`); }}>
                {[...new Set([s.vendors[stage.id], ...vendors])].map((v) => <option key={v}>{v}</option>)}</select>
              {paid?.releasedOn && <span className="vp-small vp-muted">It cannot change once the stage is paid.</span>}</label>
            <PaymentForm s={s} stage={stage} locked={locked} update={update} /></div>
        </div>)}
    </li>
  );
}

function Checklist({ s, canEdit, update, onStage }) {
  const [owner, setOwner] = React.useState('all');
  const [show, setShow] = React.useState('todo');
  // Items ticked just now stay in "To do" until the filter changes, so a wrong
  // tick can be undone where it happened.
  const [recent, setRecent] = React.useState([]);
  const mine = (i) => owner === 'all' || i.owners.includes(owner);
  const isDone = (i) => Boolean(s.checks[i.id]);
  const visible = (i) => mine(i) && (show === 'all' || (show === 'done' ? isDone(i) : !isDone(i) || recent.includes(i.id)));
  const count = (fn) => s.template.checklist.flatMap((g) => g.items).filter(fn).length;
  const pick = (set, v) => { set(v); setRecent([]); };
  const toggle = (i) => {
    const on = !isDone(i);
    setRecent((r) => [...r, i.id]);
    update((x) => {
      const checks = { ...x.checks };
      if (on) checks[i.id] = { by: s.me, on: s.today }; else delete checks[i.id];
      return { checks };
    }, `Checklist ${i.id} ${on ? 'done' : 'reopened'}: ${i.label}`);
  };
  const Chip = ({ on, set, v, children }) => <button type="button" className="vp-chip" aria-pressed={on === v} onClick={() => pick(set, v)}>{children}</button>;
  const groups = s.template.checklist.map((g) => ({ ...g, rows: g.items.filter(visible) })).filter((g) => g.rows.length);
  return (
    <div className="vp-stack">
      <div className="vp-row vp-between">
        <div className="vp-chips" role="group" aria-label="Whose items">
          {[['all', 'Everyone'], ['Projects', 'Projects'], ['NSO', 'NSO']].map(([v, l]) => <Chip key={v} on={owner} set={setOwner} v={v}>{l}</Chip>)}</div>
        <div className="vp-chips" role="group" aria-label="Which items">
          <Chip on={show} set={setShow} v="todo">To do {count((i) => mine(i) && !isDone(i))}</Chip>
          <Chip on={show} set={setShow} v="done">Done {count((i) => mine(i) && isDone(i))}</Chip>
          <Chip on={show} set={setShow} v="all">All {count(mine)}</Chip></div>
      </div>
      {canEdit && <p className="vp-small vp-muted">You can tick both teams&#39; items here.</p>}
      {groups.map((g) => (
        <section key={g.title}><div className="vp-row vp-between fo-group"><h3>{g.title}</h3><span className="vp-small vp-muted" aria-hidden="true">Owner</span></div>
          <ul className="fo-checks">{g.rows.map((i) => (
            <li key={i.id} className={isDone(i) ? 'done' : undefined}>
              <label><input type="checkbox" checked={isDone(i)} disabled={!canEdit} onChange={() => toggle(i)} /><span className="vp-num vp-muted">{i.id}</span>
                <span>{i.label}<span className="vp-small vp-muted">{[i.withWhom && `Coordinate with ${i.withWhom}`, isDone(i) && `Done ${fmtDate(s.checks[i.id].on)} by ${s.checks[i.id].by}`].filter(Boolean).join('. ')}</span></span></label>
              {i.stage && <button type="button" className="fo-link vp-small" onClick={() => onStage(i.stage)}>See stage {i.stage} payment</button>}
              <span className="fo-owner vp-small"><span className="fo-cell-label">Owner: </span>{i.owners.join(' and ')}</span>
            </li>))}</ul></section>))}
      {!groups.length && <p className="vp-muted">{show === 'todo' ? 'Nothing left to do here.' : 'Nothing ticked yet.'}</p>}
      <p className="vp-small vp-muted fo-flush">Launch is on {fmtDate(s.plan.launch, true)}.</p>
    </div>
  );
}

const TABS = [['report', 'Daily report'], ['stages', 'Stages and payments'], ['checklist', 'Checklist'], ['history', 'History']];

export default function FitoutSite({ s, vendors, canEdit, tab, onTab, onBack, update }) {
  const current = (s.plan.stages.find((st) => !st.done) || s.plan.stages.at(-1)).id;
  const pending = s.po.status === 'pending';
  const [open, setOpen] = React.useState(pending ? [] : [current]);
  const [moving, setMoving] = React.useState(false);
  const [returning, setReturning] = React.useState(false);
  const heading = React.useRef(null);
  React.useEffect(() => { heading.current?.focus({ preventScroll: true }); heading.current?.scrollIntoView?.({ block: 'center' }); }, []);
  const toStage = (id) => {
    setOpen([id]); onTab('stages');
    requestAnimationFrame(() => document.getElementById(`fo-stage-${id}`)?.scrollIntoView({ block: 'center' }));
  };
  // Moving the initiation date after work has started would move days already on record.
  const started = s.reports.length > 0;
  return (
    <div className="vp-stack">
      <div className="fo-title">
        <button type="button" className="fo-link fo-back" onClick={onBack}><Icon name="arrow" size={14} stroke={2} style={{ transform: 'rotate(180deg)' }} /> All sites</button>
        <div className="vp-row"><h1 className="vp-h1" ref={heading} tabIndex={-1}>{s.name}</h1><span className={`vp-pill ${s.status[0]}`}>{s.status[1]}</span>
          {s.overBy > 0 && <span className="vp-pill bad">Paid {lakh(s.overBy)} over limit</span>}</div>
        <p className="vp-muted fo-flush">{[s.caCode, s.city, SITE_TYPE[s.siteType], s.brand, `Template version ${s.template.version}`].join(' · ')} · {s.vendorNames.length > 1 ? 'Vendors' : 'Vendor'} <b>{s.vendorNames.join(', ')}</b></p>
      </div>
      {pending && (
        <div className="vp-note warn vp-row vp-between"><span><b>This PO is waiting for {canEdit ? 'your approval' : 'the project supervisor'}:</b> {lakh(s.budget)} for {s.vendorNames.join(' and ')}. {s.po.issuedBy} sent it on {fmtDate(s.po.issuedOn, true)}.</span>
          {canEdit && <span className="vp-row"><button type="button" className="vp-btn" onClick={() => setReturning(true)}>Send back</button>
            <button type="button" className="vp-btn primary" onClick={() => { setOpen([current]); update((x) => ({ po: { ...x.po, status: 'active', approvedOn: s.today, approvedBy: s.me } }), 'PO approved'); }}>Approve PO</button></span>}</div>)}
      {s.overdue.length > 0 && tab !== 'report' && (
        <div className="vp-note bad vp-row vp-between"><span><b>{plural(s.overdue.length, 'activity is', 'activities are')} past the end date.</b> Report the work finished, or add the days it needs.</span>
          <button type="button" className="vp-btn sm" onClick={() => onTab('report')}>Open the daily report</button></div>)}
      <Milestones s={s} onChangeStart={canEdit && !started ? () => setMoving(true) : undefined} />
      {pending ? <PoSummary s={s} /> : <Standing s={s} />}
      <div className="vp-tabs" role="tablist" aria-label="Site details">{TABS.map(([k, l]) => (
        <button key={k} type="button" role="tab" id={`fo-tab-${k}`} aria-controls="fo-panel" aria-selected={tab === k} onClick={() => onTab(k)}>
          {l}{k === 'checklist' && <span className="vp-muted vp-num"> {Object.keys(s.checks).length} of {s.template.checklist.flatMap((g) => g.items).length}</span>}</button>))}</div>
      <div id="fo-panel" role="tabpanel" aria-labelledby={`fo-tab-${tab}`}>
        {tab === 'report' && <DailyReport s={s} canEdit={canEdit} update={update} />}
        {tab === 'stages' && <div className="vp-row vp-between fo-net">{s.lost + s.saved > 0 ? (
          <p>Steps have lost <b className="vp-late">{plural(s.lost, 'day')}</b> and saved <b className="fo-ok">{plural(s.saved, 'day')}</b> so far. Against the baseline launch of {fmtDate(s.plan.base.launch, true)}, the site is <b>{lateText(s.late)}</b>.</p>) : <span />}
          <button type="button" className="fo-link" onClick={() => setOpen(open.length ? [] : s.plan.stages.map((st) => st.id))}>{open.length ? 'Close all stages' : 'Open all stages'}</button></div>}
        {tab === 'stages' && (
          <div className="fo-table"><div className="fo-stage-head fo-head" aria-hidden="true"><span>Stage</span><span>Dates</span><span>Progress</span><span>Payment</span><span /></div>
            <ol>{s.plan.stages.map((st) => (
              <Stage key={st.id} s={s} stage={st} vendors={vendors} open={open.includes(st.id)} locked={pending || !canEdit} update={update} onReport={() => onTab('report')}
                onToggle={() => setOpen((o) => (o.includes(st.id) ? o.filter((x) => x !== st.id) : [...o, st.id]))} />))}</ol></div>)}
        {tab === 'checklist' && <Checklist s={s} canEdit={canEdit} update={update} onStage={toStage} />}
        {tab === 'history' && (s.log.length
          ? <ul className="fo-log">{s.log.map((l, i) => <li key={`${l.on}-${s.log.length - i}`}><span className="vp-num vp-muted">{fmtDate(l.on, true)}</span><span>{l.text}<span className="vp-small vp-muted">{l.by}</span></span></li>)}</ul>
          : <p className="vp-muted">Nothing recorded yet.</p>)}
      </div>
      {returning && <SendBack s={s} onClose={() => setReturning(false)} onSend={(reason) => { onBack(); update(() => ({ po: null, sentBack: { by: s.me, on: s.today, reason } }), `PO sent back: ${reason}`); }} />}
      {moving && <ChangeStart s={s} onClose={() => setMoving(false)} onSave={(date) => { update(() => ({ startDate: date }), `Initiation date moved from ${fmtDate(s.startDate, true)} to ${fmtDate(date, true)}`); setMoving(false); }} />}
    </div>
  );
}
