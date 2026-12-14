// skipcq: JS-0833
// Project module → Vendor fit-out. The Blue Tokai team's side of the vendor
// platform, inside the normal Matrix shell: every site allocated to a fit-out
// vendor with its live progress and delays, and (supervisors) allocating a site
// to a vendor company. The business admin approves each allocation before the
// vendor sees it, or sends it back with a reason.
//
// Allocating: pick the site from a search over the Project pipeline or all
// sites (CA code, name, city); name, city and model come from BD, the budget is
// the approved GFC budget, and the start date is the accepted project start
// date. A site whose start date is not accepted cannot be allocated: the form
// offers to accept it first. Changing the date here moves the project start
// date in the Project module too.
import React from 'react';
import { useSession } from '../../state/SessionContext.jsx';
import { createVendorProject, listSiteOptions, listVendors } from '../../services/api/vendorAdminApi.js';
import { respondInitialization } from '../../services/api/projectApi.js';
import FitoutBoard from '../vendor-portal/FitoutBoard.jsx';
import { fmtDate, inr } from '../vendor-portal/format.js';
import '../vendor-portal/vendor-portal.css';

const errText = (err, fallback) => err?.detail || err?.message || fallback;
const EMPTY = { vendorId: '', site: null, brand: 'BTC', siteType: 'non_mall', startDate: '' };

const START_STATE = {
  approved: { tone: 'ok', text: 'Accepted' },
  proposed: { tone: 'warn', text: 'Waiting to be accepted' },
  rejected: { tone: 'bad', text: 'Rejected · final date not set' },
  pending: { tone: 'muted', text: 'Not set' },
};

function siteLine(o) {
  return [o.caCode || 'No CA code', o.name, o.city, o.model].filter(Boolean).join(' · ');
}

