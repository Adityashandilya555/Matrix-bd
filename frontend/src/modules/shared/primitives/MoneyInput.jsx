// skipcq: JS-0833
// MoneyInput — the one input every rupee amount goes through.
//
// WHY. People typed "25L" or "1.5Cr" where the app wants 2500000. A plain
// <input type="number"> still accepts e/E/+/- and some browsers let other text
// through and hand React an empty value, so the amount silently vanished. This
// accepts digits and at most one decimal point with up to two places, and
// nothing else: a letter, comma, minus or space never reaches the value.
//
// WHAT THE USER SEES. A blocked key or paste leaves the value as it was, turns
// the box's edge red, and shows a short message under it ("Numbers only …").
// The mark clears on the next valid keystroke, on blur, or after a few seconds.
// A pasted "25,00,000" or "₹ 2,500,000" is cleaned to 2500000 rather than
// refused: commas, spaces and the rupee sign carry no meaning of their own.
//
// TYPED IN LAKHS. "2.40" for 2,40,000 is all digits, so it used to get through.
// Leaving the box with an amount under ₹1,000 marks it red until it is fixed;
// the backend refuses it too (backend/app/domain/money.py, same limit).
//
// HOW IT FITS IN. A drop-in for <input>: every prop passes through, and
// onChange is called with an event whose target.value is the new, valid text,
// so callers keep their `(e) => set(e.target.value)` handlers. The message is
// portalled to <body> with a fixed position, so it can't be clipped by the
// overflow-hidden field wrappers the forms use, and it adds no layout.
//
// COMMENT STYLE: line comments only, no JSDoc blocks — see launchRentAdapter.js.
import React from 'react';
import ThemedPortal from './ThemedPortal.jsx';
import './money-input.css';

export const MONEY_INVALID_MESSAGE = 'Numbers only. Type the full amount, e.g. 2500000 (not 25L).';
export const MONEY_SMALL_MESSAGE = 'Too small. Type the full amount in rupees, e.g. 240000 (not 2.40).';
const MIN_RUPEES = 1000;
const HIDDEN = { position: 'absolute', width: 1, height: 1, margin: -1, padding: 0, overflow: 'hidden', clip: 'rect(0 0 0 0)', whiteSpace: 'nowrap', border: 0 };
const MARK_MS = 3500;
const MARK_H = 52; // room the message needs below the box before it flips above
const EDGE = 8;
// At least one digit before an optional point: a bare "." would reach callers
// that coerce with Number() as NaN, so "0.5" is typed, not ".5".
const VALID = /^(\d+(\.\d{0,2})?)?$/;
// Separators people paste that change nothing about the number.
const NOISE = /[\s,₹]/g;

export const isMoneyText = (text) => VALID.test(String(text ?? ''));

// Under ₹1,000 but not 0: an amount typed in lakhs.
export const isTooSmall = (value) => Number(value) > 0 && Number(value) < MIN_RUPEES;

// What a paste becomes once separators are dropped, or null when it still has
// anything that isn't part of a number ("25L", "-500", "1e5").
export const cleanPastedMoney = (text) => {
  const cleaned = String(text ?? '').replace(NOISE, '');
  return isMoneyText(cleaned) ? cleaned : null;
};

const asText = (value) => (value == null ? '' : String(value));

// The value after replacing the selection with `insert`.
const spliceAt = (el, insert) => {
  const current = el.value ?? '';
  const start = el.selectionStart ?? current.length;
  const end = el.selectionEnd ?? current.length;
  return { next: current.slice(0, start) + insert + current.slice(end), caret: start + insert.length };
};

