import { ArrowUpDown, Cpu } from 'lucide-react';
import type { DealLane, DealSort, LaneCounts } from '../lib/types.js';

interface LaneChipsProps {
  selectedLane: DealLane | 'ALL';
  onSelectLane: (lane: DealLane | 'ALL') => void;
  sort: DealSort;
  onChangeSort: (sort: DealSort) => void;
  countsByLane: LaneCounts;
  gearTechOnly?: boolean;
  onToggleGearTech?: () => void;
}

const CHIPS: Array<{ id: DealLane | 'ALL'; label: string }> = [
  { id: 'ALL', label: 'All' },
  { id: 'FREEBIE', label: 'Freebies' },
  { id: 'BOGO', label: 'BOGO' },
  { id: 'COUPON', label: 'Coupons' },
  { id: 'TRIAL', label: 'Trials' },
];

export function LaneChips({
  selectedLane,
  onSelectLane,
  sort,
  onChangeSort,
  countsByLane,
  gearTechOnly = false,
  onToggleGearTech,
}: LaneChipsProps) {
  return (
    <div
      className="sticky top-[calc(56px+env(safe-area-inset-top,0px))] z-20 border-b px-3 py-2 md:px-4 chrome-bar"
      style={{ borderColor: 'var(--border-subtle)' }}
    >
      <div className="flex items-center gap-2 min-w-0">
        <div
          className="no-scrollbar flex flex-1 items-center gap-1.5 overflow-x-auto min-w-0"
          role="tablist"
          aria-label="Filter deals by lane"
        >
          {CHIPS.map((chip) => {
            const active = selectedLane === chip.id;
            const count = countsByLane[chip.id] ?? 0;
            return (
              <button
                key={chip.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => onSelectLane(chip.id)}
                className="inline-flex min-h-[44px] shrink-0 items-center gap-1.5 rounded-lg border px-3 text-xs font-semibold transition-colors whitespace-nowrap"
                style={{
                  backgroundColor: active ? 'var(--bg-elevated)' : 'transparent',
                  borderColor: active ? 'var(--lane-freebie)' : 'var(--border-subtle)',
                  color: active ? 'var(--text-primary)' : 'var(--text-secondary)',
                }}
              >
                <span>{chip.label}</span>
                <span
                  className="font-mono text-[11px] tabular-nums"
                  style={{ color: active ? 'var(--lane-freebie-text)' : 'var(--text-muted)' }}
                >
                  {count}
                </span>
              </button>
            );
          })}
          {onToggleGearTech && (
            <button
              type="button"
              id="chip-gear-tech"
              aria-pressed={gearTechOnly}
              onClick={onToggleGearTech}
              className="inline-flex min-h-[44px] shrink-0 items-center gap-1.5 rounded-lg border px-3 text-xs font-semibold transition-colors whitespace-nowrap"
              style={{
                backgroundColor: gearTechOnly ? 'var(--lane-bogo-bg)' : 'transparent',
                borderColor: gearTechOnly ? 'var(--lane-bogo)' : 'var(--border-subtle)',
                color: gearTechOnly ? 'var(--lane-bogo-text)' : 'var(--text-secondary)',
              }}
            >
              <Cpu className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span>Gear &amp; Tech</span>
            </button>
          )}
        </div>

        <label
          htmlFor="feed-sort-select"
          className="inline-flex min-h-[44px] shrink-0 items-center gap-1.5 rounded-lg border px-2.5 text-xs"
          style={{
            backgroundColor: 'var(--bg-surface)',
            borderColor: 'var(--border-subtle)',
            color: 'var(--text-secondary)',
          }}
        >
          <ArrowUpDown className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          <select
            id="feed-sort-select"
            value={sort}
            onChange={(e) => onChangeSort(e.target.value as DealSort)}
            aria-label="Sort deals"
            className="bg-transparent text-xs font-medium outline-none cursor-pointer"
            style={{ color: 'var(--text-primary)' }}
          >
            <option value="hot" style={{ backgroundColor: 'var(--bg-surface)' }}>Hot</option>
            <option value="score" style={{ backgroundColor: 'var(--bg-surface)' }}>Score</option>
            <option value="newest" style={{ backgroundColor: 'var(--bg-surface)' }}>Newest</option>
            <option value="expiring" style={{ backgroundColor: 'var(--bg-surface)' }}>Expiring</option>
          </select>
        </label>
      </div>
    </div>
  );
}
