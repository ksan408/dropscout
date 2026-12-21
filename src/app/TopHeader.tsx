import { RefreshCw, Search, SlidersHorizontal, X } from 'lucide-react';
import { formatRelativeTime } from '../lib/format.js';

interface TopHeaderProps {
  searchQuery: string;
  onSearchChange: (q: string) => void;
  syncing: boolean;
  isOffline: boolean;
  lastSyncedAt: string | null;
  activeFilterCount: number;
  onSync: () => void;
  onOpenFilters: () => void;
}

export function TopHeader({
  searchQuery,
  onSearchChange,
  syncing,
  isOffline,
  lastSyncedAt,
  activeFilterCount,
  onSync,
  onOpenFilters,
}: TopHeaderProps) {
  const dotColor = isOffline
    ? 'var(--trap-accent)'
    : syncing
      ? 'var(--lane-coupon)'
      : 'var(--lane-freebie)';

  return (
    <header
      className="sticky top-0 z-30 border-b pt-safe chrome-bar"
      style={{ borderColor: 'var(--border-subtle)' }}
    >
      <div className="flex h-14 items-center gap-2 px-3 md:px-4 min-w-0">
        {/* Brand mark (mobile + compact) */}
        <div className="flex shrink-0 items-center gap-2 md:hidden">
          <img src="/icons/icon.svg" alt="" className="h-7 w-7 rounded-md" aria-hidden="true" />
          <span className="text-sm font-bold tracking-tight" style={{ color: 'var(--text-primary)' }}>
            DropScout
          </span>
        </div>

        {/* Inline search */}
        <div
          className="relative flex min-w-0 flex-1 items-center rounded-lg border px-2.5 min-h-[40px]"
          style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-subtle)' }}
        >
          <Search className="h-4 w-4 shrink-0 mr-1.5" style={{ color: 'var(--text-muted)' }} aria-hidden="true" />
          <input
            id="global-search-input"
            type="search"
            value={searchQuery}
            onChange={(e) => onSearchChange(e.target.value)}
            placeholder="Search deals, stores, codes..."
            aria-label="Search deals, merchants, and promo codes"
            className="w-full min-w-0 bg-transparent text-sm outline-none"
            style={{ color: 'var(--text-primary)' }}
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => onSearchChange('')}
              aria-label="Clear search"
              className="ml-1 inline-flex h-7 w-7 shrink-0 items-center justify-center rounded"
              style={{ color: 'var(--text-muted)' }}
            >
              <X className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          )}
        </div>

        {/* Sync button */}
        <button
          type="button"
          id="header-sync-btn"
          onClick={onSync}
          disabled={syncing}
          aria-label="Sync RSS feeds now"
          className="inline-flex min-h-[44px] shrink-0 items-center gap-1.5 rounded-lg border px-2.5 text-xs font-medium transition-colors"
          style={{
            backgroundColor: 'var(--bg-surface)',
            borderColor: 'var(--border-subtle)',
            color: 'var(--text-secondary)',
          }}
        >
          <span
            className="h-2 w-2 shrink-0 rounded-full"
            style={{ backgroundColor: dotColor }}
            aria-hidden="true"
          />
          <RefreshCw
            className={`h-3.5 w-3.5 shrink-0 ${syncing ? 'animate-spin' : ''}`}
            aria-hidden="true"
          />
          <span className="hidden sm:inline tabular-nums">
            {isOffline ? 'Offline' : syncing ? 'Syncing' : formatRelativeTime(lastSyncedAt)}
          </span>
        </button>

        {/* Filter drawer trigger */}
        <button
          type="button"
          id="header-filter-btn"
          onClick={onOpenFilters}
          aria-label={`Open filters (${activeFilterCount} active)`}
          className="relative inline-flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center gap-1.5 rounded-lg border px-2.5 text-xs font-semibold"
          style={{
            backgroundColor: activeFilterCount > 0 ? 'var(--bg-elevated)' : 'var(--bg-surface)',
            borderColor: activeFilterCount > 0 ? 'var(--lane-freebie)' : 'var(--border-subtle)',
            color: 'var(--text-primary)',
          }}
        >
          <SlidersHorizontal className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span className="hidden md:inline">Filters</span>
          {activeFilterCount > 0 && (
            <span
              className="rounded px-1.5 py-0.5 font-mono text-[10px] tabular-nums"
              style={{ backgroundColor: 'var(--lane-freebie-bg)', color: 'var(--lane-freebie-text)' }}
            >
              {activeFilterCount}
            </span>
          )}
        </button>
      </div>
    </header>
  );
}
