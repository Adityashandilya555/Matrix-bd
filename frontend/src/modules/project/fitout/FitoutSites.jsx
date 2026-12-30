// skipcq: JS-0833
// The business admin's view of every fit-out site: what all of them cost, then a
// card per site with its status underneath, stage by stage, and the money of each
// stage. A site without a PO shows the steps before it instead.
import React from 'react';
import { Link } from 'react-router-dom';
import { ROUTES } from '../../../router/routes.js';
import Icon from '../../shared/primitives/Icon.jsx';
import { fmtDate, lakh } from '../../vendor-portal/format.js';
import { stageState } from './FitoutSite.jsx';
import { answersOf, matches, payment, plural, SITE_TYPE, sum } from './plan.js';

const money = (n) => (n >= 1e7 ? `₹${(n / 1e7).toFixed(2)} Cr` : lakh(n));
const share = (part, whole) => `${whole ? Math.min(100, (part / whole) * 100) : 0}%`;

const groupOf = (s) => (s.po?.status !== 'active' ? 'nopo' : s.actual >= 100 ? 'done' : !s.running ? 'soon' : s.late > 0 ? 'late' : 'ontime');
const GROUPS = [['all', 'All'], ['late', 'Late'], ['ontime', 'On time'], ['soon', 'Not started'], ['nopo', 'No approved PO'], ['done', 'Finished']];
const order = (s) => [GROUPS.findIndex(([k]) => k === groupOf(s)), s.po ? 0 : s.canIssue ? 1 : 2, -s.late];
const byOrder = (a, b) => { const [x, y] = [order(a), order(b)]; const i = x.findIndex((v, k) => v !== y[k]); return i < 0 ? 0 : x[i] - y[i]; };

