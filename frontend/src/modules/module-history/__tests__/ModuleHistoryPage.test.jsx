// skipcq: JS-0833
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';

const { listLegalHistory } = vi.hoisted(() => ({ listLegalHistory: vi.fn() }));
vi.mock('../../../services/api/legalApi.js', () => ({ listLegalHistory, getLegalReview: vi.fn() }));
vi.mock('../../../services/api/audit.js', () => ({
  getSiteActivity: vi.fn(), labelForEntry: vi.fn(), humanizeAuditDetail: vi.fn(),
}));

import ModuleHistoryPage from '../ModuleHistoryPage.jsx';

const rows = Array.from({ length: 121 }, (_, i) => ({
  siteId: `s${i}`, siteCode: `CA-${i}`, siteName: i === 120 ? 'Far Away' : `Filler ${i}`, city: 'Pune',
}));
const page = async (_status, { limit, offset }) => ({ items: rows.slice(offset, offset + limit), total: rows.length });
const openAndSearch = async (text) => {
  render(<MemoryRouter><ModuleHistoryPage moduleKey="legal" /></MemoryRouter>);
  await screen.findByText('Filler 1');
  await userEvent.setup().type(screen.getByRole('textbox', { name: /search/i }), text);
};

beforeEach(() => { listLegalHistory.mockReset().mockImplementation(page); });

describe('module history search', () => {
  it('finds a site past the first 50, without a request per letter', async () => {
    await openAndSearch('far away');
    expect(await screen.findByText('Far Away')).toBeInTheDocument();
    expect(listLegalHistory).toHaveBeenCalledTimes(3);
  });

  it('keeps the loaded matches and never claims "not found" when a batch fails', async () => {
    listLegalHistory.mockImplementation((status, p) => (p.offset ? Promise.reject(new Error('Network down')) : page(status, p)));
    await openAndSearch('filler 1');
    expect(await screen.findByText('Network down')).toBeInTheDocument();
    expect(screen.getByText('Filler 1')).toBeInTheDocument();
    await userEvent.setup().type(screen.getByRole('textbox', { name: /search/i }), 'zzz');
    expect(screen.getByText(/this search is incomplete/)).toBeInTheDocument();
    expect(screen.queryByText('No history items found.')).toBeNull();
  });
});
