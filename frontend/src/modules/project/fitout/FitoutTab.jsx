// skipcq: JS-0833
// Project module → Vendor fit-out, redesigned around the Projects Tracker
// template. LOCALHOST SAMPLE: sample.js supplies made-up sites and keeps edits
// in this browser; AppRouter serves this page in development only.
//
// The list groups sites by what they need: a PO (GFC approved and initiation
// date accepted), nothing yet (work under way), or an earlier step. The open
// site and its tab live in the URL, so both can be linked to and Back works.
import React from 'react';
import { useSearchParams } from 'react-router-dom';
import { useSession } from '../../../state/SessionContext.jsx';
import Icon from '../../shared/primitives/Icon.jsx';
import { Dialog } from '../../vendor-portal/FitoutParts.jsx';
import { fmtDate, inr, lakh } from '../../vendor-portal/format.js';
import FitoutSite from './FitoutSite.jsx';
import { addDays, daysBetween, daysLate, forecast, lateText, localToday, overdue, payment, plannedPct, plural, reported, schedule, SITE_TYPE, sum, vendorsOf, workOf } from './plan.js';
import { useSampleSites, VENDORS } from './sample.js';
import '../../vendor-portal/vendor-portal.css';
import './fitout.css';

// Late or not is decided by the baseline launch date alone.
function statusOf(site, plan, actual, late, today) {
  if (site.po.status === 'pending') return ['warn', 'Waiting for approval'];
  if (actual >= 100) return [late > 0 ? 'warn' : 'ok', `Complete, ${lateText(late)}`];
  const wait = daysBetween(today, plan.start);
  if (wait > 0) return ['muted', `Starts in ${plural(wait, 'day')}`];
  const text = lateText(late);
  return [late > 3 ? 'bad' : late > 0 ? 'warn' : 'ok', text[0].toUpperCase() + text.slice(1)];
}

// Working days without a report, newest first, up to yesterday or the last finish.
function missingDays(site, plan, today) {
  const end = plan.tasks.every((t) => t.doneOn) ? plan.tasks.map((t) => t.doneOn).sort().at(-1) : addDays(today, -1);
  const out = [];
  for (let on = end; on >= site.startDate; on = addDays(on, -1)) if (!site.reports.some((r) => r.on === on)) out.push(on);
  return out;
}

// Everything the screens show about a site, worked out from what was entered.
function derive(site, me) {
  const today = localToday();
  const work = workOf(site.reports);
  const plan = site.startDate ? schedule(site.siteType, site.startDate, work) : null;
  // People report the progress; only a stage with every activity finished is full.
  const progress = plan ? Object.fromEntries(plan.stages.map((s) => [s.id, s.done ? s.limit : Math.min(reported(site.reports, s.id), s.limit - 1)])) : {};
  const actual = sum(Object.values(progress), (x) => x);
  const released = plan ? plan.stages.filter((s) => site.payments[s.id]?.releasedOn)
    .map((s) => ({ stage: s, ...site.payments[s.id], ...payment(site.payments[s.id].amount, site.budget, s.limit) })) : [];
  const day = plan ? daysBetween(plan.start, today) + 1 : 0;
  const begun = site.po?.status === 'active' && day >= 1;
  const running = begun && actual < 100;
  const expected = begun ? forecast(site.siteType, site.startDate, work, today) : plan;
  const late = begun ? daysLate(expected) : 0;
  return {
    ...site, me, today, plan, progress, actual, day, released, running, late,
    lost: expected?.lost || 0, saved: expected?.saved || 0, vendorNames: vendorsOf(site.vendors),
    overdue: running ? overdue(plan, today) : [],
    missing: begun ? missingDays(site, plan, today) : [],
    paid: sum(released, (p) => p.amount),
    overBy: sum(released, (p) => p.overBy),
    planned: plan ? plannedPct(plan, day) : 0,
    status: plan && site.po ? statusOf(site, plan, actual, late, today) : null,
    canIssue: !site.po && Boolean(site.gfcOn) && site.startStatus === 'approved',
  };
}

