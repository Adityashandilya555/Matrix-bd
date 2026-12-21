// skipcq: JS-0833
// #504 — the Google pin box in New pipeline and Add details: a Maps link fills in
// its coordinates and both are saved; a link that gives none is refused.
import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';

const { createDraft, expandMapsLink } = vi.hoisted(() => ({ createDraft: vi.fn(), expandMapsLink: vi.fn() }));

vi.mock('../state/SessionContext.jsx', () => ({
  useSession: () => ({
    user: { name: 'Asha', city: 'Mumbai' }, role: 'executive', setRole: vi.fn(), dark: false, toggleDark: vi.fn(),
    authReady: true, isBusinessAdmin: false, isReadOnly: false, adminOverride: null, switchAs: vi.fn(), session: {},
  }),
}));
vi.mock('../state/SitesContext.jsx', () => ({
  useSites: () => ({ drafts: [], shortlist: [], staging: [], archive: [], createDraft, error: null, refresh: vi.fn() }),
}));
vi.mock('../services/api/siteService.js', () => ({ expandMapsLink, listSitePhotos: () => Promise.resolve([]) }));
vi.mock('../modules/shared/chrome/TopBar.jsx', () => ({
  default: (props) => <button onClick={props.onNewPipeline}>open new pipeline</button>,
}));
vi.mock('../modules/shared/chrome/Sidebar.jsx', () => ({ default: () => <div /> }));
vi.mock('../modules/shared/site-drawer/SiteDrawer.jsx', () => ({ default: () => <div /> }));

const App = (await import('../App.jsx')).default;
const AddDetailsPage = (await import('../modules/loi/details/AddDetailsPage.jsx')).default;

const SHORT = 'https://maps.app.goo.gl/abc123';
const FULL = 'https://www.google.com/maps/place/Powai/@19.1,72.8,17z/data=!3m1!8m2!3d19.1183!4d72.9089';
const PIN = '19.1183, 72.9089';

const pinBox = () => screen.getByLabelText(/^Google pin/);
const paste = (text) => fireEvent.paste(pinBox(), { clipboardData: { getData: () => text } });

beforeEach(() => {
  createDraft.mockReset().mockResolvedValue({});
  expandMapsLink.mockReset().mockResolvedValue({ url: FULL });
});

