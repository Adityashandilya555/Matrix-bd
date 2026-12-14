// skipcq: JS-0833
// Who from Blue Tokai handles each vendor site. Business admin → Ongoing
// fit-outs and Project → Vendor fit-out. The server says whom this person may
// put on each site (mayAllocate): the business admin anyone; a Project
// supervisor anyone while the vendor's choice is left to Project, otherwise only
// executives and site staff on sites they handle themselves.
import React from 'react';
import { allocateToSite, listSiteAllocations, removeFromSite, setHandlerChoice } from '../../services/api/vendorAdminApi.js';

const ROLE = { supervisor: 'Supervisor', executive: 'Executive', vendor: 'Site staff' };
const errText = (err, fallback) => err?.detail || err?.message || fallback;
const nameOf = (u) => u.name || u.email;

function SiteRow({ site, people, isAdmin, busy, run }) {
  const [pick, setPick] = React.useState('');
  const here = new Set(site.people.map((u) => u.id));
  const options = people.filter((u) => !here.has(u.id) && site.mayAllocate.includes(u.role));
  const label = `${site.caCode ? `${site.caCode} ` : ''}${site.name}`;
  return (
    <tr>
      <td><span className="vp-mono">{site.caCode || '—'}</span><br />{site.name}<div className="vp-small vp-muted">{site.city}</div></td>
      <td><div className="vp-row">
        {site.people.map((u) => (
          <span key={u.id} className="vp-person" title={u.email}>
            <span>{nameOf(u)} <span className="vp-muted">· {u.available ? ROLE[u.role] : 'no longer in Project'}</span></span>
            {(isAdmin || site.mayAllocate.includes(u.role)) && (
              <button type="button" aria-label={`Take ${nameOf(u)} off ${label}`} disabled={busy}
                onClick={() => run(() => removeFromSite(site.id, u.id), `${nameOf(u)} no longer sees ${label}.`)}>×</button>)}
          </span>
        ))}
        {!site.people.length && <span className="vp-late vp-small">No one yet. Daily updates need someone here.</span>}
      </div></td>
      <td>{site.mayAllocate.length ? (
        <div className="vp-row" style={{ flexWrap: 'nowrap' }}>
          <select className="vp-input" style={{ minWidth: 170 }} aria-label={`Person to add to ${label}`} value={pick} onChange={(e) => setPick(e.target.value)}>
            <option value="">{options.length ? 'Choose a person' : 'Everyone is added'}</option>
            {options.map((u) => <option key={u.id} value={u.id}>{nameOf(u)} · {ROLE[u.role]}</option>)}
          </select>
          <button type="button" className="vp-btn sm" disabled={busy || !pick} aria-label={`Add to ${label}`}
            onClick={() => { const u = options.find((x) => x.id === pick); run(() => allocateToSite(site.id, pick), `${nameOf(u)} now handles ${label}.`); setPick(''); }}>Add</button>
        </div>
      ) : <span className="vp-small vp-muted">The business admin picks</span>}</td>
    </tr>
  );
}

export default function SiteAllocations({ isAdmin = false, reloadKey = 0 }) {
  const [state, setState] = React.useState({ status: 'loading' });
  const [busy, setBusy] = React.useState(false);
  const [msg, setMsg] = React.useState(null);
  const load = React.useCallback(() => {
    listSiteAllocations().then((data) => setState({ status: 'ready', data }))
      .catch((err) => setState({ status: 'error', message: errText(err, 'Could not load who handles each site.') }));
  }, []);
  React.useEffect(() => { load(); }, [load, reloadKey]);

  // Every change answers with the whole list again.
  const run = async (fn, done) => {
    setBusy(true); setMsg(null);
    try { const data = await fn(); setState({ status: 'ready', data }); setMsg({ tone: 'ok', text: done }); }
    catch (err) { setMsg({ tone: 'bad', text: errText(err, 'That did not work.') }); }
    finally { setBusy(false); }
  };

  const { people = [], vendors = [] } = state.data || {};
  return (
    <section className="vp-card" aria-label="Who handles each site">
      <h2 style={{ fontSize: 18 }}>Who handles each site</h2>
      <p className="vp-small vp-muted">The Blue Tokai people on a site file its daily update and keep its initiation details current. They open the sign-in page, choose Vendor login and use their usual email and password; every site you give them, from any vendor, is on one page there. They also get a reminder bell in the top bar here.</p>
      {msg && <div className={`vp-note ${msg.tone}`} role="status">{msg.text}</div>}
      {state.status === 'loading' && <p className="vp-muted">Loading…</p>}
      {state.status === 'error' && <><p className="vp-error">{state.message}</p><div><button type="button" className="vp-btn" onClick={load}>Try again</button></div></>}
      {state.status === 'ready' && !vendors.length && <p className="vp-muted">No vendor companies yet.</p>}
      {vendors.map((v) => (
        <div key={v.id} className="vp-stack" style={{ gap: 8 }}>
          <div className="vp-row vp-between"><h3>{v.name}{v.status === 'active' ? '' : ' (suspended)'}</h3>
            {isAdmin && (
              <label className="vp-row vp-small" htmlFor={`sa-choice-${v.id}`}>Who picks the people
                <select id={`sa-choice-${v.id}`} className="vp-input" style={{ width: 'auto' }} value={v.handlerChoice} disabled={busy}
                  onChange={(e) => run(() => setHandlerChoice(v.id, e.target.value), e.target.value === 'project'
                    ? `Project supervisors can now pick people for ${v.name}'s sites. So can you.`
                    : `Only you pick people for ${v.name}'s sites. A supervisor you put on a site can still hand it to executives.`)}>
                  <option value="project">Project supervisors and me</option>
                  <option value="admin">Only me</option>
                </select></label>)}
          </div>
          {v.sites.length ? (
            <div className="vp-tbl"><table><thead><tr><th>Site</th><th>Blue Tokai people</th><th>Add</th></tr></thead><tbody>
              {v.sites.map((site) => <SiteRow key={site.id} site={site} people={people} isAdmin={isAdmin} busy={busy} run={run} />)}
            </tbody></table></div>
          ) : <p className="vp-small vp-muted">No open sites.</p>}
        </div>
      ))}
    </section>
  );
}
