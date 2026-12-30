// skipcq: JS-0833
// The daily report, built on the Projects Tracker sheet: every activity that
// should be under way, its baseline and current dates, whether it is finished,
// and a comment. Work that is due but not finished must say how many more days
// it needs and why; everything after it then moves by that much.
import React from 'react';
import { fmtDate } from '../../vendor-portal/format.js';
import { addDays, applyReport, daysBetween, plannedOf, plural, schedule } from './plan.js';

const span = (a, b) => (a === b ? fmtDate(a) : `${fmtDate(a)} to ${fmtDate(b)}`);

// An activity as the sheet lists it: number, name, baseline dates, dates now.
// Shared with the stage's activity list.
export function ActivityCells({ t, today, children }) {
  const moved = t.end !== t.base.end || t.start !== t.base.start;
  const left = daysBetween(today, t.end);
  return (<>
    <div className="fo-work-id"><span className="vp-num vp-muted">{t.id}</span><span>{t.name}<span className="vp-small vp-muted">{t.boq}</span>{children}</span></div>
    <div className="fo-cell"><span className="fo-cell-label">Baseline</span><span className="vp-num vp-muted">{span(t.base.start, t.base.end)}</span><span className="vp-small vp-muted">{plural(t.base.days, 'day')}</span></div>
    <div className="fo-cell"><span className="fo-cell-label">Now</span><span className="vp-num">{moved ? <b>{span(t.start, t.end)}</b> : span(t.start, t.end)}</span>
      <span className="vp-small vp-muted">{plural(t.days, 'day')}{t.days > t.base.days && <span className="vp-late">, {t.days - t.base.days} added</span>}</span></div>
    <div className="fo-cell"><span className="fo-cell-label">Status</span>{t.doneOn ? <span className="fo-ok">Finished {fmtDate(t.doneOn)}</span>
      : left < 0 ? <span className="vp-late">{plural(-left, 'day')} past its date</span>
        : t.start > today ? <span className="vp-muted">Not started</span>
          : <span>{left === 0 ? 'Due today' : `${plural(left, 'day')} left`}</span>}</div>
  </>);
}

export function Comments({ s, id }) {
  const all = s.reports.flatMap((r) => r.tasks.filter((t) => t.id === id && t.comment).map((t) => ({ ...t, on: r.on, by: r.by })));
  if (!all.length) return null;
  return (
    <details className="fo-comments vp-small"><summary>{plural(all.length, 'comment')}</summary>
      <ul>{all.map((c) => <li key={c.on}><b>{fmtDate(c.on)}, {c.by}.</b> {c.extra ? `${plural(c.extra, 'day')} added: ` : ''}{c.comment}</li>)}</ul></details>
  );
}

const asTask = (r, due) => ({ id: r.id, done: r.state === 'done', ...(due && r.state !== 'done' ? { extra: Number(r.extra) || 0 } : {}), comment: r.comment.trim() });

// Each row is checked against the dates as the rows above it leave them. Work that
// is due and not answered yet counts as running past today, so what follows it
// has not started and is left out, unless someone picked it (`added`).
function check(s, rows) {
  const tasks = [];
  const at = (list) => schedule(s.siteType, s.startDate, applyReport(s.work, { on: s.today, by: s.me, tasks: list }));
  let plan = at([]);
  const checked = rows.flatMap((r) => {
    const before = plan;
    const t = before.tasks.find((x) => x.id === r.id);
    if (t.start > s.today && !r.added) return [];
    const due = t.end <= s.today;
    const least = daysBetween(t.end, s.today) + 1;
    const task = asTask(r.state ? r : { ...r, extra: least }, due);
    tasks.push(task);
    plan = at(tasks);
    return [{ ...r, t, due, least, moved: daysBetween(before.launch, plan.launch), plan }];
  });
  return { checked, tasks, plan };
}

