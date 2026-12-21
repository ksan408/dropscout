import { useEffect, useMemo, useState } from 'react';
import { ShieldCheck } from 'lucide-react';
import { DealCard } from '../components/DealCard.js';
import { DealDetailPane } from '../components/DealDetailPane.js';
import { EmptyState } from '../components/EmptyState.js';
import { useDeals } from '../hooks/useDeals.js';
import { useViewport } from '../hooks/useViewport.js';
import type {
  DealSort,
  DealWithSources,
  FreebieSubFilter,
  HideTrapsConfig,
  QualityMode,
} from '../lib/types.js';

interface FreebiesViewProps {
  searchQuery: string;
  sort: DealSort;
  hideTraps: HideTrapsConfig;
  qualityMode: QualityMode;
  minScore: number;
  minCommunityThumbs: number;
  syncTick: number;
  copiedCode: string | null;
  onCopyCode: (code: string) => void;
  onTrackTrial: (deal: DealWithSources) => void;
  onLoadSeed: () => void;
  onApiStatus: (unreachable: boolean) => void;
  onNotify: (text: string, tone?: 'success' | 'info' | 'error') => void;
}

export function FreebiesView({
  searchQuery,
  sort,
  hideTraps,
  qualityMode,
  minScore,
  minCommunityThumbs,
  syncTick,
  copiedCode,
  onCopyCode,
  onTrackTrial,
  onLoadSeed,
  onApiStatus,
  onNotify,
}: FreebiesViewProps) {
  const { isDesktop } = useViewport();
  const [subFilter, setSubFilter] = useState<FreebieSubFilter>('all');
  const [showHardTraps, setShowHardTraps] = useState(false);
  const [selectedDeal, setSelectedDeal] = useState<DealWithSources | null>(null);
  const [sheetOpen, setSheetOpen] = useState(false);

  const effectiveHideTraps = useMemo<HideTrapsConfig>(() => {
    if (showHardTraps) {
      return { ...hideTraps, NEW_LINE_PORTIN: false, BILL_CREDITS: false, EXPIRED: false };
    }
    return { ...hideTraps, NEW_LINE_PORTIN: true, BILL_CREDITS: true, EXPIRED: true };
  }, [hideTraps, showHardTraps]);

  const { deals, loading, reload, replaceDeal, toggleSave, toggleDismiss } = useDeals(
    {
      lane: 'FREEBIE',
      sort,
      q: searchQuery || undefined,
      hideTraps: effectiveHideTraps,
      qualityMode,
      minScore: showHardTraps ? 0 : minScore,
      minCommunityThumbs: showHardTraps ? 0 : minCommunityThumbs,
      limit: 80,
    },
    onApiStatus,
    onNotify,
  );

  useEffect(() => {
    if (syncTick > 0) void reload();
  }, [syncTick, reload]);

  const filtered = useMemo(() => {
    if (subFilter === 'digital') return deals.filter((d) => d.subCategory === 'DIGITAL');
    if (subFilter === 'physical') {
      return deals.filter(
        (d) =>
          d.subCategory === 'PHYSICAL' ||
          d.subCategory === 'FOOD' ||
          d.subCategory === 'RETAIL' ||
          d.subCategory === 'GEAR_TECH',
      );
    }
    return deals;
  }, [deals, subFilter]);

  useEffect(() => {
    if (isDesktop && filtered.length > 0 && (!selectedDeal || !filtered.some((d) => d.id === selectedDeal.id))) {
      setSelectedDeal(filtered[0]);
    }
    if (filtered.length === 0) setSelectedDeal(null);
    else if (selectedDeal) {
      const updated = filtered.find((d) => d.id === selectedDeal.id);
      if (updated && updated !== selectedDeal) setSelectedDeal(updated);
    }
  }, [filtered, isDesktop, selectedDeal]);

  return (
    <div className="min-w-0">
      <div
        className="sticky top-[calc(56px+env(safe-area-inset-top,0px))] z-20 flex items-center gap-2 overflow-x-auto no-scrollbar border-b px-3 py-2 md:px-4 chrome-bar"
        style={{ borderColor: 'var(--border-subtle)' }}
      >
        {(
          [
            ['all', 'All Freebies'],
            ['digital', 'Digital Only'],
            ['physical', 'Physical / Food'],
          ] as const
        ).map(([id, label]) => {
          const active = subFilter === id;
          return (
            <button
              key={id}
              type="button"
              onClick={() => setSubFilter(id)}
              className="min-h-[44px] shrink-0 rounded-lg border px-3 text-xs font-semibold whitespace-nowrap"
              style={{
                backgroundColor: active ? 'var(--lane-freebie-bg)' : 'transparent',
                borderColor: active ? 'var(--lane-freebie)' : 'var(--border-subtle)',
                color: active ? 'var(--lane-freebie-text)' : 'var(--text-secondary)',
              }}
            >
              {label}
            </button>
          );
        })}

        <button
          type="button"
          onClick={() => setShowHardTraps((v) => !v)}
          className="ml-auto inline-flex min-h-[44px] shrink-0 items-center gap-1.5 rounded-lg border px-3 text-xs font-medium whitespace-nowrap"
          style={{
            backgroundColor: showHardTraps ? 'var(--trap-bg)' : 'var(--bg-surface)',
            borderColor: showHardTraps ? 'var(--trap-border)' : 'var(--border-subtle)',
            color: showHardTraps ? 'var(--trap-text)' : 'var(--text-secondary)',
          }}
        >
          <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
          <span>{showHardTraps ? 'Showing Traps' : 'Hard Traps Hidden'}</span>
        </button>
      </div>

      <div className="p-3 md:flex md:items-start md:gap-4 md:p-4">
        <section className="flex flex-col gap-3 min-w-0 md:w-[330px] lg:w-[420px] md:shrink-0">
          {!loading && filtered.length === 0 ? (
            <EmptyState
              title="No freebies match"
              description="Try switching between Digital and Physical/Food or showing hard traps."
              onResetFilters={() => {
                setSubFilter('all');
                setShowHardTraps(false);
              }}
              onLoadSeed={onLoadSeed}
            />
          ) : (
            filtered.map((deal) => (
              <DealCard
                key={deal.id}
                deal={deal}
                selected={isDesktop && selectedDeal?.id === deal.id}
                copiedCode={copiedCode}
                onSelect={(d) => {
                  setSelectedDeal(d);
                  if (!isDesktop) setSheetOpen(true);
                }}
                onCopyCode={onCopyCode}
                onToggleSave={(d) => void toggleSave(d)}
                onToggleDismiss={(d) => void toggleDismiss(d)}
                onTrackTrial={onTrackTrial}
              />
            ))
          )}
        </section>

        {isDesktop && (
          <div className="min-w-0 flex-1">
            <DealDetailPane
              deal={selectedDeal}
              variant="pane"
              copiedCode={copiedCode}
              onCopyCode={onCopyCode}
              onToggleSave={(d) => void toggleSave(d)}
              onToggleDismiss={(d) => void toggleDismiss(d)}
              onTrackTrial={onTrackTrial}
              onDealUpdated={replaceDeal}
            />
          </div>
        )}
      </div>

      {!isDesktop && sheetOpen && (
        <DealDetailPane
          deal={selectedDeal}
          variant="sheet"
          copiedCode={copiedCode}
          onClose={() => setSheetOpen(false)}
          onCopyCode={onCopyCode}
          onToggleSave={(d) => void toggleSave(d)}
          onToggleDismiss={(d) => void toggleDismiss(d)}
          onTrackTrial={(d) => {
            setSheetOpen(false);
            onTrackTrial(d);
          }}
          onDealUpdated={replaceDeal}
        />
      )}
    </div>
  );
}
