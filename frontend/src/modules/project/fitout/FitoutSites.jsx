// skipcq: JS-0833
// The business admin's view of every fit-out site: four figures across all of
// them, then a card or a table row per site. Two figures show what they are made
// of, the other two are filters. A site's
// own stages, dates and money are in its drawer.
import React from 'react';
import { Link } from 'react-router-dom';
import Icon from '../../shared/primitives/Icon.jsx';
import { fmtDate, inr } from '../../vendor-portal/format.js';
import { matches, money, plural, SITE_TYPE, sum, whole } from './plan.js';
import { HELD, payables, todo } from './approvals.js';
import { approved, Dates, Latest, Lead, Money, place, Stages, Status, ToDo, useOpenStage, Vendors, Waiting } from './SiteParts.jsx';
import { Drawer, Popup, StageBar, StatusPill } from './ui.jsx';

const groupOf = (s) => (!approved(s) ? 'nopo' : s.actual >= 100 ? 'done' : !s.running ? 'soon' : s.late > 0 ? 'late' : 'ontime');
const GROUPS = [['all', 'All', 'plain'], ['late', 'Late', 'bad'], ['ontime', 'On time', 'ok'], ['soon', 'Not started', 'warn'], ['nopo', 'No approved PO', 'info'], ['done', 'Finished', 'ok']];
const inGroup = (s, k) => k === 'all' || (k === 'over' ? s.overBy > 0 : groupOf(s) === k);
const order = (s) => [GROUPS.findIndex(([k]) => k === groupOf(s)), s.po ? 0 : s.canIssue ? 1 : 2, -s.late];
const byOrder = (a, b) => { const [x, y] = [order(a), order(b)]; const i = x.findIndex((v, k) => v !== y[k]); return i < 0 ? 0 : x[i] - y[i]; };

// It filters the list, `pressed` or not, or without `pressed` opens a popup.
function Figure({ tone, icon, label, value, note, pressed, onClick }) {
  const Tag = onClick ? 'button' : 'div';
  return (
    <Tag className={`fo-figure ${tone}`} {...(onClick && { type: 'button', 'aria-pressed': pressed, 'aria-haspopup': pressed === undefined ? 'dialog' : undefined, onClick })}>
      <span className="fo-figure-label">{label}</span><span className="fo-figure-icon" aria-hidden="true"><Icon name={icon} size={18} /></span>
      <b>{value}</b>
      <span className="fo-figure-note"><span>{note}</span>{onClick && <Icon name={pressed ? 'x' : 'arrow'} size={18} />}</span>
    </Tag>
  );
}

// Only sites with an approved PO count: the others have spent nothing yet.
function Figures({ all, group, setGroup, onMoney }) {
  const sites = all.filter(approved);
  const [budget, paid, over] = [sum(sites, (s) => s.budget), sum(sites, (s) => s.paid), sum(sites, (s) => s.overBy)];
  const [atWork, late] = [sites.filter((s) => s.running).length, sites.filter((s) => groupOf(s) === 'late').length];
  const filter = (k, on) => (on ? { pressed: group === k, onClick: () => setGroup(group === k ? 'all' : k) } : {});
  return (
    <section className="fo-figures" aria-label="All sites">
      <Figure tone="paid" icon="card" label="Paid to vendors" value={money(paid)} note={`of ${money(budget)}`} onClick={paid ? () => onMoney('paid') : undefined} />
      <Figure tone="left" icon="rupee" label="Budget left" value={money(budget - paid)} note={plural(sites.length, 'approved PO')} onClick={sites.length ? () => onMoney('left') : undefined} />
      <Figure tone="over" icon="alertTriangle" label="Over stage limits" value={over ? money(over) : 'None'} note={plural(sites.filter((s) => s.overBy > 0).length, 'site')} {...filter('over', over > 0)} />
      <Figure tone="late" icon="clock" label="Running late" value={late ? `${late} of ${atWork}` : 'None'} note={late ? 'Sites at work' : `${plural(atWork, 'site')} at work`} {...filter('late', late > 0)} />
    </section>
  );
}

const Done = ({ s, word = ' done' }) => <StatusPill tone={s.actual > 0 ? 'ok' : 'muted'}>{whole(s.actual)}%{word}</StatusPill>;
const paidPct = (s) => Math.round(s.paidPct);
const Paid = ({ s, word = ' paid' }) => <StatusPill tone={s.overBy > 0 ? 'bad' : s.paid > 0 ? 'paid' : 'muted'}>{paidPct(s)}%{word}</StatusPill>;
const Over = ({ s }) => s.overBy > 0 && <StatusPill tone="bad">{money(s.overBy)} over limit</StatusPill>;
// Before a PO there is nothing done or paid, only what the site may cost.
const Budget = ({ s }) => !approved(s) && s.budget > 0 && <StatusPill tone="paid">{money(s.budget)} budget</StatusPill>;

