// skipcq: JS-0833
// Allocation: who from Blue Tokai handles each vendor site, or just `siteId`.
// Opened from FitoutBoard, for the business admin and for Project supervisors.
// Sites nobody handles come first. The server says whom this person may
// put on each site (mayAllocate): the business admin anyone; a Project
// supervisor anyone while the vendor's choice is left to Project, otherwise only
// executives and site staff on sites they handle themselves.
import React from 'react';
import { allocateToSite, listSiteAllocations, removeFromSite, setHandlerChoice } from '../../services/api/vendorAdminApi.js';
import { siteLabel } from './format.js';
import { VENDOR_LOGIN_VISIBLE } from '../../router/routes.js';

const ROLE = { supervisor: 'Supervisor', executive: 'Executive', vendor: 'Site staff' };
const errText = (err, fallback) => err?.detail || err?.message || fallback;
const nameOf = (u) => u.name || u.email;

function SiteRow({ site, people, isAdmin, busy, run }) {
  const [pick, setPick] = React.useState('');
  const here = new Set(site.people.map((u) => u.id));
  const options = people.filter((u) => !here.has(u.id) && site.mayAllocate.includes(u.role));
  const label = siteLabel(site);
  const add = () => {
    const u = options.find((x) => x.id === pick);
    if (u) run(() => allocateToSite(site.id, pick), `${nameOf(u)} now handles ${label}.`);
    setPick('');
  };
  return (
    <div className={`vp-asite${site.people.length ? '' : ' empty'}`}>
      <div className="vp-row"><span className="vp-code">{site.caCode || 'No CA code'}</span><b>{site.name}</b><span className="vp-small vp-muted">{site.city}</span></div>
      <div className="vp-row" style={{ gap: 6 }}>
        {site.people.map((u) => (
          <span key={u.id} className="vp-person" title={u.email}>
            <span>{nameOf(u)} <span className="vp-muted">· {u.available ? ROLE[u.role] : 'no longer in Project'}</span></span>
            {(isAdmin || site.mayAllocate.includes(u.role)) && (
              <button type="button" aria-label={`Take ${nameOf(u)} off ${label}`} disabled={busy}
                onClick={() => run(() => removeFromSite(site.id, u.id), `${nameOf(u)} no longer sees ${label}.`)}>×</button>)}
          </span>
        ))}
        {!site.people.length && <span className="vp-late vp-small">No one yet.</span>}
      </div>
      {site.mayAllocate.length ? (
        <div className="vp-row" style={{ flexWrap: 'nowrap' }}>
          <select className="vp-input" aria-label={`Person to add to ${label}`} value={pick} disabled={!options.length} onChange={(e) => setPick(e.target.value)}>
            <option value="">{options.length ? 'Choose a person' : 'Everyone is added'}</option>
            {options.map((u) => <option key={u.id} value={u.id}>{nameOf(u)} · {ROLE[u.role]}</option>)}
          </select>
          <button type="button" className="vp-btn primary" disabled={busy || !pick} aria-label={`Add to ${label}`} onClick={add}>Add</button>
        </div>
      ) : <span className="vp-small vp-muted">The business admin picks the people for this vendor.</span>}
    </div>
  );
}

function VendorGroup({ v, sites, people, isAdmin, busy, run, single }) {
  return (
    <div className="vp-stack" style={{ gap: 8 }}>
      <div className="vp-row vp-between"><h3>{v.name}{v.status === 'active' ? '' : ' (suspended)'}</h3>
        {isAdmin && !single && (
          <label className="vp-row vp-small" htmlFor={`sa-choice-${v.id}`}>Who picks the people
            <select id={`sa-choice-${v.id}`} className="vp-input" style={{ width: 'auto' }} value={v.handlerChoice} disabled={busy}
              onChange={(e) => run(() => setHandlerChoice(v.id, e.target.value), e.target.value === 'project'
                ? `Project supervisors can now pick people for ${v.name}'s sites. So can you.`
                : `Only you pick people for ${v.name}'s sites. A supervisor you put on a site can still hand it to executives.`)}>
              <option value="project">Project supervisors and me</option>
              <option value="admin">Only me</option>
            </select></label>)}
      </div>
      {sites.map((site) => <SiteRow key={site.id} site={site} people={people} isAdmin={isAdmin} busy={busy} run={run} />)}
      {!sites.length && <p className="vp-small vp-muted">No open sites{v.sites.length ? ' in this filter' : ''}.</p>}
    </div>
  );
}

export default function SiteAllocations({ isAdmin = false, siteId }) {
  const [state, setState] = React.useState({ status: 'loading' });
  const [onlyEmpty, setOnlyEmpty] = React.useState(false);
  const [busy, setBusy] = React.useState(false);
  const [msg, setMsg] = React.useState(null);
  const load = React.useCallback(() => {
    listSiteAllocations().then((data) => setState({ status: 'ready', data }))
      .catch((err) => setState({ status: 'error', message: errText(err, 'Could not load who handles each site.') }));
  }, []);
  React.useEffect(() => { load(); }, [load]);

  // Every change answers with the whole list again.
  const run = async (fn, done) => {
    setBusy(true); setMsg(null);
    try { const data = await fn(); setState({ status: 'ready', data }); setMsg({ tone: 'ok', text: done }); }
    catch (err) { setMsg({ tone: 'bad', text: errText(err, 'That did not work.') }); }
    finally { setBusy(false); }
  };

  const { people = [], vendors = [] } = state.data || {};
  const empty = (site) => !site.people.length;
  const count = (f) => vendors.reduce((n, v) => n + v.sites.filter(f).length, 0);
  const groups = vendors.map((v) => ({ v, sites: v.sites.filter((s) => (siteId ? s.id === siteId : !onlyEmpty || empty(s)))
    .sort((a, b) => Number(empty(b)) - Number(empty(a))) })).filter((g) => g.sites.length || (!siteId && !onlyEmpty));
  return (
    <div className="vp-stack" style={{ gap: 16 }}>
      <p className="vp-small vp-muted">{VENDOR_LOGIN_VISIBLE ? 'These Blue Tokai people can view the site in the vendor portal, which is view only. They choose Vendor login on the sign-in page and use their usual email and password; all their sites are on one page there.' : 'These Blue Tokai people look after the site.'}</p>
      {msg && <div className={`vp-note ${msg.tone}`} role="status">{msg.text}</div>}
      {state.status === 'loading' && <p className="vp-muted">Loading…</p>}
      {state.status === 'error' && <><p className="vp-error">{state.message}</p><div><button type="button" className="vp-btn" onClick={load}>Try again</button></div></>}
      {state.status === 'ready' && !siteId && (
        <div className="vp-chips" role="group" aria-label="Filter allocation">
          <button type="button" className="vp-chip" aria-pressed={!onlyEmpty} onClick={() => setOnlyEmpty(false)}>All sites · {count(() => true)}</button>
          <button type="button" className="vp-chip" aria-pressed={onlyEmpty} onClick={() => setOnlyEmpty(true)}>Needs allocation · {count(empty)}</button>
        </div>)}
      {groups.map(({ v, sites }) => <VendorGroup key={v.id} v={v} sites={sites} people={people} isAdmin={isAdmin} busy={busy} run={run} single={Boolean(siteId)} />)}
      {state.status === 'ready' && !groups.length && <p className="vp-muted">{siteId ? 'This site is no longer open.' : onlyEmpty ? 'Every open site has someone.' : 'No vendor companies yet.'}</p>}
    </div>
  );
}
