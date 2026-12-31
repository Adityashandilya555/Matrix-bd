// skipcq: JS-0833
// Business admin, Vendors: every fit-out site with its status and cost, the template,
// the vendor list and the notifications. POs from before the template, and what is left
// of the vendor portal's settings, are one click away in the page they always had.
import React from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { ROUTES } from '../../../router/routes.js';
import { activateOverride } from '../../../services/api/adminOverride.js';
import VendorsTab from '../../business-admin/vendors/VendorsTab.jsx';
import Icon from '../../shared/primitives/Icon.jsx';
import FitoutNotices from './FitoutNotices.jsx';
import FitoutSite from './FitoutSite.jsx';
import FitoutSites, { SiteDrawer } from './FitoutSites.jsx';
import Template, { PARTS, unsaved } from './FitoutTemplate.jsx';
import FitoutVendors from './FitoutVendors.jsx';
import { derive, plural, sum } from './plan.js';
import { Confirm, Frame, Menu, StatusPill } from './ui.jsx';
import { useFitout } from './useFitout.js';
import '../../vendor-portal/vendor-portal.css';
import './fitout.css';

const VIEWS = [['sites', 'Sites', FitoutSites], ['stages', 'Template'], ['vendors', 'Vendors', FitoutVendors], ['notices', 'Notifications', FitoutNotices]];

const EARLIER = 'earlier';

// `onDecided` lets the portal count again what waits for the business admin.
export default function FitoutAdmin({ onDecided }) {
  const store = useFitout('admin');
  return <Frame store={store}>{store.sites && <Page store={store} onDecided={onDecided} />}</Frame>;
}

function Page({ store, onDecided }) {
  const { sites, templates, saveTemplate } = store;
  const act = (id, step, args, done) => store.act(id, step, args, (text) => { done?.(text); onDecided?.(); });
  const [params, setParams] = useSearchParams();
  const part = PARTS.find(([k]) => k === params.get('view'));
  const view = part ? VIEWS[1] : VIEWS.find(([k]) => k === params.get('view')) || VIEWS[0];
  const View = view[2];
  const show = (k) => setParams({ tab: 'vendors', view: k });
  const vendor = params.get('vendor');
  const at = { tab: 'vendors', view: part ? part[0] : view[0], ...(vendor && { vendor }) };
  const [startOver, setStartOver] = React.useState(false);
  const current = templates.at(-1);
  // Null until something is changed. It stays when someone else saves a new version meanwhile.
  const [draft, setDraft] = React.useState(null);
  const unread = sum(sites, (s) => s.notices.filter((n) => !n.closedOn).length);
  const derived = sites.map((s) => derive(s, store, 'admin'));
  // `view=site` is the site's own page; `site` on any other view opens its drawer.
  const opened = derived.find((s) => s.id === params.get('site'));
  const page = params.get('view') === 'site' && opened?.po ? opened : null;
  if (params.get('view') === EARLIER) return (<>
    <div><button type="button" className="vp-btn big" onClick={() => show('sites')}><Icon name="arrow" size={17} style={{ transform: 'rotate(180deg)' }} />Back to sites</button></div>
    <VendorsTab onDecided={() => { store.reload(); onDecided?.(); }} />
  </>);
  return (<>
      <header className="fo-header"><h1>Vendor fit-out</h1>{store.sample && <StatusPill dot>Sample data</StatusPill>}
        <span><Link className="vp-btn big" to={ROUTES.PROJECT_VENDOR_FITOUT} onClick={() => { if (!store.sample) activateOverride({ role: 'supervisor', module: 'project' }); }}>Project team view<Icon name="external" size={17} /></Link>
          <Menu label="More" items={[store.sample ? { label: 'Start over', danger: true, onSelect: () => setStartOver(true) } : { label: 'Earlier POs and portal settings', onSelect: () => show(EARLIER) }]} /></span></header>
      {store.earlier?.waiting > 0 && <div className="fo-strip"><Icon name="clock" size={18} /><span><b>{plural(store.earlier.waiting, 'PO')} from before the template</b> {store.earlier.waiting === 1 ? 'waits' : 'wait'} for your approval</span>
        <button type="button" className="vp-btn primary big" onClick={() => show(EARLIER)}>Review</button></div>}
      <div className="fo-tabs" role="tablist" aria-label="Vendor fit-out">{VIEWS.map(([k, l]) => (
        <button key={k} type="button" role="tab" id={`fo-tab-${k}`} aria-controls="fo-panel" aria-selected={k === view[0]} onClick={() => show(k)}>
          {l}{k === 'notices' && unread > 0 && <StatusPill tone="bad">{unread}</StatusPill>}{k === 'stages' && !part && draft && unsaved(draft, current) && <StatusPill tone="warn">Not saved</StatusPill>}</button>))}</div>
      <div id="fo-panel" role="tabpanel" aria-labelledby={`fo-tab-${view[0]}`}>{page ? (
        <FitoutSite key={page.id} s={page} panel={params.get('open')} onPanel={(open) => setParams({ tab: 'vendors', view: 'site', site: page.id, ...(open && { open }) }, { replace: !open })} onBack={() => show('sites')}
          act={(...x) => act(page.id, ...x)} />)
        : part ? <Template part={part} onPart={show} draft={draft || current} setDraft={setDraft} current={current} sites={sites} onSave={saveTemplate} />
          : <View {...store} act={act} derived={derived} vendor={vendor} onVendor={(v) => setParams({ tab: 'vendors', view: 'vendors', ...(v && { vendor: v }) }, { replace: !v })} onOpen={(site, stage) => setParams({ ...at, site, ...(stage && { stage }) })} />}</div>
      {opened && !page && <SiteDrawer key={opened.id} s={opened} from={store.vendors.find((v) => v.id === vendor)?.name} act={(...x) => act(opened.id, ...x)} onClose={() => setParams(at, { replace: true })} />}
      {startOver && <Confirm title="Start over?" text="Reset sample changes saved in this browser." yes="Start over" onYes={(close) => { store.reset(); close(); }} onClose={() => setStartOver(false)} />}
  </>);
}
