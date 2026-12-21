import { useEffect, useState } from 'react';
import { DealCard } from '../components/DealCard.js';
import { DealDetailPane } from '../components/DealDetailPane.js';
import { EmptyState } from '../components/EmptyState.js';
import { LaneChips } from '../components/LaneChips.js';
import { useDeals } from '../hooks/useDeals.js';
import { useViewport } from '../hooks/useViewport.js';
import type {
  DealLane,
  DealSort,
  DealWithSources,
  HideTrapsConfig,
  QualityMode,
} from '../lib/types.js';

interface FeedViewProps {
  searchQuery: string;
  sort: DealSort;
  onChangeSort: (sort: DealSort) => void;
  hideTraps: HideTrapsConfig;
  qualityMode: QualityMode;
  minScore: number;
  minCommunityThumbs: number;
  savedOnly: boolean;
  includeDismissed: boolean;
  syncTick: number;
  copiedCode: string | null;
  onCopyCode: (code: string) => void;
  onTrackTrial: (deal: DealWithSources) => void;
  onResetFilters: () => void;
  onLoadSeed: () => void;
  onApiStatus: (unreachable: boolean) => void;
  onNotify: (text: string, tone?: 'success' | 'info' | 'error') => void;
  onSyncMeta?: (lastSyncedAt: string | null) => void;
}

export function FeedView({
  searchQuery,
  sort,
  onChangeSort,
  hideTraps,
  qualityMode,
  minScore,
  minCommunityThumbs,
  savedOnly,
  includeDismissed,
  syncTick,
  copiedCode,
  onCopyCode,
  onTrackTrial,
  onResetFilters,
  onLoadSeed,
  onApiStatus,
  onNotify,
  onSyncMeta,
}: FeedViewProps) {
  const { isDesktop } = useViewport();
  const [selectedLane, setSelectedLane] = useState<DealLane | 'ALL'>('ALL');
  const [gearTechOnly, setGearTechOnly] = useState(false);
  const [selectedDeal, setSelectedDeal] = useState<DealWithSources | null>(null);
  const [mobileSheetOpen, setMobileSheetOpen] = useState(false);

  const { deals, countsByLane, lastSyncedAt, loading, error, reload, replaceDeal, toggleSave, toggleDismiss } =
    useDeals(
      {
        lane: selectedLane === 'ALL' ? undefined : selectedLane,
        subCategory: gearTechOnly ? 'GEAR_TECH' : undefined,
        sort,
        q: searchQuery || undefined,
        savedOnly: savedOnly || undefined,
        includeDismissed: includeDismissed || undefined,
        hideTraps,
        qualityMode,
        minScore,
        minCommunityThumbs,
        limit: 80,
      },
      onApiStatus,
      onNotify,
    );

  useEffect(() => {
    if (syncTick > 0) void reload();
  }, [syncTick, reload]);

  useEffect(() => {
    onSyncMeta?.(lastSyncedAt);
  }, [lastSyncedAt, onSyncMeta]);

  useEffect(() => {
    if (isDesktop && deals.length > 0 && (!selectedDeal || !deals.some((d) => d.id === selectedDeal.id))) {
      setSelectedDeal(deals[0]);
    }
    if (deals.length === 0) {
      setSelectedDeal(null);
      setMobileSheetOpen(false);
    } else if (selectedDeal) {
      const updated = deals.find((d) => d.id === selectedDeal.id);
      if (updated && updated !== selectedDeal) setSelectedDeal(updated);
    }
  }, [deals, isDesktop, selectedDeal]);

  const handleSelect = (deal: DealWithSources) => {
    setSelectedDeal(deal);
    if (!isDesktop) setMobileSheetOpen(true);
  };

  return (
    <div className="min-w-0">
      <LaneChips
        selectedLane={selectedLane}
        onSelectLane={setSelectedLane}
        sort={sort}
        onChangeSort={onChangeSort}
        countsByLane={countsByLane}
        gearTechOnly={gearTechOnly}
        onToggleGearTech={() => setGearTechOnly((v) => !v)}
      />

      <div className="p-3 md:flex md:items-start md:gap-4 md:p-4">
        {/* Master list */}
        <section
          aria-label="Deal feed"
          className="flex flex-col gap-3 min-w-0 md:w-[330px] lg:w-[420px] md:shrink-0"
        >
          {loading && deals.length === 0 ? (
            <div className="space-y-3" aria-busy="true">
              {[1, 2, 3].map((n) => (
                <div
                  key={n}
                  className="h-36 animate-pulse rounded-xl border"
                  style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-subtle)' }}
                />
              ))}
            </div>
          ) : error && deals.length === 0 ? (
            <EmptyState
              title="Could not load deals"
              description={error}
              onResetFilters={() => void reload()}
              onLoadSeed={onLoadSeed}
            />
          ) : deals.length === 0 ? (
            <EmptyState
              title="No matching deals"
              description="Try clearing your search or relaxing trap filters to see more results."
              onResetFilters={onResetFilters}
              onLoadSeed={onLoadSeed}
            />
          ) : (
            deals.map((deal) => (
              <DealCard
                key={deal.id}
                deal={deal}
                selected={isDesktop && selectedDeal?.id === deal.id}
                copiedCode={copiedCode}
                onSelect={handleSelect}
                onCopyCode={onCopyCode}
                onToggleSave={(d) => void toggleSave(d)}
                onToggleDismiss={(d) => void toggleDismiss(d)}
                onTrackTrial={onTrackTrial}
              />
            ))
          )}
        </section>

        {/* Desktop pinned Detail Pane */}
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

      {/* Mobile bottom sheet */}
      {!isDesktop && mobileSheetOpen && (
        <DealDetailPane
          deal={selectedDeal}
          variant="sheet"
          copiedCode={copiedCode}
          onClose={() => setMobileSheetOpen(false)}
          onCopyCode={onCopyCode}
          onToggleSave={(d) => void toggleSave(d)}
          onToggleDismiss={(d) => void toggleDismiss(d)}
          onTrackTrial={(d) => {
            setMobileSheetOpen(false);
            onTrackTrial(d);
          }}
          onDealUpdated={replaceDeal}
        />
      )}
    </div>
  );
}
