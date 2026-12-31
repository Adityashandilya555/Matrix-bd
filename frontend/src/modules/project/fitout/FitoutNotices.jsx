// skipcq: JS-0833
// What the business admin is told about: payments over a stage's limit, extra days
// and late finishes. Nothing here waits for an approval, and a notification stays
// open until they close it.
import React from 'react';
import { Link } from 'react-router-dom';
import Icon from '../../shared/primitives/Icon.jsx';
import { fmtDate } from '../../vendor-portal/format.js';
import { localToday } from './plan.js';
import { Popup, StatusPill } from './ui.jsx';

export default function FitoutNotices({ sites, update }) {
  const [closed, setClosed] = React.useState(false);
  const [reading, setReading] = React.useState(null);
  const [said, setSaid] = React.useState('');
  const status = React.useRef(null);
  const all = sites.flatMap((s) => s.notices.map((n) => ({ ...n, s, key: `${s.id}-${n.id}` }))).sort((a, b) => (a.on < b.on ? 1 : -1));
  const inList = (done) => all.filter((n) => Boolean(n.closedOn) === done);
  const shown = inList(closed);
  const n = all.find((x) => x.key === reading);
  const close = ({ s, id }) => {
    update(s.id, (x) => ({ notices: x.notices.map((y) => (y.id === id ? { ...y, closedOn: localToday() } : y)) }), 'Read and closed a notification');
    setSaid(`Notification about ${s.name} closed.`);
    status.current.focus({ preventScroll: true }); // its button is gone
  };
  return (
    <div className="vp-stack fo-admin fo-inbox">
      <div><div className="fo-segment" role="group" aria-label="Which notifications">{[[false, 'Open'], [true, 'Closed']].map(([k, l]) => (
        <button key={l} type="button" aria-pressed={closed === k} onClick={() => { setSaid(''); setClosed(k); }}>{l} {inList(k).length}</button>))}</div></div>
      <p ref={status} tabIndex={-1} role="status" className={said ? 'fo-said' : 'fo-sr'}>{said && <Icon name="check" size={16} stroke={2.4} />}{said}</p>
      {!shown.length && <p className="fo-none">{closed ? 'Nothing closed yet.' : 'Nothing to read. You are told here about payments over a stage’s limit, extra days and late finishes.'}</p>}
      <ul className="fo-notes">{shown.map((x) => (
        <li key={x.key}>
          <span className="fo-chip bad" aria-hidden="true"><Icon name="alertTriangle" size={18} /></span>
          <div><h3><button type="button" className="fo-open" onClick={() => setReading(x.key)}>{x.s.name}</button></h3><span className="vp-late">{x.title}</span></div>
          <span className="vp-muted">{x.vendor}</span><span className="vp-muted">{fmtDate(x.on, true)}</span>
          {x.closedOn ? <StatusPill>Closed</StatusPill>
            : <button type="button" className="vp-btn big" aria-label={`Close the notification about ${x.s.name}: ${x.title}`} onClick={() => close(x)}>Close</button>}
        </li>))}</ul>
      {n && (
        <Popup title={n.s.name} onClose={() => setReading(null)}>
          <div className="fo-note-top"><b className="vp-late">{n.title}</b><span className="vp-muted">{fmtDate(n.on, true)} · {n.by}{n.closedOn && ` · Closed ${fmtDate(n.closedOn, true)}`}</span></div>
          <p>{n.text}</p>
          <div><Link className="vp-btn primary big" to={`?tab=vendors&view=site&site=${n.s.id}&stage=${n.stage}`}>Open site<Icon name="arrow" size={16} /></Link></div>
        </Popup>)}
    </div>
  );
}
