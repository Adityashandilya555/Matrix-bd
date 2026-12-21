// skipcq: JS-0833
// Commercial terms on the BD launch-review surface.
//
// The asymmetry under test: the supervisor edits all six, while the creating
// executive may set ONLY the rent start date — the field they are on the ground
// to know, and the one the admin's final confirm refuses to commit without.
// Getting this wrong either locks the exec out of the date or hands them five
// money fields the backend would 422.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';

const { getLaunchApproval, saveLaunchRentFields, execReview, supervisorReview } = vi.hoisted(() => ({
  getLaunchApproval: vi.fn(),
  saveLaunchRentFields: vi.fn(),
  execReview: vi.fn(),
  supervisorReview: vi.fn(),
}));

vi.mock('../../../services/api/launchApprovalApi.js', () => ({
  getLaunchApproval, saveLaunchRentFields, execReview, supervisorReview,
}));

const record = (over = {}) => ({
  site_id: 's1', site_code: 'CA-9887', site_name: 'Powai', city: 'Mumbai',
  tenant_id: 't1', status: 'under_supervisor_review',
  rent_type: 'fixed', expected_rent: 120000, escalation_pct: 5, expected_escalation_years: 1,
  staggered_escalation: null, rev_share_pct: null,
  carpet_area_sqft: 1200, cam_charges: 0, capex: 0,
  security_deposit: 1350000, brokerage: 120950, rent_start_date: null,
  details: {}, departments: {}, events: [],
  ...over,
});

async function renderModal(props) {
  vi.resetModules();
  const { default: LaunchReviewModal } = await import('../LaunchReviewModal.jsx');
  return render(<LaunchReviewModal siteId="s1" onClose={vi.fn()} onDone={vi.fn()} {...props} />);
}

// Rupee boxes are text inputs that take digits only (MoneyInput); the rest are type=number.
const numberBoxes = () => Array.from(document.querySelectorAll('input[type="number"], input[inputmode="decimal"]'));
const dateBox = () => document.querySelector('input[type="date"]');
// The commercial money inputs are the last five number boxes on the surface —
// the rent form owns the ones before them.
const commercialBoxes = () => numberBoxes().slice(-5);

beforeEach(() => {
  getLaunchApproval.mockReset();
  saveLaunchRentFields.mockReset();
  execReview.mockReset();
  supervisorReview.mockReset();
});
afterEach(() => vi.unstubAllEnvs());

describe('LaunchReviewModal — commercial terms', () => {
  it('supervisor: every commercial field is editable', async () => {
    getLaunchApproval.mockResolvedValue(record());
    await renderModal({ role: 'supervisor' });
    await screen.findByText(/Commercial terms/);

    expect(commercialBoxes().every((b) => !b.readOnly)).toBe(true);
    expect(dateBox().disabled).toBe(false);
  });

  it('executive: the five money fields are locked but the date is not', async () => {
    getLaunchApproval.mockResolvedValue(record({ status: 'under_exec_review' }));
    await renderModal({ role: 'exec' });
    await screen.findByText(/Commercial terms/);

    expect(commercialBoxes().every((b) => b.readOnly)).toBe(true);
    expect(dateBox().disabled).toBe(false);
  });

  it('executive: Save appears only after the date is actually changed', async () => {
    getLaunchApproval.mockResolvedValue(record({ status: 'under_exec_review' }));
    await renderModal({ role: 'exec' });
    await screen.findByText(/Commercial terms/);

    // Nothing touched yet — an always-on Save on a read-only surface would read
    // as "submit the review", which this button does not do.
    expect(screen.queryByRole('button', { name: /Save commercial changes/i })).toBeNull();

    fireEvent.change(dateBox(), { target: { value: '2026-05-01' } });
    expect(await screen.findByRole('button', { name: /Save commercial changes/i })).toBeTruthy();
  });

  it('executive: saving sends rent_start_date in the PATCH body', async () => {
    getLaunchApproval.mockResolvedValue(record({ status: 'under_exec_review' }));
    saveLaunchRentFields.mockImplementation(async (_id, body) => record({ ...body }));
    await renderModal({ role: 'exec' });
    await screen.findByText(/Commercial terms/);

    fireEvent.change(dateBox(), { target: { value: '2026-05-01' } });
    fireEvent.click(await screen.findByRole('button', { name: /Save commercial changes/i }));

    await waitFor(() => expect(saveLaunchRentFields).toHaveBeenCalled());
    expect(saveLaunchRentFields.mock.calls[0][1].rent_start_date).toBe('2026-05-01');
  });

  it('executive: the PATCH carries rent_start_date and NOTHING else', async () => {
    // buildLaunchRentPayload normalises rather than echoes — it nulls
    // rev_share_pct for a fixed rent and the flat split for a staggered one. On
    // a row seeded with either, those rewrites are real changes to fields the
    // exec may not touch, so the backend 422'd on a field they never edited.
    // rent_start_date is required before the final confirm, so that locked the
    // site out of launching with no in-app way back (#496).
    getLaunchApproval.mockResolvedValue(record({
      status: 'under_exec_review',
      rent_type: 'fixed',
      rev_share_pct: 7.5,                                   // seeded from site_details at NSO
      staggered_escalation: [{ year: 1, percent: 5 }],       // left over from an earlier rent-type change
    }));
    saveLaunchRentFields.mockImplementation(async (_id, body) => record({ ...body }));
    await renderModal({ role: 'exec' });
    await screen.findByText(/Commercial terms/);

    fireEvent.change(dateBox(), { target: { value: '2026-05-01' } });
    fireEvent.click(await screen.findByRole('button', { name: /Save commercial changes/i }));

    await waitFor(() => expect(saveLaunchRentFields).toHaveBeenCalled());
    expect(Object.keys(saveLaunchRentFields.mock.calls[0][1])).toEqual(['rent_start_date']);
  });

  it('supervisor: still sends the full normalised snapshot', async () => {
    // The narrowing is the EXEC surface's, not the endpoint's — the supervisor
    // edits every field and relies on the builder's normalisation.
    getLaunchApproval.mockResolvedValue(record({ rent_type: 'fixed', rev_share_pct: 7.5 }));
    saveLaunchRentFields.mockImplementation(async (_id, body) => record({ ...body }));
    await renderModal({ role: 'supervisor' });
    await screen.findByText(/Commercial terms/);

    fireEvent.change(dateBox(), { target: { value: '2026-05-01' } });
    fireEvent.click(await screen.findByRole('button', { name: /Save commercial changes/i }));

    await waitFor(() => expect(saveLaunchRentFields).toHaveBeenCalled());
    const body = saveLaunchRentFields.mock.calls[0][1];
    expect(Object.keys(body).length).toBeGreaterThan(1);
    expect(body.rev_share_pct).toBeNull();   // normalised away for a fixed rent
  });

  it('renders the staged commercial values, not the canonical details copy', async () => {
    getLaunchApproval.mockResolvedValue(record({
      carpet_area_sqft: 1400,
      details: { carpet_area_sqft: 1200 },
    }));
    await renderModal({ role: 'supervisor' });
    await screen.findByText(/Commercial terms/);

    expect(commercialBoxes()[0].value).toBe('1400');
  });
});
