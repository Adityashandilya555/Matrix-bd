// skipcq: JS-0833
// The daily update, filled in by the executive the supervisor put on the site, and
// the list of all of them. It covers every activity that should be under way: how
// much of it is done, and a comment. Work that is due but not finished must say how
// many more days it needs and why; everything after it then moves by that much. A
// day that was missed can be filled in later, as things stood on that day.
import React from 'react';
import Icon from '../../shared/primitives/Icon.jsx';
import { fmtDate } from '../../vendor-portal/format.js';
import { addDays, answersOf, daysBetween, daysLate, doneOf, history, lateText, plural, schedule, vendorsOf, whole, workOf } from './plan.js';
import { Answers } from './SiteParts.jsx';
import { Drawer, Popup, StatusPill } from './ui.jsx';

// Checks each row against the dates as they stood on day `on`, after the rows
// above it. Work that is due and not finished counts as running past the day, so
// what follows it has not started and is left out, unless someone picked it
// (`added`). `now` is where the site ends up with every other report counted.
// The server checks a saved report the same way: check_report in backend/app/domain/fitout_plan.py.
// eslint-disable-next-line react-refresh/only-export-components
export function check(s, on, rows) {
  const before = s.reports.filter((r) => r.on < on);
  const after = s.reports.filter((r) => r.on > on);
  const plan = (reports, tasks) => schedule(s, workOf([...reports, { on, by: s.me, tasks }]));
  const [tasks, asSeen] = [[], []];
  let seen = plan(before, []);
  let now = plan([...before, ...after], []);
  const checked = rows.flatMap((r) => {
    const t = seen.tasks.find((x) => x.id === r.id);
    if (t.start > on && !r.added) return [];
    const least = daysBetween(t.end, on) + 1; // fewest extra days that reach past `on`
    const pct = Math.max(0, Math.min(100, Math.round(Number(r.pct ?? t.pct) || 0)));
    const done = pct === 100;
    // A later report may have finished this work or given it more days already.
    const settled = after.some((x) => x.tasks.some((y) => y.id === r.id && (y.pct === 100 || y.extra)));
    const ask = !done && least > 0 && !settled;
    const task = { id: r.id, pct, ...(ask ? { extra: Number(r.extra ?? least) || 0 } : {}), comment: r.comment.trim() };
    tasks.push(task);
    asSeen.push(!done && least > 0 && !(task.extra >= least) ? { ...task, extra: least } : task);
    const was = now;
    seen = plan(before, asSeen);
    now = plan([...before, ...after], tasks);
    return [{ ...r, t, was: t.pct, pct: r.pct ?? String(t.pct), done, least, ask, why: ask || (done && least > 1), extra: r.extra ?? String(least), moved: daysBetween(was.launch, now.launch), now }];
  });
  return { checked, tasks, seen, now };
}

function Row({ s, on, r, set }) {
  const { t, ask, why, least, done } = r;
  const id = `fo-row-${t.id}`;
  const due = on === s.today ? 'today' : 'that day';
  return (
    <li>
      <div className="fo-row-top"><b id={id}>{t.name}</b>
        <StatusPill tone={least > 1 ? 'bad' : least > 0 ? 'warn' : 'muted'}>{least > 1 ? `Was due ${fmtDate(t.end)}` : least > 0 ? `Due ${due}` : `Until ${fmtDate(t.end)}`}</StatusPill></div>
      <div className="fo-slide">
        <input type="range" min="0" max="100" step="5" value={Number(r.pct) || 0} aria-label={`How much of ${t.name} is done`} onChange={(e) => set({ pct: e.target.value })} />
        <label className="fo-unit"><input type="number" inputMode="numeric" min="0" max="100" required className="vp-input vp-num" aria-label={`Percent done of ${t.name}`} value={r.pct} onChange={(e) => set({ pct: e.target.value })} />%</label>
        <button type="button" className={`vp-btn${done ? ' fo-done' : ''}`} aria-label={`${done ? 'Finished' : 'Mark finished'}: ${t.name}`} onClick={() => set({ pct: done ? String(r.was) : '100' })}>{done ? <><Icon name="check" size={15} stroke={2.4} />Finished</> : 'Mark finished'}</button>
      </div>
      {ask && <label className="fo-days">Not finished, so how many more days does it need?
        <input type="number" inputMode="numeric" className="vp-input vp-num" required min={least} max={Math.max(180, least)} value={r.extra} onChange={(e) => set({ extra: e.target.value })} /></label>}
      <input className="vp-input" maxLength={500} required={why} pattern=".*\S.*" title="Write a few words" value={r.comment} onChange={(e) => set({ comment: e.target.value })}
        aria-label={`${why ? 'Reason for the extra days' : 'Comment'} on ${t.name}`} placeholder={ask ? 'Why does it need more days? (required)' : why ? 'Why did it take longer? (required)' : 'Comment (optional)'} />
      {(!ask || Number(r.extra) >= least) && r.moved !== 0 && <p role="status" className={`fo-moved${r.moved > 0 ? ' later' : ''}`}>Saving this moves later work {plural(Math.abs(r.moved), 'day')} {r.moved > 0 ? 'later' : 'earlier'}: handover <b>{fmtDate(r.now.handover, true)}</b>. The site is then <b>{lateText(daysLate(r.now))}</b>.</p>}
    </li>
  );
}

