import { useCallback, useEffect, useRef, useState } from 'react';

export function usePagedList(fetchPage, { pageSize = 50, deps = [], loadAll = false } = {}) {
  const [items, setItems] = useState([]);
  const [total, setTotal] = useState(0);
  const [status, setStatus] = useState('loading'); // 'loading' | 'ready' | 'error'
  const [error, setError] = useState(null);
  const [loadingMore, setLoadingMore] = useState(false);

  const aliveRef = useRef(true);
  const reqIdRef = useRef(0);
  // items.length without re-creating loadMore on every append.
  const lengthRef = useRef(0);
  lengthRef.current = items.length;
  const loadingMoreRef = useRef(false);

  const fetchPageRef = useRef(fetchPage);
  fetchPageRef.current = fetchPage;

  const reload = useCallback((silent = false) => {
    const reqId = ++reqIdRef.current;
    if (!silent) {
      setStatus('loading');
      setError(null);
    }
    Promise.resolve(fetchPageRef.current({ limit: pageSize, offset: 0 }))
      .then((data) => {
        if (!aliveRef.current || reqId !== reqIdRef.current) return;
        setItems(data?.items || []);
        setTotal(data?.total ?? 0);
        setError(null);
        setStatus('ready');
      })
      .catch((err) => {
        if (!aliveRef.current || reqId !== reqIdRef.current) return;
        if (silent && err?.code === 'TIMEOUT') return;
        if (silent && items.length > 0) {
          setError(err?.detail || err?.message || 'Failed to load');
          return;
        }
        setError(err?.detail || err?.message || 'Failed to load');
        setStatus('error');
      });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pageSize, items.length]);

  const loadMore = useCallback(() => {
    if (loadingMoreRef.current) return; // guard double-fire
    if (lengthRef.current >= total) return; // nothing more to fetch
    const reqId = reqIdRef.current; // tie to the current reload generation
    loadingMoreRef.current = true;
    setLoadingMore(true);
    setError(null);
    Promise.resolve(fetchPageRef.current({ limit: pageSize, offset: lengthRef.current }))
      .then((data) => {
        if (!aliveRef.current || reqId !== reqIdRef.current) return;
        const page = data?.items || [];
        setItems((prev) => [...prev, ...page]);
        // Keep the latest total — the filtered count can move between pages. An
        // empty page is the end whatever the count says, or loadAll never stops.
        setTotal(page.length ? data.total ?? 0 : lengthRef.current);
      })
      .catch((err) => {
        if (!aliveRef.current || reqId !== reqIdRef.current) return;
        setError(err?.detail || err?.message || 'Failed to load more');
      })
      .finally(() => {
        loadingMoreRef.current = false;
        // Not gated on reqId: that guard is for the DATA. Gating the flag too
        // left the pager spinning forever when a reload (filter switch) landed
        // mid-page — the superseded request could never clear it.
        if (aliveRef.current) setLoadingMore(false);
      });
  }, [pageSize, total]);

  useEffect(() => {
    aliveRef.current = true;
    return () => { aliveRef.current = false; };
  }, []);

  useEffect(() => {
    reload();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);

  const hasMore = items.length < total;

  // A client-side search only sees loaded rows, so a page sets loadAll while
  // someone is searching. The remaining batches come in one at a time, and typing
  // then costs no requests. Stops on an error; "View more" or a refresh retries.
  // ponytail: pages through the whole list, move the search to the server if a list passes ~1,000 rows.
  useEffect(() => {
    if (loadAll && status === 'ready' && hasMore && !loadingMore && !error) loadMore();
  }, [loadAll, status, hasMore, loadingMore, error, items.length, loadMore]);

  return { items, total, status, error, hasMore, loadingMore, loadMore, reload };
}

// Empty text for a search. Until every batch is in, "no match" isn't established.
export function emptySearchText(noMatch, { hasMore, error }) {
  if (!hasMore) return noMatch;
  return error
    ? 'Some sites could not be loaded, so this search is incomplete. Use “View more” to try again.'
    : 'Searching the remaining sites…';
}

export default usePagedList;
