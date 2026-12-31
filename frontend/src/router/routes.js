// Route path constants. Always import from here — never hardcode paths in components.
export const ROUTES = {
  OVERVIEW:               '/',
  MY_DASHBOARD:           '/dashboard',
  PIPELINE:               '/pipeline',
  SHORTLIST:              '/shortlist',
  STAGING_EXEC:           '/staging/exec',
  STAGING_SUPERVISOR:     '/staging/supervisor',
  STAGING:                '/staging',
  ARCHIVE:                '/archive',
  TEAM:                   '/team',
  MODULE_ACCESS:          '/module-access',
  DD_FAILED:              '/dd-failed',
  BD_SITE_STATUS:         '/sites/:siteId/status',
  BD_SITE_FINANCE:        '/sites/:siteId/finance',
  BD_SITE_STAGES:         '/sites/:siteId/stages',
  LEGAL:                  '/legal',
  LEGAL_OVERVIEW:         '/legal/overview',
  LEGAL_CHANGE_REQUESTS:  '/legal/change-requests',
  LEGAL_REJECTED:         '/legal/rejected',
  LEGAL_HISTORY:          '/legal/history',
  LEGAL_HISTORY_SITE:     '/legal/history/:siteId',
  LEGAL_PROCESS_FLOW:     '/legal/process-flow',
  LEGAL_PROCESS_FLOW_SITE: '/legal/process-flow/:siteId',
  LEGAL_SITE_DDR:         '/legal/sites/:siteId/ddr',
  LEGAL_SITE_AGREEMENT:   '/legal/sites/:siteId/agreement',
  LEGAL_SITE_LICENSING:   '/legal/sites/:siteId/licensing',
  PAYMENT:                '/payment',
  LAUNCH:                 '/launch',
  DESIGN:                 '/design',
  DESIGN_OVERVIEW:        '/design/overview',
  DESIGN_SITE:            '/design/sites/:siteId',
  DESIGN_HISTORY:         '/design/history',
  DESIGN_HISTORY_SITE:    '/design/history/:siteId',
  DESIGN_PROCESS_FLOW:    '/design/process-flow',
  DESIGN_PROCESS_FLOW_SITE: '/design/process-flow/:siteId',
  PROJECT:                '/project',
  PROJECT_OVERVIEW:       '/project/overview',
  PROJECT_SITES:          '/project/sites',
  PROJECT_SITE:           '/project/:siteId',
  PROJECT_HISTORY:        '/project/history',
  PROJECT_HISTORY_SITE:   '/project/history/:siteId',
  PROJECT_PROCESS_FLOW:   '/project/process-flow',
  PROJECT_PROCESS_FLOW_SITE: '/project/process-flow/:siteId',
  PROJECT_NSO_HANDOVER:   '/project/nso-handover',
  PROJECT_FINANCIAL_CLOSURE: '/project/financial-closure',
  PROJECT_FINANCIAL_CLOSURE_SITE: '/project/financial-closure/:siteId',
  NSO:                    '/nso',
  NSO_OVERVIEW:           '/nso/overview',
  NSO_SITE:               '/nso/:siteId',
  NSO_HISTORY:            '/nso/history',
  NSO_HISTORY_SITE:       '/nso/history/:siteId',
  NSO_PROCESS_FLOW:       '/nso/process-flow',
  NSO_PROCESS_FLOW_SITE:  '/nso/process-flow/:siteId',
  PROJECT_EXCELLENCE:               '/project-excellence',
  PROJECT_EXCELLENCE_OVERVIEW:      '/project-excellence/overview',
  PROJECT_EXCELLENCE_HISTORY:       '/project-excellence/history',
  PROJECT_EXCELLENCE_QUALITY_AUDIT: '/project-excellence/quality-audit',
  PROJECT_EXCELLENCE_SITE:          '/project-excellence/:siteId',
  ADD_DETAILS:            '/shortlist/:code/details',
  LOI_TIMELINE:           '/shortlist/:code/timeline',
  SITE_TRACKER:           '/staging-flow',
  SITE_TRACKER_DETAIL:    '/staging-flow/:siteId',
  DASHBOARD_MINIMAL_PREVIEW: '/dashboard-minimal-preview',
  // Vendor platform — its own portal outside the tenant shell (modules/vendor-portal).
  VENDOR:                 '/vendor',
  // The Project team's side of the vendor platform, inside the Matrix shell.
  PROJECT_VENDOR_FITOUT:  '/project/vendor-fitout',
};

