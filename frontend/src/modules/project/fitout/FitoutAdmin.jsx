// skipcq: JS-0833
// The business admin's side of the fit-out: every site with its status and cost, the
// template, the vendor list and the notifications. LOCALHOST SAMPLE, shown in the
// dev-only admin preview; the real build puts it in Business admin, Vendors
// (fitout-v3-plan.md).
import React from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { ROUTES } from '../../../router/routes.js';
import Icon from '../../shared/primitives/Icon.jsx';
import { fmtDate, lakh } from '../../vendor-portal/format.js';
import FitoutSite from './FitoutSite.jsx';
import FitoutSites, { SiteDrawer } from './FitoutSites.jsx';
import Template, { PARTS, unsaved } from './FitoutTemplate.jsx';
import { derive, plural, sum } from './plan.js';
import { useSample } from './sample.js';
import { Confirm, Menu, StatusPill } from './ui.jsx';
import '../../vendor-portal/vendor-portal.css';
import './fitout.css';

function Vendors({ vendors, setVendors, sites }) {
  const [name, setName] = React.useState('');
  const add = (e) => {
    e.preventDefault();
    const v = name.trim();
    if (!vendors.some((x) => x.toLowerCase() === v.toLowerCase())) setVendors([...vendors, v]);
    setName('');
  };
  const count = (v) => sites.filter((s) => Object.values(s.vendors).includes(v)).length;
  const paid = (v) => sum(sites, (s) => sum(Object.entries(s.payments), ([id, p]) => (p.releasedOn && (s.vendors[id] || Object.values(s.vendors).at(-1)) === v ? p.amount : 0)));
  return (
    <div className="vp-stack">
      <p>The project team picks from this list for each stage. Removing a vendor does not change the sites they are on.</p>
      <ul className="fo-table">{vendors.map((v) => (
        <li key={v} className="fo-wait"><b>{v}</b><span className="vp-muted">{count(v) ? `On ${plural(count(v), 'site')}, paid ${lakh(paid(v))}` : 'On no site'}</span>
          <button type="button" className="vp-btn" aria-label={`Remove ${v}`} onClick={() => setVendors(vendors.filter((x) => x !== v))}>Remove</button></li>))}</ul>
      <form className="vp-row" onSubmit={add}><input className="vp-input fo-find" aria-label="New vendor" placeholder="Vendor name" required pattern=".*\S.*" maxLength={120} value={name} onChange={(e) => setName(e.target.value)} />
        <button type="submit" className="vp-btn primary">Add vendor</button></form>
    </div>
  );
}

// The business admin is told, approves nothing here, and a notification stays
// until they close it.
function Notices({ sites, update }) {
  const all = sites.flatMap((s) => s.notices.map((n) => ({ ...n, s }))).sort((a, b) => (a.on < b.on ? 1 : -1));
  const [open, closed] = [all.filter((n) => !n.closedOn), all.filter((n) => n.closedOn)];
  const close = ({ s, id }) => update(s.id, (x) => ({ notices: x.notices.map((y) => (y.id === id ? { ...y, closedOn: new Date().toLocaleDateString('en-CA') } : y)) }), 'Read and closed a notification');
  const list = (rows) => (
    <ul className="fo-table">{rows.map((n) => (
      <li key={`${n.s.id}-${n.id}`} className="fo-wait">
        <div className="fo-row-id"><b><Link className="fo-link" to={`${ROUTES.PROJECT_VENDOR_FITOUT}?site=${n.s.id}`}>{n.s.name}</Link></b><span className="vp-small vp-muted">{fmtDate(n.on, true)}, {n.by}</span></div>
        <span>{n.text}</span>
        {n.closedOn ? <span className="vp-small vp-muted">Closed {fmtDate(n.closedOn, true)}</span>
          : <button type="button" className="vp-btn" aria-label={`Close the notification about ${n.s.name}`} onClick={() => close(n)}>Close</button>}
      </li>))}</ul>);
  return (
    <div className="vp-stack">
      <p>You are told about payments over a stage&#39;s limit, extra days and late finishes. Nothing here waits for your approval.</p>
      {open.length ? list(open) : <p className="vp-muted">Nothing to read.</p>}
      {closed.length > 0 && <details className="fo-details"><summary><span className="fo-h2">Closed <span className="vp-muted vp-num">{closed.length}</span></span></summary>{list(closed)}</details>}
    </div>
  );
}

