// skipcq: JS-0833
// Vendors do not sign in, so no login link shows or reaches the Vendor side.
import React from 'react';
import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Routes, Route, useLocation } from 'react-router-dom';

const checkAccountState = vi.fn();
vi.mock('../../../services/api/supabaseAuth.js', () => ({
  getWorkspaceBranding: vi.fn().mockResolvedValue({ found: true, name: 'Blue Tokai', logo_url: null }),
  checkAccountState: (...a) => checkAccountState(...a),
  signInWithWorkspaceCode: vi.fn(), signupAsVendor: vi.fn(), signupAsSupervisor: vi.fn(), signupAsExecutive: vi.fn(), signupAsObserver: vi.fn(),
  setupPassword: vi.fn(), requestPasswordReset: vi.fn(), completePasswordReset: vi.fn(),
  PendingApprovalError: class extends Error {}, InvalidCredentialsError: class extends Error {},
}));

const { default: BrandedLoginPage } = await import('../BrandedLoginPage.jsx');

const CODE = 'BTOKAI-4F8A1C9E2B7D60A3';
function Where() { return <p data-testid="where">{useLocation().pathname}</p>; }
const renderAt = (path) => render(
  <MemoryRouter initialEntries={[path]}>
    <Routes><Route path="/login/:code/:side?" element={<><BrandedLoginPage /><Where /></>} /></Routes>
  </MemoryRouter>,
);

describe('login while the vendor side is hidden', () => {
  it.each(['', '/retail', '/vendor', '/partner'])('/login/CODE%s is the Matrix sign-in, with no mention of vendors', async (side) => {
    renderAt(`/login/${CODE}${side}`);
    expect(await screen.findByLabelText('Work email')).toBeInTheDocument();
    expect(screen.getByTestId('where')).toHaveTextContent(`/login/${CODE}/retail`);
    expect(screen.queryByText(/vendor/i)).toBeNull();
  });

  it('tells a vendor account to ask the business admin, without a way across', async () => {
    const user = userEvent.setup();
    checkAccountState.mockResolvedValue('vendor_account');
    renderAt(`/login/${CODE}`);
    await user.type(await screen.findByLabelText('Work email'), 'owner@shreeji.example');
    await user.click(screen.getByRole('button', { name: 'Continue' }));
    expect(await screen.findByText(/vendors do not sign in here/i)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /vendor login/i })).toBeNull();
  });
});