describe('Add details', () => {
  const ITEM = {
    id: 's1', code: 'X-1', name: 'Powai', city: 'Mumbai', visitDate: '2026-12-01', model: 'BTC Cafe', googlePin: '',
    rentType: 'revshare', revshare: 12, score: 4, estSales: 1, nearestStarbucks: 1, nearestTWC: 1, carpet: 1, cam: 1,
    cadex: 1, deposit: 1, brokerage: 1,
  };
  const open = (over = {}) => {
    const onSubmit = vi.fn(); const onSaveDraft = vi.fn();
    render(<AddDetailsPage item={{ ...ITEM, ...over }} onClose={vi.fn()} onSubmit={onSubmit} onSaveDraft={onSaveDraft} />);
    return { onSubmit, onSaveDraft };
  };
  const submit = () => screen.getByRole('button', { name: /Send for review|Submit/ });
  const saveDraft = () => screen.getByRole('button', { name: /Save draft/ });

  it('fills in the pin from a pasted short link and submits both', async () => {
    const { onSubmit } = open();
    expect(submit()).toBeDisabled();
    paste(SHORT);
    await waitFor(() => expect(pinBox()).toHaveValue(PIN));
    expect(expandMapsLink).toHaveBeenCalledWith(SHORT);
    expect(screen.getByText(/^Pin set/)).toHaveAttribute('role', 'status');
    fireEvent.click(submit());
    expect(onSubmit).toHaveBeenCalledWith(expect.objectContaining({ googlePin: PIN, googleMapsUrl: SHORT }));
  });

  it('reads a full link without asking the backend', async () => {
    open();
    paste(FULL);
    await waitFor(() => expect(pinBox()).toHaveValue(PIN));
    expect(expandMapsLink).not.toHaveBeenCalled();
  });

  it('refuses a broken link: nothing can be saved or submitted', () => {
    open();
    fireEvent.change(pinBox(), { target: { value: 'https://maps.app.googl/abc123' } });
    expect(screen.getByRole('alert')).toHaveTextContent(/paste a full Google Maps link/);
    expect(pinBox()).toHaveAttribute('aria-invalid', 'true');
    expect(submit()).toBeDisabled();
    expect(saveDraft()).toBeDisabled();
  });

  it('refuses a real link that gives no coordinates', async () => {
    expandMapsLink.mockResolvedValue({ url: null });
    open();
    paste(SHORT);
    expect(await screen.findByText(/This link gives no coordinates/)).toBeInTheDocument();
    expect(submit()).toBeDisabled();
  });

  it('keeps a draft of an older site with a bad pin savable, without sending that pin', () => {
    const { onSaveDraft } = open({ googlePin: 'https://maps.app.googl/abc123' });
    expect(submit()).toBeDisabled();
    fireEvent.click(saveDraft());
    expect(onSaveDraft).toHaveBeenCalledWith(expect.objectContaining({ googlePin: '', name: 'Powai' }));
  });

  it('drops the link with its pin, so a draft with the pin cleared still saves', async () => {
    const { onSaveDraft } = open();
    paste(SHORT);
    await waitFor(() => expect(pinBox()).toHaveValue(PIN));
    fireEvent.change(pinBox(), { target: { value: '' } });
    fireEvent.click(saveDraft());
    expect(onSaveDraft).toHaveBeenCalledWith(expect.objectContaining({ googlePin: '', googleMapsUrl: '' }));
  });

  it('drops the link when the pin is edited by hand, since it no longer gives that pin', async () => {
    const { onSubmit } = open();
    paste(SHORT);
    await waitFor(() => expect(pinBox()).toHaveValue(PIN));
    fireEvent.change(pinBox(), { target: { value: '19.2, 72.9' } });
    fireEvent.click(submit());
    expect(onSubmit).toHaveBeenCalledWith(expect.objectContaining({ googlePin: '19.2, 72.9', googleMapsUrl: '' }));
  });

  it('reads the coordinates of a link an older site has as its pin', async () => {
    open({ googlePin: SHORT });
    await waitFor(() => expect(pinBox()).toHaveValue(PIN));
  });
});

describe('Add details amounts', () => {
  const open = (over) => render(<AddDetailsPage item={{ id: 's1', code: 'X-1', name: 'Powai', rentType: 'fixed', ...over }} onClose={vi.fn()} onSubmit={vi.fn()} onSaveDraft={vi.fn()} />);

  it('warns when sales are below the rent or the deposit is above 12 months of it', () => {
    open({ expectedRent: 300000, estSales: 200000, deposit: 30000000 });
    expect(screen.getByText(/Is a zero missing/)).toBeInTheDocument();
    expect(screen.getByText(/Is there an extra zero/)).toBeInTheDocument();
  });

  it('says nothing about ordinary amounts', () => {
    open({ expectedRent: 300000, estSales: 2000000, deposit: 1800000 });
    expect(screen.queryByText(/zero/)).not.toBeInTheDocument();
  });
});

describe('New pipeline', () => {
  const open = () => {
    render(<MemoryRouter><App /></MemoryRouter>);
    fireEvent.click(screen.getByText('open new pipeline'));
  };

  it('fills in the pin from a pasted link and shows the saved link', async () => {
    open();
    paste(SHORT);
    await waitFor(() => expect(pinBox()).toHaveValue(PIN));
    expect(screen.getByRole('link', { name: SHORT })).toHaveAttribute('href', SHORT);
  });

  it('forgets the last link when the next one gives no coordinates', async () => {
    open();
    paste(SHORT);
    expect(await screen.findByRole('link', { name: SHORT })).toBeInTheDocument();
    expandMapsLink.mockResolvedValue({ url: null });
    paste('https://maps.app.goo.gl/dead');
    expect(await screen.findByText(/This link gives no coordinates/)).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: SHORT })).not.toBeInTheDocument();
  });

  it('keeps every character of a typed link and resolves it on leaving the box', async () => {
    open();
    for (let i = 1; i <= SHORT.length; i += 1) fireEvent.change(pinBox(), { target: { value: SHORT.slice(0, i) } });
    expect(pinBox()).toHaveValue(SHORT);
    fireEvent.blur(pinBox());
    await waitFor(() => expect(pinBox()).toHaveValue(PIN));
  });
});
