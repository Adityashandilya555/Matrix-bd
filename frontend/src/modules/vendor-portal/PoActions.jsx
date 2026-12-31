// skipcq: JS-0833
// What the business admin, and with `closeOnly` the project supervisor, can do with
// a vendor PO from before the template. One that Project asked for:
// approve it, change the vendor, or send it back with a reason. One the vendor
// already has: change the vendor, or roll it back with a reason. Used on the
// site page (Ongoing fit-outs) and in the Approvals list.
import React from 'react';
import { approvePo, changePoVendor, closePo, listVendors } from '../../services/api/vendorAdminApi.js';
import { Dialog } from './FitoutParts.jsx';
import { fmtDate, siteLabel } from './format.js';

const errText = (err, fallback) => err?.detail || err?.message || fallback;
const localToday = () => new Date().toLocaleDateString('en-CA');   // YYYY-MM-DD, as a date input wants it

function CloseForm({ p, end, busy, error, onSubmit }) {
  const [reason, setReason] = React.useState('');
  const waiting = p.status === 'pending';
  return (
    <form className="vp-stack" style={{ gap: 12 }} onSubmit={(e) => { e.preventDefault(); if (reason.trim()) onSubmit(reason.trim()); }}>
      <p className="vp-small vp-muted">{waiting
        ? `${p.vendorName} never sees this site. Project sees your reason and can allocate it again.`
        : `${p.vendorName} no longer sees this site, and everyone allocated to it is taken off. What was reported so far stays on record under Closed, and Project can allocate the site again.`}</p>
      <label className="vp-field" htmlFor={`po-why-${p.id}`}>Reason
        <textarea id={`po-why-${p.id}`} className="vp-input" maxLength={500} value={reason} onChange={(e) => setReason(e.target.value)} /></label>
      {error && <p className="vp-error" role="alert">{error}</p>}
      <div><button type="submit" className="vp-btn danger" disabled={busy || !reason.trim()}>{waiting ? 'Send back' : end}</button></div>
    </form>
  );
}

function VendorForm({ p, busy, error, onSubmit }) {
  const [vendors, setVendors] = React.useState(null);
  const [loadError, setLoadError] = React.useState('');
  // Days count from the start date, so a vendor taking over work under way starts today.
  const [f, setF] = React.useState({ vendorId: '', startDate: (p.lastUpdate ? localToday() : p.startDate) || '', reason: '' });
  React.useEffect(() => {
    listVendors().then((d) => setVendors((d.vendors || []).filter((v) => v.status === 'active' && v.id !== p.vendorId)))
      .catch((err) => setLoadError(errText(err, 'Could not load the vendors.')));
  }, [p.vendorId]);
  const picked = (vendors || []).find((v) => v.id === f.vendorId);
  return (
    <form className="vp-stack" style={{ gap: 12 }} onSubmit={(e) => { e.preventDefault(); if (picked && f.startDate) onSubmit(f, picked.name); }}>
      <label className="vp-field" htmlFor={`po-to-${p.id}`}>New vendor
        <select id={`po-to-${p.id}`} className="vp-input" value={f.vendorId} disabled={!vendors} onChange={(e) => setF({ ...f, vendorId: e.target.value })}>
          <option value="">{vendors && !vendors.length ? 'No other active vendor' : 'Choose a vendor…'}</option>
          {(vendors || []).map((v) => <option key={v.id} value={v.id}>{v.name}</option>)}
        </select></label>
      <label className="vp-field" htmlFor={`po-from-${p.id}`}>Their start date
        <input id={`po-from-${p.id}`} className="vp-input" type="date" value={f.startDate} onChange={(e) => setF({ ...f, startDate: e.target.value })} /></label>
      {p.lastUpdate ? <p className="vp-small vp-muted">Work was already reported on this site, so the project start date in the Project module stays as it is.</p>
        : f.startDate !== p.startDate && <p className="vp-small vp-muted">The project start date in the Project module moves from {fmtDate(p.startDate, true)} too, unless work was already reported on this site.</p>}
      <label className="vp-field" htmlFor={`po-note-${p.id}`}>Reason (optional)
        <textarea id={`po-note-${p.id}`} className="vp-input" maxLength={500} value={f.reason} onChange={(e) => setF({ ...f, reason: e.target.value })} /></label>
      <div className="vp-note">{p.status === 'pending' ? `This also approves the PO, for the new vendor. ${p.vendorName} never sees the site.`
        : `${p.vendorName} loses the site now. The new vendor accepts it and fills in their own initiation details; they do not see the earlier ones or the updates so far, which stay on record under Closed. Blue Tokai people on the site stay on it.`}</div>
      {(error || loadError) && <p className="vp-error" role="alert">{error || loadError}</p>}
      <div><button type="submit" className="vp-btn primary" disabled={busy || !picked || !f.startDate}>Change vendor</button></div>
    </form>
  );
}

// onDone(text, po) runs after a change; `po` is the site's PO now, which is a
// new one when the vendor changed.
export default function PoActions({ p, onDone, closeOnly = false }) {
  const [ask, setAsk] = React.useState(null);
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState('');
  const waiting = p.status === 'pending';
  // Project's own request waits for the business admin.
  if (waiting ? closeOnly : p.status !== 'active') return null;
  const end = closeOnly ? 'Delete PO' : 'Roll back PO';
  const label = siteLabel(p);
  const open = (what) => { setError(''); setAsk(what); };
  const run = async (fn, text) => {
    setBusy(true); setError('');
    try { const po = await fn(); setAsk(null); onDone(text, po); }
    catch (err) { setError(errText(err, 'That did not work.')); }
    finally { setBusy(false); }
  };
  return (
    <div className="vp-stack" style={{ gap: 6 }}>
      <div className="vp-row">
        {waiting && <button type="button" className="vp-btn primary" disabled={busy} aria-label={`Approve the PO for ${label}`}
          onClick={() => run(() => approvePo(p.id), `${label} approved. ${p.vendorName} sees it in their portal now.`)}>Approve PO</button>}
        {!closeOnly && <button type="button" className="vp-btn" disabled={busy} onClick={() => open('vendor')}>Change vendor</button>}
        <button type="button" className="vp-btn danger" disabled={busy} onClick={() => open('close')}>{waiting ? 'Send back' : end}</button>
      </div>
      {!ask && error && <p className="vp-error" role="alert">{error}</p>}
      {ask === 'close' && (
        <Dialog title={waiting ? `Send ${label} back to Project?` : `${closeOnly ? 'Delete' : 'Roll back'} the PO for ${label}?`} onClose={() => setAsk(null)}>
          <CloseForm p={p} end={end} busy={busy} error={error} onSubmit={(reason) => run(() => closePo(p.id, reason), waiting
            ? `${label} sent back to Project.` : `PO for ${label} ${closeOnly ? 'deleted' : 'rolled back'}. ${p.vendorName} no longer sees it.`)} />
        </Dialog>)}
      {ask === 'vendor' && (
        <Dialog title={`Change the vendor of ${label}`} onClose={() => setAsk(null)}>
          <VendorForm p={p} busy={busy} error={error} onSubmit={(f, name) => run(() => changePoVendor(p.id, f), `${label} moved from ${p.vendorName} to ${name}.`)} />
        </Dialog>)}
    </div>
  );
}
