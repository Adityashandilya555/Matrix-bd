import React from 'react';
import { useNavigate } from 'react-router-dom';
import PageHeader, { HeaderTag } from '../shared/page-header/PageHeader.jsx';
import Icon from '../shared/primitives/Icon.jsx';
import SearchBox from '../shared/primitives/SearchBox.jsx';
import SubFilterPill from '../shared/primitives/SubFilterPill.jsx';
import ViewMoreButton from '../shared/primitives/ViewMoreButton.jsx';
import { useSession } from '../../state/SessionContext.jsx';
import { getPEQueue } from '../../services/api/projectExcellenceApi.js';
import { projectExcellenceSiteRoute } from '../../router/routes.js';
import { useSiteDataRefresh } from '../../hooks/useSiteDataRefresh.js';
import { emptySearchText, usePagedList } from '../../hooks/usePagedList.js';
import { useFocusSite } from '../../hooks/useFocusSite.js';
import { keyActivate } from '../../lib/a11y.js';
import { matchesSearch } from '../../lib/siteSearch.js';

const STATUS_LABELS = {
  pending: 'Awaiting allocation',
  allocated: 'Allocated',
  budgeting: 'Budgeting',
  approved: 'Approved',
  done: 'Done',
};

const STATUS_FILTERS = [
  { key: 'pending',   label: 'Pending',   color: 'var(--zm-warning)' },
  { key: 'allocated', label: 'Allocated', color: 'var(--zm-accent)' },
  { key: 'budgeting', label: 'Budgeting', color: 'var(--zm-copper)' },
  { key: 'approved',  label: 'Approved',  color: 'var(--zm-success)' },
];

// History tab shows the closed-out tail of the flow: budget approved or done.
const HISTORY_STATUSES = ['approved', 'done'];
const HISTORY_FILTERS = [
  { key: 'approved', label: 'Approved', color: 'var(--zm-success)' },
  { key: 'done',     label: 'Done',     color: 'var(--zm-info)' },
];

const BUDGET_LABELS = {
  draft: 'Draft',
  pending_supervisor: 'Supervisor review',
  pending_admin: 'Admin review',
  approved: 'Approved',
  rejected: 'Rejected',
};

function StatusPill({ value, tone = 'var(--zm-accent)' }) {
  return (
    <span style={{
      display: 'inline-flex', alignItems: 'center', height: 22, padding: '0 10px',
      borderRadius: 4, border: `1px solid ${tone}`, color: tone,
      fontFamily: 'var(--zm-font-body)', fontWeight: 800, fontSize: 10,
      letterSpacing: '0.12em', textTransform: 'uppercase', whiteSpace: 'nowrap',
    }}>
      {value}
    </span>
  );
}

