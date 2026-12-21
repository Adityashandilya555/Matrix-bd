import React from 'react';
import Icon from '../shared/primitives/Icon.jsx';
import PinLink from '../shared/primitives/PinLink.jsx';
import RentTermsForm, { ZM_TOKENS } from '../shared/rent/RentTermsForm.jsx';
import RentTermsFormV2 from '../shared/rent/RentTermsFormV2.jsx';
import CommercialTermsForm from '../shared/rent/CommercialTermsForm.jsx';
import RentScheduleButton from '../shared/rent/RentScheduleDialog.jsx';
import { toV2Value, fromV2Key, pickLaunchRentFields, buildLaunchRentPayload } from '../shared/rent/launchRentAdapter.js';
import {
  getLaunchApproval, saveLaunchRentFields, execReview, supervisorReview,
} from '../../services/api/launchApprovalApi.js';
import { useDialogFocus } from '../../lib/a11y.js';

// Configurable rent-type UI (FEATURE_RENT_V2). Inlined per the USE_MOCK
// convention (see App.jsx). Flag OFF → the old four-card RentTermsForm renders
// unchanged, which is the rollback.
const FEATURE_RENT_V2 = import.meta.env.VITE_FEATURE_RENT_V2 === 'true';

// LaunchReviewModal — the BD-side review surface for the post-NSO validation loop.
//
//   role='exec'       → the creating executive. Read-only rent and commercial
//                       terms, EXCEPT the rent start date, which is theirs to
//                       fill (it is required before the admin can commit).
//                       Approve / Reject + comment; the verdict is recorded and
//                       flows to the supervisor.
//   role='supervisor' → supervisor. EDITABLE rent (rev-share form) and commercial
//                       terms. Approve / Reject + comment. Flows to the admin's
//                       final confirm.
//
// Both see the filled site details, every department status, and the recorded
// timeline. Nothing here touches the canonical DB — edits stay on the backend
// staging row until the admin's final confirm.

const inr = (n) => (n == null ? '—' : `₹${Number(n).toLocaleString('en-IN')}`);
const num = (n) => (n == null ? '—' : Number(n).toLocaleString('en-IN'));
const pct = (n) => (n == null ? '—' : `${Number(n)}%`);
const fmtDate = (d) => (d ? new Date(d).toLocaleDateString('en-IN') : '—');

function deptTone(value) {
  const v = String(value || '').toLowerCase();
  if (['positive', 'approved', 'done', 'active', 'complete', 'ready', 'received', 'verified', 'true'].includes(v)) return 'var(--zm-success)';
  if (['negative', 'rejected', 'false'].includes(v)) return 'var(--zm-danger)';
  if (['pending', '', 'null', 'undefined'].includes(v)) return 'var(--zm-warning, #E09A3C)';
  return 'var(--zm-accent)';
}

function Field({ label, children }) {
  return (
    <div style={{ minWidth: 0 }}>
      <div style={{ fontFamily: 'var(--zm-font-body)', fontSize: 10, fontWeight: 700, letterSpacing: '0.08em', textTransform: 'uppercase', color: 'var(--zm-fg-3)', marginBottom: 3 }}>{label}</div>
      <div style={{ fontFamily: 'var(--zm-font-body)', fontSize: 13, color: 'var(--zm-fg)', wordBreak: 'break-word' }}>{children == null || children === '' ? '—' : children}</div>
    </div>
  );
}

function DeptChip({ label, value }) {
  const color = deptTone(value);
  return (
    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, padding: '7px 10px', borderRadius: 8, background: 'var(--zm-surface)', border: '1px solid var(--zm-line)' }}>
      <span style={{ fontFamily: 'var(--zm-font-body)', fontSize: 12, color: 'var(--zm-fg-2)' }}>{label}</span>
      <span style={{ fontFamily: 'var(--zm-font-body)', fontSize: 10, fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.06em', color }}>{value == null || value === '' ? '—' : String(value)}</span>
    </div>
  );
}

