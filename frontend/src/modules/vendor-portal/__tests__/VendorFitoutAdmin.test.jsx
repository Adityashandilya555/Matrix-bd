// skipcq: JS-0833
// Fit-out v2 on the Blue Tokai side: accepting a start date while allocating a
// site, the list surviving a slow response, and forms that keep their input
// when saving fails.
import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { act, render, screen, fireEvent, waitFor } from '@testing-library/react';

const api = vi.hoisted(() => Object.fromEntries([
  'changeVendorStartDate', 'createVendor', 'createVendorProject', 'decideVendorPending', 'getVendorChecklists',
  'getVendorPhases', 'getVendorProjectAdmin', 'getVendorSettings', 'inviteVendorOwner', 'listSiteOptions',
  'listVendorPending', 'listVendorProjects', 'listVendors', 'rotateVendorCode', 'saveVendorChecklists',
  'saveVendorPhases', 'updateVendor', 'updateVendorSettings', 'uploadVendorLogo',
].map((name) => [name, vi.fn()])));
const respondInitialization = vi.hoisted(() => vi.fn());
vi.mock('../../../services/api/vendorAdminApi.js', () => api);
vi.mock('../../../services/api/projectApi.js', () => ({ respondInitialization }));
vi.mock('../../../state/SessionContext.jsx', () => ({ useSession: () => ({ role: 'supervisor' }) }));

const { default: VendorFitoutPage } = await import('../../project/VendorFitoutPage.jsx');
const { default: FitoutBoard } = await import('../FitoutBoard.jsx');
const { default: VendorsTab } = await import('../../business-admin/vendors/VendorsTab.jsx');

const SITE = { siteId: 's1', caCode: 'CA-201', name: 'Indiranagar', city: 'Bengaluru', model: 'Kiosk', inPipeline: true,
  startDate: '2026-12-20', startStatus: 'proposed', budget: null, openProjects: 0 };
const project = (name) => ({ id: name, name, siteType: 'mall', scheduleStatus: 'ontrack', day: 1, duration: 70, actualPct: 0, plannedPct: 0 });

beforeEach(() => {
  Object.values(api).forEach((f) => f.mockReset());
  respondInitialization.mockReset();
  api.listVendors.mockResolvedValue({ vendors: [{ id: 'v1', name: 'Shreeji', status: 'active' }] });
  api.listVendorProjects.mockResolvedValue({ projects: [] });
});

const pickSite = async (site) => {
  api.listSiteOptions.mockResolvedValue({ sites: [site] });
  render(<VendorFitoutPage />);
  fireEvent.focus(screen.getByLabelText(/Search sites by CA code/));
  fireEvent.click(await screen.findByRole('option', { name: /Indiranagar/ }));
};

describe('allocating a site', () => {
  it('unlocks the form from the accept response, without searching again', async () => {
    respondInitialization.mockResolvedValue({ initializationStatus: 'approved', initializationDate: '2026-12-20' });
    await pickSite(SITE);
    const searches = api.listSiteOptions.mock.calls.length;
    api.listSiteOptions.mockRejectedValue(new Error('offline'));
    fireEvent.click(screen.getByRole('button', { name: /Accept start date/ }));
    await waitFor(() => expect(screen.getByRole('button', { name: 'Allocate site' })).toBeEnabled());
    expect(screen.getByLabelText('Planned start')).toHaveValue('2026-12-20');
    expect(api.listSiteOptions).toHaveBeenCalledTimes(searches);
  });

  it('offers Accept only for a proposed date, the one state the API accepts', async () => {
    await pickSite({ ...SITE, startStatus: 'submitted' });
    expect(await screen.findByText('No accepted project start date.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Accept start date/ })).toBeNull();
  });

  it('keeps the search within the 80 characters the API allows', () => {
    render(<VendorFitoutPage />);
    expect(screen.getByLabelText(/Search sites by CA code/)).toHaveAttribute('maxlength', '80');
  });
});

it('ignores a slow earlier list that arrives after a newer one', async () => {
  const pending = [];
  api.listVendorProjects.mockImplementation(() => new Promise((resolve) => { pending.push(resolve); }));
  const { rerender } = render(<FitoutBoard reloadKey={0} />);
  rerender(<FitoutBoard reloadKey={1} />);
  await act(async () => { pending[1]({ projects: [project('Old site'), project('New site')] }); });
  await act(async () => { pending[0]({ projects: [project('Old site')] }); });
  expect(screen.getByText('New site')).toBeInTheDocument();
});

it('keeps what was typed when adding a vendor fails, and clears it when it works', async () => {
  render(<VendorsTab />);
  const name = await screen.findByLabelText('Company name');
  fireEvent.change(name, { target: { value: 'Acme Interiors' } });
  api.createVendor.mockRejectedValueOnce(new Error('Server is down'));
  fireEvent.click(screen.getByRole('button', { name: 'Add vendor' }));
  expect(await screen.findByText('Server is down')).toBeInTheDocument();
  expect(name).toHaveValue('Acme Interiors');
  api.createVendor.mockResolvedValueOnce({});
  await waitFor(() => expect(screen.getByRole('button', { name: 'Add vendor' })).toBeEnabled());
  fireEvent.click(screen.getByRole('button', { name: 'Add vendor' }));
  await waitFor(() => expect(name).toHaveValue(''));
});
