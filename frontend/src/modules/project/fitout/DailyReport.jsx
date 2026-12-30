// skipcq: JS-0833
// The daily report, built on the Projects Tracker sheet: every activity that
// should be under way, its baseline and current dates, whether it is finished,
// and a comment. Work that is due but not finished must say how many more days
// it needs and why; everything after it then moves by that much. A day that was
// missed can be filled in later, as things stood on that day.
import React from 'react';
import { fmtDate } from '../../vendor-portal/format.js';
import { addDays, daysBetween, daysLate, lateText, plannedOf, plural, reported, schedule, vendorsOf, workOf } from './plan.js';

const span = (a, b) => (a === b ? fmtDate(a) : `${fmtDate(a)} to ${fmtDate(b)}`);

// An activity as the sheet lists it: number, name, baseline dates, dates now.
// Shared with the stage's activity list.
export function ActivityCells({ t, today, vendor, past, children }) {
  const moved = t.end !== t.base.end || t.start !== t.base.start;
  const left = daysBetween(today, t.end);
  const over = t.days - t.base.days;
  return (<>
    <div className="fo-work-id"><span className="vp-num vp-muted">{t.id}</span><span>{t.name}<span className="vp-small vp-muted">{[t.boq, vendor].filter(Boolean).join(' · ')}</span>{children}</span></div>
    <div className="fo-cell"><span className="fo-cell-label">Baseline</span><span className="vp-num vp-muted">{span(t.base.start, t.base.end)}</span><span className="vp-small vp-muted">{plural(t.base.days, 'day')}</span></div>
    <div className="fo-cell"><span className="fo-cell-label">Now</span><span className="vp-num">{moved ? <b>{span(t.start, t.end)}</b> : span(t.start, t.end)}</span>
      <span className="vp-small vp-muted">{plural(t.days, 'day')}{over > 0 && <span className="vp-late">, {over} lost</span>}{t.doneOn && over < 0 && <span className="fo-ok">, {-over} saved</span>}</span></div>
    <div className="fo-cell"><span className="fo-cell-label">Status</span>{t.doneOn ? <span className="fo-ok">Finished {fmtDate(t.doneOn)}</span>
      : left < 0 ? <span className="vp-late">{plural(-left, 'day')} past its date</span>
        : t.start > today ? <span className="vp-muted">Not started</span>
          : <span>{left === 0 ? (past ? 'Due that day' : 'Due today') : `${plural(left, 'day')} left`}</span>}</div>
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

// Checks each row against the dates as they stood on day `on`, after the rows
// above it. Work that is due and not finished counts as running past the day, so
// what follows it has not started and is left out, unless someone picked it
// (`added`). `now` is where the site ends up with every other report counted.
function check(s, on, rows) {
  const before = s.reports.filter((r) => r.on < on);
  const after = s.reports.filter((r) => r.on > on);
  const plan = (reports, tasks) => schedule(s.siteType, s.startDate, workOf([...reports, { on, by: s.me, tasks }]));
  const [tasks, asSeen] = [[], []];
  let seen = plan(before, []);
  let now = plan([...before, ...after], []);
  const checked = rows.flatMap((r) => {
    const t = seen.tasks.find((x) => x.id === r.id);
    if (t.start > on && !r.added) return [];
    const least = daysBetween(t.end, on) + 1; // fewest extra days that reach past `on`
    const state = r.state || (least > 0 ? '' : 'on');
    const done = state === 'done';
    // A later report may have finished this work or given it more days already.
    const settled = after.some((x) => x.tasks.some((y) => y.id === r.id && (y.done || y.extra)));
    const ask = state === 'on' && least > 0 && !settled;
    const task = { id: r.id, done, ...(ask ? { extra: Number(r.extra ?? least) || 0 } : {}), comment: r.comment.trim() };
    tasks.push(task);
    asSeen.push(!done && least > 0 && !(task.extra >= least) ? { ...task, extra: least } : task);
    const was = now;
    seen = plan(before, asSeen);
    now = plan([...before, ...after], tasks);
    return [{ ...r, t, state, least, ask, why: ask || (done && least > 1), extra: r.extra ?? String(least), moved: daysBetween(was.launch, now.launch), now }];
  });
  return { checked, tasks, seen, now };
}

function ActivityRow({ s, on, r, set }) {
  const { t, ask, why } = r;
  const valid = !ask || Number(r.extra) >= r.least;
  return (
    <li className="fo-work-row">
      <ActivityCells t={t} today={on} past={on !== s.today} vendor={vendorsOf(s.vendors).length > 1 && s.vendors[t.stage]}><Comments s={{ reports: s.reports.filter((x) => x.on !== on) }} id={r.id} /></ActivityCells>
      <div className="fo-update">
        <div className="fo-pick" role="radiogroup" aria-label={`${t.id} ${t.name}`}>{[['on', r.least > 0 ? 'Not finished' : 'Still working'], ['done', 'Finished']].map(([v, l]) => (
          <label key={v}><input type="radio" name={`fo-${r.id}`} required checked={r.state === v} onChange={() => set({ state: v })} />{l}</label>))}</div>
        {ask && <label className="fo-days">Extra days needed
          <input type="number" inputMode="numeric" className="vp-input vp-num" required min={r.least} max="180" value={r.extra} onChange={(e) => set({ extra: e.target.value })} /></label>}
        <input className="vp-input fo-comment" maxLength={500} required={why} pattern=".*\S.*" title="Write a few words" value={r.comment} onChange={(e) => set({ comment: e.target.value })}
          aria-label={`${why ? 'Reason for the extra days' : 'Comment'} on ${t.name}`} placeholder={ask ? 'Why does it need more days?' : why ? 'Why did it take longer?' : 'Comment (optional)'} />
      </div>
      <p className="vp-small vp-muted" role="status">
        {!r.state && <span className="vp-late">{on !== s.today ? 'This was due by then. Was it finished?' : `${r.least > 1 ? `This was due on ${fmtDate(t.end)}` : 'This is due today'}. Is it finished?`} </span>}
        {ask && valid && <>New finish date <b>{fmtDate(addDays(t.end, Number(r.extra)))}</b>. </>}
        {r.state && valid && r.moved !== 0 && <>Later activities move {plural(Math.abs(r.moved), 'day')} {r.moved > 0 ? 'later' : 'earlier'}: handover <b>{fmtDate(r.now.handover, true)}</b>, launch <b>{fmtDate(r.now.launch, true)}</b>. The site is <b>{lateText(daysLate(r.now))}</b>.</>}
        {ask && valid && r.moved === 0 && 'Later activities keep their dates.'}
      </p>
    </li>
  );
}

function ProgressField({ s, on, stage, value, onChange }) {
  const planned = Math.round(plannedOf(stage, daysBetween(s.startDate, on) + 1));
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
        <p className="vp-small vp-muted">{Math.round((n / stage.limit) * 100)}% of this stage is done. The baseline for {on === s.today ? 'today' : 'that day'} is {planned} of {stage.limit}%. It reaches {stage.limit}% when every activity is finished.</p></>)}
    </fieldset>
  );
}