// One of the template's own questions.
function Question({ f, value, onChange }) {
  const id = `fo-q-${f.id}`;
  if (f.type === 'tick') return <label className="vp-check"><input type="checkbox" checked={Boolean(value)} onChange={(e) => onChange(e.target.checked)} /><span>{f.label}</span></label>;
  const props = { id, className: 'vp-input', required: Boolean(f.required), value: value ?? '', onChange: (e) => onChange(e.target.value) };
  return (
    <label className="vp-field" htmlFor={id}><span>{f.label}{f.required && <span className="vp-muted"> (required)</span>}</span>
      {f.type === 'long' ? <textarea maxLength={1000} {...props} /> : f.type === 'number' ? <input type="number" inputMode="numeric" min="0" {...props} /> : <input maxLength={500} {...props} />}</label>
  );
}

function Form({ s, on, saved, onSave, onClose }) {
  const [rows, setRows] = React.useState(() => check(s, on, []).seen.tasks.filter((t) => !t.doneOn).map(({ id }) => {
    const was = saved?.tasks.find((x) => x.id === id);
    return { id, added: Boolean(was), pct: was && String(was.pct), extra: was?.extra && String(was.extra), comment: was?.comment || '' };
  }));
  const [answers, setAnswers] = React.useState(saved?.answers || {});
  const { checked, tasks, seen, now } = check(s, on, rows);
  const others = seen.tasks.filter((t) => rows.some((r) => r.id === t.id) && !checked.some((r) => r.id === t.id));
  const setRow = (id) => (patch) => setRows((all) => all.map((r) => (r.id === id ? { ...r, ...patch } : r)));
  const save = (e) => {
    e.preventDefault();
    onSave({ on, filledOn: s.today, by: s.me, tasks, answers: Object.fromEntries(Object.entries(answers).map(([k, v]) => [k, typeof v === 'string' ? v.trim() : v])) },
      now, checked.filter((r) => r.why));
  };
  return (
    <form className="fo-daily" onSubmit={save}>
      {seen.stages.filter((st) => checked.some((r) => r.t.stage === st.id)).map((st) => {
        // Seen from this day, with what is typed in so far.
        const pct = whole(100 * doneOf({ tasks: st.tasks.map((t) => ({ ...t, pct: tasks.find((x) => x.id === t.id)?.pct ?? t.pct })) }));
        return (
          <section key={st.id}><h3>{st.name}<StatusPill tone={pct ? 'ok' : 'muted'}>{pct}% of stage {st.id}</StatusPill></h3>
            <ul>{checked.filter((r) => r.t.stage === st.id).map((r) => <Row key={r.id} s={s} on={on} r={r} set={setRow(r.id)} />)}</ul></section>);
      })}
      {others.length > 0 && <select className="vp-input" aria-label="Update another activity" value="" onChange={(e) => setRow(e.target.value)({ added: true })}>
        <option value="">Update another activity</option>{others.map((t) => <option key={t.id} value={t.id}>{t.id} {t.name}</option>)}</select>}
      {s.template.fields.length > 0 && <section><h3>On site</h3>
        {s.template.fields.map((f) => <Question key={f.id} f={f} value={answers[f.id]} onChange={(v) => setAnswers({ ...answers, [f.id]: v })} />)}</section>}
      <div className="fo-pop-foot stick"><button type="button" className="vp-btn big" onClick={onClose}>Cancel</button><button type="submit" className="vp-btn primary big">{saved ? 'Save changes' : 'Save update'}</button></div>
    </form>
  );
}

