// skipcq: JS-0833
// The money path of the fit-out tab: over the stage limit, informing the
// business admin tells them and does not release the payment.
import React from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';

vi.mock('../../../../state/SessionContext.jsx', () => ({ useSession: () => ({ role: 'supervisor', user: { name: 'Riya Sharma' } }) }));
const { default: FitoutTab } = await import('../FitoutTab.jsx');

// jsdom has no modal dialogs.
window.HTMLDialogElement.prototype.showModal = function showModal() { this.open = true; };
window.HTMLDialogElement.prototype.close = function close() { this.open = false; this.dispatchEvent(new Event('close')); };
const renderAt = (query = '') => render(<MemoryRouter initialEntries={[`/project/vendor-fitout${query}`]}><FitoutTab /></MemoryRouter>);
beforeEach(() => window.localStorage?.clear());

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
    await user.click(screen.getByRole('button', { name: 'Issue PO for Baner High Street' }));
    await user.selectOptions(screen.getByLabelText('Vendor'), 'Kaveri Contracts');
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Issue PO' }));
    await user.click(screen.getByRole('button', { name: 'Baner High Street' }));
    expect(screen.getByLabelText(/Payment for Site mobilisation/)).toBeDisabled();
    await user.click(screen.getByRole('button', { name: /approve as business admin/ }));
    expect(screen.getByLabelText(/Payment for Site mobilisation/)).toBeEnabled();
  });

  it('asks for extra days when due work is not finished, and moves every later date', async () => {
    const user = userEvent.setup();
    renderAt('?site=s3'); // day 18: activity 2.4 ends today, 2.2 already took 1 extra day
    const row = screen.getByRole('radiogroup', { name: /Flooring tile works/ }).closest('li');
    expect(within(row).getByText(/This is due today. Is it finished/)).toBeInTheDocument();
    expect(screen.getAllByText(/moved 1 day$/)).toHaveLength(2);
    await user.click(within(row).getByLabelText('Not finished'));
    const days = within(row).getByLabelText('Extra days needed');
    expect(days).toHaveValue(1);
    await user.clear(days);
    await user.type(days, '3');
    expect(within(row).getByText(/Later activities move 3 days/)).toBeInTheDocument();
    const reason = within(row).getByLabelText(/Reason for the extra days/);
    expect(reason).toBeRequired();
    await user.type(reason, 'Tiles short by one box');
    await user.type(screen.getByLabelText('People on site'), '9');
    await user.click(screen.getByRole('button', { name: 'Save today’s report' }));
    expect(screen.getAllByText(/moved 4 days$/)).toHaveLength(2);
    // Changing the same day's report replaces the days, it does not add them again.
    await user.click(screen.getByRole('button', { name: 'Save changes' }));
    expect(screen.getAllByText(/moved 4 days$/)).toHaveLength(2);
    await user.click(within(row).getByLabelText('Finished'));
    await user.click(screen.getByRole('button', { name: 'Save changes' }));
    expect(screen.getAllByText(/moved 1 day$/)).toHaveLength(2);
    await user.click(screen.getByRole('tab', { name: 'Stages and payments' }));
    expect(screen.getByText('4 of 9 activities finished')).toBeInTheDocument();
    expect(screen.getAllByText(/Tiles short by one box/).length).toBeGreaterThan(0);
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
});
