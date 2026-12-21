// skipcq: JS-0833
// One allocated site: Overview, Initiation (accept the site, people, delivery
// plan, mobilisation checklist) and Daily update (today's report + the log).
// Plan phases, checklist items and the daily cutoff come from the workspace's
// vendor settings; the server computes every progress and status figure.
// Who does what: the vendor team accepts the site, fills in people and the
// delivery plan and ticks vendor items. Once every detail is in, they show as
// values and only the client's (Blue Tokai) staff change them; each change is
// listed under the tab for both sides. Blue Tokai staff also tick their own
// items. Both sides file their own daily report; the log shows both for each
// day, and Blue Tokai's is the one that counts for progress (the vendor's on a
// day Blue Tokai didn't file). Each side only receives the checklist items the
// business admin made visible to it.
import React from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import {
  acceptVendorPo, getVendorProject, listVendorUpdates, saveVendorInitiation, submitVendorUpdate,
} from '../../services/api/vendorPortalApi.js';
import ProgressCurve from './ProgressCurve.jsx';
import { AttentionLine, FitoutTabs, InitiationHistory, PhaseTable, SITE_TYPE_LABEL, StatusPill } from './FitoutParts.jsx';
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

function CheckGroup({ title, items, checks, onToggle, editable }) {
  if (!items.length) return null;
  return (
    <>
      <div className="vp-eyebrow" style={{ marginTop: 6 }}>{title}</div>
      {items.map((c) => (
        <label key={c.itemId} className="vp-check">
          <input type="checkbox" checked={Boolean(editable ? checks[c.itemId] : c.checked)} disabled={!editable} readOnly={!editable}
            onChange={editable ? (e) => onToggle(c.itemId, e.target.checked) : undefined} /><span>{c.label}</span></label>
      ))}
    </>
  );
}

// An input while this side may change the value, plain text when it may not.
function Detail({ id, label, value, editable, children }) {
  return editable
    ? <label className="vp-field" htmlFor={id}>{label}{children}</label>
    : <div className="vp-field">{label}<div className="vp-value">{value || 'Not filled in yet'}</div></div>;
}

const initiationForm = (p) => ({
  supervisorName: p.supervisorName || '', supervisorPhone: p.supervisorPhone || '',
  crewSize: p.crewSize || 10, deliveryPlan: p.deliveryPlan || '',
  checks: Object.fromEntries((p.checklist || []).map((c) => [c.itemId, Boolean(c.checked)])),
});

