// skipcq: JS-0833
// The money path of the fit-out tab: over the stage limit, informing the
// business admin tells them and does not release the payment.
import React from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';

vi.mock('../../../../state/SessionContext.jsx', () => ({ useSession: () => ({ role: 'supervisor', user: { name: 'Riya Sharma' } }) }));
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
beforeEach(() => store.clear());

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

  it('issues a PO, which opens progress and payments only once it is approved', async () => {
    const user = userEvent.setup();
    renderAt();
    await user.click(screen.getByRole('button', { name: 'Issue PO for Baner Road' }));
    await user.selectOptions(screen.getByLabelText('Vendor for every stage'), 'Kaveri Contracts');
    await user.selectOptions(screen.getByLabelText(/Vendor for stage 4/), 'Northline Fitouts');
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Issue PO' }));
    await user.click(screen.getByRole('button', { name: 'Baner Road' }));
    expect(screen.getByLabelText(/Payment for Site mobilisation/)).toBeDisabled();
    await user.click(screen.getByRole('button', { name: /approve as business admin/ }));
    expect(screen.getByLabelText(/Payment for Site mobilisation/)).toBeEnabled();
    expect(screen.getByRole('group', { name: 'Payment to Kaveri Contracts' })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /^4\. Equipment/ }));
    expect(screen.getByRole('group', { name: 'Payment to Northline Fitouts' })).toBeInTheDocument();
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
    expect(screen.getByText('3 days late', { selector: '.vp-pill' })).toBeInTheDocument();
    // Changing the same day's report replaces the days, it does not add them again.
    await user.click(screen.getByRole('button', { name: 'Save changes' }));
    expect(screen.getByText('3 days late', { selector: '.vp-pill' })).toBeInTheDocument();
    page.unmount();
    renderAdmin('notices');
    expect(screen.getAllByText(/Tiles short by one box\. The site is 3 days late/)).toHaveLength(1);
    await user.click(screen.getByRole('button', { name: 'Close the notification about Indiranagar 12th Main' }));
    expect(screen.queryByRole('button', { name: 'Close the notification about Indiranagar 12th Main' })).toBeNull();
  });

  it('fills in a missed day as things stood then, and pulls later work forward when it finished early', async () => {
    const user = userEvent.setup();
    renderAt('?site=s4'); // day 5: 1.2 was due yesterday, and yesterday has no report
    expect(screen.getByText('1 day late', { selector: '.vp-pill' })).toBeInTheDocument();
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
    await user.click(screen.getByRole('tab', { name: 'Daily report' }));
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
    const states = { 'Park Street': 'Waiting for approval', 'Banjara Hills Road 12': 'Starts in 3 days', 'Jubilee Hills Road 36': /^Stage 1,/, 'Indiranagar 12th Main': /^Stage 2,/,
      'Saket Citywalk': /^Stage 3,/, 'Koramangala 5th Block': /^Stage 4,/, 'Lower Parel Arcade': /^Stage 5,/, 'Koregaon Park Lane 6': 'Complete, on time' };
    Object.entries(states).forEach(([name, text]) => expect(row(name).getByText(text)).toBeInTheDocument());
  });
});
