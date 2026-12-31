// skipcq: JS-0833
// Business-admin portal → Vendors → Earlier POs and portal settings. The vendor
// platform from before the fit-out template (project/fitout), for the POs issued then:
//   Vendors    — vendor companies, their details, two join codes, owner invites;
//                only while vendors can sign in (VENDOR_LOGIN_VISIBLE)
//   Ongoing    — every allocated site with progress, late ones highlighted; who
//                handles each (Allocation), changing its vendor, rolling a PO back
//   Approvals  — POs waiting for the business admin, and people waiting to join
//   Settings   — admission rule, daily cutoff, branding
//   Templates  — plan phases and length per site type, checklists and who sees them
import React from 'react';
import {
  createVendor, decideVendorPending, getVendorChecklists, getVendorPhases, getVendorSettings,
  inviteVendorOwner, listVendorPending, listVendors, rotateVendorCode, saveVendorChecklists,
  saveVendorPhases, updateVendor, updateVendorSettings, uploadVendorLogo,
} from '../../../services/api/vendorAdminApi.js';
import {
  Button, Card, EmptyState, ErrorState, Icon, SectionHeader, SegmentedNav, Skeleton, T,
} from '../ui/kit.jsx';
import FitoutBoard from '../../vendor-portal/FitoutBoard.jsx';
import PoActions from '../../vendor-portal/PoActions.jsx';
import { Dialog, SITE_TYPE_LABEL, VISIBILITY_LABEL } from '../../vendor-portal/FitoutParts.jsx';
import { fmtDate, fmtDateTime, inr, waitingOnAdmin } from '../../vendor-portal/format.js';
import { VENDOR_LOGIN_VISIBLE } from '../../../router/routes.js';

const SUB_TABS = [
  { key: 'vendors', label: 'Vendors', icon: Icon.box },
  { key: 'ongoing', label: 'Ongoing fit-outs', icon: Icon.clock },
  { key: 'approvals', label: 'Approvals', icon: Icon.check },
  { key: 'settings', label: 'Settings', icon: Icon.wrench },
  { key: 'templates', label: 'Templates', icon: Icon.layers },
].filter((t) => t.key !== 'vendors' || VENDOR_LOGIN_VISIBLE);

const inputStyle = {
  width: '100%', boxSizing: 'border-box', height: 36, padding: '0 10px', borderRadius: 8,
  border: `1px solid ${T.line}`, background: T.panel, color: T.text, font: 'inherit', fontSize: 13,
};
const labelStyle = { display: 'grid', gap: 4, fontSize: 12, color: T.textMuted, fontWeight: 600 };
const grid = (min) => ({ display: 'grid', gap: 12, gridTemplateColumns: `repeat(auto-fit, minmax(${min}px, 1fr))` });
const errText = (err, fallback) => err?.detail || err?.message || fallback;

function useLoad(fn) {
  const [state, setState] = React.useState({ status: 'loading' });
  const load = React.useCallback(() => {
    setState((s) => (s.status === 'ready' ? { ...s, refreshing: true } : { status: 'loading' }));
    fn().then((data) => setState({ status: 'ready', data }))
      .catch((err) => setState({ status: 'error', message: errText(err, 'Could not load.') }));
  }, [fn]);
  React.useEffect(() => { load(); }, [load]);
  return [state, load];
}

function Notice({ msg }) {
  if (!msg) return null;
  return (
    <div role="status" style={{
      padding: '9px 12px', borderRadius: 9, fontSize: 13, marginBottom: 12,
      background: msg.tone === 'bad' ? T.dangerSoft : T.successSoft, color: msg.tone === 'bad' ? T.dangerText : T.successText,
    }}>{msg.text}</div>
  );
}

function Loading() {
  return <div style={{ display: 'grid', gap: 8 }}><Skeleton h={18} w="40%" /><Skeleton h={60} /><Skeleton h={60} /></div>;
}

// ── Vendors ─────────────────────────────────────────────────────────────────
function CodeCell({ label, code, onRotate, busy }) {
  return (
    <div style={{ display: 'grid', gap: 4 }}>
      <span style={{ fontSize: 11, color: T.textFaint, fontWeight: 600, textTransform: 'uppercase', letterSpacing: '.06em' }}>{label}</span>
      <div style={{ display: 'flex', gap: 6, alignItems: 'center', flexWrap: 'wrap' }}>
        <code style={{ fontSize: 12.5, padding: '3px 8px', borderRadius: 6, background: T.chip, border: `1px solid ${T.line}` }}>{code || '—'}</code>
        <Button size="sm" onClick={onRotate} loading={busy} icon={<Icon.rotate size={14} />}>{code ? 'Rotate' : 'Create'}</Button>
      </div>
    </div>
  );
}

