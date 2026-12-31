// skipcq: JS-0833
// The vendor platform from before the fit-out template, on the Blue Tokai side: the
// list surviving a slow response, and forms that keep their input when saving fails.
import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { act, render, screen, fireEvent, waitFor, within } from '@testing-library/react';

const api = vi.hoisted(() => Object.fromEntries([
  'changeVendorStartDate', 'createVendor', 'createVendorProject', 'decideVendorPending', 'getVendorChecklists',
  'getVendorPhases', 'getVendorProjectAdmin', 'getVendorSettings', 'inviteVendorOwner', 'listSiteOptions',
  'listVendorPending', 'listVendorProjects', 'listVendors', 'rotateVendorCode', 'saveVendorChecklists',
  'saveVendorPhases', 'updateVendor', 'updateVendorSettings', 'uploadVendorLogo',
  'listSiteAllocations', 'allocateToSite', 'removeFromSite', 'setHandlerChoice', 'listMyVendorSites',
  'approvePo', 'closePo', 'changePoVendor',
].map((name) => [name, vi.fn()])));
vi.mock('../../../services/api/vendorAdminApi.js', () => api);
// The vendor list with its codes is part of this page only while vendors can sign in.
const login = vi.hoisted(() => ({ visible: true }));
vi.mock('../../../router/routes.js', async (original) => Object.defineProperty({ ...(await original()) }, 'VENDOR_LOGIN_VISIBLE', { get: () => login.visible, enumerable: true }));
vi.mock('../../../state/SessionContext.jsx', () => ({ useSession: () => ({ role: 'supervisor' }) }));

const { default: FitoutBoard } = await import('../FitoutBoard.jsx');
const { default: SiteAllocations } = await import('../SiteAllocations.jsx');
const { default: VendorSitesBell } = await import('../../shared/chrome/VendorSitesBell.jsx');
const { default: VendorsTab } = await import('../../business-admin/vendors/VendorsTab.jsx');

const project = (name) => ({ id: name, name, siteType: 'mall', scheduleStatus: 'ontrack', day: 1, duration: 70, actualPct: 0, plannedPct: 0 });

beforeEach(() => {
  login.visible = true;
  Object.values(api).forEach((f) => f.mockReset());
  api.listVendors.mockResolvedValue({ vendors: [{ id: 'v1', name: 'Shreeji', status: 'active' }] });
  api.listVendorProjects.mockResolvedValue({ projects: [] });
  api.listSiteAllocations.mockResolvedValue({ people: [], vendors: [] });
  api.listVendorPending.mockResolvedValue({ pending: [], pos: [] });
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
  expect(name).toBeRequired();
  expect(screen.getByLabelText('PAN')).toBeRequired();
  expect(screen.getByLabelText('Legal name (optional)')).not.toBeRequired();
  expect(screen.getByLabelText('PAN')).toHaveAttribute('maxlength', '20');
  for (const [label, value] of Object.entries({ 'Company name': 'Acme Interiors', 'Vendor code': 'V/1', Zone: 'West', GSTIN: '27AAAAA0001A1Z5', PAN: 'AAAAA0001A',
    'Contact person': 'Asha', 'Contact phone': '98000 00000', 'Contact email': 'asha@x.example', 'Registered address': '1 Main Road' })) {
    fireEvent.change(screen.getByLabelText(label), { target: { value } });
  }
  api.createVendor.mockRejectedValueOnce(new Error('Server is down'));
  fireEvent.click(screen.getByRole('button', { name: 'Add vendor' }));
  expect(await screen.findByText('Server is down')).toBeInTheDocument();
  expect(name).toHaveValue('Acme Interiors');
  api.createVendor.mockResolvedValueOnce({});
  await waitFor(() => expect(screen.getByRole('button', { name: 'Add vendor' })).toBeEnabled());
  fireEvent.click(screen.getByRole('button', { name: 'Add vendor' }));
  await waitFor(() => expect(name).toHaveValue(''));
});

it('finds a vendor by name, GSTIN or team code', async () => {
  api.listVendors.mockResolvedValue({ vendors: [
    { id: 'v1', name: 'Shreeji', gstin: '27AAAAA0002B1Z5', staffCode: 'SHR-4827', status: 'active' },
    { id: 'v2', name: 'Northline', legalName: null, gstin: null, status: 'active' }] });
  render(<VendorsTab />);
  const search = await screen.findByLabelText('Find a vendor');
  const names = () => ['Shreeji', 'Northline'].filter((n) => screen.queryByText(n));
  const find = (value) => { fireEvent.change(search, { target: { value } }); return names(); };
  expect(names()).toEqual(['Shreeji', 'Northline']);
  expect(find(' northl ')).toEqual(['Northline']);
  expect(find('27aaaaa')).toEqual(['Shreeji']);
  expect(find('shr-48')).toEqual(['Shreeji']);
  expect(find('nobody')).toEqual([]);
  expect(screen.getByText('No vendor matches')).toBeInTheDocument();
  expect(find('')).toEqual(['Shreeji', 'Northline']);
});

