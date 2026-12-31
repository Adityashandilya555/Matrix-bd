import React from 'react';
import './approval-center.css';
import { CANVAS_GRID, canvasBackdrop } from '../../lib/surfaces.js';
import { PRODUCT_NAME } from '../../router/routes.js';
import { getAuthToken } from '../../services/api/authToken.js';
import { decodeJwtPayload } from './jwt.js';
import {
  getDesignAdminQueue, adminReviewDeliverable,
  getDesignGfcQueue, getDesignGfcReview, decideGfc,
} from '../../services/api/designApi.js';
import {
  getFinanceQueue, approveFinance, rejectFinance, getBudgetQueue, reviewBudget, fetchBudgetDetail, fetchBudgetDocuments,
  getQualityAuditQueue, confirmQualityAudit, getClosureAdminQueue, finalizeClosure,
  fetchClosureDetail, fetchClosureQAReports,
  getOrg, getAllSites, getSiteHistory,
  getExecutiveRequests, approveExecutiveRequest, rejectExecutiveRequest,
  getModuleAccessRequests, approveModuleAccessRequest, rejectModuleAccessRequest,
  getModuleAccessGrants, revokeModuleAccessGrant,
  getExecModuleAccessRequests, approveExecModuleAccessRequest, rejectExecModuleAccessRequest,
  getExecModuleAccessGrants, revokeExecModuleAccessGrant,
} from '../../services/api/businessAdminApi.js';
import {
  rotateDeptCode, listPendingSupervisors, approveSupervisor, rejectSupervisor, removeOrgUser,
  getObserverCode, rotateObserverCode, listPendingObservers, approveObserver, rejectObserver,
  listObservers, revokeObserver,
} from '../../services/api/adapters/httpAdapter.js';
import { listVendorPending } from '../../services/api/vendorAdminApi.js';
import { waitingOnAdmin } from '../vendor-portal/format.js';

import { T, Icon, IconButton, StatTile, TABULAR, getInitialTheme, persistTheme } from './ui/kit.jsx';
import Sidebar from './ui/Sidebar.jsx';
import { useQueue } from './ui/useQueue.js';
import ApprovalCenter from './approval/ApprovalCenter.jsx';
import DepartmentsTab from './departments/DepartmentsTab.jsx';
import { mergePending } from './departments/pendingQueue.js';
import SitesTab, { classifyCounts } from './sites/SitesTab.jsx';
import LaunchApprovalTab, { LAUNCH_ACTIONABLE_STATUSES } from './launch/LaunchApprovalTab.jsx';
import { getLaunchQueue } from '../../services/api/launchApprovalApi.js';
import FinancialClosureTab from './closure/FinancialClosureTab.jsx';
import WorkspaceSwitcherPanel from './WorkspaceSwitcherPanel.jsx';
import FitoutAdmin from '../project/fitout/FitoutAdmin.jsx';
import IntegrationsTab from './integrations/IntegrationsTab.jsx';
import LiveDashboard from '../shared/dashboard/LiveDashboard.jsx';

// Real API wiring. Injectable so the dev preview (and tests) can drive the whole
// portal with mock data — see ./_preview/ApprovalCenterPreview.jsx.
// Stable empty fetcher for queues a partial injected map does not cover.
const NO_ROWS = async () => [];

