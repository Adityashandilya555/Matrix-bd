// skipcq: JS-0833
// One site under a vendor, the same page for everyone: what waits for you, the
// progress with its daily updates, the dates, and the stages with their payments.
// The executive the supervisor put on the site adds the daily update and asks for
// payments; the supervisor approves; the business admin releases payments. Daily
// updates, the checklist and the history open on request (`panel`, kept in the URL).
import React from 'react';
import Icon from '../../shared/primitives/Icon.jsx';
import { fmtDate } from '../../vendor-portal/format.js';
import { UpdatePopup, Updates } from './DailyReport.jsx';
import { history, plural, whole } from './plan.js';
import { approved, Dates, Latest, Lead, Money, place, Stages, Status, ToDo, useOpenStage, Vendors } from './SiteParts.jsx';
import { Drawer, StatusPill } from './ui.jsx';

// Work done against the plan, day by day. The range input on top of it is the
// pointer: it follows the mouse, a finger or the arrow keys.
function WorkChart({ s }) {
  const days = history(s);
  // With no update today, the chart still runs to today, so it agrees with the bars.
  if (s.running && days.at(-1).on < s.today) days.push({ ...days.at(-1), on: s.today, day: s.day, planned: s.planned });
  const [i, setI] = React.useState(days.length - 1);
  const last = Math.max(s.plan.base.days, days.at(-1).day);
  const x = (day) => (last > 1 ? ((day - 1) / (last - 1)) * 100 : 0);
  const line = days.map((d, k) => `${k ? 'L' : 'M'}${x(d.day)} ${100 - d.done}`).join('');
  // The plan runs straight within a stage, so its corners are the stage ends.
  let total = 0;
  const plan = `M0 100${s.plan.stages.map((st) => { total += st.limit; return `L${x(st.base.startDay + st.base.days - 1)} ${100 - total}`; }).join('')}`;
  const at = days[Math.min(i, days.length - 1)];
  const text = `${at.on === s.today ? 'Today' : fmtDate(at.on)}: ${whole(at.done)}% done, plan ${Math.round(at.planned)}%`;
  const follow = (e) => {
    const box = e.currentTarget.getBoundingClientRect();
    const day = 1 + ((e.clientX - box.left) / box.width) * (last - 1);
    setI(days.reduce((best, d, k) => (Math.abs(d.day - day) < Math.abs(days[best].day - day) ? k : best), 0));
  };
  return (
    <figure className="fo-chart">
      <figcaption><span className="fo-chart-key"><span className="done">Work done</span><span className="plan">Plan</span></span><output>{text}</output></figcaption>
      <div className="fo-plot">
        {[100, 50, 0].map((n) => <span key={n} className="fo-tick" style={{ top: `${100 - n}%` }}>{n}%</span>)}
        <div onPointerMove={follow} onPointerLeave={() => setI(days.length - 1)}>
          <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
            <path className="area" d={`${line}L${x(days.at(-1).day)} 100L${x(days[0].day)} 100Z`} /><path className="plan" d={plan} /><path className="done" d={line} /></svg>
          <i className="fo-cross" style={{ left: `${x(at.day)}%` }} /><i className="fo-point" style={{ left: `${x(at.day)}%`, top: `${100 - at.done}%` }} />
          <input type="range" min="0" max={days.length - 1} value={Math.min(i, days.length - 1)} aria-label="Day in the chart" aria-valuetext={text} onChange={(e) => setI(Number(e.target.value))} />
        </div>
      </div>
      <p className="fo-ends vp-muted"><span>{fmtDate(s.startDate)}</span><span>{fmtDate(last > s.plan.base.days ? days.at(-1).on : s.plan.stages.at(-1).base.end)}</span></p>
    </figure>
  );
}

const Bar = ({ label, tone, value }) => (<><span>{label}</span><span className="fo-meter"><i className={tone} style={{ width: `${Math.min(100, value)}%` }} /></span><b>{whole(value)}%</b></>);

