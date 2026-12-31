// skipcq: JS-0833
// Project module → Vendor fit-out, redesigned around the Projects Tracker
// template. LOCALHOST SAMPLE: sample.js supplies made-up sites and keeps edits
// in this browser; AppRouter serves this page in development only.
//
// The list groups sites by what they need: a PO (GFC approved and initiation
// date accepted), nothing yet (work under way), or an earlier step. The open
// site and its tab live in the URL, so both can be linked to and Back works.
import React from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useSession } from '../../../state/SessionContext.jsx';
import { Dialog } from '../../vendor-portal/FitoutParts.jsx';
import { fmtDate, inr } from '../../vendor-portal/format.js';
import FitoutSite from './FitoutSite.jsx';
import { behind, derive, matches, money, payment, plural, schedule, SITE_TYPE, sum, vendorsOf, whole } from './plan.js';
import { overTitle } from './approvals.js';
import { EXECUTIVES, useSample } from './sample.js';
import SiteDetails from './SiteDetails.jsx';
import { approved, initials, Waiting } from './SiteParts.jsx';
import { StatusPill, Tag } from './ui.jsx';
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
          {[[s.caCode], [s.city, 'pin'], [SITE_TYPE[s.siteType], 'home'], ...s.vendorNames.map((v) => [v, 'users'])].map(([word, icon]) => <Tag key={word} icon={icon} {...same(word)}>{word}</Tag>)}</div>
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
        {!s.po && s.sentBack && <p className="vp-late">Sent back by {s.sentBack.by}: {s.sentBack.reason}</p>}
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
function IssuePo({ s, vendors, approves, onClose, onIssue }) {
  const [f, setF] = React.useState({ vendors: {}, siteType: s.siteType, brand: s.brand, executive: approves ? '' : s.me });
  const planFor = (siteType) => schedule({ ...s, siteType });
  const plan = planFor(f.siteType);
  const names = vendorsOf(f.vendors);
  const everyStage = names.length === 1 && plan.stages.every((st) => f.vendors[st.id]) ? names[0] : '';
  const setAll = (v) => setF({ ...f, vendors: Object.fromEntries(plan.stages.map((st) => [st.id, v])) });
  return (
    <Dialog side title={`Issue PO for ${s.name}`} onClose={onClose}>
      <form className="vp-stack" onSubmit={(e) => { e.preventDefault(); onIssue(f); }}>
        <dl className="fo-facts">
          <div><dt>GFC approved</dt><dd>{fmtDate(s.gfcOn, true)}</dd></div>
          <div><dt>Initiation date</dt><dd>{fmtDate(s.startDate, true)}</dd></div>
          <div><dt>Approved project budget</dt><dd>{inr(s.budget)}</dd></div>
        </dl>
        <label className="vp-field" htmlFor="fo-vendor">Vendor for every stage
          <select id="fo-vendor" className="vp-input" value={everyStage} onChange={(e) => setAll(e.target.value)}>
            <option value="">{names.length ? 'Different vendors, set below' : 'Choose a vendor'}</option>{vendors.map((v) => <option key={v}>{v}</option>)}</select></label>
        <div className="vp-grid vp-g4">
          <label className="vp-field" htmlFor="fo-type">Site type
            <select id="fo-type" className="vp-input" value={f.siteType} onChange={(e) => setF({ ...f, siteType: e.target.value })}>
              {Object.entries(SITE_TYPE).map(([k, l]) => <option key={k} value={k}>{l}, {planFor(k).days} days</option>)}</select></label>
          <label className="vp-field" htmlFor="fo-brand">Brand
            <select id="fo-brand" className="vp-input" value={f.brand} onChange={(e) => setF({ ...f, brand: e.target.value })}>
              <option>BTC</option><option>GOT</option></select></label>
          {approves && <label className="vp-field" htmlFor="fo-exec">Executive for the daily updates
            <select id="fo-exec" className="vp-input" required value={f.executive} onChange={(e) => setF({ ...f, executive: e.target.value })}>
              <option value="">Choose</option>{EXECUTIVES.map((v) => <option key={v}>{v}</option>)}</select></label>}
        </div>
        <div className="vp-stack" style={{ gap: 6 }}>
          <h3>Baseline from the initiation date</h3>
          <div className="vp-tbl fo-plain"><table>
            <thead><tr><th>Stage</th><th className="fo-right">Payment limit</th><th>Vendor</th></tr></thead>
            <tbody>{plan.stages.map((st) => (
              <tr key={st.id}><td>{st.id}. {st.name}<span className="vp-small vp-muted vp-num fo-block">{fmtDate(st.start)} to {fmtDate(st.end)}</span></td>
                <td className="vp-num fo-right fo-nowrap">{inr(payment(0, s.budget, st.limit).limitAmount)}<span className="vp-small vp-muted fo-block">{st.limit}%</span></td>
                <td><select className="vp-input" required aria-label={`Vendor for stage ${st.id}, ${st.name}`} value={f.vendors[st.id] || ''} onChange={(e) => setF({ ...f, vendors: { ...f.vendors, [st.id]: e.target.value } })}>
                  <option value="">Choose</option>{vendors.map((v) => <option key={v}>{v}</option>)}</select></td></tr>))}</tbody>
          </table></div>
          <p>Handover <b>{fmtDate(plan.handover, true)}</b>, launch <b>{fmtDate(plan.launch, true)}</b>, with {plural(plan.tasks.at(-1).base.days, 'day')} planned for the launch.</p>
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
  const canEdit = role === 'supervisor';
  // The sample signs both roles in as one person, so an executive is played by the first one.
  const me = canEdit ? user?.name || 'You' : EXECUTIVES[0];
  const { sites, templates, update, reset, ...sample } = useSample(me);
  const vendors = sample.vendors.filter((v) => !v.removed).map((v) => v.name);
  const [params, setParams] = useSearchParams();
  const [q, setQ] = React.useState('');
  const [type, setType] = React.useState('all');
  const [issuing, setIssuing] = React.useState(null);
  const [msg, setMsg] = React.useState('');
  const all = sites.map((s) => derive(s, me, templates, canEdit ? 'supervisor' : 'executive'));
  const open = all.find((s) => s.id === params.get('site') && s.po);
  const go = (site, tab, stage) => { setMsg(''); setParams(site ? { site, ...(tab && { tab }), ...(stage && { stage }) } : {}); };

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

  const issue = (s, f) => {
    const to = vendorsOf(f.vendors).join(' and ');
    update(s.id, () => ({ siteType: f.siteType, brand: f.brand, vendors: f.vendors, sentBack: null,
      executive: f.executive, po: { issuedOn: s.today, issuedBy: me, template: s.template.version, ...(canEdit ? { status: 'active', approvedOn: s.today, approvedBy: me } : { status: 'pending' }) } }),
    canEdit ? `PO issued to ${to} and approved` : `PO for ${to} sent for approval`);
    setIssuing(null); setMsg(canEdit ? `PO for ${s.name} issued to ${to}.` : `PO for ${s.name} sent to the project supervisor for approval.`);
  };
  return (
    <div className="vp-root vp-embedded fo"><div className="vp-stack fo-page fo-shell">
      <p className="fo-sample vp-small"><span>Sample data, kept in this browser only. You are {me}, project {canEdit ? 'supervisor' : 'executive'}.</span><button type="button" className="fo-link" onClick={() => { reset(); go(null); }}>Start over</button>
        <Link className="fo-link" to={`/business-admin-preview?tab=vendors`}>Open the business admin&#39;s side{unread > 0 && `, ${unread} to read`}</Link></p>
      {open ? (
        <FitoutSite key={open.id} s={open} vendors={vendors} executives={EXECUTIVES} panel={params.get('tab')} onPanel={(t) => go(open.id, t)} onBack={() => go(null)}
          update={(patch, text) => update(open.id, patch, text)} />
      ) : (<>
        <header className="vp-row vp-between fo-top">
          <h1 className="vp-h1">Vendor fit-out</h1>
          <div className="vp-row">
            <input type="search" className="vp-input fo-find" aria-label="Find a site by name, code, city, vendor or executive" placeholder="Site, vendor or executive" value={q} onChange={(e) => setQ(e.target.value)} />
            <div className="vp-chips" role="group" aria-label="Which sites">{FILTERS.map(([k, l]) => (
              <button key={k} type="button" className="vp-chip" aria-pressed={type === k} onClick={() => setType(k)}>{l}{k === 'late' && ` ${all.filter((s) => s.late > 0).length}`}</button>))}</div>
          </div>
        </header>
        <div role="status">{msg && <div className="vp-note ok">{msg}</div>}</div>
        <Waiting sites={all} update={update} onOpen={(id, stage) => go(id, null, stage)} />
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
        {!shown.length && <div className="vp-card"><p className="fo-flush">No site matches. <button type="button" className="fo-link" onClick={() => { setQ(''); setType('all'); }}>Clear the search</button></p></div>}
      </>)}
      {detailed && <SiteDetails s={detailed} go={(tab, stage) => go(detailed.id, tab, stage)} onIssue={() => { setParams({}, { replace: true }); setIssuing(detailed); }} onClose={() => setParams({}, { replace: true })} />}
      {issuing && <IssuePo s={issuing} vendors={vendors} approves={canEdit} onClose={() => setIssuing(null)} onIssue={(f) => issue(issuing, f)} />}
    </div></div>
  );
}
