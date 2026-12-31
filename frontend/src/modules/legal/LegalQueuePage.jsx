import React from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import PageHeader, { HeaderTag } from '../shared/page-header/PageHeader.jsx';
import Icon from '../shared/primitives/Icon.jsx';
import SearchBox from '../shared/primitives/SearchBox.jsx';
import SubFilterPill from '../shared/primitives/SubFilterPill.jsx';
import ViewMoreButton from '../shared/primitives/ViewMoreButton.jsx';
import { useFocusSite } from '../../hooks/useFocusSite.js';
import { useSession } from '../../state/SessionContext.jsx';
import { getLegalQueue } from '../../services/api/legalApi.js';
import { legalSiteAgreementRoute, legalSiteDdrRoute, legalSiteLicensingRoute } from '../../router/routes.js';
import { agreementAllowsLicensing, normalizeAgreementStatus } from '../../lib/agreementStatus.js';
import { useSiteDataRefresh } from '../../hooks/useSiteDataRefresh.js';
import { emptySearchText, usePagedList } from '../../hooks/usePagedList.js';
import { keyActivate } from '../../lib/a11y.js';
import { matchesSearch } from '../../lib/siteSearch.js';

const STATUS_LABELS = {
  pending:   { label: 'Awaiting review',    tone: 'var(--zm-fg-3)' },
  in_review: { label: 'In review',           tone: 'var(--zm-accent)' },
  positive:  { label: 'DD positive',         tone: 'var(--zm-success)' },
  negative:  { label: 'DD negative',         tone: 'var(--zm-danger)' },
};

// Stage badge surfaces the checklist staging gate (U3) — drives supervisor
// awareness that an executive has submitted a draft for review.
const STAGE_LABELS = {
  draft:          { label: 'Draft',          tone: 'var(--zm-fg-3)' },
  pending_review: { label: 'Pending review', tone: 'var(--zm-warning, #E0A659)' },
  published:      null, // don't render anything in the steady state
};

function StatusPill({ value }) {
  const meta = STATUS_LABELS[value] || { label: value || 'unknown', tone: 'var(--zm-fg-3)' };
  return (
    <span style={{
      display: 'inline-flex', alignItems: 'center', height: 22, padding: '0 10px',
      borderRadius: 4, border: `1px solid ${meta.tone}`, color: meta.tone,
      fontFamily: 'var(--zm-font-body)', fontWeight: 700, fontSize: 10,
      letterSpacing: '0.14em', textTransform: 'uppercase',
    }}>
      {meta.label}
    </span>
  );
}

function StagePill({ value }) {
  const meta = STAGE_LABELS[value];
  if (!meta) return null;
  return (
    <span style={{
      display: 'inline-flex', alignItems: 'center', height: 20, padding: '0 8px',
      borderRadius: 4, border: `1px solid ${meta.tone}`, color: meta.tone,
      fontFamily: 'var(--zm-font-body)', fontWeight: 700, fontSize: 9.5,
      letterSpacing: '0.14em', textTransform: 'uppercase',
      background: 'transparent',
    }}>
      {meta.label}
    </span>
  );
}

const DD_FILTERS = ['pending', 'in_review', 'positive', 'negative'];

const FILTER_PILLS = {
  pending:   { label: 'DD Pending', color: 'var(--zm-fg-3)' },
  in_review: { label: 'In review',  color: 'var(--zm-accent)' },
  positive:  { label: 'Positive',   color: 'var(--zm-success)' },
  negative:  { label: 'Negative',   color: 'var(--zm-danger)' },
};

