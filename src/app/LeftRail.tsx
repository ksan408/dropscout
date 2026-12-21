import { Gift, Radar, Radio, Sliders, Tag, Timer } from 'lucide-react';
import type { FeedConfig, HideTrapsConfig, TabId, TrapFlag } from '../lib/types.js';

interface LeftRailProps {
  activeTab: TabId;
  onChangeTab: (tab: TabId) => void;
  expiringSoonCount: number;
  hideTraps: HideTrapsConfig;
  onToggleTrap: (flag: TrapFlag) => void;
  feeds: FeedConfig[];
}

const ITEMS: Array<{ id: TabId; label: string; Icon: typeof Radar }> = [
  { id: 'feed', label: 'Feed', Icon: Radar },
  { id: 'freebies', label: 'Freebies', Icon: Gift },
  { id: 'bogo', label: 'BOGO', Icon: Tag },
  { id: 'trials', label: 'Trials', Icon: Timer },
  { id: 'watch', label: 'Watch', Icon: Sliders },
];

const QUICK_TRAPS: Array<{ flag: TrapFlag; label: string }> = [
  { flag: 'EXPIRED', label: 'Hide Expired' },
  { flag: 'NEW_LINE_PORTIN', label: 'Hide New Line' },
  { flag: 'BILL_CREDITS', label: 'Hide Bill Credits' },
];

export function LeftRail({
  activeTab,
  onChangeTab,
  expiringSoonCount,
  hideTraps,
  onToggleTrap,
  feeds,
}: LeftRailProps) {
  const enabledFeeds = feeds.filter((f) => f.enabled);
  const okCount = enabledFeeds.filter((f) => f.status === 'OK').length;

  return (
    <aside
      aria-label="Sidebar navigation"
      className="sticky top-0 z-30 hidden h-screen shrink-0 flex-col border-r md:flex md:w-[76px] lg:w-[224px] chrome-bar"
      style={{ borderColor: 'var(--border-subtle)' }}
    >
      {/* Brand header */}
      <div
        className="flex h-14 items-center justify-center gap-2.5 border-b px-3 lg:justify-start"
        style={{ borderColor: 'var(--border-subtle)' }}
      >
        <img src="/icons/icon.svg" alt="" className="h-8 w-8 rounded-lg shrink-0" aria-hidden="true" />
        <div className="hidden lg:block min-w-0">
          <p className="text-sm font-bold leading-tight tracking-tight" style={{ color: 'var(--text-primary)' }}>
            DropScout
          </p>
          <p className="font-mono text-[10px] uppercase tracking-wider" style={{ color: 'var(--text-muted)' }}>
            Zero-Key Radar
          </p>
        </div>
      </div>

      {/* Nav destinations */}
      <nav className="flex flex-col gap-1 p-2">
        {ITEMS.map(({ id, label, Icon }) => {
          const active = activeTab === id;
          return (
            <button
              key={id}
              type="button"
              id={`nav-rail-${id}`}
              onClick={() => onChangeTab(id)}
              aria-current={active ? 'page' : undefined}
              className="flex min-h-[44px] flex-col items-center justify-center gap-1 rounded-lg border px-2 py-1.5 text-[11px] font-medium transition-colors lg:flex-row lg:justify-between lg:px-3 lg:text-sm"
              style={{
                backgroundColor: active ? 'var(--bg-elevated)' : 'transparent',
                borderColor: active ? 'var(--lane-freebie)' : 'transparent',
                color: active ? 'var(--text-primary)' : 'var(--text-secondary)',
              }}
            >
              <span className="flex items-center gap-2.5">
                <Icon
                  className="h-4 w-4 shrink-0"
                  style={{ color: active ? 'var(--lane-freebie-text)' : 'currentColor' }}
                  aria-hidden="true"
                />
                <span>{label}</span>
              </span>
              {id === 'trials' && expiringSoonCount > 0 && (
                <span
                  className="hidden lg:inline-flex h-5 min-w-[20px] items-center justify-center rounded-full px-1.5 font-mono text-[10px] font-bold tabular-nums"
                  style={{ backgroundColor: 'var(--trap-accent)', color: '#FFFFFF' }}
                >
                  {expiringSoonCount}
                </span>
              )}
            </button>
          );
        })}
      </nav>

      {/* Pinned bottom: Quick traps + feed health (expanded on >=1080px) */}
      <div className="mt-auto border-t p-2.5 space-y-3" style={{ borderColor: 'var(--border-subtle)' }}>
        <div className="hidden lg:block space-y-1.5">
          <p className="px-1 text-[10px] font-semibold uppercase tracking-wider" style={{ color: 'var(--text-muted)' }}>
            Quick Traps
          </p>
          {QUICK_TRAPS.map(({ flag, label }) => (
            <label
              key={flag}
              className="flex cursor-pointer items-center justify-between rounded-md px-1.5 py-1 text-xs"
              style={{ color: 'var(--text-secondary)' }}
            >
              <span>{label}</span>
              <input
                type="checkbox"
                checked={hideTraps[flag]}
                onChange={() => onToggleTrap(flag)}
                className="h-3.5 w-3.5 accent-[#B85A52]"
              />
            </label>
          ))}
        </div>

        <button
          type="button"
          onClick={() => onChangeTab('watch')}
          className="flex w-full flex-col items-center justify-center gap-1 rounded-lg border p-2 text-[11px] lg:flex-row lg:justify-between"
          style={{
            backgroundColor: 'var(--bg-surface)',
            borderColor: 'var(--border-subtle)',
            color: 'var(--text-secondary)',
          }}
        >
          <span className="flex items-center gap-1.5">
            <Radio
              className="h-3.5 w-3.5 shrink-0"
              style={{ color: okCount === enabledFeeds.length && enabledFeeds.length > 0 ? 'var(--lane-freebie)' : 'var(--lane-coupon)' }}
              aria-hidden="true"
            />
            <span className="hidden lg:inline">Feeds</span>
          </span>
          <span className="whitespace-nowrap font-mono text-[11px] tabular-nums" style={{ color: 'var(--text-primary)' }}>
            {okCount}/{enabledFeeds.length}
            <span className="hidden lg:inline"> OK</span>
          </span>
        </button>
      </div>
    </aside>
  );
}
