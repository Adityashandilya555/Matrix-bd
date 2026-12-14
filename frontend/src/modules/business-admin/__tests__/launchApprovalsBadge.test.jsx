// skipcq: JS-0833
// The sidebar's Launch Approvals badge.
//
// The count has to come from the portal shell, not from the tab: the whole point
// is knowing how many sites need action WITHOUT opening the tab. It counts only
// the statuses where the ball is in the admin's court, so a queue full of sites
// parked with the executive or supervisor reads as zero rather than as work.
import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';

vi.mock('../../../services/api/authToken.js', () => ({ getAuthToken: () => 'a.token.here' }));
vi.mock('../jwt.js', () => ({ decodeJwtPayload: () => ({ workspace_name: 'Acme' }) }));

const TeamDashboard = (await import('../TeamDashboard.jsx')).default;
const { LAUNCH_ACTIONABLE_STATUSES } = await import('../launch/LaunchApprovalTab.jsx');

const emptyList = () => Promise.resolve([]);

const item = (over = {}) => ({
  site_id: 's1', site_code: 'CA-1', site_name: 'Powai', city: 'Mumbai',
  status: 'pending_admin_review', ...over,
});

// Mirrors the endpoint the badge actually calls: it asks for the actionable
// statuses only, with limit 1, and the backend counts the FILTERED set before
// paging. Handing back the whole queue instead would let a client-side count
// keep passing — which is the thing the server count replaced.
const mount = (launchItems) => {
  const actionable = launchItems.filter((i) => LAUNCH_ACTIONABLE_STATUSES.includes(i.status));
  const listLaunchQueue = vi.fn(
    () => Promise.resolve({ items: actionable.slice(0, 1), total: actionable.length }),
  );
  const fetchers = {
    listDeliverables: emptyList, listGfc: emptyList, listFinance: emptyList,
    listBudget: emptyList, listQualityAudit: emptyList, listClosure: emptyList,
    listExecutiveReqs: emptyList, listOrg: emptyList, listSites: emptyList,
    listSupervisors: emptyList, listPendingObservers: emptyList, listActiveObservers: emptyList,
    getObserverCode: () => Promise.resolve('ABC12345'),
    listLaunchQueue,
  };
  render(<TeamDashboard onLogout={vi.fn()} fetchers={fetchers} workspaceName="Acme" />);
  return listLaunchQueue;
};

const navItem = async () => (await screen.findByRole('button', { name: /Launch Approvals/i }));

beforeEach(() => { vi.clearAllMocks(); });

describe('Launch Approvals sidebar badge', () => {
  it('counts the sites waiting on the admin', async () => {
    mount([
      item(),
      item({ site_id: 's2', status: 'pending_admin_final' }),
      item({ site_id: 's3', status: 'ready_to_launch' }),
    ]);

    await waitFor(async () => expect(within(await navItem()).getByText('3')).toBeTruthy());
  });

  it('ignores sites parked with the executive, the supervisor, or already launched', async () => {
    const listLaunchQueue = mount([
      item({ status: 'under_exec_review' }),
      item({ site_id: 's2', status: 'under_supervisor_review' }),
      item({ site_id: 's3', status: 'launched' }),
    ]);

    // Nothing actionable — the item renders without a badge at all.
    await waitFor(() => expect(listLaunchQueue).toHaveBeenCalled());
    expect(within(await navItem()).queryByText(/^[0-9]+$/)).toBeNull();
  });

  it('reads the server count, so it stays exact past one page of the queue', async () => {
    // The endpoint pages at 500 by default. Counting the rows it returned
    // undercounted any queue longer than that — and the badge exists precisely
    // to be trusted without opening the tab. `total` is counted server-side,
    // before paging, so one row is enough to carry a count of 620.
    const listLaunchQueue = vi.fn(() => Promise.resolve({ items: [item()], total: 620 }));
    render(<TeamDashboard onLogout={vi.fn()} workspaceName="Acme" fetchers={{
      listDeliverables: emptyList, listGfc: emptyList, listFinance: emptyList,
      listBudget: emptyList, listQualityAudit: emptyList, listClosure: emptyList,
      listExecutiveReqs: emptyList, listOrg: emptyList, listSites: emptyList,
      listSupervisors: emptyList, listPendingObservers: emptyList, listActiveObservers: emptyList,
      getObserverCode: () => Promise.resolve('ABC12345'),
      listLaunchQueue,
    }} />);

    await waitFor(async () => expect(within(await navItem()).getByText('620')).toBeTruthy());
  });

  it('renders the item without a badge when the queue cannot be read', async () => {
    // No listLaunchQueue in the injected set (the dev preview's shape).
    render(<TeamDashboard onLogout={vi.fn()} workspaceName="Acme" fetchers={{
      listDeliverables: emptyList, listGfc: emptyList, listFinance: emptyList,
      listBudget: emptyList, listQualityAudit: emptyList, listClosure: emptyList,
      listExecutiveReqs: emptyList, listOrg: emptyList, listSites: emptyList,
      listSupervisors: emptyList, listPendingObservers: emptyList, listActiveObservers: emptyList,
      getObserverCode: () => Promise.resolve('ABC12345'),
    }} />);

    expect(within(await navItem()).queryByText(/^[0-9]+$/)).toBeNull();
  });

  it('counts vendor POs and joining people on the Vendors item and in the attention line', async () => {
    render(<TeamDashboard onLogout={vi.fn()} workspaceName="Acme" fetchers={{
      listDeliverables: emptyList, listGfc: emptyList, listFinance: emptyList,
      listBudget: emptyList, listQualityAudit: emptyList, listClosure: emptyList,
      listExecutiveReqs: emptyList, listOrg: emptyList, listSites: emptyList,
      listSupervisors: emptyList, listPendingObservers: emptyList, listActiveObservers: emptyList,
      listVendorWaiting: () => Promise.resolve({ items: [], total: 2 }),
    }} />);
    expect(await screen.findByText('2 vendor approvals')).toBeTruthy();
    expect(within(screen.getByRole('button', { name: /^Vendors/ })).getByText('2')).toBeTruthy();
  });
});