export default function LegalQueuePage() {
  const navigate = useNavigate();
  const location = useLocation();
  const { role } = useSession();
  const isSupervisor = role === 'supervisor';
  useFocusSite();
  // Optional ?filter= deep link (HashRouter — query lives inside the hash, so
  // read it from react-router's location, never window.location.search).
  const filterParam = new URLSearchParams(location.search).get('filter');
  const [ddFilter, setDdFilter] = React.useState(() => (
    DD_FILTERS.includes(filterParam) ? filterParam : 'all'
  ));
  // Re-apply when an in-page navigation changes the param (no remount on
  // same-route navigations).
  React.useEffect(() => {
    if (DD_FILTERS.includes(filterParam)) setDdFilter(filterParam);
  }, [filterParam]);
  // "View more" batch pager — loads a page at a time and appends; `total` is the
  // server COUNT(*) of the whole queue (headline count), `items` the rows loaded
  // so far. Search and the DD filter run over these, so using either loads the
  // remaining batches.
  const [search, setSearch] = React.useState('');
  const narrowed = Boolean(search.trim()) || ddFilter !== 'all';
  const { items, total, status, error, hasMore, loadingMore, loadMore, reload } =
    usePagedList(({ limit, offset }) => getLegalQueue({ limit, offset }), { loadAll: narrowed });

  useSiteDataRefresh(reload);

  const open = (row) => {
    const agreementStatus = normalizeAgreementStatus(row.agreementStatus);
    const target = row.legalDdStatus !== 'positive'
      ? legalSiteDdrRoute(row.siteId)
      : agreementAllowsLicensing(agreementStatus)
        ? legalSiteLicensingRoute(row.siteId)
        : legalSiteAgreementRoute(row.siteId);
    navigate(target);
  };

  const actionLabel = (row) => {
    if (row.legalDdStatus !== 'positive') return 'Open DDR';
    return agreementAllowsLicensing(row.agreementStatus) ? 'Open licensing' : 'Open agreement';
  };

  // Search runs before the DD pills, so their counts show where the matches are.
  const found = items.filter((row) => matchesSearch(search, [
    row.siteCode, row.siteName, row.city, isSupervisor && row.allocatedToName,
  ]));
  const filterCounts = { pending: 0, in_review: 0, positive: 0, negative: 0 };
  for (const row of found) {
    if (filterCounts[row.legalDdStatus] != null) filterCounts[row.legalDdStatus] += 1;
  }

  const visibleItems = ddFilter === 'all'
    ? found
    : found.filter((row) => row.legalDdStatus === ddFilter);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 18, height: 'calc(100vh - 152px)', minHeight: 400 }}>
      <div style={{ flexShrink: 0, display: 'flex', flexDirection: 'column', gap: 18 }}>
        <PageHeader
          file="No. 05"
          eyebrow="Legal module"
          title="Sites"
          right={<HeaderTag icon="shield" label="LEGAL_REVIEW"/>}
        />
      </div>

      {status === 'loading' && (
        <div className="zm-glass" style={{ padding: 24, textAlign: 'center', color: 'var(--zm-fg-3)' }}>
          Loading queue…
        </div>
      )}

      {/* Error banner — also shown above stale rows when a background
          refresh fails (status stays 'ready' so the table survives). */}
      {error && (
        <div className="zm-glass" style={{ padding: 18, color: 'var(--zm-danger)' }}>
          {error}
        </div>
      )}

      {status === 'ready' && items.length === 0 && (
        <div className="zm-glass" style={{ padding: 32, textAlign: 'center', color: 'var(--zm-fg-3)' }}>
          <Icon name="shield" size={20}/>
          <p style={{ margin: '12px 0 0' }}>No sites are awaiting legal review right now.</p>
        </div>
      )}

      {status === 'ready' && items.length > 0 && (
        <div style={{ flexShrink: 0, display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
          <SearchBox value={search} onChange={setSearch} placeholder={isSupervisor ? 'Search code, site, city, person…' : undefined}/>
          {DD_FILTERS.map((filterKey) => (
            <SubFilterPill
              key={filterKey}
              label={FILTER_PILLS[filterKey].label}
              count={filterCounts[filterKey] || (hasMore ? undefined : 0)}
              color={FILTER_PILLS[filterKey].color}
              active={ddFilter === filterKey}
              onClick={() => setDdFilter((f) => (f === filterKey ? 'all' : filterKey))}
            />
          ))}
        </div>
      )}

      {status === 'ready' && items.length > 0 && (
        <div className="zm-glass" style={{ flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column', borderRadius: 12, overflow: 'hidden' }}>
          <div style={{
            flexShrink: 0,
            display: 'grid',
            gridTemplateColumns: '120px minmax(220px, 1fr) 140px 160px 140px',
            gap: 12, padding: '12px 16px',
            background: 'var(--zm-surface-2)', borderBottom: '1px solid var(--zm-line)',
            fontFamily: 'var(--zm-font-body)', fontWeight: 800, fontSize: 10.5,
            letterSpacing: '0.12em', textTransform: 'uppercase', color: 'var(--zm-fg-3)',
          }}>
            <span>Code</span>
            <span>Site</span>
            <span>City</span>
            <span>DD status</span>
            <span style={{ textAlign: 'right', paddingRight: 16 }}>Action</span>
          </div>

          <div style={{ flex: 1, overflowY: 'auto' }}>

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
                display: 'grid',
                gridTemplateColumns: '120px minmax(220px, 1fr) 140px 160px 140px',
                gap: 12, padding: '14px 16px',
                borderBottom: '1px solid var(--zm-line-faint)', cursor: 'pointer',
                alignItems: 'center',
              }}
              onMouseEnter={(e) => { e.currentTarget.style.background = 'var(--zm-surface-hover)'; }}
              onMouseLeave={(e) => { e.currentTarget.style.background = 'transparent'; }}
            >
              <span style={{ fontFamily: 'var(--zm-font-mono)', fontSize: 12, color: 'var(--zm-fg-2)' }}>
                {row.siteCode}
              </span>
              <span style={{ fontFamily: 'var(--zm-font-body)', fontSize: 13.5, fontWeight: 700, color: 'var(--zm-fg)' }}>
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                  <span>{row.siteName}</span>
                  {isSupervisor && row.allocatedToName && (
                    <span style={{
                      display: 'inline-flex', alignItems: 'center',
                      height: 18, padding: '0 8px', borderRadius: 4,
                      border: '1px solid var(--zm-accent)', color: 'var(--zm-accent)',
                      fontFamily: 'var(--zm-font-body)', fontWeight: 700, fontSize: 9.5,
                      letterSpacing: '0.12em', textTransform: 'uppercase',
                    }}>
                      Delegated · {row.allocatedToName}
                    </span>
                  )}
                </span>
              </span>
              <span style={{ fontFamily: 'var(--zm-font-body)', fontSize: 12.5, color: 'var(--zm-fg-2)' }}>
                {row.city}
              </span>
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                <StatusPill value={row.legalDdStatus}/>
                <StagePill value={row.ddStage}/>
              </span>
              <button
                type="button"
                className="zm-btn-primary"
                onClick={(e) => { e.stopPropagation(); open(row); }}
                style={{
                  justifySelf: 'end', marginRight: 16,
                  height: 32, padding: '0 14px',
                  border: 'none', borderRadius: 7,
                  background: 'var(--zm-accent)', color: 'var(--zm-accent-on)',
                  fontFamily: 'var(--zm-font-body)', fontSize: 12, fontWeight: 800,
                  cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: 6,
                }}
              >
                {actionLabel(row)}
                <Icon name="arrow-right" size={12}/>
              </button>
            </div>
          ))}
            {visibleItems.length === 0 && (
              <div style={{ padding: 32, textAlign: 'center', color: 'var(--zm-fg-3)', fontFamily: 'var(--zm-font-body)', fontSize: 13 }}>
                {emptySearchText(search.trim() ? `No sites match “${search.trim()}”.` : 'No sites match this DD status filter.', { hasMore, error })}
              </div>
            )}
            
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
        </div>
      )}

    </div>
  );
}