const VIEWS = [['sites', 'Sites', FitoutSites], ['stages', 'Template'], ['vendors', 'Vendors', Vendors], ['notices', 'Notifications', Notices]];

export default function FitoutAdmin() {
  const sample = useSample('Business admin');
  const { sites, templates, saveTemplate, reset, update } = sample;
  const [params, setParams] = useSearchParams();
  const part = PARTS.find(([k]) => k === params.get('view'));
  const view = part ? VIEWS[1] : VIEWS.find(([k]) => k === params.get('view')) || VIEWS[0];
  const View = view[2];
  const show = (k) => setParams({ tab: 'vendors', view: k });
  const at = { tab: 'vendors', view: part ? part[0] : view[0] };
  const [startOver, setStartOver] = React.useState(false);
  const current = templates.at(-1);
  const [draft, setDraft] = React.useState(current);
  React.useEffect(() => setDraft(current), [current]);
  const unread = sum(sites, (s) => s.notices.filter((n) => !n.closedOn).length);
  const derived = sites.map((s) => derive(s, 'Business admin', templates, 'admin'));
  // `view=site` is the site's own page; `site` on any other view opens its drawer.
  const opened = derived.find((s) => s.id === params.get('site'));
  const page = params.get('view') === 'site' && opened?.po ? opened : null;
  return (
    <div className="vp-root vp-embedded fo"><div className="vp-stack fo-page fo-shell">
      <header className="fo-header"><h1>Vendor fit-out</h1><StatusPill dot>Sample data</StatusPill>
        <span><Link className="vp-btn big" to={ROUTES.PROJECT_VENDOR_FITOUT}>Project team view<Icon name="external" size={17} /></Link>
          <Menu label="More" items={[{ label: 'Start over', danger: true, onSelect: () => setStartOver(true) }]} /></span></header>
      <div className="fo-tabs" role="tablist" aria-label="Vendor fit-out">{VIEWS.map(([k, l]) => (
        <button key={k} type="button" role="tab" id={`fo-tab-${k}`} aria-controls="fo-panel" aria-selected={k === view[0]} onClick={() => show(k)}>
          {l}{k === 'notices' && unread > 0 && <StatusPill tone="bad">{unread}</StatusPill>}{k === 'stages' && !part && unsaved(draft, current) && <StatusPill tone="warn">Not saved</StatusPill>}</button>))}</div>
      <div id="fo-panel" role="tabpanel" aria-labelledby={`fo-tab-${view[0]}`}>{page ? (
        <FitoutSite key={page.id} s={page} panel={params.get('open')} onPanel={(open) => setParams({ tab: 'vendors', view: 'site', site: page.id, ...(open && { open }) }, { replace: !open })} onBack={() => show('sites')}
          update={(...x) => update(page.id, ...x)} />)
        : part ? <Template part={part} onPart={show} draft={draft} setDraft={setDraft} current={current} sites={sites} onSave={saveTemplate} />
          : <View {...sample} derived={derived} onOpen={(site, stage) => setParams({ ...at, site, ...(stage && { stage }) })} />}</div>
      {opened && !page && <SiteDrawer key={opened.id} s={opened} update={(...x) => update(opened.id, ...x)} onClose={() => setParams(at, { replace: true })} />}
      {startOver && <Confirm title="Start over?" text="Reset sample changes saved in this browser." yes="Start over" onYes={reset} onClose={() => setStartOver(false)} />}
    </div></div>
  );
}
