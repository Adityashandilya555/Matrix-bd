// skipcq: JS-0833
// Vendor portal API — the outside fit-out vendor's own surface.
//
// Site data is view only here: the server refuses writes to it. Only the owner's
// team (/vendor/staff) is managed from the portal.
//
// Endpoints (all under /vendor, vendor role only; the server scopes every call
// to the caller's vendor company and refuses vendor tokens everywhere else):
//   GET  /vendor/me                              → user, vendor, portal branding
//   GET  /vendor/home                            → KPIs, alerts, allocated sites
//   GET  /vendor/projects/{id}                   → one site in full
//   GET  /vendor/projects/{id}/updates           → daily-update log
//   GET  /vendor/staff                           → staff, pending requests, staff code
//   PUT  /vendor/staff/{userId}/sites            → owner: the sites this person sees
//   POST /vendor/staff/code/rotate               → new staff code
//   POST /vendor/staff/pending/{userId}/approve  → admit a staff member
//   POST /vendor/staff/pending/{userId}/reject
//
// snake_case on the wire, camelCase here (vendorCase.js).
import { createApiClient } from './axiosClient.js';
import { camelize } from './vendorCase.js';

const client = createApiClient();
const get = async (url) => camelize((await client.get(url)).data);
const post = async (url, body) => camelize((await client.post(url, body)).data);
const put = async (url, body) => camelize((await client.put(url, body)).data);

export const getVendorMe = () => get('/vendor/me');
export const getVendorHome = () => get('/vendor/home');
export const getVendorProject = (id) => get(`/vendor/projects/${encodeURIComponent(id)}`);
export const listVendorUpdates = (id) => get(`/vendor/projects/${encodeURIComponent(id)}/updates`);

export const getVendorStaff = () => get('/vendor/staff');
export const saveVendorStaffSites = (userId, projectIds) =>
  put(`/vendor/staff/${encodeURIComponent(userId)}/sites`, { project_ids: projectIds });
export const rotateVendorStaffCode = () => post('/vendor/staff/code/rotate');
export const decideVendorStaff = (userId, approve) =>
  post(`/vendor/staff/pending/${encodeURIComponent(userId)}/${approve ? 'approve' : 'reject'}`);
