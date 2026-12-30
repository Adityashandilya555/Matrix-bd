// skipcq: JS-0833
// The business admin's view of every fit-out site: four figures across all of
// them, then a card or a table row per site. Two figures are filters. A site's
// own stages, dates and money are in its drawer.
import React from 'react';
import { Link } from 'react-router-dom';
import { ROUTES } from '../../../router/routes.js';
import Icon from '../../shared/primitives/Icon.jsx';
import { fmtDate, lakh } from '../../vendor-portal/format.js';
import { stageState } from './FitoutSite.jsx';
import { answersOf, matches, money, payment, plural, SITE_TYPE, sum } from './plan.js';
import { Drawer, Popup, StageBar, StatusPill } from './ui.jsx';

const share = (part, whole) => `${whole ? Math.min(100, (part / whole) * 100) : 0}%`;
const approved = (s) => s.po?.status === 'active';

const groupOf = (s) => (!approved(s) ? 'nopo' : s.actual >= 100 ? 'done' : !s.running ? 'soon' : s.late > 0 ? 'late' : 'ontime');
const GROUPS = [['all', 'All', 'plain'], ['late', 'Late', 'bad'], ['ontime', 'On time', 'ok'], ['soon', 'Not started', 'warn'], ['nopo', 'No approved PO', 'info'], ['done', 'Finished', 'ok']];
const inGroup = (s, k) => k === 'all' || (k === 'over' ? s.overBy > 0 : groupOf(s) === k);
const order = (s) => [GROUPS.findIndex(([k]) => k === groupOf(s)), s.po ? 0 : s.canIssue ? 1 : 2, -s.late];
const byOrder = (a, b) => { const [x, y] = [order(a), order(b)]; const i = x.findIndex((v, k) => v !== y[k]); return i < 0 ? 0 : x[i] - y[i]; };

function Figure({ tone, icon, label, value, note, pressed, onClick }) {
  const Tag = onClick ? 'button' : 'div';
  return (
    <Tag className={`fo-figure ${tone}`} {...(onClick && { type: 'button', 'aria-pressed': pressed, onClick })}>
      <span className="fo-figure-label">{label}</span><span className="fo-figure-icon" aria-hidden="true"><Icon name={icon} size={18} /></span>
      <b>{value}</b>
      <span className="fo-figure-note"><span>{note}</span>{onClick && <Icon name={pressed ? 'x' : 'arrow'} size={18} />}</span>
    </Tag>
  );
}

// Only sites with an approved PO count: the others have spent nothing yet.
function Figures({ all, group, setGroup }) {
  const sites = all.filter(approved);
  const [budget, paid, over] = [sum(sites, (s) => s.budget), sum(sites, (s) => s.paid), sum(sites, (s) => s.overBy)];
  const [atWork, late] = [sites.filter((s) => s.running).length, sites.filter((s) => groupOf(s) === 'late').length];
  const filter = (k, on) => (on ? { pressed: group === k, onClick: () => setGroup(group === k ? 'all' : k) } : {});
  return (
    <section className="fo-figures" aria-label="All sites">
      <Figure tone="paid" icon="card" label="Paid to vendors" value={money(paid)} note={`of ${money(budget)}`} />
      <Figure tone="left" icon="rupee" label="Budget left" value={money(budget - paid)} note={plural(sites.length, 'approved PO')} />
      <Figure tone="over" icon="alertTriangle" label="Over stage limits" value={over ? money(over) : 'None'} note={plural(sites.filter((s) => s.overBy > 0).length, 'site')} {...filter('over', over > 0)} />
      <Figure tone="late" icon="clock" label="Running late" value={late ? `${late} of ${atWork}` : 'None'} note={late ? 'Sites at work' : `${plural(atWork, 'site')} at work`} {...filter('late', late > 0)} />
    </section>
  );
}

const Status = ({ s }) => <StatusPill dot tone={s.status[0]}>{s.status[1]}</StatusPill>;
const Done = ({ s, word = ' done' }) => <StatusPill tone={s.actual > 0 ? 'ok' : 'muted'}>{Math.round(s.actual)}%{word}</StatusPill>;
const paidPct = (s) => Math.round((s.paid / s.budget) * 100);
const Paid = ({ s, word = ' paid' }) => <StatusPill tone={s.overBy > 0 ? 'bad' : s.paid > 0 ? 'paid' : 'muted'}>{paidPct(s)}%{word}</StatusPill>;
const Over = ({ s }) => s.overBy > 0 && <StatusPill tone="bad">{money(s.overBy)} over limit</StatusPill>;
// Before a PO there is nothing done or paid, only what the site may cost.
const Budget = ({ s }) => !approved(s) && s.budget && <StatusPill tone="paid">{money(s.budget)} budget</StatusPill>;

