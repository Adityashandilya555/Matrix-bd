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
  // Closed by one of its own buttons it is simply removed, so it hands the focus back itself.
  const from = React.useRef(null);
  React.useEffect(() => {
    from.current ??= document.activeElement;
    if (!ref.current.open) ref.current.showModal();
    heading.current.focus();
    return () => { if (document.activeElement === document.body) from.current?.focus?.({ preventScroll: true }); };
  }, []);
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

// Asks before doing something. `yes` names what the button does. `onYes` gets the
// function that closes it, to call once it is done.
export const Confirm = ({ title, text, yes, onYes, onClose }) => (
  <Popup title={title} onClose={onClose}>
    <p className="vp-muted">{text}</p>
    <div className="fo-pop-foot"><button type="button" className="vp-btn big" onClick={onClose}>Cancel</button>
      <button type="button" className="vp-btn primary big" onClick={() => onYes(onClose)}>{yes}</button></div>
  </Popup>
);

// Adding or changing one thing. `fields` is [{ key, label, type, half, ... }]: `half`
// puts two on a line, 'wide' not on a phone; `clean` tidies what is typed and `fills`
// gives other fields to fill in with it. `hint` and `wrong` get what is typed so far;
// `wrong` answers [field, why], and until it is put right nothing can be saved. `onSave`
// gets the values and the function that closes it, to call once they are saved.
export function FormPopup({ title, yes, fields, value, hint, wrong, onSave, onClose }) {
  const [v, setV] = React.useState(value);
  const set = (key, x) => setV((was) => ({ ...was, [key]: x, ...fields.find((f) => f.key === key).fills?.(x) }));
  const trimmed = () => Object.fromEntries(Object.entries(v).map(([k, x]) => [k, typeof x === 'string' ? x.trim() : x]));
  const said = hint?.(v);
  const [bad, why] = wrong?.(v) || [];
  const ticks = fields.filter((f) => f.type === 'tick');
  // Adding something starts in its first field.
  const first = !value[fields[0].key] && `fo-f-${fields[0].key}`;
  React.useEffect(() => { if (first) document.getElementById(first)?.focus(); }, [first]);
  return (
    <Popup title={title} onClose={onClose}>
      <form className="fo-form" onSubmit={(e) => { e.preventDefault(); onSave(trimmed(), onClose); }}>
        {fields.filter((f) => f.type !== 'tick').map(({ key, label, type, half, options, clean = (x) => x, fills: _fills, ...rest }) => {
          const props = { id: `fo-f-${key}`, className: 'vp-input', ...rest, ...(bad === key && { 'aria-invalid': true, 'aria-describedby': `fo-f-${key}-why` }) };
          return (
            <div key={key} className={half ? `half ${half}` : undefined}><label className="vp-field" htmlFor={props.id}>{label}
              {type === 'select' ? <select {...props} value={v[key]} onChange={(e) => set(key, e.target.value)}>{options.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
                : type === 'number' ? <input type="number" inputMode="numeric" step="1" {...props} value={v[key] ?? ''} onChange={(e) => set(key, e.target.value === '' ? null : Number(e.target.value))} />
                  : type === 'area' ? <textarea rows={2} {...props} value={v[key]} onChange={(e) => set(key, e.target.value)} />
                    : <input type={type || 'text'} maxLength={300} pattern=".*\S.*" title="Write a few words" {...props} value={v[key]} onChange={(e) => set(key, clean(e.target.value))} />}</label>
              <p id={`fo-f-${key}-why`} role="alert" className="vp-late">{bad === key && why}</p></div>);
        })}
        {ticks.length > 0 && <div className="fo-ticks">{ticks.map(({ key, label, off }) => (
          <label key={key} className="vp-check"><input type="checkbox" checked={Boolean(v[key]) && !off?.(v)} disabled={off?.(v)} onChange={(e) => set(key, e.target.checked)} /><span>{label}</span></label>))}</div>}
        {said && <p className="vp-muted">{said}</p>}
        <div className="fo-pop-foot"><button type="button" className="vp-btn big" onClick={onClose}>Cancel</button><button type="submit" className="vp-btn primary big" disabled={Boolean(bad)}>{yes || title}</button></div>
      </form>
    </Popup>
  );
}

// A fact that leads somewhere: it looks like a pill and works as a button.
export const Tag = ({ tone = 'plain', icon, dot, children, ...rest }) => (
  <button type="button" className={`fo-pill fo-tag ${tone}${dot ? ' dot' : ''}`} {...rest}>{icon && <Icon name={icon} size={15} />}{children}</button>
);

const SPACE = 8; // the least room between a menu and the edge of the window

// Shows something under the button before it, or above it when there is no room
// below, and always inside the window. The browser closes it on Escape and on a
// press elsewhere. `start` lines it up with the button's left edge.
function usePopover(start) {
  const id = React.useId();
  const ref = React.useRef(null);
  React.useEffect(() => {
    const box = ref.current;
    const hide = () => box.togglePopover(false);
    // Runs after it is shown and before it is painted.
    const place = () => {
      const at = box.previousElementSibling.getBoundingClientRect();
      const [w, h] = [document.documentElement.clientWidth, window.innerHeight];
      const below = at.bottom + 4 + box.offsetHeight <= h - SPACE;
      box.style.top = `${Math.max(SPACE, below ? at.bottom + 4 : at.top - 4 - box.offsetHeight)}px`;
      box.style.left = `${Math.max(SPACE, Math.min(start ? at.left - 8 : at.right - box.offsetWidth, w - SPACE - box.offsetWidth))}px`;
      box.querySelector('button:enabled')?.focus({ preventScroll: true });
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
    box.addEventListener('beforetoggle', toggle);
    return () => { box.removeEventListener('beforetoggle', toggle); window.removeEventListener('scroll', hide, true); window.removeEventListener('resize', hide); };
  }, [start]);
  return [ref, id];
}

// An "i" button that explains something.
export function Tip({ label, children }) {
  const [ref, id] = usePopover(true);
  return (<>
    <button type="button" className="fo-tip" popovertarget={id} aria-label={label}><Icon name="info" size={18} /></button>
    <div ref={ref} id={id} popover="auto" role="note" className="fo-menu fo-tip-text">{children}</div>
  </>);
}

// A "..." button and its menu. `items` is [{ label, onSelect, danger, disabled }].
export function Menu({ label, items }) {
  const [ref, id] = usePopover();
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

// The frame of both fit-out pages: what it says while everything loads or when that
// failed, and why something was not saved. `store` is what useFitout.js answers.
export const Frame = ({ store, children }) => (
  <div className="vp-root vp-embedded fo" aria-busy={Boolean(store.busy)}><div className="vp-stack fo-page fo-shell">
    {store.sites ? children : store.error
      ? <div className="fo-none" role="alert"><p>The sites could not be loaded. {store.error}</p><button type="button" className="vp-btn big" onClick={store.reload}>Try again</button></div>
      : <p className="fo-none" role="status">Loading the sites</p>}
    {store.problem && <Popup title="Not saved" onClose={store.dismiss}><p>{store.problem}</p>
      <div className="fo-pop-foot"><button type="button" className="vp-btn primary big" onClick={store.dismiss}>OK</button></div></Popup>}
  </div></div>
);