// What has to happen before the work, in order: GFC drawings, initiation date, PO.
function Steps({ s }) {
  const steps = [['GFC drawings', Boolean(s.gfcOn)], ['Initiation date', s.startStatus === 'approved'], ['PO', false]];
  const now = steps.findIndex(([, done]) => !done);
  return (
    <ol className="fo-before">{steps.map(([label, done], i) => (
      <li key={label} className={done ? 'done' : undefined}>{done && <Icon name="check" size={16} stroke={2.4} />}
        {i === now ? <StatusPill tone={s.status[0]}>{label}</StatusPill> : label}{done && <span className="fo-sr"> done</span>}</li>))}</ol>
  );
}

function SiteCard({ s, onOpen }) {
  return (
    <li className="fo-card">
      <div className="fo-card-top"><h3><button type="button" onClick={() => onOpen(s.id)}>{s.name}</button></h3><Status s={s} /><Icon name="chevron" size={16} /></div>
      <div className="fo-card-foot"><p className="fo-place"><Icon name="pin" size={15} />{[s.city, SITE_TYPE[s.siteType]].filter(Boolean).join(' · ')}</p><Budget s={s} /></div>
      <Lead s={s} />
      {approved(s) ? (<>
        <StageBar late={s.late > 0} parts={s.plan.stages.map((st) => s.progress[st.id] / st.limit)} />
        <div className="fo-card-foot"><Done s={s} /><Paid s={s} /><Over s={s} />
          <span className="fo-meta"><Icon name="calendar" size={15} />Handover {fmtDate(s.expected.handover)}</span></div>
      </>) : <Steps s={s} />}
    </li>
  );
}

const Cell = ({ label, children }) => <td role="cell"><span className="fo-label" aria-hidden="true">{label}</span>{children}</td>;

// On a phone each row becomes a block, so the roles are spelled out: display
// other than table takes them away.
function SiteTable({ sites, onOpen }) {
  return (
    <table className="fo-list" role="table">
      <thead role="rowgroup"><tr role="row">{['Site and executive', 'Status', 'Done', 'Paid', 'Handover'].map((h) => <th key={h} role="columnheader" scope="col">{h}</th>)}</tr></thead>
      <tbody role="rowgroup">{sites.map((s) => (
        <tr key={s.id} role="row">
          <th role="rowheader" scope="row"><button type="button" className="fo-open" onClick={() => onOpen(s.id)}>{s.name}</button><span className="vp-muted">{s.executive || 'No executive yet'}</span></th>
          <td role="cell"><Status s={s} /><Over s={s} /><Budget s={s} /></td>
          {approved(s) ? <><Cell label="Done"><Done s={s} word="" /></Cell><Cell label="Paid"><Paid s={s} word="" /></Cell></> : <td role="cell" colSpan={2}>No work yet</td>}
          <Cell label="Handover">{s.expected ? fmtDate(s.expected.handover) : 'No date yet'}</Cell>
        </tr>))}</tbody>
    </table>
  );
}

const Bar = ({ tone, value }) => <span className="fo-meter"><i className={tone} style={{ width: `${Math.min(100, value)}%` }} /></span>;

function StatusPopup({ all, onOpen, onClose }) {
  const sites = all.filter(approved);
  const rest = all.length - sites.length;
  return (
    <Popup wide title="Site status" onClose={onClose}>
      <div className="fo-banner"><h3>Work done and payments</h3><p>Compare completion, payment and schedule status by site.</p>
        <p className="fo-key"><span className="done">Work done</span><span className="paid">Paid</span><span className="over">Paid over a stage limit</span></p></div>
      <div className="fo-compare-head" aria-hidden="true"><span>Site</span><span>Status</span><span>Progress · Paid</span></div>
      <ul className="fo-compare">{sites.map((s) => (
        <li key={s.id} className={s.late > 0 ? 'late' : undefined}>
          <button type="button" className="fo-open" onClick={() => onOpen(s.id)}>{s.name}</button><Status s={s} />
          <span className="fo-pair"><Bar tone="done" value={s.actual} /><span>{whole(s.actual)}% done</span>
            <Bar tone={s.overBy > 0 ? 'over' : 'paid'} value={paidPct(s)} /><span className={s.overBy > 0 ? 'vp-late' : undefined}>{paidPct(s)}% paid</span>
            {s.overBy > 0 && <span className="vp-late fo-pair-note">{money(s.overBy)} over limit</span>}</span>
          <Icon name="chevron" size={16} />
        </li>))}</ul>
      {rest > 0 && <p className="vp-muted">{plural(rest, 'more site has', 'more sites have')} no approved PO, so there is no work or payment to compare yet.</p>}
    </Popup>
  );
}

