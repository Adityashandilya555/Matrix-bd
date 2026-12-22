// skipcq: JS-0833
// Vendor platform administration — the Blue Tokai side.
//
// Business admin (Vendors tab in the business-admin portal):
//   GET/PUT  /vendor-admin/settings                      admission, cutoff, durations, branding
//   POST     /vendor-admin/settings/logo                 portal logo (multipart)
//   GET/PUT  /vendor-admin/templates/phases              plan phases per site type
//   GET/PUT  /vendor-admin/templates/checklists          mobilisation checklist items
//   GET/POST /vendor-admin/vendors                       vendor companies
//   PATCH    /vendor-admin/vendors/{id}                  edit / suspend
//   POST     /vendor-admin/vendors/{id}/codes/{staff|client}/rotate   vendor team / Blue Tokai team code
//   POST     /vendor-admin/vendors/{id}/invite-owner     owner account
//   GET      /vendor-admin/pending                       people and POs waiting for approval
//   POST     /vendor-admin/pending/{userId}/approve|reject
//   POST     /vendor-admin/projects/{id}/approve         approve a PO: the vendor sees the site from then on
//   POST     /vendor-admin/projects/{id}/close           send a waiting PO back, or roll one back
//   POST     /vendor-admin/projects/{id}/change-vendor   give the site to another vendor (answers with the new PO)
// Project module (Vendor fit-out page) and business admin:
//   GET      /vendor-admin/site-options?q=&scope=        sites to allocate (pipeline | all)
//   GET/POST /vendor-admin/projects                      list / allocate a site (a supervisor's waits for approval)
//   GET      /vendor-admin/projects/{id}                 detail + update log
//   PATCH    /vendor-admin/projects/{id}/start-date      move the start (and the project start date)
//   GET      /vendor-admin/allocations                   Blue Tokai people on each vendor site, and who may be added
//   PUT/DELETE /vendor-admin/projects/{id}/people/{userId}   put someone on a site / take them off
//   PUT      /vendor-admin/vendors/{id}/handler-choice   who picks them: the business admin or Project
// Anyone signed in to Matrix:
//   GET      /notifications/vendor-sites                 the sites allocated to me, for the header bell
import { createApiClient } from './axiosClient.js';
import { camelize } from './vendorCase.js';

const client = createApiClient();
const get = async (url) => camelize((await client.get(url)).data);
const send = async (method, url, body) => camelize((await client[method](url, body)).data);
const id = (v) => encodeURIComponent(v);

export const getVendorSettings = () => get('/vendor-admin/settings');
export const updateVendorSettings = (s) => send('put', '/vendor-admin/settings', {
  admission_mode: s.admissionMode,
  update_cutoff_local: s.updateCutoffLocal,
  timezone: s.timezone,
  mall_duration_days: Number(s.mallDurationDays),
  non_mall_duration_days: Number(s.nonMallDurationDays),
  portal_title: s.portalTitle,
  accent_color: s.accentColor,
  welcome_text: s.welcomeText,
  support_contact: s.supportContact,
});
export const uploadVendorLogo = (file) => {
  const form = new FormData();
  form.append('file', file);
  return send('post', '/vendor-admin/settings/logo', form);
};

export const getVendorPhases = () => get('/vendor-admin/templates/phases');
export const saveVendorPhases = (siteType, phases, durationDays) => send('put', '/vendor-admin/templates/phases', {
  site_type: siteType,
  duration_days: durationDays === undefined || durationDays === '' ? null : Number(durationDays),
  phases: phases.map((p, i) => ({
    phase_key: p.phaseKey, name: p.name, start_day: Number(p.startDay),
    end_day: Number(p.endDay), weight: Number(p.weight), sort_order: i,
  })),
});
export const getVendorChecklists = () => get('/vendor-admin/templates/checklists');
export const saveVendorChecklists = (items) => send('put', '/vendor-admin/templates/checklists', {
  items: items.map((it, i) => ({
    id: it.id || null, kind: it.kind, label: it.label, visibility: it.visibility || null,
    active: it.active !== false, sort_order: i,
  })),
});

export const listVendors = () => get('/vendor-admin/vendors');
export const createVendor = (v) => send('post', '/vendor-admin/vendors', {
  name: v.name, legal_name: v.legalName || null, gstin: v.gstin || null, owner_email: v.ownerEmail || null,
  vendor_code: v.vendorCode || null, zone: v.zone || null, pan: v.pan || null, address: v.address || null,
  contact_name: v.contactName || null, contact_phone: v.contactPhone || null, contact_email: v.contactEmail || null,
});
export const updateVendor = (vendorId, v) => send('patch', `/vendor-admin/vendors/${id(vendorId)}`, {
  name: v.name, legal_name: v.legalName, gstin: v.gstin, status: v.status,
});
export const rotateVendorCode = (vendorId, kind) =>
  send('post', `/vendor-admin/vendors/${id(vendorId)}/codes/${id(kind)}/rotate`);
export const inviteVendorOwner = (vendorId, email, name) =>
  send('post', `/vendor-admin/vendors/${id(vendorId)}/invite-owner`, { email, name: name || null });

export const listVendorPending = () => get('/vendor-admin/pending');
export const decideVendorPending = (userId, approve) =>
  send('post', `/vendor-admin/pending/${id(userId)}/${approve ? 'approve' : 'reject'}`);

export const listVendorProjects = () => get('/vendor-admin/projects');
export const getVendorProjectAdmin = (projectId) => get(`/vendor-admin/projects/${id(projectId)}`);
export const listSiteOptions = (q, scope) =>
  get(`/vendor-admin/site-options?q=${encodeURIComponent(q || '')}&scope=${scope === 'all' ? 'all' : 'pipeline'}`);
export const createVendorProject = (p) => send('post', '/vendor-admin/projects', {
  vendor_id: p.vendorId, site_id: p.siteId, brand: p.brand || null, site_type: p.siteType,
  start_date: p.startDate || null,
});
export const changeVendorStartDate = (projectId, startDate) =>
  send('patch', `/vendor-admin/projects/${id(projectId)}/start-date`, { start_date: startDate });
export const approvePo = (projectId) => send('post', `/vendor-admin/projects/${id(projectId)}/approve`);
export const closePo = (projectId, reason) => send('post', `/vendor-admin/projects/${id(projectId)}/close`, { reason });
export const changePoVendor = (projectId, v) => send('post', `/vendor-admin/projects/${id(projectId)}/change-vendor`, {
  vendor_id: v.vendorId, start_date: v.startDate || null, reason: v.reason || null,
});

export const listSiteAllocations = () => get('/vendor-admin/allocations');
export const allocateToSite = (projectId, userId) =>
  send('put', `/vendor-admin/projects/${id(projectId)}/people/${id(userId)}`);
export const removeFromSite = (projectId, userId) =>
  send('delete', `/vendor-admin/projects/${id(projectId)}/people/${id(userId)}`);
export const setHandlerChoice = (vendorId, choice) =>
  send('put', `/vendor-admin/vendors/${id(vendorId)}/handler-choice`, { choice });
export const listMyVendorSites = () => get('/notifications/vendor-sites');
