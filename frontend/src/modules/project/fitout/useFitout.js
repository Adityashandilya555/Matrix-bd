// Where the fit-out screens get their data, and how they save. Both answer the same:
// { me, today, sites, vendors, templates, executives, earlier, act, saveVendor,
// removeVendor, saveTemplate }, where `act(siteId, step, args, done)` takes one of the
// steps in vendorFitoutApi.js and calls `done(text)` once it is saved, never before.
// `sites` is missing until everything is loaded.
import React from 'react';
import { deactivateOverride } from '../../../services/api/adminOverride.js';
import { createVendor, updateVendor } from '../../../services/api/vendorAdminApi.js';
import { loadFitout, saveFitoutTemplate, stepOnSite } from '../../../services/api/vendorFitoutApi.js';
import { useSample } from './sample.js';
import { numbered } from './template.js';

const FRESH = 30000; // how long after loading it is not loaded again on coming back to the page

// `role` is who the page is for: executive, supervisor or admin.
function useApi(role) {
  const [data, setData] = React.useState({});
  const [error, setError] = React.useState('');
  const [problem, setProblem] = React.useState('');
  const [busy, setBusy] = React.useState(0);
  const loadedAt = React.useRef(0);
  // Counts loads and saves, so that a slow load never puts back what was there before a save.
  const turn = React.useRef(0);
  const queue = React.useRef(Promise.resolve());
  const sending = React.useRef(new Set());

  const load = React.useCallback(async () => {
    loadedAt.current = Date.now();
    turn.current += 1;
    const mine = turn.current;
    try {
      const next = await loadFitout();
      if (mine === turn.current) { setData(next); setError(''); }
    } catch (err) { setError(err.detail || 'The connection failed.'); }
  }, []);

  React.useEffect(() => {
    // The business admin's page is never seen as someone else: coming back to it from
    // the project team's view with the Back button ends that view.
    if (role === 'admin') deactivateOverride();
    load();
    const back = () => { if (document.visibilityState !== 'hidden' && Date.now() - loadedAt.current > FRESH) load(); };
    document.addEventListener('visibilitychange', back);
    window.addEventListener('focus', back);
    return () => { document.removeEventListener('visibilitychange', back); window.removeEventListener('focus', back); };
  }, [load, role]);

  // One at a time, in order, and the same thing once however often it is pressed.
  // `request` answers the part of the data that changed. When it is refused, someone
  // else was probably first, so everything is loaded again.
  const save = (key, request, done) => {
    if (sending.current.has(key)) return;
    sending.current.add(key);
    setBusy((n) => n + 1);
    queue.current = queue.current.then(async () => {
      try {
        const [change, text] = await request();
        turn.current += 1;
        setData((was) => ({ ...was, ...change(was) }));
        done?.(text);
      } catch (err) {
        setProblem(err.detail || 'The connection failed. Try again.');
        load();
      } finally {
        sending.current.delete(key);
        setBusy((n) => n - 1);
      }
    });
  };
  const all = async (first) => { await first; const next = await loadFitout(); return [() => next]; };

  return {
    ...data, error, reload: load, busy: busy > 0, problem, dismiss: () => setProblem(''),
    act: (id, name, args, done) => save(`${id} ${name} ${JSON.stringify(args)}`, async () => {
      const { site, text } = await stepOnSite(id, name, args || {});
      return [(was) => ({ sites: was.sites.map((s) => (s.id === site.id ? site : s)) }), text];
    }, done),
    saveVendor: (v, done) => save('vendor', () => all(v.id ? updateVendor(v.id, v) : createVendor(v)), done),
    removeVendor: (id, removed, done) => save(`vendor ${id}`, () => all(updateVendor(id, { status: removed ? 'suspended' : 'active' })), done),
    saveTemplate: (draft, done) => save('template', async () => {
      const { stages, checklist, fields } = numbered(draft);
      const { templates } = await saveFitoutTemplate({ base: draft.version, stages, checklist, fields });
      return [() => ({ templates })];
    }, done),
  };
}

// Development with VITE_USE_MOCK shows the sample, kept in this browser. Decided once,
// so a production build leaves the sample out altogether.
export const useFitout = import.meta.env.DEV && import.meta.env.VITE_USE_MOCK === 'true' ? useSample : useApi;