// What "Paid to vendors" is made of, payment by payment under each vendor, or what
// "Budget left" is, site by site. The lines add up to the figure.
function MoneyPopup({ kind, all, onOpen, onClose }) {
  const sites = all.filter(approved);
  const total = { po: { status: 'active' }, budget: sum(sites, (s) => s.budget), paid: sum(sites, (s) => s.paid), overBy: sum(sites, (s) => s.overBy) };
  const paid = sites.flatMap((s) => payables(s).filter((p) => p.state === 'paid').map((p) => ({ ...p, s }))).sort((a, b) => (a.releasedOn < b.releasedOn ? 1 : -1));
  const vendors = [...new Set(paid.map((p) => p.vendor))].map((name) => ({ name, rows: paid.filter((p) => p.vendor === name) }))
    .map((v) => ({ ...v, amount: sum(v.rows, (p) => p.amount) })).sort((a, b) => b.amount - a.amount);
  return (
    <Popup title={kind === 'paid' ? 'Paid to vendors' : 'Budget left'} onClose={onClose}>
      <Money s={total} />
      {kind === 'paid' ? vendors.map((v) => (
        <section key={v.name} className="fo-part line"><h3>{v.name}<StatusPill tone="paid">{inr(v.amount)}</StatusPill></h3>
          <ul className="fo-list-rows">{v.rows.map((p) => (
            <li key={`${p.s.id}-${p.id}`}><button type="button" onClick={() => onOpen(p.s.id, p.id)}>
              <span><b>{p.s.name}</b><span className="vp-muted">{p.id === HELD ? p.name : `Stage ${p.id}, ${p.name}`} · {fmtDate(p.releasedOn, true)}</span>
                {p.over && <span className="vp-late">{money(p.overBy)} over the stage limit</span>}</span>
              <b className="vp-num">{inr(p.amount)}</b><Icon name="chevron" size={17} /></button></li>))}</ul></section>))
        : <section className="fo-part line"><h3>By site</h3>
          <ul className="fo-list-rows">{[...sites].sort((a, b) => (b.budget - b.paid) - (a.budget - a.paid)).map((s) => (
            <li key={s.id}><button type="button" onClick={() => onOpen(s.id)}>
              <span><b>{s.name}</b><span className="vp-muted">{s.paid ? `${inr(s.paid)} paid` : 'Nothing paid yet'} of {s.budget ? inr(s.budget) : 'a budget that is not approved yet'}</span>{s.overBy > 0 && <span className="vp-late">{money(s.overBy)} over stage limits</span>}<Bar tone={s.overBy > 0 ? 'over' : 'paid'} value={paidPct(s)} /></span>
              <StatusPill tone="ok">{inr(s.budget - s.paid)} left</StatusPill><Icon name="chevron" size={17} /></button></li>))}</ul></section>}
    </Popup>
  );
}

// What comes before the work, in order. Each step says who has it.
export function Before({ s }) {
  const accepted = s.startStatus === 'approved';
  const steps = [
    ['GFC drawings', Boolean(s.gfcOn), s.gfcOn ? `Approved ${fmtDate(s.gfcOn, true)}` : 'In review with Design'],
    ['Initiation date', accepted, !s.startDate ? 'Not set yet' : `${fmtDate(s.startDate, true)}, ${accepted ? 'accepted' : 'proposed'}`],
    ['PO', false, s.po ? `${s.role === 'supervisor' ? 'Waiting for your approval' : 'With the project supervisor'} since ${fmtDate(s.po.issuedOn)}` : s.sentBack ? `Sent back by ${s.sentBack.by}: ${s.sentBack.reason}` : s.canIssue ? (s.role === 'admin' ? 'Ready for the project team to issue' : 'Ready to issue') : 'After the initiation date']];
  const now = steps.findIndex(([, done]) => !done);
  return (
    <ol className="fo-trail">{steps.map(([title, done, text], i) => (
      <li key={title} className={done ? 'done' : i === now ? 'now' : undefined}><span className="fo-chip" aria-hidden="true">{done ? <Icon name="check" size={14} stroke={2.4} /> : i + 1}</span>
        <div><b>{title}</b><span className="vp-muted">{text}</span></div></li>))}</ol>
  );
}

