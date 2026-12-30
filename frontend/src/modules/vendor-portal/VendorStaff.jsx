// skipcq: JS-0833
// Owner-only: the vendor team code, people waiting to join, and the active team
// with the sites each of them sees. The client's (Blue Tokai) people on this
// vendor's sites are allocated by the client and listed read-only. Whether the
// owner may approve depends on the workspace's admission setting — when the
// client approves everyone, the owner sees the queue but the decision buttons
// are replaced by a note.
import React from 'react';
import { decideVendorStaff, getVendorStaff, rotateVendorStaffCode, saveVendorStaffSites } from '../../services/api/vendorPortalApi.js';
import { fmtDate } from './format.js';

const siteLabel = (p) => `${p.caCode ? `${p.caCode} · ` : ''}${p.name}`;

// The sites one staff member sees. New staff see none until the owner picks.
// Keyed by the saved sites where it is used, so it starts afresh once they change.
function StaffSites({ person, sites, busy, onSave }) {
  const [picked, setPicked] = React.useState(person.siteIds);
  if (!sites.length) return <span className="vp-muted">No open sites</span>;
  const changed = picked.length !== person.siteIds.length || picked.some((id) => !person.siteIds.includes(id));
  return (
    <fieldset style={{ border: 0, margin: 0, padding: 0 }}>
      <legend className="vp-small vp-muted">{picked.length ? `Sees ${picked.length} of ${sites.length} sites` : 'Sees no sites yet'}</legend>
      {sites.map((p) => (
        <label key={p.id} className="vp-check"><input type="checkbox" checked={picked.includes(p.id)}
          onChange={(e) => setPicked(e.target.checked ? [...picked, p.id] : picked.filter((id) => id !== p.id))} />
          <span>{siteLabel(p)}<span className="vp-small vp-muted"> · {p.city}</span></span></label>
      ))}
      {changed && <button type="button" className="vp-btn sm primary" disabled={busy} onClick={() => onSave(picked)}>Save sites</button>}
    </fieldset>
  );
}

export default function VendorStaff() {
  const [state, setState] = React.useState({ status: 'loading' });
  const [busy, setBusy] = React.useState(null);
  const [msg, setMsg] = React.useState(null);

  const load = React.useCallback(() => {
    getVendorStaff().then((data) => setState({ status: 'ready', data }))
      .catch((err) => setState({ status: 'error', message: err?.detail || 'Could not load your team.' }));
  }, []);
  React.useEffect(() => { load(); }, [load]);

  const act = async (key, fn, done) => {
    setBusy(key); setMsg(null);
    try { await fn(); setMsg(done); load(); } catch (err) { setMsg(err?.detail || 'That did not work. Try again.'); }
    finally { setBusy(null); }
  };

  if (state.status === 'loading') return <p className="vp-muted">Loading your team…</p>;
  if (state.status === 'error') return <div className="vp-card"><p className="vp-error">{state.message}</p></div>;
  const { staff = [], pending = [], staffCode, canApprove, clientTeam = [], sites = [] } = state.data;
  const named = (ids) => sites.filter((p) => ids.includes(p.id)).map(siteLabel).join(', ');

  return (
    <div className="vp-stack">
      <div><div className="vp-eyebrow">Your company</div><h1 className="vp-h1">Team</h1></div>
      {msg && <div className="vp-note" role="status">{msg}</div>}
      <div className="vp-card"><h3>Vendor team code</h3>
        <p className="vp-small vp-muted">Your site staff enter this on the sign-in page&#39;s Join tab with their work email. Rotate it if it has been shared too widely; people already on the team are not affected.</p>
        {staffCode
          ? <div className="vp-codebox"><code>{staffCode}</code>
              <button type="button" className="vp-btn sm" disabled={busy === 'rotate'} onClick={() => act('rotate', rotateVendorStaffCode, 'Team code rotated. The old code no longer works.')}>Rotate code</button></div>
          : <p className="vp-muted">Your client has not issued a staff code yet.</p>}
      </div>
      <div className="vp-card"><h3>Waiting to join ({pending.length})</h3>
        {!canApprove && pending.length > 0 && <div className="vp-note">Your client approves new staff for this workspace. They will see these requests.</div>}
        {pending.length ? (
          <div className="vp-tbl"><table><tbody>{pending.map((u) => (
            <tr key={u.id}><td>{u.email}<div className="vp-small vp-muted">Requested {fmtDate(u.createdAt)}</div></td>
              <td style={{ textAlign: 'right' }}>{canApprove && (
                <div className="vp-row" style={{ justifyContent: 'flex-end' }}>
                  <button type="button" className="vp-btn sm primary" disabled={busy === u.id} onClick={() => act(u.id, () => decideVendorStaff(u.id, true), `${u.email} can now sign in and set a password. Choose their sites below.`)}>Approve</button>
                  <button type="button" className="vp-btn sm" disabled={busy === u.id} onClick={() => act(u.id, () => decideVendorStaff(u.id, false), `${u.email}'s request was removed.`)}>Reject</button>
                </div>)}</td></tr>
          ))}</tbody></table></div>
        ) : <p className="vp-muted">No one is waiting.</p>}
      </div>
      <div className="vp-card"><h3>Active team</h3>
        <p className="vp-small vp-muted">Owners see every site. Choose which sites each of your site supervisors sees.</p>
        <div className="vp-tbl"><table><thead><tr><th>Person</th><th>Role</th><th>Since</th><th>Sites</th></tr></thead><tbody>
          {staff.map((u) => (
            <tr key={u.id}><td>{u.name || u.email}<div className="vp-small vp-muted">{u.email}</div></td>
              <td>{u.vendorRole === 'owner' ? 'Owner' : 'Site supervisor'}</td><td>{fmtDate(u.approvedAt)}</td>
              <td>{u.vendorRole === 'owner' ? 'All sites'
                : <StaffSites key={u.siteIds.join()} person={u} sites={sites} busy={busy === `sites-${u.id}`}
                    onSave={(ids) => act(`sites-${u.id}`, () => saveVendorStaffSites(u.id, ids), `Sites saved for ${u.name || u.email}.`)} />}</td></tr>
          ))}
        </tbody></table></div>
      </div>
      <div className="vp-card"><h3>Client team on your sites ({clientTeam.length})</h3>
        <p className="vp-small vp-muted">Your client&#39;s people who follow your sites. Your client manages this list.</p>
        {clientTeam.length ? (
          <div className="vp-tbl"><table><tbody>{clientTeam.map((u) => (
            <tr key={u.id}><td>{u.name || u.email}<div className="vp-small vp-muted">{u.email}</div></td><td>{named(u.siteIds)}</td></tr>
          ))}</tbody></table></div>
        ) : <p className="vp-muted">No one from your client is on your sites yet.</p>}
      </div>
    </div>
  );
}
