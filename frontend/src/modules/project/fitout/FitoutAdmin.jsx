// skipcq: JS-0833
// The business admin's side of the fit-out: every site with its status and cost, the template (stages and activities,
// checklist, daily report), the vendor list and the notifications. LOCALHOST
// SAMPLE, shown in the dev-only admin preview; the real build puts it in
// Business admin, Vendors (fitout-v3-plan.md).
import React from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { ROUTES } from '../../../router/routes.js';
import Icon from '../../shared/primitives/Icon.jsx';
import { fmtDate, lakh } from '../../vendor-portal/format.js';
import FitoutSite from './FitoutSite.jsx';
import FitoutSites, { SiteDrawer } from './FitoutSites.jsx';
import { derive, plural, SITE_TYPE, sum } from './plan.js';
import { useSample } from './sample.js';
import { DEFAULTS, FIELD_TYPE, problems, totalDays } from './template.js';
import { Menu, Popup, StatusPill } from './ui.jsx';
import '../../vendor-portal/vendor-portal.css';
import './fitout.css';

const fresh = () => `n${Date.now().toString(36)}`;
const change = (list, i, patch) => list.map((x, j) => (j === i ? { ...x, ...patch } : x));
const number = (e) => (e.target.value === '' ? null : Number(e.target.value));

// Move up, move down and remove, for row `i` of `list`.
function RowTools({ list, i, set, what }) {
  const move = (by) => { const out = [...list]; out.splice(i + by, 0, ...out.splice(i, 1)); set(out); };
  return (
    <span className="fo-tools">
      <button type="button" className="fo-icon" disabled={i === 0} aria-label={`Move ${what} up`} onClick={() => move(-1)}><Icon name="chevronUp" size={16} stroke={2} /></button>
      <button type="button" className="fo-icon" disabled={i === list.length - 1} aria-label={`Move ${what} down`} onClick={() => move(1)}><Icon name="chevronDown" size={16} stroke={2} /></button>
      <button type="button" className="fo-icon" aria-label={`Remove ${what}`} onClick={() => set(list.filter((_, j) => j !== i))}><Icon name="x" size={16} stroke={2} /></button>
    </span>
  );
}

// Long names wrap instead of being cut off.
const Text = ({ value, onChange, ...rest }) => (
  <textarea rows={1} className="vp-input fo-text" maxLength={300} value={value} onChange={(e) => onChange(e.target.value.replace(/\n/g, ' '))} {...rest} />
);
const Num = ({ value, onChange, ...rest }) => <input type="number" inputMode="numeric" className="vp-input vp-num" value={value ?? ''} onChange={(e) => onChange(number(e))} {...rest} />;