function Progress({ s, executives, update, onUpdates, onAdd }) {
  const begun = s.day >= 1;
  const today = s.reports.some((r) => r.on === s.today);
  return (
    <section className="fo-panel" aria-label="Progress">
      <div className="fo-panel-top"><h3><Icon name="bars" size={19} />Progress</h3>
        {begun && <button type="button" className="vp-btn big" onClick={onUpdates}>Daily updates <StatusPill tone="info">{s.reports.length}</StatusPill></button>}
        {s.mine && begun && (s.running || today) && <button type="button" className="vp-btn primary big" onClick={() => onAdd(s.today)}>{!today && <Icon name="plus" size={18} />}{today ? 'Change today’s update' : 'Add daily update'}</button>}</div>
      <div className="fo-snapshot">
        <Bar label="Work done" tone="done" value={s.actual} /><Bar label="Paid" tone="paid" value={(s.paid / s.budget) * 100} /><Bar label="Plan for today" tone="plan" value={s.planned} /></div>
      {!begun ? <p className="vp-muted">Daily updates start on {fmtDate(s.startDate, true)}, the initiation date.</p> : (<>
        {s.reports.length > 0 && <div className="fo-part"><h4>Work done over time</h4><WorkChart s={s} /></div>}
        <div className="fo-part"><h4>Latest daily update{s.missing.length > 0 && <StatusPill tone="warn">{plural(s.missing.length, 'day')} missed</StatusPill>}</h4><Latest s={s} /></div></>)}
      <div className={s.role === 'supervisor' ? 'fo-part fo-allocate' : undefined}>{s.role === 'supervisor' ? (
        <label className="vp-field" htmlFor="fo-executive">Executive who fills in the daily updates
          <select id="fo-executive" className="vp-input" value={s.executive || ''} onChange={(e) => { const v = e.target.value; update(() => ({ executive: v }), `${v} now fills in the daily updates`); }}>
            {!s.executive && <option value="">Choose</option>}{executives.map((v) => <option key={v}>{v}</option>)}</select></label>)
        : s.reports[0]?.by !== s.executive && <p><span className="vp-muted">Daily updates are filled in by</span> <b>{s.mine ? 'you' : s.executive}</b></p>}</div>
    </section>
  );
}

function Checklist({ s, update, onStage }) {
  const canEdit = s.mine || s.role === 'supervisor';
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
  const Chip = ({ on, set, v, children }) => <button type="button" aria-pressed={on === v} onClick={() => pick(set, v)}>{children}</button>;
  const groups = s.template.checklist.map((g) => ({ ...g, rows: g.items.filter(visible) })).filter((g) => g.rows.length);
  return (<>
    <div className="fo-chips" role="group" aria-label="Whose items">
      {[['all', 'Everyone'], ['Projects', 'Projects'], ['NSO', 'NSO']].map(([v, l]) => <Chip key={v} on={owner} set={setOwner} v={v}>{l}</Chip>)}</div>
    <div className="fo-chips" role="group" aria-label="Which items">
      <Chip on={show} set={setShow} v="todo">To do <StatusPill tone="warn">{count((i) => mine(i) && !isDone(i))}</StatusPill></Chip>
      <Chip on={show} set={setShow} v="done">Done <StatusPill tone="ok">{count((i) => mine(i) && isDone(i))}</StatusPill></Chip>
      <Chip on={show} set={setShow} v="all">All <StatusPill>{count(mine)}</StatusPill></Chip></div>
    {groups.map((g) => (
      <section key={g.title} className="fo-part"><h4>{g.title}</h4>
        <ul className="fo-checks">{g.rows.map((i) => (
          <li key={i.id} className={isDone(i) ? 'done' : undefined}>
            <label><input type="checkbox" checked={isDone(i)} disabled={!canEdit} onChange={() => toggle(i)} /><span className="vp-num vp-muted">{i.id}</span>
              <span>{i.label}<span className="vp-small vp-muted">{[i.owners.join(' and '), i.withWhom && `with ${i.withWhom}`, isDone(i) && `done ${fmtDate(s.checks[i.id].on)} by ${s.checks[i.id].by}`].filter(Boolean).join(', ')}</span></span></label>
            {i.stage && approved(s) && <button type="button" className="fo-link" onClick={() => onStage(i.stage)}>Stage {i.stage} payment</button>}
          </li>))}</ul></section>))}
    {!groups.length && <p className="vp-muted">{show === 'todo' ? 'Nothing left to do here.' : 'Nothing ticked yet.'}</p>}
  </>);
}