function ActivityRow({ s, r, set }) {
  const { t } = r;
  const ask = r.due && r.state === 'on';
  const past = daysBetween(t.end, s.today);
  return (
    <li className="fo-work-row">
      <ActivityCells t={t} today={s.today}><Comments s={{ reports: s.reports.filter((x) => x.on !== s.today) }} id={r.id} /></ActivityCells>
      <div className="fo-update">
        <div className="fo-pick" role="radiogroup" aria-label={`${t.id} ${t.name} today`}>{[['on', r.due ? 'Not finished' : 'Still working'], ['done', 'Finished']].map(([v, l]) => (
          <label key={v}><input type="radio" name={`fo-${r.id}`} required checked={r.state === v} onChange={() => set({ state: v, extra: r.extra || String(r.least) })} />{l}</label>))}</div>
        {ask && <label className="fo-days">Extra days needed
          <input type="number" inputMode="numeric" className="vp-input vp-num" required min={r.least} max="180" value={r.extra} onChange={(e) => set({ extra: e.target.value })} /></label>}
        <input className="vp-input fo-comment" maxLength={500} required={ask} pattern=".*\S.*" title="Write a few words" value={r.comment} onChange={(e) => set({ comment: e.target.value })}
          aria-label={`${ask ? 'Reason for the extra days' : 'Comment'} on ${t.name}`} placeholder={ask ? 'Why does it need more days?' : 'Comment (optional)'} />
      </div>
      <p className="vp-small vp-muted" role="status">
        {!r.state && <span className="vp-late">{past ? `This was due on ${fmtDate(t.end)}.` : 'This is due today.'} Is it finished? </span>}
        {ask && Number(r.extra) >= r.least && <>New finish date <b>{fmtDate(addDays(t.end, Number(r.extra)))}</b>. </>}
        {r.state && r.moved !== 0 && <>Later activities move {r.moved > 0 ? '' : 'back '}{plural(Math.abs(r.moved), 'day')}: handover <b>{fmtDate(r.plan.handover, true)}</b>, launch <b>{fmtDate(r.plan.launch, true)}</b>.</>}
        {ask && r.moved === 0 && Number(r.extra) >= r.least && 'Later activities keep their dates.'}
      </p>
    </li>
  );
}

function ProgressField({ s, stage, value, onChange }) {
  const planned = Math.round(plannedOf(stage, s.day));
  const most = stage.limit - 1;
  const n = Math.max(0, Math.min(most, Math.round(Number(value) || 0)));
  return (
    <fieldset className="fo-field">
      <legend>Progress of stage {stage.id}, {stage.name}</legend>
      {stage.done ? <p><b className="fo-ok">{stage.limit} of {stage.limit}%.</b> Every activity is finished.</p> : (<>
        <div className="fo-slide">
          <input type="range" min="0" max={most} value={n} aria-label={`Progress of ${stage.name}, up to ${stage.limit}%`} onChange={(e) => onChange(e.target.value)} />
          <label className="fo-unit"><input type="number" inputMode="numeric" min="0" max={most} className="vp-input vp-num" aria-label={`Progress percent of ${stage.name}`}
            value={value} onChange={(e) => onChange(e.target.value)} /><span>of {stage.limit}%</span></label>
        </div>
        <p className="vp-small vp-muted">{Math.round((n / stage.limit) * 100)}% of this stage is done. The baseline for today is {planned} of {stage.limit}%. It reaches {stage.limit}% when every activity is finished.</p></>)}
    </fieldset>
  );
}

