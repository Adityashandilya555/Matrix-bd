// skipcq: JS-0833
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

const getDesignQueue = vi.fn();
vi.mock('../../../services/api/designApi.js', () => ({ getDesignQueue: (...a) => getDesignQueue(...a) }));
vi.mock('../../../state/SessionContext.jsx', () => ({ useSession: () => ({ role: 'supervisor' }) }));
vi.mock('../../../hooks/useSiteDataRefresh.js', () => ({ useSiteDataRefresh: vi.fn() }));
vi.mock('../../../hooks/useFocusSite.js', () => ({ useFocusSite: vi.fn() }));
vi.mock('react-router-dom', () => ({
  useNavigate: () => vi.fn(),
  useLocation: () => ({ search: '' }),
}));

import DesignQueuePage from '../DesignQueuePage.jsx';

const site = (siteCode, siteName, city, currentStage, allocatedToName = null) => ({
  siteId: siteCode, siteCode, siteName, city, currentStage, allocatedToName, designStatus: 'in_progress',
});

const shown = () => [...document.querySelectorAll('[data-site-id]')].map((el) => el.dataset.siteId);

beforeEach(() => {
  getDesignQueue.mockReset().mockResolvedValue({
    items: [
      site('CA-1', 'Cafe One', 'Noida', 'recce'),
      site('CA-2', 'Lake View', 'Pune', '2d', 'Asha'),
      site('CA-3', 'Hill Top', 'Pune', '3d', 'Ravi'),
    ],
    total: 3,
  });
});

describe('design sites search', () => {
  it.each([
    ['ca-1', ['CA-1']],
    ['  hill ', ['CA-3']],
    ['PUNE', ['CA-2', 'CA-3']],
    ['asha', ['CA-2']],
  ])('finds sites by code, name, city or executive: %s', async (text, expected) => {
    const user = userEvent.setup();
    render(<DesignQueuePage/>);
    await user.type(await screen.findByRole('textbox', { name: /search/i }), text);
    expect(shown()).toEqual(expected);
  });

  it('works together with the stage chips and updates their counts', async () => {
    const user = userEvent.setup();
    render(<DesignQueuePage/>);
    await user.type(await screen.findByRole('textbox', { name: /search/i }), 'pune');
    expect(within(screen.getByRole('button', { name: /^All/ })).getByText('2')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /2D Approved/ }));
    expect(shown()).toEqual(['CA-3']);
  });

  it('says when nothing matches, and clearing brings the list back', async () => {
    const user = userEvent.setup();
    render(<DesignQueuePage/>);
    await user.type(await screen.findByRole('textbox', { name: /search/i }), 'zzz');
    expect(screen.getByRole('status')).toHaveTextContent('No sites match “zzz”.');
    await user.click(screen.getByRole('button', { name: 'Clear search' }));
    expect(shown()).toHaveLength(3);
  });

  it('asks for the whole queue, so a search cannot miss a site further down', async () => {
    render(<DesignQueuePage/>);
    await screen.findByText('Cafe One');
    expect(getDesignQueue).toHaveBeenCalledWith({ limit: 500, offset: 0 });
  });
});
