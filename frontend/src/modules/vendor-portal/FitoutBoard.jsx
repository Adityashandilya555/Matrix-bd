// skipcq: JS-0833
// Every site allocated to a fit-out vendor, for Blue Tokai's side: Project →
// Vendor fit-out and Business admin → Vendors → Ongoing fit-outs. Sites with no
// daily update or a phase past its end day are highlighted; the detail has the
// portal's three tabs, read-only: overview with the phases and their delay,
// initiation with its values, checklists and change history, and the daily log.
import React from 'react';
import { changeVendorStartDate, getVendorProjectAdmin, listVendorProjects } from '../../services/api/vendorAdminApi.js';
import ProgressCurve from './ProgressCurve.jsx';
import {
  AttentionLine, ChecklistView, FitoutTabs, InitiationHistory, PhaseTable, SITE_TYPE_LABEL, SiteFilters, StatusPill,
  attentionText, filterSites,
} from './FitoutParts.jsx';
import { fmtDate, fmtDateTime, inr, lakh, slipText } from './format.js';
import './vendor-portal.css';

const errText = (err, fallback) => err?.detail || err?.message || fallback;
const TABS = [['overview', 'Overview'], ['init', 'Initiation'], ['update', 'Daily updates']];

function StartDate({ p, onChanged }) {
  const [value, setValue] = React.useState(p.startDate || '');
  const [busy, setBusy] = React.useState(false);
  const [msg, setMsg] = React.useState(null);
  const save = async () => {
    if (!value || value === p.startDate) return;
    setBusy(true); setMsg(null);
    try { await changeVendorStartDate(p.id, value); setMsg({ tone: 'ok', text: 'Start date moved. The project start date in the Project module moved with it.' }); onChanged(); }
    catch (err) { setMsg({ tone: 'bad', text: errText(err, 'Could not move the start date.') }); }
    finally { setBusy(false); }
  };
  return (
    <div className="vp-stack" style={{ gap: 6 }}>
      <div className="vp-row" style={{ alignItems: 'flex-end' }}>
        <label className="vp-field" htmlFor={`fo-start-${p.id}`} style={{ maxWidth: 200 }}>Start date
          <input id={`fo-start-${p.id}`} className="vp-input" type="date" value={value} onChange={(e) => setValue(e.target.value)} /></label>
        <button type="button" className="vp-btn sm" disabled={busy || !value || value === p.startDate} onClick={save}>Change start date</button>
      </div>
      {msg && <div className={`vp-note ${msg.tone}`} role="status">{msg.text}</div>}
    </div>
  );
}

export function FitoutDetail({ projectId, onClose, canEdit = false }) { // skipcq: JS-0833
  const [state, setState] = React.useState({ status: 'loading' });
  const [tab, setTab] = React.useState('overview');
  const load = React.useCallback(() => {
    getVendorProjectAdmin(projectId).then((data) => setState({ status: 'ready', data }))
      .catch((err) => setState({ status: 'error', message: errText(err, 'Could not load this site.') }));
  }, [projectId]);
  React.useEffect(() => { load(); }, [load]);
  if (state.status === 'loading') return <div className="vp-card"><p className="vp-muted">Loading…</p></div>;
  if (state.status === 'error') return <div className="vp-card"><p className="vp-error">{state.message}</p></div>;
  const p = state.data;
  const why = attentionText(p);
  return (
    <div className={`vp-card${p.attention ? ' attn' : ''}`}>
      <div className="vp-row vp-between">
        <div><span className="vp-mono">{p.caCode || 'No CA code'}</span> <StatusPill status={p.scheduleStatus} /> <span className="vp-small vp-muted">{slipText(p)}</span>
          <h2 style={{ fontSize: 18, marginTop: 4 }}>{p.name}</h2>
          <div className="vp-small vp-muted">{p.vendorName} · {p.city}{p.model ? ` · ${p.model}` : ''} · {p.brand || '—'} · {SITE_TYPE_LABEL[p.siteType]} ({p.duration} days)</div></div>
        {onClose && <button type="button" className="vp-btn sm" onClick={onClose}>Close</button>}
      </div>
      {why && <div className="vp-note bad"><b>Needs attention:</b> {why}.</div>}
      <FitoutTabs tabs={TABS} tab={tab} onTab={setTab} p={p} />
      {tab === 'overview' && (<>
        <dl className="vp-kv">
          <dt>Budget (approved)</dt><dd>{inr(p.budget ?? p.poValue)}</dd>
          <dt>Accepted by vendor</dt><dd>{p.acceptedAt ? fmtDate(p.acceptedAt, true) : 'Waiting for the vendor'}</dd>
          <dt>Start</dt><dd>{fmtDate(p.startDate, true)}</dd>
          <dt>Target handover</dt><dd>{fmtDate(p.targetDate, true)}</dd>
          <dt>Forecast</dt><dd>{fmtDate(p.forecastDate, true)}</dd>
        </dl>
        {canEdit && p.status === 'active' && !(p.updates || []).length && <StartDate p={p} onChanged={load} />}
        <h3>Phases</h3>
        <PhaseTable phases={p.phases} />
        <ProgressCurve curve={p.curve} duration={p.duration} today={p.status === 'active' ? p.day : 0} />
      </>)}
      {tab === 'init' && (<>
        <div className="vp-note">{p.initiationLocked ? 'Complete. Only Blue Tokai staff on this site can change it, in the vendor portal.' : 'The vendor is still filling this in.'}</div>
        <dl className="vp-kv">
          <dt>Vendor supervisor</dt><dd>{p.supervisorName || 'Not named'}</dd>
          <dt>Supervisor phone</dt><dd>{p.supervisorPhone || '—'}</dd>
          <dt>Planned crew size</dt><dd>{p.crewSize || '—'}</dd>
          <dt>Material delivery plan</dt><dd className="vp-prewrap">{p.deliveryPlan || '—'}</dd>
        </dl>
        <h3>Mobilisation checklists</h3>
        <ChecklistView items={p.checklist} showVisibility />
        <InitiationHistory history={p.initiationHistory} />
      </>)}
      {tab === 'update' && ((p.updates || []).length ? (
        <div className="vp-tbl"><table><thead><tr><th>Date</th><th>Progress</th><th>On site</th><th>Note</th></tr></thead><tbody>
          {p.updates.map((u) => (
            <tr key={u.reportDate}><td>{fmtDate(u.reportDate)}<div className="vp-small vp-muted">Day {u.dayNo} · {fmtDateTime(u.submittedAt)}{u.submittedLate ? ' · late' : ''}</div></td>
              <td className="vp-num"><b>{Math.round(u.actualPct)}%</b></td>
              <td>{u.manpower}{u.ppeOk ? '' : ' · PPE lapse'}{u.supervisorOnSite ? '' : ' · no supervisor'}</td>
              <td>{u.note}{u.hindranceText && <div className="vp-small" style={{ color: 'var(--vp-warn)' }}>Blocker: {u.hindranceText}</div>}</td></tr>
          ))}</tbody></table></div>
      ) : <p className="vp-muted">No daily updates yet.</p>)}
    </div>
  );
}