function ReportForm({ s, saved, onSave }) {
  const [rows, setRows] = React.useState(() => {
    const open = check(s, []).plan.tasks.filter((t) => !t.doneOn && (t.start <= s.today || saved?.tasks.some((x) => x.id === t.id)));
    return open.map((t) => {
      const was = saved?.tasks.find((x) => x.id === t.id);
      return { id: t.id, added: Boolean(was), state: was ? (was.done ? 'done' : 'on') : t.end <= s.today ? '' : 'on', extra: was?.extra ? String(was.extra) : '', comment: was?.comment || '' };
    });
  });
  const [progress, setProgress] = React.useState({});
  const [site, setSite] = React.useState({ people: '', material: '', blocker: '', note: '', supervisor: true, ppe: true, ...saved });
  const [ok, setOk] = React.useState(false);
  const { checked, tasks, plan } = check(s, rows);
  const others = plan.tasks.filter((t) => !t.doneOn && !checked.some((r) => r.id === t.id));
  const stages = plan.stages.filter((st) => checked.some((r) => st.tasks.some((t) => t.id === r.id)));
  const entered = (st) => progress[st.id] ?? String(Math.min(s.progress[st.id] || 0, st.limit - 1));
  const touch = (fn) => (x) => { setOk(false); fn(x); };
  const setRow = (id) => touch((patch) => setRows((all) => all.map((r) => (r.id === id ? { ...r, ...patch } : r))));
  const field = (k) => ({ value: site[k], onChange: (e) => { setOk(false); setSite({ ...site, [k]: e.target.value }); } });
  const tick = (k) => ({ type: 'checkbox', checked: site[k], onChange: (e) => { setOk(false); setSite({ ...site, [k]: e.target.checked }); } });
  const save = (e) => {
    e.preventDefault();
    const { people, material, blocker, note, supervisor, ppe } = site;
    onSave({ on: s.today, by: s.me, tasks, people: Number(people) || 0, material: material.trim(), blocker: blocker.trim(), note: note.trim(), supervisor, ppe },
      Object.fromEntries(stages.map((st) => [st.id, Math.max(0, Math.min(st.limit, Math.round(Number(entered(st)) || 0)))])), plan);
    setOk(true);
  };
  return (
    <form className="vp-stack" onSubmit={save}>
      <div className="vp-row vp-between"><h2 className="fo-h2">Today, {fmtDate(s.today, true)}. Day {s.day}</h2>
        <span className={`vp-pill ${saved ? 'ok' : 'warn'}`}>{saved ? 'Report saved' : 'Report not filled'}</span></div>
      <div className="fo-table fo-work">
        <div className="fo-work-row fo-head" aria-hidden="true"><span>Activity</span><span>Baseline</span><span>Now</span><span>Status</span></div>
        <ul>{checked.map((r) => <ActivityRow key={r.id} s={s} r={r} set={setRow(r.id)} />)}</ul>
        {others.length > 0 && <div className="fo-more"><select className="vp-input" aria-label="Update another activity" value="" onChange={(e) => { const id = e.target.value; setOk(false); setRows((all) => [...all.filter((r) => r.id !== id), { id, added: true, state: 'on', extra: '', comment: '' }].sort((a, b) => a.id.localeCompare(b.id))); }}>
          <option value="">Update another activity</option>{others.map((t) => <option key={t.id} value={t.id}>{t.id} {t.name}</option>)}</select></div>}
      </div>
      {stages.map((st) => <ProgressField key={st.id} s={s} stage={st} value={entered(st)} onChange={touch((v) => setProgress((x) => ({ ...x, [st.id]: v })))} />)}
      <fieldset className="fo-field"><legend>On site today</legend>
        <div className="fo-two">
          <label className="vp-field" htmlFor="fo-people">People on site<input id="fo-people" type="number" inputMode="numeric" min="0" max="500" required className="vp-input" {...field('people')} /></label>
          <label className="vp-field" htmlFor="fo-material">Material received<input id="fo-material" className="vp-input" maxLength={500} placeholder="For example, tiles lot 2" {...field('material')} /></label>
          <label className="vp-field" htmlFor="fo-blocker">Anything blocking work<textarea id="fo-blocker" className="vp-input" maxLength={1000} placeholder="Leave empty if nothing" {...field('blocker')} /></label>
          <label className="vp-field" htmlFor="fo-note">Other comments<textarea id="fo-note" className="vp-input" maxLength={1000} {...field('note')} /></label>
          <label className="vp-check"><input {...tick('supervisor')} /><span>The vendor&#39;s supervisor was on site all day</span></label>
          <label className="vp-check"><input {...tick('ppe')} /><span>Everyone wore safety gear</span></label>
        </div>
      </fieldset>
      <div className="vp-row"><button type="submit" className="vp-btn primary">{saved ? 'Save changes' : 'Save today’s report'}</button>
        <span role="status" className="vp-small">{ok && <span className="fo-ok">Saved. You can change it until the day ends.</span>}</span></div>
    </form>
  );
}