function ReportForm({ s, on, saved, onSave }) {
  const [rows, setRows] = React.useState(() => check(s, on, []).seen.tasks.filter((t) => !t.doneOn).map(({ id }) => {
    const was = saved?.tasks.find((x) => x.id === id);
    return { id, added: Boolean(was), state: was ? (was.done ? 'done' : 'on') : '', extra: was?.extra && String(was.extra), comment: was?.comment || '' };
  }));
  const [progress, setProgress] = React.useState({});
  const [site, setSite] = React.useState({ people: '', material: '', blocker: '', note: '', supervisor: true, ppe: true, ...saved });
  const [ok, setOk] = React.useState(false);
  const { checked, tasks, seen, now } = check(s, on, rows);
  const others = seen.tasks.filter((t) => rows.some((r) => r.id === t.id) && !checked.some((r) => r.id === t.id));
  const stages = seen.stages.filter((st) => checked.some((r) => r.t.stage === st.id));
  const entered = (st) => progress[st.id] ?? String(Math.min(reported(s.reports.filter((r) => r.on <= on), st.id), st.limit - 1));
  const edit = (fn) => (x) => { setOk(false); fn(x); };
  const setRow = (id) => edit((patch) => setRows((all) => all.map((r) => (r.id === id ? { ...r, ...patch } : r))));
  const field = (k) => ({ value: site[k], onChange: edit((e) => setSite({ ...site, [k]: e.target.value })) });
  const tick = (k) => ({ type: 'checkbox', checked: site[k], onChange: edit((e) => setSite({ ...site, [k]: e.target.checked })) });
  const save = (e) => {
    e.preventDefault();
    const { people, material, blocker, note, supervisor, ppe } = site;
    onSave({ on, filledOn: s.today, by: s.me, tasks, people: Number(people) || 0, material: material.trim(), blocker: blocker.trim(), note: note.trim(), supervisor, ppe,
      progress: Object.fromEntries(stages.map((st) => [st.id, Math.max(0, Math.min(st.limit, Math.round(Number(entered(st)) || 0)))])) },
    now, checked.filter((r) => r.why));
    setOk(true);
  };
  return (
    <form className="vp-stack" onSubmit={save}>
      <div className="fo-table fo-work">
        <div className="fo-work-row fo-head" aria-hidden="true"><span>Activity</span><span>Baseline</span><span>Now</span><span>Status</span></div>
        <ul>{checked.map((r) => <ActivityRow key={r.id} s={s} on={on} r={r} set={setRow(r.id)} />)}</ul>
        {others.length > 0 && <div className="fo-more"><select className="vp-input" aria-label="Update another activity" value="" onChange={(e) => setRow(e.target.value)({ added: true })}>
          <option value="">Update another activity</option>{others.map((t) => <option key={t.id} value={t.id}>{t.id} {t.name}</option>)}</select></div>}
      </div>
      {stages.map((st) => <ProgressField key={st.id} s={s} on={on} stage={st} value={entered(st)} onChange={edit((v) => setProgress((x) => ({ ...x, [st.id]: v })))} />)}
      <fieldset className="fo-field"><legend>On site</legend>
        <div className="fo-two">
          <label className="vp-field" htmlFor="fo-people">People on site<input id="fo-people" type="number" inputMode="numeric" min="0" max="500" required className="vp-input" {...field('people')} /></label>
          <label className="vp-field" htmlFor="fo-material">Material received<input id="fo-material" className="vp-input" maxLength={500} placeholder="For example, tiles lot 2" {...field('material')} /></label>
          <label className="vp-field" htmlFor="fo-blocker">Anything blocking work<textarea id="fo-blocker" className="vp-input" maxLength={1000} placeholder="Leave empty if nothing" {...field('blocker')} /></label>
          <label className="vp-field" htmlFor="fo-note">Other comments<textarea id="fo-note" className="vp-input" maxLength={1000} {...field('note')} /></label>
          <label className="vp-check"><input {...tick('supervisor')} /><span>The vendor&#39;s supervisor was on site all day</span></label>
          <label className="vp-check"><input {...tick('ppe')} /><span>Everyone wore safety gear</span></label>
        </div>
      </fieldset>
      <div className="vp-row"><button type="submit" className="vp-btn primary">{saved ? 'Save changes' : `Save ${on === s.today ? 'today’s report' : `the report for ${fmtDate(on)}`}`}</button>
        <span role="status" className="vp-small">{ok && <span className="fo-ok">Saved.</span>}</span></div>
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
    <span className="vp-small vp-muted">{[`${r.people} on site`, r.material && `Received ${r.material}`, !r.supervisor && 'Supervisor away', !r.ppe && 'Safety gear missing', r.by, r.filledOn > r.on && `Filled in on ${fmtDate(r.filledOn)}`].filter(Boolean).join(' · ')}</span>
  </>);
}