// The list. `reloadKey` changes when the parent issued a new allocation.
export default function FitoutBoard({ canEdit = false, reloadKey = 0, emptyHint = '' }) {
  const [state, setState] = React.useState({ status: 'loading' });
  const [type, setType] = React.useState('all');
  const [attention, setAttention] = React.useState(false);
  const [open, setOpen] = React.useState(null);
  // Only the latest request may set the list: a slow earlier one would hide a
  // site that was just allocated.
  const latest = React.useRef(0);
  const load = React.useCallback(() => {
    latest.current += 1;
    const mine = latest.current;
    const set = (next) => { if (mine === latest.current) setState(next); };
    listVendorProjects().then((data) => set({ status: 'ready', data }))
      .catch((err) => set({ status: 'error', message: errText(err, 'Could not load vendor sites.') }));
  }, []);
  React.useEffect(() => { load(); }, [load, reloadKey]);

  if (state.status === 'loading') return <p className="vp-muted">Loading vendor sites…</p>;
  if (state.status === 'error') {
    return <div className="vp-card"><p className="vp-error">{state.message}</p><div><button type="button" className="vp-btn" onClick={load}>Try again</button></div></div>;
  }
  const all = state.data?.projects || [];
  const rows = filterSites(all, type, attention);
  return (
    <div className="vp-stack">
      <SiteFilters rows={all} type={type} onType={setType} attention={attention} onAttention={setAttention} />
      {rows.length ? (
        <div className="vp-tbl"><table><thead><tr><th>Site</th><th>Vendor</th><th>Status</th><th>Day</th><th>Actual / plan</th><th>Variance</th><th>Last update</th><th>Budget</th><th /></tr></thead><tbody>
          {rows.map((p) => (
            <tr key={p.id} className={p.attention ? 'attn' : undefined}>
              <td><span className="vp-mono">{p.caCode || '—'}</span><br />{p.name}<div className="vp-small vp-muted">{p.city} · {SITE_TYPE_LABEL[p.siteType]}</div><AttentionLine p={p} /></td>
              <td>{p.vendorName}</td><td><StatusPill status={p.scheduleStatus} /></td>
              <td className="vp-num">{p.day >= 1 ? `${p.day}/${p.duration}` : '—'}</td>
              <td className="vp-num">{Math.round(p.actualPct)}% / {Math.round(p.plannedPct)}%</td>
              <td>{slipText(p) || '—'}</td><td>{p.lastUpdate ? fmtDate(p.lastUpdate) : '—'}</td>
              <td className="vp-num">{lakh(p.budget ?? p.poValue)}</td>
              <td><button type="button" className="vp-btn sm" onClick={() => setOpen(p.id)}>Open</button></td></tr>
          ))}
        </tbody></table></div>
      ) : <div className="vp-card"><p className="vp-muted">{all.length ? 'No sites match these filters.' : `No vendor sites yet.${emptyHint ? ` ${emptyHint}` : ''}`}</p></div>}
      {open && <FitoutDetail key={open} projectId={open} canEdit={canEdit} onClose={() => { setOpen(null); load(); }} />}
    </div>
  );
}