const MoneyInput = React.forwardRef(function MoneyInput(
  { value, onChange, onFocus, onBlur, onKeyDown, onPaste, style, readOnly, disabled, framed = false, ...rest },
  ref,
) {
  const innerRef = React.useRef(null);
  const setRefs = (node) => {
    innerRef.current = node;
    if (typeof ref === 'function') ref(node);
    else if (ref) ref.current = node;
  };
  const msgId = React.useId();
  const [mark, setMark] = React.useState(null); // { msg, top, left, width } while shown
  const [focused, setFocused] = React.useState(false);
  const timer = React.useRef(null);

  const clearMark = React.useCallback(() => {
    clearTimeout(timer.current);
    setMark(null);
  }, []);

  const showMark = (msg = MONEY_INVALID_MESSAGE) => {
    const el = innerRef.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    // Keep the message on screen: as wide as the box (at least 220px, never
    // wider than the viewport), nudged in from the right edge, and above the
    // box when there isn't room below it.
    const vw = window.innerWidth || document.documentElement.clientWidth || 1024;
    const vh = window.innerHeight || document.documentElement.clientHeight || 768;
    const width = Math.min(Math.max(r.width, 220), vw - EDGE * 2);
    const left = Math.max(EDGE, Math.min(r.left, vw - width - EDGE));
    const above = r.bottom + 4 + MARK_H > vh && r.top - 4 - MARK_H >= 0;
    setMark({ msg, top: above ? r.top - 4 : r.bottom + 4, above, left, width });
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setMark(null), MARK_MS);
  };

  // A fixed-position message would drift away from the box on scroll: drop it.
  React.useEffect(() => {
    if (!mark) return undefined;
    window.addEventListener('scroll', clearMark, true);
    window.addEventListener('resize', clearMark);
    return () => {
      window.removeEventListener('scroll', clearMark, true);
      window.removeEventListener('resize', clearMark);
    };
  }, [mark, clearMark]);
  React.useEffect(() => () => clearTimeout(timer.current), []);

  const emit = (text) => onChange?.({ target: { value: text }, currentTarget: { value: text } });

  const handleKeyDown = (e) => {
    onKeyDown?.(e);
    if (e.defaultPrevented || readOnly || disabled) return;
    // Shortcuts (copy, paste, select all, undo) and named keys (Backspace,
    // arrows, Tab, Enter) are not characters being typed.
    if (e.ctrlKey || e.metaKey || e.altKey || e.key.length !== 1) return;
    const { next } = spliceAt(e.currentTarget, e.key);
    if (!isMoneyText(next)) {
      e.preventDefault();
      showMark();
    }
  };

  const handlePaste = (e) => {
    onPaste?.(e);
    if (e.defaultPrevented || readOnly || disabled) return;
    const text = e.clipboardData?.getData('text') ?? '';
    e.preventDefault();
    const cleaned = cleanPastedMoney(text);
    const { next, caret } = cleaned == null ? {} : spliceAt(e.currentTarget, cleaned);
    if (cleaned == null || !isMoneyText(next)) {
      showMark();
      return;
    }
    clearMark();
    emit(next);
    const el = e.currentTarget;
    requestAnimationFrame(() => { try { el.setSelectionRange(caret, caret); } catch { /* not focused */ } });
  };

  // The safety net for input that skips keydown (autofill, mobile keyboards,
  // drag-and-drop, IME): refuse it here and the controlled value stays as it was.
  const handleChange = (e) => {
    const text = e.target.value;
    if (!isMoneyText(text)) {
      showMark();
      return;
    }
    clearMark();
    onChange?.(e);
  };

  const handleFocus = (e) => {
    setFocused(true);
    clearMark();
    onFocus?.(e);
  };

  const editable = !readOnly && !disabled;
  const handleBlur = (e) => {
    setFocused(false);
    if (editable && isTooSmall(e.target.value)) showMark(MONEY_SMALL_MESSAGE);
    else clearMark();
    onBlur?.(e);
  };

  // Not while typing: every amount is small until its last digits are in.
  const tooSmall = editable && !focused && isTooSmall(value);
  const invalid = Boolean(mark) || tooSmall;
  return (
    <>
      <input
        {...rest}
        ref={setRefs}
        type="text"
        inputMode="decimal"
        autoComplete="off"
        value={asText(value)}
        readOnly={readOnly}
        disabled={disabled}
        onChange={handleChange}
        onKeyDown={handleKeyDown}
        onPaste={handlePaste}
        onFocus={handleFocus}
        onBlur={handleBlur}
        aria-invalid={invalid || rest['aria-invalid'] || undefined}
        aria-describedby={[rest['aria-describedby'], invalid ? msgId : null].filter(Boolean).join(' ') || undefined}
        title={tooSmall ? MONEY_SMALL_MESSAGE : rest.title}
        data-money-invalid={invalid ? 'true' : undefined}
        style={{
          ...style,
          // A `framed` box is marked on its wrapper (money-input.css) instead.
          ...(invalid && !framed ? { boxShadow: 'inset 0 0 0 2px var(--zm-danger, #B23A33)', borderRadius: style?.borderRadius ?? 6 } : null),
        }}
      />
      {/* Once the floating message has gone, the box still says why it is red. */}
      {tooSmall && !mark && <span id={msgId} style={HIDDEN}>{MONEY_SMALL_MESSAGE}</span>}
      {mark && (
        <ThemedPortal>
          <div
            id={msgId}
            role="alert"
            style={{
              position: 'fixed', top: mark.top, left: mark.left, maxWidth: mark.width, zIndex: 2000,
              transform: mark.above ? 'translateY(-100%)' : undefined,
              display: 'flex', alignItems: 'flex-start', gap: 6, padding: '6px 9px', borderRadius: 6,
              // --zm-accent-on is the theme's on-colour: white on light, near-black
              // on dark, where --zm-danger turns light salmon.
              background: 'var(--zm-danger, #B23A33)', color: 'var(--zm-accent-on, #fff)', boxShadow: '0 4px 14px rgba(0,0,0,0.18)',
              fontFamily: 'var(--zm-font-body, system-ui)', fontSize: 11.5, fontWeight: 600, lineHeight: 1.35,
              pointerEvents: 'none',
            }}
          >
            <span aria-hidden="true" style={{ fontWeight: 800 }}>!</span>
            <span>{mark.msg}</span>
          </div>
        </ThemedPortal>
      )}
    </>
  );
});

export default MoneyInput;
