// skipcq: JS-0833
// The business admin's vendor list. The project team picks from it for each stage.
// A vendor opens in a drawer with the sites they work on and their details; a site
// opens from there. The details are the columns of Blue Tokai's own vendor list, under
// the names the vendors API already uses for them.
import React from 'react';
import Icon from '../../shared/primitives/Icon.jsx';
import { money, paidTo, plural, sum } from './plan.js';
import { initials } from './SiteParts.jsx';
import { Confirm, Drawer, FormPopup, Menu, StatusPill } from './ui.jsx';

const stagesOf = (s, id) => Object.keys(s.vendorIds).filter((stage) => s.vendorIds[stage] === id);

const code = (x) => x.toUpperCase().replace(/\s/g, '');
const GSTIN = String.raw`\d{2}[A-Z]{5}\d{4}[A-Z][1-9A-Z]Z[\dA-Z]`;
// The PAN is part of the GST number, so typing the one fills in the other.
const panIn = (gstin) => (new RegExp(`^${GSTIN}$`).test(gstin) ? gstin.slice(2, 12) : '');
const ZONES = ['North', 'South', 'East', 'West', 'PAN India'];
const FIELDS = [
  { key: 'name', label: 'Vendor name', maxLength: 120, placeholder: 'Enter vendor name' },
  { key: 'vendorCode', label: 'Vendor code', half: true, maxLength: 40, placeholder: 'Vend/1234' },
  { key: 'zone', label: 'Zone', half: true, type: 'select', options: [['', 'Choose'], ...ZONES.map((z) => [z, z])] },
  { key: 'contactName', label: 'Contact person', half: 'wide', maxLength: 120 },
  { key: 'contactPhone', label: 'Contact phone', half: 'wide', type: 'tel', maxLength: 40, pattern: String.raw`\+?(\s*\d){10,13}\s*`, title: 'A phone number of 10 digits or more' },
  { key: 'contactEmail', label: 'Email', type: 'email', maxLength: 254 },
  { key: 'gstin', label: 'GST number', half: 'wide', clean: code, maxLength: 20, pattern: GSTIN, title: 'The 15 characters of a GST number, such as 29ABCDE1234F1Z5', fills: (x) => panIn(x) && { pan: panIn(x) } },
  { key: 'pan', label: 'PAN', half: 'wide', clean: code, maxLength: 20, placeholder: 'Fills in from the GST number', pattern: String.raw`[A-Z]{5}\d{4}[A-Z]`, title: 'The 10 characters of a PAN, such as ABCDE1234F' },
  { key: 'address', label: 'Registered address', type: 'area', maxLength: 500 },
].map((f) => ({ required: true, ...f }));
const BLANK = Object.fromEntries(FIELDS.map((f) => [f.key, '']));

// The field that cannot be saved like this, and why. `others` are the vendors there already.
function wrongIn(v, others) {
  const same = (key) => v[key].trim() && others.find((x) => x[key].toLowerCase() === v[key].trim().toLowerCase());
  if (same('name')) return ['name', `${same('name').name} is already ${same('name').removed ? 'among the removed vendors. Add them back from there' : 'in the list'}.`];
  if (same('vendorCode')) return ['vendorCode', `${same('vendorCode').name} already has this code.`];
  if (same('gstin')) return ['gstin', `${same('gstin').name} already has this GST number.`];
  return panIn(v.gstin) && v.pan && panIn(v.gstin) !== v.pan ? ['pan', `The GST number contains ${panIn(v.gstin)}.`] : null;
}

const HREF = { contactPhone: (x) => `tel:${x.replace(/\s/g, '')}`, contactEmail: (x) => `mailto:${x}` };
const Details = ({ v }) => (
  <dl className="fo-facts">{FIELDS.slice(1).map(({ key, label }) => (
    <div key={key}><dt>{label}</dt><dd>{!v[key] ? <span className="vp-muted">Not filled in</span> : HREF[key] ? <a className="fo-link" href={HREF[key](v[key])}>{v[key]}</a> : v[key]}</dd></div>))}</dl>
);