function SectionLabel({ children }) {
  return <div style={{ fontFamily: 'var(--zm-font-body)', fontSize: 11, fontWeight: 700, letterSpacing: '0.12em', textTransform: 'uppercase', color: 'var(--zm-fg-3)', marginBottom: 10 }}>{children}</div>;
}

export default function LaunchReviewModal({ siteId, role, onClose, onDone }) {
  const isSupervisor = role === 'supervisor';
  const [data, setData] = React.useState(null);
  const [form, setForm] = React.useState({});
  const [comment, setComment] = React.useState('');
  const [loading, setLoading] = React.useState(true);
  const [saving, setSaving] = React.useState(false);
  const [acting, setActing] = React.useState(false);
  const [savedFlash, setSavedFlash] = React.useState(false);
  const [err, setErr] = React.useState(null);
  // The exec's only editable field is rent_start_date, so their Save button is
  // offered only once they have actually changed it — an always-on Save on an
  // otherwise read-only surface reads as "save the whole review", which it isn't.
  const [dirty, setDirty] = React.useState(false);

  const hydrate = React.useCallback((d) => {
    setData(d);
    setForm(pickLaunchRentFields(d));
    setDirty(false);
  }, []);

  // The live form, readable from inside an in-flight request's continuation —
  // see handleSaveRent. hydrate() replaces the form wholesale, so a save that
  // resolves after the reviewer has typed again would drop those keystrokes and
  // clear `dirty`, disarming the unsaved-changes guard.
  const formRef = React.useRef(form);
  formRef.current = form;

  React.useEffect(() => {
    if (!siteId) return;
    setLoading(true);
    getLaunchApproval(siteId)
      .then(hydrate)
      .catch((e) => setErr(e?.detail || e?.message || 'Failed to load'))
      .finally(() => setLoading(false));
  }, [siteId, hydrate]);

  const handleRentChange = (key, val) => {
    setDirty(true);
    setForm((f) => ({ ...f, [key]: val }));
  };
  // RentTermsFormV2 speaks the canonical snake_case contract; translate its keys
  // back to the launch staging keys the form state + PATCH body use.
  const handleRentV2Change = (key, val) => handleRentChange(fromV2Key(key), val);

  const handleSaveRent = async () => {
    setSaving(true); setErr(null); setSavedFlash(false);
    try {
      // The exec may only edit rent_start_date, so that is all they send.
      // buildLaunchRentPayload normalises rather than echoes (it nulls
      // rev_share_pct for a fixed rent), and those rewrites 422 as edits to
      // fields the exec may not touch — blocking the final confirm (#496).
      const sent = formRef.current;
      const payload = isSupervisor
        ? buildLaunchRentPayload(sent)
        : { rent_start_date: sent.rent_start_date ?? null };
      const saved = await saveLaunchRentFields(siteId, payload);
      setData(saved);
      // Only adopt the server copy while the form is untouched since the request
      // left; otherwise keep the newer edits and stay dirty, so the verdict guard
      // still warns about them.
      if (formRef.current === sent) {
        setForm(pickLaunchRentFields(saved));
        setDirty(false);
      }
      setSavedFlash(true);
      setTimeout(() => setSavedFlash(false), 2200);
    } catch (e) {
      setErr(e?.detail || e?.message || 'Failed to save rent changes');
    } finally {
      setSaving(false);
    }
  };

  // A verdict ends this reviewer's turn — the record moves to the next stage and
  // they cannot come back to save. So an unsaved edit is not merely lost, it is
  // unrecoverable, which is worth one interruption.
  const [pendingVerdict, setPendingVerdict] = React.useState(null);
  // Same contract as the admin drawer's dialog: aria-modal means focus stays in.
  const verdictRef = React.useRef(null);
  const dismissVerdict = React.useCallback(() => setPendingVerdict(null), []);
  useDialogFocus(Boolean(pendingVerdict), verdictRef, dismissVerdict);

  const requestVerdict = (verdict) => {
    if (verdict === 'rejected' && !comment.trim()) {
      setErr('A comment is required when rejecting.');
      return;
    }
    if (dirty) { setPendingVerdict(verdict); return; }
    handleVerdict(verdict);
  };

  const handleVerdict = async (verdict) => {
    if (verdict === 'rejected' && !comment.trim()) {
      setErr('A comment is required when rejecting.');
      return;
    }
    setPendingVerdict(null);
    setActing(true); setErr(null);
    try {
      const fn = isSupervisor ? supervisorReview : execReview;
      await fn(siteId, { verdict, comment: comment.trim() || null });
      onDone?.();
      onClose?.();
    } catch (e) {
      setErr(e?.detail || e?.message || 'Failed to submit verdict');
    } finally {
      setActing(false);
    }
  };

  const d = data;
  const det = d?.details || {};
  const dep = d?.departments || {};

  const rentSummary = () => {
    if (!d?.rent_type) return 'No rent type set';
    if (d.rent_type === 'fixed') return `Fixed · ${inr(d.expected_rent)}/mo · ${pct(d.escalation_pct)} every ${d.expected_escalation_years || '—'} yr`;
    if (d.rent_type === 'revshare') return `Revenue share · ${pct(d.rev_share_pct)} of sales`;
    if (d.rent_type === 'mg_revshare') return `MG ${inr(d.expected_rent)}/mo + ${pct(d.rev_share_pct)} above MG`;
    if (d.rent_type === 'staggered') {
      const sched = Array.isArray(d.staggered_escalation) ? d.staggered_escalation : [];
      const years = sched.filter((e) => e && e.percent != null).map((e, i) => `Yr${e.year ?? i + 1} ${pct(e.percent)}`).join(' · ');
      return `Staggered · base ${inr(d.expected_rent)}/mo${years ? ' · ' + years : ''}`;
    }
    return d.rent_type;
  };

  return (
    <div style={{ position: 'fixed', inset: 0, background: 'rgba(11,12,16,0.50)', backdropFilter: 'blur(6px)', zIndex: 110, display: 'flex', alignItems: 'stretch', justifyContent: 'flex-end', animation: 'zm-fade 200ms var(--zm-ease)' }}>
      <div style={{ background: 'var(--zm-bg)', borderLeft: '1px solid var(--zm-line)', width: 820, maxWidth: '96%', display: 'flex', flexDirection: 'column', boxShadow: 'var(--zm-shadow-pop)', animation: 'zm-slide 280ms var(--zm-ease-emp)' }}>
        {/* Header */}
        <header style={{ padding: '18px 26px', background: 'var(--zm-surface)', borderBottom: '1px solid var(--zm-line)', display: 'flex', alignItems: 'flex-start', gap: 16 }}>
          <div style={{ flex: 1, minWidth: 0 }}>
            <span style={{ fontFamily: 'var(--zm-font-body)', fontWeight: 600, fontSize: 10.5, letterSpacing: '0.14em', textTransform: 'uppercase', color: 'var(--zm-accent)' }}>
              {isSupervisor ? 'Supervisor review' : 'Creator review'}
            </span>
            <h2 style={{ margin: '4px 0 4px', fontFamily: 'var(--zm-font-display)', fontWeight: 700, fontSize: 21, letterSpacing: '-0.02em', color: 'var(--zm-fg)' }}>
              {loading ? 'Loading…' : `${d?.site_code || ''} · ${d?.site_name || ''}`}
            </h2>
            <p style={{ margin: 0, fontFamily: 'var(--zm-font-body)', fontSize: 12.5, color: 'var(--zm-fg-3)' }}>
              {d?.city} · {isSupervisor ? 'Edit rent if needed, then Approve / Reject with a comment.' : 'Read-only. Approve / Reject with a comment.'}
            </p>
          </div>
          <button onClick={onClose} className="zm-icon-btn" style={{ background: 'var(--zm-surface)', border: '1px solid var(--zm-line)', borderRadius: 8, width: 30, height: 30, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', color: 'var(--zm-fg-2)', cursor: 'pointer', flex: '0 0 30px' }}><Icon name="x" size={14} /></button>
        </header>

        {/* Body */}
        <div style={{ flex: 1, overflowY: 'auto', padding: '22px 26px' }}>
          {loading && <div style={{ padding: 40, textAlign: 'center', color: 'var(--zm-fg-3)', fontFamily: 'var(--zm-font-body)', fontSize: 13 }}>Loading…</div>}

          {err && (
            <div style={{ padding: '10px 14px', borderRadius: 8, background: 'var(--zm-danger-soft)', border: '1px solid var(--zm-danger)', color: 'var(--zm-danger)', fontFamily: 'var(--zm-font-body)', fontSize: 13, marginBottom: 16 }}>{err}</div>
          )}

          {d && !loading && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 24 }}>

              {/* Admin's rent note + (for supervisor) the executive's verdict */}
              {(d.admin_review_comment || (isSupervisor && d.exec_verdict)) && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                  {d.admin_review_comment && (
                    <div style={{ padding: '10px 14px', borderRadius: 10, background: 'var(--zm-accent-soft)', border: '1px solid var(--zm-line)' }}>
                      <span style={{ fontFamily: 'var(--zm-font-body)', fontSize: 10.5, fontWeight: 700, letterSpacing: '0.08em', textTransform: 'uppercase', color: 'var(--zm-accent)' }}>Admin note</span>
                      <div style={{ fontFamily: 'var(--zm-font-body)', fontSize: 13, color: 'var(--zm-fg)', marginTop: 3 }}>“{d.admin_review_comment}”</div>
                    </div>
                  )}
                  {isSupervisor && d.exec_verdict && (
                    <div style={{ padding: '10px 14px', borderRadius: 10, background: 'var(--zm-surface)', border: `1px solid ${d.exec_verdict === 'approved' ? 'var(--zm-success)' : 'var(--zm-danger)'}` }}>
                      <span style={{ fontFamily: 'var(--zm-font-body)', fontSize: 10.5, fontWeight: 700, letterSpacing: '0.08em', textTransform: 'uppercase', color: d.exec_verdict === 'approved' ? 'var(--zm-success)' : 'var(--zm-danger)' }}>
                        Executive {d.exec_verdict === 'approved' ? 'approved ✓' : 'rejected ✕'}
                      </span>
                      {d.exec_comment && <div style={{ fontFamily: 'var(--zm-font-body)', fontSize: 13, color: 'var(--zm-fg)', marginTop: 3 }}>“{d.exec_comment}”</div>}
                    </div>
                  )}
                </div>
              )}

              {/* Rent terms */}
              <div>
                <SectionLabel>Rent terms {isSupervisor && <span style={{ color: 'var(--zm-accent)' }}>· editable</span>}</SectionLabel>
                <div style={{ padding: '10px 14px', borderRadius: 10, background: 'var(--zm-surface)', border: '1px solid var(--zm-line)', marginBottom: 14 }}>
                  <span style={{ fontFamily: 'var(--zm-font-body)', fontSize: 10, fontWeight: 700, letterSpacing: '0.08em', textTransform: 'uppercase', color: 'var(--zm-fg-3)' }}>Current</span>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginTop: 2, flexWrap: 'wrap' }}>
                    <span style={{ fontFamily: 'var(--zm-font-body)', fontSize: 13.5, fontWeight: 600, color: 'var(--zm-fg)' }}>{rentSummary()}</span>
                    {d?.rent_type === 'staggered' && <RentScheduleButton schedule={d.staggered_escalation} baseRent={d.expected_rent} tokens={ZM_TOKENS} />}
                  </div>
                </div>
                {FEATURE_RENT_V2 ? (
                  <RentTermsFormV2 value={toV2Value(form)} onChange={handleRentV2Change}
                    readOnly={!isSupervisor} tokens={ZM_TOKENS} showRentLinkedTerms legacyMode="edit" />
                ) : (
                  <RentTermsForm value={form} onChange={handleRentChange} readOnly={!isSupervisor} tokens={ZM_TOKENS} />
                )}
                {isSupervisor && (
                  <div style={{ marginTop: 12, display: 'flex', alignItems: 'center', gap: 12 }}>
                    <button onClick={handleSaveRent} disabled={saving} className="zm-btn" style={{ height: 34, padding: '0 14px', borderRadius: 8, border: '1px solid var(--zm-line)', background: 'var(--zm-surface)', color: 'var(--zm-fg)', fontFamily: 'var(--zm-font-body)', fontSize: 13, fontWeight: 600, cursor: saving ? 'wait' : 'pointer' }}>
                      {saving ? 'Saving…' : 'Save rent changes'}
                    </button>
                    {savedFlash && <span style={{ fontFamily: 'var(--zm-font-body)', fontSize: 12, color: 'var(--zm-success)', fontWeight: 600 }}>✓ Saved</span>}
                  </div>
                )}
              </div>

              {/* Commercial terms — editable for the supervisor; for the exec,
                  only the rent start date. */}
              <div>
                <SectionLabel>
                  Commercial terms
                  {isSupervisor
                    ? <span style={{ color: 'var(--zm-accent)' }}> · editable</span>
                    : <span style={{ color: 'var(--zm-accent)' }}> · rent start date editable</span>}
                </SectionLabel>
                <CommercialTermsForm value={form} onChange={handleRentChange}
                  readOnly={!isSupervisor} rentStartEditable tokens={ZM_TOKENS} />
                {(isSupervisor || dirty) && (
                  <div style={{ marginTop: 12, display: 'flex', alignItems: 'center', gap: 12 }}>
                    <button onClick={handleSaveRent} disabled={saving} className="zm-btn" style={{ height: 34, padding: '0 14px', borderRadius: 8, border: '1px solid var(--zm-line)', background: 'var(--zm-surface)', color: 'var(--zm-fg)', fontFamily: 'var(--zm-font-body)', fontSize: 13, fontWeight: 600, cursor: saving ? 'wait' : 'pointer' }}>
                      {saving ? 'Saving…' : 'Save commercial changes'}
                    </button>
                    {savedFlash && <span style={{ fontFamily: 'var(--zm-font-body)', fontSize: 12, color: 'var(--zm-success)', fontWeight: 600 }}>✓ Saved</span>}
                  </div>
                )}
              </div>

              {/* Department statuses */}
              <div>
                <SectionLabel>Department status</SectionLabel>
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
                  <DeptChip label="Legal DD" value={dep.legal_dd_status} />
                  <DeptChip label="Agreement" value={dep.agreement_status} />
                  <DeptChip label="Licensing" value={dep.licensing_status} />
                  <DeptChip label="Design" value={dep.design_status} />
                  <DeptChip label="Project" value={dep.project_status} />
                  <DeptChip label="Finance" value={dep.finance_status} />
                  <DeptChip label="FSSAI" value={dep.fssai_status} />
                  <DeptChip label="Health Trade" value={dep.health_trade_status} />
                  <DeptChip label="Shops & Estab." value={dep.shops_estab_status} />
                  <DeptChip label="Fire NOC" value={dep.fire_noc_status} />
                  <DeptChip label="Storage" value={dep.storage_license_status} />
                  <DeptChip label="CA code" value={dep.ca_code} />
                </div>
              </div>

              {/* Site details */}
              <div>
                <SectionLabel>Site details</SectionLabel>
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 14, padding: '14px 16px', borderRadius: 10, background: 'var(--zm-surface)', border: '1px solid var(--zm-line)' }}>
                  <Field label="Name">{det.name}</Field>
                  <Field label="City">{det.city}</Field>
                  <Field label="Model">{det.model}</Field>
                  <Field label="Visit date">{fmtDate(det.visit_date)}</Field>
                  <Field label="Google pin"><PinLink pin={det.google_pin}/></Field>
                  <Field label="Score">{det.score}</Field>
                  <Field label="Est. monthly sales">{inr(det.estimated_monthly_sales)}</Field>
                  <Field label="Nearest Starbucks">{num(det.nearest_starbucks)}</Field>
                  <Field label="Nearest TWC">{num(det.nearest_twc)}</Field>
                  {/* Carpet area / CAM / Capex / Security deposit / Brokerage moved
                      to the Commercial terms section above, which renders the
                      STAGED values rather than these canonical ones. */}
                </div>
              </div>

              {/* Verdict comment */}
              <div>
                <SectionLabel>Your comment</SectionLabel>
                <textarea value={comment} onChange={(e) => setComment(e.target.value)} rows={3}
                  placeholder="Required when rejecting · optional when approving"
                  style={{ width: '100%', padding: '10px 12px', borderRadius: 8, border: '1px solid var(--zm-line)', background: 'var(--zm-bg)', color: 'var(--zm-fg)', fontFamily: 'var(--zm-font-body)', fontSize: 13, resize: 'vertical', boxSizing: 'border-box', outline: 'none' }} />
              </div>
            </div>
          )}
        </div>

        {/* Footer */}
        {d && !loading && (
          <footer style={{ padding: '14px 26px', borderTop: '1px solid var(--zm-line)', background: 'var(--zm-surface)', display: 'flex', alignItems: 'center', gap: 12 }}>
            <span style={{ flex: 1 }} />
            <button onClick={() => requestVerdict('rejected')} disabled={acting} className="zm-btn"
              style={{ height: 36, padding: '0 16px', borderRadius: 8, border: '1px solid var(--zm-danger)', background: 'var(--zm-danger-soft)', color: 'var(--zm-danger)', fontFamily: 'var(--zm-font-body)', fontSize: 13, fontWeight: 700, cursor: acting ? 'wait' : 'pointer', display: 'inline-flex', alignItems: 'center', gap: 6 }}>
              <Icon name="x" size={14} /> Reject
            </button>
            <button onClick={() => requestVerdict('approved')} disabled={acting} className="zm-btn-primary"
              style={{ height: 36, padding: '0 18px', borderRadius: 8, border: 'none', background: 'var(--zm-success, #2EA86A)', color: '#fff', fontFamily: 'var(--zm-font-body)', fontSize: 13, fontWeight: 700, cursor: acting ? 'wait' : 'pointer', display: 'inline-flex', alignItems: 'center', gap: 6 }}>
              <Icon name="check" size={14} /> {acting ? 'Submitting…' : 'Approve'}
            </button>
          </footer>
        )}
      </div>

      {pendingVerdict && (
        <div style={{ position: 'fixed', inset: 0, background: 'rgba(11,12,16,0.62)', backdropFilter: 'blur(3px)', zIndex: 140, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 20 }}>
          <div ref={verdictRef} role="dialog" aria-modal="true" aria-labelledby="zm-unsaved-title" tabIndex={-1}
            style={{ width: 420, maxWidth: '100%', background: 'var(--zm-bg)', border: '1px solid var(--zm-line)', borderRadius: 14, boxShadow: 'var(--zm-shadow-pop)', padding: '20px 22px' }}>
            <h3 id="zm-unsaved-title" style={{ margin: 0, fontFamily: 'var(--zm-font-display)', fontWeight: 700, fontSize: 16.5, color: 'var(--zm-fg)' }}>
              You have unsaved changes
            </h3>
            <p style={{ margin: '8px 0 0', fontFamily: 'var(--zm-font-body)', fontSize: 13, lineHeight: 1.6, color: 'var(--zm-fg-2)' }}>
              Your edits have not been saved. {pendingVerdict === 'approved' ? 'Approving' : 'Rejecting'} now
              passes the record to the next stage and those changes will be lost.
            </p>
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10, marginTop: 18 }}>
              <button onClick={() => setPendingVerdict(null)} className="zm-btn"
                style={{ height: 34, padding: '0 16px', borderRadius: 8, border: '1px solid var(--zm-line)', background: 'var(--zm-surface)', color: 'var(--zm-fg)', fontFamily: 'var(--zm-font-body)', fontSize: 13, fontWeight: 600, cursor: 'pointer' }}>
                Back
              </button>
              <button onClick={() => handleVerdict(pendingVerdict)} className="zm-btn"
                style={{ height: 34, padding: '0 16px', borderRadius: 8, border: '1px solid var(--zm-danger)', background: 'var(--zm-danger-soft)', color: 'var(--zm-danger)', fontFamily: 'var(--zm-font-body)', fontSize: 13, fontWeight: 700, cursor: 'pointer' }}>
                {pendingVerdict === 'approved' ? 'Approve anyway' : 'Reject anyway'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
