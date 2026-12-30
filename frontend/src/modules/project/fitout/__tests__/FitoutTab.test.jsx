// skipcq: JS-0833
// The money path of the fit-out tab: over the stage limit, informing the
// business admin tells them and does not release the payment.
import React from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';

const RIYA = { role: 'supervisor', user: { name: 'Riya Sharma' } };
const KABIR = { role: 'exec', user: { name: 'Kabir Sethi' } };
let session;
vi.mock('../../../../state/SessionContext.jsx', () => ({ useSession: () => session }));
const { default: FitoutTab } = await import('../FitoutTab.jsx');
const { default: FitoutAdmin } = await import('../FitoutAdmin.jsx');

// jsdom has no modal dialogs.
window.HTMLDialogElement.prototype.showModal = function showModal() { this.open = true; };
window.HTMLDialogElement.prototype.close = function close() { this.open = false; this.dispatchEvent(new Event('close')); };
const renderAt = (query = '') => render(<MemoryRouter initialEntries={[`/project/vendor-fitout${query}`]}><FitoutTab /></MemoryRouter>);
const renderAdmin = (view) => render(<MemoryRouter initialEntries={[`/business-admin-preview?tab=vendors&view=${view}`]}><FitoutAdmin /></MemoryRouter>);
// Newer Node versions leave jsdom without storage; the two sides share edits through it.
const store = new Map();
Object.defineProperty(window, 'localStorage', { configurable: true, value: { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, v), removeItem: (k) => store.delete(k) } });
beforeEach(() => { store.clear(); session = RIYA; });

