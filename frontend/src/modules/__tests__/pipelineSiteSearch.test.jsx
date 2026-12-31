// skipcq: JS-0833
// Search on the site lists between Legal and closure: every list finds a site
// past the first 50, and typing never sends a request per letter.
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

const api = vi.hoisted(() => ({
  getLegalQueue: vi.fn(), getProjectQueue: vi.fn(), getNsoHandoverQueue: vi.fn(),
  getPEQueue: vi.fn(), getPEQualityAuditQueue: vi.fn(), getFCQueue: vi.fn(),
}));
vi.mock('../../services/api/legalApi.js', () => ({ getLegalQueue: api.getLegalQueue }));
vi.mock('../../services/api/projectApi.js', () => ({
  getProjectQueue: api.getProjectQueue, getNsoHandoverQueue: api.getNsoHandoverQueue,
  pushToNso: vi.fn(), getQAReports: vi.fn(), markQAReportsViewed: vi.fn(),
}));
vi.mock('../../services/api/projectExcellenceApi.js', () => ({
  getPEQueue: api.getPEQueue, getPEQualityAuditQueue: api.getPEQualityAuditQueue,
  getPEQAReports: vi.fn(), uploadQAReport: vi.fn(), pushQAReport: vi.fn(),
  listQADelegations: vi.fn(), allocateQA: vi.fn(), revokeQAAllocation: vi.fn(),
}));
vi.mock('../../services/api/financialClosureApi.js', () => ({ getFCQueue: api.getFCQueue }));
vi.mock('../../services/api/adapters/httpAdapter.js', () => ({ listMyTeam: async () => [] }));
vi.mock('../../state/SessionContext.jsx', () => ({ useSession: () => ({ role: 'supervisor', session: {} }) }));
vi.mock('../../App.jsx', () => ({ usePageContext: () => ({ showToast: vi.fn() }) }));
vi.mock('../../hooks/useSiteDataRefresh.js', () => ({ useSiteDataRefresh: () => {} }));
vi.mock('../../hooks/useFocusSite.js', () => ({ useFocusSite: () => {} }));
vi.mock('react-router-dom', () => ({ useNavigate: () => vi.fn(), useLocation: () => ({ search: '' }) }));

import LegalQueuePage from '../legal/LegalQueuePage.jsx';
import ProjectQueuePage from '../project/ProjectQueuePage.jsx';
import NsoHandoverPage from '../project/NsoHandoverPage.jsx';
import ProjectExcellenceQueuePage from '../project_excellence/ProjectExcellenceQueuePage.jsx';
import ProjectExcellenceQualityAuditPage from '../project_excellence/ProjectExcellenceQualityAuditPage.jsx';
import FinancialClosureQueuePage from '../financial_closure/FinancialClosureQueuePage.jsx';

const row = (n, over = {}) => ({ siteId: `s${n}`, siteCode: `CA-${n}`, siteName: `Filler ${n}`, city: 'Pune', ...over });
// 120 ordinary sites, then one with a different status right at the end.
const rows = (common, last) => [
  ...Array.from({ length: 120 }, (_, i) => row(100 + i, common)),
  row(999, { siteName: 'Harbour Point', city: 'Goa', ...common, ...last }),
];
const serve = (all) => async ({ limit = all.length, offset = 0 } = {}) => (
  { items: all.slice(offset, offset + limit), total: all.length }
);
const searchBox = () => screen.findByRole('textbox', { name: /search/i });

beforeEach(() => Object.values(api).forEach((fn) => fn.mockReset()));

const PAGED = [
  ['Legal Sites', LegalQueuePage, {}, 'getLegalQueue', { legalDdStatus: 'pending' }, { legalDdStatus: 'negative', allocatedToName: 'Asha' }, /negative/i],
  ['Project Pipeline', ProjectQueuePage, { mode: 'pipeline' }, 'getProjectQueue', { projectStatus: 'allocated' }, { projectStatus: 'in_progress', allocatedToName: 'Asha' }, /in execution|in progress/i],
  ['Project Sites', ProjectQueuePage, { mode: 'sites' }, 'getProjectQueue', { projectStatus: 'allocated', qualityAuditStatus: 'approved' }, { projectStatus: 'in_progress', allocatedToName: 'Asha' }, /in execution|in progress/i],
  ['Excellence Pipeline', ProjectExcellenceQueuePage, {}, 'getPEQueue', { excellenceStatus: 'budgeting' }, { excellenceStatus: 'pending', allocatedToName: 'Asha' }, /^pending/i],
  ['Excellence History', ProjectExcellenceQueuePage, { mode: 'history' }, 'getPEQueue', { excellenceStatus: 'approved' }, { excellenceStatus: 'done', allocatedToName: 'Asha' }, /^done/i],
  ['Financial Closure', FinancialClosureQueuePage, {}, 'getFCQueue', { financialClosureStatus: 'open', closureStatus: 'draft' }, { financialClosureStatus: 'closed', allocatedToName: 'Asha' }, /^closed/i],
];