// Vendors do not sign in: Blue Tokai staff run fit-outs from Project → Vendor
// fit-out. The vendor login and portal are kept, only hidden. `true` brings back
// the Retail / Vendor choice on the login page and the bell's portal link.
export const VENDOR_LOGIN_VISIBLE = false;

export function loiTimelineRoute(code) {
  return ROUTES.LOI_TIMELINE.replace(':code', code);
}

export function legalSiteDdrRoute(siteId) {
  return ROUTES.LEGAL_SITE_DDR.replace(':siteId', siteId);
}

export function legalSiteAgreementRoute(siteId) {
  return ROUTES.LEGAL_SITE_AGREEMENT.replace(':siteId', siteId);
}

export function legalSiteLicensingRoute(siteId) {
  return ROUTES.LEGAL_SITE_LICENSING.replace(':siteId', siteId);
}

export function legalHistorySiteRoute(siteId) {
  return ROUTES.LEGAL_HISTORY_SITE.replace(':siteId', siteId);
}

export function legalProcessFlowSiteRoute(siteId) {
  return ROUTES.LEGAL_PROCESS_FLOW_SITE.replace(':siteId', siteId);
}

export function designSiteRoute(siteId) {
  return ROUTES.DESIGN_SITE.replace(':siteId', siteId);
}

export function designHistorySiteRoute(siteId) {
  return ROUTES.DESIGN_HISTORY_SITE.replace(':siteId', siteId);
}

export function designProcessFlowSiteRoute(siteId) {
  return ROUTES.DESIGN_PROCESS_FLOW_SITE.replace(':siteId', siteId);
}

export function projectSiteRoute(siteId) {
  return ROUTES.PROJECT_SITE.replace(':siteId', siteId);
}

export function projectHistorySiteRoute(siteId) {
  return ROUTES.PROJECT_HISTORY_SITE.replace(':siteId', siteId);
}

export function projectProcessFlowSiteRoute(siteId) {
  return ROUTES.PROJECT_PROCESS_FLOW_SITE.replace(':siteId', siteId);
}

export function projectFinancialClosureSiteRoute(siteId) {
  return ROUTES.PROJECT_FINANCIAL_CLOSURE_SITE.replace(':siteId', siteId);
}

export function nsoSiteRoute(siteId) {
  return ROUTES.NSO_SITE.replace(':siteId', siteId);
}

export function nsoHistorySiteRoute(siteId) {
  return ROUTES.NSO_HISTORY_SITE.replace(':siteId', siteId);
}

export function nsoProcessFlowSiteRoute(siteId) {
  return ROUTES.NSO_PROCESS_FLOW_SITE.replace(':siteId', siteId);
}

export function projectExcellenceSiteRoute(siteId) {
  return ROUTES.PROJECT_EXCELLENCE_SITE.replace(':siteId', siteId);
}

export function bdSiteStatusRoute(siteId) {
  return ROUTES.BD_SITE_STATUS.replace(':siteId', siteId);
}

export function bdSiteFinanceRoute(siteId) {
  return ROUTES.BD_SITE_FINANCE.replace(':siteId', siteId);
}

export function bdSiteStagesRoute(siteId, focusStage) {
  const base = ROUTES.BD_SITE_STAGES.replace(':siteId', siteId);
  return focusStage ? `${base}?stage=${encodeURIComponent(focusStage)}` : base;
}

export function siteTrackerDetailRoute(siteId) {
  return ROUTES.SITE_TRACKER_DETAIL.replace(':siteId', siteId);
}

// App-wide display name — import from here, never hardcode in components.
export const PRODUCT_NAME = 'RETAILEXPANSION.IN';