// Every site with an approved PO is one block, as wide as its budget and filled
// as far as it is paid. The pointer is the work done, so a site paid ahead of its
// work stands out.
function Cost({ all, onPick }) {
  const sites = all.filter((s) => s.po?.status === 'active').sort(byOrder);
  const rest = all.filter((s) => !sites.includes(s));
  const total = (pick) => sum(sites, pick);
  const [budget, paid, over] = [total((s) => s.budget), total((s) => s.paid), total((s) => s.overBy)];
  const count = (test) => sites.filter(test).length;
  const asked = rest.filter((s) => s.po);
  const facts = [
    ['Budget left', money(budget - paid)],
    ['Over stage limits', over ? money(over) : 'None', over > 0 && plural(count((s) => s.overBy > 0), 'site')],
    ['No approved PO', money(sum(rest, (s) => s.budget || 0)), plural(rest.length, 'site')],
    ['Running late', count((s) => s.running && s.late > 0) || 'None', `of ${plural(count((s) => s.running), 'site')} at work`],
  ];
  return (
    <section className="fo-purse" aria-label="Cost of all sites">
      <div className="fo-purse-top">
        <p><span>Paid to vendors</span><b>{money(paid)}</b><span>{Math.round((paid / budget) * 100) || 0}% of {money(budget)} on {plural(sites.length, 'approved PO')}</span></p>
        <dl>{facts.map(([label, value, note]) => <div key={label}><dt>{label}</dt><dd>{value}</dd>{note && <dd>{note}</dd>}</div>)}</dl>
      </div>
      <ul className="fo-blocks">{sites.map((s) => {
        const [part, done] = [Math.round((s.paid / s.budget) * 100), Math.round(s.actual)];
        return (
          <li key={s.id} style={{ flexGrow: s.budget }}>
            <button type="button" onClick={() => onPick(s)} aria-label={`${s.name}: ${lakh(s.paid)} paid of ${lakh(s.budget)}${s.overBy ? `, ${lakh(s.overBy)} over stage limits` : ''}. ${part}% paid, ${done}% of the work done. Show the site.`}>
              <span className="fo-block-bar"><i style={{ width: share(s.paid - s.overBy, s.budget) }} /><i className="over" style={{ width: share(s.overBy, s.budget) }} /></span>
              {done > 0 && <em style={{ left: `${done}%` }} />}
              <b className="vp-num">{part}% paid</b><span className={`vp-num${part > done ? ' ahead' : ''}`}>{part > done && 'only '}{done}% done</span><span className="fo-block-name">{s.name}</span>
            </button></li>);
      })}</ul>
      <p className="fo-purse-key"><span><i /> Paid</span>{over > 0 && <span><i className="over" /> Paid over a stage limit</span>}<span><i className="left" /> Budget left</span><span><em /> Work done</span><span className="fo-purse-wide">A stage can be paid up to its share of the progress. A wider block is a bigger budget.</span></p>
      {asked.length > 0 && <p className="fo-purse-asked">{asked.length > 1 ? 'POs' : 'PO'} waiting for the project supervisor: {asked.map((s, i) => <React.Fragment key={s.id}>{i > 0 && ', '}<button type="button" onClick={() => onPick(s)}>{s.name}</button> {lakh(s.budget)}</React.Fragment>)}</p>}
    </section>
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

// What has to happen before the work, in order.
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

function SiteCard({ s, onNotices }) {
  const active = s.po?.status === 'active';
  const now = s.running && s.plan.stages.find((st) => !st.done);
  const last = s.running && s.reports[0];
  const bad = last ? answersOf(s.template.fields, last).bad : [];
  const unread = s.notices.filter((n) => !n.closedOn).length;
  const { handover, launch, base } = s.expected || {};
  const days = [s.lost && `${plural(s.lost, 'day')} lost`, s.saved && `${plural(s.saved, 'day')} saved`].filter(Boolean).join(', ');
  return (
    <li className="fo-site">
      <div className="fo-site-top">
        <div className="fo-row-id">
          <h3 id={`fo-site-${s.id}`} tabIndex={-1}>{s.po ? <Link to={`${ROUTES.PROJECT_VENDOR_FITOUT}?site=${s.id}`}>{s.name}</Link> : s.name} <span className="vp-small vp-muted">{[s.caCode, s.city, SITE_TYPE[s.siteType]].join(' · ')}</span></h3>
          <p className="vp-row"><span className={`vp-pill ${s.status[0]}`}>{s.status[1]}</span>
            {now && <span className="vp-small vp-num">Stage {now.id} of {s.plan.stages.length}. <b>{Math.round(s.actual)}%</b> done{s.late > 0 && `, ${Math.round(s.planned)}% planned by today`}{days && `. ${days}`}</span>}
            {unread > 0 && <button type="button" className="fo-link vp-small" onClick={onNotices}>{plural(unread, 'notification')} to read</button>}</p>
        </div>
        <dl className="fo-cost">
          <div><dt>Budget</dt><dd>{s.budget ? lakh(s.budget) : 'Not set'}</dd></div>
          {active && <><div><dt>Paid</dt><dd>{lakh(s.paid)}</dd>{s.overBy > 0 && <dd className="vp-late">{lakh(s.overBy)} over stage limit</dd>}</div><div><dt>Left</dt><dd>{lakh(s.budget - s.paid)}</dd></div></>}
        </dl>
      </div>
      <ol className="fo-flow">{active ? s.plan.stages.map((st) => <StageStep key={st.id} s={s} stage={st} />) : <BeforeSteps s={s} />}</ol>
      {active && (
        <div className="fo-site-foot vp-small">
          {bad.length > 0 && <p className={s.late > 0 ? 'fo-alert late' : 'fo-alert'}><Icon name="warning" size={15} stroke={2} /><span><b>{fmtDate(last.on)} report.</b> {bad.join('. ')}</span></p>}
          <p>Handover <b>{fmtDate(handover)}</b>{handover !== base.handover && ` (baseline ${fmtDate(base.handover)})`}, launch <b>{fmtDate(launch)}</b>. {whoDoes(s)}{s.missing.length > 0 && `. ${plural(s.missing.length, 'day')} without a report`}</p></div>)}
    </li>
  );
}

export default function FitoutSites({ derived, onNotices }) {
  const [group, setGroup] = React.useState('all');
  const [q, setQ] = React.useState('');
  const found = derived.filter((s) => matches(s, q.trim().toLowerCase())).sort(byOrder);
  const shown = found.filter((s) => group === 'all' || groupOf(s) === group);
  const pick = (s) => {
    setGroup('all'); setQ('');
    requestAnimationFrame(() => { const el = document.getElementById(`fo-site-${s.id}`); el?.closest('li').scrollIntoView({ block: 'center' }); el?.focus({ preventScroll: true }); });
  };
  return (
    <div className="vp-stack">
      <Cost all={derived} onPick={pick} />
      <div className="vp-row vp-between fo-top">
        <div className="vp-chips" role="group" aria-label="Which sites">{GROUPS.map(([k, l]) => (
          <button key={k} type="button" className="vp-chip" aria-pressed={group === k} onClick={() => setGroup(k)}>{l} {k === 'all' ? found.length : found.filter((s) => groupOf(s) === k).length}</button>))}</div>
        <input type="search" className="vp-input fo-find" aria-label="Find a site by name, code, city or vendor" placeholder="Find a site or vendor" value={q} onChange={(e) => setQ(e.target.value)} />
      </div>
      {shown.length ? <ul className="fo-sites">{shown.map((s) => <SiteCard key={s.id} s={s} onNotices={onNotices} />)}</ul>
        : <p className="vp-muted">No site matches. <button type="button" className="fo-link" onClick={() => { setQ(''); setGroup('all'); }}>Show all sites</button></p>}
    </div>
  );
}