// What has to happen before the work, in order: GFC drawings, initiation date, PO.
function Before({ s }) {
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
      <div className="fo-card-foot"><p className="fo-place"><Icon name="pin" size={15} />{s.city} · {SITE_TYPE[s.siteType]}</p><Budget s={s} /></div>
      {approved(s) ? (<>
        <StageBar late={s.late > 0} parts={s.plan.stages.map((st) => s.progress[st.id] / st.limit)} />
        <div className="fo-card-foot"><Done s={s} /><Paid s={s} /><Over s={s} />
          <span className="fo-meta"><Icon name="calendar" size={15} />Handover {fmtDate(s.expected.handover)}</span></div>
      </>) : <Before s={s} />}
    </li>
  );
}

const Cell = ({ label, children }) => <td role="cell"><span className="fo-label" aria-hidden="true">{label}</span>{children}</td>;

// On a phone each row becomes a block, so the roles are spelled out: display
// other than table takes them away.
function SiteTable({ sites, onOpen }) {
  return (
    <table className="fo-list" role="table">
      <thead role="rowgroup"><tr role="row">{['Site', 'Status', 'Done', 'Paid', 'Handover'].map((h) => <th key={h} role="columnheader" scope="col">{h}</th>)}</tr></thead>
      <tbody role="rowgroup">{sites.map((s) => (
        <tr key={s.id} role="row">
          <th role="rowheader" scope="row"><button type="button" className="fo-open" onClick={() => onOpen(s.id)}>{s.name}</button></th>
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
          <span className="fo-pair"><Bar tone="done" value={s.actual} /><span>{Math.round(s.actual)}% done</span>
            <Bar tone={s.overBy > 0 ? 'over' : 'paid'} value={paidPct(s)} /><span className={s.overBy > 0 ? 'vp-late' : undefined}>{paidPct(s)}% paid</span>
            {s.overBy > 0 && <span className="vp-late fo-pair-note">{money(s.overBy)} over limit</span>}</span>
          <Icon name="chevron" size={16} />
        </li>))}</ul>
      {rest > 0 && <p className="vp-muted">{plural(rest, 'more site has', 'more sites have')} no approved PO, so there is no work or payment to compare yet.</p>}
    </Popup>
  );
}

const Step = ({ tone, title, status, children }) => (
  <li className={`fo-step ${tone}`}><b>{title}</b><span className="fo-step-status">{status}</span>{children}</li>
);

function StageStep({ s, stage }) {
  const [tone, status] = stageState(s, stage);
  // A stage whose date has come still waits while the one before it is not finished.
  const current = s.plan.stages.find((st) => !st.done);
  const begun = s.running && (stage === current || stage.tasks.some((t) => t.doneOn));
  const late = tone === 'vp-late';
  const paid = s.payments[stage.id]?.releasedOn ? s.payments[stage.id].amount : 0;
  const { over, limitAmount } = payment(paid, s.budget, stage.limit);
  const text = stage.done || late || !begun ? status : `${Math.round((s.progress[stage.id] / stage.limit) * 100)}% done`;
  return (
    <Step tone={stage.done ? 'done' : !begun ? '' : late || s.late > 0 ? 'late' : 'now'} title={`${stage.id}. ${stage.name}`} status={s.running && !begun && stage.start <= s.today ? `Waiting for stage ${current.id}` : text}>
      <span className="vp-bar" aria-hidden="true"><i style={{ width: share(s.progress[stage.id], stage.limit) }} /></span>
      <span className={`fo-step-cost vp-num${over ? ' vp-late' : ''}`}>{paid ? <><b>{lakh(paid)}</b> paid, limit </> : begun || stage.done ? 'Not paid, limit ' : 'Limit '}{lakh(limitAmount)}</span>
    </Step>
  );
}

function BeforeSteps({ s }) {
  const accepted = s.startStatus === 'approved';
  return (<>
    <Step tone={s.gfcOn ? 'done' : 'now'} title="GFC drawings" status={s.gfcOn ? `Approved ${fmtDate(s.gfcOn, true)}` : 'In review with Design'} />
    <Step tone={accepted ? 'done' : s.gfcOn ? 'now' : ''} title="Initiation date" status={!s.startDate ? 'Not set' : `${fmtDate(s.startDate, true)}, ${accepted ? 'accepted' : 'proposed'}`} />
    <Step tone={s.po || s.canIssue ? 'now' : ''} title="PO" status={s.po ? `With the project supervisor since ${fmtDate(s.po.issuedOn)}` : s.sentBack ? `Sent back: ${s.sentBack.reason}` : s.canIssue ? 'Ready to be issued' : 'Not issued'} />
  </>);
}

// Who does which stages, or just the vendor when there is one.
const whoDoes = (s) => (s.vendorNames.length < 2 ? s.vendorNames.join() : s.vendorNames.map((v) => {
  const ids = s.plan.stages.filter((st) => s.vendors[st.id] === v).map((st) => st.id);
  return `${v} for ${ids.length > 1 ? 'stages' : 'stage'} ${ids.join(', ')}`;
}).join('; '));