function Stages({ draft, set }) {
  const { stages } = draft;
  const put = (list) => set({ stages: list });
  const over = stages.flatMap((s, i) => (s.planned > s.limit ? [i + 1] : []));
  return (
    <div className="vp-stack">
      <p><b>Non-mall takes {totalDays(draft, 'non_mall')} days, mall {totalDays(draft, 'mall')}.</b> Progress limits total {sum(stages, (s) => s.limit)}%, planned payments {sum(stages, (s) => s.planned)}%.</p>
      <p className="vp-small vp-muted">A stage&#39;s progress limit is the most progress it can report, and the most of the budget its payment may take before you are told.
        {over.length > 0 && ` The planned payment of ${over.length > 1 ? 'stages' : 'stage'} ${over.join(' and ')} is above that limit, so you will be told each time.`}</p>
      {stages.map((s, i) => {
        const tasks = (list) => put(change(stages, i, { tasks: list }));
        return (
          <section key={s.id} className="fo-table fo-edit" aria-label={`Stage ${i + 1}`}>
            <div className="fo-edit-stage">
              <span className="vp-num fo-edit-n">{i + 1}</span>
              <label htmlFor={`fo-e-name-${i}`}>Stage<Text id={`fo-e-name-${i}`} value={s.name} onChange={(name) => put(change(stages, i, { name }))} /></label>
              <label htmlFor={`fo-e-limit-${i}`}>Progress limit %<Num id={`fo-e-limit-${i}`} min="1" max="100" value={s.limit} onChange={(limit) => put(change(stages, i, { limit }))} /></label>
              <label htmlFor={`fo-e-pay-${i}`}>Planned payment %<Num id={`fo-e-pay-${i}`} min="0" max="100" value={s.planned} onChange={(planned) => put(change(stages, i, { planned }))} /></label>
              <RowTools list={stages} i={i} set={put} what={`stage ${i + 1}`} />
            </div>
            <div className="fo-edit-task fo-head" aria-hidden="true"><span /><span>Activity</span><span>Work category</span><span>Non-mall days</span><span>Mall days</span><span /></div>
            <ol>{s.tasks.map((t, j) => {
              const at = `${i + 1}.${j + 1}`;
              const last = i === stages.length - 1 && j === s.tasks.length - 1;
              return (
                <li key={t.id} className="fo-edit-task">
                  <span className="vp-num vp-muted fo-edit-n">{at}</span>
                  <div><Text aria-label={`Activity ${at}`} value={t.name} onChange={(name) => tasks(change(s.tasks, j, { name }))} />
                    {last && <span className="vp-small vp-muted">This is the launch. Handover is the day before it starts.</span>}</div>
                  <Text aria-label={`Work category of ${at}`} value={t.boq} onChange={(boq) => tasks(change(s.tasks, j, { boq }))} />
                  {Object.entries(SITE_TYPE).map(([k, l]) => (
                    <label key={k}><span className="fo-cell-label">{l} days</span><Num min="1" max="365" placeholder="As above" aria-label={`${l} days of ${at}`} value={t.days[k]}
                      onChange={(n) => tasks(change(s.tasks, j, { days: { ...t.days, [k]: n } }))} /></label>))}
                  <RowTools list={s.tasks} i={j} set={tasks} what={`activity ${at}`} />
                </li>);
            })}</ol>
            <div className="fo-more"><button type="button" className="vp-btn sm" onClick={() => tasks([...s.tasks, { id: fresh(), name: '', boq: '', days: { non_mall: 1, mall: 1 } }])}>Add activity to stage {i + 1}</button></div>
          </section>);
      })}
      <p className="vp-small vp-muted">Leave the days empty when an activity shares the dates of the one above it.</p>
      <div><button type="button" className="vp-btn" onClick={() => put([...stages, { id: fresh(), name: '', limit: null, planned: 0, tasks: [{ id: fresh(), name: '', boq: '', days: { non_mall: 1, mall: 1 } }] }])}>Add stage</button></div>
    </div>
  );
}

const OWNERS = [['Projects', ['Projects']], ['NSO', ['NSO']], ['Projects and NSO', ['Projects', 'NSO']]];