export default function FitoutVendors({ vendors, saveVendor, removeVendor, derived, vendor, onVendor, onOpen }) {
  // The vendor being changed, or a blank one being added.
  const [editing, setEditing] = React.useState(null);
  const [removing, setRemoving] = React.useState(null);
  const [said, setSaid] = React.useState('');
  const all = vendors.map((v) => { const sites = derived.filter((s) => stagesOf(s, v.id).length || paidTo(s, v.id)); return { ...v, sites, paid: sum(sites, (s) => paidTo(s, v.id)) }; });
  const open = all.find((v) => v.id === vendor);
  const [listed, gone] = [all.filter((v) => !v.removed), all.filter((v) => v.removed)];
  // The last message goes once the next thing is started.
  const start = (set, x) => { setSaid(''); set(x); };
  const edit = (id) => start(setEditing, vendors.find((v) => v.id === id));
  const save = (v, close) => saveVendor(v, () => {
    close();
    setSaid(v.id ? `${v.name} updated.` : `${v.name} added. The project team can now choose them.`);
  });
  return (
    <div className="vp-stack fo-admin">
      <div className="fo-section"><h2>Vendors</h2>
        <button type="button" className="vp-btn primary big" onClick={() => start(setEditing, BLANK)}><Icon name="plus" size={18} />Add vendor</button></div>
      <p role="status" className={said ? 'fo-said' : 'fo-sr'}>{said && <Icon name="check" size={16} stroke={2.4} />}{said}</p>
      {!listed.length && <p className="fo-none">No vendors in the list. The project team needs at least one to issue a PO.</p>}
      <ul className="fo-cards fo-vendors">{listed.map(({ id, name, sites, paid }) => (
        <li key={id} className="fo-card fo-vendor">
          <span className="fo-chip" aria-hidden="true">{initials(name)}</span>
          <Menu label={`Options for ${name}`} items={[{ label: 'Edit', onSelect: () => edit(id) }, { label: 'Remove', danger: true, onSelect: () => start(setRemoving, { id, name }) }]} />
          <h3><button type="button" onClick={() => start(onVendor, id)}>{name}</button></h3>
          <p>{sites.length ? <><StatusPill tone="info">{plural(sites.length, 'site')}</StatusPill><StatusPill tone="paid">{money(paid)} paid</StatusPill></> : <span className="vp-muted">Not on a site yet</span>}</p>
        </li>))}</ul>
      {gone.length > 0 && <section className="fo-part"><h3>Removed</h3>
        <ul className="fo-table">{gone.map(({ id, name, sites, paid }) => (
          <li key={id} className="fo-gone"><b>{name}</b><span className="vp-muted">{sites.length ? `${plural(sites.length, 'site')} · ${money(paid)} paid` : 'No sites'}</span>
            <button type="button" className="vp-btn" aria-label={`Add back ${name}`} onClick={() => removeVendor(id, false, () => setSaid(`${name} added back.`))}>Add back</button></li>))}</ul></section>}
      {open && (
        <Drawer title={open.name} onClose={() => onVendor(null)}>
          {open.sites.length ? (<>
            <p className="vp-row"><StatusPill tone="info">{plural(open.sites.length, 'site')}</StatusPill><StatusPill tone="paid">{money(open.paid)} paid</StatusPill></p>
            <ul className="fo-list-rows">{open.sites.map((s) => {
              const [ids, paid] = [stagesOf(s, open.id), paidTo(s, open.id)];
              return (
                <li key={s.id}><button type="button" onClick={() => onOpen(s.id)}>
                  <span><b>{s.name}</b><span className="vp-muted">{!ids.length ? 'No longer on this site' : ids.length === s.plan.stages.length ? 'Every stage' : `${ids.length > 1 ? 'Stages' : 'Stage'} ${ids.join(', ')}`} · {paid ? `${money(paid)} paid` : 'nothing paid yet'}</span></span>
                  <Icon name="chevron" size={17} /></button></li>);
            })}</ul></>)
            : <p className="vp-muted">Not on a site yet. The project team can choose them for any stage when they issue a PO.</p>}
          <section className="fo-part line"><h3>Details<button type="button" className="fo-link" onClick={() => edit(open.id)}>Edit details</button></h3><Details v={open} /></section>
        </Drawer>)}
      {editing && <FormPopup title={editing.id ? 'Edit vendor' : 'Add vendor'} yes={editing.id && 'Save details'} fields={FIELDS} value={editing} onClose={() => setEditing(null)}
        wrong={(v) => wrongIn(v, vendors.filter((x) => x.id !== editing.id))} onSave={save} />}
      {removing && <Confirm title={`Remove ${removing.name}?`} text="Their current sites do not change. No new work can go to them until you add them back." yes="Remove vendor" onClose={() => setRemoving(null)}
        onYes={(close) => removeVendor(removing.id, true, () => { close(); setSaid(`${removing.name} removed.`); })} />}
    </div>
  );
}
