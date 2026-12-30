// skipcq: JS-0833
// Project module → Vendor fit-out, redesigned around the Projects Tracker
// template. LOCALHOST SAMPLE: sample.js supplies made-up sites and keeps edits
// in this browser; AppRouter serves this page in development only.
//
// The list groups sites by what they need: a PO (GFC approved and initiation
// date accepted), nothing yet (work under way), or an earlier step. The open
// site and its tab live in the URL, so both can be linked to and Back works.
import React from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useSession } from '../../../state/SessionContext.jsx';
import Icon from '../../shared/primitives/Icon.jsx';
import { Dialog } from '../../vendor-portal/FitoutParts.jsx';
import { fmtDate, inr, lakh } from '../../vendor-portal/format.js';
import FitoutSite from './FitoutSite.jsx';
import { derive, matches, payment, plural, schedule, SITE_TYPE, sum, vendorsOf } from './plan.js';
import { EXECUTIVES, useSample } from './sample.js';
import { Waiting } from './SiteParts.jsx';
import '../../vendor-portal/vendor-portal.css';
import './fitout.css';

function Cell({ label, children }) {
  return <div className="fo-cell"><span className="fo-cell-label">{label}</span>{children}</div>;
}

const DateCell = ({ label, date, note }) => (
  <Cell label={label}><span className="vp-num">{date ? fmtDate(date) : <span className="vp-muted">Not set</span>}</span>
    {note && <span className="vp-small vp-muted">{note}</span>}</Cell>
);

function Row({ s, onOpen, children }) {
  return (
    <li className="fo-row">
      <div className="fo-row-id">
        <b>{onOpen ? <button type="button" className="vp-srow-open" onClick={onOpen}>{s.name}</button> : s.name}</b>
        <span className="vp-small vp-muted">{[s.caCode, s.city, SITE_TYPE[s.siteType]].join(' · ')}</span>
        {s.po && <span className="vp-small">{s.vendorNames.join(', ')}</span>}
        {s.po?.status === 'pending' && <span className="vp-small vp-muted">Sent by {s.po.issuedBy}</span>}
        {!s.po && s.sentBack && <span className="vp-small vp-late">Sent back by {s.sentBack.by}: {s.sentBack.reason}</span>}
      </div>
      {children}
      <span className="fo-chev" aria-hidden="true">{onOpen && <Icon name="chevron" size={16} stroke={2} />}</span>
    </li>
  );
}

const Dates = ({ s }) => (<>
  <DateCell label="GFC approved" date={s.gfcOn} />
  <DateCell label="Initiation" date={s.startDate} />
  {['handover', 'launch'].map((k) => (
    <DateCell key={k} label={k === 'handover' ? 'Handover' : 'Launch'} date={s.expected?.[k]} note={s.expected && s.expected[k] !== s.expected.base[k] && `Baseline ${fmtDate(s.expected.base[k])}`} />))}
</>);

function Group({ title, hint, rows, columns, children }) {
  if (!rows.length) return null;
  return (
    <section className="vp-stack" style={{ gap: 8 }}>
      <div><h2 className="fo-h2">{title} <span className="vp-muted vp-num">{rows.length}</span></h2>
        {hint && <p className="vp-small vp-muted fo-flush">{hint}</p>}</div>
      <div className="fo-table">
        <div className="fo-row fo-head" aria-hidden="true">
          {['Site', 'GFC approved', 'Initiation', 'Handover', 'Launch', ...columns].map((c) => <span key={c}>{c}</span>)}<span /></div>
        <ul>{rows.map(children)}</ul>
      </div>
    </section>
  );
}