export function SiteDrawer({ s, onClose }) {
  const last = s.running && s.reports[0];
  const bad = last ? answersOf(s.template.fields, last).bad : [];
  const { handover, launch, base } = s.expected || {};
  return (
    <Drawer title={s.name} onClose={onClose}>
      <p className="vp-row"><Status s={s} /><span className="vp-muted">{[s.caCode, s.city, SITE_TYPE[s.siteType]].join(' · ')}</span></p>
      <dl className="fo-cost">
        <div><dt>Budget</dt><dd>{s.budget ? lakh(s.budget) : 'Not set'}</dd></div>
        {approved(s) && <><div><dt>Paid</dt><dd>{lakh(s.paid)}</dd>{s.overBy > 0 && <dd className="vp-late">{lakh(s.overBy)} over stage limit</dd>}</div><div><dt>Left</dt><dd>{lakh(s.budget - s.paid)}</dd></div></>}
      </dl>
      <ol className="fo-flow">{approved(s) ? s.plan.stages.map((st) => <StageStep key={st.id} s={s} stage={st} />) : <BeforeSteps s={s} />}</ol>
      {approved(s) && (
        <div className="fo-site-foot vp-small">
          {bad.length > 0 && <p className={s.late > 0 ? 'fo-alert late' : 'fo-alert'}><Icon name="alertTriangle" size={15} stroke={2} /><span><b>{fmtDate(last.on)} report.</b> {bad.join('. ')}</span></p>}
          <p>Handover <b>{fmtDate(handover)}</b>{handover !== base.handover && ` (baseline ${fmtDate(base.handover)})`}, launch <b>{fmtDate(launch)}</b>. {whoDoes(s)}{s.missing.length > 0 && `. ${plural(s.missing.length, 'day')} without a report`}</p></div>)}
      {s.po && <Link className="vp-btn primary big" to={`${ROUTES.PROJECT_VENDOR_FITOUT}?site=${s.id}`}>Open site<Icon name="arrow" size={18} /></Link>}
    </Drawer>
  );
}

const LAYOUTS = [['cards', 'Cards', 'grid'], ['table', 'Table', 'table']];

export default function FitoutSites({ derived, onOpen }) {
  const [group, setGroup] = React.useState('all');
  const [q, setQ] = React.useState('');
  const [layout, setLayout] = React.useState('cards');
  const [comparing, setComparing] = React.useState(false);
  const found = derived.filter((s) => matches(s, q.trim().toLowerCase())).sort(byOrder);
  const shown = found.filter((s) => inGroup(s, group));
  return (
    <div className="vp-stack fo-admin">
      <Figures all={derived} group={group} setGroup={setGroup} />
      <div className="fo-section">
        <h2>Sites</h2><StatusPill>{plural(shown.length, 'site')}</StatusPill>
        {group === 'over' && <button type="button" className="fo-clear" aria-label="Over stage limits, clear this filter" onClick={() => setGroup('all')}>Over stage limits<Icon name="x" size={15} stroke={2} /></button>}
        <button type="button" className="vp-btn big" onClick={() => setComparing(true)}><Icon name="bars" size={18} />Site status</button>
      </div>
      <div className="fo-filters">
        <div className="fo-chips" role="group" aria-label="Which sites">{GROUPS.map(([k, l, tone]) => (
          <button key={k} type="button" aria-pressed={group === k} onClick={() => setGroup(k)}>{l} <span className={`fo-pill ${tone}`}>{found.filter((s) => inGroup(s, k)).length}</span></button>))}</div>
        <div className="fo-search"><Icon name="search" size={16} /><input type="search" aria-label="Search sites, cities or vendors" placeholder="Search sites, cities or vendors" value={q} onChange={(e) => setQ(e.target.value)} /></div>
        <div className="fo-segment" role="group" aria-label="Show sites as">{LAYOUTS.map(([k, l, icon]) => (
          <button key={k} type="button" aria-label={l} title={l} aria-pressed={layout === k} onClick={() => setLayout(k)}><Icon name={icon} size={18} /></button>))}</div>
      </div>
      {!shown.length ? <p className="fo-none">No site matches. <button type="button" className="fo-link" onClick={() => { setQ(''); setGroup('all'); }}>Show all sites</button></p>
        : layout === 'table' ? <SiteTable sites={shown} onOpen={onOpen} />
          : <ul className="fo-cards">{shown.map((s) => <SiteCard key={s.id} s={s} onOpen={onOpen} />)}</ul>}
      {comparing && <StatusPopup all={[...derived].sort(byOrder)} onClose={() => setComparing(false)} onOpen={(id) => { setComparing(false); onOpen(id); }} />}
    </div>
  );
}
