// skipcq: JS-0833
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';

const { list } = vi.hoisted(() => ({
  list: { legal: vi.fn(), design: vi.fn(), project: vi.fn(), nso: vi.fn() },
}));
vi.mock('../../../services/api/legalApi.js', () => ({ listLegalHistory: list.legal }));
vi.mock('../../../services/api/designApi.js', () => ({ listDesignHistory: list.design }));
vi.mock('../../../services/api/projectApi.js', () => ({ listProjectHistory: list.project }));
vi.mock('../../../services/api/nsoApi.js', () => ({ listNsoHistory: list.nso }));
vi.mock('../../../services/api/siteTrackerApi.js', () => ({ getSiteTrackerView: vi.fn() }));

import ModuleProcessFlowPage from '../ModuleProcessFlowPage.jsx';

// Pages like the server does, so a site past the first batch is really absent.
const paged = (rows) => async (_status, { limit, offset }) => ({
  items: rows.slice(offset, offset + limit), total: rows.length,
});
const row = (siteName, over = {}) => ({ siteId: siteName, siteCode: siteName, siteName, city: 'Pune', ...over });
const filler = (n, over) => Array.from({ length: n }, (_, i) => row(`Filler ${i}`, over));
const open = (moduleKey) => render(<MemoryRouter><ModuleProcessFlowPage moduleKey={moduleKey} /></MemoryRouter>);
const pill = (name) => screen.getByRole('button', { name });

beforeEach(() => Object.values(list).forEach((fn) => fn.mockReset()));

describe('process flow filters', () => {
  it.each([
    ['legal',
      { siteStatus: 'legal_approved' }, { legalDdStatus: 'pending' }, { legalDdStatus: 'negative' }],
    ['design',
      { designStatus: 'approved' },
      { designStatus: 'in_progress', legalDdStatus: 'positive', financeStatus: 'approved' },
      { designStatus: 'pending', legalDdStatus: 'pending' }],
    ['project',
      { projectStatus: 'done' }, { projectStatus: 'in_progress' }, { projectStatus: 'allocated' }],
    ['nso',
      { nsoStatus: 'complete' },
      { nsoStatus: 'in_progress', projectStatus: 'done' },
      { nsoStatus: 'pending', projectStatus: 'in_progress' }],
  ])('%s: each pill shows only the sites in that state', async (key, complete, active, queued) => {
    list[key].mockImplementation(paged([
      row('Finished', complete), row('Underway', active), row('Waiting', queued),
    ]));
    const user = userEvent.setup();
    open(key);
    await screen.findByText('3 sites in this module');
    const names = () => ['Finished', 'Underway', 'Waiting'].filter((n) => screen.queryAllByText(n).length);

    await user.click(pill('Complete'));
    expect(names()).toEqual(['Finished']);
    expect(pill('Complete')).toHaveAttribute('aria-pressed', 'true');
    await user.click(pill('Active / pending'));
    expect(names()).toEqual(['Underway']);
    await user.click(pill('Queued'));
    expect(names()).toEqual(['Waiting']);
    await user.click(pill('All'));
    expect(names()).toEqual(['Finished', 'Underway', 'Waiting']);
  });
});

describe('process flow covers every site', () => {
  it('counts all sites up front, and a search or a filter reaches past the first 50', async () => {
    list.nso.mockImplementation(paged([
      ...filler(120, { nsoStatus: 'pending' }), row('Far Away', { nsoStatus: 'complete' }),
    ]));
    const user = userEvent.setup();
    open('nso');
    await screen.findByText('121 sites in this module');
    expect(list.nso).toHaveBeenCalledTimes(1);

    await user.click(pill('Complete'));
    expect(await screen.findByText('1 site found')).toBeInTheDocument();
    expect(list.nso).toHaveBeenCalledTimes(3);

    await user.click(pill('All'));
    await user.type(screen.getByRole('textbox', { name: /search/i }), 'far away');
    expect(screen.getAllByText('Far Away')).not.toHaveLength(0);
    expect(list.nso).toHaveBeenCalledTimes(3); // typing costs no requests
  });

  it('keeps the loaded sites and says the search is incomplete when a batch fails', async () => {
    const rows = filler(60);
    list.nso.mockImplementation((status, page) => (
      page.offset ? Promise.reject(new Error('Network down')) : paged(rows)(status, page)
    ));
    const user = userEvent.setup();
    open('nso');
    await screen.findByText('60 sites in this module');
    await user.type(screen.getByRole('textbox', { name: /search/i }), 'zzz');
    expect(await screen.findByText(/this search is incomplete/)).toBeInTheDocument();
    expect(screen.queryByText('No sites match this filter.')).toBeNull();

    await user.clear(screen.getByRole('textbox', { name: /search/i }));
    expect(screen.getAllByText('Filler 1')).not.toHaveLength(0);
    await waitFor(() => expect(pill(/View more/)).toBeEnabled());
  });
});
