// skipcq: JS-0833
// The building blocks of the vendor fit-out screens. Popups, drawers and menus
// use the browser's own <dialog> and popover: they are drawn above everything,
// so nothing cuts them off, and the browser closes them on Escape and hands the
// focus back.
import React from 'react';
import Icon from '../../shared/primitives/Icon.jsx';

// `side` docks it to the right edge: see Drawer.
export function Popup({ title, side = false, wide = false, onClose, children }) {
  const ref = React.useRef(null);
  const titleId = React.useId();
  // Focus starts on the title, so it is read out first and no button lights up.
  const heading = React.useRef(null);
  React.useEffect(() => { if (!ref.current.open) ref.current.showModal(); heading.current.focus(); }, []);
  const close = () => ref.current.close();
  return (
    // Pressing outside closes it too; the close button is the keyboard way. React
    // hands a popup's close on to the popup it was opened from, so each heeds only its own.
    // eslint-disable-next-line jsx-a11y/no-noninteractive-element-interactions
    <dialog ref={ref} className={`fo-pop${side ? ' side' : ''}${wide ? ' wide' : ''}`} aria-labelledby={titleId} onClose={(e) => { if (e.target === ref.current) onClose(); }}
      onMouseDown={(e) => { if (e.target === ref.current) close(); }}>
      <div className="fo-pop-in">
        <header><h2 id={titleId} ref={heading} tabIndex={-1}>{title}</h2>
          <button type="button" className="fo-x" aria-label="Close" onClick={close}><Icon name="x" size={20} /></button></header>
        <div className="fo-pop-body">{children}</div>
      </div>
    </dialog>
  );
}

export const Drawer = (props) => <Popup side {...props} />;

const SPACE = 8; // the least room between a menu and the edge of the window

// A "..." button and its menu. `items` is [{ label, onSelect, danger, disabled }].
export function Menu({ label, items }) {
  const id = React.useId();
  const ref = React.useRef(null);
  React.useEffect(() => {
    const menu = ref.current;
    const hide = () => menu.togglePopover(false);
    // Runs after the menu is shown and before it is painted. Under its button,
    // or above it when there is no room below, and always inside the window.
    const place = () => {
      const at = menu.previousElementSibling.getBoundingClientRect();
      const [w, h] = [document.documentElement.clientWidth, window.innerHeight];
      const below = at.bottom + 4 + menu.offsetHeight <= h - SPACE;
      menu.style.top = `${Math.max(SPACE, below ? at.bottom + 4 : at.top - 4 - menu.offsetHeight)}px`;
      menu.style.left = `${Math.max(SPACE, Math.min(at.right, w - SPACE) - menu.offsetWidth)}px`;
      menu.querySelector('button:enabled')?.focus({ preventScroll: true });
      // It would stay behind if the page moved under it. Only from here on: reaching
      // the button may have scrolled the page, and that is still being reported.
      window.addEventListener('scroll', hide, true);
      window.addEventListener('resize', hide);
    };
    const toggle = (e) => {
      window.removeEventListener('scroll', hide, true);
      window.removeEventListener('resize', hide);
      if (e.newState === 'open') requestAnimationFrame(place);
    };
    menu.addEventListener('beforetoggle', toggle);
    return () => { menu.removeEventListener('beforetoggle', toggle); window.removeEventListener('scroll', hide, true); window.removeEventListener('resize', hide); };
  }, []);
  const keys = (e) => {
    const all = [...ref.current.querySelectorAll('button:enabled')];
    const to = { ArrowDown: all.indexOf(document.activeElement) + 1, ArrowUp: all.indexOf(document.activeElement) - 1, Home: 0, End: -1 }[e.key];
    if (e.key === 'Tab') ref.current.togglePopover(false);
    if (to === undefined) return;
    e.preventDefault();
    all.at(to % all.length).focus();
  };
  return (<>
    <button type="button" className="vp-btn big fo-dots" popovertarget={id} aria-haspopup="menu" aria-label={label}><Icon name="more" size={24} /></button>
    <div ref={ref} id={id} popover="auto" role="menu" tabIndex={-1} aria-label={label} className="fo-menu" onKeyDown={keys}>
      {items.map((x) => (
        <button key={x.label} type="button" role="menuitem" tabIndex={-1} className={x.danger ? 'danger' : undefined} disabled={x.disabled}
          onClick={() => { ref.current.togglePopover?.(false); x.onSelect(); }}>{x.label}</button>))}
    </div>
  </>);
}

// tone: ok, warn, bad, info, paid, muted. `dot` marks a status, not a number.
export const StatusPill = ({ tone = 'muted', dot = false, children }) => <span className={`fo-pill ${tone}${dot ? ' dot' : ''}`}>{children}</span>;

// One segment per stage: `parts` is how much of each is done, 0 to 1. The stage
// under way turns red when the site is late.
export function StageBar({ parts, late }) {
  const now = parts.findIndex((x) => x < 1);
  return (
    <div className="fo-stagebar" role="img" aria-label={now < 0 ? `All ${parts.length} stages finished` : `Stage ${now + 1} of ${parts.length}`}>
      {parts.map((x, i) => <span key={i}><i className={late && i === now ? 'late' : undefined} style={{ width: `${x * 100}%` }} /></span>)}
    </div>
  );
}
