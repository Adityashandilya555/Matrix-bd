// skipcq: JS-0833
// Fit-out v2 in the portal: who files the daily update, who ticks which
// checklist items, and how late sites are flagged and filtered.
import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { MemoryRouter, Routes, Route } from 'react-router-dom';

const getVendorProject = vi.fn();
const listVendorUpdates = vi.fn();
const saveVendorBrandChecks = vi.fn();
vi.mock('../../../services/api/vendorPortalApi.js', () => ({
  getVendorProject: (...a) => getVendorProject(...a),
  listVendorUpdates: (...a) => listVendorUpdates(...a),
  saveVendorBrandChecks: (...a) => saveVendorBrandChecks(...a),
  acceptVendorPo: vi.fn(), saveVendorInitiation: vi.fn(), submitVendorUpdate: vi.fn(),
}));

const { default: VendorSite } = await import('../VendorSite.jsx');
const { attentionText, filterSites, SiteFilters } = await import('../FitoutParts.jsx');

const PROJECT = (audience) => ({
  id: 'p1', caCode: null, name: 'Indiranagar 12th Main', city: 'Bengaluru', brand: 'BTC', model: 'Kiosk',
  siteType: 'mall', duration: 70, status: 'active', scheduleStatus: 'late', day: 12, actualPct: 10, plannedPct: 20,
  slipDays: 3, budget: 4200000, poDate: '2026-12-01', startDate: '2026-12-02', targetDate: '2027-02-10',
  acceptedAt: '2026-12-01T10:00:00Z', updatesOpen: true, audience, canSubmitUpdate: audience === 'client',
  attention: true, flags: ['phase_delayed'], delayedPhases: [{ key: 'mob', name: 'Mobilisation', days: 8 }],
  phases: [{ phaseKey: 'mob', name: 'Mobilisation', startDay: 1, endDay: 4, weight: 5, plannedPct: 100, actualPct: 50, delayDays: 8 }],
  checklist: audience === 'client'
    ? [{ itemId: 'v1', kind: 'mobilisation_vendor', label: 'Hoarding up', checked: true },
       { itemId: 'b1', kind: 'mobilisation_brand', label: 'Mall NOC received', checked: false }]
    : [{ itemId: 'v1', kind: 'mobilisation_vendor', label: 'Hoarding up', checked: true }],
});

const renderSite = (tab = '') => render(
  <MemoryRouter initialEntries={[`/vendor/projects/p1${tab}`]}>
    <Routes><Route path="/vendor/projects/:projectId" element={<VendorSite />} /></Routes>
  </MemoryRouter>,
);

beforeEach(() => {
  getVendorProject.mockReset();
  listVendorUpdates.mockReset().mockResolvedValue({ entries: [], submittedDays: 0, expectedDays: 11 });
  saveVendorBrandChecks.mockReset().mockResolvedValue({});
});

describe('VendorSite by audience', () => {
  it('shows the budget, the late phase and no PO number', async () => {
    getVendorProject.mockResolvedValue(PROJECT('vendor'));
    renderSite();
    expect(await screen.findByText('Indiranagar 12th Main')).toBeInTheDocument();
    expect(screen.getByText('No CA code')).toBeInTheDocument();
    expect(screen.getByText('Approved budget')).toBeInTheDocument();
    expect(screen.getByText('8 days late')).toBeInTheDocument();
    expect(screen.queryByText('PO number')).toBeNull();
  });

  it('lets the vendor team read the log but not file the daily update', async () => {
    getVendorProject.mockResolvedValue(PROJECT('vendor'));
    renderSite('?tab=update');
    expect(await screen.findByText(/client's site team files the daily update/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Submit daily update/ })).toBeNull();
    expect(await screen.findByText('Update log')).toBeInTheDocument();
  });

  it('lets Blue Tokai staff file the daily update', async () => {
    getVendorProject.mockResolvedValue(PROJECT('client'));
    renderSite('?tab=update');
    expect(await screen.findByRole('button', { name: /Submit daily update/ })).toBeInTheDocument();
  });

  it('vendor sees only vendor items; Blue Tokai staff tick their own items only', async () => {
    getVendorProject.mockResolvedValue(PROJECT('vendor'));
    const { unmount } = renderSite('?tab=init');
    expect(await screen.findByText('Hoarding up')).toBeInTheDocument();
    expect(screen.queryByText('Mall NOC received')).toBeNull();
    unmount();

    getVendorProject.mockResolvedValue(PROJECT('client'));
    renderSite('?tab=init');
    const brand = await screen.findByRole('checkbox', { name: 'Mall NOC received' });
    expect(screen.getByRole('checkbox', { name: 'Hoarding up' })).toBeDisabled();
    expect(screen.queryByRole('button', { name: 'Accept site' })).toBeNull();
    fireEvent.click(brand);
    fireEvent.click(screen.getByRole('button', { name: 'Save checklist' }));
    expect(saveVendorBrandChecks).toHaveBeenCalledWith('p1', { b1: true });
  });
});

describe('attention and filters', () => {
  const rows = [
    { id: 'a', siteType: 'mall', attention: true, flags: ['update_missing'], missed: 2, delayedPhases: [] },
    { id: 'b', siteType: 'non_mall', attention: false, flags: [], delayedPhases: [] },
  ];
  it('explains why a site is highlighted', () => {
    expect(attentionText(rows[0])).toBe('no daily update for 2 days');
    expect(attentionText(rows[1])).toBeNull();
  });
  it('filters by site type and attention', () => {
    expect(filterSites(rows, 'non_mall', false).map((r) => r.id)).toEqual(['b']);
    expect(filterSites(rows, 'all', true).map((r) => r.id)).toEqual(['a']);
    const onType = vi.fn();
    render(<SiteFilters rows={rows} type="all" onType={onType} attention={false} onAttention={vi.fn()} />);
    fireEvent.click(screen.getByRole('button', { name: 'Mall · 1' }));
    expect(onType).toHaveBeenCalledWith('mall');
  });
});
