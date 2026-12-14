// skipcq: JS-0833
// The vendor portal opens only for a vendor token, loads the company and its
// sites from the API, and shows the owner-only Team page only to owners.
import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, act, fireEvent } from '@testing-library/react';
import { MemoryRouter, Routes, Route } from 'react-router-dom';
import { setAuthToken, clearAuthToken } from '../../../services/api/authToken.js';

const getVendorMe = vi.fn();
const getVendorHome = vi.fn();
vi.mock('../../../services/api/vendorPortalApi.js', () => ({
  getVendorMe: (...a) => getVendorMe(...a),
  getVendorHome: (...a) => getVendorHome(...a),
  getVendorProject: vi.fn(), listVendorUpdates: vi.fn(), acceptVendorPo: vi.fn(),
  saveVendorInitiation: vi.fn(), submitVendorUpdate: vi.fn(), getVendorStaff: vi.fn(),
  rotateVendorStaffCode: vi.fn(), decideVendorStaff: vi.fn(), saveVendorStaffSites: vi.fn(),
}));
vi.mock('../../../services/api/supabaseAuth.js', () => ({ signOut: vi.fn() }));

const { default: VendorPortalPage } = await import('../VendorPortalPage.jsx');
const vendorApi = await import('../../../services/api/vendorPortalApi.js');

const token = (role) => `x.${btoa(JSON.stringify({ app_metadata: { role } }))}.y`;
const ME = (vendorRole) => ({
  user: { id: 'u1', email: 'owner@shreeji.example', name: 'Mr. Mehta', vendorRole },
  vendor: { id: 'v1', name: 'Shreeji Interiors', status: 'active' },
  brand: { tenantName: 'Blue Tokai', portalTitle: 'Blue Tokai Fit-Out Portal', accentColor: '#1D3F8C', welcomeText: 'Post by 7 pm.' },
});
const HOME = {
  kpis: { activeSites: 1, updatesDue: 1, posToAccept: 0, lateSites: 0 },
  alerts: [],
  projects: [{ id: 'p1', caCode: 'CA-2187', name: 'Koramangala 5th Block', city: 'Bengaluru', brand: 'Blue Tokai',
    siteType: 'non_mall', poNumber: 'PO/2187/26', poValue: 3850000, status: 'active', scheduleStatus: 'ontrack',
    day: 28, duration: 45, actualPct: 62, plannedPct: 61, slipDays: 0, targetDate: '2026-11-20' }],
};

const renderAt = (path = '/vendor') => render(
  <MemoryRouter initialEntries={[path]}>
    <Routes>
      <Route path="/vendor/*" element={<VendorPortalPage />} />
      <Route path="/welcome" element={<div>WELCOME</div>} />
    </Routes>
  </MemoryRouter>,
);

beforeEach(() => {
  clearAuthToken();
  getVendorMe.mockReset();
  getVendorHome.mockReset().mockResolvedValue(HOME);
});

describe('VendorPortalPage', () => {
  it('sends anyone without a vendor token to the welcome page', () => {
    act(() => setAuthToken(token('supervisor')));
    renderAt();
    expect(screen.getByText('WELCOME')).toBeInTheDocument();
    expect(getVendorMe).not.toHaveBeenCalled();
  });

  it('opens the portal for a vendor owner, with branding, sites and the Team link', async () => {
    getVendorMe.mockResolvedValue(ME('owner'));
    act(() => setAuthToken(token('vendor')));
    renderAt();
    expect(await screen.findByText('Blue Tokai Fit-Out Portal')).toBeInTheDocument();
    expect(await screen.findByText('Koramangala 5th Block')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Team' })).toBeInTheDocument();
    expect(screen.getByText('Post by 7 pm.')).toBeInTheDocument();
  });

  it('hides the Team page from site staff and redirects its URL home', async () => {
    getVendorMe.mockResolvedValue(ME('site_supervisor'));
    act(() => setAuthToken(token('vendor')));
    renderAt('/vendor/staff');
    expect(await screen.findByText('Koramangala 5th Block')).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Team' })).toBeNull();
  });

  it('shows Blue Tokai staff every site of theirs, with the vendor each belongs to', async () => {
    getVendorMe.mockResolvedValue({ ...ME('client_staff'), vendor: null });
    getVendorHome.mockResolvedValue({ ...HOME, projects: [{ ...HOME.projects[0], vendorName: 'Shreeji' }, { ...HOME.projects[0], id: 'p2', name: 'Indiranagar', vendorName: 'Acme' }] });
    act(() => setAuthToken(token('vendor')));
    renderAt();
    expect(await screen.findByRole('heading', { name: 'My vendor sites' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Koramangala.*Shreeji/ })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Indiranagar.*Acme/ })).toBeInTheDocument();
  });

  it('lets the owner choose which sites a staff member sees', async () => {
    getVendorMe.mockResolvedValue(ME('owner'));
    vendorApi.getVendorStaff.mockResolvedValue({
      sites: [{ id: 'p1', caCode: 'CA-1', name: 'Koramangala', city: 'Bengaluru' }, { id: 'p2', caCode: 'CA-2', name: 'Indiranagar', city: 'Bengaluru' }],
      staff: [{ id: 'o1', name: 'Mehta', email: 'o@s.example', vendorRole: 'owner', siteIds: [] }, { id: 's1', name: 'Ravi', email: 'r@s.example', vendorRole: 'site_supervisor', siteIds: ['p1'] }],
      clientTeam: [{ id: 'c1', name: 'Asha', email: 'a@b.example', siteIds: ['p2'] }], pending: [], staffCode: 'SHR-1111', canApprove: true,
    });
    vendorApi.saveVendorStaffSites.mockResolvedValue({});
    act(() => setAuthToken(token('vendor')));
    renderAt('/vendor/staff');
    fireEvent.click(await screen.findByRole('checkbox', { name: /Indiranagar/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Save sites' }));
    expect(vendorApi.saveVendorStaffSites).toHaveBeenCalledWith('s1', ['p1', 'p2']);
    expect(await screen.findByText('Sites saved for Ravi.')).toBeInTheDocument();
  });

  // index.html locks the page to the viewport, so .vp-root is the scroll pane;
  // it stays mounted across routes, so each new page must start at the top.
  it('scrolls its own pane and opens each page at the top', async () => {
    getVendorMe.mockResolvedValue(ME('owner'));
    vendorApi.getVendorProject.mockReturnValue(new Promise(() => {}));  // site page stays loading
    act(() => setAuthToken(token('vendor')));
    const { container } = renderAt();
    const card = await screen.findByRole('button', { name: /Koramangala 5th Block/ });
    const pane = container.querySelector('.vp-root');
    Object.defineProperty(pane, 'scrollTop', { value: 480, writable: true });
    await act(async () => { card.click(); });
    expect(vendorApi.getVendorProject).toHaveBeenCalledWith('p1');
    expect(pane.scrollTop).toBe(0);
  });

  it('shows a retry when the account cannot be loaded', async () => {
    getVendorMe.mockRejectedValue({ detail: 'Your vendor account is suspended.' });
    act(() => setAuthToken(token('vendor')));
    renderAt();
    expect(await screen.findByText('Your vendor account is suspended.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /try again/i })).toBeInTheDocument();
  });
});