export const REAL_FETCHERS = {
  // Observer — workspace-wide read-only role
  getObserverCode, rotateObserverCode,
  listPendingObservers, approveObserver, rejectObserver,
  listActiveObservers: listObservers, revokeObserver,
  listDeliverables:  getDesignAdminQueue,
  reviewDeliverable: adminReviewDeliverable,
  listGfc:           getDesignGfcQueue,
  reviewGfcPackage:  getDesignGfcReview,
  decideGfc,
  listFinance:       getFinanceQueue,
  approveFinance,
  rejectFinance,
  listBudget:        getBudgetQueue,
  reviewBudget,
  fetchBudgetDetail,
  fetchBudgetDocuments,
  listQualityAudit:  getQualityAuditQueue,
  confirmQualityAudit,
  listClosure:       getClosureAdminQueue,
  finalizeClosure,
  fetchClosureDetail,
  fetchClosureQAReports,
  listSupervisors:   listPendingSupervisors,
  approveSupervisor,
  rejectSupervisor,
  listExecutiveReqs: getExecutiveRequests,
  listModuleAccessReqs: getModuleAccessRequests,
  approveModuleAccessReq: approveModuleAccessRequest,
  rejectModuleAccessReq: rejectModuleAccessRequest,
  listModuleAccessGrants: getModuleAccessGrants,
  revokeModuleAccessGrant,
  listExecModuleAccessReqs: getExecModuleAccessRequests,
  approveExecModuleAccessReq: approveExecModuleAccessRequest,
  rejectExecModuleAccessReq: rejectExecModuleAccessRequest,
  listExecModuleAccessGrants: getExecModuleAccessGrants,
  revokeExecModuleAccessGrant,
  approveExecutiveReq: approveExecutiveRequest,
  rejectExecutiveReq: rejectExecutiveRequest,
  removeOrgUser,
  rotateDeptCode,
  listOrg:           getOrg,
  // A COUNT, not a page of rows: the badge asks for the actionable statuses with
  // limit 1 and reads `total`, which the backend counts before paging. Counting
  // loaded rows undercounted every queue longer than the endpoint's 500 default.
  listLaunchQueue:   () => getLaunchQueue({ statusFilter: LAUNCH_ACTIONABLE_STATUSES.join(','), limit: 1 }),
  // Also a count: vendor POs and people this admin has to approve.
  listVendorWaiting: async () => ({ items: [], total: waitingOnAdmin(await listVendorPending()) }),
  listSites:         getAllSites,
  fetchSiteHistory:  getSiteHistory,
};

const TABS = [
  { key: 'overview',    label: 'Overview',         icon: Icon.grid },
  { key: 'approvals',   label: 'Approval Center',  icon: Icon.check },
  { key: 'launch',      label: 'Launch Approvals', icon: Icon.flag },
  { key: 'closure',     label: 'Financial Closure', icon: Icon.rupee },
  { key: 'departments', label: 'Departments',       icon: Icon.key },
  { key: 'sites',       label: 'Sites',             icon: Icon.pin },
  { key: 'workspace',   label: 'Workspace Access',  icon: Icon.external },
  { key: 'vendors',     label: 'Vendors',           icon: Icon.box },
  { key: 'integrations', label: 'Integrations',     icon: Icon.external },
];

// Injected fetchers (tests) that don't supply the dashboard's own calls get a
// quiet stand-in, so the Overview tab never reaches for a real server there.
const QUIET_DASHBOARD = {
  getDashboardSummary: () => new Promise(() => {}),
  getDashboardVersion: () => new Promise(() => {}),
};