function RunningCells({ s }) {
  const now = s.running && s.plan.stages.find((st) => !st.done);
  const late = s.released.filter((p) => p.over);
  return (<>
    <Cell label="Progress">
      <span className={`vp-pill ${s.status[0]}`}>{s.status[1]}</span>
      {now && <span className="vp-small">Stage {now.id}, {now.name}</span>}
      <span className="vp-small vp-num"><b>{Math.round(s.actual)}%</b> <span className="vp-muted">done, baseline {Math.round(s.planned)}%</span></span>
      <span className="vp-bar" aria-hidden="true"><i style={{ width: `${s.actual}%` }} /><b style={{ left: `${s.planned}%` }} /></span>
      {s.overdue.length > 0 && <span className="vp-small vp-late">{plural(s.overdue.length, 'activity', 'activities')} past the end date</span>}
      {s.lost + s.saved > 0 && <span className="vp-small vp-muted">{[s.lost && `${plural(s.lost, 'day')} lost`, s.saved && `${plural(s.saved, 'day')} saved`].filter(Boolean).join(', ')}</span>}
      {s.missing.length > 0 && <span className="vp-small vp-muted">{plural(s.missing.length, 'day')} without a report</span>}
    </Cell>
    <Cell label="Paid to vendor">
      <span className="vp-num"><b>{s.paid ? lakh(s.paid) : 'Nothing yet'}</b></span>
      <span className="vp-small vp-muted vp-num">{((s.paid / s.budget) * 100).toFixed(1)}% of {lakh(s.budget)}</span>
      {late.map((p) => <span key={p.stage.id} className="vp-small vp-late">Stage {p.stage.id} over its limit</span>)}
    </Cell>
  </>);
}

// The project supervisor's own PO is approved as it is issued. Anyone else's waits for them.
function IssuePo({ s, vendors, approves, onClose, onIssue }) {
  const [f, setF] = React.useState({ vendors: {}, siteType: s.siteType, brand: s.brand, executive: approves ? '' : s.me });
  const planFor = (siteType) => schedule({ ...s, siteType });
  const plan = planFor(f.siteType);
  const names = vendorsOf(f.vendors);
  const everyStage = names.length === 1 && plan.stages.every((st) => f.vendors[st.id]) ? names[0] : '';
  const setAll = (v) => setF({ ...f, vendors: Object.fromEntries(plan.stages.map((st) => [st.id, v])) });
  return (
    <Dialog side title={`Issue PO for ${s.name}`} onClose={onClose}>
      <form className="vp-stack" onSubmit={(e) => { e.preventDefault(); onIssue(f); }}>
        <dl className="fo-facts">
          <div><dt>GFC approved</dt><dd>{fmtDate(s.gfcOn, true)}</dd></div>
          <div><dt>Initiation date</dt><dd>{fmtDate(s.startDate, true)}</dd></div>
          <div><dt>Approved project budget</dt><dd>{inr(s.budget)}</dd></div>
        </dl>
        <label className="vp-field" htmlFor="fo-vendor">Vendor for every stage
          <select id="fo-vendor" className="vp-input" value={everyStage} onChange={(e) => setAll(e.target.value)}>
            <option value="">{names.length ? 'Different vendors, set below' : 'Choose a vendor'}</option>{vendors.map((v) => <option key={v}>{v}</option>)}</select></label>
        <div className="vp-grid vp-g4">
          <label className="vp-field" htmlFor="fo-type">Site type
            <select id="fo-type" className="vp-input" value={f.siteType} onChange={(e) => setF({ ...f, siteType: e.target.value })}>
              {Object.entries(SITE_TYPE).map(([k, l]) => <option key={k} value={k}>{l}, {planFor(k).days} days</option>)}</select></label>
          <label className="vp-field" htmlFor="fo-brand">Brand
            <select id="fo-brand" className="vp-input" value={f.brand} onChange={(e) => setF({ ...f, brand: e.target.value })}>
              <option>BTC</option><option>GOT</option></select></label>
          {approves && <label className="vp-field" htmlFor="fo-exec">Executive for the daily updates
            <select id="fo-exec" className="vp-input" required value={f.executive} onChange={(e) => setF({ ...f, executive: e.target.value })}>
              <option value="">Choose</option>{EXECUTIVES.map((v) => <option key={v}>{v}</option>)}</select></label>}
        </div>
        <div className="vp-stack" style={{ gap: 6 }}>
          <h3>Baseline from the initiation date</h3>
          <div className="vp-tbl fo-plain"><table>
            <thead><tr><th>Stage</th><th className="fo-right">Payment limit</th><th>Vendor</th></tr></thead>
            <tbody>{plan.stages.map((st) => (
              <tr key={st.id}><td>{st.id}. {st.name}<span className="vp-small vp-muted vp-num fo-block">{fmtDate(st.start)} to {fmtDate(st.end)}</span></td>
                <td className="vp-num fo-right fo-nowrap">{inr(payment(0, s.budget, st.limit).limitAmount)}<span className="vp-small vp-muted fo-block">{st.limit}%</span></td>
                <td><select className="vp-input" required aria-label={`Vendor for stage ${st.id}, ${st.name}`} value={f.vendors[st.id] || ''} onChange={(e) => setF({ ...f, vendors: { ...f.vendors, [st.id]: e.target.value } })}>
                  <option value="">Choose</option>{vendors.map((v) => <option key={v}>{v}</option>)}</select></td></tr>))}</tbody>
          </table></div>
          <p>Handover <b>{fmtDate(plan.handover, true)}</b>, launch <b>{fmtDate(plan.launch, true)}</b>, with {plural(plan.tasks.at(-1).base.days, 'day')} planned for the launch.</p>
        </div>
        <p className="vp-small vp-muted">{approves ? 'Issuing the PO approves it.' : 'The project supervisor approves the PO. Daily updates, which you fill in, and payments open after that.'} This site keeps template version {s.template.version}, even if the template changes later.</p>
        <div><button type="submit" className="vp-btn primary">{approves ? 'Issue PO' : 'Send for approval'}</button></div>
      </form>
    </Dialog>
  );
}

