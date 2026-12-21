// skipcq: JS-0833
// MoneyInput: rupee amounts take digits (and one decimal point) only. Pins the
// reason it exists — people typed "25L" — and the mark shown when they do.
import React from 'react';
import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import MoneyInput, { MONEY_INVALID_MESSAGE, MONEY_SMALL_MESSAGE, cleanPastedMoney, isMoneyText } from '../MoneyInput.jsx';
import RentTermsForm from '../../rent/RentTermsForm.jsx';

function Controlled({ initial = '', onValue = () => {} }) {
  const [v, setV] = React.useState(initial);
  return (
    <MoneyInput
      aria-label="Amount"
      value={v}
      onChange={(e) => { setV(e.target.value); onValue(e.target.value); }}
    />
  );
}

describe('MoneyInput rules', () => {
  it('accepts digits and at most one decimal point with two places', () => {
    for (const ok of ['', '0', '2500000', '125000.5', '99.99', '12.']) expect(isMoneyText(ok)).toBe(true);
    for (const bad of ['25L', '1.5Cr', '-500', '1e5', '1,000', '2 5', '1.234', '1.2.3', '+5', '.', '.5']) expect(isMoneyText(bad)).toBe(false);
  });

  it('cleans separators out of a paste but refuses letters', () => {
    expect(cleanPastedMoney('25,00,000')).toBe('2500000');
    expect(cleanPastedMoney('₹ 2,500,000.50')).toBe('2500000.50');
    expect(cleanPastedMoney('25L')).toBeNull();
    expect(cleanPastedMoney('-500')).toBeNull();
  });
});

describe('MoneyInput', () => {
  it('blocks letters while typing and shows the invalid mark', async () => {
    const user = userEvent.setup();
    const onValue = vi.fn();
    render(<Controlled onValue={onValue} />);
    const box = screen.getByLabelText('Amount');
    await user.type(box, '25L');
    expect(box).toHaveValue('25');
    expect(box).toHaveAttribute('aria-invalid', 'true');
    expect(screen.getByRole('alert')).toHaveTextContent(MONEY_INVALID_MESSAGE);
    expect(onValue).toHaveBeenLastCalledWith('25');
  });

  it('clears the mark on the next valid keystroke and on blur', async () => {
    const user = userEvent.setup();
    render(<Controlled />);
    const box = screen.getByLabelText('Amount');
    await user.type(box, '2x');
    expect(screen.getByRole('alert')).toBeInTheDocument();
    await user.type(box, '5');
    expect(box).toHaveValue('25');
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    await user.type(box, 'L');
    expect(screen.getByRole('alert')).toBeInTheDocument();
    await user.type(box, '00');
    await user.tab();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(box).not.toHaveAttribute('aria-invalid');
  });

  it('marks an amount typed in lakhs on leaving the box, and stays quiet while typing', async () => {
    const user = userEvent.setup();
    render(<Controlled />);
    const box = screen.getByLabelText('Amount');
    await user.type(box, '2.40');
    expect(box).not.toHaveAttribute('aria-invalid');
    await user.tab();
    expect(screen.getByRole('alert')).toHaveTextContent(MONEY_SMALL_MESSAGE);
    expect(box).toHaveAttribute('aria-invalid', 'true');
    await user.click(box); // back in the box: quiet again
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(box).not.toHaveAttribute('aria-invalid');
    await user.clear(box);
    await user.type(box, '240000');
    await user.tab();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(box).not.toHaveAttribute('aria-invalid');
  });

  it('marks a small amount saved earlier, but not 0 or a read-only box', () => {
    render(<><MoneyInput aria-label="Old" value={2.4} /><MoneyInput aria-label="None" value={0} /><MoneyInput aria-label="Locked" value={2.4} readOnly /></>);
    expect(screen.getByLabelText('Old')).toHaveAttribute('aria-invalid', 'true');
    expect(screen.getByLabelText('Old')).toHaveAccessibleDescription(MONEY_SMALL_MESSAGE);
    expect(screen.getByLabelText('None')).not.toHaveAttribute('aria-invalid');
    expect(screen.getByLabelText('Locked')).not.toHaveAttribute('aria-invalid');
  });

  it('refuses a minus sign, a comma, "e" and a second decimal point', async () => {
    const user = userEvent.setup();
    render(<Controlled />);
    const box = screen.getByLabelText('Amount');
    await user.type(box, '-1,0e0.5.5');
    expect(box).toHaveValue('100.55');
  });

  it('pastes "25,00,000" as 2500000 and refuses a pasted "25L"', async () => {
    const user = userEvent.setup();
    const onValue = vi.fn();
    render(<Controlled onValue={onValue} />);
    const box = screen.getByLabelText('Amount');
    await user.click(box);
    await user.paste('25,00,000');
    expect(box).toHaveValue('2500000');
    await user.clear(box);
    await user.paste('25L');
    expect(box).toHaveValue('');
    expect(screen.getByRole('alert')).toBeInTheDocument();
  });

  it('refuses invalid text that skips the keyboard (autofill, drag-and-drop)', () => {
    render(<Controlled initial="100" />);
    const box = screen.getByLabelText('Amount');
    fireEvent.change(box, { target: { value: '25L' } });
    expect(box).toHaveValue('100');
    expect(screen.getByRole('alert')).toBeInTheDocument();
  });

  it('shows an existing numeric value and leaves read-only boxes alone', async () => {
    const user = userEvent.setup();
    render(<MoneyInput aria-label="Fixed" value={125000} readOnly onChange={() => {}} />);
    const box = screen.getByLabelText('Fixed');
    expect(box).toHaveValue('125000');
    await user.type(box, 'L');
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });
});

describe('MoneyInput inside the rent forms', () => {
  // The parent stores a Number; without a raw-text buffer "2500." re-rendered as
  // "2500" and the next digit landed in the integer part (25005).
  it('keeps a trailing decimal point while typing 2500.5 in the legacy rent form', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    function Host() {
      const [v, setV] = React.useState({ rent_type: 'fixed', expected_rent: null });
      return <RentTermsForm value={v} onChange={(k, val) => { onChange(k, val); setV((p) => ({ ...p, [k]: val })); }} />;
    }
    render(<Host />);
    const box = screen.getByPlaceholderText('120000');
    await user.type(box, '2500.5');
    expect(box).toHaveValue('2500.5');
    expect(onChange).toHaveBeenLastCalledWith('expected_rent', 2500.5);
  });

  it('refuses a bare decimal point, so a rent never becomes NaN', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(<RentTermsForm value={{ rent_type: 'fixed', expected_rent: null }} onChange={onChange} />);
    const box = screen.getByPlaceholderText('120000');
    await user.type(box, '.');
    expect(box).toHaveValue('');
    expect(onChange).not.toHaveBeenCalled();
    expect(screen.getByRole('alert')).toBeInTheDocument();
  });
});