// The page around it keeps the open tab in the address: `initialTab` is what it says
// there, and `onTab` is told when another tab is chosen in the sidebar.
export default function TeamDashboard({ onLogout, fetchers = REAL_FETCHERS, workspaceName, initialTab, onTab }) {
  const dashboardDeps = fetchers === REAL_FETCHERS
    ? undefined
    : (fetchers.getDashboardSummary ? { getDashboardSummary: fetchers.getDashboardSummary, getDashboardVersion: fetchers.getDashboardVersion } : QUIET_DASHBOARD);
  const company = workspaceName ?? (() => {
    const p = decodeJwtPayload(getAuthToken());
    return p.workspace_name || p.tenant_name || p.company || '';
  })();

  const named = TABS.some((t) => t.key === initialTab) ? initialTab : 'overview';
  const [tab, setTab] = React.useState(named);
  React.useEffect(() => setTab(named), [named]); // the browser's Back and Forward
  // A backend without the dashboard endpoints: open the Approval Center instead.
  const showApprovals = React.useCallback(() => setTab('approvals'), []);
  // Which Sites sub-tab to show; lets the KPI tiles deep-link (e.g. the
  // "Completed sites" tile jumps straight to the Completed filter).
  const [sitesFilter, setSitesFilter] = React.useState('active');
  const openSites = (filter) => { setSitesFilter(filter); setTab('sites'); };
  const [refreshingAll, setRefreshingAll] = React.useState(false);
  const [theme, setTheme] = React.useState(getInitialTheme);
  const toggleTheme = () => setTheme((t) => { const next = t === 'dark' ? 'light' : 'dark'; persistTheme(next); return next; });
  const [navExpanded, setNavExpanded] = React.useState(() => {
    try { return window.localStorage.getItem('ac-nav') !== 'collapsed'; } catch { return true; }
  });
  const toggleNav = () => setNavExpanded((v) => {
    const next = !v;
    try { window.localStorage.setItem('ac-nav', next ? 'expanded' : 'collapsed'); } catch { /* ignore */ }
    return next;
  });

  // Approval queues (aggregated by site below)
  const [deliverables, loadDeliverables] = useQueue(fetchers.listDeliverables);
  const [gfc, loadGfc] = useQueue(fetchers.listGfc);
  const [finance, loadFinance] = useQueue(fetchers.listFinance);
  const [budget, loadBudget] = useQueue(fetchers.listBudget);
  const [qualityAudit, loadQualityAudit] = useQueue(fetchers.listQualityAudit);
  const [closure, loadClosure] = useQueue(fetchers.listClosure);
  // Departments
  const [supervisors, loadSupervisors] = useQueue(fetchers.listSupervisors);
  const [executiveRequests, loadExecutiveRequests] = useQueue(fetchers.listExecutiveReqs);
  // Cross-module workspace access: requests awaiting a decision, and the grants
  // currently live. Two queues over one table (20260930).
  // `|| NO_ROWS`: injected fetcher maps (the dev preview, tests) carry only the
  // keys that harness cares about, and useQueue calls whatever it is handed —
  // so a missing key would render this section in an error state rather than
  // simply empty. A module-level constant, not an inline arrow, or the
  // useCallback inside useQueue would see a new function every render.
  const [moduleAccessRequests, loadModuleAccessRequests] = useQueue(fetchers.listModuleAccessReqs || NO_ROWS);
  const [moduleAccessGrants, loadModuleAccessGrants] = useQueue(fetchers.listModuleAccessGrants || NO_ROWS);
  // The executive sibling (20261022), same two-queue shape and same NO_ROWS
  // fallback for injected fetcher maps.
  const [execAccessRequests, loadExecAccessRequests] = useQueue(fetchers.listExecModuleAccessReqs || NO_ROWS);
  const [execAccessGrants, loadExecAccessGrants] = useQueue(fetchers.listExecModuleAccessGrants || NO_ROWS);
  const [org, loadOrg] = useQueue(fetchers.listOrg);
  const [observerPending, loadObservers] = useQueue(fetchers.listPendingObservers);
  // The roster of APPROVED observers. Its own queue, not a filter over the
  // pending one — the two come from different endpoints and only overlap in
  // that neither shows an observer once the other does.
  const [observerRoster, loadObserverRoster] = useQueue(fetchers.listActiveObservers);
  // The code is a single value rather than a queue, and is only read here.
  const [observerCode, setObserverCode] = React.useState(null);
  const [observerRotating, setObserverRotating] = React.useState(false);
  const [observerBusyId, setObserverBusyId] = React.useState(null);

  const loadObserverCode = React.useCallback(async () => {
    if (!fetchers.getObserverCode) return;
    try { setObserverCode(await fetchers.getObserverCode()); } catch { /* section still renders */ }
  }, [fetchers]);
  React.useEffect(() => { loadObserverCode(); }, [loadObserverCode]);
  // Launch approvals — fetched here too, so the sidebar can carry a badge for
  // work waiting on the admin without the tab having to be open. The tab keeps
  // its own copy: it needs the full queue for its filters either way.
  // Defaulted so an injected fetcher set without this key (the dev preview,
  // tests) renders a badge-less item instead of erroring; memoized because
  // useQueue re-runs whenever the fetcher identity changes.
  const listLaunchQueue = React.useMemo(
    () => fetchers.listLaunchQueue || (async () => ({ items: [], total: 0 })),
    [fetchers],
  );
  const [launchQueue, loadLaunchQueue] = useQueue(listLaunchQueue);
  // The server's count of the actionable statuses, so the badge stays exact
  // however long the queue grows — filtering a loaded page could only ever see
  // the first 500 rows.
  const launchActionable = launchQueue.total;
  const [vendorWaiting, loadVendorWaiting] = useQueue(fetchers.listVendorWaiting || NO_ROWS);
  // Sites
  const [sites, loadSites] = useQueue(fetchers.listSites);

  // ── aggregate the four approval queues into one site-centric list ──
  const approvalSites = React.useMemo(() => {
    const map = new Map();
    const ensure = (s) => {
      if (!map.has(s.siteId)) {
        map.set(s.siteId, {
          siteId: s.siteId, siteCode: s.siteCode, siteName: s.siteName, city: s.city,
          design: { deliverables: [], gfcPending: false, boqAmount: null },
          payment: null, project: null, qualityAudit: null, financialClosure: null,
        });
      }
      return map.get(s.siteId);
    };
    for (const s of deliverables.items || []) ensure(s).design.deliverables = s.deliverables || [];
    for (const s of gfc.items || []) { const e = ensure(s); e.design.gfcPending = true; e.design.boqAmount = s.boqEstimatedAmount ?? null; }
  for (const s of finance.items || []) ensure(s).payment = {
    caCode: s.caCode,
    kycVerified: s.kycVerified,
    financeAmount: s.financeAmount,
    submittedByName: s.submittedByName,
    legalDdStatus: s.legalDdStatus,
    agreementStatus: s.agreementStatus,
    licensingStatus: s.licensingStatus,
  };
  for (const s of budget.items || []) ensure(s).project = {
    budgetStatus: s.budgetStatus,
    budgetTotal: s.budgetTotal,
    totalIndoorAreaSqft: s.totalIndoorAreaSqft,
    totalAreaSqft: s.totalAreaSqft,
    covers: s.covers,
    submittedByName: s.submittedByName,
  };
  for (const s of qualityAudit.items || []) ensure(s).qualityAudit = {
    inspectionDate: s.inspectionDate,
    submittedByName: s.submittedByName,
  };
  for (const s of closure.items || []) ensure(s).financialClosure = {
    closureStatus: s.closureStatus,
    gfcBudgetTotal: s.gfcBudgetTotal,
    closureBudgetTotal: s.closureBudgetTotal,
    variationTotal: s.variationTotal,
    submittedByName: s.submittedByName,
  };
    return [...map.values()];
  }, [deliverables.items, gfc.items, finance.items, budget.items, qualityAudit.items, closure.items]);

  const aq = [deliverables, gfc, finance, budget, qualityAudit, closure];
  // Resilient: only block the whole center if EVERY queue failed. One queue
  // failing (e.g. project-budget routes not deployed yet) still shows the rest.
  const approvalStatus = aq.some((q) => q.status === 'loading') ? 'loading'
    : aq.every((q) => q.status === 'error') ? 'error' : 'ready';
  const approvalError = aq.find((q) => q.status === 'error')?.error;
  const approvalData = { status: approvalStatus, sites: approvalSites, error: approvalError };

  const reloadApprovals = (silent) => Promise.all([loadDeliverables(silent), loadGfc(silent), loadFinance(silent), loadBudget(silent), loadQualityAudit(silent), loadClosure(silent)]);

  // ── derived counts ──
  const designSites = approvalSites.filter((s) => (s.design.deliverables.length + (s.design.gfcPending ? 1 : 0)) > 0).length;
  const paymentSites = approvalSites.filter((s) => s.payment).length;
  // Supervisors AND observers. The Departments tab merges the two queues, but
  // these three surfaces are how someone LEARNS there is anything to approve —
  // the nav badge, the attention line and the Pending requests tile. Counting
  // supervisors only meant a workspace whose sole pending request was an
  // observer showed a zero badge and "You're all caught up", which is the same
  // "sits unnoticed" problem the merge removed, one level up.
  const pendingAccess = mergePending(supervisors, observerPending);
  const pendingAccessCount = pendingAccess.items.length;
  // Executive cross-module requests (20261022) are a third way to be waiting
  // on this admin. The nav badge counted them, but the attention line and the
  // tile did not, so a workspace whose only pending work was one of these read
  // "You're all caught up" with a zero tile.
  const execAccessCount = execAccessRequests.items.length;
  const sitesCount = sites.total || sites.items.length;
  // Count completed sites with the SAME rule the Sites → Completed tab uses, so
  // the tile and the tab never disagree (they used different definitions before).
  const completedSites = classifyCounts(sites.items || []).completed;

  // ── handlers ──
  const handlers = {
    // approvals
    onDeliverableDecide: async (siteId, kind, payload) => { await fetchers.reviewDeliverable(siteId, kind, payload); await loadDeliverables(true); },
    fetchGfcReview: fetchers.reviewGfcPackage,
    onGfcDecide: async (siteId, payload) => { await fetchers.decideGfc(siteId, payload); await loadGfc(true); },
    onApproveFinance: async (siteId) => { await fetchers.approveFinance(siteId); await loadFinance(true); },
    onRejectFinance: async (siteId, reason) => { await fetchers.rejectFinance(siteId, reason); await loadFinance(true); },
    fetchBudgetDetail: fetchers.fetchBudgetDetail,
    fetchBudgetDocuments: fetchers.fetchBudgetDocuments,
    onBudgetDecide: async (siteId, payload) => { await fetchers.reviewBudget(siteId, payload); await loadBudget(true); },
    onQualityConfirm: async (siteId, payload) => { await fetchers.confirmQualityAudit(siteId, payload); await loadQualityAudit(true); },
    fetchClosureDetail: fetchers.fetchClosureDetail,
    fetchClosureDocuments: fetchers.fetchBudgetDocuments,  // kind-parameterized: excellence + closure
    fetchClosureQAReports: fetchers.fetchClosureQAReports,
    onClosureFinalize: async (siteId, payload) => { await fetchers.finalizeClosure(siteId, payload); await loadClosure(true); },
    // departments
    //
    // One queue, two roles. The Awaiting approval list holds pending supervisors
    // AND pending observers, so these dispatch on `kind` — the endpoints are
    // deliberately not interchangeable: approving a supervisor also writes a
    // user_module_memberships row, and approving an observer must not (an
    // observer is workspace-wide and holds no membership).
    onApprovePending: (u) => (
      u.kind === 'observer' ? handlers.onApproveObserver(u) : handlers.onApproveSupervisor(u)
    ),
    onRejectPending: (u) => (
      u.kind === 'observer' ? handlers.onRejectObserver(u) : handlers.onRejectSupervisor(u)
    ),
    onApproveSupervisor: async (u) => { await fetchers.approveSupervisor(u.id, u.module); await loadSupervisors(true); await loadOrg(true); },
    onRejectSupervisor: async (u) => { await fetchers.rejectSupervisor(u.id); await loadSupervisors(true); },
    onApproveExecutiveReq: async (reqId) => { await fetchers.approveExecutiveReq(reqId); await loadExecutiveRequests(true); await loadOrg(true); },
    onRejectExecutiveReq: async (reqId) => { await fetchers.rejectExecutiveReq(reqId); await loadExecutiveRequests(true); },
    onRotate: async (moduleKey) => { await fetchers.rotateDeptCode(moduleKey); await loadOrg(true); },
    // `ctx` is {module, supervisorId} when Remove was pressed inside a
    // supervisor's group, and undefined for a supervisor row or an unassigned
    // executive. With it the backend unlinks that one team; without it it
    // deactivates the account, exactly as before.
    onRemoveUser: async (u, ctx) => {
      if (!fetchers.removeOrgUser) return;
      await fetchers.removeOrgUser(u.id, ctx);
      await loadOrg(true);
    },
    // observer
    onRotateObserverCode: async () => {
      setObserverRotating(true);
      try { setObserverCode(await fetchers.rotateObserverCode()); }
      finally { setObserverRotating(false); }
    },
    onApproveObserver: async (u) => {
      setObserverBusyId(u.id);
      try {
        await fetchers.approveObserver(u.id);
        // Both lists: the person leaves the queue and joins the roster.
        await Promise.all([loadObservers(true), loadObserverRoster(true)]);
      }
      finally { setObserverBusyId(null); }
    },
    onRejectObserver: async (u) => {
      setObserverBusyId(u.id);
      try { await fetchers.rejectObserver(u.id); await loadObservers(true); }
      finally { setObserverBusyId(null); }
    },
    onRevokeObserver: async (u) => {
      setObserverBusyId(u.id);
      try { await fetchers.revokeObserver(u.id); await loadObserverRoster(true); }
      finally { setObserverBusyId(null); }
    },
    reloadObservers: (silent) => Promise.all([loadObservers(silent), loadObserverRoster(silent)]),
    reloadPendingSupervisors: loadSupervisors,
    reloadExecutiveRequests: loadExecutiveRequests,
    // Approving or withdrawing changes who may act in a module, so the org tree
    // is reloaded alongside — the same pairing the supervisor approvals use.
    onApproveModuleAccess: async (id) => {
      await fetchers.approveModuleAccessReq(id);
      await Promise.all([loadModuleAccessRequests(true), loadModuleAccessGrants(true)]);
    },
    onRejectModuleAccess: async (id) => {
      await fetchers.rejectModuleAccessReq(id);
      await loadModuleAccessRequests(true);
    },
    onRevokeModuleAccess: async (id) => {
      await fetchers.revokeModuleAccessGrant(id);
      await Promise.all([loadModuleAccessGrants(true), loadOrg(true)]);
    },
    reloadModuleAccessRequests: loadModuleAccessRequests,
    reloadModuleAccessGrants: loadModuleAccessGrants,
    // Approving adds the executive to a supervisor's team, withdrawing ends
    // their delegations — both change the org tree, so it reloads alongside.
    onApproveExecModuleAccess: async (id) => {
      await fetchers.approveExecModuleAccessReq(id);
      await Promise.all([loadExecAccessRequests(true), loadExecAccessGrants(true), loadOrg(true)]);
    },
    onRejectExecModuleAccess: async (id) => {
      await fetchers.rejectExecModuleAccessReq(id);
      await loadExecAccessRequests(true);
    },
    onRevokeExecModuleAccess: async (id) => {
      await fetchers.revokeExecModuleAccessGrant(id);
      await Promise.all([loadExecAccessGrants(true), loadOrg(true)]);
    },
    reloadExecModuleAccessRequests: loadExecAccessRequests,
    reloadExecModuleAccessGrants: loadExecAccessGrants,
    reloadOrg: loadOrg,
  };

  const refreshAll = async (silent = false) => {
    if (!silent) setRefreshingAll(true);
    try { await Promise.all([reloadApprovals(true), loadSupervisors(true), loadExecutiveRequests(true), loadModuleAccessRequests(true), loadModuleAccessGrants(true), loadExecAccessRequests(true), loadExecAccessGrants(true), loadOrg(true), loadSites(true), loadLaunchQueue(true), loadVendorWaiting(true)]); }
    finally { if (!silent) setRefreshingAll(false); }
  };

  React.useEffect(() => {
    // Hidden tabs skip the tick — refreshAll fans out five requests, so a
    // forgotten background tab must not keep hammering the backend. (#386)
    const pollId = window.setInterval(() => {
      if (document.visibilityState !== 'hidden') refreshAll(true);
    }, 30000);
    return () => window.clearInterval(pollId);
  }, [reloadApprovals, loadSupervisors, loadExecutiveRequests, loadOrg, loadSites, loadLaunchQueue, loadVendorWaiting]);

  // Counts by tab key, not position, so adding a tab can't shift a badge onto
  // its neighbour. Tabs without an entry (Financial Closure, ...) load
  // their own counts inside the tab.
  const navCounts = {
    approvals: approvalSites.length,
    launch: launchActionable,
    departments: pendingAccessCount + executiveRequests.items.length + execAccessCount,
    vendors: vendorWaiting.total,
  };
  const navItems = TABS.map((t) => (t.key in navCounts ? { ...t, count: navCounts[t.key] } : { ...t }));

  // The vendor fit-out brings its own title, so the portal's stays off that tab.
  const ownHeader = tab === 'vendors';

  return (
    <div className="ac-root" data-theme={theme}
      style={{ height: '100vh', background: 'var(--zm-bg)', color: 'var(--zm-fg)', display: 'flex', boxSizing: 'border-box' }}>
      <Sidebar items={navItems} active={tab} onChange={(t) => { setTab(t); onTab?.(t); }}
        expanded={navExpanded} onToggleExpanded={toggleNav}
        theme={theme} onToggleTheme={toggleTheme} onLogout={onLogout} />

      {/* Vignette on this non-scrolling wrapper, grid on the scroller:
          see canvasBackdrop in lib/surfaces.js. */}
      <div style={{ flex: 1, minWidth: 0, height: '100%', display: 'flex', ...canvasBackdrop(theme === 'dark') }}>
      <main className="zm-app-main" style={{ flex: 1, minWidth: 0, height: '100%', overflowY: 'auto', ...CANVAS_GRID,
      }}>
        <div style={{ maxWidth: 1080, margin: '0 auto', padding: '30px 34px 60px' }}>

          {/* ── Header ── */}
          {!ownHeader && <><header style={{ display: 'flex', alignItems: 'flex-start', gap: 16, marginBottom: 22, flexWrap: 'wrap' }}>
            <div style={{ minWidth: 0 }}>
              <div style={{ fontSize: 11, letterSpacing: '0.22em', textTransform: 'uppercase', color: T.textMuted }}>{PRODUCT_NAME} · Business admin</div>
              <h1 style={{ margin: '5px 0 0', fontSize: 28, fontWeight: 700, letterSpacing: '-0.02em', color: T.text, fontFamily: 'var(--zm-font-display)' }}>{company || 'Workspace'}</h1>
              <div style={{ marginTop: 3, fontSize: 13, color: T.textMuted }}>Approval center</div>
            </div>
            <span style={{ flex: 1 }} />
            <IconButton label="Refresh all" loading={refreshingAll} onClick={refreshAll}><Icon.refresh size={16} /></IconButton>
          </header>

        {/* ── Attention summary ── */}
        <div style={{ marginBottom: 16, fontSize: 14, color: T.textMuted }}>
          {approvalStatus === 'loading' ? <span>Loading your approval queues…</span>
            : approvalSites.length > 0 ? (
              <span><strong style={{ color: T.warnText, ...TABULAR }}>{approvalSites.length}</strong>{' '}
                {approvalSites.length === 1 ? 'site is' : 'sites are'} awaiting your approval.</span>)
            : approvalStatus === 'error' ? (
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 7, color: T.dangerText }}>
                <Icon.alert size={15} /> Some queues couldn’t load — use Retry below.</span>)
            : navCounts.departments + vendorWaiting.total > 0 ? <span>No sites are awaiting your approval.</span>
            : (<span style={{ display: 'inline-flex', alignItems: 'center', gap: 7, color: T.successText }}>
                <Icon.check size={16} /> You’re all caught up — nothing awaiting approval.</span>)}

          {pendingAccessCount > 0 && (
            <span style={{ marginLeft: 10, display: 'inline-flex', alignItems: 'center', gap: 5 }}>
              · <Icon.users size={14} style={{ color: T.warnText }} /> <span style={{ color: T.warnText }}>{pendingAccessCount} awaiting approval</span>
            </span>
          )}
          {executiveRequests.items.length > 0 && (
            <span style={{ marginLeft: 10, display: 'inline-flex', alignItems: 'center', gap: 5 }}>
              · <Icon.doc size={14} style={{ color: T.warnText }} /> <span style={{ color: T.warnText }}>{executiveRequests.items.length} executive {executiveRequests.items.length === 1 ? 'request' : 'requests'}</span>
            </span>
          )}
          {vendorWaiting.total > 0 && (
            <span style={{ marginLeft: 10, display: 'inline-flex', alignItems: 'center', gap: 5 }}>
              · <Icon.box size={14} style={{ color: T.warnText }} /> <span style={{ color: T.warnText }}>{vendorWaiting.total} vendor {vendorWaiting.total === 1 ? 'approval' : 'approvals'}</span>
            </span>
          )}
          {execAccessCount > 0 && (
            <span style={{ marginLeft: 10, display: 'inline-flex', alignItems: 'center', gap: 5 }}>
              · <Icon.external size={14} style={{ color: T.warnText }} /> <span style={{ color: T.warnText }}>{execAccessCount} module access {execAccessCount === 1 ? 'request' : 'requests'}</span>
            </span>
          )}
        </div></>}

        {/* ── Overview tiles (the Overview tab draws its own live ones) ── */}
        {tab !== 'overview' && !ownHeader && <div className="ac-stagger" style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(212px, 1fr))', gap: 14, marginBottom: 24 }}>
          <StatTile icon={Icon.pin} label="Total sites" count={sitesCount} tone="peach"
            loading={sites.status === 'loading'} caption="in the system" onClick={() => openSites('active')} />
          <StatTile icon={Icon.check} label="Awaiting approval" count={approvalSites.length} tone="slate"
            loading={approvalStatus === 'loading'} caption={approvalSites.length ? `${designSites} design · ${paymentSites} payment` : 'all clear'}
            onClick={() => setTab('approvals')} />
          <StatTile icon={Icon.flag} label="Completed sites" count={completedSites} tone="mint"
            loading={sites.status === 'loading'} caption={completedSites ? 'project done' : 'none yet'} onClick={() => openSites('completed')} />
          <StatTile icon={Icon.users} label="Pending requests" count={pendingAccessCount + execAccessCount} tone="blue"
            loading={pendingAccess.status === 'loading'} caption="workspace access" onClick={() => setTab('departments')} />
        </div>}

          {/* ── Panels ── */}
          <div key={tab} className="ac-fade-in">
            {tab === 'overview' && <LiveDashboard viewer={decodeJwtPayload(getAuthToken()).user_metadata?.full_name} deps={dashboardDeps} onUnavailable={showApprovals} />}
            {tab === 'approvals' && (
              <ApprovalCenter data={approvalData} handlers={handlers} onRetry={() => reloadApprovals(false)} />
            )}
            {tab === 'launch' && (
              <LaunchApprovalTab />
            )}
            {tab === 'closure' && <FinancialClosureTab />}
            {tab === 'departments' && (
              <DepartmentsTab org={org} pendingSupervisors={supervisors} executiveRequests={executiveRequests}
              moduleAccess={{ requests: moduleAccessRequests, grants: moduleAccessGrants }}
              execModuleAccess={{ requests: execAccessRequests, grants: execAccessGrants }}
              observers={{ code: observerCode, pending: observerPending, roster: observerRoster,
                rotating: observerRotating, busyId: observerBusyId }}
              handlers={handlers} />
            )}
            {tab === 'sites' && (
              <SitesTab data={sites} fetchHistory={fetchers.fetchSiteHistory} onRetry={loadSites}
                filter={sitesFilter} onFilterChange={setSitesFilter} />
            )}
            {tab === 'workspace' && <WorkspaceSwitcherPanel />}
            {tab === 'vendors' && <FitoutAdmin onDecided={() => loadVendorWaiting(true)} />}
            {tab === 'integrations' && <IntegrationsTab />}
          </div>
        </div>
      </main>
      </div>
    </div>
  );
}
