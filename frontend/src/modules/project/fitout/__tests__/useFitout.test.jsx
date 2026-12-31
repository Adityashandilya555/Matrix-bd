// Saving on the real backend: nothing looks saved before the server answers, a refusal
// is said and keeps what was typed, and pressing twice sends it once.
import React from 'react';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, expect, it, vi } from 'vitest';
import { DEFAULTS } from '../template.js';

const api = vi.hoisted(() => ({ loadFitout: vi.fn(), stepOnSite: vi.fn(), saveFitoutTemplate: vi.fn() }));
vi.mock('../../../../services/api/vendorFitoutApi.js', () => api);
vi.mock('../../../../state/SessionContext.jsx', () => ({ useSession: () => ({ role: 'supervisor', user: { name: 'Neha' } }) }));
const { default: FitoutTab } = await import('../FitoutTab.jsx');

const SITE = {
  id: 'one', caCode: 'T-1', name: 'Test Road', city: 'Pune', siteType: 'mall', brand: 'BTC', budget: 1000000, gfcOn: '2026-01-01', startDate: '2026-01-05', startStatus: 'approved',
  po: { id: 'p', number: 'T-1/1', status: 'pending', issuedOn: '2026-01-02', issuedBy: 'Kabir', template: 1 }, sentBack: null, executiveId: 'k', executive: 'Kabir',
  vendorIds: { 1: 'v', 2: 'v', 3: 'v', 4: 'v', 5: 'v' }, signoff: {}, payments: {}, checks: {}, notices: [], reports: [], log: [],
};
const DATA = { me: { id: 'n', name: 'Neha' }, today: '2026-01-06', earlier: { count: 0, waiting: 0 }, sites: [SITE], vendors: [{ id: 'v', name: 'Alpha', removed: false }], executives: [{ id: 'k', name: 'Kabir' }], templates: [{ ...DEFAULTS, version: 1 }] };
const open = () => render(<MemoryRouter initialEntries={['/?fitout=one']}><FitoutTab /></MemoryRouter>);

beforeEach(() => { Object.values(api).forEach((f) => f.mockReset()); api.loadFitout.mockResolvedValue(DATA); });

it('says that it could not load, and loads again when asked', async () => {
  api.loadFitout.mockRejectedValueOnce({ detail: 'The connection failed.' });
  open();
  expect(await screen.findByText(/The connection failed/)).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: /again/i }));
  expect(await screen.findByRole('button', { name: /^Approve PO/ })).toBeInTheDocument();
});

it('shows an approval only once the server has it, and sends it once', async () => {
  let answer;
  api.stepOnSite.mockReturnValue(new Promise((done) => { answer = done; }));
  open();
  const approve = await screen.findByRole('button', { name: /^Approve PO/ });
  fireEvent.click(approve); fireEvent.click(approve);
  await waitFor(() => expect(api.stepOnSite).toHaveBeenCalledWith('one', 'approvePo', expect.anything()));
  expect(screen.queryByText(/^PO approved/)).toBeNull();
  await act(async () => answer({ text: 'PO approved.', site: { ...SITE, po: { ...SITE.po, status: 'active', approvedOn: '2026-01-06', approvedBy: 'Neha' } } }));
  expect(await screen.findByText(/^PO approved/)).toBeInTheDocument();
  expect(api.stepOnSite).toHaveBeenCalledTimes(1);
});

it('keeps the form and says why when the server refuses', async () => {
  api.stepOnSite.mockRejectedValue({ detail: 'Someone else approved this PO.' });
  open();
  fireEvent.click(await screen.findByRole('button', { name: /^Send back: PO/ }));
  fireEvent.change(screen.getByLabelText('Reason'), { target: { value: 'Get a second quote' } });
  fireEvent.click(screen.getByRole('button', { name: 'Send back', exact: true }));
  expect(await screen.findByText('Someone else approved this PO.')).toBeInTheDocument();
  expect(screen.getByLabelText('Reason')).toHaveValue('Get a second quote');
  expect(api.loadFitout).toHaveBeenCalledTimes(2); // to show what the other person did
});