function Initiation({ p, onSaved }) {
  const isClient = p.audience === 'client';
  // The vendor fills it in once; from then on only the client's team changes it.
  const canEdit = isClient === Boolean(p.initiationLocked);
  const accepted = Boolean(p.acceptedAt);
  const [f, setF] = React.useState(() => initiationForm(p));
  React.useEffect(() => { setF(initiationForm(p)); }, [p]);
  const [busy, setBusy] = React.useState(false);
  const [msg, setMsg] = React.useState(null);
  const set = (k) => (e) => setF((x) => ({ ...x, [k]: e.target.value }));
  const toggle = (id, v) => setF((x) => ({ ...x, checks: { ...x.checks, [id]: v } }));
  const vendorItems = (p.checklist || []).filter((c) => c.kind === 'mobilisation_vendor');
  const brandItems = (p.checklist || []).filter((c) => c.kind === 'mobilisation_brand');

  // Only what this person changed, so a save never undoes someone else's.
  const changes = () => {
    const out = {};
    if (canEdit) {
      for (const k of ['supervisorName', 'supervisorPhone', 'deliveryPlan']) if (f[k].trim() !== (p[k] || '')) out[k] = f[k];
      if (Number(f.crewSize) !== p.crewSize) out.crewSize = Number(f.crewSize) || null;
    }
    const mine = [...(canEdit ? vendorItems : []), ...(isClient ? brandItems : [])];
    const ticks = mine.filter((c) => f.checks[c.itemId] !== Boolean(c.checked)).map((c) => [c.itemId, f.checks[c.itemId]]);
    if (ticks.length) out.checks = Object.fromEntries(ticks);
    return out;
  };
  const accept = async () => {
    setBusy(true); setMsg(null);
    try { await acceptVendorPo(p.id); setMsg({ tone: 'ok', text: 'Site accepted. Daily updates open on the start date.' }); onSaved(); }
    catch (err) { setMsg({ tone: 'bad', text: errText(err, 'Could not accept the site.') }); }
    finally { setBusy(false); }
  };
  const save = async (e) => {
    e.preventDefault();
    const body = changes();
    if (!Object.keys(body).length) { setMsg({ tone: 'ok', text: 'Nothing to save.' }); return; }
    setBusy(true); setMsg(null);
    try { await saveVendorInitiation(p.id, body); setMsg({ tone: 'ok', text: 'Saved.' }); onSaved(); }
    catch (err) { setMsg({ tone: 'bad', text: errText(err, 'Could not save.') }); }
    finally { setBusy(false); }
  };
  const note = isClient
    ? (p.initiationLocked ? 'The vendor filled these in. You can change them and both checklists; every change is listed below for the vendor too.'
      : 'The vendor is still filling these in. You can change them once all four details are in.')
    : (p.initiationLocked ? "These details are complete. Only your client's team can change them now; every change is listed below."
      : "Tick your checks first. Once all four details (supervisor, phone, crew size, delivery plan) are saved, only your client's team can change this page.");

  return (
    <form className="vp-grid vp-g2" onSubmit={save}>
      <div className="vp-note" style={{ gridColumn: '1 / -1' }}>{note}</div>
      <div className="vp-card"><h3>1 · Site acceptance</h3>
        {accepted
          ? <div className="vp-note ok">Accepted on {fmtDate(p.acceptedAt, true)}. Start date {fmtDate(p.startDate, true)}.</div>
          : isClient
            ? <div className="vp-note warn">Waiting for the vendor to accept by {fmtDate(p.acceptBy, true)}. Start date {fmtDate(p.startDate, true)}.</div>
            : (<>
                <p className="vp-small vp-muted">The project start date is {fmtDate(p.startDate, true)}, as agreed with the client. Accept the site by {fmtDate(p.acceptBy, true)}.</p>
                <div><button type="button" className="vp-btn primary" disabled={busy} onClick={accept}>Accept site</button></div>
              </>)}
      </div>
      <div className="vp-card"><h3>2 · People on site</h3>
        <Detail id="vp-sup" label="Named full-time supervisor" value={p.supervisorName} editable={canEdit}><input id="vp-sup" className="vp-input" maxLength={120} value={f.supervisorName} onChange={set('supervisorName')} placeholder="Full name" /></Detail>
        <Detail id="vp-ph" label="Supervisor phone" value={p.supervisorPhone} editable={canEdit}><input id="vp-ph" className="vp-input" type="tel" maxLength={40} value={f.supervisorPhone} onChange={set('supervisorPhone')} /></Detail>
        <Detail id="vp-crew" label="Planned crew size" value={p.crewSize} editable={canEdit}><input id="vp-crew" className="vp-input" type="number" min="1" max="500" value={f.crewSize} onChange={set('crewSize')} /></Detail>
      </div>
      <div className="vp-card"><h3>3 · Material delivery plan</h3>
        <Detail id="vp-dp" label="Lots and delivery days" value={p.deliveryPlan} editable={canEdit}><textarea id="vp-dp" className="vp-input" maxLength={4000} value={f.deliveryPlan} onChange={set('deliveryPlan')} placeholder="Lot 1 (D1): …" /></Detail>
      </div>
      <div className="vp-card"><h3>4 · Mobilisation checklist</h3>
        <CheckGroup title={isClient ? 'Vendor checks' : 'Your checks'} items={vendorItems} checks={f.checks} onToggle={toggle} editable={canEdit} />
        <CheckGroup title={isClient ? 'Your checks (Blue Tokai)' : 'Client checks'} items={brandItems} checks={f.checks} onToggle={toggle} editable={isClient} />
        {!vendorItems.length && !brandItems.length && <p className="vp-small vp-muted">No checklist items are shown to you.</p>}
      </div>
      {(canEdit || (isClient && brandItems.length > 0) || msg) && (
        <div className="vp-row" style={{ gridColumn: '1 / -1' }}>
          {(canEdit || isClient) && <button type="submit" className="vp-btn primary" disabled={busy}>{canEdit ? 'Save initiation details' : 'Save checklist'}</button>}
          {msg && <span className={`vp-small ${msg.tone === 'bad' ? 'vp-error' : 'vp-muted'}`} role="status">{msg.text}</span>}
        </div>
      )}
      <div style={{ gridColumn: '1 / -1' }}><InitiationHistory history={p.initiationHistory} /></div>
    </form>
  );
}