export default function ProjectExcellenceQueuePage({ mode = 'pipeline' }) {
  const isHistory = mode === 'history';
  const filters = isHistory ? HISTORY_FILTERS : STATUS_FILTERS;
  const navigate = useNavigate();
  const { role } = useSession();
  // "View more" batch pager — `total` is the server COUNT(*) of the whole PE
  // queue; `items` are the rows loaded so far. Search and the status filter run
  // over these, so using either loads the remaining batches.
  const [statusFilter, setStatusFilter] = React.useState('all');
  const [search, setSearch] = React.useState('');
  const narrowed = Boolean(search.trim()) || statusFilter !== 'all';
  const { items, total, status, error, hasMore, loadingMore, loadMore, reload } =
    usePagedList(({ limit, offset }) => getPEQueue({ limit, offset }), { loadAll: narrowed });
  // Pipeline and History are the same mounted component, with different statuses.
  React.useEffect(() => { setStatusFilter('all'); setSearch(''); }, [mode]);

  useFocusSite();

  useSiteDataRefresh(reload, { sources: ['project_excellence', 'businessAdmin', 'project'] });

  const open = (row) => navigate(projectExcellenceSiteRoute(row.siteId));
  const COLS = '120px minmax(220px, 1fr) 130px 160px 160px 120px';

  // History only lists the closed-out tail; Pipeline lists everything.
  const scopedItems = isHistory
    ? items.filter((row) => HISTORY_STATUSES.includes(row.excellenceStatus))
    : items;
  const found = scopedItems.filter((row) => matchesSearch(search, [row.siteCode, row.siteName, row.city, row.allocatedToName]));
  const statusCounts = filters.reduce((acc, f) => {
    acc[f.key] = found.filter((row) => row.excellenceStatus === f.key).length;
    return acc;
  }, {});
  const visibleItems = statusFilter === 'all'
    ? found
    : found.filter((row) => row.excellenceStatus === statusFilter);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 18, height: 'calc(100vh - 152px)', minHeight: 400 }}>
      <div style={{ flexShrink: 0, display: 'flex', flexDirection: 'column', gap: 18 }}>
        <PageHeader
        file="No. 10"
        eyebrow="Project Excellence module"
        title={isHistory ? 'History' : 'Pipeline'}
        right={<HeaderTag icon="box" label={isHistory ? 'APPROVED · DONE' : 'DESIGN GFC-APPROVED'}/>}
      />

      {status === 'loading' && (
        <div className="zm-glass" style={{ padding: 24, textAlign: 'center', color: 'var(--zm-fg-3)' }}>
          Loading project excellence queue...
        </div>
      )}

      {error && (
        <div className="zm-glass" style={{ padding: 18, color: 'var(--zm-danger)' }}>{error}</div>
      )}

      {status === 'ready' && items.length > 0 && (
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
          <SearchBox value={search} onChange={setSearch} placeholder="Search code, site, city, person…"/>
          {/* A status nobody has loaded yet still gets its pill while more batches remain. */}
          {filters.filter((f) => (
            hasMore || f.key === statusFilter || scopedItems.some((row) => row.excellenceStatus === f.key)
          )).map((f) => (
            <SubFilterPill
              key={f.key}
              label={f.label}
              count={statusCounts[f.key] || (hasMore ? undefined : 0)}
              color={f.color}
              active={statusFilter === f.key}
              onClick={() => setStatusFilter((s) => (s === f.key ? 'all' : f.key))}
            />
          ))}
        </div>
      )}

      {status === 'ready' && visibleItems.length === 0 && (
        <div className="zm-glass" style={{ padding: 32, textAlign: 'center', color: 'var(--zm-fg-3)' }}>
          <Icon name="box" size={20}/>
          <p style={{ margin: '12px 0 0' }}>
            {narrowed && items.length > 0
              ? emptySearchText(search.trim() ? `No sites match “${search.trim()}”.` : 'No sites match the current status filter.', { hasMore, error })
              : isHistory
                ? 'No project-excellence sites have been approved or completed yet.'
                : 'No design-GFC-approved sites are waiting for Project Excellence right now.'}
          </p>
        </div>
      )}

      </div>

      {status === 'ready' && visibleItems.length > 0 && (
        <div className="zm-glass" style={{ borderRadius: 12, overflow: 'hidden', overflowX: 'auto', flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column' }}>
          <div style={{
            display: 'grid', gridTemplateColumns: COLS, gap: 12, padding: '12px 16px',
            background: 'var(--zm-surface-2)', borderBottom: '1px solid var(--zm-line)',
            fontFamily: 'var(--zm-font-body)', fontWeight: 800, fontSize: 10.5,
            letterSpacing: '0.12em', textTransform: 'uppercase', color: 'var(--zm-fg-3)',
          }}>
            <span>Code</span>
            <span>Site</span>
            <span>City</span>
            <span>Excellence status</span>
            <span>Budget</span>
            <span style={{ textAlign: 'right', paddingRight: 16 }}>Action</span>
          </div>

          <div style={{ overflowY: 'auto' }}>
            {visibleItems.map((row) => (
              <div
                key={row.siteId}
                data-site-id={row.siteId}
              className="zm-row"
              role="button"
              tabIndex={0}
              onClick={() => open(row)}
              onKeyDown={keyActivate(() => open(row))}
              style={{
                display: 'grid', gridTemplateColumns: COLS, gap: 12,
                padding: '14px 16px', borderBottom: '1px solid var(--zm-line-faint)',
                cursor: 'pointer', alignItems: 'center',
              }}
              onMouseEnter={(e) => { e.currentTarget.style.background = 'var(--zm-surface-hover)'; }}
              onMouseLeave={(e) => { e.currentTarget.style.background = 'transparent'; }}
            >
              <span style={{ fontFamily: 'var(--zm-font-mono)', fontSize: 12, color: 'var(--zm-fg-2)' }}>
                {row.siteCode}
              </span>
              <span style={{ fontFamily: 'var(--zm-font-body)', fontSize: 13.5, fontWeight: 800, color: 'var(--zm-fg)' }}>
                {row.siteName}
                {row.allocatedToName && (
                  <span style={{ display: 'block', marginTop: 3, color: 'var(--zm-fg-3)', fontWeight: 600, fontSize: 12 }}>
                    Allocated to {row.allocatedToName}
                  </span>
                )}
              </span>
              <span style={{ color: 'var(--zm-fg-2)' }}>{row.city}</span>
              <StatusPill value={STATUS_LABELS[row.excellenceStatus] || row.excellenceStatus}/>
              <StatusPill
                value={BUDGET_LABELS[row.budgetStatus] || row.budgetStatus}
                tone={row.budgetStatus === 'approved' ? 'var(--zm-success)' : 'var(--zm-copper)'}
              />
              <button
                type="button"
                onClick={(e) => { e.stopPropagation(); open(row); }}
                style={{
                  justifySelf: 'end', marginRight: 16, height: 32, padding: '0 14px', border: 'none',
                  borderRadius: 7, background: 'var(--zm-accent)', color: 'var(--zm-accent-on)',
                  fontFamily: 'var(--zm-font-body)', fontSize: 12, fontWeight: 800,
                  cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: 6,
                }}
              >
                Open<Icon name="arrow" size={12}/>
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Pager loads more of the whole queue; the Pipeline/History scope split
          is applied client-side over the accumulated rows. */}
      {status === 'ready' && (
        <ViewMoreButton
          hasMore={hasMore}
          loadingMore={loadingMore}
          loaded={items.length}
          total={total}
          onClick={loadMore}
        />
      )}
    </div>
  );
}
