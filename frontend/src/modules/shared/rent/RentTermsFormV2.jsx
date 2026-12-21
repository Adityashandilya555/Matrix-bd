// skipcq: JS-0833
import React from 'react';
import MoneyInput from '../primitives/MoneyInput.jsx';
import Icon from '../primitives/Icon.jsx';
import { ZM_TOKENS } from './RentTermsForm.jsx';
import './rent-terms.css';

/**
 * RentTermsFormV2 — the configurable rent-type block (FEATURE_RENT_V2).
 *
 * Reframes rent entry around ONE question — "Is the rent staggered?" — plus an
 * optional REV SHARE split into Dine-in % / Delivery %. It is a presentation
 * layer over the existing model, NOT a new domain concept:
 *   • No  → rent_type = 'fixed'      (base rent + one escalation % at a cadence)
 *   • Yes → rent_type = 'staggered'  (base rent + per-year escalation schedule)
 *   • REV SHARE rides on either path and is the only genuinely new storage.
 *
 * Canonical, snake_case `value` contract (a subset of CreateDraftRequest), so a
 * consumer maps its own state 1:1 and the payload threads straight through:
 *   rent_type, expected_rent, expected_escalation_pct, expected_escalation_years,
 *   revshare_dinein_pct, revshare_delivery_pct,
 *   staggered_escalation: [{ year, percent, dine_in_pct?, delivery_pct? }]
 * onChange(key, value) mirrors RentTermsForm.jsx's contract.
 *
 * `showCadence=false` hides the flat escalation cadence (Add Details never
 * captured escalation years — keep that surface's data model unchanged).
 */

const CADENCE = [{ years: 1, label: 'Yearly' }, { years: 3, label: 'Every 3 yrs' }, { years: 5, label: 'Every 5 yrs' }];
const MAX_YEARS = 5;

// A per-schedule-row value read as a string so the controlled inputs never jump
// the caret; consumers coerce with Number() at submit. Empty string => cleared.
const asStr = (v) => (v === null || v === undefined ? '' : String(v));

function Label({ t, children }) {
  return <label style={{ fontFamily: t.fontBody, fontWeight: 600, fontSize: 12, color: t.fg }}>{children}</label>;
}

export function NumBox({ t, value, onChange, prefix, suffix, placeholder, readOnly, flex = 1, max, big = false }) {
  // Hold raw keystrokes locally so a decimal like "4.5" isn't collapsed to "4"
  // mid-typing, while still emitting the coerced number immediately (no blur
  // race). Re-sync only when the external value truly diverges from what's shown
  // (re-hydrate, or a REV SHARE toggle-off that clears the field).
  const [raw, setRaw] = React.useState(asStr(value));
  React.useEffect(() => {
    if (value == null ? raw !== '' : Number(raw) !== value) setRaw(asStr(value));
  }, [value]); // eslint-disable-line react-hooks/exhaustive-deps
  const handle = (e) => {
    const s = e.target.value;
    setRaw(s);
    onChange(s === '' ? null : Number(s));
  };
  return (
    <div className={prefix === '₹' ? 'rt-field zm-money-frame' : 'rt-field'} style={{ flex, display: 'flex', alignItems: 'stretch', height: big ? 46 : 38, border: `1px solid ${t.line}`, borderRadius: big ? 8 : 6, background: readOnly ? t.surface2 : t.bg, overflow: 'hidden', minWidth: 0 }}>
      {prefix && <span style={{ padding: '0 10px', display: 'flex', alignItems: 'center', color: t.fgFaint, fontFamily: t.fontMono, fontSize: 12, background: t.surface2, borderRight: `1px solid ${t.line}` }}>{prefix}</span>}
      {prefix === '₹' ? (
        // Rupee amounts: digits only, so "25L" can't be typed (see MoneyInput).
        <MoneyInput
          framed
          value={raw} placeholder={placeholder} readOnly={readOnly}
          onChange={handle}
          style={{ flex: 1, border: 'none', outline: 'none', padding: big ? '0 14px' : '0 10px', background: 'transparent', fontFamily: t.fontMono, fontFeatureSettings: "'tnum' 1", fontSize: big ? 15 : 13.5, color: readOnly ? t.fgMuted : t.fg, width: '100%', minWidth: 0 }}
        />
      ) : (
        <input
          type="number" min="0" max={max} step="any" inputMode="decimal"
          value={raw} placeholder={placeholder} readOnly={readOnly}
          onChange={handle}
          style={{ flex: 1, border: 'none', outline: 'none', padding: big ? '0 14px' : '0 10px', background: 'transparent', fontFamily: t.fontMono, fontFeatureSettings: "'tnum' 1", fontSize: big ? 15 : 13.5, color: readOnly ? t.fgMuted : t.fg, width: '100%', minWidth: 0 }}
        />
      )}
      {suffix && <span style={{ padding: '0 10px', display: 'flex', alignItems: 'center', color: t.fgFaint, fontFamily: t.fontMono, fontSize: 12, background: t.surface2, borderLeft: `1px solid ${t.line}`, whiteSpace: 'nowrap' }}>{suffix}</span>}
    </div>
  );
}