// `from` is the vendor it was opened from.
export function SiteDrawer({ s, from, act, onClose }) {
  const [open, setOpen, toStage] = useOpenStage();
  return (
    <Drawer title={s.name} onClose={onClose}>
      {from && <div><button type="button" className="fo-link fo-back" onClick={onClose}><Icon name="arrow" size={16} />Back to {from}</button></div>}
      {s.po && <div><Link className={`vp-btn big${todo(s).length ? '' : ' primary'}`} to={`?tab=vendors&view=site&site=${s.id}`}>Open site<Icon name="arrow" size={18} /></Link></div>}
      <p className="vp-row"><Status s={s} /><span className="vp-muted">{place(s)}</span></p>
      <Lead s={s} />
      <ToDo s={s} act={act} onStage={toStage} />
      <Money s={s} />
      <section className="fo-part line"><h3><Icon name="calendar" size={17} />Project dates</h3><Dates s={s} /></section>
      {s.po ? <section className="fo-part"><h3>Construction stages<StatusPill>{plural(s.plan.stages.length, 'stage')}</StatusPill></h3><Stages s={s} open={open} setOpen={setOpen} /></section>
        : <section className="fo-part"><h3>Before construction</h3><Before s={s} /></section>}
      {approved(s) && s.day >= 1 && <section className="fo-part line"><h3>Latest daily update</h3><Latest s={s} /></section>}
      {s.po && <section className="fo-part line"><h3>{s.vendorNames.length > 1 ? 'Vendors' : 'Vendor'}</h3><Vendors s={s} /></section>}
    </Drawer>
  );
}

const LAYOUTS = [['cards', 'Cards', 'grid'], ['table', 'Table', 'table']];

export default function FitoutSites({ derived, onOpen, act }) {
  const [group, setGroup] = React.useState('all');
  const [q, setQ] = React.useState('');
  const [layout, setLayout] = React.useState('cards');
  const [comparing, setComparing] = React.useState(false);
  const [figure, setFigure] = React.useState(null);
  const found = derived.filter((s) => matches(s, q.trim().toLowerCase())).sort(byOrder);
  const shown = found.filter((s) => inGroup(s, group));
  return (
    <div className="vp-stack fo-admin">
      <Figures all={derived} group={group} setGroup={setGroup} onMoney={setFigure} />
      <Waiting sites={derived} act={act} onOpen={onOpen} />
      <div className="fo-section">
        <h2>Sites</h2><StatusPill>{plural(shown.length, 'site')}</StatusPill>
        {group === 'over' && <button type="button" className="fo-clear" aria-label="Over stage limits, clear this filter" onClick={() => setGroup('all')}>Over stage limits<Icon name="x" size={15} stroke={2} /></button>}
        <button type="button" className="vp-btn big" onClick={() => setComparing(true)}><Icon name="bars" size={18} />Site status</button>
      </div>
      <div className="fo-filters">
        <div className="fo-chips" role="group" aria-label="Which sites">{GROUPS.map(([k, l, tone]) => (
          <button key={k} type="button" aria-pressed={group === k} onClick={() => setGroup(k)}>{l} <span className={`fo-pill ${tone}`}>{found.filter((s) => inGroup(s, k)).length}</span></button>))}</div>
        <div className="fo-search"><Icon name="search" size={16} /><input type="search" aria-label="Search sites, cities, vendors or executives" placeholder="Search sites, vendors, people" value={q} onChange={(e) => setQ(e.target.value)} /></div>
        <div className="fo-segment" role="group" aria-label="Show sites as">{LAYOUTS.map(([k, l, icon]) => (
          <button key={k} type="button" aria-label={l} title={l} aria-pressed={layout === k} onClick={() => setLayout(k)}><Icon name={icon} size={18} /></button>))}</div>
      </div>
      {!derived.length ? <p className="fo-none">No sites yet. A site is listed here once its GFC drawings are in review with Design.</p>
        : !shown.length ? <p className="fo-none">No site matches. <button type="button" className="fo-link" onClick={() => { setQ(''); setGroup('all'); }}>Show all sites</button></p>
        : layout === 'table' ? <SiteTable sites={shown} onOpen={onOpen} />
          : <ul className="fo-cards">{shown.map((s) => <SiteCard key={s.id} s={s} onOpen={onOpen} />)}</ul>}
      {figure && <MoneyPopup kind={figure} all={derived} onClose={() => setFigure(null)} onOpen={(id, stage) => { setFigure(null); onOpen(id, stage); }} />}
      {comparing && <StatusPopup all={[...derived].sort(byOrder)} onClose={() => setComparing(false)} onOpen={(id) => { setComparing(false); onOpen(id); }} />}
    </div>
  );
}
