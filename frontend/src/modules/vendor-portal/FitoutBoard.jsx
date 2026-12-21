// skipcq: JS-0833
// Every site allocated to a fit-out vendor, for Blue Tokai's side: Project →
// Vendor fit-out and Business admin → Vendors → Ongoing fit-outs. One card per
// site, searchable, with filters for what needs doing: a PO waiting for the
// business admin, nobody from Blue Tokai on the site, a missing daily update or
// a late phase. A card opens the site's own page: what the business admin can
// do with the PO, then the portal's three tabs, read-only. Who handles each site
// is behind the Allocation button.
import React from 'react';
import { changeVendorStartDate, getVendorProjectAdmin, listVendorProjects } from '../../services/api/vendorAdminApi.js';
import PoActions from './PoActions.jsx';
import ProgressCurve from './ProgressCurve.jsx';
import SiteAllocations from './SiteAllocations.jsx';
import {
  AttentionLine, ChecklistView, Dialog, FitoutTabs, InitiationHistory, PhaseTable, SITE_TYPE_LABEL, SiteFilters, StatusPill,
  attentionText, ofType,
} from './FitoutParts.jsx';
import { fmtDate, fmtDateTime, inr, lakh, siteLabel, slipText } from './format.js';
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
    try { await changeVendorStartDate(p.id, value); setMsg({ tone: 'ok', text: 'Start date moved. The project start date in the Project module moves with it, unless work was already reported on this site.' }); onChanged(); }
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

const siteFacts = (p) => [p.city, SITE_TYPE_LABEL[p.siteType], p.model, p.brand].filter(Boolean).join(' · ');
const by = (who, at) => `${who ? ` by ${who}` : ''}${at ? ` on ${fmtDate(at, true)}` : ''}`;

// Where the PO stands when the vendor does not have it.
function PoNote({ p }) {
  if (p.status === 'pending') {
    return <div className="vp-note warn"><b>Waiting for the business admin&#39;s approval.</b> Asked for{by(p.requestedBy, p.requestedAt)}. {p.vendorName} does not see this site yet.</div>;
  }
  if (p.status !== 'cancelled') return null;
  return <div className="vp-note bad"><b>{p.scheduleStatus === 'sent_back' ? 'Sent back' : 'Closed'}{by(p.closedBy, p.closedAt)}.</b> {p.closedNote}</div>;
}

// The Blue Tokai people on a site, and the way to change them.
function People({ p, onAllocate }) {
  if (p.status === 'pending') return <span className="vp-small vp-muted">After approval</span>;
  if (p.status === 'cancelled') return <span className="vp-muted">—</span>;
  const names = (p.people || []).map((u) => u.name || u.email);
  return (
    <div className="vp-row" style={{ gap: 8 }}>
      {names.length ? <span>{names.join(', ')}</span>
        : <span className={p.status === 'active' ? 'vp-late' : 'vp-muted'}>No one{p.status === 'active' ? ' yet' : ''}</span>}
      {onAllocate && p.status === 'active' && (
        <button type="button" className="vp-btn sm" aria-label={`Allocate people to ${siteLabel(p)}`} onClick={() => onAllocate(p)}>Allocate</button>)}
    </div>
  );
}