// `day` is the day to start on. Saving closes it.
export function UpdatePopup({ s, day, update, onClose, onSaved }) {
  const [on, setOn] = React.useState(day);
  const saved = s.reports.find((r) => r.on === on);
  const save = (report, now, slow) => {
    const late = `The site is ${lateText(daysLate(now))}.`;
    const what = slow.map(({ t, ask, extra, least, comment }) => `${t.id} ${t.name} ${ask ? `needs ${plural(Number(extra), 'more day', 'more days')}` : `finished ${plural(least - 1, 'day')} late`}: ${comment.trim().replace(/[.!?]?$/, '.')}`);
    const id = `report-${on}`;
    const text = [`Daily update for ${fmtDate(on)} ${saved ? 'changed' : 'saved'}.`, ...what, daysBetween(s.plan.launch, now.launch) !== 0 && `Handover moved to ${fmtDate(now.handover, true)}. ${late}`].filter(Boolean).join(' ');
    update((x) => ({
      reports: [report, ...x.reports.filter((r) => r.on !== on)].sort((a, b) => (a.on < b.on ? 1 : -1)),
      // One notice per report. Saving it again replaces the notice, and a closed
      // one comes back only if it now says something else.
      notices: what.length ? [{ id, on: s.today, by: s.me, title: daysLate(now) > 0 ? late.slice(0, -1) : 'Work slipped, launch not late', vendor: vendorsOf(slow.map(({ t }) => s.vendors[t.stage])).join(', '), stage: slow[0].t.stage, text: `${what.join(' ')} ${late}`, ...x.notices.find((n) => n.id === id && n.text === `${what.join(' ')} ${late}`) }, ...x.notices.filter((n) => n.id !== id)]
        : x.notices.filter((n) => n.id !== id),
    }), text);
    onSaved(text);
  };
  return (
    <Popup title={saved ? 'Change daily update' : 'Add daily update'} onClose={onClose}>
      <p className="vp-muted"><b>{s.name}</b></p>
      <label className="vp-field" htmlFor="fo-on">Report date
        <input id="fo-on" type="date" className="vp-input" required min={s.startDate} max={s.today} value={on}
          onChange={(e) => { const v = e.target.value; if (v >= s.startDate && v <= s.today) setOn(v); }} /></label>
      <p className="vp-muted">Day {daysBetween(s.startDate, on) + 1}. {on !== s.today && !saved ? 'Fill this in as things stood on that day.' : 'Say how much of each activity is done so far.'}</p>
      <Form key={on} s={s} on={on} saved={saved} onSave={save} onClose={onClose} />
    </Popup>
  );
}

function Entry({ s, r, done }) {
  const name = (id) => s.plan.tasks.find((t) => t.id === id)?.name;
  const problems = answersOf(s.template.fields, r).bad.length;
  return (
    <details><summary><span><b>{fmtDate(r.on)}</b><span className="vp-muted">Day {daysBetween(s.startDate, r.on) + 1}</span></span>{problems > 0 && <StatusPill tone="bad">{problems === 1 ? 'Problem' : `${problems} problems`}</StatusPill>}<StatusPill tone="ok">Site {whole(done)}%</StatusPill><Icon name="chevronDown" size={16} /></summary>
      <div>
        <Answers s={s} r={r} />
        <ul className="fo-acts">{r.tasks.map((t) => (
          <li key={t.id}><div><span className="fo-task">{name(t.id)}</span>{t.extra > 0 && <span className="vp-late">{plural(t.extra, 'day')} added</span>}{t.comment && <span className="vp-muted">{t.comment}</span>}</div>
            <StatusPill tone={t.pct ? 'ok' : 'muted'}>{t.pct === 100 ? 'Finished' : `${t.pct}% done`}</StatusPill></li>))}</ul>
        <p className="vp-muted">By {r.by}{r.filledOn > r.on && `, filled in on ${fmtDate(r.filledOn)}`}</p>
      </div></details>
  );
}

// Every update, newest first, each opened by itself. A past day without one stays
// visible as a gap. `onFill(day)` is there for the executive of the site.
export function Updates({ s, onFill, onClose }) {
  const at = Object.fromEntries(history(s).map((h) => [h.on, h.done]));
  const days = Array.from({ length: Math.max(0, s.day) }, (_, i) => addDays(s.today, -i))
    .map((on) => ({ on, r: s.reports.find((x) => x.on === on) })).filter((d) => d.r || s.missing.includes(d.on));
  return (
    <Drawer title="Daily updates" onClose={onClose}>
      <p className="vp-row"><span>{s.name}</span><StatusPill tone="info">{plural(s.reports.length, 'update')}</StatusPill>{s.missing.length > 0 && <StatusPill tone="warn">{plural(s.missing.length, 'day')} missed</StatusPill>}</p>
      {days.length ? <ul className="fo-updates">{days.map(({ on, r }) => (
        <li key={on}>{r ? <Entry s={s} r={r} done={at[on]} />
          : <div className="fo-missed"><span><b>{fmtDate(on)}</b><span className="vp-muted">Day {daysBetween(s.startDate, on) + 1}</span></span><StatusPill tone="warn">No update</StatusPill>
            {onFill && <button type="button" className="vp-btn" aria-label={`Fill in ${fmtDate(on)}`} onClick={() => onFill(on)}>Fill in</button>}</div>}
        {r && onFill && r.by === s.me && <button type="button" className="fo-link" aria-label={`Change the update for ${fmtDate(on)}`} onClick={() => onFill(on)}>Change</button>}</li>))}</ul>
        : <p className="vp-muted">No daily update yet.</p>}
    </Drawer>
  );
}
