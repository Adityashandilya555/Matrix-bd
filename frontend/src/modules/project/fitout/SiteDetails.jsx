// skipcq: JS-0833
// The popup behind a site's Details button: where the work is today, and exactly
// which activities lost or made up days, by how many and why. Every line leads to
// its stage. `s` is derived in plan.js; `go(tab, stage)` opens the site there.
import React from 'react';
import Icon from '../../shared/primitives/Icon.jsx';
import { fmtDate } from '../../vendor-portal/format.js';
import { Before } from './FitoutSites.jsx';
import { behind, doneOf, movedOf, plural, whole } from './plan.js';
import { approved, Dates, Lead, Money, place, span, Status, Vendors } from './SiteParts.jsx';
import { Popup, StatusPill, Tag } from './ui.jsx';

function launchText({ late, lost, saved, expected, running }) {
  const { launch, base } = expected;
  const days = [lost && `${plural(lost, 'day')} lost`, saved && `${plural(saved, 'day')} saved`].filter(Boolean).join(' and ');
  const now = late > 0 ? `Launch is ${plural(late, 'day')} late: ${fmtDate(launch, true)} instead of ${fmtDate(base.launch, true)}.`
    : late < 0 ? `Launch is ${plural(-late, 'day')} early: ${fmtDate(launch, true)} instead of ${fmtDate(base.launch, true)}.` : `Launch is still on ${fmtDate(launch, true)}, as planned.`;
  return `${now}${days ? ` ${days} so far.` : ''}${running ? ' This assumes no more delays.' : ''}`;
}

const took = (t) => (t.past ? `${t.pct}% done. It was due on ${fmtDate(t.due)}.`
  : t.doneOn ? `Took ${plural(t.days, 'day')} instead of ${t.base.days}. Finished ${fmtDate(t.doneOn)}.`
    : `${t.pct}% done. Now ends ${fmtDate(t.end)}, planned for ${plural(t.base.days, 'day')}.`);

function Moved({ days, also, task: t, go }) {
  return (
    <li><button type="button" onClick={() => go(null, t.stage)}>
      <span><b>{t.name}</b><span className="vp-muted">Stage {t.stage} · {took(t)}</span>
        {also.length > 0 && <span className="vp-muted">Same dates: {also.join(', ')}</span>}
        {days > 0 && !t.why.length && <span className="vp-muted">No reason written yet.</span>}
        {t.why.map((w) => <span key={w.on}>{w.text} <span className="vp-muted fo-nowrap">{w.by}, {fmtDate(w.on)}</span></span>)}</span>
      <StatusPill tone={days > 0 ? 'bad' : 'ok'}>{plural(Math.abs(days), 'day')} {days > 0 ? 'lost' : 'saved'}</StatusPill><Icon name="chevron" size={17} /></button></li>
  );
}

// Its next step, by who is looking.
const nextOf = (s) => (s.po?.status === 'pending' && s.role === 'supervisor' ? 'Review PO' : 'Open site');

export default function SiteDetails({ s, go, onIssue, onClose }) {
  const begun = approved(s) && s.day >= 1;
  const moved = begun ? movedOf(s) : [];
  const stage = s.running && s.plan.stages.find((st) => !st.done);
  const at = stage ? stage.tasks.filter((t) => !t.doneOn && t.start <= s.today && !moved.some((m) => m.task.id === t.id && m.task.past)) : [];
  return (
    <Popup title={s.name} onClose={onClose}>
      <p className="vp-row"><Status s={s} /><span className="vp-muted">{place(s)}</span></p>
      <Lead s={s} />
      {stage && <section className="fo-part"><h3>Where it is now</h3>
        <p><b>Stage {stage.id} of {s.plan.stages.length}, {stage.name}</b></p>
        <p className="fo-tags"><StatusPill tone="info">{whole(100 * doneOf(stage))}% of this stage done</StatusPill><StatusPill tone={behind(s) ? 'warn' : 'ok'}>{whole(s.actual)}% of the site done</StatusPill><StatusPill>{whole(s.planned)}% planned by today</StatusPill></p></section>}
      {!approved(s) && <section className="fo-part"><h3>Where it is now</h3><Before s={s} /></section>}
      {begun && <section className="fo-part line"><h3>{s.lost ? 'Where the delay is' : 'Delay'}</h3>
        <p>{launchText(s)}</p>
        {moved.length > 0 && <ul className="fo-list-rows">{moved.map((m) => <Moved key={m.task.id} {...m} go={go} />)}</ul>}</section>}
      {at.length > 0 && <section className="fo-part line"><h3>Work going on now</h3>
        <ul className="fo-list-rows">{at.map((t) => (
          <li key={t.id}><button type="button" onClick={() => go(null, t.stage)}><span><b>{t.name}</b><span className="vp-muted">{span(t.start, t.end)}</span></span>
            <StatusPill tone={t.pct ? 'ok' : 'muted'}>{t.pct}% done</StatusPill><Icon name="chevron" size={17} /></button></li>))}</ul></section>}
      {s.missing.length > 0 && <section className="fo-part line"><h3>Days without a daily update</h3>
        <p className="fo-tags">{[...s.missing].sort().map((on) => <Tag key={on} tone="warn" onClick={() => go('report')}>{fmtDate(on)}</Tag>)}</p></section>}
      <section className="fo-part line"><h3>Project dates</h3><Dates s={s} moved={!approved(s)} /></section>
      <section className="fo-part line"><h3>Money</h3><Money s={s} /></section>
      {s.po && <section className="fo-part line"><h3>{s.vendorNames.length > 1 ? 'Vendors' : 'Vendor'}</h3><Vendors s={s} /></section>}
      {(s.po || s.canIssue) && <div className="fo-pop-foot stick"><button type="button" className="vp-btn primary big" onClick={() => (s.po ? go() : onIssue())}>{s.po ? nextOf(s) : 'Issue PO'}<Icon name="arrow" size={18} /></button></div>}
    </Popup>
  );
}