// Newest first. A past day without a report stays visible as a gap.
function Reports({ s, onFill }) {
  const [all, setAll] = React.useState(false);
  const days = Array.from({ length: Math.max(0, s.day) }, (_, i) => addDays(s.today, -i))
    .map((on) => ({ on, r: s.reports.find((x) => x.on === on) })).filter((d) => d.r || s.missing.includes(d.on));
  if (!days.length) return null;
  return (
    <section className="vp-stack" style={{ gap: 8 }}>
      <div className="vp-row vp-between"><h2 className="fo-h2">Reports</h2>{s.missing.length > 0 && <span className="vp-small vp-muted vp-num">{plural(s.missing.length, 'day')} without a report</span>}</div>
      <ul className="fo-log fo-reports">{days.slice(0, all ? undefined : 7).map(({ on, r }) => (
        <li key={on}><span className="vp-num"><b>{fmtDate(on)}</b><span className="vp-small vp-muted">Day {daysBetween(s.startDate, on) + 1}</span></span>
          <div>{r ? <ReportEntry s={s} r={r} /> : <span className="vp-row"><span className="vp-late">No report</span>
            {onFill && <button type="button" className="fo-link" aria-label={`Fill in the report for ${fmtDate(on)}`} onClick={() => onFill(on)}>Fill in</button>}</span>}</div></li>))}</ul>
      {days.length > 7 && <div><button type="button" className="vp-btn sm" onClick={() => setAll(!all)}>{all ? 'Show the last 7 days' : `Show all ${days.length} days`}</button></div>}
    </section>
  );
}