it("opens a vendor's details in a popup and closes it", async () => {
  api.listVendors.mockResolvedValue({ vendors: [
    { id: 'v1', name: 'Shreeji', status: 'active', userCount: 2, clientCount: 0, pendingCount: 1, projectCount: 3, vendorCode: 'V/7', zone: 'North',
      contactName: 'Asha', contactPhone: '98000 00000', contactEmail: 'asha@x.example', gstin: '07AAAAA0000A1Z5', pan: 'AAAAA0000A', address: '1 Main Road' },
    { id: 'v2', name: 'Northline', status: 'active' }] });
  render(<VendorsTab />);
  const details = await screen.findByRole('button', { name: 'Details of Shreeji' });
  expect(screen.queryByText('07AAAAA0000A1Z5')).toBeNull();                           // not on the card any more
  fireEvent.click(details);
  const popup = screen.getByRole('dialog', { name: 'Shreeji' });
  ['V/7', 'North', 'Asha', '07AAAAA0000A1Z5', 'AAAAA0000A', '1 Main Road'].forEach((x) => expect(within(popup).getByText(x)).toBeInTheDocument());
  expect(within(popup).getByRole('link', { name: '98000 00000' })).toHaveAttribute('href', 'tel:9800000000');
  expect(within(popup).getByRole('link', { name: 'asha@x.example' })).toHaveAttribute('href', 'mailto:asha@x.example');
  expect([...popup.querySelectorAll('.vp-tile')].map((t) => t.textContent)).toEqual(['2Vendor users', '0Blue Tokai staff', '1Waiting to join', '3Sites']);
  fireEvent.click(within(popup).getByRole('button', { name: 'Close' }));
  expect(screen.queryByRole('dialog')).toBeNull();
});