const matches = (s, q) => [s.caCode, s.name, s.city, ...s.vendorNames].some((v) => (v || '').toLowerCase().includes(q));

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
    <DateCell key={k} label={k === 'handover' ? 'Handover' : 'Launch'} date={s.plan?.[k]} note={s.plan && s.plan[k] !== s.plan.base[k] && `Baseline ${fmtDate(s.plan.base[k])}`} />))}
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
  const late = s.released.filter((p) => p.over);
  return (<>
    <Cell label="Progress">
      <span className={`vp-pill ${s.status[0]}`}>{s.status[1]}</span>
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

function IssuePo({ s, onClose, onIssue }) {
  const [f, setF] = React.useState({ vendors: {}, siteType: s.siteType, brand: s.brand });
  const plan = schedule(f.siteType, s.startDate);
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
            <option value="">{names.length ? 'Different vendors, set below' : 'Choose a vendor'}</option>{VENDORS.map((v) => <option key={v}>{v}</option>)}</select></label>
        <div className="vp-grid vp-g4">
          <label className="vp-field" htmlFor="fo-type">Site type
            <select id="fo-type" className="vp-input" value={f.siteType} onChange={(e) => setF({ ...f, siteType: e.target.value })}>
              <option value="non_mall">Non-mall, 45 days</option><option value="mall">Mall, 60 days</option></select></label>
          <label className="vp-field" htmlFor="fo-brand">Brand
            <select id="fo-brand" className="vp-input" value={f.brand} onChange={(e) => setF({ ...f, brand: e.target.value })}>
              <option>BTC</option><option>GOT</option></select></label>
        </div>
        <div className="vp-stack" style={{ gap: 6 }}>
          <h3>Baseline from the initiation date</h3>
          <div className="vp-tbl fo-plain"><table>
            <thead><tr><th>Stage</th><th className="fo-right">Payment limit</th><th>Vendor</th></tr></thead>
            <tbody>{plan.stages.map((st) => (
              <tr key={st.id}><td>{st.id}. {st.name}<span className="vp-small vp-muted vp-num fo-block">{fmtDate(st.start)} to {fmtDate(st.end)}</span></td>
                <td className="vp-num fo-right fo-nowrap">{inr(payment(0, s.budget, st.limit).limitAmount)}<span className="vp-small vp-muted fo-block">{st.limit}%</span></td>
                <td><select className="vp-input" required aria-label={`Vendor for stage ${st.id}, ${st.name}`} value={f.vendors[st.id] || ''} onChange={(e) => setF({ ...f, vendors: { ...f.vendors, [st.id]: e.target.value } })}>
                  <option value="">Choose</option>{VENDORS.map((v) => <option key={v}>{v}</option>)}</select></td></tr>))}</tbody>
          </table></div>
          <p>Handover <b>{fmtDate(plan.handover, true)}</b>, launch <b>{fmtDate(plan.launch, true)}</b>, with two days planned for the launch.</p>
        </div>
        <p className="vp-small vp-muted">The business admin keeps the vendor list and approves the PO. Daily reports and payments open after that.</p>
        <div><button type="submit" className="vp-btn primary">Issue PO</button></div>
      </form>
    </Dialog>
  );
}

// Stands in for the business admin's own screen: they are told, they approve
// nothing here, and a notification stays until they close it.
function AdminNotices({ sites, onOpen, onClose }) {
  const open = sites.flatMap((s) => s.notices.filter((n) => !n.closedOn).map((n) => ({ ...n, s })));
  return (
    <details className="fo-details"><summary><span className="fo-h2">Sample: the business admin&#39;s notifications <span className="vp-muted vp-num">{open.length}</span></span></summary>
      {open.length ? <ul className="fo-table">{open.map((n) => (
        <li key={`${n.s.id}-${n.id}`} className="fo-wait">
          <div className="fo-row-id"><b><button type="button" className="fo-link" onClick={() => onOpen(n.s)}>{n.s.name}</button></b><span className="vp-small vp-muted">{fmtDate(n.on, true)}, {n.by}</span></div>
          <span>{n.text}</span>
          <button type="button" className="vp-btn" aria-label={`Close the notification about ${n.s.name}`} onClick={() => onClose(n.s, n)}>Close</button>
        </li>))}</ul> : <p className="vp-muted">Nothing to read.</p>}
    </details>
  );
}