const History = ({ s }) => (s.log.length
  ? <ul className="fo-log">{s.log.map((l, i) => <li key={`${l.on}-${s.log.length - i}`}><span className="vp-num vp-muted">{fmtDate(l.on, true)}</span><span>{l.text}<span className="vp-small vp-muted">{l.by}</span></span></li>)}</ul>
  : <p className="vp-muted">Nothing recorded yet.</p>);

export default function FitoutSite({ s, vendors, executives, panel, onPanel, onBack, update }) {
  const [open, setOpen, toStage] = useOpenStage();
  const [adding, setAdding] = React.useState(null);
  const [said, setSaid] = React.useState('');
  const heading = React.useRef(null);
  React.useEffect(() => { heading.current?.focus({ preventScroll: true }); heading.current?.scrollIntoView?.({ block: 'center' }); }, []);
  const items = s.template.checklist.flatMap((g) => g.items).length;
  const close = () => onPanel(null);
  const Heading = s.role === 'admin' ? 'h2' : 'h1';
  return (
    <div className="vp-stack fo-site">
      <div><button type="button" className="vp-btn big" onClick={onBack}><Icon name="arrow" size={17} style={{ transform: 'rotate(180deg)' }} />Back to sites</button></div>
      <header><Heading ref={heading} tabIndex={-1}>{s.name}</Heading><Status s={s} /><p className="vp-muted">{place(s)} · {s.brand} · Template version {s.template.version}</p><Lead s={s} /></header>
      <p role="status" className={said ? 'fo-said' : 'fo-sr'}>{said && <Icon name="check" size={16} stroke={2.4} />}{said}</p>
      <ToDo s={s} update={update} onStage={toStage} />
      {!approved(s) && s.role !== 'supervisor' && <p className="fo-note">This PO is with the project supervisor. Daily updates and payments open once it is approved.</p>}
      {approved(s) && <Progress s={s} executives={executives} update={update} onUpdates={() => onPanel('report')} onAdd={(day) => { setSaid(''); setAdding(day); }} />}
      <section className="fo-panel" aria-label="Project dates"><div className="fo-panel-top"><h3><Icon name="calendar" size={19} />Project dates</h3></div><Dates s={s} />
        <p className="vp-muted">GFC and initiation dates come from the project&#39;s own records and cannot be changed here.</p></section>
      <section className="fo-panel" aria-label="Stages and payments"><Money s={s} />
        <div className="fo-panel-top"><h3>Construction stages</h3><StatusPill>{plural(s.plan.stages.length, 'stage')}</StatusPill></div>
        <Stages s={s} vendors={vendors} update={update} open={open} setOpen={setOpen} />
        <div className="fo-part"><h4>{s.vendorNames.length > 1 ? 'Vendors' : 'Vendor'}</h4><Vendors s={s} /></div></section>
      <ul className="fo-more-rows">{[['checklist', 'Checklist', <StatusPill key="n" tone="info">{Object.keys(s.checks).length} of {items} done</StatusPill>], ['history', 'History', <StatusPill key="n">{plural(s.log.length, 'entry', 'entries')}</StatusPill>]].map(([k, l, note]) => (
        <li key={k}><button type="button" onClick={() => onPanel(k)}><b>{l}</b>{note}<Icon name="chevron" size={17} /></button></li>))}</ul>
      {panel === 'report' && approved(s) && <Updates s={s} onClose={close} onFill={s.mine ? (day) => { setSaid(''); setAdding(day); } : undefined} />}
      {panel === 'checklist' && <Drawer title="Checklist" onClose={close}><Checklist s={s} update={update} onStage={(id) => { close(); toStage(id); }} /></Drawer>}
      {panel === 'history' && <Drawer title="History" onClose={close}><History s={s} /></Drawer>}
      {adding && <UpdatePopup s={s} day={adding} update={update} onClose={() => setAdding(null)} onSaved={(text) => { setAdding(null); setSaid(text); }} />}
    </div>
  );
}