describe('the fit-out board', () => {
  const row = (over) => ({ ...project('Indiranagar'), id: 'p1', siteId: 's1', caCode: 'CA-508', vendorId: 'v1', vendorName: 'Shreeji', status: 'active', people: [], ...over });
  const WAITING = row({ status: 'pending', scheduleStatus: 'approval', requestedBy: 'Meera', requestedAt: '2026-12-14T09:00:00Z' });
  const names = () => screen.getAllByRole('article').map((a) => within(a).getByRole('heading').textContent);

  it('filters by what each site needs and finds one by CA code, city or vendor', async () => {
    api.listVendorProjects.mockResolvedValue({ projects: [
      row({ id: 'a', siteId: 'a', name: 'Staffed', caCode: 'CA-1', people: [{ id: 'u1', name: 'Asha' }] }),
      row({ id: 'b', siteId: 'b', name: 'Unstaffed', caCode: 'CA-2', city: 'Delhi' }),
      row({ id: 'c', siteId: 'c', name: 'New one', caCode: 'CA-3', status: 'pending', scheduleStatus: 'approval' }),
      row({ id: 'd', siteId: 'd', name: 'Sent back', caCode: 'CA-4', status: 'cancelled', scheduleStatus: 'sent_back', closedNote: 'Use Acme' }),
      row({ id: 'e', siteId: 'f', name: 'Old round', caCode: 'CA-6', status: 'cancelled', scheduleStatus: 'sent_back', requestedAt: '2026-12-01T09:00:00Z' }),
      row({ id: 'f', siteId: 'f', name: 'Ended', caCode: 'CA-6', status: 'cancelled', scheduleStatus: 'cancelled', requestedAt: '2026-12-02T09:00:00Z' }),
    ] });
    render(<FitoutBoard />);
    await screen.findByText('Staffed');
    expect(names()).toEqual(['New one', 'Staffed', 'Unstaffed', 'Sent back']);       // waiting first; what ended is under Closed
    expect(screen.getByText('Use Acme')).toBeInTheDocument();
    const press = (name) => fireEvent.click(screen.getByRole('button', { name }));
    press('Needs allocation · 1'); expect(names()).toEqual(['Unstaffed']);
    press('Waiting for approval · 1'); expect(names()).toEqual(['New one']);
    press('Closed · 2'); expect(names()).toEqual(['Old round', 'Ended']);
    press('Closed · 2');
    fireEvent.change(screen.getByLabelText('Find a vendor site'), { target: { value: 'delhi' } });
    expect(names()).toEqual(['Unstaffed']);
    expect(screen.queryByRole('button', { name: 'Allocation' })).toBeNull();          // an executive only looks
  });

  it('opens Allocation only from its button, for every site or for one', async () => {
    api.listVendorProjects.mockResolvedValue({ projects: [row()] });
    render(<FitoutBoard canEdit />);
    const all = await screen.findByRole('button', { name: 'Allocation' });
    expect(api.listSiteAllocations).not.toHaveBeenCalled();
    fireEvent.click(all);
    const dialog = screen.getByRole('dialog', { name: 'Allocation' });
    await within(dialog).findByText('No vendor companies yet.');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Close' }));
    await waitFor(() => expect(api.listVendorProjects).toHaveBeenCalledTimes(2));     // the cards show who was added
    fireEvent.click(screen.getByRole('button', { name: 'Allocate people to CA-508 Indiranagar' }));
    expect(screen.getByRole('dialog', { name: 'Allocation · CA-508 Indiranagar' })).toBeInTheDocument();
    await screen.findByText('This site is no longer open.');
  });

  it('lets the business admin approve, change the vendor and roll back from the site page', async () => {
    const onDecided = vi.fn();
    api.listVendorProjects.mockResolvedValue({ projects: [WAITING] });
    api.getVendorProjectAdmin.mockResolvedValue(WAITING);
    render(<FitoutBoard isAdmin onDecided={onDecided} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Indiranagar' }));
    expect(await screen.findByText(/Shreeji does not see this site yet/)).toBeInTheDocument();
    api.approvePo.mockResolvedValue(row());
    api.getVendorProjectAdmin.mockResolvedValue(row());
    fireEvent.click(screen.getByRole('button', { name: 'Approve the PO for CA-508 Indiranagar' }));
    expect(await screen.findByText(/approved. Shreeji sees it/)).toBeInTheDocument();
    expect(onDecided).toHaveBeenCalledTimes(1);

    api.listVendors.mockResolvedValue({ vendors: [{ id: 'v1', name: 'Shreeji', status: 'active' }, { id: 'v2', name: 'Acme', status: 'active' }, { id: 'v3', name: 'Gone', status: 'suspended' }] });
    fireEvent.click(await screen.findByRole('button', { name: 'Change vendor' }));
    const change = screen.getByRole('dialog');
    await within(change).findByRole('option', { name: 'Acme' });
    const pick = within(change).getByLabelText('New vendor');
    expect([...pick.options].map((o) => o.textContent)).toEqual(['Choose a vendor…', 'Acme']);
    fireEvent.change(pick, { target: { value: 'v2' } });
    fireEvent.change(within(change).getByLabelText('Their start date'), { target: { value: '2026-12-20' } });
    const moved = row({ id: 'p2', vendorId: 'v2', vendorName: 'Acme' });
    api.changePoVendor.mockResolvedValue(moved);
    api.getVendorProjectAdmin.mockResolvedValue(moved);
    fireEvent.click(within(change).getByRole('button', { name: 'Change vendor' }));
    expect(await screen.findByText('CA-508 Indiranagar moved from Shreeji to Acme.')).toBeInTheDocument();
    expect(api.changePoVendor).toHaveBeenCalledWith('p1', { vendorId: 'v2', startDate: '2026-12-20', reason: '' });
    await waitFor(() => expect(api.getVendorProjectAdmin).toHaveBeenLastCalledWith('p2'));      // now on the new PO

    fireEvent.click(await screen.findByRole('button', { name: 'Roll back PO' }));
    const undo = screen.getByRole('dialog');
    const go = within(undo).getByRole('button', { name: 'Roll back PO' });
    expect(go).toBeDisabled();
    fireEvent.change(within(undo).getByLabelText('Reason'), { target: { value: 'Lease fell through' } });
    api.closePo.mockRejectedValueOnce(new Error('This site is no longer open.'));
    fireEvent.click(go);
    expect(await within(undo).findByText('This site is no longer open.')).toBeInTheDocument();
    expect(within(undo).getByLabelText('Reason')).toHaveValue('Lease fell through');
    api.closePo.mockResolvedValue(row({ id: 'p2', status: 'cancelled' }));
    fireEvent.click(go);
    expect(await screen.findByText(/PO for CA-508 Indiranagar rolled back/)).toBeInTheDocument();
    expect(api.closePo).toHaveBeenLastCalledWith('p2', 'Lease fell through');
    expect(screen.getByLabelText('Find a vendor site')).toBeInTheDocument();          // back on the list
  });

  it('gives Project the state of a waiting PO, not the decision', async () => {
    api.listVendorProjects.mockResolvedValue({ projects: [WAITING] });
    api.getVendorProjectAdmin.mockResolvedValue(WAITING);
    render(<FitoutBoard canEdit />);
    fireEvent.click(await screen.findByRole('button', { name: 'Indiranagar' }));
    expect(await screen.findByText(/Asked for by Meera/)).toBeInTheDocument();
    for (const name of [/Approve/, 'Change vendor', 'Send back']) expect(screen.queryByRole('button', { name })).toBeNull();
  });

  it('lets the project supervisor delete a PO from before the template, and nothing else', async () => {
    const onDecided = vi.fn();
    api.listVendorProjects.mockResolvedValue({ projects: [row()] });
    api.getVendorProjectAdmin.mockResolvedValue(row());
    render(<FitoutBoard canEdit onDecided={onDecided} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Indiranagar' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Delete PO' }));
    expect(screen.queryByRole('button', { name: 'Change vendor' })).toBeNull();
    const ask = within(screen.getByRole('dialog', { name: 'Delete the PO for CA-508 Indiranagar?' }));
    fireEvent.change(ask.getByLabelText('Reason'), { target: { value: 'Issue it on the template' } });
    api.closePo.mockResolvedValue(row({ status: 'cancelled' }));
    fireEvent.click(ask.getByRole('button', { name: 'Delete PO' }));
    expect(await screen.findByText(/PO for CA-508 Indiranagar deleted/)).toBeInTheDocument();
    expect(api.closePo).toHaveBeenLastCalledWith('p1', 'Issue it on the template');
    expect(onDecided).toHaveBeenCalledTimes(1);
  });
});

