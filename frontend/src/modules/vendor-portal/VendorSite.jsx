// skipcq: JS-0833
// One allocated site, view only: Overview, Initiation (acceptance, people,
// delivery plan, mobilisation checklist, change history) and Daily update (the
// log). Nothing is entered in the vendor portal, by the vendor team or by Blue
// Tokai staff; the server refuses it too (vendor_portal.read_only).
// The log shows both sides' reports for each day; Blue Tokai's is the one that
// counts for progress (the vendor's on a day Blue Tokai didn't file). Each side
// only receives the checklist items the business admin made visible to it.
import React from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { getVendorProject, listVendorUpdates } from '../../services/api/vendorPortalApi.js';
import ProgressCurve from './ProgressCurve.jsx';
import { AttentionLine, ChecklistView, FitoutTabs, InitiationHistory, PhaseTable, SITE_TYPE_LABEL, StatusPill } from './FitoutParts.jsx';
import { fmtDate, fmtDateTime, inr, slipText } from './format.js';

const TABS = [['overview', 'Overview'], ['init', 'Initiation'], ['update', 'Daily update']];
const errText = (err, fallback) => err?.detail || err?.message || fallback;

function Overview({ p }) {
  return (
    <>
      {p.attention && <div className="vp-note bad"><b>Needs attention.</b> <AttentionLine p={p} /></div>}
      {p.scheduleStatus === 'late' && <div className="vp-note bad"><b>Late.</b> {slipText(p)}{p.daysPastTarget > 0 ? `, ${p.daysPastTarget} days past the target handover` : ''}.</div>}
      {p.scheduleStatus === 'risk' && <div className="vp-note warn"><b>At risk.</b> {slipText(p)}. Agree a catch-up plan with your project lead.</div>}
      <div className="vp-grid vp-g2">
        <div className="vp-card"><h3>Key dates</h3>
          <dl className="vp-kv">
            <dt>Approved budget</dt><dd>{p.budget != null ? inr(p.budget) : '—'}</dd>
            <dt>Allocated</dt><dd>{fmtDate(p.poDate, true)}</dd>
            <dt>Start</dt><dd>{fmtDate(p.startDate, true)}</dd>
            <dt>Standard duration</dt><dd>{p.duration} days ({p.siteType === 'mall' ? 'mall' : 'non-mall'})</dd>
            <dt><b>Target handover</b></dt><dd><b>{fmtDate(p.targetDate, true)}</b></dd>
            <dt>Forecast</dt><dd>{fmtDate(p.forecastDate, true)}</dd>
          </dl>
        </div>
        <div className="vp-card"><h3>Phases</h3>
          <PhaseTable phases={p.phases} />
        </div>
      </div>
      <div className="vp-card"><h3>Planned vs actual</h3><ProgressCurve curve={p.curve} duration={p.duration} today={p.status === 'active' ? p.day : 0} /></div>
    </>
  );
}

function Detail({ label, value }) {
  return <div className="vp-field"><dt>{label}</dt><dd className="vp-value">{value || 'Not filled in yet'}</dd></div>;
}

function Initiation({ p }) {
  return (
    <div className="vp-grid vp-g2">
      <div className="vp-card"><h3>1 · Site acceptance</h3>
        {p.acceptedAt
          ? <div className="vp-note ok">Accepted on {fmtDate(p.acceptedAt, true)}. Start date {fmtDate(p.startDate, true)}.</div>
          : <div className="vp-note warn">Not accepted yet. Start date {fmtDate(p.startDate, true)}.</div>}
      </div>
      <div className="vp-card"><h3>2 · People on site</h3>
        <dl className="vp-fields">
          <Detail label="Named full-time supervisor" value={p.supervisorName} />
          <Detail label="Supervisor phone" value={p.supervisorPhone} />
          <Detail label="Planned crew size" value={p.crewSize} />
        </dl>
      </div>
      <div className="vp-card"><h3>3 · Material delivery plan</h3>
        <dl className="vp-fields"><Detail label="Lots and delivery days" value={p.deliveryPlan} /></dl>
      </div>
      <div className="vp-card"><h3>4 · Mobilisation checklist</h3>
        {p.checklist?.length ? <ChecklistView items={p.checklist} /> : <p className="vp-small vp-muted">No checklist items are shown to you.</p>}
      </div>
      <div style={{ gridColumn: '1 / -1' }}><InitiationHistory history={p.initiationHistory} /></div>
    </div>
  );
}

const sideLabel = (side, vendorName) => (side === 'client' ? 'Blue Tokai site team' : (vendorName || 'Vendor team'));

// One side's report for a day, in the log.
function SideReport({ r, vendorName, counts }) {
  return (
    <div className="vp-side-report">
      <div className="vp-row vp-between">
        <span className="vp-small"><b>{sideLabel(r.side, vendorName)}</b>{counts && <span className="vp-pill ok" style={{ marginLeft: 8 }}>Counts</span>}</span>
        <span className="vp-num vp-small"><b>{Math.round(r.actualPct)}%</b> <span className="vp-muted">plan {Math.round(r.plannedPct)}%</span></span>
      </div>
      <div>{r.note}</div>
      <div className="vp-small vp-muted">{r.manpower} on site{r.supervisorOnSite ? '' : ' · no supervisor'}{r.ppeOk ? '' : ' · PPE lapse'}{r.material ? ` · Material: ${r.material}` : ''} · {r.submittedByName ? `${r.submittedByName}, ` : ''}{fmtDateTime(r.submittedAt)}{r.submittedLate ? ' (after cutoff)' : ''}</div>
      {r.hindranceText && <div className="vp-small" style={{ color: 'var(--vp-warn)' }}>Blocker: {r.hindranceText}</div>}
    </div>
  );
}

