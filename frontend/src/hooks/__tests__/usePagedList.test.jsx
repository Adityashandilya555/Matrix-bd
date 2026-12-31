import { describe, it, expect, vi } from 'vitest';
import { renderHook, act, waitFor } from '@testing-library/react';
import { usePagedList } from '../usePagedList.js';

function makeFetchPage(totalCount, { failOnOffset } = {}) {
  const dataset = Array.from({ length: totalCount }, (_, i) => ({ id: `site-${i}` }));
  return vi.fn(({ limit, offset }) => {
    if (failOnOffset != null && offset === failOnOffset) {
      return Promise.reject(new Error('boom'));
    }
    return Promise.resolve({
      items: dataset.slice(offset, offset + limit),
      total: totalCount,
    });
  });
}

describe('usePagedList', () => {
  it('loads the first page (pageSize items + server total) on mount', async () => {
    const fetchPage = makeFetchPage(130);
    const { result } = renderHook(() => usePagedList(fetchPage, { pageSize: 50 }));

    // First render is the loading state, before the promise resolves.
    expect(result.current.status).toBe('loading');

    await waitFor(() => expect(result.current.status).toBe('ready'));

    expect(result.current.items).toHaveLength(50);
    expect(result.current.total).toBe(130);
    expect(result.current.hasMore).toBe(true);
    // First fetch is offset 0, limit = pageSize.
    expect(fetchPage).toHaveBeenCalledWith({ limit: 50, offset: 0 });
  });

  it('appends the next batch on loadMore and keeps the latest total', async () => {
    const fetchPage = makeFetchPage(130);
    const { result } = renderHook(() => usePagedList(fetchPage, { pageSize: 50 }));

    await waitFor(() => expect(result.current.status).toBe('ready'));
    expect(result.current.items).toHaveLength(50);

    await act(async () => { result.current.loadMore(); });
    await waitFor(() => expect(result.current.items).toHaveLength(100));

    // Page 2 fetched at offset = current length (50).
    expect(fetchPage).toHaveBeenCalledWith({ limit: 50, offset: 50 });
    expect(result.current.total).toBe(130);
    expect(result.current.hasMore).toBe(true);
  });

  it('flips hasMore false once items.length reaches total', async () => {
    const fetchPage = makeFetchPage(120);
    const { result } = renderHook(() => usePagedList(fetchPage, { pageSize: 50 }));

    await waitFor(() => expect(result.current.status).toBe('ready'));

    await act(async () => { result.current.loadMore(); }); // → 100
    await waitFor(() => expect(result.current.items).toHaveLength(100));
    expect(result.current.hasMore).toBe(true);

    await act(async () => { result.current.loadMore(); }); // → 120 (last 20)
    await waitFor(() => expect(result.current.items).toHaveLength(120));

    expect(result.current.hasMore).toBe(false);
    expect(result.current.total).toBe(120);
  });

  it('does not fetch beyond total when loadMore is called with nothing more to load', async () => {
    const fetchPage = makeFetchPage(40); // single page covers everything
    const { result } = renderHook(() => usePagedList(fetchPage, { pageSize: 50 }));

    await waitFor(() => expect(result.current.status).toBe('ready'));
    expect(result.current.items).toHaveLength(40);
    expect(result.current.hasMore).toBe(false);

    await act(async () => { result.current.loadMore(); });
    // Only the initial page request was made — no second fetch.
    expect(fetchPage).toHaveBeenCalledTimes(1);
  });

  it('clears loadingMore when a reload supersedes the in-flight page', async () => {
    // setLoadingMore(false) used to be gated on the reqId check alongside the
    // data writes, so a reload landing mid-page (a filter switch, a refresh)
    // left the superseded request unable to clear the flag — the "View more"
    // button then sat on "Loading…" for good.
    let releaseSecond;
    const fetchPage = vi.fn(({ offset }) => {
      if (offset === 0) return Promise.resolve({ items: [{ id: 'a' }], total: 10 });
      return new Promise((resolve) => {
        releaseSecond = () => resolve({ items: [{ id: 'b' }], total: 10 });
      });
    });
    const { result } = renderHook(() => usePagedList(fetchPage, { pageSize: 1 }));
    await waitFor(() => expect(result.current.status).toBe('ready'));

    await act(async () => { result.current.loadMore(); });
    await waitFor(() => expect(result.current.loadingMore).toBe(true));

    await act(async () => { result.current.reload(); });
    await act(async () => { releaseSecond(); });

    await waitFor(() => expect(result.current.loadingMore).toBe(false));
  });

  it('surfaces a load error as status "error"', async () => {
    const fetchPage = makeFetchPage(10, { failOnOffset: 0 });
    const { result } = renderHook(() => usePagedList(fetchPage, { pageSize: 50 }));

    await waitFor(() => expect(result.current.status).toBe('error'));
    expect(result.current.error).toBe('boom');
  });

  describe('loadAll', () => {
    it('loads the remaining batches one at a time, only while it is on', async () => {
      let inFlight = 0;
      let most = 0;
      const page = makeFetchPage(130);
      const fetchPage = vi.fn(async (p) => {
        inFlight += 1; most = Math.max(most, inFlight);
        await new Promise((r) => { setTimeout(r, 5); });
        inFlight -= 1;
        return page(p);
      });
      const { result, rerender } = renderHook(
        ({ loadAll }) => usePagedList(fetchPage, { loadAll }), { initialProps: { loadAll: false } },
      );
      await waitFor(() => expect(result.current.status).toBe('ready'));
      expect(fetchPage).toHaveBeenCalledTimes(1);

      rerender({ loadAll: true });
      await waitFor(() => expect(result.current.items).toHaveLength(130));
      expect(fetchPage).toHaveBeenCalledTimes(3);
      expect(most).toBe(1);
    });

    it('stops after a failed batch instead of retrying in a loop', async () => {
      const fetchPage = makeFetchPage(130, { failOnOffset: 50 });
      const { result } = renderHook(() => usePagedList(fetchPage, { loadAll: true }));
      await waitFor(() => expect(result.current.error).toBe('boom'));
      await act(async () => { await new Promise((r) => { setTimeout(r, 30); }); });
      expect(fetchPage).toHaveBeenCalledTimes(2);
      expect(result.current.items).toHaveLength(50);
    });

    it('stops at an empty batch even if the server count says there is more', async () => {
      const fetchPage = vi.fn(({ offset }) => Promise.resolve({ items: offset ? [] : [{ id: 'a' }], total: 9 }));
      const { result } = renderHook(() => usePagedList(fetchPage, { loadAll: true }));
      await waitFor(() => expect(result.current.hasMore).toBe(false));
      await waitFor(() => expect(result.current.status).toBe('ready'));
      await act(async () => { await new Promise((r) => { setTimeout(r, 30); }); });
      expect(fetchPage).toHaveBeenCalledTimes(2);
    });
  });
});