describe.each(PAGED)('%s', (_name, Page, props, fetcher, common, last, pillName) => {
  beforeEach(() => { api[fetcher].mockImplementation(serve(rows(common, last))); });

  it.each(['ca999', 'point harbour', 'harbuor', 'goa', 'asha'])('finds the last site by %j', async (text) => {
    render(<Page {...props}/>);
    const box = await searchBox();
    expect(api[fetcher]).toHaveBeenCalledTimes(1);
    expect(screen.queryByText('Harbour Point')).toBeNull();
    await userEvent.setup().type(box, text);
    expect(await screen.findByText('Harbour Point')).toBeInTheDocument();
    expect(screen.queryByText('Filler 100')).toBeNull();
    expect(api[fetcher]).toHaveBeenCalledTimes(3); // the three batches, however much is typed
  });

  it('a status button covers the sites that were not loaded yet', async () => {
    render(<Page {...props}/>);
    await searchBox();
    await userEvent.setup().click(screen.getByRole('button', { name: pillName }));
    expect(await screen.findByText('Harbour Point')).toBeInTheDocument();
    expect(screen.queryByText('Filler 100')).toBeNull();
  });

  it('says so when nothing matches, and clearing brings the list back', async () => {
    const user = userEvent.setup();
    render(<Page {...props}/>);
    await user.type(await searchBox(), 'zzz');
    expect(await screen.findByText('No sites match “zzz”.')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Clear search' }));
    expect(screen.getByText('Filler 100')).toBeInTheDocument();
  });

  it('never says "no match" when part of the list failed to load', async () => {
    const all = rows(common, last);
    api[fetcher].mockImplementation((page) => (page.offset ? Promise.reject(new Error('Network down')) : serve(all)(page)));
    render(<Page {...props}/>);
    await userEvent.setup().type(await searchBox(), 'harbour');
    expect(await screen.findByText(/this search is incomplete/)).toBeInTheDocument();
    expect(screen.queryByText(/^No sites match/)).toBeNull();
    expect(api[fetcher]).toHaveBeenCalledTimes(2); // one failure, no retry loop
  });
});

describe.each([
  ['Quality Audit', ProjectExcellenceQualityAuditPage, 'getPEQualityAuditQueue'],
  ['NSO Handover', NsoHandoverPage, 'getNsoHandoverQueue'],
])('%s', (_name, Page, fetcher) => {
  it('searches the whole list without another request', async () => {
    api[fetcher].mockImplementation(serve(rows({}, {})));
    const user = userEvent.setup();
    render(<Page/>);
    await user.type(await searchBox(), 'harbuor');
    await waitFor(() => expect(screen.queryByText('Filler 100')).toBeNull());
    expect(screen.getByText('Harbour Point')).toBeInTheDocument();
    await user.type(await searchBox(), 'zzz');
    expect(screen.getByText('No sites match “harbuorzzz”.')).toBeInTheDocument();
    expect(api[fetcher]).toHaveBeenCalledTimes(1);
  });
});

it('Excellence drops the search and status when switching between Pipeline and History', async () => {
  api.getPEQueue.mockImplementation(serve([row(1, { excellenceStatus: 'pending' }), row(2, { excellenceStatus: 'approved' })]));
  const user = userEvent.setup();
  const { rerender } = render(<ProjectExcellenceQueuePage/>);
  await user.click(await screen.findByRole('button', { name: /^pending/i }));
  await user.type(await searchBox(), 'filler 1');
  rerender(<ProjectExcellenceQueuePage mode="history"/>);
  expect(await screen.findByText('Filler 2')).toBeInTheDocument();
  expect(await searchBox()).toHaveValue('');
});
