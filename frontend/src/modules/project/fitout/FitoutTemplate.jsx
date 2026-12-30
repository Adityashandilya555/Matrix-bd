// skipcq: JS-0833
// The business admin's template: the stages with their activities, the checklist and
// the daily report's questions. Rows are read here and changed in a small popup.
// Everything is a draft until it is saved as a new version (see template.js).
import React from 'react';
import Icon from '../../shared/primitives/Icon.jsx';
import { fmtDate } from '../../vendor-portal/format.js';
import { plural, SITE_TYPE, sum } from './plan.js';
import { DEFAULTS, FIELD_TYPE, problems, totalDays } from './template.js';
import { Confirm, Menu, Popup, StatusPill, Tip } from './ui.jsx';

const fresh = () => `n${Date.now().toString(36)}`;
const change = (list, i, patch) => list.map((x, j) => (j === i ? { ...x, ...patch } : x));
const move = (list, from, to) => { const out = [...list]; out.splice(to, 0, ...out.splice(from, 1)); return out; };
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
export const unsaved = (draft, saved) => PARTS.some(([, , key]) => !same(draft[key], saved[key]));

// Adding or changing one thing. `fields` is [{ key, label, type, half, ... }].
function Form({ title, yes, fields, value, hint, onSave, onClose }) {
  const [v, setV] = React.useState(value);
  const set = (key, x) => setV((was) => ({ ...was, [key]: x }));
  const trimmed = () => Object.fromEntries(Object.entries(v).map(([k, x]) => [k, typeof x === 'string' ? x.trim() : x]));
  const said = hint?.(v);
  const ticks = fields.filter((f) => f.type === 'tick');
  return (
    <Popup title={title} onClose={onClose}>
      <form className="fo-form" onSubmit={(e) => { e.preventDefault(); onSave(trimmed()); onClose(); }}>
        {fields.filter((f) => f.type !== 'tick').map(({ key, label, type, half, options, ...rest }) => {
          const props = { id: `fo-f-${key}`, className: 'vp-input', ...rest };
          return (
            <label key={key} className={`vp-field${half ? ' half' : ''}`} htmlFor={props.id}>{label}
              {type === 'select' ? <select {...props} value={v[key]} onChange={(e) => set(key, e.target.value)}>{options.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
                : type === 'number' ? <input type="number" inputMode="numeric" step="1" {...props} value={v[key] ?? ''} onChange={(e) => set(key, e.target.value === '' ? null : Number(e.target.value))} />
                  : <input maxLength={300} pattern=".*\S.*" title="Write a few words" {...props} value={v[key]} onChange={(e) => set(key, e.target.value)} />}</label>);
        })}
        {ticks.length > 0 && <div className="fo-ticks">{ticks.map(({ key, label, off }) => (
          <label key={key} className="vp-check"><input type="checkbox" checked={Boolean(v[key]) && !off?.(v)} disabled={off?.(v)} onChange={(e) => set(key, e.target.checked)} /><span>{label}</span></label>))}</div>}
        {said && <p className="vp-muted">{said}</p>}
        <div className="fo-pop-foot"><button type="button" className="vp-btn big" onClick={onClose}>Cancel</button><button type="submit" className="vp-btn primary big">{yes || title}</button></div>
      </form>
    </Popup>
  );
}

// Rows that can be put in another order: dragged by the handle, or moved from the
// "..." menu, which also works by keyboard and on a phone.
function useRows(list, set) {
  const [from, setFrom] = React.useState(null);
  const [to, setTo] = React.useState(null);
  const end = () => { setFrom(null); setTo(null); };
  return (i, name, onEdit, onRemove = () => set(list.filter((_, j) => j !== i))) => ({
    row: from === null ? {} : {
      'data-drop': to === i && to !== from ? (to < from ? 'before' : 'after') : undefined,
      onDragOver: (e) => { e.preventDefault(); setTo(i); },
      onDrop: (e) => { e.preventDefault(); set(move(list, from, i)); end(); },
    },
    grip: (
      <span className="fo-grip" aria-hidden="true" title="Drag to move" draggable onDragEnd={end}
        onDragStart={(e) => { e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', name); e.dataTransfer.setDragImage(e.currentTarget.closest('li'), 16, 16); setFrom(i); }}><Icon name="grip" size={18} /></span>),
    menu: (
      <Menu label={`Options for ${name}`} items={[{ label: 'Edit', onSelect: onEdit },
        { label: 'Move up', disabled: i === 0, onSelect: () => set(move(list, i, i - 1)) },
        { label: 'Move down', disabled: i === list.length - 1, onSelect: () => set(move(list, i, i + 1)) },
        { label: 'Remove', danger: true, onSelect: onRemove }]} />),
  });
}

const STAGE = [
  { key: 'name', label: 'Name', required: true },
  { key: 'limit', label: 'Progress limit %', type: 'number', half: true, min: 1, max: 100, required: true },
  { key: 'planned', label: 'Planned payment %', type: 'number', half: true, min: 0, max: 100, required: true },
];

function Stages({ draft, set, ask, sure, head }) {
  const { stages } = draft;
  const put = (list) => set({ stages: list });
  const [open, setOpen] = React.useState(stages[0]?.id);
  const rows = useRows(stages, put);
  const [limits, planned] = [sum(stages, (s) => s.limit), sum(stages, (s) => s.planned)];
  const edit = (i) => () => {
    const s = stages[i];
    const id = s?.id ?? fresh();
    ask({ title: s ? 'Edit stage' : 'Add stage', yes: s && 'Apply changes', fields: STAGE, value: { name: s?.name ?? '', limit: s?.limit ?? null, planned: s?.planned ?? null },
      hint: () => `The progress limit is what the stage is worth in the project. It is also the most of the budget its payment may take before the executive has to give a reason.${s || !stages.length ? '' : ' The new stage goes before the last one, which ends with the launch.'}`,
      onSave: (v) => { put(s ? change(stages, i, v) : [...stages.slice(0, -1), { id, ...v, tasks: [] }, ...stages.slice(-1)]); if (!s) setOpen(id); } });
  };
  // What removing a stage takes with it.
  const without = (s) => [
    s.tasks.length && `Its ${plural(s.tasks.length, 'activity goes', 'activities go')} with it.`,
    limits - s.limit !== 100 && `Progress limits will then total ${limits - s.limit}%, and need to be 100% again before you save.`,
    s.planned && `Planned payments drop to ${planned - s.planned}%.`,
  ].filter(Boolean).join(' ') || 'Nothing changes until you save.';
  return (<>
    {head('Add stage', edit(-1), 'A stage’s limit is the most progress it can report, and the most of the budget its payment may take before the executive has to give a reason.')}
    <p className="fo-totals">
      {Object.entries(SITE_TYPE).map(([k, l]) => <StatusPill key={k} tone="info">{totalDays(draft, k)} days {l.toLowerCase()}</StatusPill>)}
      <StatusPill tone={limits === 100 ? 'ok' : 'bad'}>Progress limits {limits}%</StatusPill>
      <StatusPill tone={planned > 100 ? 'bad' : 'paid'}>Planned payments {planned}%</StatusPill>
      {planned < 100 && <StatusPill>{100 - planned}% held back</StatusPill>}</p>
    <ol className="fo-tstages">{stages.map((s, i) => {
      const { row, grip, menu } = rows(i, s.name, edit(i), () => sure({ title: `Remove ${s.name}?`, text: without(s), yes: 'Remove stage', onYes: () => put(stages.filter((x) => x !== s)) }));
      return (
        <li key={s.id} {...row}>
          <div className="fo-tstage">{grip}
            <button type="button" aria-expanded={open === s.id} aria-controls={`fo-t-${s.id}`} onClick={() => setOpen(open === s.id ? null : s.id)}>
              <span className="fo-chip" aria-hidden="true">{i + 1}</span>
              <span className="fo-tname"><b>{s.name}</b>{s.planned > s.limit && <StatusPill tone="warn">Payment above limit</StatusPill>}</span>
              <span className="fo-tcount vp-muted">{plural(s.tasks.length, 'activity', 'activities')}</span>
              <span className="fo-tnum"><b>{s.limit}%</b> <span className="vp-muted">Limit</span></span>
              <span className="fo-tnum"><b>{s.planned}%</b> <span className="vp-muted">Payment</span></span>
              <Icon name="chevron" size={18} /></button>{menu}</div>
          {open === s.id && <div id={`fo-t-${s.id}`}><Activities s={s} launch={i === stages.length - 1} set={(tasks) => put(change(stages, i, { tasks }))} ask={ask} /></div>}
        </li>);
    })}</ol>
  </>);
}

const weightOf = (t) => t.weight ?? 1;

// `launch`: the last activity of the last stage is the launch, and stays last when
// another one is added.
function Activities({ s, launch, set, ask }) {
  const { tasks } = s;
  const rows = useRows(tasks, set);
  const total = sum(tasks, weightOf);
  const equal = tasks.every((t) => weightOf(t) === weightOf(tasks[0]));
  const edit = (i) => () => {
    const t = tasks[i];
    const at = t ? i : tasks.length - (launch && tasks.length ? 1 : 0);
    const timed = at === 0 || (t && launch && i === tasks.length - 1);
    const others = total - (t ? weightOf(t) : 0);
    const days = { type: 'number', half: true, min: 1, max: 365, required: timed, placeholder: timed ? undefined : 'As above' };
    ask({ title: t ? 'Edit activity' : 'Add activity', yes: t && 'Apply changes',
      fields: [{ key: 'name', label: 'Name', required: true }, { key: 'boq', label: 'Trade' }, ...Object.entries(SITE_TYPE).map(([key, l]) => ({ key, label: `${l} days`, ...days })),
        { key: 'weight', label: 'Weight', type: 'number', half: true, min: 1, max: 100, required: true }],
      value: { name: t?.name ?? '', boq: t?.boq ?? '', ...(t?.days ?? { non_mall: null, mall: null }), weight: t ? weightOf(t) : 1 },
      hint: (v) => `${v.weight > 0 ? `Its share of the stage’s progress is ${Math.round((v.weight / (others + v.weight)) * 100)}%. ` : ''}Every activity starts at weight 1, and 2 counts double.${timed ? '' : ' Leave the days empty to share the dates of the activity above.'}`,
      onSave: ({ non_mall: nonMall, mall, weight, ...v }) => {
        const next = { ...(t ?? { id: fresh() }), ...v, days: { non_mall: nonMall, mall }, weight: weight === 1 ? undefined : weight };
        set(t ? change(tasks, i, next) : [...tasks.slice(0, at), next, ...tasks.slice(at)]);
      } });
  };
  return (<>
    {tasks.length > 0 && <div className="fo-trow head" aria-hidden="true"><span /><span>Activity</span><span>Trade</span><span>Share</span>{Object.values(SITE_TYPE).map((l) => <span key={l}>{l} days</span>)}<span /></div>}
    <ol className="fo-trows">{tasks.map((t, i) => {
      const { row, grip, menu } = rows(i, t.name, edit(i));
      const share = `${Math.round((weightOf(t) / total) * 100)}%`;
      return (
        <li key={t.id} className="fo-trow" {...row}>{grip}
          <span className="fo-task">{t.name}{launch && i === tasks.length - 1 && <span className="vp-muted">Handover is the day before it starts</span>}</span>
          <span>{t.boq}</span>
          <span><i>Share </i>{equal ? share : <StatusPill tone="info">{share}</StatusPill>}</span>
          {Object.entries(SITE_TYPE).map(([k, l]) => <span key={k} className={t.days[k] ? undefined : 'vp-muted'}><i>{l} </i>{t.days[k] ?? 'As above'}{t.days[k] && <i>{t.days[k] === 1 ? ' day' : ' days'}</i>}</span>)}
          {menu}</li>);
    })}</ol>
    <div className="fo-tadd"><button type="button" className="vp-btn big" onClick={edit(-1)}><Icon name="plus" size={17} />Add activity</button></div>
  </>);
}

const TEAMS = { Projects: ['Projects'], NSO: ['NSO'], 'Projects and NSO': ['Projects', 'NSO'] };
const team = (x) => x.owners.join(' and ');
const ITEM = [{ key: 'label', label: 'Name', required: true }, { key: 'withWhom', label: 'Contact' }, { key: 'team', label: 'Team', type: 'select', half: true, options: Object.keys(TEAMS).map((k) => [k, k]) }];
const keyOf = (g) => g.id ?? g.title;

function Checklist({ draft, set, ask, sure, head }) {
  const groups = draft.checklist;
  const put = (list) => set({ checklist: list });
  const [at, setAt] = React.useState(null);
  const [q, setQ] = React.useState('');
  const rows = useRows(groups, put);
  const text = q.trim().toLowerCase();
  const hits = (g) => g.items.filter((x) => `${x.label} ${x.withWhom} ${team(x)}`.toLowerCase().includes(text));
  const shown = Math.max(0, groups.findIndex((g) => keyOf(g) === at));
  const g = groups[shown];
  const edit = (i) => () => {
    const was = groups[i];
    const id = was ? keyOf(was) : fresh();
    ask({ title: was ? 'Edit section' : 'Add section', yes: was && 'Apply changes', fields: [{ key: 'title', label: 'Name', required: true }], value: { title: was?.title ?? '' },
      onSave: ({ title }) => { if (was?.title === title) return; put(was ? change(groups, i, { id, title }) : [...groups, { id, title, items: [] }]); setAt(id); setQ(''); } });
  };
  const list = (group, i) => <Items key={keyOf(group)} g={group} show={text ? hits(group) : group.items} searching={Boolean(text)} set={(items) => put(change(groups, i, { items }))} ask={ask} />;
  const found = sum(groups, (x) => hits(x).length);
  return (<>
    {head('Add section', edit(-1))}
    <div className="fo-search wide"><Icon name="search" size={16} /><input type="search" aria-label="Search checklist items" placeholder="Search checklist items" value={q} onChange={(e) => setQ(e.target.value)} /></div>
    <div className="fo-split">
      <ul className="fo-sections" aria-label="Sections">{groups.map((x, i) => {
        const { row, grip } = rows(i, x.title);
        return (
          <li key={keyOf(x)} {...row} className={!text && i === shown ? 'on' : undefined}>{grip}
            <button type="button" aria-current={!text && i === shown ? 'true' : undefined} onClick={() => { setAt(keyOf(x)); setQ(''); }}>{x.title}<StatusPill tone={text && hits(x).length ? 'ok' : 'info'}>{text ? `${hits(x).length} of ` : ''}{x.items.length}</StatusPill></button></li>);
      })}</ul>
      <section className="fo-items" aria-label={text ? 'Search results' : g?.title}>
        {text ? (<>
          <div className="fo-items-top"><h3>{found ? plural(found, 'item') : 'No item'} found</h3><button type="button" className="fo-link" onClick={() => setQ('')}>Show all</button></div>
          {groups.map(list)}</>)
          : !g ? <p className="fo-tadd vp-muted">Add a section to start the checklist.</p> : (<>
            <div className="fo-items-top"><h3>{g.title}</h3>{rows(shown, g.title, edit(shown), () => sure({ title: `Remove ${g.title}?`, text: g.items.length ? `Its ${plural(g.items.length, 'item goes', 'items go')} with it.` : 'It has no items.', yes: 'Remove section', onYes: () => put(groups.filter((x) => x !== g)) })).menu}</div>
            {list(g, shown)}</>)}
      </section>
    </div>
  </>);
}

function Items({ g, show, searching, set, ask }) {
  const rows = useRows(g.items, set);
  const edit = (i) => () => {
    const x = g.items[i];
    ask({ title: x ? 'Edit item' : 'Add item', yes: x && 'Apply changes', fields: ITEM, value: { label: x?.label ?? '', withWhom: x?.withWhom ?? '', team: x ? team(x) : 'Projects' },
      onSave: ({ team: t, ...v }) => { const next = { ...(x ?? { id: fresh() }), ...v, owners: TEAMS[t] }; set(x ? change(g.items, i, next) : [...g.items, next]); } });
  };
  return (<>
    <ol className="fo-trows">{show.map((x) => {
      const i = g.items.indexOf(x);
      const { row, grip, menu } = rows(i, x.label, edit(i));
      return (
        <li key={x.id} className="fo-titem" {...row}>{searching ? <span /> : grip}
          <span><span className="fo-task">{x.label}</span><span className="vp-muted">{[x.withWhom, team(x), searching && g.title].filter(Boolean).join(' · ')}</span></span>{menu}</li>);
    })}</ol>
    {!searching && <div className="fo-tadd"><button type="button" className="vp-btn big" onClick={edit(-1)}><Icon name="plus" size={17} />Add item</button></div>}
  </>);
}

const QUESTION = [{ key: 'label', label: 'Name', required: true }, { key: 'type', label: 'Answer type', type: 'select', options: Object.entries(FIELD_TYPE) },
  { key: 'required', label: 'Required', type: 'tick', off: (v) => v.type === 'tick' }, { key: 'warn', label: 'Warning', type: 'tick' }];

function Questions({ draft, set, ask, head }) {
  const { fields } = draft;
  const put = (list) => set({ fields: list });
  const rows = useRows(fields, put);
  const edit = (i) => () => {
    const f = fields[i];
    ask({ title: f ? 'Edit question' : 'Add question', yes: f && 'Apply changes', fields: QUESTION, value: { type: 'number', label: '', ...f },
      hint: ({ type }) => ({ number: 'With a warning, any number above 0 shows in red. Use it for problems, such as accidents.', tick: 'With a warning, a box left unticked shows in red. A tick box is never required.' })[type] || 'With a warning, anything written here shows in red. Use it for problems.',
      onSave: ({ label, type, required, warn }) => {
        const next = { id: f?.id ?? fresh(), label, type, ...(required && type !== 'tick' && { required }), ...(warn && { warn }) };
        put(f ? fields.map((x) => (x === f ? next : x)) : [...fields, next]);
      } });
  };
  return (<>
    {head('Add question', edit(-1))}
    <p className="vp-muted">Every update first asks about the activities under way. These questions come after them.</p>
    <ol className="fo-tcard fo-trows">{fields.map((f, i) => {
      const { row, grip, menu } = rows(i, f.label, edit(i));
      return (
        <li key={f.id} className="fo-titem" {...row}>{grip}
          <span className="fo-task">{f.label}</span>
          <span className="fo-tpills"><StatusPill>{FIELD_TYPE[f.type]}</StatusPill>{f.required && <StatusPill tone="ok">Required</StatusPill>}{f.warn && <StatusPill tone="warn">Warning</StatusPill>}</span>{menu}</li>);
    })}</ol>
  </>);
}

// [in the address, name, in the template, screen, what "Go back to the defaults" does]
export const PARTS = [
  ['stages', 'Stages', 'stages', Stages, 'The stages and activities go back to the ones in the Projects Tracker sheet.'],
  ['checklist', 'Checklist', 'checklist', Checklist, 'The checklist goes back to the one in the Projects Tracker sheet.'],
  ['report', 'Daily report', 'fields', Questions, 'The questions go back to the six it started with.'],
];

export default function Template({ part, onPart, draft, setDraft, current, sites, onSave }) {
  const [form, ask] = React.useState(null);
  const [confirm, sure] = React.useState(null);
  const [savedAs, setSavedAs] = React.useState(null);
  const [view, , key, Part, defaults] = part;
  const set = (patch) => { setSavedAs(null); setDraft((d) => ({ ...d, ...patch })); };
  const saved = savedAs === current.version;
  const changed = unsaved(draft, current);
  const wrong = changed ? problems(draft) : [];
  const withPo = sites.filter((s) => s.po);
  const using = withPo.filter((s) => s.po.template === current.version).length;
  const head = (add, onAdd, about) => (
    <div className="fo-thead"><b>Template version {current.version}</b>
      <Tip label="About template versions">{current.savedOn ? `Saved on ${fmtDate(current.savedOn, true)}.` : 'From the Projects Tracker sheet.'} A site keeps the version its PO was issued with, so changes apply to new POs only. {using ? `${plural(using, 'site')} with a PO ${using === 1 ? 'uses' : 'use'} this version.` : 'No PO uses this version yet.'}{withPo.length > using && ` ${withPo.length - using} ${withPo.length - using === 1 ? 'keeps' : 'keep'} an earlier one.`}{about && <p>{about}</p>}</Tip>
      <button type="button" className="vp-btn primary big" onClick={onAdd}><Icon name="plus" size={18} />{add}</button>
      <Menu label="Template options" items={[{ label: 'Go back to the defaults', disabled: same(draft[key], DEFAULTS[key]), onSelect: () => sure({ title: 'Go back to the defaults?', text: `${defaults} Nothing changes until you save.`, yes: 'Restore defaults', onYes: () => set({ [key]: DEFAULTS[key] }) }) }]} /></div>);
  return (
    <div className="vp-stack fo-template">
      <div><div className="fo-segment" role="group" aria-label="Part of the template">{PARTS.map(([k, l]) => <button key={k} type="button" aria-pressed={k === view} onClick={() => onPart(k)}>{l}</button>)}</div></div>
      <p role="status" className={saved ? 'fo-said' : 'fo-sr'}>{saved && <><Icon name="check" size={16} stroke={2.4} />Template version {current.version} saved. New POs will use it.</>}</p>
      <Part key={`${view}-${current.version}`} draft={draft} set={set} ask={ask} sure={sure} head={head} />
      {changed && (
        <div className="fo-save">
          <p role="status"><b>Unsaved changes</b><span>{wrong[0] || `New POs will use version ${current.version + 1}. Sites under way keep theirs.`}{wrong.length > 1 && ` And ${wrong.length - 1} more to fix.`}</span></p>
          <button type="button" className="vp-btn big" onClick={() => setDraft(current)}>Discard</button>
          <button type="button" className="vp-btn primary big" disabled={wrong.length > 0} onClick={() => { onSave(draft); setSavedAs(current.version + 1); }}>Save</button>
        </div>)}
      {form && <Form {...form} onClose={() => ask(null)} />}
      {confirm && <Confirm {...confirm} onClose={() => sure(null)} />}
    </div>
  );
}