export default function DailyReport({ s, canEdit, update }) {
  const [on, setOn] = React.useState(s.today);
  const top = React.useRef(null);
  const saved = s.reports.find((r) => r.on === on);
  const isToday = on === s.today;
  const save = (report, now, slow) => {
    const late = `The site is ${lateText(daysLate(now))}.`;
    const what = slow.map(({ t, ask, extra, least, comment }) => `${t.id} ${t.name} ${ask ? `needs ${plural(Number(extra), 'more day', 'more days')}` : `finished ${plural(least - 1, 'day')} late`}: ${comment.trim().replace(/[.!?]?$/, '.')}`);
    const id = `report-${on}`;
    update((x) => ({
      reports: [report, ...x.reports.filter((r) => r.on !== on)].sort((a, b) => (a.on < b.on ? 1 : -1)),
      // One notice per report. Saving it again replaces the notice, and a closed
      // one comes back only if it now says something else.
      notices: what.length ? [{ id, on: s.today, by: s.me, text: `${what.join(' ')} ${late}`, ...x.notices.find((n) => n.id === id && n.text === `${what.join(' ')} ${late}`) }, ...x.notices.filter((n) => n.id !== id)]
        : x.notices.filter((n) => n.id !== id),
    }), [`Daily report ${isToday ? '' : `for ${fmtDate(on)} `}${saved ? 'changed' : isToday ? 'saved' : 'filled in'}.`, ...what, daysBetween(s.plan.launch, now.launch) !== 0 && `Handover moved to ${fmtDate(now.handover, true)}. ${late}`].filter(Boolean).join(' '));
  };
  const fill = (day) => { setOn(day); requestAnimationFrame(() => { top.current?.scrollIntoView?.({ block: 'center' }); top.current?.focus({ preventScroll: true }); }); };
  const closed = s.po.status === 'pending' ? 'Daily reports open once the PO is approved.'
    : s.day < 1 ? `Daily reports start on ${fmtDate(s.startDate, true)}, the initiation date.`
      : !saved && isToday && s.actual >= 100 ? 'Every activity is finished.' : !canEdit && !saved ? 'Today’s report is not filled yet.' : '';
  return (
    <div className="vp-stack" style={{ gap: 28 }}>
      {closed ? <p className="vp-muted">{closed}</p> : canEdit && (
        <div className="vp-stack">
          <div className="vp-row vp-between"><h2 className="fo-h2 fo-quiet" ref={top} tabIndex={-1}>{isToday ? `Today, ${fmtDate(on, true)}` : fmtDate(on, true)}. Day {daysBetween(s.startDate, on) + 1}</h2>
            <span className="vp-row">
              {!isToday && <button type="button" className="fo-link" onClick={() => setOn(s.today)}>Back to today</button>}
              {isToday && s.missing.length > 0 && <button type="button" className="fo-link" onClick={() => fill(s.missing[0])}>Fill in {plural(s.missing.length, 'missed day')}</button>}
              <span className={`vp-pill ${saved ? 'ok' : 'warn'}`}>{saved ? 'Report saved' : 'Report not filled'}</span></span></div>
          {!isToday && !saved && <p className="vp-small vp-muted">Fill this in as things stood on that day. Later dates follow it.</p>}
          <ReportForm key={on} s={s} on={on} saved={saved} onSave={save} />
        </div>)}
      <Reports s={s} onFill={canEdit && s.po.status !== 'pending' ? fill : undefined} />
    </div>
  );
}