// The company's record and who works there. `attn`: people waiting to join.
function VendorDetails({ v, onClose }) {
  const tiles = [
    ['Vendor users', v.userCount, Icon.users], ['Blue Tokai staff', v.clientCount, Icon.shield],
    ['Waiting to join', v.pendingCount, Icon.clock, true], ['Sites', v.projectCount, Icon.pin],
  ];
  const facts = [
    ['Contact person', v.contactName], ['Zone', v.zone],
    ['Phone', v.contactPhone && <a href={`tel:${v.contactPhone.replace(/\s/g, '')}`}>{v.contactPhone}</a>],
    ['Email', v.contactEmail && <a href={`mailto:${v.contactEmail}`}>{v.contactEmail}</a>],
    ['GSTIN', v.gstin], ['PAN', v.pan], ['Vendor code', v.vendorCode], ['Legal name', v.legalName],
  ];
  return (
    <div className="vp-root vp-embedded">
      <Dialog wide title={v.name} onClose={onClose}>
        <div className="vp-tiles">
          {tiles.map(([label, n, TileIcon, attn]) => (
            <div key={label} className={`vp-tile${n ? '' : ' zero'}${attn && n ? ' attn' : ''}`}>
              <span className="i"><TileIcon size={17} /></span><span className="v">{n || 0}</span><span className="l">{label}</span>
            </div>
          ))}
        </div>
        <dl className="vp-facts">
          {facts.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value || '—'}</dd></div>)}
          <div className="full"><dt>Registered address</dt><dd>{v.address || '—'}</dd></div>
        </dl>
      </Dialog>
    </div>
  );
}

const NEW_VENDOR = { name: '', legalName: '', vendorCode: '', zone: '', gstin: '', pan: '', contactName: '', contactPhone: '', contactEmail: '', ownerEmail: '', address: '' };
// Key, label, the longest value the API takes (VendorCreateIn), input type. All are needed but the optional ones.
const VENDOR_FIELDS = [
  ['name', 'Company name', 120], ['legalName', 'Legal name (optional)', 160], ['vendorCode', 'Vendor code', 40], ['zone', 'Zone', 40],
  ['gstin', 'GSTIN', 20], ['pan', 'PAN', 20], ['contactName', 'Contact person', 120], ['contactPhone', 'Contact phone', 40, 'tel'],
  ['contactEmail', 'Contact email', 254, 'email'], ['ownerEmail', 'Owner email, creates their login (optional)', 254, 'email'],
];

