// skipcq: JS-0833
// The fit-out screens as each person sees them: the executive fills in the daily
// update and asks for payments, the supervisor approves, the business admin pays.
import React from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';

const RIYA = { role: 'supervisor', user: { name: 'Riya Sharma' } };
const KABIR = { role: 'exec', user: { name: 'Kabir Sethi' } };
let session;
vi.mock('../../../../state/SessionContext.jsx', () => ({ useSession: () => session }));
vi.stubEnv('VITE_USE_MOCK', 'true'); // the sample
vi.setConfig({ testTimeout: 20000 }); // whole visits by several people, slow on a busy machine
const { default: FitoutTab } = await import('../FitoutTab.jsx');
const { default: FitoutAdmin } = await import('../FitoutAdmin.jsx');

// jsdom has no modal dialogs.
window.HTMLDialogElement.prototype.showModal = function showModal() { this.open = true; };
window.HTMLDialogElement.prototype.close = function close() { this.open = false; this.dispatchEvent(new Event('close')); };
const renderAt = (query = '') => render(<MemoryRouter initialEntries={[`/project/vendor-fitout${query}`]}><FitoutTab /></MemoryRouter>);
const stageButton = (name) => screen.getByRole('button', { name, expanded: false });
const renderAdmin = (view) => render(<MemoryRouter initialEntries={[`/business-admin-preview?tab=vendors&view=${view}`]}><FitoutAdmin /></MemoryRouter>);
// Newer Node versions leave jsdom without storage; the two sides share edits through it.
const store = new Map();
Object.defineProperty(window, 'localStorage', { configurable: true, value: { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, v), removeItem: (k) => store.delete(k) } });
beforeEach(() => { store.clear(); session = RIYA; });