export const sideLabel = (side, vendorName) => (side === 'client' ? 'Blue Tokai site team' : (vendorName || 'Vendor team'));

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

function DailyUpdate({ p, onSaved }) {
  const today = p.today || null;
  const base = today?.progress || p.lastProgress || {};
  const [prog, setProg] = React.useState(() => Object.fromEntries((p.phases || []).map((ph) => [ph.phaseKey, Number(base[ph.phaseKey]) || 0])));
  const [f, setF] = React.useState({
    manpower: today?.manpower ?? p.crewSize ?? 10, material: today?.material || '', note: today?.note || '',
    supervisorOnSite: today ? Boolean(today.supervisorOnSite) : true, ppeOk: today ? Boolean(today.ppeOk) : true, hindranceText: '',
  });
  const [log, setLog] = React.useState({ status: 'loading' });
  const [busy, setBusy] = React.useState(false);
  const [msg, setMsg] = React.useState(null);

  const loadLog = React.useCallback(() => {
    listVendorUpdates(p.id).then((data) => setLog({ status: 'ready', data }))
      .catch((err) => setLog({ status: 'error', message: errText(err, 'Could not load the update log.') }));
  }, [p.id]);
  React.useEffect(() => { loadLog(); }, [loadLog]);

  const submit = async (e) => {
    e.preventDefault();
    setBusy(true); setMsg(null);
    try {
      await submitVendorUpdate(p.id, { ...f, manpower: Number(f.manpower) || 0, progress: prog });
      setMsg({ tone: 'ok', text: 'Daily update submitted.' });
      setF((x) => ({ ...x, hindranceText: '' }));
      onSaved(); loadLog();
    } catch (err) { setMsg({ tone: 'bad', text: errText(err, 'Could not submit the update.') }); }
    finally { setBusy(false); }
  };
  const visible = (p.phases || []).filter((ph) => ph.startDay <= Math.min(p.day, p.duration) + 3 || (prog[ph.phaseKey] || 0) > 0);

  return (
    <>
      {!p.canSubmitUpdate && (
        <div className="vp-note">Daily updates are not open for this site.</div>
      )}
      {p.canSubmitUpdate && (p.updatesOpen ? (
        <form className="vp-card" onSubmit={submit}>
          <div className="vp-row vp-between"><h3>Your report · Day {p.day} <span className="vp-small vp-muted" style={{ fontWeight: 500 }}>({sideLabel(p.audience, p.vendorName)})</span></h3>
            {today ? <span className="vp-pill ok">Submitted {fmtDateTime(today.submittedAt)}</span>
              : <span className={`vp-pill ${p.pastCutoff ? 'bad' : 'warn'}`}>{p.pastCutoff ? 'Overdue' : `Due by ${p.cutoffLocal}`}</span>}
          </div>
          <p className="vp-small vp-muted">Move each activity to its cumulative % complete as of today. Both sides file their own report and both show in the log below; Blue Tokai&apos;s report counts for progress, and the vendor&apos;s counts on a day Blue Tokai doesn&apos;t file.</p>
          {visible.map((ph) => (
            <div key={ph.phaseKey} className="vp-phase">
              <label htmlFor={`vp-pr-${ph.phaseKey}`}><b>{ph.name}</b><div className="vp-small vp-muted">D{ph.startDay}–{ph.endDay} · plan today {Math.round(ph.plannedPct)}%</div>
                <input id={`vp-pr-${ph.phaseKey}`} type="range" min="0" max="100" step="5" value={prog[ph.phaseKey] || 0}
                  onChange={(e) => setProg((x) => ({ ...x, [ph.phaseKey]: Number(e.target.value) }))} /></label>
              <b className="vp-num" style={{ textAlign: 'right', fontSize: 18 }}>{prog[ph.phaseKey] || 0}%</b>
            </div>
          ))}
          <div className="vp-grid vp-g2">
            <label className="vp-field" htmlFor="vp-mp">Manpower on site (plan {p.crewSize || '—'})<input id="vp-mp" className="vp-input" type="number" min="0" value={f.manpower} onChange={(e) => setF((x) => ({ ...x, manpower: e.target.value }))} /></label>
            <label className="vp-field" htmlFor="vp-mat">Material received today<input id="vp-mat" className="vp-input" value={f.material} onChange={(e) => setF((x) => ({ ...x, material: e.target.value }))} placeholder="e.g. Tiles lot 2" /></label>
          </div>
          <label className="vp-field" htmlFor="vp-note">Work done today<input id="vp-note" className="vp-input" value={f.note} onChange={(e) => setF((x) => ({ ...x, note: e.target.value }))} placeholder="e.g. Flooring 60% of seating area" /></label>
          <label className="vp-check"><input type="checkbox" checked={f.supervisorOnSite} onChange={(e) => setF((x) => ({ ...x, supervisorOnSite: e.target.checked }))} /><span>Named supervisor on site full day</span></label>
          <label className="vp-check"><input type="checkbox" checked={f.ppeOk} onChange={(e) => setF((x) => ({ ...x, ppeOk: e.target.checked }))} /><span>PPE worn by everyone today</span></label>
          <label className="vp-field" htmlFor="vp-hin">Anything blocking work that needs the client's help<textarea id="vp-hin" className="vp-input" value={f.hindranceText} onChange={(e) => setF((x) => ({ ...x, hindranceText: e.target.value }))} placeholder="Leave blank if none" /></label>
          <div className="vp-row"><button type="submit" className="vp-btn primary" disabled={busy}>{today ? "Update today's report" : 'Submit daily update'}</button>
            {msg && <span className={`vp-small ${msg.tone === 'bad' ? 'vp-error' : 'vp-muted'}`} role="status">{msg.text}</span>}</div>
        </form>
      ) : (
        <div className="vp-note">{p.acceptedAt ? `Daily updates open on the start date (${fmtDate(p.startDate, true)}).` : 'Daily updates open once the vendor accepts the site.'}</div>
      ))}
      <div className="vp-card">
        <div className="vp-row vp-between"><h3>Update log</h3>
          {log.status === 'ready' && <span className="vp-small vp-muted">{log.data.submittedDays} of {log.data.expectedDays} days on record</span>}</div>
        {log.status === 'loading' && <p className="vp-muted">Loading…</p>}
        {log.status === 'error' && <p className="vp-error">{log.message}</p>}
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
    </>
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
      {tab === 'init' && <Initiation key={p.id} p={p} onSaved={load} />}
      {tab === 'update' && <DailyUpdate key={`${p.id}-${p.today?.submittedAt || ''}`} p={p} onSaved={load} />}
    </div>
  );
}
