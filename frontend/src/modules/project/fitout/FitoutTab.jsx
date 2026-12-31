// skipcq: JS-0833
// Project module → Vendor fit-out, built around the Projects Tracker template.
//
// The list groups sites by what they need: a PO (GFC approved and initiation
// date accepted), nothing yet (work under way), or an earlier step. The open
// site and its tab live in the URL, so both can be linked to and Back works: as
// `fitout`, because the app opens its own drawer over the page for `site`. POs
// from before the template open in the page they always had (FitoutBoard).
import React from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useSession } from '../../../state/SessionContext.jsx';
import FitoutBoard from '../../vendor-portal/FitoutBoard.jsx';
import { Dialog } from '../../vendor-portal/FitoutParts.jsx';
import { fmtDate, inr } from '../../vendor-portal/format.js';
import Icon from '../../shared/primitives/Icon.jsx';
import FitoutSite from './FitoutSite.jsx';
import { behind, BRANDS, derive, matches, money, named, payment, plural, schedule, SITE_TYPE, sum, vendorsOf, whole } from './plan.js';
import { overTitle } from './approvals.js';
import SiteDetails from './SiteDetails.jsx';
import { approved, initials, Options, Waiting, wentBack } from './SiteParts.jsx';
import { Frame, StatusPill, Tag } from './ui.jsx';
import { useFitout } from './useFitout.js';
import '../../vendor-portal/vendor-portal.css';
import './fitout.css';

// One site: its name, then what is known about it as buttons. Where it is and who
// works there narrow the list to the same; how it stands leads to the exact place.
function Row({ s, only, go, details, children }) {
  const now = s.running && s.plan.stages.find((st) => !st.done);
  const toDetails = { onClick: () => details(s.id), 'aria-haspopup': 'dialog' };
  const same = (word) => ({ 'aria-pressed': only.on(word), onClick: () => only.set(word) });
  const begun = approved(s);
  return (
    <li className="fo-line">
      <div>
        <h3>{s.po ? <button type="button" onClick={() => go(s.id)}>{s.name}</button> : s.name}{(begun || !s.canIssue) && s.po?.status !== 'pending' && <Tag dot tone={s.status[0]} {...toDetails}>{s.status[1]}</Tag>}
          {s.executive ? <Tag tone="paid" {...same(s.executive)}><span className="fo-face" aria-hidden="true">{initials(s.executive)}</span>{s.executive}{s.mine ? ' (you)' : ''}, executive</Tag> : <span className="fo-lead vp-muted">No executive yet</span>}</h3>
        <div className="fo-tags" role="group" aria-label={`Show sites like ${s.name}`}>
          {[[s.caCode], [s.po && named(s.po), 'document'], [s.city, 'pin'], [SITE_TYPE[s.siteType], 'home'], ...s.vendorNames.map((v) => [v, 'users'])].filter(([word]) => word).map(([word, icon]) => <Tag key={word} icon={icon} {...same(word)}>{word}</Tag>)}</div>
        <div className="fo-tags" role="group" aria-label={`How ${s.name} stands`}>
          {now && <Tag tone="info" onClick={() => go(s.id, null, now.id)}>Stage {now.id}, {now.name}</Tag>}
          {begun && s.day >= 1 && <Tag tone={behind(s) ? 'warn' : 'ok'} onClick={() => go(s.id, 'report')}>{whole(s.actual)}% done, {whole(s.planned)}% planned</Tag>}
          {begun ? <Tag tone="paid" onClick={() => go(s.id, null, s.released.at(-1)?.stage.id)}>{s.paid ? `${money(s.paid)} of ${money(s.budget)} paid` : 'Nothing paid yet'}</Tag>
            : s.budget > 0 && <Tag tone="paid" {...toDetails}>{money(s.budget)} budget</Tag>}
          {!begun && s.startDate && <Tag icon="calendar" {...toDetails}>Starts {fmtDate(s.startDate)}</Tag>}
          {s.expected && <Tag icon="calendar" {...toDetails}>Launch {fmtDate(s.expected.launch)}</Tag>}
          {s.overdue.length > 0 && <Tag tone="bad" {...toDetails}>{plural(s.overdue.length, 'activity', 'activities')} overdue</Tag>}
          {s.released.filter((p) => p.over).map((p) => <Tag key={p.stage.id} tone="bad" onClick={() => go(s.id, null, p.stage.id)}>{overTitle(p.stage.id, p.overBy)}</Tag>)}
          {s.missing.length > 0 && <Tag tone="warn" onClick={() => go(s.id, 'report')}>{plural(s.missing.length, 'daily update')} missed</Tag>}</div>
        {!s.po && s.sentBack && <p className="vp-late">{wentBack(s.sentBack)}</p>}
      </div>
      <div className="fo-line-do"><button type="button" className="vp-btn big" aria-label={`Details of ${s.name}`} {...toDetails}>Details</button>{children}</div>
    </li>
  );
}