function ReportEntry({ s, r }) {
  const name = (id) => s.plan.tasks.find((t) => t.id === id)?.name;
  return (<>
    <ul>{r.tasks.map((t) => (
      <li key={t.id}><span className="vp-num vp-muted">{t.id}</span> {name(t.id)}{t.done ? <b className="fo-ok"> Finished</b> : t.extra ? <b className="vp-late"> {plural(t.extra, 'day')} added</b> : ''}
        {t.comment && <span className="vp-small vp-muted">{t.comment}</span>}</li>))}</ul>
    {r.blocker && <span className="vp-small vp-late">Blocking work: {r.blocker}</span>}
    {r.note && <span className="vp-small">{r.note}</span>}
    <span className="vp-small vp-muted">{[`${r.people} on site`, r.material && `Received ${r.material}`, !r.supervisor && 'Supervisor away', !r.ppe && 'Safety gear missing', r.by].filter(Boolean).join(' · ')}</span>
  </>);
}

// Newest first. A past day without a report stays visible as a gap.
function Reports({ s }) {
  const [all, setAll] = React.useState(false);
  const days = Array.from({ length: Math.max(0, s.day) }, (_, i) => addDays(s.today, -i))
    .map((on) => ({ on, r: s.reports.find((x) => x.on === on) })).filter((d) => d.r || (d.on !== s.today && s.actual < 100));
  if (!days.length) return null;
  return (
    <section className="vp-stack" style={{ gap: 8 }}>
      <div className="vp-row vp-between"><h2 className="fo-h2">Reports</h2><span className="vp-small vp-muted vp-num">{s.reports.length} of {plural(s.day, 'day')} reported</span></div>
      <ul className="fo-log fo-reports">{days.slice(0, all ? undefined : 7).map(({ on, r }) => (
        <li key={on}><span className="vp-num"><b>{fmtDate(on)}</b><span className="vp-small vp-muted">Day {daysBetween(s.startDate, on) + 1}</span></span>
          <div>{r ? <ReportEntry s={s} r={r} /> : <span className="vp-late">No report</span>}</div></li>))}</ul>
      {days.length > 7 && <div><button type="button" className="vp-btn sm" onClick={() => setAll(!all)}>{all ? 'Show the last 7 days' : `Show all ${days.length} days`}</button></div>}
    </section>
  );
}

export default function DailyReport({ s, canEdit, update }) {
  const saved = s.reports.find((r) => r.on === s.today);
  const save = (report, progress, plan) => {
    const moved = daysBetween(s.plan.launch, plan.launch);
    const added = report.tasks.filter((t) => t.extra).map((t) => `${t.id} needs ${plural(t.extra, 'more day', 'more days')} (${t.comment})`);
    update((x) => ({ work: applyReport(x.work, report), reports: [report, ...x.reports.filter((r) => r.on !== report.on)], progress: { ...x.progress, ...progress } }),
      [`Daily report ${saved ? 'changed' : 'saved'}`, ...added, moved !== 0 && `Handover moved to ${fmtDate(plan.handover, true)}`].filter(Boolean).join('. '));
  };
  const closed = s.po.status === 'pending' ? 'Daily reports open once the PO is approved.'
    : s.day < 1 ? `Daily reports start on ${fmtDate(s.startDate, true)}, the initiation date.`
      : !saved && s.actual >= 100 ? 'Every activity is finished.' : !canEdit && !saved ? 'Today’s report is not filled yet.' : '';
  return (
    <div className="vp-stack" style={{ gap: 28 }}>
      {closed ? <p className="vp-muted">{closed}</p> : canEdit && <ReportForm s={s} saved={saved} onSave={save} />}
      <Reports s={s} />
    </div>
  );
}