const FILTERS = [['all', 'All'], ['non_mall', SITE_TYPE.non_mall], ['mall', SITE_TYPE.mall]];

export default function FitoutTab() {
  const { user, role } = useSession();
  const canEdit = role === 'supervisor';
  // The sample signs both roles in as one person, so an executive is played by the first one.
  const me = canEdit ? user?.name || 'You' : EXECUTIVES[0];
  const { sites, templates, update, reset, ...sample } = useSample(me);
  const vendors = sample.vendors.filter((v) => !v.removed).map((v) => v.name);
  const [params, setParams] = useSearchParams();
  const [q, setQ] = React.useState('');
  const [type, setType] = React.useState('all');
  const [issuing, setIssuing] = React.useState(null);
  const [msg, setMsg] = React.useState('');
  const all = sites.map((s) => derive(s, me, templates, canEdit ? 'supervisor' : 'executive'));
  const open = all.find((s) => s.id === params.get('site') && s.po);
  const go = (site, tab, stage) => { setMsg(''); setParams(site ? { site, ...(tab && { tab }), ...(stage && { stage }) } : {}); };

  const unread = sum(sites, (s) => s.notices.filter((n) => !n.closedOn).length);
  const shown = all.filter((s) => (type === 'all' || s.siteType === type) && matches(s, q.trim().toLowerCase()));
  const ready = shown.filter((s) => s.canIssue);
  // The latest site comes first.
  const pending = shown.filter((s) => s.po?.status === 'pending');
  const running = shown.filter((s) => s.po?.status === 'active').sort((a, b) => b.late - a.late);
  const waiting = shown.filter((s) => !s.po && !s.canIssue);

  const issue = (s, f) => {
    const to = vendorsOf(f.vendors).join(' and ');
    update(s.id, () => ({ siteType: f.siteType, brand: f.brand, vendors: f.vendors, sentBack: null,
      executive: f.executive, po: { issuedOn: s.today, issuedBy: me, template: s.template.version, ...(canEdit ? { status: 'active', approvedOn: s.today, approvedBy: me } : { status: 'pending' }) } }),
    canEdit ? `PO issued to ${to} and approved` : `PO for ${to} sent for approval`);
    setIssuing(null); setMsg(canEdit ? `PO for ${s.name} issued to ${to}.` : `PO for ${s.name} sent to the project supervisor for approval.`);
  };
  return (
    <div className="vp-root vp-embedded fo"><div className={`vp-stack fo-page${open ? ' fo-shell' : ''}`}>
      <p className="fo-sample vp-small"><span>Sample data, kept in this browser only. You are {me}, project {canEdit ? 'supervisor' : 'executive'}.</span><button type="button" className="fo-link" onClick={() => { reset(); go(null); }}>Start over</button>
        <Link className="fo-link" to={`/business-admin-preview?tab=vendors`}>Open the business admin&#39;s side{unread > 0 && `, ${unread} to read`}</Link></p>
      {open ? (
        <FitoutSite key={open.id} s={open} vendors={vendors} executives={EXECUTIVES} panel={params.get('tab')} onPanel={(t) => go(open.id, t)} onBack={() => go(null)}
          update={(patch, text) => update(open.id, patch, text)} />
      ) : (<>
        <header className="vp-row vp-between fo-top">
          <h1 className="vp-h1">Vendor fit-out</h1>
          <div className="vp-row">
            <input type="search" className="vp-input fo-find" aria-label="Find a site by name, code, city or vendor" placeholder="Find a site or vendor" value={q} onChange={(e) => setQ(e.target.value)} />
            <div className="vp-chips" role="group" aria-label="Site type">{FILTERS.map(([k, l]) => (
              <button key={k} type="button" className="vp-chip" aria-pressed={type === k} onClick={() => setType(k)}>{l}</button>))}</div>
          </div>
        </header>
        <div role="status">{msg && <div className="vp-note ok">{msg}</div>}</div>
        <Waiting sites={all} update={update} onOpen={(id, stage) => go(id, null, stage)} />
        <Group title="PO waiting for approval" hint={canEdit ? 'Check the vendors and approve, or send it back.' : 'With the project supervisor.'} rows={pending} columns={['Project budget', '']}>
          {(s) => (
            <Row key={s.id} s={s}><Dates s={s} /><Cell label="Project budget"><span className="vp-num">{lakh(s.budget)}</span></Cell>
              <div className="fo-cell fo-act"><button type="button" className={`vp-btn${canEdit ? ' primary' : ''}`} aria-label={`${canEdit ? 'Review' : 'Open'} the PO for ${s.name}`} onClick={() => go(s.id)}>{canEdit ? 'Review PO' : 'Open PO'}</button></div></Row>)}
        </Group>
        <Group title="Ready for a PO" hint="GFC is approved and the initiation date is accepted." rows={ready} columns={['Project budget', '']}>
          {(s) => (
            <Row key={s.id} s={s}><Dates s={s} /><Cell label="Project budget"><span className="vp-num">{lakh(s.budget)}</span></Cell>
              <div className="fo-cell fo-act"><button type="button" className="vp-btn primary" aria-label={`Issue PO for ${s.name}`} onClick={() => setIssuing(s)}>Issue PO</button></div></Row>)}
        </Group>
        <Group title="With a vendor" rows={running} columns={['Progress', 'Paid to vendor']}>
          {(s) => <Row key={s.id} s={s} onOpen={() => go(s.id)}><Dates s={s} /><RunningCells s={s} /></Row>}
        </Group>
        {waiting.length > 0 && (
          <details className="fo-details"><summary><span className="fo-h2">Waiting on an earlier step <span className="vp-muted vp-num">{waiting.length}</span></span></summary>
            <ul className="fo-table">{waiting.map((s) => (
              <li key={s.id} className="fo-wait">
                <div className="fo-row-id"><b>{s.name}</b><span className="vp-small vp-muted">{[s.caCode, s.city, SITE_TYPE[s.siteType]].join(' · ')}</span></div>
                <span>{!s.gfcOn ? 'GFC drawings are still in review with Design.'
                  : s.startStatus === 'proposed' ? `GFC approved ${fmtDate(s.gfcOn)}. Initiation date ${fmtDate(s.startDate, true)} is proposed, not accepted.`
                    : 'GFC approved. The initiation date is not set.'}</span>
              </li>))}</ul></details>)}
        {!shown.length && <div className="vp-card"><p className="fo-flush">No site matches. <button type="button" className="fo-link" onClick={() => { setQ(''); setType('all'); }}>Clear the search</button></p></div>}
      </>)}
      {issuing && <IssuePo s={issuing} vendors={vendors} approves={canEdit} onClose={() => setIssuing(null)} onIssue={(f) => issue(issuing, f)} />}
    </div></div>
  );
}
