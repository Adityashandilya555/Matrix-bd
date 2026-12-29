// skipcq: JS-0833
// Fit-out v2 in the portal: view only for everyone, who sees which checklist
// items and reports, and how late sites are flagged and filtered.
import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { MemoryRouter, Routes, Route } from 'react-router-dom';

const getVendorProject = vi.fn();
const listVendorUpdates = vi.fn();
vi.mock('../../../services/api/vendorPortalApi.js', () => ({
  getVendorProject: (...a) => getVendorProject(...a),
  listVendorUpdates: (...a) => listVendorUpdates(...a),
}));

const { default: VendorSite } = await import('../VendorSite.jsx');
const { attentionText, ofType, SiteFilters } = await import('../FitoutParts.jsx');

const PROJECT = (audience) => ({
  id: 'p1', caCode: null, name: 'Indiranagar 12th Main', city: 'Bengaluru', brand: 'BTC', model: 'Kiosk',
  siteType: 'mall', duration: 70, status: 'active', scheduleStatus: 'late', day: 12, actualPct: 10, plannedPct: 20,
  slipDays: 3, budget: 4200000, poDate: '2026-12-01', startDate: '2026-12-02', targetDate: '2027-02-10',
  acceptedAt: '2026-12-01T10:00:00Z', updatesOpen: true, audience, vendorName: 'SM Infra',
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

  // Not accepted and not filled in is the state that used to offer the most to enter.
  it.each(['vendor', 'client'])('gives the %s side nothing to enter on any tab', async (audience) => {
    getVendorProject.mockResolvedValue({ ...PROJECT(audience), acceptedAt: null });
    for (const [tab, seen] of [['', 'Key dates'], ['?tab=init', '1 · Site acceptance'], ['?tab=update', 'Update log']]) {
      const { container, unmount } = renderSite(tab);
      expect(await screen.findByText(seen)).toBeInTheDocument();
      expect(container.querySelectorAll('input:not([disabled]), textarea, select, form')).toHaveLength(0);
      expect(screen.queryByRole('button', { name: /accept|save|submit|update/i })).toBeNull();
      unmount();
    }
  });

  it('shows both sides\' reports for a day and marks the one that counts', async () => {
    getVendorProject.mockResolvedValue(PROJECT('vendor'));
    const report = (side, pct, note) => ({
      side, actualPct: pct, plannedPct: 20, note, manpower: 10, supervisorOnSite: true, ppeOk: true,
      submittedAt: '2026-12-13T11:00:00Z', submittedLate: false, submittedByName: side === 'client' ? 'Asha' : 'Ravi',
    });
    listVendorUpdates.mockResolvedValue({
      submittedDays: 1, expectedDays: 11,
      entries: [{ reportDate: '2026-12-13', dayNo: 12, missed: false, countedSide: 'client', actualPct: 40,
        reports: [report('client', 40, 'Site team: flooring half done'), report('vendor', 80, 'Vendor: flooring nearly done')] }],
    });
    renderSite('?tab=update');
    expect(await screen.findByText('Site team: flooring half done')).toBeInTheDocument();
    expect(screen.getByText('Vendor: flooring nearly done')).toBeInTheDocument();
    expect(screen.getByText('Blue Tokai site team')).toBeInTheDocument();
    expect(screen.getAllByText('SM Infra').length).toBeGreaterThan(0);
    expect(screen.getByText('Counts')).toBeInTheDocument();
  });

  it('shows each side only the checklist items meant for it', async () => {
    getVendorProject.mockResolvedValue(PROJECT('vendor'));
    const { unmount } = renderSite('?tab=init');
    expect(await screen.findByText('Hoarding up')).toBeInTheDocument();
    expect(screen.queryByText('Mall NOC received')).toBeNull();
    unmount();

    getVendorProject.mockResolvedValue(PROJECT('client'));
    renderSite('?tab=init');
    expect(await screen.findByRole('checkbox', { name: 'Mall NOC received' })).toBeDisabled();
    expect(screen.getByRole('checkbox', { name: 'Hoarding up' })).toBeDisabled();
  });
});