// `onPo` (the business admin only) runs after the PO changed; `onAllocate`
// opens the allocation of this site.
export function FitoutDetail({ projectId, canEdit = false, onPo, onAllocate }) { // skipcq: JS-0833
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
      <div className="vp-row vp-between" style={{ alignItems: 'flex-start' }}>
        <div><div className="vp-row"><span className="vp-code">{p.caCode || 'No CA code'}</span><StatusPill status={p.scheduleStatus} /><span className="vp-small vp-muted">{slipText(p)}</span></div>
          <h2 style={{ fontSize: 22, marginTop: 8 }}>{p.name}</h2>
          <div className="vp-small vp-muted">{siteFacts(p)} ({p.duration} days)</div>
          <div style={{ marginTop: 4 }}>Vendor: <b>{p.vendorName}</b></div></div>
        {onPo && <PoActions p={p} onDone={onPo} />}
      </div>
      <PoNote p={p} />
      {why && <div className="vp-note bad"><b>Needs attention:</b> {why}.</div>}
      <FitoutTabs tabs={TABS} tab={tab} onTab={setTab} p={p} />
      {tab === 'overview' && (<>
        <dl className="vp-kv">
          <dt>Budget (approved)</dt><dd>{inr(p.budget ?? p.poValue)}</dd>
          <dt>Accepted by vendor</dt><dd>{p.acceptedAt ? fmtDate(p.acceptedAt, true) : p.status === 'active' ? 'Waiting for the vendor' : '—'}</dd>
          <dt>Start</dt><dd>{fmtDate(p.startDate, true)}</dd>
          <dt>Target handover</dt><dd>{fmtDate(p.targetDate, true)}</dd>
          <dt>Forecast</dt><dd>{fmtDate(p.forecastDate, true)}</dd>
        </dl>
        <div><div className="vp-eyebrow">Blue Tokai people on this site</div><People p={p} onAllocate={onAllocate} /></div>
        {canEdit && ['pending', 'active'].includes(p.status) && !(p.updates || []).length && <StartDate p={p} onChanged={load} />}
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
              <td>{u.note}{u.hindranceText && <div className="vp-small" style={{ color: 'var(--vp-warn)' }}>Blocker: {u.hindranceText}</div>}
                {/* Both sides file; the row shows the report that counts, and each side's below. */}
                {(u.reports || []).length > 0 && (
                  <div className="vp-small vp-muted" style={{ marginTop: 4 }}>
                    {u.reports.map((r) => (
                      <div key={r.side}>{r.side === 'client' ? 'Blue Tokai site team' : (p.vendorName || 'Vendor')}{r.side === u.countedSide && u.reports.length > 1 ? ' (counts)' : ''}: {Math.round(r.actualPct)}% · {r.note}</div>
                    ))}
                  </div>
                )}</td></tr>
          ))}</tbody></table></div>
      ) : <p className="vp-muted">No daily updates yet.</p>)}
    </div>
  );
}

function Progress({ p }) {
  if (p.status === 'pending') {
    return <div className="vp-small"><div>Starts {fmtDate(p.startDate, true)}</div><div className="vp-muted">Asked for{by(p.requestedBy, p.requestedAt)}</div></div>;
  }
  if (p.status === 'cancelled') return <div className="vp-small vp-muted vp-prewrap">{p.closedNote || '—'}</div>;
  const pct = Math.round(p.actualPct);
  const plan = Math.round(p.plannedPct);
  return (
    <div className="vp-small">
      <div className="vp-row vp-between"><span>{p.status === 'handed_over' ? 'Complete' : p.day >= 1 ? `Day ${p.day} of ${p.duration}` : `Starts ${fmtDate(p.startDate)}`}</span>
        <span className="vp-num"><b>{pct}%</b> <span className="vp-muted">/ plan {plan}%</span></span></div>
      <div className="vp-bar" style={{ margin: '5px 0' }}><i style={{ width: `${pct}%` }} />{p.day >= 1 && <b style={{ left: `${plan}%` }} />}</div>
      <div className="vp-muted">{[slipText(p), p.lastUpdate ? `last update ${fmtDate(p.lastUpdate)}` : 'no update yet'].filter(Boolean).join(' · ')}</div>
    </div>
  );
}

// The whole card opens the site: the name's button is stretched over it.
function SiteCard({ p, onOpen, onAllocate }) {
  return (
    <article className={`vp-card vp-srow${p.attention ? ' attn' : ''}`}>
      <div className="vp-srow-id">
        <div className="vp-row"><span className="vp-code">{p.caCode || 'No CA code'}</span><StatusPill status={p.scheduleStatus} /></div>
        <h3><button type="button" className="vp-srow-open" onClick={onOpen}>{p.name}</button></h3>
        <div className="vp-small vp-muted">{siteFacts(p)}</div>
        <AttentionLine p={p} />
      </div>
      <div><div className="vp-eyebrow">Vendor</div><b>{p.vendorName}</b><div className="vp-small vp-muted">{(p.budget ?? p.poValue) == null ? 'No budget yet' : `Budget ${lakh(p.budget ?? p.poValue)}`}</div></div>
      <div><div className="vp-eyebrow">{p.status === 'cancelled' ? 'Reason' : 'Progress'}</div><Progress p={p} /></div>
      <div><div className="vp-eyebrow">Allocation</div><People p={p} onAllocate={onAllocate} /></div>
    </article>
  );
}