const FILTERS = [['all', 'All'], ['non_mall', SITE_TYPE.non_mall], ['mall', SITE_TYPE.mall]];

export default function FitoutTab() {
  const { user, role } = useSession();
  const me = user?.name || 'You';
  const { sites, update, reset } = useSampleSites(me);
  const [params, setParams] = useSearchParams();
  const [q, setQ] = React.useState('');
  const [type, setType] = React.useState('all');
  const [issuing, setIssuing] = React.useState(null);
  const [msg, setMsg] = React.useState('');
  const canEdit = role === 'supervisor';
  const all = sites.map((s) => derive(s, me));
  const open = all.find((s) => s.id === params.get('site') && s.po);
  const go = (site, tab) => { setMsg(''); setParams(site ? { site, ...(tab ? { tab } : {}) } : {}); };

  const shown = all.filter((s) => (type === 'all' || s.siteType === type) && matches(s, q.trim().toLowerCase()));
  const ready = shown.filter((s) => s.canIssue);
  // The latest site comes first.
  const running = shown.filter((s) => s.po).sort((a, b) => b.late - a.late);
  const waiting = shown.filter((s) => !s.po && !s.canIssue);

  const issue = (s, f) => {
    const to = vendorsOf(f.vendors).join(' and ');
    update(s.id, () => ({ siteType: f.siteType, brand: f.brand, vendors: f.vendors, po: { issuedOn: s.today, issuedBy: me, status: 'pending' } }),
      `PO issued to ${to}, waiting for the business admin`);
    setIssuing(null); setMsg(`PO for ${s.name} issued to ${to}. It is with the business admin for approval.`);
  };
  const accept = (s) => {
    update(s.id, () => ({ startStatus: 'approved' }), `Initiation date ${fmtDate(s.startDate, true)} accepted`);
    setMsg(`Initiation date accepted. ${s.name} is ready for a PO.`);
  };

  return (
    <div className="vp-root vp-embedded fo"><div className="vp-stack fo-page">
      <p className="fo-sample vp-small">Sample data, kept in this browser only. <button type="button" className="fo-link" onClick={() => { reset(); go(null); }}>Start over</button></p>
      {open ? (
        <FitoutSite key={open.id} s={open} canEdit={canEdit} tab={params.get('tab') || (open.running ? 'report' : 'stages')} onTab={(t) => go(open.id, t)} onBack={() => go(null)}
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
        <Group title="Ready for a PO" hint="GFC is approved and the initiation date is accepted." rows={ready} columns={['Project budget', '']}>
          {(s) => (
            <Row key={s.id} s={s}><Dates s={s} /><Cell label="Project budget"><span className="vp-num">{inr(s.budget)}</span></Cell>
              <div className="fo-cell fo-act">{canEdit && <button type="button" className="vp-btn primary" aria-label={`Issue PO for ${s.name}`} onClick={() => setIssuing(s)}>Issue PO</button>}</div></Row>)}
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
                {canEdit && s.gfcOn && s.startStatus === 'proposed' && <button type="button" className="vp-btn" aria-label={`Accept the initiation date for ${s.name}`} onClick={() => accept(s)}>Accept date</button>}
              </li>))}</ul></details>)}
        <AdminNotices sites={all} onOpen={(s) => go(s.id)} onClose={(s, n) => update(s.id, (x) => ({ notices: x.notices.map((y) => (y.id === n.id ? { ...y, closedOn: s.today } : y)) }), 'Business admin read and closed a notification')} />
        {!shown.length && <div className="vp-card"><p className="fo-flush">No site matches. <button type="button" className="fo-link" onClick={() => { setQ(''); setType('all'); }}>Clear the search</button></p></div>}
      </>)}
      {issuing && <IssuePo s={issuing} onClose={() => setIssuing(null)} onIssue={(f) => issue(issuing, f)} />}
    </div></div>
  );
}
