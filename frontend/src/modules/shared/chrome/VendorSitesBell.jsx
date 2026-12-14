// skipcq: JS-0833
// The bell in the Matrix header for people allocated to vendor sites: which of
// their sites still need today's update, filed in the vendor portal. Computed
// live, so a reminder clears once the update is in. Nobody else sees a bell.
import React, { useEffect, useRef, useState } from 'react';
import Icon from '../primitives/Icon.jsx';
import { listMyVendorSites } from '../../../services/api/vendorAdminApi.js';
import { getLastWorkspaceCode } from '../../../utils/workspaceStorage.js';

const statusOf = (s) => {
  if (s.waitingForVendor) return 'Waiting for the vendor to accept the site';
  if (!s.updateDue) return s.updatedToday ? "Today's update is filed" : 'Not started yet';
  return s.missed > 0 ? `No update for ${s.missed} day${s.missed === 1 ? '' : 's'}. File today's now.` : "Today's update is not filed yet";
};

export default function VendorSitesBell() {
  const [sites, setSites] = useState([]);
  const [open, setOpen] = useState(false);
  const ref = useRef(null);

  // Again on focus: the update is filed in the portal's own browser tab.
  useEffect(() => {
    let live = true;
    const load = () => listMyVendorSites().then((d) => { if (live) setSites(d?.items || []); }).catch(() => {});
    load();
    window.addEventListener('focus', load);
    return () => { live = false; window.removeEventListener('focus', load); };
  }, []);
  useEffect(() => {
    if (!open) return undefined;
    const away = (e) => { if (e.key === 'Escape' || (e.type === 'mousedown' && !ref.current?.contains(e.target))) setOpen(false); };
    document.addEventListener('mousedown', away);
    document.addEventListener('keydown', away);
    return () => { document.removeEventListener('mousedown', away); document.removeEventListener('keydown', away); };
  }, [open]);

  if (!sites.length) return null;
  const due = sites.filter((s) => s.updateDue).length;
  const code = getLastWorkspaceCode();
  return (
    <div ref={ref} style={{ position: 'relative' }}>
      <button type="button" className="zm-tb-btn" aria-expanded={open} title="My vendor sites"
        aria-label={due ? `My vendor sites: ${due} daily update${due === 1 ? '' : 's'} due` : 'My vendor sites'}
        onClick={() => setOpen((v) => !v)}
        style={{
          width: 34, height: 34, padding: 0, borderRadius: 8, position: 'relative',
          border: '1px solid var(--zm-line)', background: 'var(--zm-surface)', color: 'var(--zm-fg-2)', cursor: 'pointer',
          display: 'inline-flex', alignItems: 'center', justifyContent: 'center', flex: '0 0 auto',
        }}>
        <Icon name="bell" size={16}/>
        {due > 0 && <span aria-hidden="true" style={{
          position: 'absolute', top: -5, right: -5, minWidth: 17, height: 17, padding: '0 4px', boxSizing: 'border-box',
          borderRadius: 999, background: 'var(--zm-danger)', color: '#fff', fontSize: 10.5, fontWeight: 700, lineHeight: '17px',
        }}>{due}</span>}
      </button>
      {open && (
        <div role="region" aria-label="My vendor sites" style={{
          position: 'absolute', top: 'calc(100% + 6px)', right: 0, width: 320, maxWidth: '90vw', maxHeight: '70vh', overflowY: 'auto',
          padding: 12, borderRadius: 12, border: '1px solid var(--zm-line)', background: 'var(--zm-surface)',
          boxShadow: '0 12px 32px rgba(0,0,0,0.18)', zIndex: 50, fontSize: 12.5, color: 'var(--zm-fg)',
        }}>
          <b style={{ fontSize: 13 }}>{due ? `${due} daily update${due === 1 ? '' : 's'} to file` : 'No daily updates to file'}</b>
          <ul style={{ listStyle: 'none', margin: '8px 0', padding: 0 }}>
            {sites.map((s) => (
              <li key={s.id} style={{ padding: '8px 0', borderTop: '1px solid var(--zm-line)' }}>
                <b>{s.caCode ? `${s.caCode} · ` : ''}{s.name}</b>
                <div style={{ color: 'var(--zm-fg-2)' }}>{s.vendorName} · {s.city}</div>
                <div style={{ color: s.updateDue ? 'var(--zm-danger)' : 'var(--zm-fg-2)' }}>{statusOf(s)}</div>
              </li>
            ))}
          </ul>
          {/* noopener gives the portal tab its own session, so this one stays signed in to Matrix. */}
          <a href={code ? `#/login/${encodeURIComponent(code)}/vendor` : '#/welcome'} target="_blank" rel="noopener noreferrer"
            style={{ color: 'var(--zm-accent)', fontWeight: 600 }}>Open the vendor portal</a>
          <div style={{ color: 'var(--zm-fg-2)', marginTop: 4 }}>Sign in there with your usual email and password.</div>
        </div>
      )}
    </div>
  );
}