function VendorsPanel() {
  const [state, load] = useLoad(listVendors);
  const [form, setForm] = React.useState(NEW_VENDOR);
  const [openId, setOpenId] = React.useState(null);
  const [invite, setInvite] = React.useState({});
  const [busy, setBusy] = React.useState(null);
  const [msg, setMsg] = React.useState(null);
  const [q, setQ] = React.useState('');
  const needle = q.trim().toLowerCase();
  const vendors = state.data?.vendors || [];
  const open = vendors.find((v) => v.id === openId);
  const shown = vendors.filter((v) => [v.name, v.legalName, v.gstin, v.vendorCode, v.contactName, v.zone, v.staffCode, v.clientCode]
    .some((x) => x?.toLowerCase().includes(needle)));

  // Resolves to whether it worked, so a form is cleared only once it is saved.
  const run = async (key, fn, done) => {
    setBusy(key); setMsg(null);
    try { await fn(); setMsg({ tone: 'ok', text: done }); load(); return true; }
    catch (err) { setMsg({ tone: 'bad', text: errText(err, 'That did not work.') }); return false; }
    finally { setBusy(null); }
  };
  const create = (e) => {
    e.preventDefault();
    if (!form.name.trim()) { setMsg({ tone: 'bad', text: 'Enter the vendor company name.' }); return; }
    run('create', () => createVendor(form), VENDOR_LOGIN_VISIBLE ? `${form.name} added with its two join codes. Invite its owner next.` : `${form.name} added. Project can now issue it a PO.`)
      .then((ok) => { if (ok) setForm(NEW_VENDOR); });
  };

  return (
    <div style={{ display: 'grid', gap: 16 }}>
      <Notice msg={msg} />
      <Card style={{ padding: 18 }}>
        <SectionHeader icon={Icon.box} title="Add a vendor company"
          description={!VENDOR_LOGIN_VISIBLE ? 'Project picks from these companies when it issues a PO. Vendors do not sign in.' : "Vendors sign in with this workspace's code, then choose Vendor login. Each company gets two join codes: the vendor team code (the owner shares it with their staff and approves them) and the Blue Tokai team code (for your site staff who have no Matrix account; you approve them)."} />
        <form onSubmit={create} style={grid(200)}>
          {VENDOR_FIELDS.filter(([k]) => VENDOR_LOGIN_VISIBLE || k !== 'ownerEmail').map(([k, label, max, type]) => (
            <label key={k} style={labelStyle} htmlFor={`va-${k}`}>{label}<input id={`va-${k}`} type={type || 'text'} required={!label.endsWith('(optional)')} maxLength={max} style={inputStyle} value={form[k]} onChange={(e) => setForm({ ...form, [k]: e.target.value })} /></label>
          ))}
          <label style={{ ...labelStyle, gridColumn: '1 / -1' }} htmlFor="va-address">Registered address<textarea id="va-address" required maxLength={500} style={{ ...inputStyle, height: 64, padding: 10 }} value={form.address} onChange={(e) => setForm({ ...form, address: e.target.value })} /></label>
          <div style={{ alignSelf: 'end' }}><Button type="submit" variant="solid" loading={busy === 'create'}>Add vendor</Button></div>
        </form>
      </Card>
      <Card style={{ padding: 18 }}>
        <SectionHeader icon={Icon.users} title="Vendor companies" count={state.data?.vendors?.length} tone="neutral" onRefresh={load} refreshing={state.refreshing} />
        {state.status === 'loading' && <Loading />}
        {state.status === 'error' && <ErrorState message={state.message} onRetry={load} />}
        {state.status === 'ready' && (state.data.vendors?.length ? (
          <div style={{ display: 'grid', gap: 12 }}>
            <input type="search" aria-label="Find a vendor" placeholder="Find by name, contact, zone, GSTIN or code" style={{ ...inputStyle, maxWidth: 380 }} value={q} onChange={(e) => setQ(e.target.value)} />
            {!shown.length && <EmptyState title="No vendor matches" hint="Try another name, contact, zone, GSTIN or code." />}
            {shown.map((v) => (
              <div key={v.id} style={{ border: `1px solid ${T.line}`, borderRadius: 12, padding: 14, display: 'grid', gap: 12 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', gap: 10, flexWrap: 'wrap' }}>
                  <b style={{ fontSize: 15, alignSelf: 'center' }}>{v.name}</b>
                  <div style={{ display: 'flex', gap: 6 }}><Button size="sm" icon={<Icon.doc size={14} />} aria-label={`Details of ${v.name}`} onClick={() => setOpenId(v.id)}>Details</Button>
                  <Button size="sm" variant={v.status === 'active' ? 'subtle' : 'solid'} loading={busy === `s-${v.id}`}
                    onClick={() => run(`s-${v.id}`, () => updateVendor(v.id, { ...v, status: v.status === 'active' ? 'suspended' : 'active' }),
                      v.status === 'active' ? `${v.name} suspended. Its users can no longer sign in.` : `${v.name} reactivated.`)}>
                    {v.status === 'active' ? 'Suspend' : 'Reactivate'}</Button></div>
                </div>
                {v.status !== 'active' && <div style={{ fontSize: 12.5, color: T.dangerText }}>Suspended: sign-in and joining are blocked.</div>}
                {VENDOR_LOGIN_VISIBLE && <div style={grid(220)}>
                  <CodeCell label="Vendor team code" code={v.staffCode} busy={busy === `t-${v.id}`}
                    onRotate={() => run(`t-${v.id}`, () => rotateVendorCode(v.id, 'staff'), `New vendor team code for ${v.name}.`)} />
                  <CodeCell label="Blue Tokai team code" code={v.clientCode} busy={busy === `c-${v.id}`}
                    onRotate={() => run(`c-${v.id}`, () => rotateVendorCode(v.id, 'client'), `New Blue Tokai team code for ${v.name}.`)} />
                  <form style={{ display: 'grid', gap: 4 }} onSubmit={(e) => { e.preventDefault(); const em = (invite[v.id] || '').trim(); if (!em) return; run(`i-${v.id}`, () => inviteVendorOwner(v.id, em), `${em} invited as owner. They sign in with your workspace code, choose Vendor login and set a password.`).then((ok) => { if (ok) setInvite((x) => ({ ...x, [v.id]: '' })); }); }}>
                    <label style={labelStyle} htmlFor={`va-inv-${v.id}`}>Invite an owner</label>
                    <div style={{ display: 'flex', gap: 6 }}><input id={`va-inv-${v.id}`} type="email" placeholder="owner@vendor.com" style={inputStyle} value={invite[v.id] || ''} onChange={(e) => setInvite({ ...invite, [v.id]: e.target.value })} />
                      <Button type="submit" size="sm" loading={busy === `i-${v.id}`}>Invite</Button></div>
                  </form>
                </div>}
              </div>
            ))}
          </div>
        ) : <EmptyState title="No vendor companies yet" hint="Add the first one above." />)}
      </Card>
      {open && <VendorDetails v={open} onClose={() => setOpenId(null)} />}
    </div>
  );
}

// ── Approvals ───────────────────────────────────────────────────────────────
const JOINING = { owner: 'Vendor owner', client_staff: 'Blue Tokai staff', site_supervisor: 'Vendor staff' };
const WAITING_KINDS = [['all', 'All'], ['po', 'PO approvals'], ['join', 'Joining requests']];

// One list of POs and people joining: what the admin decides, longest waiting
// first, then the requests a vendor owner decides.
function waitingItems(data) {
  const at = (x) => new Date(x.requestedAt || x.createdAt || 0).getTime();
  const theirs = (x) => Number(x.kind === 'join' && x.approver !== 'admin');
  return [...(data?.pos || []).map((p) => ({ kind: 'po', ...p })), ...(data?.pending || []).map((u) => ({ kind: 'join', ...u }))]
    .sort((a, b) => theirs(a) - theirs(b) || at(a) - at(b));
}

function WaitingPo({ p, onDone }) {
  return (
    <div className="vp-card vp-wait">
      <div><div className="vp-row"><span className="vp-tag po">PO approval</span><span className="vp-code">{p.caCode || 'No CA code'}</span></div>
        <b className="vp-wait-title">{p.name}</b>
        <div className="vp-small vp-muted">{[p.city, SITE_TYPE_LABEL[p.siteType], p.model, p.brand].filter(Boolean).join(' · ')}</div>
        <div className="vp-small">For <b>{p.vendorName}</b> · starts {fmtDate(p.startDate, true)} · budget {inr(p.budget)}</div>
        <div className="vp-small vp-muted">{p.requestedBy ? `Asked by ${p.requestedBy}, ` : 'Asked '}{fmtDateTime(p.requestedAt)}</div></div>
      <PoActions p={p} onDone={onDone} />
    </div>
  );
}

function WaitingPerson({ u, busy, onDecide }) {
  return (
    <div className="vp-card vp-wait">
      <div><div className="vp-row"><span className="vp-tag join">Joining</span><span className="vp-tag">{JOINING[u.vendorRole] || 'Vendor staff'}</span></div>
        <b className="vp-wait-title">{u.email}</b>
        <div className="vp-small">Wants to join <b>{u.vendorName}</b></div>
        <div className="vp-small vp-muted">Asked {fmtDateTime(u.createdAt)}</div></div>
      {u.approver === 'admin' ? (
        <div className="vp-row"><button type="button" className="vp-btn primary" disabled={busy} onClick={() => onDecide(u, true)}>Approve</button>
          <button type="button" className="vp-btn danger" disabled={busy} onClick={() => onDecide(u, false)}>Reject</button></div>
      ) : <span className="vp-small vp-muted">The vendor owner decides</span>}
    </div>
  );
}

function ApprovalsPanel({ state, load, onDecided }) {
  const [kind, setKind] = React.useState('all');
  const [busy, setBusy] = React.useState(null);
  const [msg, setMsg] = React.useState(null);
  const decide = async (u, approve) => {
    setBusy(u.id); setMsg(null);
    try { await decideVendorPending(u.id, approve); setMsg({ tone: 'ok', text: approve ? `${u.email} approved. They set a password at first sign-in.` : `${u.email}'s request removed.` }); onDecided(); }
    catch (err) { setMsg({ tone: 'bad', text: errText(err, 'That did not work.') }); }
    finally { setBusy(null); }
  };
  const items = waitingItems(state.data);
  const of = (k) => items.filter((x) => k === 'all' || x.kind === k);
  return (
    <Card style={{ padding: 18 }}>
      <Notice msg={msg} />
      <SectionHeader icon={Icon.check} title="Waiting for approval" count={state.data ? items.length : undefined} onRefresh={load} refreshing={state.refreshing}
        description="POs: a site Project allocated to a vendor, which the vendor sees only once you approve it. Joining: people who used a join code. Blue Tokai staff are always yours to approve; vendor staff follow Settings → Admission, so when owners approve their own staff those show here without buttons." />
      {state.status === 'loading' && <Loading />}
      {state.status === 'error' && <ErrorState message={state.message} onRetry={load} />}
      {state.status === 'ready' && (
        <div className="vp-root vp-embedded"><div className="vp-stack" style={{ gap: 12 }}>
          <div className="vp-chips" role="group" aria-label="Filter approvals">
            {WAITING_KINDS.map(([k, l]) => <button key={k} type="button" className="vp-chip" aria-pressed={kind === k} onClick={() => setKind(k)}>{l} · {of(k).length}</button>)}
          </div>
          {of(kind).map((x) => (x.kind === 'po'
            ? <WaitingPo key={x.id} p={x} onDone={(text) => { setMsg({ tone: 'ok', text }); onDecided(); }} />
            : <WaitingPerson key={x.id} u={x} busy={busy === x.id} onDecide={decide} />))}
          {!of(kind).length && <EmptyState title="Nothing is waiting" />}
        </div></div>
      )}
    </Card>
  );
}

// ── Settings ────────────────────────────────────────────────────────────────
function SettingsPanel() {
  const [state, load] = useLoad(getVendorSettings);
  const [s, setS] = React.useState(null);
  const [busy, setBusy] = React.useState(false);
  const [msg, setMsg] = React.useState(null);
  React.useEffect(() => { if (state.status === 'ready') setS(state.data.settings); }, [state]);

  if (state.status === 'loading' || (state.status === 'ready' && !s)) return <Card style={{ padding: 18 }}><Loading /></Card>;
  if (state.status === 'error') return <Card style={{ padding: 18 }}><ErrorState message={state.message} onRetry={load} /></Card>;
  const set = (k) => (e) => setS({ ...s, [k]: e.target.type === 'checkbox' ? e.target.checked : e.target.value });
  const save = async (e) => {
    e.preventDefault();
    if (!/^#[0-9a-fA-F]{6}$/.test(s.accentColor || '')) { setMsg({ tone: 'bad', text: 'The accent colour must be a hex value like #1D3F8C.' }); return; }
    setBusy(true); setMsg(null);
    try { await updateVendorSettings(s); setMsg({ tone: 'ok', text: 'Vendor settings saved. Vendors see the change on their next page load.' }); load(); }
    catch (err) { setMsg({ tone: 'bad', text: errText(err, 'Could not save settings.') }); }
    finally { setBusy(false); }
  };
  const onLogo = async (e) => {
    const file = e.target.files?.[0]; e.target.value = '';
    if (!file) return;
    setBusy(true); setMsg(null);
    try { await uploadVendorLogo(file); setMsg({ tone: 'ok', text: 'Logo updated.' }); load(); }
    catch (err) { setMsg({ tone: 'bad', text: errText(err, 'Could not upload the logo.') }); }
    finally { setBusy(false); }
  };

  return (
    <form onSubmit={save} style={{ display: 'grid', gap: 16 }}>
      <Notice msg={msg} />
      <Card style={{ padding: 18 }}>
        <SectionHeader icon={Icon.users} title="Admission" description="How new people get into a vendor workspace." />
        <div style={{ display: 'grid', gap: 10 }}>
          <label style={{ display: 'flex', gap: 10, alignItems: 'flex-start', fontSize: 13 }}><input type="radio" name="adm" checked={s.admissionMode === 'owner_approves_staff'} onChange={() => setS({ ...s, admissionMode: 'owner_approves_staff' })} />
            <span><b>Vendor owners approve their own staff.</b> You approve owners and Blue Tokai staff; each owner approves people who join with their company&#39;s vendor team code.</span></label>
          <label style={{ display: 'flex', gap: 10, alignItems: 'flex-start', fontSize: 13 }}><input type="radio" name="adm" checked={s.admissionMode === 'admin_approves_all'} onChange={() => setS({ ...s, admissionMode: 'admin_approves_all' })} />
            <span><b>You approve everyone.</b> Every join request, owner or staff, comes to the Approvals list here.</span></label>
        </div>
      </Card>
      <Card style={{ padding: 18 }}>
        <SectionHeader icon={Icon.clock} title="Daily updates and programme" />
        <div style={grid(180)}>
          <label style={labelStyle} htmlFor="vs-cut">Daily update due by<input id="vs-cut" type="time" style={inputStyle} value={(s.updateCutoffLocal || '19:00').slice(0, 5)} onChange={set('updateCutoffLocal')} /></label>
          <label style={labelStyle} htmlFor="vs-tz">Time zone<input id="vs-tz" style={inputStyle} value={s.timezone || ''} onChange={set('timezone')} /></label>
        </div>
        <p style={{ margin: '10px 0 0', fontSize: 12.5, color: T.textMuted }}>
          Programme length: mall {s.mallDurationDays} days, non-mall {s.nonMallDurationDays} days. Change it with each plan in Templates.</p>
      </Card>
      <Card style={{ padding: 18 }}>
        <SectionHeader icon={Icon.panel} title="Portal branding" description="What vendors see in their portal." />
        <div style={grid(220)}>
          <label style={labelStyle} htmlFor="vs-title">Portal title<input id="vs-title" style={inputStyle} value={s.portalTitle || ''} onChange={set('portalTitle')} /></label>
          <label style={labelStyle} htmlFor="vs-accent">Accent colour<div style={{ display: 'flex', gap: 6 }}>
            <input id="vs-accent" style={inputStyle} value={s.accentColor || ''} onChange={set('accentColor')} placeholder="#1D3F8C" />
            <input type="color" aria-label="Pick accent colour" value={/^#[0-9a-fA-F]{6}$/.test(s.accentColor || '') ? s.accentColor : '#1D3F8C'} onChange={set('accentColor')} style={{ width: 40, height: 36, border: 0, background: 'none' }} /></div></label>
          <label style={labelStyle} htmlFor="vs-support">Support contact<input id="vs-support" style={inputStyle} value={s.supportContact || ''} onChange={set('supportContact')} placeholder="projects@yourbrand.com" /></label>
          <label style={labelStyle} htmlFor="vs-logo">Logo<input id="vs-logo" type="file" accept="image/png,image/jpeg,image/webp" onChange={onLogo} style={{ fontSize: 12.5 }} /></label>
        </div>
        <label style={{ ...labelStyle, marginTop: 12 }} htmlFor="vs-welcome">Welcome message<textarea id="vs-welcome" style={{ ...inputStyle, height: 70, padding: 10 }} value={s.welcomeText || ''} onChange={set('welcomeText')} /></label>
        <div style={{ marginTop: 14, display: 'flex', alignItems: 'center', gap: 10, padding: 12, borderRadius: 10, border: `1px solid ${T.line}` }}>
          <span style={{ width: 28, height: 28, borderRadius: 7, background: /^#[0-9a-fA-F]{6}$/.test(s.accentColor || '') ? s.accentColor : T.accent, overflow: 'hidden', display: 'grid', placeItems: 'center', color: '#fff', fontSize: 11, fontWeight: 800 }}>
            {s.logoUrl ? <img src={s.logoUrl} alt="" style={{ width: '100%', height: '100%', objectFit: 'cover' }} /> : 'BT'}</span>
          <b>{s.portalTitle || 'Fit-out portal'}</b><span style={{ fontSize: 12, color: T.textMuted }}>Preview of the vendor portal header</span>
        </div>
      </Card>
      <div><Button type="submit" variant="solid" loading={busy}>Save settings</Button></div>
    </form>
  );
}

// ── Templates ───────────────────────────────────────────────────────────────
function PhaseEditor({ siteType, rows, duration, onSaved }) {
  const [list, setList] = React.useState(rows);
  const [days, setDays] = React.useState(duration ?? '');
  const [busy, setBusy] = React.useState(false);
  const [msg, setMsg] = React.useState(null);
  React.useEffect(() => setList(rows), [rows]);
  React.useEffect(() => setDays(duration ?? ''), [duration]);
  const total = list.reduce((a, p) => a + (Number(p.weight) || 0), 0);
  const upd = (i, k, v) => setList(list.map((p, j) => (j === i ? { ...p, [k]: v } : p)));
  const save = async () => {
    if (total !== 100) { setMsg({ tone: 'bad', text: `Weights add up to ${total}%. They must total 100%.` }); return; }
    setBusy(true); setMsg(null);
    try { await saveVendorPhases(siteType, list, days); setMsg({ tone: 'ok', text: 'Plan saved. New calculations use it straight away.' }); onSaved(); }
    catch (err) { setMsg({ tone: 'bad', text: errText(err, 'Could not save phases.') }); }
    finally { setBusy(false); }
  };
  const cell = { ...inputStyle, height: 32 };
  return (
    <Card style={{ padding: 18 }}>
      <SectionHeader icon={Icon.layers} title={`Plan phases · ${siteType === 'mall' ? 'Mall' : 'Non-mall'}`}
        description="Days are counted from the start date. Weights decide how much each phase counts toward overall progress. A phase not at 100% after its end day shows as late." />
      <Notice msg={msg} />
      <label style={{ ...labelStyle, maxWidth: 220, marginBottom: 10 }} htmlFor={`vt-days-${siteType}`}>Programme length (days)
        <input id={`vt-days-${siteType}`} type="number" min="5" max="365" style={inputStyle} value={days} onChange={(e) => setDays(e.target.value)} /></label>
      <div style={{ overflowX: 'auto' }}>
        <table style={{ borderCollapse: 'collapse', width: '100%', fontSize: 13 }}>
          <thead><tr>{['Phase', 'Start day', 'End day', 'Weight %', ''].map((h) => <th key={h} style={{ textAlign: 'left', padding: '6px 8px', fontSize: 11, color: T.textFaint }}>{h}</th>)}</tr></thead>
          <tbody>{list.map((p, i) => (
            <tr key={p.phaseKey || i}>
              <td style={{ padding: 4 }}><input aria-label="Phase name" style={cell} value={p.name} onChange={(e) => upd(i, 'name', e.target.value)} /></td>
              <td style={{ padding: 4, width: 100 }}><input aria-label="Start day" type="number" min="1" style={cell} value={p.startDay} onChange={(e) => upd(i, 'startDay', e.target.value)} /></td>
              <td style={{ padding: 4, width: 100 }}><input aria-label="End day" type="number" min="1" style={cell} value={p.endDay} onChange={(e) => upd(i, 'endDay', e.target.value)} /></td>
              <td style={{ padding: 4, width: 100 }}><input aria-label="Weight" type="number" min="0" max="100" style={cell} value={p.weight} onChange={(e) => upd(i, 'weight', e.target.value)} /></td>
              <td style={{ padding: 4, width: 40 }}><Button size="sm" aria-label="Remove phase" onClick={() => setList(list.filter((_, j) => j !== i))}><Icon.trash size={14} /></Button></td>
            </tr>
          ))}</tbody>
        </table>
      </div>
      <div style={{ display: 'flex', gap: 10, alignItems: 'center', marginTop: 10, flexWrap: 'wrap' }}>
        <Button size="sm" onClick={() => setList([...list, { phaseKey: `p${Date.now().toString(36)}`, name: 'New phase', startDay: 1, endDay: 1, weight: 0 }])}>Add phase</Button>
        <span style={{ fontSize: 12.5, color: total === 100 ? T.textMuted : T.dangerText }}>Total weight {total}%</span>
        <Button size="sm" variant="solid" loading={busy} onClick={save}>Save phases</Button>
      </div>
    </Card>
  );
}

function ChecklistEditor({ items, onSaved }) {
  const [list, setList] = React.useState(items);
  const [busy, setBusy] = React.useState(false);
  const [msg, setMsg] = React.useState(null);
  React.useEffect(() => setList(items), [items]);
  const save = async () => {
    if (list.some((it) => !it.label.trim())) { setMsg({ tone: 'bad', text: 'Every checklist item needs a label.' }); return; }
    setBusy(true); setMsg(null);
    try { await saveVendorChecklists(list); setMsg({ tone: 'ok', text: 'Checklists saved.' }); onSaved(); }
    catch (err) { setMsg({ tone: 'bad', text: errText(err, 'Could not save checklists.') }); }
    finally { setBusy(false); }
  };
  const section = (kind, title) => (
    <div style={{ display: 'grid', gap: 6 }}>
      <b style={{ fontSize: 13 }}>{title}</b>
      {list.map((it, i) => (it.kind !== kind ? null : (
        <div key={it.id || `n${i}`} style={{ display: 'flex', gap: 6 }}>
          <input aria-label="Checklist item" style={inputStyle} value={it.label} onChange={(e) => setList(list.map((x, j) => (j === i ? { ...x, label: e.target.value } : x)))} />
          <select aria-label="Who sees this item" style={{ ...inputStyle, width: 190, flexShrink: 0 }} value={it.visibility || (kind === 'mobilisation_vendor' ? 'all' : 'client')}
            onChange={(e) => setList(list.map((x, j) => (j === i ? { ...x, visibility: e.target.value } : x)))}>
            {Object.entries(VISIBILITY_LABEL).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
          </select>
          <Button size="sm" aria-label="Remove item" onClick={() => setList(list.filter((_, j) => j !== i))}><Icon.trash size={14} /></Button>
        </div>
      )))}
      <div><Button size="sm" onClick={() => setList([...list, { id: null, kind, label: '', active: true, visibility: kind === 'mobilisation_vendor' ? 'all' : 'client' }])}>Add item</Button></div>
    </div>
  );
  return (
    <Card style={{ padding: 18 }}>
      <SectionHeader icon={Icon.check} title="Mobilisation checklists" description="Shown on every site's Initiation tab. Vendors tick their list until their initiation details are complete; after that only your staff on the site change either list, so an item only the vendor team sees stays as the vendor left it. Choose who sees each item: everyone, only your team (and you), or only the vendor team (and you). You always see every item and its status." />
      <Notice msg={msg} />
      <div style={grid(280)}>{section('mobilisation_vendor', 'Vendor ticks')}{section('mobilisation_brand', 'Your team ticks')}</div>
      <div style={{ marginTop: 12 }}><Button size="sm" variant="solid" loading={busy} onClick={save}>Save checklists</Button></div>
    </Card>
  );
}

function TemplatesPanel() {
  const [phases, loadPhases] = useLoad(getVendorPhases);
  const [lists, loadLists] = useLoad(getVendorChecklists);
  const [settings, loadSettings] = useLoad(getVendorSettings);
  const bySite = (t) => (phases.data?.phases || []).filter((p) => p.siteType === t);
  const days = (t) => settings.data?.settings?.[t === 'mall' ? 'mallDurationDays' : 'nonMallDurationDays'];
  const saved = () => { loadPhases(); loadSettings(); };
  return (
    <div style={{ display: 'grid', gap: 16 }}>
      {phases.status === 'loading' && <Card style={{ padding: 18 }}><Loading /></Card>}
      {phases.status === 'error' && <Card style={{ padding: 18 }}><ErrorState message={phases.message} onRetry={loadPhases} /></Card>}
      {phases.status === 'ready' && <>
        <PhaseEditor siteType="non_mall" rows={bySite('non_mall')} duration={days('non_mall')} onSaved={saved} />
        <PhaseEditor siteType="mall" rows={bySite('mall')} duration={days('mall')} onSaved={saved} /></>}
      {lists.status === 'loading' && <Card style={{ padding: 18 }}><Loading /></Card>}
      {lists.status === 'error' && <Card style={{ padding: 18 }}><ErrorState message={lists.message} onRetry={loadLists} /></Card>}
      {lists.status === 'ready' && <ChecklistEditor items={lists.data.items || []} onSaved={loadLists} />}
    </div>
  );
}

export default function VendorsTab({ onDecided }) {
  const [sub, setSub] = React.useState(SUB_TABS[0].key);
  const [waiting, loadWaiting] = useLoad(listVendorPending);
  // The count on the sub-tab, and the portal's own badge.
  const decided = () => { loadWaiting(); onDecided?.(); };
  const count = waitingOnAdmin({ ...waiting.data, fitout: 0 });
  const tabs = SUB_TABS.map((t) => (t.key === 'approvals' && count ? { ...t, count } : t));
  return (
    <div style={{ display: 'grid', gap: 16 }}>
      <div>
        <h1 style={{ margin: 0, fontSize: 22, fontWeight: 700, color: T.text }}>Earlier POs and portal settings</h1>
        <p style={{ margin: '4px 0 0', fontSize: 13, color: T.textMuted }}>Sites given to one vendor before the template. They keep their own plan, templates and daily updates.</p>
      </div>
      <SegmentedNav tabs={tabs} active={sub} onChange={setSub} />
      {sub === 'vendors' && <VendorsPanel />}
      {sub === 'ongoing' && (
        <div className="vp-root vp-embedded"><FitoutBoard isAdmin onDecided={decided} /></div>
      )}
      {sub === 'approvals' && <ApprovalsPanel state={waiting} load={loadWaiting} onDecided={decided} />}
      {sub === 'settings' && <SettingsPanel />}
      {sub === 'templates' && <TemplatesPanel />}
    </div>
  );
}
