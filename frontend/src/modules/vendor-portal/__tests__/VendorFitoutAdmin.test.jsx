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
  'listSiteAllocations', 'allocateToSite', 'removeFromSite', 'setHandlerChoice', 'listMyVendorSites',
].map((name) => [name, vi.fn()])));
const respondInitialization = vi.hoisted(() => vi.fn());
vi.mock('../../../services/api/vendorAdminApi.js', () => api);
vi.mock('../../../services/api/projectApi.js', () => ({ respondInitialization }));
vi.mock('../../../state/SessionContext.jsx', () => ({ useSession: () => ({ role: 'supervisor' }) }));

const { default: VendorFitoutPage } = await import('../../project/VendorFitoutPage.jsx');
const { default: FitoutBoard } = await import('../FitoutBoard.jsx');
const { default: SiteAllocations } = await import('../SiteAllocations.jsx');
const { default: VendorSitesBell } = await import('../../shared/chrome/VendorSitesBell.jsx');
const { default: VendorsTab } = await import('../../business-admin/vendors/VendorsTab.jsx');

const SITE = { siteId: 's1', caCode: 'CA-201', name: 'Indiranagar', city: 'Bengaluru', model: 'Kiosk', inPipeline: true,
  startDate: '2026-12-20', startStatus: 'proposed', budget: null, openProjects: 0 };
const project = (name) => ({ id: name, name, siteType: 'mall', scheduleStatus: 'ontrack', day: 1, duration: 70, actualPct: 0, plannedPct: 0 });

beforeEach(() => {
  Object.values(api).forEach((f) => f.mockReset());
  respondInitialization.mockReset();
  api.listVendors.mockResolvedValue({ vendors: [{ id: 'v1', name: 'Shreeji', status: 'active' }] });
  api.listVendorProjects.mockResolvedValue({ projects: [] });
  api.listSiteAllocations.mockResolvedValue({ people: [], vendors: [] });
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

describe('who handles each site', () => {
  const PEOPLE = [{ id: 'u1', name: 'Meera', role: 'supervisor' }, { id: 'u2', name: 'Asha', role: 'executive' }, { id: 'u3', name: 'Kabir', role: 'vendor' }];
  const site = (over) => ({ id: 'p1', caCode: 'CA-508', name: 'Indiranagar', city: 'Bengaluru', people: [], mayAllocate: ['supervisor', 'executive', 'vendor'], ...over });
  const allocations = (over) => ({ people: PEOPLE, vendors: [{ id: 'v1', name: 'Shreeji', status: 'active', handlerChoice: 'project', sites: [site(over)] }] });

  it('lets the business admin put someone on a site, take them off and keep the choice', async () => {
    api.listSiteAllocations.mockResolvedValue(allocations());
    render(<SiteAllocations isAdmin />);
    expect(await screen.findByText(/No one yet/)).toBeInTheDocument();
    api.allocateToSite.mockResolvedValue(allocations({ people: [{ ...PEOPLE[0], available: true }] }));
    fireEvent.change(screen.getByLabelText('Person to add to CA-508 Indiranagar'), { target: { value: 'u1' } });
    fireEvent.click(screen.getByRole('button', { name: 'Add to CA-508 Indiranagar' }));
    expect(api.allocateToSite).toHaveBeenCalledWith('p1', 'u1');
    api.removeFromSite.mockResolvedValue(allocations());
    fireEvent.click(await screen.findByRole('button', { name: 'Take Meera off CA-508 Indiranagar' }));
    await waitFor(() => expect(api.removeFromSite).toHaveBeenCalledWith('p1', 'u1'));
    api.setHandlerChoice.mockResolvedValue(allocations());
    await waitFor(() => expect(screen.getByLabelText('Who picks the people')).toBeEnabled());
    fireEvent.change(screen.getByLabelText('Who picks the people'), { target: { value: 'admin' } });
    expect(api.setHandlerChoice).toHaveBeenCalledWith('v1', 'admin');
    await screen.findByText(/Only you pick people/);
  });

  it('offers a supervisor only the people they may add', async () => {
    api.listSiteAllocations.mockResolvedValue(allocations({ people: [{ ...PEOPLE[0], available: true }], mayAllocate: ['executive', 'vendor'] }));
    render(<SiteAllocations />);
    const pick = await screen.findByLabelText(/Person to add/);
    expect([...pick.options].map((o) => o.textContent)).toEqual(['Choose a person', 'Asha · Executive', 'Kabir · Site staff']);
    expect(screen.queryByRole('button', { name: /Take Meera off/ })).toBeNull();
    expect(screen.queryByLabelText('Who picks the people')).toBeNull();
  });
});

describe('the bell in the Matrix header', () => {
  const mine = [{ id: 'p1', caCode: 'CA-508', name: 'Indiranagar', city: 'Bengaluru', vendorName: 'Shreeji', missed: 2, updateDue: true },
    { id: 'p2', caCode: null, name: 'Koramangala', city: 'Bengaluru', vendorName: 'Acme', missed: 0, updateDue: false, updatedToday: true }];

  it('is not there for anyone without a vendor site', async () => {
    api.listMyVendorSites.mockResolvedValue({ items: [] });
    const { container } = render(<VendorSitesBell />);
    await waitFor(() => expect(api.listMyVendorSites).toHaveBeenCalled());
    expect(container).toBeEmptyDOMElement();
  });

  it('counts the updates due, says where to file them, and clears when the person comes back', async () => {
    api.listMyVendorSites.mockResolvedValue({ items: mine });
    render(<VendorSitesBell />);
    fireEvent.click(await screen.findByRole('button', { name: 'My vendor sites: 1 daily update due' }));
    expect(screen.getByText(/No update for 2 days/)).toBeInTheDocument();
    const link = screen.getByRole('link', { name: 'Open the vendor portal' });
    expect(link).toHaveAttribute('rel', expect.stringContaining('noopener'));
    api.listMyVendorSites.mockResolvedValue({ items: mine.map((s) => ({ ...s, updateDue: false, updatedToday: true })) });
    fireEvent.focus(window);
    expect(await screen.findByRole('button', { name: 'My vendor sites' })).toBeInTheDocument();
  });
});