// A PO that was sent back stays in the list until the site is allocated again,
// so Project sees the reason; the other ended ones are under Closed.
function groupSites(all) {
  const newest = {};
  for (const p of all) if (!(newest[p.siteId]?.requestedAt >= p.requestedAt)) newest[p.siteId] = p;
  const isClosed = (p) => p.status === 'cancelled' && (p.scheduleStatus !== 'sent_back' || newest[p.siteId] !== p);
  const waiting = (p) => Number(p.status === 'pending');
  const current = all.filter((p) => !isClosed(p)).sort((a, b) => waiting(b) - waiting(a));
  return {
    current,
    states: [
      { key: 'approval', label: 'Waiting for approval', rows: current.filter(waiting) },
      { key: 'people', label: 'Needs allocation', rows: current.filter((p) => p.status === 'active' && !(p.people || []).length) },
      { key: 'attention', label: 'Needs attention', rows: current.filter((p) => p.attention) },
      { key: 'closed', label: 'Closed', rows: all.filter(isClosed) },
    ],
  };
}

const matches = (p, q) => [p.caCode, p.name, p.city, p.vendorName].some((v) => (v || '').toLowerCase().includes(q));

// `reloadKey` changes when the parent issued a new allocation. `canEdit` is a
// Project supervisor, `isAdmin` the business admin: both allocate people, only
// the second decides on POs (`onDecided` then runs).
export default function FitoutBoard({ canEdit = false, isAdmin = false, reloadKey = 0, emptyHint = '', onDecided }) {
  const [state, setState] = React.useState({ status: 'loading' });
  const [type, setType] = React.useState('all');
  const [show, setShow] = React.useState(null);
  const [q, setQ] = React.useState('');
  const [open, setOpen] = React.useState(null);
  const [allocating, setAllocating] = React.useState(null);      // a site, or 'all'
  const [version, setVersion] = React.useState(0);
  const [msg, setMsg] = React.useState('');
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
  React.useEffect(() => { load(); }, [load, reloadKey, version]);

  if (state.status === 'loading') return <p className="vp-muted">Loading vendor sites…</p>;
  if (state.status === 'error') {
    return <div className="vp-card"><p className="vp-error">{state.message}</p><div><button type="button" className="vp-btn" onClick={load}>Try again</button></div></div>;
  }
  const changed = () => setVersion((v) => v + 1);
  const goTo = (id) => { setMsg(''); setOpen(id); };
  // After a PO changed: stay on the site while a vendor has it, else back to the list.
  const onPo = (text, po) => { setMsg(text); setOpen(po?.status === 'active' ? po.id : null); changed(); onDecided?.(); };
  const onAllocate = canEdit || isAdmin ? setAllocating : undefined;
  const all = state.data?.projects || [];
  const { current, states } = groupSites(all);
  const find = (rows) => rows.filter((p) => matches(p, q.trim().toLowerCase()));
  const found = states.map((s) => ({ ...s, rows: find(s.rows) }));
  const rows = ofType(found.find((s) => s.key === show)?.rows || find(current), type);
  return (
    <div className="vp-stack" style={{ gap: 14 }}>
      {msg && <div className="vp-note ok" role="status">{msg}</div>}
      {open ? (<>
        <div><button type="button" className="vp-btn" onClick={() => goTo(null)}>← All sites</button></div>
        <FitoutDetail key={`${open}:${version}`} projectId={open} canEdit={canEdit} onPo={isAdmin ? onPo : undefined} onAllocate={onAllocate} />
      </>) : (<>
        <div className="vp-row vp-between">
          <input type="search" className="vp-input" style={{ maxWidth: 380 }} aria-label="Find a vendor site" placeholder="Find by CA code, site, city or vendor" value={q} onChange={(e) => setQ(e.target.value)} />
          {onAllocate && <button type="button" className="vp-btn primary" onClick={() => setAllocating('all')}>Allocation</button>}
        </div>
        <SiteFilters rows={find(current)} type={type} onType={setType} states={found} show={show} onShow={setShow} />
        {rows.length ? <div className="vp-list">{rows.map((p) => <SiteCard key={p.id} p={p} onOpen={() => goTo(p.id)} onAllocate={onAllocate} />)}</div>
          : <div className="vp-card"><p className="vp-muted">{all.length ? 'No sites match.' : `No vendor sites yet.${emptyHint ? ` ${emptyHint}` : ''}`}</p></div>}
      </>)}
      {allocating && (
        <Dialog side title={allocating === 'all' ? 'Allocation' : `Allocation · ${siteLabel(allocating)}`} onClose={() => { setAllocating(null); changed(); }}>
          <SiteAllocations isAdmin={isAdmin} siteId={allocating === 'all' ? undefined : allocating.id} />
        </Dialog>)}
    </div>
  );
}