it('lists POs and joining people together in Approvals, tagged and counted', async () => {
  const onDecided = vi.fn();
  api.listVendorPending.mockResolvedValue({
    pending: [{ id: 'j1', email: 'ravi@x.example', vendorName: 'Shreeji', vendorRole: 'owner', approver: 'admin', createdAt: '2026-12-14T08:00:00Z' },
      { id: 'j2', email: 'dev@x.example', vendorName: 'Shreeji', vendorRole: 'site_supervisor', approver: 'owner', createdAt: '2026-12-14T07:00:00Z' }],
    pos: [{ id: 'p1', status: 'pending', caCode: 'CA-508', name: 'Indiranagar', siteType: 'mall', vendorId: 'v1', vendorName: 'Shreeji', startDate: '2026-12-20', requestedBy: 'Meera', requestedAt: '2026-12-14T09:00:00Z' }],
  });
  render(<VendorsTab onDecided={onDecided} />);
  const tab = await screen.findByRole('tab', { name: 'Approvals 2' });                 // the owner decides about dev
  fireEvent.click(tab);
  const titles = () => [...document.querySelectorAll('.vp-wait')].map((x) => [x.querySelector('.vp-tag').textContent, x.querySelector('.vp-wait-title').textContent]);
  expect(titles()).toEqual([['Joining', 'ravi@x.example'], ['PO approval', 'Indiranagar'], ['Joining', 'dev@x.example']]);
  expect(screen.getByText('The vendor owner decides')).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'PO approvals · 1' }));
  expect(titles()).toEqual([['PO approval', 'Indiranagar']]);
  api.closePo.mockResolvedValue({ id: 'p1', status: 'cancelled' });
  api.listVendorPending.mockResolvedValue({ pending: [], pos: [] });
  fireEvent.click(screen.getByRole('button', { name: 'Send back' }));
  fireEvent.change(screen.getByLabelText('Reason'), { target: { value: 'Use Acme' } });
  fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Send back' }));
  expect(await screen.findByText('CA-508 Indiranagar sent back to Project.')).toBeInTheDocument();
  expect(onDecided).toHaveBeenCalled();
  await screen.findByText('Nothing is waiting');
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

  it('says where each site stands without asking anyone to file, and refreshes when the person comes back', async () => {
    login.visible = false;
    api.listMyVendorSites.mockResolvedValue({ items: mine });
    render(<VendorSitesBell />);
    fireEvent.click(await screen.findByRole('button', { name: 'My vendor sites' }));
    expect(screen.getByText('No update for 2 days')).toBeInTheDocument();
    expect(screen.queryByText(/file/i)).toBeNull();
    // The vendor login is hidden (VENDOR_LOGIN_VISIBLE), so nothing leads there.
    expect(screen.queryByRole('link')).toBeNull();
    api.listMyVendorSites.mockResolvedValue({ items: mine.map((s) => ({ ...s, missed: 0, updateDue: false, updatedToday: true })) });
    fireEvent.focus(window);
    await waitFor(() => expect(screen.getAllByText("Today's update is in")).toHaveLength(2));
  });
});
