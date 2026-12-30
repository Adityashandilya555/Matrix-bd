import React from 'react';
import TeamDashboard, { REAL_FETCHERS } from '../TeamDashboard.jsx';
import FitoutAdmin from '../../project/fitout/FitoutAdmin.jsx';
import { mockFetchers } from './mockApprovalData.js';

// Dev-only harness: renders the full Approval Center with mock data so the UI can
// be reviewed/screenshotted without a backend or a real business_admin login.
// Mounted on a DEV-only route (#/business-admin-preview) in AppRouter.jsx.
export default function ApprovalCenterPreview() {
  // `?live` swaps to the real API (useful when a backend is running locally).
  const query = new URLSearchParams(window.location.hash.split('?')[1] || '');
  const live = query.get('live') === '1';
  return (
    <TeamDashboard
      workspaceName="Blue Tokai Coffee"
      fetchers={live ? REAL_FETCHERS : mockFetchers}
      initialTab={query.get('tab') || undefined}
      vendorsTab={live ? undefined : FitoutAdmin}
      onLogout={() => console.log('[preview] sign out triggered')}
    />
  );
}
