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
// HOW IT FITS IN. A drop-in for <input>: every prop passes through, and
// onChange is called with an event whose target.value is the new, valid text,
// so callers keep their `(e) => set(e.target.value)` handlers. The message is
// portalled to <body> with a fixed position, so it can't be clipped by the
// overflow-hidden field wrappers the forms use, and it adds no layout.
//
// COMMENT STYLE: line comments only, no JSDoc blocks — see launchRentAdapter.js.
import React from 'react';
import ThemedPortal from './ThemedPortal.jsx';

export const MONEY_INVALID_MESSAGE = 'Numbers only. Type the full amount, e.g. 2500000 (not 25L).';
const MARK_MS = 3500;
const VALID = /^\d*(\.\d{0,2})?$/;
// Separators people paste that change nothing about the number.
const NOISE = /[\s,₹]/g;

export const isMoneyText = (text) => VALID.test(String(text ?? ''));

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
  { value, onChange, onBlur, onKeyDown, onPaste, style, readOnly, disabled, ...rest },
  ref,
) {
  const innerRef = React.useRef(null);
  const setRefs = (node) => {
    innerRef.current = node;
    if (typeof ref === 'function') ref(node);
    else if (ref) ref.current = node;
  };
  const msgId = React.useId();
  const [mark, setMark] = React.useState(null); // { top, left, width } while shown
  const timer = React.useRef(null);

  const clearMark = React.useCallback(() => {
    clearTimeout(timer.current);
    setMark(null);
  }, []);

  const showMark = () => {
    const el = innerRef.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    setMark({ top: r.bottom + 4, left: r.left, width: Math.max(r.width, 220) });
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

  const handleBlur = (e) => {
    clearMark();
    onBlur?.(e);
  };

  const invalid = Boolean(mark);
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
        onBlur={handleBlur}
        aria-invalid={invalid || rest['aria-invalid'] || undefined}
        aria-describedby={[rest['aria-describedby'], invalid ? msgId : null].filter(Boolean).join(' ') || undefined}
        data-money-invalid={invalid ? 'true' : undefined}
        style={{
          ...style,
          ...(invalid ? { boxShadow: 'inset 0 0 0 2px var(--zm-danger, #C0392B)', borderRadius: style?.borderRadius ?? 6 } : null),
        }}
      />
      {mark && (
        <ThemedPortal>
          <div
            id={msgId}
            role="alert"
            style={{
              position: 'fixed', top: mark.top, left: mark.left, maxWidth: mark.width, zIndex: 2000,
              display: 'flex', alignItems: 'flex-start', gap: 6, padding: '6px 9px', borderRadius: 6,
              background: 'var(--zm-danger, #C0392B)', color: '#fff', boxShadow: '0 4px 14px rgba(0,0,0,0.18)',
              fontFamily: 'var(--zm-font-body, system-ui)', fontSize: 11.5, fontWeight: 600, lineHeight: 1.35,
              pointerEvents: 'none',
            }}
          >
            <span aria-hidden="true" style={{ fontWeight: 800 }}>!</span>
            <span>{MONEY_INVALID_MESSAGE}</span>
          </div>
        </ThemedPortal>
      )}
    </>
  );
});

export default MoneyInput;
