import { useCallback, useEffect, useMemo, useState } from 'react';
import { fetchDeals, patchDeal } from '../lib/api.js';
import { cacheGet, cacheSet } from '../lib/storage.js';
import type { DealQueryFilter, DealWithSources, LaneCounts } from '../lib/types.js';

const EMPTY_COUNTS: LaneCounts = { ALL: 0, FREEBIE: 0, BOGO: 0, COUPON: 0, TRIAL: 0, OTHER: 0 };

interface CachedDealsSnapshot {
  deals: DealWithSources[];
  total: number;
  countsByLane: LaneCounts;
  lastSyncedAt: string | null;
}

export function useDeals(
  filter: DealQueryFilter,
  onApiStatus: (unreachable: boolean) => void,
  onNotify: (text: string, tone?: 'success' | 'info' | 'error') => void,
) {
  const [deals, setDeals] = useState<DealWithSources[]>([]);
  const [total, setTotal] = useState(0);
  const [countsByLane, setCountsByLane] = useState<LaneCounts>(EMPTY_COUNTS);
  const [lastSyncedAt, setLastSyncedAt] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const filterKey = useMemo(() => JSON.stringify(filter), [filter]);

  const loadDeals = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetchDeals(filter);
      setDeals(res.deals);
      setTotal(res.total);
      setCountsByLane(res.countsByLane);
      setLastSyncedAt(res.lastSyncedAt);
      onApiStatus(false);
      if (!filter.q && !filter.savedOnly) {
        await cacheSet<CachedDealsSnapshot>(`deals:${filter.lane ?? 'ALL'}`, {
          deals: res.deals,
          total: res.total,
          countsByLane: res.countsByLane,
          lastSyncedAt: res.lastSyncedAt,
        });
      }
    } catch (err) {
      onApiStatus(true);
      const cached = await cacheGet<CachedDealsSnapshot | null>(`deals:${filter.lane ?? 'ALL'}`, null);
      if (cached && cached.deals.length > 0) {
        setDeals(cached.deals);
        setTotal(cached.total);
        setCountsByLane(cached.countsByLane);
        setLastSyncedAt(cached.lastSyncedAt);
      } else {
        setError(err instanceof Error ? err.message : 'Unable to reach DropScout API');
      }
    } finally {
      setLoading(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filterKey, onApiStatus]);

  useEffect(() => {
    void loadDeals();
  }, [loadDeals]);

  const toggleSave = useCallback(
    async (deal: DealWithSources) => {
      const nextSaved = !deal.isSaved;
      setDeals((prev) => prev.map((d) => (d.id === deal.id ? { ...d, isSaved: nextSaved } : d)));
      try {
        const res = await patchDeal(deal.id, { isSaved: nextSaved });
        setDeals((prev) => prev.map((d) => (d.id === deal.id ? res.deal : d)));
        onNotify(nextSaved ? 'Saved to bookmarks' : 'Removed from saved', 'info');
      } catch {
        setDeals((prev) => prev.map((d) => (d.id === deal.id ? { ...d, isSaved: deal.isSaved } : d)));
        onNotify('Could not update saved status while offline', 'error');
      }
    },
    [onNotify],
  );

  const toggleDismiss = useCallback(
    async (deal: DealWithSources) => {
      const nextDismissed = !deal.isDismissed;
      if (nextDismissed && !filter.includeDismissed) {
        setDeals((prev) => prev.filter((d) => d.id !== deal.id));
        setTotal((t) => Math.max(0, t - 1));
      } else {
        setDeals((prev) =>
          prev.map((d) => (d.id === deal.id ? { ...d, isDismissed: nextDismissed } : d)),
        );
      }
      try {
        await patchDeal(deal.id, { isDismissed: nextDismissed });
        onNotify(nextDismissed ? 'Deal hidden' : 'Deal restored', 'info');
      } catch {
        void loadDeals();
        onNotify('Could not update deal while offline', 'error');
      }
    },
    [filter.includeDismissed, loadDeals, onNotify],
  );

  return {
    deals,
    total,
    countsByLane,
    lastSyncedAt,
    loading,
    error,
    reload: loadDeals,
    toggleSave,
    toggleDismiss,
  };
}
