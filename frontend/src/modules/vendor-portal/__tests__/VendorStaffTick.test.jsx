// skipcq: JS-0833
// Team page: a tick made the moment the staff list appears must stay. An effect
// used to reset the ticks just after the first render; when that render was slow,
// React ran it after a click that had already landed. In a file of its own: the
// order only shows on a cold first render, not after other tests have run.
import React from 'react';
import { expect, it, vi } from 'vitest';
import { act, render, screen } from '@testing-library/react';

const slowCity = () => { const end = performance.now() + 15; while (performance.now() < end); return 'Bengaluru'; };
vi.mock('../../../services/api/vendorPortalApi.js', () => ({
  getVendorStaff: vi.fn(() => Promise.resolve({
    sites: [{ id: 'p1', name: 'Koramangala', get city() { return slowCity(); } }, { id: 'p2', name: 'Indiranagar', city: 'Bengaluru' }],
    staff: [{ id: 's1', name: 'Ravi', email: 'r@s.example', vendorRole: 'site_supervisor', siteIds: ['p1'] }],
    clientTeam: [], pending: [], staffCode: 'SHR-1111', canApprove: true,
  })),
  rotateVendorStaffCode: vi.fn(), decideVendorStaff: vi.fn(), saveVendorStaffSites: vi.fn(),
}));
const { default: VendorStaff } = await import('../VendorStaff.jsx');

it('keeps a tick made the moment the staff list appears', async () => {
  const seen = new MutationObserver(() => {
    const box = document.querySelectorAll('input[type="checkbox"]')[1];
    if (box) { seen.disconnect(); box.click(); }
  });
  seen.observe(document.body, { childList: true, subtree: true });
  render(<VendorStaff />);
  await screen.findByRole('checkbox', { name: /Indiranagar/ });
  await act(async () => { await new Promise((r) => { setTimeout(r, 50); }); });  // let late effects run
  expect(screen.getByRole('checkbox', { name: /Indiranagar/ })).toBeChecked();
  expect(screen.getByRole('button', { name: 'Save sites' })).toBeInTheDocument();
});