describe('fit-out tab', () => {
  it('takes a payment from the executive to the supervisor to the business admin, who can send it back', async () => {
    const user = userEvent.setup();
    const sendBack = async (reason) => {
      await user.type(screen.getByLabelText('Reason'), reason);
      await user.click(within(screen.getByRole('dialog', { name: 'Send the payment back' })).getByRole('button', { name: 'Send back' }));
    };
    session = KABIR;
    let page = renderAt('?fitout=s4'); // budget ₹31,00,000, stage 2 limit 40% = ₹12,40,000
    await user.click(stageButton(/Civil and MEP first fix/));
    const amount = screen.getByLabelText(/Amount for Kaveri/);
    fireEvent.change(amount, { target: { value: '1900000' } }); // 90% of the budget less ₹9,30,000 already paid
    expect(screen.getByText(/Only ₹18,60,000 is left for the stages/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /^Ask for/ })).toBeDisabled();
    fireEvent.change(amount, { target: { value: '1300000' } });
    expect(screen.getByText(/₹60,000 over this stage's limit of ₹12,40,000/)).toBeInTheDocument();
    expect(screen.getByLabelText(/Why it is over the limit/)).toBeRequired();
    await user.type(screen.getByLabelText(/Why it is over the limit/), '  ');
    expect(screen.getByRole('button', { name: 'Ask for ₹13,00,000' })).toBeDisabled();
    await user.clear(screen.getByLabelText(/Why it is over the limit/));
    await user.type(screen.getByLabelText(/Why it is over the limit/), 'Steel rates went up');
    await user.click(screen.getByRole('button', { name: 'Ask for ₹13,00,000' }));
    expect(screen.getByText('₹13 L with the supervisor')).toBeInTheDocument();
    page.unmount();

    session = RIYA;
    page = renderAt('?fitout=s4');
    await user.click(screen.getByRole('button', { name: 'Approve: ₹13,00,000 for stage 2' }));
    expect(screen.getByText(/approved, now with the business admin/, { selector: '[role=status]' })).toBeInTheDocument();
    page.unmount();

    page = renderAdmin('site&site=s4');
    expect(screen.getByText(/₹60,000 over the stage limit: Steel rates went up/)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Send back: ₹13,00,000 for stage 2' }));
    await sendBack('Share the new rate card');
    page.unmount();

    session = KABIR;
    page = renderAt('?fitout=s4');
    expect(screen.getByText('Business admin: Share the new rate card')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Open stage 2' }));
    expect(screen.getByLabelText(/Amount for Kaveri/)).toHaveValue('1300000');
    await user.click(screen.getByRole('button', { name: 'Ask for ₹13,00,000' }));
    page.unmount();
    session = RIYA;
    page = renderAt('?fitout=s4');
    await user.click(screen.getByRole('button', { name: 'Approve: ₹13,00,000 for stage 2' }));
    page.unmount();

    renderAdmin('sites');
    await user.click(screen.getByRole('button', { name: 'Review' }));
    // Closing the popup on top leaves the one under it open.
    await user.click(screen.getByRole('button', { name: 'Send back: ₹13,00,000 for stage 2' }));
    await user.click(within(screen.getByRole('dialog', { name: 'Send the payment back' })).getByRole('button', { name: 'Close' }));
    expect(screen.getByRole('dialog', { name: 'Waiting for you' })).toBeInTheDocument();
    // The stage can be looked at first, and the popup is still one click away.
    const waiting = within(screen.getByRole('region', { name: 'Jubilee Hills Road 36' }));
    await user.click(waiting.getByRole('button', { name: 'See stage 2' }));
    expect(within(screen.getByRole('dialog', { name: 'Jubilee Hills Road 36' })).getByText('Stage activities')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Close' }));
    await user.click(screen.getByRole('button', { name: 'Review' }));
    await user.click(screen.getByRole('button', { name: 'Approve and release: ₹13,00,000 for stage 2' }));
    expect(screen.getByText('Payment of ₹13,00,000 for stage 2 approved and released.')).toBeInTheDocument();
    expect(screen.getByText('₹1.21 Cr')).toBeInTheDocument(); // 1.08 Cr before it
  });

  it('lets the supervisor approve a finished stage or send it back, and choose the executive', async () => {
    const user = userEvent.setup();
    let page = renderAt('?fitout=s10'); // stage 3 is finished
    await user.click(screen.getByRole('button', { name: 'Send back: Stage 3 is finished' }));
    await user.type(screen.getByLabelText('Reason'), 'Second coat is patchy');
    await user.click(within(screen.getByRole('dialog', { name: 'Send stage 3 back' })).getByRole('button', { name: 'Send back' }));
    expect(screen.queryByRole('button', { name: 'Add daily update' })).toBeNull();
    page.unmount();

    session = KABIR; // Meera Nair is on this site
    page = renderAt('?fitout=s10');
    expect(screen.queryByRole('button', { name: 'Add daily update' })).toBeNull();
    expect(screen.queryByText('Riya Sharma: Second coat is patchy')).toBeNull();
    page.unmount();
    session = RIYA;
    page = renderAt('?fitout=s10');
    await user.selectOptions(screen.getByLabelText('Executive who fills in the daily updates'), 'Kabir Sethi');
    page.unmount();
    session = KABIR;
    page = renderAt('?fitout=s10');
    expect(screen.getByRole('button', { name: 'Add daily update' })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Send again: Stage 3 was sent back' }));
    page.unmount();
    session = RIYA;
    renderAt('?fitout=s10');
    await user.click(screen.getByRole('button', { name: 'Approve stage: Stage 3 is finished' }));
    await user.click(stageButton(/Interior finishes and carpentry/));
    expect(screen.getByText(/^Approved by Riya Sharma on/, { selector: '.fo-ok' })).toBeInTheDocument();
  });

  const issuePo = async (user) => {
    await user.click(screen.getByRole('button', { name: 'Issue PO for Baner Road' }));
    await user.selectOptions(screen.getByLabelText('Vendor for every stage'), 'Kaveri Contracts');
    await user.selectOptions(screen.getByLabelText(/Vendor for stage 4/), 'Northline Fitouts');
    await user.selectOptions(screen.getByLabelText('Site type'), 'Non-mall, 45 days');
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: /^(Issue PO|Send for approval)$/ }));
  };

  it('sends an executive’s PO to the project supervisor, who can send it back or approve it', async () => {
    const user = userEvent.setup();
    session = KABIR;
    let page = renderAt();
    await issuePo(user);
    expect(screen.getByText(/sent to the project supervisor for approval/)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Open the PO for Baner Road' }));
    expect(screen.queryByRole('button', { name: /^Approve PO/ })).toBeNull();
    page.unmount();

    session = RIYA;
    page = renderAt();
    await user.click(screen.getByRole('button', { name: 'Review the PO for Baner Road' }));
    expect(screen.queryByRole('region', { name: 'Progress' })).toBeNull();
    // They can put right what the executive chose before approving it.
    await user.selectOptions(screen.getByLabelText('Executive who fills in the daily updates'), 'Meera Nair');
    await user.click(screen.getByRole('button', { name: 'Change details' }));
    const details = within(screen.getByRole('dialog', { name: 'Change PO details' }));
    expect(details.getByRole('button', { name: 'Save' })).toBeDisabled();
    await user.selectOptions(details.getByLabelText('Site type'), 'Mall');
    expect(details.getByText(/^Every date follows the site type\. Handover becomes /)).toBeInTheDocument();
    await user.selectOptions(details.getByLabelText('Brand'), 'GOT');
    await user.click(details.getByRole('button', { name: 'Save' }));
    expect(screen.getByText('Site type changed from Non-mall to Mall. Brand changed from BTC to GOT.')).toBeInTheDocument();
    expect(screen.getByText(/^Kaveri Contracts and Northline Fitouts\. Mall, 60 days from .*, GOT\. Sent by Kabir Sethi/)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Send back: PO S-201/1 for ₹26,50,000' }));
    await user.type(screen.getByLabelText('Reason'), 'Use one vendor');
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Send back' }));
    expect(screen.getByText('Sent back by Riya Sharma: Use one vendor')).toBeInTheDocument();
    page.unmount();

    session = KABIR;
    page = renderAt();
    await issuePo(user);
    page.unmount();
    session = RIYA;
    renderAt('?fitout=s1');
    await user.click(screen.getByRole('button', { name: 'Approve PO: PO S-201/2 for ₹26,50,000' }));
    expect(screen.getByLabelText('Executive who fills in the daily updates')).toHaveDisplayValue('Kabir Sethi');
    await user.click(stageButton(/Equipment, fixtures/));
    expect(screen.getByLabelText('Vendor for this stage')).toHaveDisplayValue('Northline Fitouts');
  });

  it('gives a PO a number, and lets the supervisor change it or delete the PO while nothing is paid', async () => {
    const user = userEvent.setup();
    let page = renderAt();
    await user.click(screen.getByRole('button', { name: 'Issue PO for Baner Road' }));
    const form = within(screen.getByRole('dialog'));
    expect(form.getByText('S-201')).toBeInTheDocument();
    expect(form.getByLabelText('PO number')).toHaveValue('S-201/1');
    // Filled in from the site, all but whether it is a mall. That has to be chosen, and gives the dates.
    expect([form.getByLabelText('Brand'), form.getByLabelText('Executive for the daily updates'), form.getByLabelText('Site type')].map((x) => x.selectedOptions[0].textContent)).toEqual(['BTC', 'Meera Nair', 'Choose']);
    expect(form.getByLabelText('Site type')).toBeInvalid();
    expect(form.getByText('Choose the site type to see the dates.')).toBeInTheDocument();
    await user.selectOptions(form.getByLabelText('Site type'), 'Mall, 60 days');
    expect(form.getByText(/^Handover/)).toBeInTheDocument();
    fireEvent.change(form.getByLabelText('PO number'), { target: { value: ' PO-9001 ' } });
    await user.selectOptions(form.getByLabelText('Vendor for every stage'), 'Kaveri Contracts');
    await user.selectOptions(form.getByLabelText('Executive for the daily updates'), 'Kabir Sethi');
    await user.click(form.getByRole('button', { name: 'Issue PO' }));
    expect(screen.getByText('PO-9001 for Baner Road issued to Kaveri Contracts.')).toBeInTheDocument();
    fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'po-9001' } });
    expect(screen.getAllByRole('button', { name: /^Details of/ })).toHaveLength(1);
    page.unmount();

    page = renderAt('?fitout=s3'); // ₹1,42,000 was paid on this one
    const po = () => within(screen.getByRole('region', { name: 'PO' }));
    expect(po().queryByRole('button', { name: 'Delete PO' })).toBeNull();
    expect(po().getByText(/^₹1,42,000 was paid on this PO, so it cannot be deleted/)).toBeInTheDocument();
    await user.click(po().getByRole('button', { name: 'Change details' }));
    fireEvent.change(screen.getByLabelText('PO number'), { target: { value: 'BT/77' } });
    await user.click(screen.getByRole('button', { name: 'Save' }));
    expect(po().getByRole('heading', { name: 'PO BT/77' })).toBeInTheDocument();
    page.unmount();

    session = KABIR;
    page = renderAt('?fitout=s1');
    expect(po().queryByRole('button')).toBeNull();
    page.unmount();
    session = RIYA;
    page = renderAt('?fitout=s1');
    await user.click(po().getByRole('button', { name: 'Delete PO' }));
    const ask = within(screen.getByRole('dialog', { name: 'Delete PO-9001?' }));
    expect(ask.getByRole('button', { name: 'Delete PO' })).toBeDisabled();
    fireEvent.change(ask.getByLabelText('Reason'), { target: { value: 'Wrong vendor' } });
    await user.click(ask.getByRole('button', { name: 'Delete PO' }));
    expect(screen.getByText('PO-9001 deleted: Wrong vendor. Baner Road is ready for a PO again.')).toBeInTheDocument();
    expect(screen.getByText('PO deleted by Riya Sharma: Wrong vendor')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Issue PO for Baner Road' }));
    expect(screen.getByLabelText('PO number')).toHaveValue('PO-9002');
    page.unmount();
  });

  it('says beforehand which dates another site type gives, with overdue work counted', async () => {
    const user = userEvent.setup();
    renderAt('?fitout=s4'); // demolition is past its date, but only on the shorter plan of a non-mall
    for (const type of ['Mall', 'Non-mall']) {
      await user.click(screen.getByRole('button', { name: 'Change details' }));
      await user.selectOptions(screen.getByLabelText('Site type'), type);
      const [, handover, launch] = screen.getByText(/^Every date follows/).textContent.match(/becomes (.+) and launch (.+)\.$/);
      await user.click(screen.getByRole('button', { name: 'Save' }));
      const dates = within(screen.getByRole('region', { name: 'Project dates' }));
      expect(dates.getByText('Handover').nextElementSibling).toHaveTextContent(handover);
      expect(dates.getByText('Launch').nextElementSibling).toHaveTextContent(launch);
    }
  });

  it('changes the vendor of a stage that is finished and paid, and pays the new one inside the same limit', async () => {
    const user = userEvent.setup();
    let page = renderAt('?fitout=s4'); // stage 1 was paid ₹9,30,000, with a limit of ₹1,55,000
    const paid = 'Kaveri Contracts';
    await user.click(screen.getByRole('button', { name: 'Change vendor' }));
    const form = within(screen.getByRole('dialog', { name: 'Change vendor' }));
    expect(form.getByLabelText('Stages')).toHaveDisplayValue('Every stage');
    await user.selectOptions(form.getByLabelText('Stages'), 'Stage 1, Site mobilisation and demolition');
    expect(form.getByText(new RegExp(`^With ${paid} now`))).toBeInTheDocument();
    await user.selectOptions(form.getByLabelText('New vendor'), paid);
    expect(form.getByText(`${paid} already has this stage.`)).toBeInTheDocument();
    await user.selectOptions(form.getByLabelText('New vendor'), 'Northline Fitouts');
    await user.click(form.getByRole('button', { name: 'Change vendor' }));
    expect(screen.getByText(`Vendor of stage 1 changed from ${paid} to Northline Fitouts.`)).toBeInTheDocument();
    page.unmount();

    session = KABIR;
    page = renderAt('?fitout=s4');
    await user.click(stageButton(/Site mobilisation/));
    expect(screen.getByText(new RegExp(`^paid to ${paid} on .*, before Northline Fitouts took the stage over$`))).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText(/Amount for Northline Fitouts/), { target: { value: '10000' } });
    expect(screen.getByText(/₹7,85,000 over this stage's limit of ₹1,55,000/)).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText(/Why it is over the limit/), { target: { value: 'Second round of debris' } });
    await user.click(screen.getByRole('button', { name: 'Ask for ₹10,000' }));
    page.unmount();
    session = RIYA;
    page = renderAt('?fitout=s4');
    await user.click(screen.getByRole('button', { name: 'Approve: ₹10,000 for stage 1' }));
    page.unmount();
    renderAdmin('vendors');
    await user.click(screen.getByRole('button', { name: paid }));
    expect(within(screen.getByRole('dialog', { name: paid })).getByText(/Jubilee Hills Road 36/).closest('li')).toHaveTextContent('₹9.3 L paid');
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
    ['Late · 1 day', '4% done', '30% paid', '₹7.75 L over limit'].forEach((t) => expect(card('Jubilee Hills Road 36').getByText(t)).toBeInTheDocument());
    expect(card('Jubilee Hills Road 36').getByRole('img', { name: 'Stage 1 of 5' })).toBeInTheDocument();
    expect(card('Park Street').getByText('PO waiting for approval')).toBeInTheDocument();
    // The two totals show what they are made of; their lines add up to them.
    const rupees = (name) => within(screen.getByRole('dialog', { name })).getAllByRole('button', { name: /₹/ })
      .reduce((n, b) => n + Number(b.lastElementChild.previousElementSibling.textContent.replace(/\D/g, '')), 0);
    await user.click(all.getByRole('button', { name: /^Budget left/ }));
    expect(rupees('Budget left')).toBe(25590000 - 10836000);
    await user.click(screen.getByRole('button', { name: 'Close' }));
    await user.click(all.getByRole('button', { name: /^Paid to vendors/ }));
    expect(rupees('Paid to vendors')).toBe(10836000);
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: /^Jubilee Hills Road 36Stage 1/ }));
    expect(within(screen.getByRole('dialog', { name: 'Jubilee Hills Road 36' })).getByRole('button', { name: /^1?Site mobilisation/, expanded: true })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Close' }));
    await user.click(all.getByRole('button', { name: /^Over stage limits/ }));
    expect(cards()).toHaveLength(2);
    await user.click(screen.getByRole('button', { name: 'Over stage limits, clear this filter' }));
    expect(cards()).toHaveLength(12);
    await user.click(screen.getByRole('button', { name: 'Late 3' }));
    expect(cards()).toHaveLength(3);
    await user.click(screen.getByRole('button', { name: 'Table' }));
    expect(screen.getByRole('row', { name: /Saket Citywalk\s?S-174 · PO S-174\/1 · New Delhi · Mall\s?Kabir Sethi Late · 6 days 58% 32% / })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Jubilee Hills Road 36' }));
    const drawer = within(screen.getByRole('dialog', { name: 'Jubilee Hills Road 36' }));
    ['₹31 L', '₹21.7 L', '1 day past its date', 'Waiting for stage 1', '₹9.3 L paid · over limit'].forEach((t) => expect(drawer.getByText(t)).toBeInTheDocument());
    await user.click(drawer.getByText('Site mobilisation and demolition'));
    expect(drawer.getByText('Demolition and malba removal').closest('li')).toHaveTextContent('60% done');
    await user.click(drawer.getByRole('link', { name: 'Open site' }));
    expect(screen.getByRole('heading', { level: 2, name: 'Jubilee Hills Road 36' })).toBeInTheDocument();
    // Daily updates are there to read, one click away, and nothing in them can be changed.
    await user.click(screen.getByRole('button', { name: /^Daily updates/ }));
    expect(within(screen.getByRole('dialog', { name: 'Daily updates' })).queryByRole('button', { name: /Fill in|Change/ })).toBeNull();
  });

  it('records how much of each activity is done, asks for extra days when due work is not finished, and tells the business admin', async () => {
    const user = userEvent.setup();
    session = KABIR;
    const page = renderAt('?fitout=s3'); // day 17: 1.2 saved a day, 2.2 lost one, 2.4 ends today
    expect(screen.getByText('On time')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Add daily update' }));
    const row = within(screen.getByText('Flooring tile works and sub-base prep', { selector: 'b' }).closest('li'));
    expect(row.getByText('Due today')).toBeInTheDocument();
    fireEvent.change(row.getByLabelText(/^Percent done of/), { target: { value: '80' } });
    const days = row.getByLabelText(/how many more days/);
    expect(days).toHaveValue(1);
    fireEvent.change(days, { target: { value: '3' } });
    expect(row.getByText(/moves later work 3 days later/)).toBeInTheDocument();
    const reason = row.getByLabelText(/Reason for the extra days/);
    expect(reason).toBeRequired();
    await user.type(reason, 'Tiles short by one box');
    await user.type(screen.getByLabelText(/People on site/), '9');
    await user.click(screen.getByRole('button', { name: 'Save update' }));
    expect(screen.getByText('Late · 3 days')).toBeInTheDocument();
    // 2.1, 2.2 and 2.3 are finished and 2.4 is at 80%: 380 of 900 for a stage worth 40%, and stage 1 is done.
    expect(screen.getByRole('region', { name: 'Progress' })).toHaveTextContent('Work done22%');
    await user.click(stageButton(/Civil and MEP/));
    expect(screen.getByText('Flooring tile works and sub-base prep').closest('li')).toHaveTextContent('80% done');
    // Changing the same day's update replaces the days, it does not add them again.
    await user.click(screen.getByRole('button', { name: 'Change today’s update' }));
    await user.click(screen.getByRole('button', { name: 'Save changes' }));
    expect(screen.getByText('Late · 3 days')).toBeInTheDocument();
    page.unmount();
    renderAdmin('notices');
    await user.click(screen.getByRole('button', { name: 'Indiranagar 12th Main' }));
    expect(within(screen.getByRole('dialog')).getAllByText(/Tiles short by one box\. The site is 3 days late/)).toHaveLength(1);
    await user.click(screen.getByRole('button', { name: 'Close' }));
    const open = Number(screen.getByRole('button', { name: /^Open \d/ }).textContent.replace(/\D/g, ''));
    await user.click(screen.getByRole('button', { name: 'Close the notification about Indiranagar 12th Main: The site is 3 days late' }));
    expect(screen.queryByRole('button', { name: 'Indiranagar 12th Main' })).toBeNull();
    expect(screen.getByRole('button', { name: `Open ${open - 1}` })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /^Closed \d/ }));
    expect(screen.getByRole('button', { name: 'Indiranagar 12th Main' }).closest('li')).toHaveTextContent('Closed');
  });

  it('shows what is known about a site as buttons, and exactly where it lost days', async () => {
    const user = userEvent.setup();
    renderAt('');
    const site = (name) => within(screen.getByRole('button', { name: `Details of ${name}` }).closest('li'));
    // The Blue Tokai executive of the site is one of them.
    await user.click(site('Koramangala 5th Block').getByRole('button', { name: 'Meera Nair, executive' }));
    expect(screen.queryByRole('button', { name: 'Details of Saket Citywalk' })).toBeNull();
    await user.click(site('Koramangala 5th Block').getByRole('button', { name: 'Meera Nair, executive' }));
    await user.click(site('Saket Citywalk').getByRole('button', { name: 'New Delhi' }));
    expect(screen.queryByRole('button', { name: 'Details of Lower Parel Arcade' })).toBeNull();
    await user.click(site('Saket Citywalk').getByRole('button', { name: 'New Delhi' }));
    expect(site('Lower Parel Arcade').getByRole('button', { name: '₹12.9 L over stage 1 limit' })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Details of Saket Citywalk' }));
    const box = within(screen.getByRole('dialog', { name: 'Saket Citywalk' }));
    expect(box.getByText(/^Launch is 6 days late: .* 8 days lost and 2 days saved so far\./)).toBeInTheDocument();
    expect(box.getAllByText(/^\d days? (lost|saved)$/).map((x) => x.textContent)).toEqual(['5 days lost', '3 days lost', '2 days saved']);
    await user.click(box.getByRole('button', { name: /Waterproofing.*The pond test failed at the drain/ }));
    expect(screen.getByRole('heading', { level: 1, name: 'Saket Citywalk' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Civil and MEP/, expanded: true })).toBeInTheDocument();
  });

  it('fills in a missed day as things stood then, and pulls later work forward when it finished early', async () => {
    const user = userEvent.setup();
    session = KABIR;
    renderAt('?fitout=s4&tab=report'); // day 5: 1.2 was due yesterday, and yesterday has no update
    expect(screen.getByText('Late · 1 day')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /^Fill in/ }));
    await user.click(screen.getByRole('button', { name: /^Mark finished: Demolition/ }));
    await user.type(screen.getByLabelText(/People on site/), '9');
    await user.click(screen.getByRole('button', { name: 'Save update' }));
    expect(screen.getByText('On time')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Add daily update' }));
    await user.click(screen.getByRole('button', { name: /^Mark finished: Civil masonry/ })); // 1 day instead of 3
    await user.type(screen.getByLabelText(/People on site/), '9');
    await user.click(screen.getByRole('button', { name: 'Save update' }));
    expect(screen.getByText('2 days ahead')).toBeInTheDocument();
  });

  it('lists only work that can have started, and lets someone report later work early', async () => {
    const user = userEvent.setup();
    session = KABIR;
    renderAt('?fitout=s4'); // 1.2 was due yesterday and nobody said it is finished
    await user.click(screen.getByRole('button', { name: 'Add daily update' }));
    const listed = () => screen.getAllByRole('slider', { name: /^How much of/ }).map((x) => x.getAttribute('aria-label'));
    expect(listed()).toEqual(['How much of Demolition and malba removal is done']);
    expect(screen.getByLabelText(/how many more days/)).toHaveValue(2);
    await user.selectOptions(screen.getByLabelText('Update another activity'), '2.1');
    expect(listed()).toHaveLength(2);
  });

  it('starts over instead of failing on sample data saved by an older version', () => {
    renderAdmin('sites').unmount();
    const key = 'zm:fitout-sample';
    const saved = JSON.parse(window.localStorage.getItem(key));
    window.localStorage.setItem(key, JSON.stringify({ ...saved, v: saved.v - 1, sites: saved.sites.map(({ signoff, ...s }) => ({ ...s, was: signoff })) }));
    renderAdmin('sites');
    expect(screen.getByText('₹1.08 Cr')).toBeInTheDocument();
  });

  it('shows NSO items in the checklist and lets Projects tick them', async () => {
    const user = userEvent.setup();
    renderAt('?fitout=s3&tab=checklist');
    await user.click(screen.getByRole('button', { name: 'NSO' }));
    await user.click(screen.getByRole('checkbox', { name: /Google Maps onboarding/ }));
    expect(screen.getByRole('checkbox', { name: /Google Maps onboarding.*by Riya Sharma/ })).toBeChecked();
  });

  it('asks for every detail of a vendor, and lets the project team choose them', async () => {
    const user = userEvent.setup();
    const admin = renderAdmin('vendors');
    await user.click(screen.getByRole('button', { name: 'Add vendor' }));
    const add = within(screen.getByRole('dialog'));
    const type = async (label, text) => { await user.clear(add.getByLabelText(label)); await user.type(add.getByLabelText(label), text); };
    const save = add.getByRole('button', { name: 'Add vendor' });
    await type('Vendor name', 'sample interiors');
    expect(add.getByText('Sample Interiors is already in the list.')).toBeInTheDocument();
    expect(save).toBeDisabled();
    await type('Vendor name', ' Test Fitouts ');
    await user.click(save);
    expect(screen.getByRole('dialog')).toBeInTheDocument(); // the other details are missing
    await type('Vendor code', 'Vend/0009');
    await user.selectOptions(add.getByLabelText('Zone'), 'West');
    await type('Contact person', 'Test Person');
    await type('Contact phone', '00000 00009');
    await type('Email', 'test@example.com');
    await type('GST number', '27bbbbb0009b1z9');
    expect(add.getByLabelText('PAN')).toHaveValue('BBBBB0009B');
    await type('PAN', 'CCCCC0009C');
    expect(add.getByLabelText(/PAN/, { selector: 'input' })).toHaveAccessibleDescription('The GST number contains BBBBB0009B.');
    await type('PAN', 'BBBBB0009B');
    await type('Registered address', '9 Sample Street');
    await user.click(save);
    expect(screen.getByText('Test Fitouts added. The project team can now choose them.')).toBeInTheDocument();
    await user.click(within(screen.getByRole('button', { name: 'Options for Northline Fitouts' }).nextElementSibling).getByText('Remove'));
    await user.click(screen.getByRole('button', { name: 'Remove vendor' }));
    expect(screen.queryByRole('button', { name: 'Northline Fitouts' })).toBeNull();
    await user.click(within(screen.getByRole('button', { name: 'Options for Sample Interiors' }).nextElementSibling).getByText('Remove'));
    await user.click(screen.getByRole('button', { name: 'Remove vendor' }));
    await user.click(screen.getByRole('button', { name: 'Add back Sample Interiors' }));
    admin.unmount();

    renderAt();
    await user.click(screen.getByRole('button', { name: 'Issue PO for Baner Road' }));
    expect(within(screen.getByLabelText('Vendor for every stage')).getAllByRole('option').map((o) => o.textContent)).toEqual(['Choose a vendor', 'Sample Interiors', 'Kaveri Contracts', 'Test Fitouts']);
  });

  it('keeps a vendor’s sites and payments when their name changes', async () => {
    const user = userEvent.setup();
    renderAdmin('vendors');
    await user.click(screen.getByRole('button', { name: 'Kaveri Contracts' }));
    const drawer = within(screen.getByRole('dialog', { name: 'Kaveri Contracts' }));
    const [before] = drawer.getAllByRole('list').map((x) => x.textContent);
    await user.click(drawer.getByRole('button', { name: 'Edit details' }));
    const name = screen.getByLabelText('Vendor name');
    await user.clear(name);
    await user.type(name, 'Kaveri Works');
    await user.click(screen.getByRole('button', { name: 'Save details' }));
    const after = within(screen.getByRole('dialog', { name: 'Kaveri Works' }));
    expect(after.getAllByRole('list')[0].textContent).toBe(before);
    // A site opens over the vendor, with a way back.
    await user.click(after.getByRole('button', { name: /Koregaon Park Lane 6/ }));
    await user.click(screen.getByRole('button', { name: 'Back to Kaveri Works' }));
    expect(screen.getAllByRole('dialog')).toHaveLength(1);
  });

  it('uses a changed template for new POs, and leaves sites under way on theirs', async () => {
    const user = userEvent.setup();
    const admin = renderAdmin('stages');
    const press = (name) => user.click(screen.getByRole('button', { name }));
    const pick = (row, item) => user.click(within(screen.getByRole('button', { name: `Options for ${row}` }).nextElementSibling).getByText(item));
    // Fills in the popup that is open, and applies it.
    const fill = async (values, yes) => {
      const popup = within(screen.getByRole('dialog'));
      Object.entries(values).forEach(([label, value]) => fireEvent.change(popup.getByLabelText(label), { target: { value } }));
      await user.click(popup.getByRole('button', { name: yes }));
    };
    await pick('Site mobilisation and demolition', 'Edit');
    await fill({ 'Progress limit %': '10' }, 'Apply changes');
    expect(screen.getByText('Progress limits 105%')).toBeInTheDocument();
    expect(screen.getByText('Progress limits total 105%. They must total 100%.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled();
    await pick('Civil and MEP first fix', 'Edit');
    await fill({ 'Progress limit %': '35' }, 'Apply changes');
    await press('Add activity');
    await fill({ Name: 'Site survey', 'Non-mall days': '1', 'Mall days': '1', Weight: '2' }, 'Add activity');
    expect(screen.getByText('Site survey').closest('li')).toHaveTextContent('Share 50%'); // 2 of 1 + 1 + 2
    // A new stage goes before the one that ends with the launch.
    await press('Add stage');
    await fill({ Name: 'Snagging', 'Progress limit %': '1', 'Planned payment %': '0' }, 'Add stage');
    expect(screen.getAllByRole('button', { expanded: false }).at(-1)).toHaveTextContent('Quality audits, handover and launch');
    await pick('Snagging', 'Remove');
    await fill({}, 'Remove stage');
    await press('Daily report');
    await press('Add question');
    await fill({ Name: 'Weather', 'Answer type': 'text' }, 'Add question');
    await press('Save');
    expect(screen.getByText(/Template version 2 saved/)).toBeInTheDocument();
    admin.unmount();

    session = KABIR;
    const old = renderAt('?fitout=s3');
    await user.click(screen.getByRole('button', { name: 'Add daily update' }));
    expect(screen.queryByLabelText('Weather')).toBeNull();
    expect(screen.getByText(/Template version 1/)).toBeInTheDocument();
    old.unmount();

    session = RIYA;
    renderAt();
    await user.click(screen.getByRole('button', { name: 'Issue PO for Baner Road' }));
    await user.selectOptions(screen.getByLabelText('Site type'), 'Non-mall, 46 days');
    await user.selectOptions(screen.getByLabelText('Vendor for every stage'), 'Kaveri Contracts');
    await user.selectOptions(screen.getByLabelText('Executive for the daily updates'), 'Meera Nair');
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Issue PO' }));
    await user.click(screen.getByRole('button', { name: 'Baner Road' }));
    expect(screen.getByText(/Template version 2/)).toBeInTheDocument();
    await user.click(stageButton(/^.*Site mobilisation/));
    expect(screen.getByText('Site survey')).toBeInTheDocument();
    expect(stageButton(/Civil and MEP/)).toHaveTextContent('₹9.28 L limit'); // 35% of ₹26.5 L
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
