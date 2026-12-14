// skipcq: JS-0833
// Small pieces shared by the vendor portal, Project → Vendor fit-out and the
// business admin's fit-out views. Display only: the server computes every
// figure, including which phases are late and which sites need attention.
import React from 'react';
import { STATUS_LABEL, STATUS_TONE, fmtDateTime } from './format.js';

export function StatusPill({ status }) { // skipcq: JS-0833
  return <span className={`vp-pill ${STATUS_TONE[status] || 'muted'}`}>{STATUS_LABEL[status] || status}</span>;
}

export const SITE_TYPE_LABEL = { mall: 'Mall', non_mall: 'Non-mall' };

const days = (n) => `${n} day${n === 1 ? '' : 's'}`;

// One line saying why a site is highlighted, or null when it is fine.
export function attentionText(p) {
  if (!p?.attention) return null;
  const bits = [];
  if ((p.flags || []).includes('update_missing')) bits.push(`no daily update for ${days(p.missed || 1)}`);
  for (const d of p.delayedPhases || []) bits.push(`${d.name} ${days(d.days)} late`);
  return bits.join(' · ');
}

export function AttentionLine({ p }) {
  const t = attentionText(p);
  return t ? <div className="vp-small vp-late">{t}</div> : null;
}

// All / Mall / Non-mall, plus "Needs attention".
export function SiteFilters({ rows, type, onType, attention, onAttention }) {
  const count = (t) => rows.filter((r) => t === 'all' || r.siteType === t).length;
  const flagged = rows.filter((r) => r.attention).length;
  return (
    <div className="vp-chips" role="group" aria-label="Filter sites">
      {[['all', 'All'], ['mall', 'Mall'], ['non_mall', 'Non-mall']].map(([k, l]) => (
        <button key={k} type="button" className="vp-chip" aria-pressed={type === k} onClick={() => onType(k)}>{l} · {count(k)}</button>
      ))}
      {onAttention && (
        <button type="button" className="vp-chip" aria-pressed={attention} onClick={() => onAttention(!attention)}>Needs attention · {flagged}</button>
      )}
    </div>
  );
}

export function filterSites(rows, type, attention) {
  return rows.filter((r) => (type === 'all' || r.siteType === type) && (!attention || r.attention));
}

// The plan's phases with planned vs actual and, for a late phase, how late.
export function PhaseTable({ phases }) {
  return (
    <div className="vp-tbl"><table><thead><tr><th>Phase</th><th>Days</th><th>Plan</th><th>Actual</th><th>Delay</th></tr></thead><tbody>
      {(phases || []).map((ph) => (
        <tr key={ph.phaseKey} className={ph.delayDays > 0 ? 'attn' : undefined}>
          <td>{ph.name}<div className="vp-small vp-muted">weight {ph.weight}%</div></td>
          <td className="vp-num">D{ph.startDay}–{ph.endDay}</td>
          <td className="vp-num">{Math.round(ph.plannedPct)}%</td>
          <td className="vp-num" style={{ color: ph.actualPct < ph.plannedPct ? 'var(--vp-warn)' : undefined }}><b>{Math.round(ph.actualPct)}%</b></td>
          <td>{ph.delayDays > 0 ? <span className="vp-late">{days(ph.delayDays)} late</span> : <span className="vp-muted">—</span>}</td>
        </tr>
      ))}
    </tbody></table></div>
  );
}

export const VISIBILITY_LABEL = { all: 'Everyone', client: 'Blue Tokai team only', vendor: 'Vendor team only' };

// Read-only checklist, grouped by who ticks it.
export function ChecklistView({ items, showVisibility = false }) {
  const group = (kind, title) => {
    const list = (items || []).filter((c) => c.kind === kind);
    if (!list.length) return null;
    return (
      <div>
        <div className="vp-eyebrow">{title}</div>
        {list.map((c) => (
          <label key={c.itemId} className="vp-check"><input type="checkbox" checked={Boolean(c.checked)} disabled readOnly />
            <span>{c.label}{showVisibility && <span className="vp-small vp-muted"> · {VISIBILITY_LABEL[c.visibility] || 'Everyone'}</span>}</span></label>
        ))}
      </div>
    );
  };
  return <div className="vp-stack" style={{ gap: 8 }}>{group('mobilisation_vendor', 'Vendor checklist')}{group('mobilisation_brand', 'Blue Tokai checklist')}</div>;
}

const seenKey = (projectId) => `zm:fitout-initiation-seen:${projectId}`;
const readSeen = (key) => { try { return window.localStorage.getItem(key) || ''; } catch { return ''; } };
const writeSeen = (key, at) => { try { window.localStorage.setItem(key, at); } catch { /* private mode: it stays highlighted */ } };

// The tabs of one site. Initiation is highlighted from the moment something in
// it changes until the tab is opened.
// ponytail: "opened" is remembered per browser, not per account; keep it on the
// server if people need it to follow them between devices.
export function FitoutTabs({ tabs, tab, onTab, p }) {
  const key = seenKey(p.id);
  const latest = p.initiationHistory?.[0]?.at || '';
  const [seen, setSeen] = React.useState(() => readSeen(key));
  React.useEffect(() => { if (tab === 'init' && latest) { writeSeen(key, latest); setSeen(latest); } }, [tab, latest, key]);
  const changed = tab !== 'init' && Boolean(latest) && latest !== seen;
  return (
    <div className="vp-tabs" role="tablist">
      {tabs.map(([k, l]) => (
        <button key={k} type="button" role="tab" aria-selected={tab === k} className={k === 'init' && changed ? 'changed' : undefined} onClick={() => onTab(k)}>
          {l}{k === 'init' && changed && <>{' '}<span className="vp-pill warn">Changed</span></>}</button>
      ))}
    </div>
  );
}

// Every change to the initiation details and ticks, one entry per save.
export function InitiationHistory({ history }) {
  const saves = [];
  for (const h of history || []) {
    const last = saves[saves.length - 1];
    if (last && last.at === h.at && last.by === h.by) last.changes.push(h);
    else saves.push({ at: h.at, by: h.by, changes: [h] });
  }
  return (
    <div className="vp-card"><h3>Change history</h3>
      {saves.length ? (
        <div className="vp-log">{saves.map((s) => (
          <div key={`${s.at}-${s.by}`} className="vp-logi"><div className="vp-small">{fmtDateTime(s.at)}</div>
            <div><b>{s.by || 'Someone'}</b>{s.changes.map((h) => (
              <div key={h.field} className="vp-small vp-prewrap">{h.label}: <span className="vp-muted">{h.from || 'empty'}</span> → <b>{h.to || 'empty'}</b></div>
            ))}</div></div>
        ))}</div>
      ) : <p className="vp-muted">No changes recorded yet.</p>}
    </div>
  );
}