describe('fit-out tab', () => {
  it('informs the business admin of an over-limit payment without releasing it, then releases it', async () => {
    const user = userEvent.setup();
    renderAt('?site=s3&tab=stages'); // budget ₹28,40,000, stage 2 open, limit 40% = ₹11,36,000
    const amount = screen.getByLabelText(/Payment for Civil and MEP/);
    await user.type(amount, '1136000');
    expect(screen.queryByRole('button', { name: 'Inform business admin' })).toBeNull();
    await user.clear(amount);
    await user.type(amount, '1350000');
    expect(screen.getByText(/₹2,14,000 over this stage's limit of ₹11,36,000/)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Inform business admin' }));
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Inform business admin' }));
    expect(screen.getByText(/Business admin informed on/)).toBeInTheDocument();
    expect(screen.queryByText('₹13,50,000')).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Release ₹13,50,000' }));
    expect(screen.getByText('Over the 40% limit')).toBeInTheDocument();
  });

  const issuePo = async (user) => {
    await user.click(screen.getByRole('button', { name: 'Issue PO for Baner Road' }));
    await user.selectOptions(screen.getByLabelText('Vendor for every stage'), 'Kaveri Contracts');
    await user.selectOptions(screen.getByLabelText(/Vendor for stage 4/), 'Northline Fitouts');
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: /^(Issue PO|Send for approval)$/ }));
  };

  it('sends an executive’s PO to the project supervisor, who can send it back or approve it', async () => {
    const user = userEvent.setup();
    session = KABIR;
    let page = renderAt();
    await issuePo(user);
    expect(screen.getByText(/sent to the project supervisor for approval/)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Open the PO for Baner Road' }));
    expect(screen.queryByRole('button', { name: 'Approve PO' })).toBeNull();
    page.unmount();

    session = RIYA;
    page = renderAt();
    await user.click(screen.getByRole('button', { name: 'Review the PO for Baner Road' }));
    await user.click(screen.getByRole('button', { name: /^1\. Site mobilisation/ }));
    expect(screen.getByLabelText(/Payment for Site mobilisation/)).toBeDisabled();
    await user.click(screen.getByRole('button', { name: 'Send back' }));
    await user.type(screen.getByLabelText('Reason'), 'Use one vendor');
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Send back' }));
    expect(screen.getByText('Sent back by Riya Sharma: Use one vendor')).toBeInTheDocument();
    page.unmount();

    session = KABIR;
    page = renderAt();
    await issuePo(user);
    page.unmount();
    session = RIYA;
    renderAt('?site=s1');
    await user.click(screen.getByRole('button', { name: 'Approve PO' }));
    expect(screen.getByText('Approved by Riya Sharma')).toBeInTheDocument();
    expect(screen.getByRole('group', { name: 'Payment to Kaveri Contracts' })).toBeEnabled();
    await user.click(screen.getByRole('button', { name: /^4\. Equipment/ }));
    expect(screen.getByRole('group', { name: 'Payment to Northline Fitouts' })).toBeInTheDocument();
  });

  it('shows the business admin the figures of all sites, filters by them, and opens a site', async () => {
    const user = userEvent.setup();
    renderAdmin('sites');
    const cards = () => screen.queryAllByRole('heading', { level: 3 });
    const card = (name) => within(screen.getByRole('heading', { level: 3, name }).closest('li'));
    expect(cards()).toHaveLength(12);
    // 7 approved POs: ₹1,42,000 + 9,30,000 + 14,24,000 + 19,55,000 + 36,05,000 + 27,80,000 of ₹2.56 Cr
    const all = within(screen.getByRole('region', { name: 'All sites' }));
    ['₹1.08 Cr', 'of ₹2.56 Cr', '₹1.48 Cr', '7 approved POs', '3 of 5'].forEach((t) => expect(all.getByText(t)).toBeInTheDocument());
    ['Late · 1 day', '3% done', '30% paid', '₹7.75 L over limit'].forEach((t) => expect(card('Jubilee Hills Road 36').getByText(t)).toBeInTheDocument());
    expect(card('Jubilee Hills Road 36').getByRole('img', { name: 'Stage 1 of 5' })).toBeInTheDocument();
    expect(card('Park Street').getByText('PO waiting for approval')).toBeInTheDocument();
    await user.click(all.getByRole('button', { name: /^Over stage limits/ }));
    expect(cards()).toHaveLength(2);
    await user.click(screen.getByRole('button', { name: 'Over stage limits, clear this filter' }));
    expect(cards()).toHaveLength(12);
    await user.click(screen.getByRole('button', { name: 'Late 3' }));
    expect(cards()).toHaveLength(3);
    await user.click(screen.getByRole('button', { name: 'Table' }));
    expect(screen.getByRole('row', { name: /Saket Citywalk Late · 6 days 57% 32% / })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Jubilee Hills Road 36' }));
    const drawer = within(screen.getByRole('dialog', { name: 'Jubilee Hills Road 36' }));
    ['₹31 L', '₹21.7 L', '1 day past its end date', 'Waiting for stage 1'].forEach((t) => expect(drawer.getByText(t)).toBeInTheDocument());
    expect(drawer.getByRole('link', { name: 'Open site' })).toHaveAttribute('href', expect.stringContaining('site=s4'));
  });

  it('asks for extra days when due work is not finished, moves every later date and tells the business admin', async () => {
    const user = userEvent.setup();
    const page = renderAt('?site=s3'); // day 17: 1.2 saved a day, 2.2 lost one, 2.4 ends today
    expect(screen.getByText('On time')).toBeInTheDocument();
    const row = screen.getByRole('radiogroup', { name: /Flooring tile works/ }).closest('li');
    expect(within(row).getByText(/This is due today. Is it finished/)).toBeInTheDocument();
    await user.click(within(row).getByLabelText('Not finished'));
    const days = within(row).getByLabelText('Extra days needed');
    expect(days).toHaveValue(1);
    await user.clear(days);
    await user.type(days, '3');
    expect(within(row).getByText(/Later activities move 3 days later/)).toBeInTheDocument();
    const reason = within(row).getByLabelText(/Reason for the extra days/);
    expect(reason).toBeRequired();
    await user.type(reason, 'Tiles short by one box');
    await user.type(screen.getByLabelText('People on site'), '9');
    await user.click(screen.getByRole('button', { name: 'Save today’s report' }));
    expect(screen.getByText('Late · 3 days', { selector: '.vp-pill' })).toBeInTheDocument();
    // Changing the same day's report replaces the days, it does not add them again.
    await user.click(screen.getByRole('button', { name: 'Save changes' }));
    expect(screen.getByText('Late · 3 days', { selector: '.vp-pill' })).toBeInTheDocument();
    page.unmount();
    renderAdmin('notices');
    expect(screen.getAllByText(/Tiles short by one box\. The site is 3 days late/)).toHaveLength(1);
    await user.click(screen.getByRole('button', { name: 'Close the notification about Indiranagar 12th Main' }));
    expect(screen.queryByRole('button', { name: 'Close the notification about Indiranagar 12th Main' })).toBeNull();
  });

  it('fills in a missed day as things stood then, and pulls later work forward when it finished early', async () => {
    const user = userEvent.setup();
    renderAt('?site=s4'); // day 5: 1.2 was due yesterday, and yesterday has no report
    expect(screen.getByText('Late · 1 day', { selector: '.vp-pill' })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Fill in 1 missed day' }));
    await user.click(screen.getByLabelText('Finished'));
    await user.type(screen.getByLabelText('People on site'), '9');
    await user.click(screen.getByRole('button', { name: /^Save the report for/ }));
    expect(screen.getByText('On time')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Back to today' }));
    expect(screen.getByRole('radiogroup')).toHaveAccessibleName(/2.1 Civil masonry/);
    await user.click(screen.getByLabelText('Finished')); // 1 day instead of 3
    await user.type(screen.getByLabelText('People on site'), '9');
    await user.click(screen.getByRole('button', { name: 'Save today’s report' }));
    expect(screen.getByText('2 days ahead', { selector: '.vp-pill' })).toBeInTheDocument();
  });

  it('lists only work that can have started, and lets someone report later work early', async () => {
    const user = userEvent.setup();
    renderAt('?site=s4'); // 1.2 was due yesterday and nobody said it is finished
    const listed = () => screen.getAllByRole('radiogroup').map((g) => g.getAttribute('aria-label').slice(0, 3));
    expect(listed()).toEqual(['1.2']);
    await user.selectOptions(screen.getByLabelText('Update another activity'), '2.1');
    expect(listed()).toEqual(['1.2', '2.1']);
    await user.click(screen.getByRole('radio', { name: 'Not finished' }));
    expect(screen.getByLabelText('Extra days needed')).toHaveValue(2);
  });

  it('shows NSO items in the checklist and lets Projects tick them', async () => {
    const user = userEvent.setup();
    renderAt('?site=s3&tab=checklist');
    await user.click(screen.getByRole('button', { name: 'NSO' }));
    await user.click(screen.getByRole('checkbox', { name: /Google Maps onboarding/ }));
    expect(screen.getByRole('checkbox', { name: /Google Maps onboarding.*by Riya Sharma/ })).toBeChecked();
  });

  it('uses a changed template for new POs, and leaves sites under way on theirs', async () => {
    const user = userEvent.setup();
    const admin = renderAdmin('stages');
    const set = (field, value) => fireEvent.change(field, { target: { value } });
    const limit = (i) => screen.getAllByLabelText('Progress limit %')[i];
    set(limit(0), '10');
    expect(screen.getByText('Progress limits total 105%. They must total 100%.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Save template' })).toBeDisabled();
    set(limit(1), '35');
    await user.click(screen.getByRole('button', { name: 'Add activity to stage 1' }));
    set(screen.getByLabelText('Activity 1.3'), 'Site survey');
    await user.click(screen.getByRole('button', { name: 'Daily report' }));
    await user.click(screen.getByRole('button', { name: 'Add question' }));
    set(screen.getByLabelText('Question 7'), 'Weather');
    await user.click(screen.getByRole('button', { name: 'Save template' }));
    expect(screen.getByText(/Template version 2 saved/)).toBeInTheDocument();
    admin.unmount();

    const old = renderAt('?site=s3');
    expect(screen.queryByLabelText('Weather')).toBeNull();
    expect(screen.getByText(/Template version 1/)).toBeInTheDocument();
    old.unmount();

    renderAt();
    await user.click(screen.getByRole('button', { name: 'Issue PO for Baner Road' }));
    expect(screen.getByRole('option', { name: 'Non-mall, 46 days' })).toBeInTheDocument();
    await user.selectOptions(screen.getByLabelText('Vendor for every stage'), 'Kaveri Contracts');
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Issue PO' }));
    await user.click(screen.getByRole('button', { name: 'Baner Road' }));
    expect(screen.getByText(/Template version 2/)).toBeInTheDocument();
    expect(screen.getByText('Site survey')).toBeInTheDocument();
    expect(screen.getByText(/The limit is ₹2,65,000, 10%/)).toBeInTheDocument();
  });

  it('has a sample site at every stage', () => {
    renderAt();
    const row = (name) => within(screen.getByRole('button', { name }).closest('li'));
    const states = { 'Banjara Hills Road 12': 'Starts in 3 days', 'Jubilee Hills Road 36': /^Stage 1,/, 'Indiranagar 12th Main': /^Stage 2,/,
      'Saket Citywalk': /^Stage 3,/, 'Koramangala 5th Block': /^Stage 4,/, 'Lower Parel Arcade': /^Stage 5,/, 'Koregaon Park Lane 6': 'Finished' };
    expect(screen.getByRole('button', { name: 'Review the PO for Park Street' })).toBeInTheDocument();
    Object.entries(states).forEach(([name, text]) => expect(row(name).getByText(text)).toBeInTheDocument());
  });
});
