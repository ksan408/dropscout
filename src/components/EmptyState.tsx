import { Database, FilterX, Inbox } from 'lucide-react';

interface EmptyStateProps {
  title: string;
  description: string;
  onResetFilters?: () => void;
  onLoadSeed?: () => void;
}

export function EmptyState({ title, description, onResetFilters, onLoadSeed }: EmptyStateProps) {
  return (
    <div
      className="mx-auto my-8 flex max-w-md flex-col items-center rounded-xl border px-6 py-10 text-center"
      style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-subtle)' }}
    >
      <Inbox className="h-8 w-8 mb-3" style={{ color: 'var(--text-muted)' }} aria-hidden="true" />
      <h2 className="text-base font-semibold" style={{ color: 'var(--text-primary)' }}>
        {title}
      </h2>
      <p className="mt-1.5 text-sm" style={{ color: 'var(--text-secondary)' }}>
        {description}
      </p>
      <div className="mt-5 flex flex-wrap justify-center gap-2">
        {onResetFilters && (
          <button
            type="button"
            onClick={onResetFilters}
            className="inline-flex min-h-[44px] items-center gap-1.5 rounded-lg border px-4 text-sm font-medium"
            style={{
              backgroundColor: 'var(--bg-elevated)',
              borderColor: 'var(--border-strong)',
              color: 'var(--text-primary)',
            }}
          >
            <FilterX className="h-4 w-4" aria-hidden="true" />
            <span>Reset Filters</span>
          </button>
        )}
        {onLoadSeed && (
          <button
            type="button"
            onClick={onLoadSeed}
            className="inline-flex min-h-[44px] items-center gap-1.5 rounded-lg border px-4 text-sm font-medium"
            style={{
              backgroundColor: 'var(--lane-freebie-bg)',
              borderColor: 'var(--lane-freebie)',
              color: 'var(--lane-freebie-text)',
            }}
          >
            <Database className="h-4 w-4" aria-hidden="true" />
            <span>Load Demo Seed</span>
          </button>
        )}
      </div>
    </div>
  );
}
