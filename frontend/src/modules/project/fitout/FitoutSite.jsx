// skipcq: JS-0833
// One site with a vendor: its dates, where the money stands, the five stages
// with progress and payment, the checklist (Projects' and NSO's items) and what
// changed. `s` is derived in FitoutTab; `update(patch, text)` saves a change.
import React from 'react';
import Icon from '../../shared/primitives/Icon.jsx';
import MoneyInput, { isTooSmall } from '../../shared/primitives/MoneyInput.jsx';
import { Dialog } from '../../vendor-portal/FitoutParts.jsx';
import { fmtDate, inr, lakh } from '../../vendor-portal/format.js';
import { CHECKLIST, CHECKLIST_ITEMS } from './checklist.js';
import { daysBetween, payment, schedule, SITE_TYPE } from './plan.js';

const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
const pct = (n) => `${Number(n).toFixed(1).replace(/\.0$/, '')}%`;
const away = (n) => (n === 0 ? 'Today' : n > 0 ? `In ${plural(n, 'day')}` : `${plural(-n, 'day')} ago`);

function ChangeStart({ s, onClose, onSave }) {
  const [date, setDate] = React.useState(s.startDate);
  const next = date ? schedule(s.siteType, date) : null;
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
  const items = [
    ['GFC approved', s.gfcOn, away(left(s.gfcOn))],
    ['PO issued', s.po.issuedOn, s.po.status === 'pending' ? 'Waiting for approval' : `By ${s.po.issuedBy}`],
    ['Initiation', s.startDate, s.day >= 1 ? `Day ${Math.min(s.day, s.plan.days)} of ${s.plan.days}` : away(left(s.startDate))],
    ['Handover', s.plan.handover, away(left(s.plan.handover))],
    ['Launch', s.plan.launch, away(left(s.plan.launch))],
  ];
  return (
    <ol className="fo-miles">{items.map(([label, date, note]) => {
      const done = left(date) <= 0 && !(label === 'PO issued' && s.po.status === 'pending');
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
        <span className="fo-scale-note vp-small vp-muted">Stages 1 to 5, each as wide as its share of the project. {s.day >= 1 ? `The upright line is today’s plan, ${Math.round(s.planned)}%.` : 'Work has not started.'}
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

function ProgressForm({ s, stage, saved, locked, onSave }) {
  const [draft, setDraft] = React.useState(String(saved));
  const [done, setDone] = React.useState(false);
  const planned = Math.max(0, Math.min(stage.limit, Math.round(((s.day - stage.startDay + 1) / stage.days) * stage.limit)));
  const value = Math.max(0, Math.min(stage.limit, Math.round(Number(draft) || 0)));
  const change = (e) => { setDone(false); setDraft(e.target.value); };
  // Dragging or typing saves once, when the person lets go or leaves the box.
  const commit = () => { setDraft(String(value)); if (value !== saved) { onSave(value); setDone(true); } };
  return (
    <fieldset className="fo-field" disabled={locked}>
      <legend>Progress</legend>
      <div className="fo-slide">
        <input type="range" min="0" max={stage.limit} value={value} aria-label={`Progress of ${stage.name}, up to ${stage.limit}%`}
          onChange={change} onPointerUp={commit} onBlur={commit} />
        <label className="fo-unit"><input type="number" inputMode="numeric" min="0" max={stage.limit} className="vp-input vp-num" aria-label={`Progress percent of ${stage.name}`}
          value={draft} onChange={change} onBlur={commit} onKeyDown={(e) => { if (e.key === 'Enter') commit(); }} /><span>of {stage.limit}%</span></label>
      </div>
      <p className="vp-small vp-muted" role="status">{done && <span className="fo-ok">Saved. </span>}{Math.round((value / stage.limit) * 100)}% of this stage is done. The plan for today is {planned} of {stage.limit}%.</p>
    </fieldset>
  );
}

function Inform({ s, stage, amount, pay, onClose, onSend }) {
  const [note, setNote] = React.useState('');
  return (
    <Dialog title="Inform the business admin" onClose={onClose}>
      <form className="vp-stack" onSubmit={(e) => { e.preventDefault(); onSend(note.trim()); }}>
        <p>They get these details with a link to {s.name}. {s.payments[stage.id]?.releasedOn ? 'The payment stays as released.' : 'Nothing is paid until you release it.'}</p>
        <dl className="vp-kv">
          <dt>Vendor</dt><dd>{s.po.vendor}</dd>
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

function PaymentForm({ s, stage, locked, update }) {
  const saved = s.payments[stage.id];
  const [editing, setEditing] = React.useState(!saved?.releasedOn);
  const [amount, setAmount] = React.useState(saved?.amount ? String(saved.amount) : '');
  const [asking, setAsking] = React.useState(false);
  const n = Number(amount) || 0;
  const pay = payment(editing ? n : saved.amount, s.budget, stage.limit);
  const told = saved?.informed && saved.informed.amount === (editing ? n : saved.amount) ? saved.informed : null;
  const save = (fields, text) => update((x) => ({ payments: { ...x.payments, [stage.id]: { ...x.payments[stage.id], ...fields } } }), text);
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
      `Business admin informed: stage ${stage.id} payment is ${inr(pay.overBy)} over its limit`);
    setAsking(false);
  };
  // The dialog has its own form, so it stays outside this one: nested, its submit
  // would release the payment too.
  return (<>
    <form onSubmit={release}><fieldset className="fo-field" disabled={locked}>
      <legend>Payment to {s.po.vendor}</legend>
      {editing ? (
        <div className={`fo-money zm-money-frame${pay.over ? ' over' : ''}`}><span aria-hidden="true">₹</span>
          <MoneyInput framed placeholder="Full amount in rupees" aria-label={`Payment for ${stage.name} in rupees`} aria-describedby={`fo-pay-${stage.id}`} value={amount} onChange={(e) => setAmount(e.target.value)} /></div>
      ) : <p className="fo-paid"><b className="vp-num">{inr(saved.amount)}</b> <span className="vp-muted">released {fmtDate(saved.releasedOn, true)}</span></p>}
      <div id={`fo-pay-${stage.id}`} role="status" className="vp-small">
        {n || !editing ? (<>
          <b className="vp-num">{editing && `${inr(n)} is `}{pct(pay.pct)} of the project budget.</b>{' '}
          {pay.over ? <span className="vp-late">{inr(pay.overBy)} over this stage&#39;s limit of {inr(pay.limitAmount)} ({stage.limit}%).</span>
            : <span className="vp-muted">The limit is {stage.limit}%, {inr(pay.limitAmount)}.</span>}
        </>) : <span className="vp-muted">Up to {inr(pay.limitAmount)}, {stage.limit}% of the project budget.</span>}
      </div>
      {editing && pay.over && !told && <p className="vp-small vp-muted">You can still release it. Inform the business admin so they know why.</p>}
      {told && <div className="vp-note warn">Business admin informed on {fmtDate(told.on, true)}.{told.note && ` “${told.note}”`}</div>}
      <div className="vp-row">
        {pay.over && !told && !isTooSmall(n) && <button type="button" className="vp-btn primary" onClick={() => setAsking(true)}>Inform business admin</button>}
        {editing && <button type="submit" className={`vp-btn${pay.over && !told ? '' : ' primary'}`} disabled={!n || isTooSmall(n)}>Release {n ? inr(n) : 'payment'}</button>}
        {!editing && <button type="button" className="vp-btn" onClick={() => setEditing(true)}>Change amount</button>}
        {editing && saved?.releasedOn && <button type="button" className="vp-btn" onClick={() => { setAmount(String(saved.amount)); setEditing(false); }}>Cancel</button>}
      </div>
    </fieldset></form>
    {asking && <Inform s={s} stage={stage} amount={editing ? n : saved.amount} pay={pay} onClose={() => setAsking(false)} onSend={inform} />}
  </>);
}

function stageState(s, stage, progress) {
  if (progress >= stage.limit) return ['fo-ok', 'Complete'];
  const wait = daysBetween(s.today, stage.start);
  if (wait > 0) return ['vp-muted', `Starts in ${plural(wait, 'day')}`];
  const late = daysBetween(stage.end, s.today);
  return late > 0 ? ['vp-late', `${plural(late, 'day')} past its end date`] : ['vp-muted', `Day ${1 - wait} of ${stage.days}`];
}

function Stage({ s, stage, open, onToggle, locked, update }) {
  const progress = s.progress[stage.id] || 0;
  const paid = s.payments[stage.id];
  const pay = paid?.releasedOn ? payment(paid.amount, s.budget, stage.limit) : null;
  const [tone, text] = stageState(s, stage, progress);
  return (
    <li id={`fo-stage-${stage.id}`} className={open ? 'fo-stage open' : 'fo-stage'}>
      <div className="fo-stage-head">
        <div className="fo-stage-name"><h3><button type="button" className="vp-srow-open" aria-expanded={open} aria-controls={`fo-body-${stage.id}`} onClick={onToggle}>{stage.id}. {stage.name}</button></h3>
          <span className={`vp-small ${tone}`}>{text}</span></div>
        <div className="fo-cell"><span className="fo-cell-label">Dates</span><span className="vp-num">{fmtDate(stage.start)} to {fmtDate(stage.end)}</span><span className="vp-small vp-muted">{plural(stage.days, 'day')}</span></div>
        <div className="fo-cell"><span className="fo-cell-label">Progress</span><span className="vp-num"><b>{progress}</b> <span className="vp-muted">of {stage.limit}%</span></span>
          <span className="vp-small vp-muted vp-num">{Math.round((progress / stage.limit) * 100)}% of the stage</span>
          <span className="vp-bar" aria-hidden="true"><i style={{ width: `${(progress / stage.limit) * 100}%` }} /></span></div>
        <div className="fo-cell"><span className="fo-cell-label">Payment</span>{pay
          ? <><span className="vp-num"><b>{inr(paid.amount)}</b> <span className="vp-muted">{pct(pay.pct)}</span></span>
            <span className={`vp-small ${pay.over ? 'vp-late' : 'vp-muted'}`}>{pay.over ? `Over the ${stage.limit}% limit` : `Within the ${stage.limit}% limit`}</span></>
          : <><span className="vp-muted">Not released</span><span className="vp-small vp-muted">Limit {lakh((s.budget * stage.limit) / 100)}</span></>}</div>
        <span className="fo-chev" aria-hidden="true"><Icon name="chevronDown" size={16} stroke={2} /></span>
      </div>
      {open && (
        <div id={`fo-body-${stage.id}`} className="fo-stage-body">
          <div className="fo-forms">
            <ProgressForm s={s} stage={stage} saved={progress} locked={locked}
              onSave={(v) => update((x) => ({ progress: { ...x.progress, [stage.id]: v } }), `${stage.name} set to ${v}% of ${stage.limit}%`)} />
            <PaymentForm s={s} stage={stage} locked={locked} update={update} />
          </div>
          <table className="fo-tasks"><caption>Work in this stage</caption>
            <tbody>{stage.tasks.map((t) => (
              <tr key={t.id}><td className="vp-num vp-muted">{t.id}</td><td>{t.name}<span className="vp-small vp-muted">{t.boq}</span></td>
                <td className="vp-num fo-right fo-nowrap">{t.days ? <>{t.start === t.end ? fmtDate(t.start) : `${fmtDate(t.start)} to ${fmtDate(t.end)}`}<span className="vp-small vp-muted">{plural(t.days, 'day')}</span></>
                  : <span className="vp-small vp-muted">Alongside</span>}</td></tr>))}</tbody></table>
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
  const count = (fn) => CHECKLIST_ITEMS.filter(fn).length;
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
  const groups = CHECKLIST.map((g) => ({ ...g, rows: g.items.filter(visible) })).filter((g) => g.rows.length);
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
                <span>{i.label}<span className="vp-small vp-muted">Coordinate with {i.withWhom}{isDone(i) && `. Done ${fmtDate(s.checks[i.id].on)} by ${s.checks[i.id].by}`}</span></span></label>
              {i.stage && <button type="button" className="fo-link vp-small" onClick={() => onStage(i.stage)}>See stage {i.stage} payment</button>}
              <span className="fo-owner vp-small"><span className="fo-cell-label">Owner: </span>{i.owners.join(' and ')}</span>
            </li>))}</ul></section>))}
      {!groups.length && <p className="vp-muted">{show === 'todo' ? 'Nothing left to do here.' : 'Nothing ticked yet.'}</p>}
      <p className="vp-small vp-muted fo-flush">Launch is on {fmtDate(s.plan.launch, true)}.</p>
    </div>
  );
}

const TABS = [['stages', 'Stages and payments'], ['checklist', 'Checklist'], ['activity', 'Activity']];

export default function FitoutSite({ s, canEdit, tab, onTab, onBack, update }) {
  const current = (s.plan.stages.find((st) => (s.progress[st.id] || 0) < st.limit) || s.plan.stages[4]).id;
  const [open, setOpen] = React.useState([current]);
  const [moving, setMoving] = React.useState(false);
  const heading = React.useRef(null);
  React.useEffect(() => { heading.current?.focus({ preventScroll: true }); heading.current?.scrollIntoView?.({ block: 'center' }); }, []);
  const pending = s.po.status === 'pending';
  const toStage = (id) => {
    setOpen([id]); onTab('stages');
    requestAnimationFrame(() => document.getElementById(`fo-stage-${id}`)?.scrollIntoView({ block: 'center' }));
  };
  const started = s.actual > 0;
  return (
    <div className="vp-stack">
      <div className="fo-title">
        <button type="button" className="fo-link fo-back" onClick={onBack}><Icon name="arrow" size={14} stroke={2} style={{ transform: 'rotate(180deg)' }} /> All sites</button>
        <div className="vp-row"><h1 className="vp-h1" ref={heading} tabIndex={-1}>{s.name}</h1><span className={`vp-pill ${s.status[0]}`}>{s.status[1]}</span>
          {s.overBy > 0 && <span className="vp-pill bad">Paid {lakh(s.overBy)} over limit</span>}</div>
        <p className="vp-muted fo-flush">{[s.caCode, s.city, SITE_TYPE[s.siteType], s.brand].join(' · ')} · Vendor <b>{s.po.vendor}</b></p>
      </div>
      {pending && (
        <div className="vp-note warn vp-row vp-between"><span><b>Waiting for the business admin&#39;s approval.</b> Progress and payments open once the PO is approved.</span>
          <button type="button" className="vp-btn sm" onClick={() => update((x) => ({ po: { ...x.po, status: 'active' } }), 'PO approved by the business admin')}>Sample: approve as business admin</button></div>)}
      <Milestones s={s} onChangeStart={canEdit && !started ? () => setMoving(true) : undefined} />
      <Standing s={s} />
      <div className="vp-tabs" role="tablist" aria-label="Site details">{TABS.map(([k, l]) => (
        <button key={k} type="button" role="tab" id={`fo-tab-${k}`} aria-controls="fo-panel" aria-selected={tab === k} onClick={() => onTab(k)}>
          {l}{k === 'checklist' && <span className="vp-muted vp-num"> {Object.keys(s.checks).length} of {CHECKLIST_ITEMS.length}</span>}</button>))}</div>
      <div id="fo-panel" role="tabpanel" aria-labelledby={`fo-tab-${tab}`}>
        {tab === 'stages' && (
          <div className="fo-table"><div className="fo-stage-head fo-head" aria-hidden="true"><span>Stage</span><span>Dates</span><span>Progress</span><span>Payment</span><span /></div>
            <ol>{s.plan.stages.map((st) => (
              <Stage key={st.id} s={s} stage={st} open={open.includes(st.id)} locked={pending || !canEdit} update={update}
                onToggle={() => setOpen((o) => (o.includes(st.id) ? o.filter((x) => x !== st.id) : [...o, st.id]))} />))}</ol></div>)}
        {tab === 'checklist' && <Checklist s={s} canEdit={canEdit} update={update} onStage={toStage} />}
        {tab === 'activity' && (s.log.length
          ? <ul className="fo-log">{s.log.map((l, i) => <li key={`${l.on}-${s.log.length - i}`}><span className="vp-num vp-muted">{fmtDate(l.on, true)}</span><span>{l.text}<span className="vp-small vp-muted">{l.by}</span></span></li>)}</ul>
          : <p className="vp-muted">Nothing recorded yet.</p>)}
      </div>
      {moving && <ChangeStart s={s} onClose={() => setMoving(false)} onSave={(date) => { update(() => ({ startDate: date }), `Initiation date moved from ${fmtDate(s.startDate, true)} to ${fmtDate(date, true)}`); setMoving(false); }} />}
    </div>
  );
}
