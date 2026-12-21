import { useEffect, useState } from 'react';
import { DealCard } from '../components/DealCard.js';
import { DealDetailPane } from '../components/DealDetailPane.js';
import { EmptyState } from '../components/EmptyState.js';
import { useDeals } from '../hooks/useDeals.js';
import { useViewport } from '../hooks/useViewport.js';
import type {
  BogoSubFilter,
  DealSort,
  DealSubCategory,
  DealWithSources,
  HideTrapsConfig,
  QualityMode,
} from '../lib/types.js';

interface BogoViewProps {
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

const SUB_CHIPS: Array<{ id: BogoSubFilter; label: string; apiValue?: DealSubCategory }> = [
  { id: 'all', label: 'All BOGO' },
  { id: 'food', label: 'Food & Drink', apiValue: 'FOOD' },
  { id: 'retail', label: 'Retail', apiValue: 'RETAIL' },
  { id: 'credit', label: 'Credit / GC', apiValue: 'CREDIT' },
];

export function BogoView({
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
}: BogoViewProps) {
  const { isDesktop } = useViewport();
  const [subFilter, setSubFilter] = useState<BogoSubFilter>('all');
  const [selectedDeal, setSelectedDeal] = useState<DealWithSources | null>(null);
  const [sheetOpen, setSheetOpen] = useState(false);

  const subCat = SUB_CHIPS.find((c) => c.id === subFilter)?.apiValue;

  const { deals, loading, reload, replaceDeal, toggleSave, toggleDismiss } = useDeals(
    {
      lane: 'BOGO',
      subCategory: subCat,
      sort,
      q: searchQuery || undefined,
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
    if (isDesktop && deals.length > 0 && (!selectedDeal || !deals.some((d) => d.id === selectedDeal.id))) {
      setSelectedDeal(deals[0]);
    }
    if (deals.length === 0) setSelectedDeal(null);
    else if (selectedDeal) {
      const updated = deals.find((d) => d.id === selectedDeal.id);
      if (updated && updated !== selectedDeal) setSelectedDeal(updated);
    }
  }, [deals, isDesktop, selectedDeal]);

  return (
    <div className="min-w-0">
      <div
        className="sticky top-[calc(56px+env(safe-area-inset-top,0px))] z-20 flex items-center gap-2 overflow-x-auto no-scrollbar border-b px-3 py-2 md:px-4 chrome-bar"
        style={{ borderColor: 'var(--border-subtle)' }}
      >
        {SUB_CHIPS.map((chip) => {
          const active = subFilter === chip.id;
          return (
            <button
              key={chip.id}
              type="button"
              onClick={() => setSubFilter(chip.id)}
              className="min-h-[44px] shrink-0 rounded-lg border px-3 text-xs font-semibold whitespace-nowrap"
              style={{
                backgroundColor: active ? 'var(--lane-bogo-bg)' : 'transparent',
                borderColor: active ? 'var(--lane-bogo)' : 'var(--border-subtle)',
                color: active ? 'var(--lane-bogo-text)' : 'var(--text-secondary)',
              }}
            >
              {chip.label}
            </button>
          );
        })}
      </div>

      <div className="p-3 md:flex md:items-start md:gap-4 md:p-4">
        <section className="flex flex-col gap-3 min-w-0 md:w-[330px] lg:w-[420px] md:shrink-0">
          {!loading && deals.length === 0 ? (
            <EmptyState
              title="No BOGO deals found"
              description="Try switching sub-category chips or reloading demo seed data."
              onResetFilters={() => setSubFilter('all')}
              onLoadSeed={onLoadSeed}
            />
          ) : (
            deals.map((deal) => (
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