export function Field({ t, label, children }) {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 6, minWidth: 0 }}>
      <Label t={t}>{label}</Label>
      {children}
    </div>
  );
}

export default function RentTermsFormV2({
  value = {}, onChange, readOnly = false, tokens = ZM_TOKENS, showCadence = true,
  // Launch-review surfaces only. Both default off so App.jsx (creation) and
  // AddDetailsPage (detail filing) stay byte-identical in behaviour.
  //   showRentLinkedTerms — render the always-on Rent-free days / Lock-in /
  //     Tenure trio V1 shows for every rent type (the launch loop edits them).
  //   legacyMode='edit'   — edit a real revshare / mg_revshare row in place
  //     (Convert still offered) instead of the read-only 'convert'-only summary.
  showRentLinkedTerms = false, legacyMode = 'convert',
}) {
  const t = tokens;
  const v = value || {};
  const set = (k) => (val) => onChange?.(k, val);
  const rentType = v.rent_type || '';
  const schedule = Array.isArray(v.staggered_escalation) ? v.staggered_escalation : [];
  // Legacy single-percent types (revshare / mg_revshare) have no home in the V2
  // fixed/staggered model — show a read-only summary + an explicit convert action
  // instead of a blank block that silently rewrites rent_type on the first click.
  const isLegacy = rentType === 'revshare' || rentType === 'mg_revshare';

  // REV SHARE is on when any split value is already present, or the user turned
  // it on this session. Deriving-then-latching avoids a flash-off on re-hydrate.
  // Treat '' as absent — App.jsx seeds these form fields to '' (not null), so a
  // bare `!= null` check rendered REV SHARE ON by default on the create form.
  const _has = (x) => x != null && x !== '';
  const splitPresent =
    _has(v.revshare_dinein_pct) || _has(v.revshare_delivery_pct) ||
    schedule.some((e) => e && (_has(e.dine_in_pct) || _has(e.delivery_pct)));
  const [revShareOn, setRevShareOn] = React.useState(splitPresent);
  React.useEffect(() => { if (splitPresent) setRevShareOn(true); }, [splitPresent]);

  const chooseStaggered = () => {
    if (readOnly) return;
    onChange?.('rent_type', 'staggered');
    if (schedule.length === 0) onChange?.('staggered_escalation', [{ year: 1, percent: '' }]);
  };
  const chooseFlat = () => {
    if (readOnly) return;
    // Switching away from staggered nulls the schedule on save (backend
    // _apply_staggered_escalation). Confirm before discarding a non-empty one.
    const hasSchedule = schedule.some((e) => e && e.percent !== '' && e.percent != null);
    if (hasSchedule && typeof window !== 'undefined' && !window.confirm(
      'Switching to flat rent will discard the staggered escalation schedule when you save. Continue?'
    )) return;
    onChange?.('rent_type', 'fixed');
  };

  const patchRow = (idx, key, val) => {
    const next = schedule.map((row, i) => (i === idx ? { ...row, [key]: val } : row));
    onChange?.('staggered_escalation', next);
  };
  const addYear = () => {
    if (schedule.length >= MAX_YEARS) return;
    onChange?.('staggered_escalation', [...schedule, { year: schedule.length + 1, percent: '' }]);
  };
  const removeLastYear = () => onChange?.('staggered_escalation', schedule.slice(0, -1));

  const toggleRevShare = () => {
    if (readOnly) return;
    const nextOn = !revShareOn;
    setRevShareOn(nextOn);
    if (!nextOn) {
      // Turning the split OFF must also clear its values, or a hidden field
      // would still be submitted. Flat scalars + per-year keys both cleared.
      onChange?.('revshare_dinein_pct', null);
      onChange?.('revshare_delivery_pct', null);
      if (schedule.length) {
        onChange?.('staggered_escalation', schedule.map(({ dine_in_pct: _din, delivery_pct: _del, ...rest }) => rest));
      }
    }
  };

  const seg = (active, label, onClick) => (
    <button
      type="button" disabled={readOnly} onClick={onClick} aria-pressed={active}
      style={{
        flex: 1, height: 38, borderRadius: 6, fontFamily: t.fontBody, fontWeight: 600, fontSize: 13,
        border: `1px solid ${active ? t.accent : t.line}`, background: active ? t.accentSoft : t.bg,
        color: active ? t.accent : t.fg, cursor: readOnly ? 'default' : 'pointer', opacity: readOnly && !active ? 0.6 : 1,
      }}
    >{label}</button>
  );

  // ── Field fragments shared across the fixed / staggered / legacy-edit paths ──
  // Factored out so the legacy-EDIT branch renders the SAME REV SHARE toggle,
  // Dine-in/Delivery split and cadence — R-A: V1 rendered the split for every
  // rent type (RentTermsForm.jsx, gated only on the flag), so a V2 legacy edit
  // must not silently drop it.
  // A native checkbox kept underneath (role="switch" only renames it for screen
  // readers) so the surrounding <label> still works as a click target and Space
  // still toggles — a <button> is not a labelable element and would need an
  // aria-labelledby restructure plus its own key handling to match this.
  //
  // The track/thumb geometry and motion live in rent-terms.css; only the two
  // themed colours stay inline, because that is what the `tokens` prop is for.
  // data-on / data-disabled are load-bearing, not decorative: vitest runs with
  // css:false, so jsdom never evaluates the stylesheet and thumb position would
  // otherwise be untestable.
  const revShareToggle = (
    <label className="rt-switch" style={{ display: 'inline-flex', alignItems: 'center', gap: 10, cursor: readOnly ? 'default' : 'pointer', fontFamily: t.fontBody, fontWeight: 600, fontSize: 12.5, color: readOnly ? t.fgMuted : t.fg, userSelect: 'none' }}>
      <span className="rt-switch__control">
        <input
          type="checkbox" role="switch" className="rt-switch__input"
          checked={revShareOn} disabled={readOnly} onChange={toggleRevShare}
        />
        <span
          className="rt-switch__track" aria-hidden="true"
          data-on={String(revShareOn)} data-disabled={String(!!readOnly)}
          // fgFaint, not lineStrong: the old off-track was 1.35:1 on white, so the
          // white thumb had no edge. fgFaint clears 4.5:1 against the thumb in both
          // themes, and both track colours clear 3:1 on their surface — which is why
          // no border is needed, and why the portal's !important hover rule on
          // border-color can't reach this.
          style={{ background: revShareOn ? t.accent : t.fgFaint }}
        >
          <span className="rt-switch__thumb" />
        </span>
      </span>
      REV SHARE — add Dine-in % / Delivery % split
    </label>
  );
  const flatSplitPair = revShareOn ? (
    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
      <Field t={t} label="Dine-in share"><NumBox t={t} value={v.revshare_dinein_pct} onChange={set('revshare_dinein_pct')} suffix="% of sales" max={100} placeholder="e.g. 8" readOnly={readOnly} /></Field>
      <Field t={t} label="Delivery share"><NumBox t={t} value={v.revshare_delivery_pct} onChange={set('revshare_delivery_pct')} suffix="% of sales" max={100} placeholder="e.g. 5" readOnly={readOnly} /></Field>
    </div>
  ) : null;
  const cadenceField = showCadence ? (
    <Field t={t} label="Escalation cadence">
      <div style={{ display: 'flex', gap: 6 }}>
        {CADENCE.map((opt) => {
          const selected = String(v.expected_escalation_years) === String(opt.years);
          return (
            <button
              type="button" key={opt.years} disabled={readOnly}
              onClick={() => !readOnly && onChange?.('expected_escalation_years', opt.years)}
              style={{ flex: 1, height: 38, borderRadius: 6, border: `1px solid ${selected ? t.accent : t.line}`, background: selected ? t.accentSoft : t.bg, color: selected ? t.accent : t.fg, fontFamily: t.fontBody, fontWeight: 600, fontSize: 13, cursor: readOnly ? 'default' : 'pointer', opacity: readOnly && !selected ? 0.6 : 1 }}
            >{opt.label}</button>
          );
        })}
      </div>
    </Field>
  ) : null;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      {isLegacy ? (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 10, padding: 14, background: t.surface2, border: `1px solid ${t.line}`, borderRadius: 8 }}>
          <span style={{ fontFamily: t.fontBody, fontWeight: 600, fontSize: 12.5, color: t.fg }}>
            Legacy rent type: {rentType === 'revshare' ? 'Revenue share' : 'MG + Revenue share'}
          </span>
          {legacyMode === 'edit' ? (
            // Editable in place (launch loop): real revshare / mg_revshare rows are
            // renegotiated here, not forced through a destructive Convert. Convert
            // stays available below for migrating to the flat / staggered model.
            <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              {rentType === 'revshare' && (
                <Field t={t} label="Revenue share"><NumBox t={t} value={v.rev_share_pct} onChange={set('rev_share_pct')} suffix="% of sales" max={100} placeholder="e.g. 12.5" readOnly={readOnly} /></Field>
              )}
              {rentType === 'mg_revshare' && (<>
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
                  <Field t={t} label="Minimum guarantee"><NumBox t={t} value={v.expected_rent} onChange={set('expected_rent')} prefix="₹" suffix="/mo" placeholder="80000" readOnly={readOnly} /></Field>
                  <Field t={t} label="Revenue share"><NumBox t={t} value={v.rev_share_pct} onChange={set('rev_share_pct')} suffix="% above MG" max={100} placeholder="e.g. 12.5" readOnly={readOnly} /></Field>
                </div>
                {/* One column when the cadence picker is hidden (showCadence=false),
                    so the Escalation box doesn't sit beside an empty grid cell. */}
                <div style={{ display: 'grid', gridTemplateColumns: cadenceField ? '1fr 1fr' : '1fr', gap: 12 }}>
                  <Field t={t} label="Escalation"><NumBox t={t} value={v.expected_escalation_pct} onChange={set('expected_escalation_pct')} suffix="%" max={100} placeholder="e.g. 4.5" readOnly={readOnly} /></Field>
                  {cadenceField}
                </div>
              </>)}
              {revShareToggle}
              {flatSplitPair}
              {!readOnly && (<>
                <span style={{ fontFamily: t.fontBody, fontSize: 11, color: t.fgFaint }}>
                  Or convert to the flat / staggered model — the revenue-share terms are replaced and the change is logged.
                </span>
                <div style={{ display: 'flex', gap: 6 }}>
                  {seg(false, 'Convert to flat', chooseFlat)}
                  {seg(false, 'Convert to staggered', chooseStaggered)}
                </div>
              </>)}
            </div>
          ) : (<>
            <span style={{ fontFamily: t.fontMono, fontSize: 12, color: t.fgMuted }}>
              {rentType === 'mg_revshare' && _has(v.expected_rent) ? `MG ₹${v.expected_rent} · ` : ''}
              Revenue share {_has(v.rev_share_pct) ? `${v.rev_share_pct}%` : '—'}
            </span>
            {!readOnly && (
              <>
                <span style={{ fontFamily: t.fontBody, fontSize: 11, color: t.fgFaint }}>
                  This form configures flat / staggered rent. Convert to migrate — the revenue-share terms are replaced and the change is logged.
                </span>
                <div style={{ display: 'flex', gap: 6 }}>
                  {seg(false, 'Convert to flat', chooseFlat)}
                  {seg(false, 'Convert to staggered', chooseStaggered)}
                </div>
              </>
            )}
          </>)}
        </div>
      ) : (<>
      {/* Is the rent staggered? */}
      <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
        <Label t={t}>Is the rent staggered?</Label>
        <span style={{ fontFamily: t.fontBody, fontSize: 11, color: t.fgFaint, marginTop: -2 }}>
          Staggered rent steps up each year of the term. Choose No for a single fixed rent with one escalation.
        </span>
        <div role="group" aria-label="Is the rent staggered?" style={{ display: 'flex', gap: 6, marginTop: 4 }}>
          {seg(rentType === 'staggered', 'Yes — staggered', chooseStaggered)}
          {seg(rentType === 'fixed', 'No — flat rent', chooseFlat)}
        </div>
      </div>

      {rentType && revShareToggle}

      {/* No → flat rent */}
      {rentType === 'fixed' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
            <Field t={t} label="Rent (monthly)"><NumBox t={t} value={v.expected_rent} onChange={set('expected_rent')} prefix="₹" suffix="/mo" placeholder="120000" readOnly={readOnly} /></Field>
            <Field t={t} label="Escalation"><NumBox t={t} value={v.expected_escalation_pct} onChange={set('expected_escalation_pct')} suffix="%" max={100} placeholder="e.g. 4.5" readOnly={readOnly} /></Field>
          </div>
          {cadenceField}
          {flatSplitPair}
        </div>
      )}

      {/* Yes → staggered */}
      {rentType === 'staggered' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <Field t={t} label="Base rent"><NumBox t={t} value={v.expected_rent} onChange={set('expected_rent')} prefix="₹" suffix="/mo" placeholder="Base monthly rent" readOnly={readOnly} big /></Field>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
              <Label t={t}>Escalation schedule{revShareOn ? ' · per-year rev share' : ''}</Label>
              {!readOnly && schedule.length < MAX_YEARS && (
                <button type="button" onClick={addYear} style={{ background: 'transparent', border: 'none', color: t.accent, fontFamily: t.fontBody, fontSize: 12, fontWeight: 600, cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: 4 }}><Icon name="plus" size={14} /> Add year</button>
              )}
            </div>
            {schedule.map((esc, idx) => (
              <div key={esc.year ?? idx} style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <div style={{ flex: '0 0 76px', display: 'flex', alignItems: 'center', height: 38, padding: '0 10px', background: t.surface2, border: `1px solid ${t.line}`, borderRadius: 6, fontFamily: t.fontBody, fontSize: 13, color: t.fgMuted, whiteSpace: 'nowrap' }}>Year {idx + 1}</div>
                <NumBox t={t} value={esc?.percent} onChange={(val) => patchRow(idx, 'percent', val)} suffix="Esc %" max={100} placeholder="0" readOnly={readOnly} />
                {revShareOn && <NumBox t={t} value={esc?.dine_in_pct} onChange={(val) => patchRow(idx, 'dine_in_pct', val)} suffix="Dine %" max={100} placeholder="0" readOnly={readOnly} />}
                {revShareOn && <NumBox t={t} value={esc?.delivery_pct} onChange={(val) => patchRow(idx, 'delivery_pct', val)} suffix="Del %" max={100} placeholder="0" readOnly={readOnly} />}
                {!readOnly && idx > 0 && idx === schedule.length - 1 && (
                  <button type="button" onClick={removeLastYear} title="Remove" style={{ width: 34, height: 34, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', borderRadius: 6, background: t.surface, border: `1px solid ${t.line}`, color: t.danger, cursor: 'pointer', flexShrink: 0 }}><Icon name="x" size={16} /></button>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      {!rentType && (
        <div style={{ padding: 14, background: t.surface2, borderRadius: 8, fontFamily: t.fontBody, fontSize: 12, color: t.fgFaint, textAlign: 'center' }}>
          {readOnly ? 'No rent type set.' : 'Choose Yes or No above to configure the rent schedule.'}
        </div>
      )}
      </>)}

      {/* Always-on rent-linked terms (launch loop). Outside the legacy/non-legacy
          ternary so they render for every rent type, exactly as V1 did. */}
      {showRentLinkedTerms && (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 12 }}>
          <Field t={t} label="Rent-free days"><NumBox t={t} value={v.rent_free_days} onChange={set('rent_free_days')} suffix="days" placeholder="optional" readOnly={readOnly} /></Field>
          <Field t={t} label="Lock-in"><NumBox t={t} value={v.lock_in_months} onChange={set('lock_in_months')} suffix="months" placeholder="optional" readOnly={readOnly} /></Field>
          <Field t={t} label="Tenure"><NumBox t={t} value={v.tenure_months} onChange={set('tenure_months')} suffix="months" placeholder="optional" readOnly={readOnly} /></Field>
        </div>
      )}
    </div>
  );
}
