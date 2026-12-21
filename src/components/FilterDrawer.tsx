import { useEffect } from 'react';
import { RotateCcw, X } from 'lucide-react';
import { TRAP_META } from '../lib/format.js';
import { DEFAULT_HIDE_TRAPS, TRAP_FLAGS, type HideTrapsConfig, type TrapFlag } from '../lib/types.js';

interface FilterDrawerProps {
  open: boolean;
  hideTraps: HideTrapsConfig;
  savedOnly: boolean;
  includeDismissed: boolean;
  onClose: () => void;
  onToggleTrap: (flag: TrapFlag) => void;
  onToggleSavedOnly: () => void;
  onToggleIncludeDismissed: () => void;
  onReset: () => void;
}

export function FilterDrawer({
  open,
  hideTraps,
  savedOnly,
  includeDismissed,
  onClose,
  onToggleTrap,
  onToggleSavedOnly,
  onToggleIncludeDismissed,
  onReset,
}: FilterDrawerProps) {
  useEffect(() => {
    if (!open) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.body.style.overflow = prev;
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-40 flex justify-end" role="dialog" aria-modal="true" aria-label="Filters and trap toggles">
      <div className="fixed inset-0 bg-black/60" onClick={onClose} aria-hidden="true" />
      <aside
        className="relative z-50 flex h-full w-full max-w-sm flex-col border-l pt-safe pb-safe"
        style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-strong)' }}
      >
        <div className="flex items-center justify-between border-b px-4 py-3" style={{ borderColor: 'var(--border-subtle)' }}>
          <h2 className="text-base font-semibold" style={{ color: 'var(--text-primary)' }}>
            Filters &amp; Traps
          </h2>
          <button
            type="button"
            id="filter-drawer-close"
            onClick={onClose}
            aria-label="Close filters"
            className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-lg border"
            style={{ backgroundColor: 'var(--bg-elevated)', borderColor: 'var(--border-subtle)', color: 'var(--text-primary)' }}
          >
            <X className="h-5 w-5" aria-hidden="true" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto px-4 py-4 space-y-5">
          <div className="space-y-2">
            <p className="text-[11px] font-semibold uppercase tracking-wider" style={{ color: 'var(--text-muted)' }}>
              Quick Views
            </p>
            <label
              className="flex min-h-[44px] cursor-pointer items-center justify-between rounded-lg border px-3"
              style={{ backgroundColor: 'var(--bg-elevated)', borderColor: 'var(--border-subtle)' }}
            >
              <span className="text-sm font-medium" style={{ color: 'var(--text-primary)' }}>Saved Deals Only</span>
              <input type="checkbox" checked={savedOnly} onChange={onToggleSavedOnly} className="h-4 w-4 accent-[#5F8D6A]" />
            </label>
            <label
              className="flex min-h-[44px] cursor-pointer items-center justify-between rounded-lg border px-3"
              style={{ backgroundColor: 'var(--bg-elevated)', borderColor: 'var(--border-subtle)' }}
            >
              <span className="text-sm font-medium" style={{ color: 'var(--text-primary)' }}>Show Hidden Deals</span>
              <input type="checkbox" checked={includeDismissed} onChange={onToggleIncludeDismissed} className="h-4 w-4 accent-[#5F8D6A]" />
            </label>
          </div>

          <div className="space-y-2">
            <p className="text-[11px] font-semibold uppercase tracking-wider" style={{ color: 'var(--text-muted)' }}>
              Hide Selected Traps
            </p>
            {TRAP_FLAGS.map((flag) => (
              <label
                key={flag}
                className="flex min-h-[48px] cursor-pointer items-center justify-between gap-3 rounded-lg border px-3 py-2"
                style={{ backgroundColor: 'var(--bg-canvas)', borderColor: 'var(--border-subtle)' }}
              >
                <div className="min-w-0">
                  <p className="text-sm font-medium" style={{ color: 'var(--text-primary)' }}>{TRAP_META[flag].label}</p>
                  <p className="truncate text-[11px]" style={{ color: 'var(--text-muted)' }}>{TRAP_META[flag].explain}</p>
                </div>
                <input
                  type="checkbox"
                  checked={hideTraps[flag]}
                  onChange={() => onToggleTrap(flag)}
                  className="h-4 w-4 shrink-0 accent-[#B85A52]"
                />
              </label>
            ))}
          </div>
        </div>

        <div className="flex gap-2 border-t px-4 py-3" style={{ borderColor: 'var(--border-subtle)' }}>
          <button
            type="button"
            onClick={onReset}
            className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-lg border px-4 text-sm font-medium"
            style={{ backgroundColor: 'var(--bg-elevated)', borderColor: 'var(--border-subtle)', color: 'var(--text-secondary)' }}
          >
            <RotateCcw className="h-4 w-4" aria-hidden="true" />
            <span>Defaults</span>
          </button>
          <button
            type="button"
            onClick={onClose}
            className="inline-flex min-h-[44px] flex-1 items-center justify-center rounded-lg border px-4 text-sm font-semibold"
            style={{ backgroundColor: 'var(--lane-freebie-bg)', borderColor: 'var(--lane-freebie)', color: 'var(--lane-freebie-text)' }}
          >
            Apply ({Object.values(hideTraps).filter(Boolean).length || Object.values(DEFAULT_HIDE_TRAPS).filter(Boolean).length * 0})
          </button>
        </div>
      </aside>
    </div>
  );
}