function Checklist({ draft, set }) {
  const groups = draft.checklist;
  const put = (list) => set({ checklist: list });
  let n = 0;
  return (
    <div className="vp-stack">
      {groups.map((g, i) => {
        const items = (list) => put(change(groups, i, { items: list }));
        return (
          <section key={g.id ?? g.title} className="fo-table fo-edit" aria-label={`Checklist section ${i + 1}`}>
            <div className="fo-edit-stage fo-edit-group"><label htmlFor={`fo-e-group-${i}`}>Section<Text id={`fo-e-group-${i}`} value={g.title} onChange={(title) => put(change(groups, i, { id: g.id ?? g.title, title }))} /></label>
              <RowTools list={groups} i={i} set={put} what={`section ${i + 1}`} /></div>
            <div className="fo-edit-item fo-head" aria-hidden="true"><span /><span>What</span><span>Coordinate with</span><span>Owner</span><span /></div>
            <ol>{g.items.map((x, j) => {
              n += 1;
              return (
                <li key={x.id} className="fo-edit-item">
                  <span className="vp-num vp-muted fo-edit-n">{n}</span>
                  <Text aria-label={`Checklist item ${n}`} value={x.label} onChange={(label) => items(change(g.items, j, { label }))} />
                  <Text aria-label={`Who to coordinate item ${n} with`} value={x.withWhom} onChange={(withWhom) => items(change(g.items, j, { withWhom }))} />
                  <select className="vp-input" aria-label={`Owner of item ${n}`} value={x.owners.join(' and ')} onChange={(e) => items(change(g.items, j, { owners: OWNERS.find(([l]) => l === e.target.value)[1] }))}>
                    {OWNERS.map(([l]) => <option key={l}>{l}</option>)}</select>
                  <RowTools list={g.items} i={j} set={items} what={`item ${n}`} />
                </li>);
            })}</ol>
            <div className="fo-more"><button type="button" className="vp-btn sm" onClick={() => items([...g.items, { id: fresh(), label: '', withWhom: '', owners: ['Projects'] }])}>Add item</button></div>
          </section>);
      })}
      <div><button type="button" className="vp-btn" onClick={() => put([...groups, { id: fresh(), title: '', items: [] }])}>Add section</button></div>
    </div>
  );
}