describe('Initiation details', () => {
  const FILLED = { supervisorName: 'Dev', supervisorPhone: '98450', crewSize: 12, deliveryPlan: 'Lot 1 Monday', initiationLocked: true };
  const HISTORY = [
    { at: '2026-12-14T09:00:00Z', by: 'Asha', field: 'crew_size', label: 'Crew size', from: '10', to: '12' },
    { at: '2026-12-14T09:00:00Z', by: 'Asha', field: 'check:v1', label: 'Hoarding up', from: 'Not ticked', to: 'Ticked' },
    { at: '2026-12-13T09:00:00Z', by: 'Ravi', field: 'delivery_plan', label: 'Material delivery plan', from: null, to: 'Lot 1 Monday' },
  ];

  it('shows the values and the history, with nothing to edit', async () => {
    getVendorProject.mockResolvedValue({ ...PROJECT('vendor'), ...FILLED, initiationHistory: HISTORY });
    renderSite('?tab=init');
    expect(await screen.findByText('Dev')).toBeInTheDocument();
    expect(screen.queryByRole('textbox')).toBeNull();
    expect(screen.getByRole('checkbox', { name: 'Hoarding up' })).toBeDisabled();
    expect(screen.queryByRole('button', { name: /Save/ })).toBeNull();
    expect(screen.getAllByText('Asha')).toHaveLength(1);           // one save, two changes
    expect(screen.getByText('Ravi')).toBeInTheDocument();
  });

  it('highlights the tab from a change until it is opened', async () => {
    const kept = new Map();                                        // some Node versions give jsdom no localStorage
    vi.stubGlobal('localStorage', { getItem: (k) => kept.get(k) ?? null, setItem: (k, v) => kept.set(k, v) });
    getVendorProject.mockResolvedValue({ ...PROJECT('vendor'), ...FILLED, initiationHistory: HISTORY });
    const { unmount } = renderSite();
    fireEvent.click(await screen.findByRole('tab', { name: 'Initiation Changed' }));
    fireEvent.click(screen.getByRole('tab', { name: 'Overview' }));
    expect(screen.getByRole('tab', { name: 'Initiation' })).toBeInTheDocument();
    unmount();
    const { unmount: again } = renderSite();
    expect(await screen.findByRole('tab', { name: 'Initiation' })).toBeInTheDocument();
    again();
    getVendorProject.mockResolvedValue({ ...PROJECT('vendor'), ...FILLED, initiationHistory: [{ ...HISTORY[0], at: '2026-12-14T11:00:00Z' }, ...HISTORY] });
    renderSite();
    expect(await screen.findByRole('tab', { name: 'Initiation Changed' })).toBeInTheDocument();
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
    expect(ofType(rows, 'non_mall').map((r) => r.id)).toEqual(['b']);
    const onType = vi.fn();
    const onShow = vi.fn();
    const states = [{ key: 'attention', label: 'Needs attention', rows: [rows[0]] }];
    const { rerender } = render(<SiteFilters rows={rows} type="all" onType={onType} states={states} show={null} onShow={onShow} />);
    fireEvent.click(screen.getByRole('button', { name: 'Needs attention · 1' }));
    expect(onShow).toHaveBeenCalledWith('attention');
    fireEvent.click(screen.getByRole('button', { name: 'Mall · 1' }));
    expect(onType).toHaveBeenCalledWith('mall');
    // Each count allows for the other filter.
    rerender(<SiteFilters rows={rows} type="non_mall" onType={onType} states={states} show="attention" onShow={onShow} />);
    expect(screen.getByRole('button', { name: 'Needs attention · 0' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'All · 1' })).toBeInTheDocument();
  });
});