// Search box over the sites, like BD's: CA code, site name or city.
export function SiteSearch({ value, onPick }) { // skipcq: JS-0833
  const [q, setQ] = React.useState('');
  const [scope, setScope] = React.useState('pipeline');
  const [open, setOpen] = React.useState(false);
  const [res, setRes] = React.useState({ status: 'idle', sites: [] });
  const boxRef = React.useRef(null);

  React.useEffect(() => {
    if (!open) return undefined;
    let alive = true;
    setRes((r) => ({ ...r, status: 'loading' }));
    const t = setTimeout(() => {
      listSiteOptions(q, scope)
        .then((d) => alive && setRes({ status: 'ready', sites: d.sites || [] }))
        .catch((err) => alive && setRes({ status: 'error', sites: [], message: errText(err, 'Search failed.') }));
    }, 250);
    return () => { alive = false; clearTimeout(t); };
  }, [q, scope, open]);

  React.useEffect(() => {
    if (!open) return undefined;
    const onDoc = (e) => { if (boxRef.current && !boxRef.current.contains(e.target)) setOpen(false); };
    const onKey = (e) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('mousedown', onDoc);
    document.addEventListener('keydown', onKey);
    return () => { document.removeEventListener('mousedown', onDoc); document.removeEventListener('keydown', onKey); };
  }, [open]);

  return (
    <div className="vp-stack" style={{ gap: 6 }} ref={boxRef}>
      <div className="vp-row vp-between">
        <span className="vp-small" style={{ fontWeight: 600 }}>Site (CA code)</span>
        <div className="vp-chips" role="group" aria-label="Which sites">
          <button type="button" className="vp-chip" aria-pressed={scope === 'pipeline'} onClick={() => { setScope('pipeline'); setOpen(true); }}>Project pipeline</button>
          <button type="button" className="vp-chip" aria-pressed={scope === 'all'} onClick={() => { setScope('all'); setOpen(true); }}>All sites</button>
        </div>
      </div>
      <div className="vp-search">
        <input className="vp-input" aria-label="Search sites by CA code, site name or city" maxLength={80} placeholder="Search CA code, site name, city…"
          value={open || !value ? q : siteLine(value)} onFocus={() => setOpen(true)}
          onChange={(e) => { setQ(e.target.value); setOpen(true); }} />
        {open && (
          <div className="vp-options" role="listbox" aria-label="Sites">
            {res.status === 'loading' && !res.sites.length && <div className="vp-option vp-muted">Searching…</div>}
            {res.status === 'error' && <div className="vp-option vp-error">{res.message}</div>}
            {res.status === 'ready' && !res.sites.length && (
              <div className="vp-option vp-muted">{scope === 'pipeline' ? 'No site in the Project pipeline matches. Try All sites.' : 'No site matches.'}</div>
            )}
            {res.sites.map((o) => {
              const st = START_STATE[o.startStatus] || START_STATE.pending;
              return (
                <button key={o.siteId} type="button" role="option" aria-selected={value?.siteId === o.siteId} className="vp-option"
                  onClick={() => { onPick(o); setOpen(false); setQ(''); }}>
                  <div><b className="vp-mono">{o.caCode || 'No CA code'}</b> · {o.name}</div>
                  <div className="vp-small vp-muted">{[o.city, o.model].filter(Boolean).join(' · ')}
                    {' · '}start {o.startDate ? fmtDate(o.startDate, true) : '—'} <span className={`vp-pill ${st.tone}`}>{st.text}</span>
                    {o.openProjects > 0 && <span className="vp-pill bad" style={{ marginLeft: 4 }}>Already allocated</span>}
                    {!o.inPipeline && <span className="vp-pill muted" style={{ marginLeft: 4 }}>Not in Project yet</span>}</div>
                </button>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}

function StartGate({ site, onAccepted }) {
  const [busy, setBusy] = React.useState(false);
  const [msg, setMsg] = React.useState(null);
  if (site.startStatus === 'approved') return null;
  const accept = async () => {
    setBusy(true); setMsg(null);
    try { onAccepted(await respondInitialization(site.siteId, { decision: 'approve' })); }
    catch (err) { setMsg(errText(err, 'Could not accept the start date.')); }
    finally { setBusy(false); }
  };
  if (site.startStatus === 'proposed') {
    return (
      <div className="vp-note warn" role="alert">
        <b>Accept the project start date first.</b> {site.name}&#39;s start date ({fmtDate(site.startDate, true)}) has not been accepted, and a site is allocated only after it is.
        <div className="vp-row" style={{ marginTop: 8 }}>
          <button type="button" className="vp-btn sm primary" disabled={busy} onClick={accept}>Accept start date {fmtDate(site.startDate, true)}</button>
          {msg && <span className="vp-small vp-error">{msg}</span>}
        </div>
      </div>
    );
  }
  return (
    <div className="vp-note bad" role="alert">
      <b>No accepted project start date.</b> {site.startStatus === 'rejected'
        ? 'The executive rejected the proposed date. Set the final start date in the Project module, then come back.'
        : 'Set the project start date in the Project module and accept it, then come back.'}
    </div>
  );
}

function IssuePo({ vendors, onDone }) {
  const [f, setF] = React.useState(EMPTY);
  const [busy, setBusy] = React.useState(false);
  const [msg, setMsg] = React.useState(null);
  const site = f.site;
  const accepted = site?.startStatus === 'approved';
  const pick = (o) => setF((x) => ({ ...x, site: o, startDate: o.startStatus === 'approved' && o.startDate ? String(o.startDate).slice(0, 10) : '' }));

  // The accept call returns the saved date and status, so nothing is re-fetched.
  const onStartAccepted = (review) => {
    pick({ ...site, startStatus: review.initializationStatus, startDate: review.initializationDate });
    setMsg({ tone: 'ok', text: 'Project start date accepted. You can allocate the site now.' });
  };

  const submit = async (e) => {
    e.preventDefault();
    if (!f.vendorId || !site) { setMsg({ tone: 'bad', text: 'Pick a vendor and a site.' }); return; }
    if (!accepted) { setMsg({ tone: 'bad', text: 'Accept the project start date first.' }); return; }
    if (!f.startDate) { setMsg({ tone: 'bad', text: 'Pick the start date.' }); return; }
    setBusy(true); setMsg(null);
    try {
      const made = await createVendorProject({ vendorId: f.vendorId, siteId: site.siteId, brand: f.brand, siteType: f.siteType, startDate: f.startDate });
      setMsg({ tone: 'ok', text: made?.status === 'active' ? `${site.name} allocated. The vendor sees it in their portal now.`
        : `${site.name} sent to the business admin for approval. The vendor sees it once it is approved.` });
      setF(EMPTY); onDone();
    } catch (err) { setMsg({ tone: 'bad', text: errText(err, 'Could not allocate the site.') }); }
    finally { setBusy(false); }
  };
  const systemStart = site?.startDate ? String(site.startDate).slice(0, 10) : '';
  const moved = accepted && f.startDate && systemStart && f.startDate !== systemStart;

  return (
    <form className="vp-card" onSubmit={submit}>
      <div><h3>Allocate a site to a vendor (issue PO)</h3>
        <div className="vp-small vp-muted">The business admin approves it before the vendor sees the site.</div></div>
      {msg && <div className={`vp-note ${msg.tone === 'bad' ? 'bad' : 'ok'}`} role="status">{msg.text}</div>}
      <SiteSearch value={site} onPick={pick} />
      {site && <StartGate site={site} onAccepted={onStartAccepted} />}
      {site && site.openProjects > 0 && <div className="vp-note bad">This site is already allocated to a vendor, or waiting for approval.</div>}
      <div className="vp-grid vp-g2" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(190px, 1fr))' }}>
        <label className="vp-field" htmlFor="po-name">Site name<input id="po-name" className="vp-input" readOnly value={site?.name || ''} placeholder="From the site" /></label>
        <label className="vp-field" htmlFor="po-city">City<input id="po-city" className="vp-input" readOnly value={site?.city || ''} placeholder="From the site" /></label>
        <label className="vp-field" htmlFor="po-model">Model<input id="po-model" className="vp-input" readOnly value={site?.model || ''} placeholder="From the site" /></label>
        <label className="vp-field" htmlFor="po-budget">Budget (approved)<input id="po-budget" className="vp-input" readOnly
          value={site ? (site.budget != null ? inr(site.budget) : 'Not approved yet') : ''} placeholder="Approved budget" /></label>
        <label className="vp-field" htmlFor="po-vendor">Vendor<select id="po-vendor" className="vp-input" value={f.vendorId} onChange={(e) => setF({ ...f, vendorId: e.target.value })}>
          <option value="">Choose a vendor…</option>{vendors.filter((v) => v.status === 'active').map((v) => <option key={v.id} value={v.id}>{v.name}</option>)}</select></label>
        <label className="vp-field" htmlFor="po-brand">Brand<select id="po-brand" className="vp-input" value={f.brand} onChange={(e) => setF({ ...f, brand: e.target.value })}>
          <option value="BTC">BTC</option><option value="GOT">GOT</option></select></label>
        <label className="vp-field" htmlFor="po-type">Site type<select id="po-type" className="vp-input" value={f.siteType} onChange={(e) => setF({ ...f, siteType: e.target.value })}>
          <option value="non_mall">Non-mall</option><option value="mall">Mall</option></select></label>
        <label className="vp-field" htmlFor="po-start">Planned start<input id="po-start" className="vp-input" type="date" value={f.startDate} disabled={!accepted}
          onChange={(e) => setF({ ...f, startDate: e.target.value })} /></label>
      </div>
      {moved && <div className="vp-note warn">This also moves the project start date in the Project module from {fmtDate(systemStart, true)} to {fmtDate(f.startDate, true)}.</div>}
      <div><button type="submit" className="vp-btn primary" disabled={busy || !site || !accepted || site.openProjects > 0}>Allocate site</button></div>
    </form>
  );
}

export default function VendorFitoutPage() {
  const { role } = useSession();
  const canIssue = role === 'supervisor';
  const [vendors, setVendors] = React.useState([]);
  const [reloadKey, setReloadKey] = React.useState(0);
  React.useEffect(() => {
    if (canIssue) listVendors().then((d) => setVendors(d.vendors || [])).catch(() => setVendors([]));
  }, [canIssue]);

  return (
    <div className="vp-root vp-embedded"><div className="vp-stack" style={{ padding: '4px 0 40px' }}>
      <div><div className="vp-eyebrow">Project · vendor platform</div><h1 className="vp-h1">Vendor fit-out</h1>
        <p className="vp-muted vp-small" style={{ marginTop: 4 }}>Sites allocated to fit-out vendors, with progress from the daily updates. Sites with a missing update or a late phase are highlighted.</p></div>
      {canIssue && <IssuePo vendors={vendors} onDone={() => setReloadKey((k) => k + 1)} />}
      <FitoutBoard canEdit={canIssue} reloadKey={reloadKey} emptyHint={canIssue ? 'Allocate the first site above.' : ''} />
    </div></div>
  );
}