function Fields({ draft, set }) {
  const { fields } = draft;
  const put = (list) => set({ fields: list });
  return (
    <div className="vp-stack">
      <p>Every report asks about the activities under way and the progress of their stage. These questions come after that.</p>
      <section className="fo-table fo-edit" aria-label="Daily report questions">
        <div className="fo-edit-field fo-head" aria-hidden="true"><span>Question</span><span>Answer</span><span>Must be filled in</span><span>Show as a warning</span><span /></div>
        <ol>{fields.map((f, i) => (
          <li key={f.id} className="fo-edit-field">
            <Text aria-label={`Question ${i + 1}`} value={f.label} onChange={(label) => put(change(fields, i, { label }))} />
            <select className="vp-input" aria-label={`Answer type of question ${i + 1}`} value={f.type} onChange={(e) => put(change(fields, i, { type: e.target.value }))}>
              {Object.entries(FIELD_TYPE).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
            <label><input type="checkbox" checked={Boolean(f.required)} disabled={f.type === 'tick'} onChange={(e) => put(change(fields, i, { required: e.target.checked }))} /><span className="fo-cell-label">Must be filled in</span></label>
            <label><input type="checkbox" checked={Boolean(f.warn)} onChange={(e) => put(change(fields, i, { warn: e.target.checked }))} /><span className="fo-cell-label">Show as a warning</span></label>
            <RowTools list={fields} i={i} set={put} what={`question ${i + 1}`} />
          </li>))}</ol>
        <div className="fo-more"><button type="button" className="vp-btn sm" onClick={() => put([...fields, { id: fresh(), label: '', type: 'text' }])}>Add question</button></div>
      </section>
      <p className="vp-small vp-muted">A warning shows in red: an answer that was filled in, or a box that was left unticked. The sheet has no daily report, so these questions start as the ones in today&#39;s daily update.</p>
    </div>
  );
}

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

const TEMPLATE = [['stages', 'Stages and activities', Stages], ['checklist', 'Checklist', Checklist], ['report', 'Daily report', Fields]];
const VIEWS = [['sites', 'Sites', FitoutSites], ['stages', 'Template'], ['vendors', 'Vendors', Vendors], ['notices', 'Notifications', Notices]];
const body = ({ stages, checklist, fields }) => JSON.stringify({ stages, checklist, fields });

export default function FitoutAdmin() {
  const sample = useSample('Business admin');
  const { sites, templates, saveTemplate, reset, update } = sample;
  const [params, setParams] = useSearchParams();
  const part = TEMPLATE.find(([k]) => k === params.get('view'));
  const view = part ? VIEWS[1] : VIEWS.find(([k]) => k === params.get('view')) || VIEWS[0];
  const View = (part || view)[2];
  const show = (k) => setParams({ tab: 'vendors', view: k });
  const at = { tab: 'vendors', view: part ? part[0] : view[0] };
  const [startOver, setStartOver] = React.useState(false);
  const current = templates.at(-1);
  const [draft, setDraft] = React.useState(current);
  const [saved, setSaved] = React.useState(false);
  React.useEffect(() => setDraft(current), [current]);
  const edit = (patch) => { setSaved(false); setDraft((d) => ({ ...d, ...patch })); };
  const isTemplate = Boolean(part);
  const changed = body(draft) !== body(current);
  const wrong = changed ? problems(draft) : [];
  const withPo = sites.filter((s) => s.po);
  const using = withPo.filter((s) => s.po.template === current.version).length;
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
          {l}{k === 'notices' && unread > 0 && <StatusPill tone="bad">{unread}</StatusPill>}</button>))}</div>
      {isTemplate && (<>
        <div className="vp-chips" role="group" aria-label="Part of the template">{TEMPLATE.map(([k, l]) => <button key={k} type="button" className="vp-chip" aria-pressed={k === part[0]} onClick={() => show(k)}>{l}</button>)}</div>
        <div className="vp-row vp-between fo-top"><div>
          <p><b>Template version {current.version}</b>, {current.savedOn ? `saved ${fmtDate(current.savedOn, true)}` : 'from the Projects Tracker sheet'}. {using ? `${plural(using, 'site')} with a PO ${using === 1 ? 'uses' : 'use'} it.` : 'No PO uses it yet.'}
            {withPo.length > using && ` ${withPo.length - using} keep an earlier version.`}</p>
          <p className="vp-small vp-muted">A site keeps the version its PO was issued with. What you save here applies to new POs.</p></div>
          {body(draft) !== body(DEFAULTS) && <button type="button" className="vp-btn" onClick={() => edit(DEFAULTS)}>Go back to the defaults</button>}</div></>)}
      <div id="fo-panel" role="tabpanel" aria-labelledby={`fo-tab-${view[0]}`}>{page ? (
        <FitoutSite key={page.id} s={page} panel={params.get('open')} onPanel={(open) => setParams({ tab: 'vendors', view: 'site', site: page.id, ...(open && { open }) }, { replace: !open })} onBack={() => show('sites')}
          update={(...x) => update(page.id, ...x)} />) : <View draft={draft} set={edit} {...sample} derived={derived} onOpen={(site, stage) => setParams({ ...at, site, ...(stage && { stage }) })} />}</div>
      <div role="status" className={isTemplate && changed ? 'fo-save' : undefined}>
        {isTemplate && changed && (<>
          <div>{wrong.length ? <ul className="vp-late">{wrong.slice(0, 3).map((w) => <li key={w}>{w}</li>)}{wrong.length > 3 && <li>And {wrong.length - 3} more.</li>}</ul>
            : <span>Not saved yet. New POs will use version {current.version + 1}.</span>}</div>
          <span className="vp-row"><button type="button" className="vp-btn" onClick={() => setDraft(current)}>Discard changes</button>
            <button type="button" className="vp-btn primary" disabled={wrong.length > 0} onClick={() => { saveTemplate(draft); setSaved(true); }}>Save template</button></span></>)}
        {isTemplate && !changed && saved && <div className="vp-note ok">Template version {current.version} saved. The next PO will use it.</div>}</div>
      {opened && !page && <SiteDrawer key={opened.id} s={opened} update={(...x) => update(opened.id, ...x)} onClose={() => setParams(at, { replace: true })} />}
      {startOver && (
        <Popup title="Start over?" onClose={() => setStartOver(false)}>
          <p>Reset sample changes saved in this browser.</p>
          <div className="fo-pop-foot"><button type="button" className="vp-btn big" onClick={() => setStartOver(false)}>Cancel</button>
            <button type="button" className="vp-btn primary big" onClick={() => { reset(); setSaved(false); setStartOver(false); }}>Start over</button></div>
        </Popup>)}
    </div></div>
  );
}