function Group({ title, hint, rows, children }) {
  if (!rows.length) return null;
  return (
    <section className="fo-group"><h2>{title}<StatusPill>{rows.length}</StatusPill></h2>
      {hint && <p className="vp-muted">{hint}</p>}
      <ul className="fo-lines">{rows.map(children)}</ul></section>
  );
}

// The project supervisor's own PO is approved as it is issued. Anyone else's waits for them.
// Filled in with what the site's own records say. Whether it is a mall is not among them, so that is asked.
function IssuePo({ s, vendors, executives, approves, onClose, onIssue }) {
  const [f, setF] = React.useState({ number: s.nextNumber || '', template: s.template.version, vendorIds: {}, siteType: s.siteType || '', brand: s.brand || '', executiveId: executives.find((e) => e.id === s.executiveId)?.id || '' });
  const planFor = (siteType) => schedule({ ...s, siteType });
  const plan = f.siteType && planFor(f.siteType);
  const { stages } = plan || s.template;
  const chosen = vendorsOf(f.vendorIds);
  const everyStage = chosen.length === 1 && stages.every((st) => f.vendorIds[st.id]) ? chosen[0] : '';
  const setAll = (v) => setF({ ...f, vendorIds: Object.fromEntries(stages.map((st) => [st.id, v])) });
  return (
    <Dialog side title={`Issue PO for ${s.name}`} onClose={onClose}>
      <form className="vp-stack" onSubmit={(e) => { e.preventDefault(); onIssue({ ...f, number: f.number.trim() }); }}>
        <dl className="fo-facts">
          <div><dt>CA code</dt><dd>{s.caCode || 'Not set'}</dd></div>
          <div><dt>GFC approved</dt><dd>{fmtDate(s.gfcOn, true)}</dd></div>
          <div><dt>Initiation date</dt><dd>{fmtDate(s.startDate, true)}</dd></div>
          <div><dt>Approved project budget</dt><dd>{s.budget ? inr(s.budget) : 'Not approved yet'}</dd></div>
        </dl>
        <label className="vp-field" htmlFor="fo-number">PO number
          <input id="fo-number" className="vp-input" required maxLength={40} pattern=".*\S.*" title="Write a number" value={f.number} onChange={(e) => setF({ ...f, number: e.target.value })} /></label>
        <label className="vp-field" htmlFor="fo-vendor">Vendor for every stage
          <select id="fo-vendor" className="vp-input" value={everyStage} onChange={(e) => setAll(e.target.value)}>
            <option value="">{chosen.length ? 'Different vendors, set below' : 'Choose a vendor'}</option><Options list={vendors} /></select></label>
        {!vendors.length && <p className="vp-late">The vendor list is empty. The business admin adds vendors to it.</p>}
        <div className="vp-grid vp-g4">
          <label className="vp-field" htmlFor="fo-type">Site type
            <select id="fo-type" className="vp-input" required value={f.siteType} onChange={(e) => setF({ ...f, siteType: e.target.value })}>
              {!f.siteType && <option value="">Choose</option>}{Object.entries(SITE_TYPE).map(([k, l]) => <option key={k} value={k}>{l}, {planFor(k).days} days</option>)}</select></label>
          <label className="vp-field" htmlFor="fo-brand">Brand
            <select id="fo-brand" className="vp-input" required value={f.brand} onChange={(e) => setF({ ...f, brand: e.target.value })}>
              {!f.brand && <option value="">Choose</option>}{BRANDS.map((b) => <option key={b}>{b}</option>)}</select></label>
          {approves && <label className="vp-field" htmlFor="fo-exec">Executive for the daily updates
            <select id="fo-exec" className="vp-input" required value={f.executiveId} onChange={(e) => setF({ ...f, executiveId: e.target.value })}>
              <option value="">{executives.length ? 'Choose' : 'No project executives yet'}</option><Options list={executives} /></select></label>}
        </div>
        <div className="vp-stack" style={{ gap: 6 }}>
          <h3>Baseline from the initiation date</h3>
          <div className="vp-tbl fo-plain"><table>
            <thead><tr><th>Stage</th><th className="fo-right">Payment limit</th><th>Vendor</th></tr></thead>
            <tbody>{stages.map((st) => (
              <tr key={st.id}><td>{st.id}. {st.name}{plan && <span className="vp-small vp-muted vp-num fo-block">{fmtDate(st.start)} to {fmtDate(st.end)}</span>}</td>
                <td className="vp-num fo-right fo-nowrap">{s.budget ? <>{inr(payment(0, s.budget, st.limit).limitAmount)}<span className="vp-small vp-muted fo-block">{st.limit}%</span></> : `${st.limit}%`}</td>
                <td><select className="vp-input" required aria-label={`Vendor for stage ${st.id}, ${st.name}`} value={f.vendorIds[st.id] || ''} onChange={(e) => setF({ ...f, vendorIds: { ...f.vendorIds, [st.id]: e.target.value } })}>
                  <option value="">Choose</option><Options list={vendors} /></select></td></tr>))}</tbody>
          </table></div>
          {plan ? <p>Handover <b>{fmtDate(plan.handover, true)}</b>, launch <b>{fmtDate(plan.launch, true)}</b>, with {plural(plan.tasks.at(-1).base.days, 'day')} planned for the launch.</p>
            : <p className="vp-muted">Choose the site type to see the dates.</p>}
        </div>
        <p className="vp-small vp-muted">{approves ? 'Issuing the PO approves it.' : 'The project supervisor approves the PO. Daily updates, which you fill in, and payments open after that.'} This site keeps template version {s.template.version}, even if the template changes later.</p>
        <div><button type="submit" className="vp-btn primary">{approves ? 'Issue PO' : 'Send for approval'}</button></div>
      </form>
    </Dialog>
  );
}