function UpdateLog({ p }) {
  const [log, setLog] = React.useState({ status: 'loading' });
  React.useEffect(() => {
    let live = true;
    listVendorUpdates(p.id).then((data) => { if (live) setLog({ status: 'ready', data }); })
      .catch((err) => { if (live) setLog({ status: 'error', message: errText(err, 'Could not load the update log.') }); });
    return () => { live = false; };
  }, [p.id]);
  return (
    <div className="vp-card">
      <div className="vp-row vp-between"><h3>Update log</h3>
        {log.status === 'ready' && <span className="vp-small vp-muted">{log.data.submittedDays} of {log.data.expectedDays} days on record</span>}</div>
      {log.status === 'loading' && <p className="vp-muted" role="status">Loading…</p>}
      {log.status === 'error' && <p className="vp-error" role="alert">{log.message}</p>}
      {log.status === 'ready' && (log.data.entries?.length ? (
        <div className="vp-log">{log.data.entries.map((u) => (u.missed
          ? <div key={u.reportDate} className="vp-logi miss"><div><b>{fmtDate(u.reportDate)}</b><div className="vp-small">Day {u.dayNo}</div></div><div><b>No update.</b> Counted as no progress.</div></div>
          : u.reports?.length ? (
            <div key={u.reportDate} className="vp-logi"><div><b>{fmtDate(u.reportDate)}</b><div className="vp-small vp-muted">Day {u.dayNo}</div></div>
              <div className="vp-side-reports">
                {u.reports.map((r) => <SideReport key={r.side} r={r} vendorName={p.vendorName} counts={u.reports.length > 1 && r.side === u.countedSide} />)}
              </div></div>
          ) : (
            <div key={u.reportDate} className="vp-logi"><div><b>{fmtDate(u.reportDate)}</b><div className="vp-small vp-muted">Day {u.dayNo}</div></div>
              <div><div className="vp-row vp-between"><span>{u.note}</span><span className="vp-num vp-small"><b>{Math.round(u.actualPct)}%</b> <span className="vp-muted">plan {Math.round(u.plannedPct)}%</span></span></div>
                <div className="vp-small vp-muted">{u.manpower} on site{u.supervisorOnSite ? '' : ' · no supervisor'}{u.ppeOk ? '' : ' · PPE lapse'}{u.material ? ` · Material: ${u.material}` : ''} · submitted {fmtDateTime(u.submittedAt)}{u.submittedLate ? ' (after cutoff)' : ''}</div>
                {u.hindranceText && <div className="vp-small" style={{ color: 'var(--vp-warn)' }}>Blocker: {u.hindranceText}</div>}</div></div>
          )))}
        </div>
      ) : <p className="vp-muted">No updates yet.</p>)}
    </div>
  );
}

export default function VendorSite() {
  const { projectId } = useParams();
  const [params, setParams] = useSearchParams();
  const navigate = useNavigate();
  const tab = TABS.some(([k]) => k === params.get('tab')) ? params.get('tab') : 'overview';
  const [state, setState] = React.useState({ status: 'loading' });

  const load = React.useCallback(() => {
    getVendorProject(projectId).then((data) => setState({ status: 'ready', data }))
      .catch((err) => setState({ status: 'error', notFound: err?.status === 404, message: errText(err, 'Could not load this site.') }));
  }, [projectId]);
  React.useEffect(() => { load(); }, [load]);

  if (state.status === 'loading') return <p className="vp-muted">Loading site…</p>;
  if (state.status === 'error') {
    return (
      <div className="vp-card"><h2>{state.notFound ? 'Site not found' : 'Could not load this site'}</h2>
        <p className="vp-muted">{state.notFound ? 'It may not be allocated to you.' : state.message}</p>
        <div><button type="button" className="vp-btn" onClick={() => navigate('/vendor')}>Back to my sites</button></div></div>
    );
  }
  const p = state.data;
  return (
    <div className="vp-stack">
      <button type="button" className="vp-btn sm" style={{ justifySelf: 'start' }} onClick={() => navigate('/vendor')}>← My sites</button>
      <div className="vp-row vp-between" style={{ alignItems: 'flex-end' }}>
        <div><div className="vp-row"><span className="vp-mono">{p.caCode || 'No CA code'}</span><StatusPill status={p.scheduleStatus} /><span className="vp-small vp-muted">{slipText(p)}</span></div>
          <h1 className="vp-h1">{p.name}</h1><div className="vp-small vp-muted">{p.audience === 'client' && p.vendorName ? `${p.vendorName} · ` : ''}{p.city} · {p.brand || '—'} · {SITE_TYPE_LABEL[p.siteType]}{p.model ? ` · ${p.model}` : ''}</div></div>
        <div className="vp-row" style={{ gap: 22 }}>
          <div><div className="vp-eyebrow">Progress</div><div className="vp-num"><b style={{ fontSize: 18 }}>{Math.round(p.actualPct)}%</b> <span className="vp-muted">plan {Math.round(p.plannedPct)}%</span></div></div>
          <div><div className="vp-eyebrow">Day</div><div className="vp-num"><b style={{ fontSize: 18 }}>{p.day >= 1 ? p.day : '–'}</b> <span className="vp-muted">of {p.duration}</span></div></div>
          <div><div className="vp-eyebrow">Handover</div><div className="vp-num"><b style={{ fontSize: 18 }}>{fmtDate(p.targetDate)}</b></div></div>
        </div>
      </div>
      <FitoutTabs key={p.id} tabs={TABS} tab={tab} p={p} onTab={(k) => setParams(k === 'overview' ? {} : { tab: k })} />
      {tab === 'overview' && <Overview p={p} />}
      {tab === 'init' && <Initiation p={p} />}
      {tab === 'update' && <UpdateLog key={p.id} p={p} />}
    </div>
  );
}
