// skipcq: JS-0833
// The vendor fit-out on a template (backend/app/routers/vendor_fitout.py), for the
// Project module's tab and the business admin's Vendors tab. The answers are already
// in the shape the screens use, so nothing here renames them.
//   GET  /vendor-admin/fitout                   every site, the vendors, templates and executives
//   POST /vendor-admin/fitout/template          a new template version (business admin)
//   any other: one step on one site, answered with { site, text }
import { createApiClient } from './axiosClient.js';

const client = createApiClient();
const BASE = '/vendor-admin/fitout';
// The amount held back until handover is stage 0 in the API.
const paying = (id) => `payments/${id === 'held' ? 0 : id}`;

// Each step the screens can take: [method, path, body].
const STEPS = {
  issuePo: (f) => ['post', 'po', { number: f.number, template: f.template, site_type: f.siteType, brand: f.brand, vendor_ids: f.vendorIds, executive_id: f.executiveId || null }],
  approvePo: () => ['post', 'po/approve'],
  returnPo: ({ reason }) => ['post', 'po/send-back', { reason }],
  deletePo: ({ reason }) => ['post', 'po/delete', { reason }],
  changePo: ({ number, siteType, brand }) => ['put', 'po', { number, site_type: siteType, brand }],
  setExecutive: ({ executiveId }) => ['put', 'executive', { executive_id: executiveId }],
  setVendor: ({ stages, vendorId }) => ['put', 'vendor', { stages, vendor_id: vendorId }],
  approveStage: ({ stage }) => ['post', `stages/${stage}/approve`],
  returnStage: ({ stage, reason }) => ['post', `stages/${stage}/send-back`, { reason }],
  resendStage: ({ stage }) => ['post', `stages/${stage}/resend`],
  askPayment: ({ id, amount, note }) => ['post', paying(id), { amount, note }],
  approvePayment: ({ id, amount }) => ['post', `${paying(id)}/approve`, { amount }],
  returnPayment: ({ id, amount, reason }) => ['post', `${paying(id)}/send-back`, { amount, reason }],
  tick: ({ item, done }) => ['put', `checklist/${item}`, { done }],
  report: ({ on, tasks, answers }) => ['put', `reports/${on}`, { tasks, answers }],
  closeNotice: ({ id }) => ['post', `notices/${id}/close`],
};

export const loadFitout = async () => (await client.get(BASE)).data;
export const saveFitoutTemplate = async (template) => (await client.post(`${BASE}/template`, template)).data;
export async function stepOnSite(siteId, name, args) {
  const [method, path, body] = STEPS[name](args);
  return (await client[method](`${BASE}/sites/${encodeURIComponent(siteId)}/${path}`, body)).data;
}