const FILTERS = [['all', 'All'], ['late', 'Late'], ['non_mall', SITE_TYPE.non_mall], ['mall', SITE_TYPE.mall]];

export default function FitoutTab() {
  const { user, role } = useSession();
  const as = role === 'supervisor' ? 'supervisor' : 'executive';
  const store = useFitout(as, user);
  return <Frame store={store}>{store.sites && <Sites store={store} role={as} />}</Frame>;
}

function Sites({ store, role }) {
  const canEdit = role === 'supervisor';
  const { sites, act, executives, me } = store;
  const vendors = store.vendors.filter((v) => !v.removed);
  const [params, setParams] = useSearchParams();
  const [q, setQ] = React.useState('');
  const [type, setType] = React.useState('all');
  const [issuing, setIssuing] = React.useState(null);
  const [msg, setMsg] = React.useState('');
  const all = sites.map((s) => derive(s, store, role));
  const open = all.find((s) => s.id === params.get('fitout') && s.po);
  const go = (site, tab, stage) => { setMsg(''); setParams(site ? { fitout: site, ...(tab && { tab }), ...(stage && { stage }) } : {}); };

  const unread = sum(sites, (s) => s.notices.filter((n) => !n.closedOn).length);
  const shown = all.filter((s) => (type === 'all' || (type === 'late' ? s.late > 0 : s.siteType === type)) && matches(s, q.trim().toLowerCase()));
  const ready = shown.filter((s) => s.canIssue);
  // The latest site comes first.
  const pending = shown.filter((s) => s.po?.status === 'pending');
  const running = shown.filter((s) => s.po?.status === 'active').sort((a, b) => b.late - a.late);
  const waiting = shown.filter((s) => !s.po && !s.canIssue);

  // A site type sets the filter above; any other word goes in the search box. Again takes it off.
  const only = { on: (word) => word === q || word === SITE_TYPE[type], set: (word) => {
    const [kind] = FILTERS.find(([, l]) => l === word) || [];
    if (kind) setType(type === kind ? 'all' : kind); else setQ(q === word ? '' : word);
  } };
  const row = { only, go, details: (details) => setParams({ details }) };
  const detailed = all.find((s) => s.id === params.get('details'));

  const issue = (s, f) => act(s.id, 'issuePo', f, () => {
    setIssuing(null);
    setMsg(canEdit ? `${named(f)} for ${s.name} issued to ${vendorsOf(f.vendorIds).map((id) => vendors.find((v) => v.id === id).name).join(' and ')}.` : `${named(f)} for ${s.name} sent to the project supervisor for approval.`);
  });
  if (params.get('view') === 'earlier') return (<>
    <div><button type="button" className="vp-btn big" onClick={() => go(null)}><Icon name="arrow" size={17} style={{ transform: 'rotate(180deg)' }} />Back to sites</button></div>
    <header><h1 className="vp-h1">Earlier POs</h1><p className="vp-muted">Issued to one vendor for the whole site, before the template. They keep their own plan and daily updates.</p></header>
    <FitoutBoard canEdit={canEdit} onDecided={store.reload} />
  </>);
  return (<>
      {store.sample && <p className="fo-sample vp-small"><span>Sample data, kept in this browser only. You are {me.name}, project {role}.</span><button type="button" className="fo-link" onClick={() => { store.reset(); go(null); }}>Start over</button>
        <Link className="fo-link" to={`/business-admin-preview?tab=vendors`}>Open the business admin&#39;s side{unread > 0 && `, ${unread} to read`}</Link></p>}
      {open ? (
        <FitoutSite key={open.id} s={open} vendors={vendors} executives={executives} panel={params.get('tab')} onPanel={(t) => go(open.id, t)} onBack={() => go(null)} onDeleted={(text) => { go(null); setMsg(`${text}. ${open.name} is ready for a PO again.`); }}
          act={(...x) => act(open.id, ...x)} />
      ) : (<>
        <header className="vp-row vp-between fo-top">
          <h1 className="vp-h1">Vendor fit-out</h1>
          <div className="vp-row">
            {store.earlier?.count > 0 && <Link className="vp-btn big" to="?view=earlier">Earlier POs</Link>}
            <input type="search" className="vp-input fo-find" aria-label="Find a site by name, code, PO number, city, vendor or executive" placeholder="Site, vendor or executive" value={q} onChange={(e) => setQ(e.target.value)} />
            <div className="vp-chips" role="group" aria-label="Which sites">{FILTERS.map(([k, l]) => (
              <button key={k} type="button" className="vp-chip" aria-pressed={type === k} onClick={() => setType(k)}>{l}{k === 'late' && ` ${all.filter((s) => s.late > 0).length}`}</button>))}</div>
          </div>
        </header>
        <div role="status">{msg && <div className="vp-note ok">{msg}</div>}</div>
        <Waiting sites={all} act={act} onOpen={(id, stage) => go(id, null, stage)} />
        <Group title="PO waiting for approval" hint={canEdit ? 'Check the vendors and approve, or send it back.' : 'With the project supervisor.'} rows={pending}>
          {(s) => <Row key={s.id} s={s} {...row}><button type="button" className={`vp-btn big${canEdit ? ' primary' : ''}`} aria-label={`${canEdit ? 'Review' : 'Open'} the PO for ${s.name}`} onClick={() => go(s.id)}>{canEdit ? 'Review PO' : 'Open PO'}</button></Row>}
        </Group>
        <Group title="Ready for a PO" hint="GFC is approved and the initiation date is accepted." rows={ready}>
          {(s) => <Row key={s.id} s={s} {...row}><button type="button" className="vp-btn primary big" aria-label={`Issue PO for ${s.name}`} onClick={() => setIssuing(s)}>Issue PO</button></Row>}
        </Group>
        <Group title="With a vendor" rows={running}>
          {(s) => <Row key={s.id} s={s} {...row}><button type="button" className="vp-btn big" aria-label={`Open ${s.name}`} onClick={() => go(s.id)}>Open site</button></Row>}
        </Group>
        <Group title="Waiting on an earlier step" hint="These need approved GFC drawings and an accepted initiation date first." rows={waiting}>
          {(s) => <Row key={s.id} s={s} {...row} />}
        </Group>
        {!all.length ? <p className="fo-none">No sites yet. A site is listed here once its GFC drawings are in review with Design.</p>
          : !shown.length && <div className="vp-card"><p className="fo-flush">No site matches. <button type="button" className="fo-link" onClick={() => { setQ(''); setType('all'); }}>Clear the search</button></p></div>}
      </>)}
      {detailed && <SiteDetails s={detailed} go={(tab, stage) => go(detailed.id, tab, stage)} onIssue={() => { setParams({}, { replace: true }); setIssuing(detailed); }} onClose={() => setParams({}, { replace: true })} />}
      {issuing && <IssuePo s={issuing} vendors={vendors} executives={executives} approves={canEdit} onClose={() => setIssuing(null)} onIssue={(f) => issue(issuing, f)} />}
  </>);
}
