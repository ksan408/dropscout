import { Gift, Radar, Sliders, Tag, Timer } from 'lucide-react';
import type { TabId } from '../lib/types.js';

interface BottomNavProps {
  activeTab: TabId;
  onChangeTab: (tab: TabId) => void;
  expiringSoonCount: number;
}

const ITEMS: Array<{ id: TabId; label: string; Icon: typeof Radar }> = [
  { id: 'feed', label: 'Feed', Icon: Radar },
  { id: 'freebies', label: 'Freebies', Icon: Gift },
  { id: 'bogo', label: 'BOGO', Icon: Tag },
  { id: 'trials', label: 'Trials', Icon: Timer },
  { id: 'watch', label: 'Watch', Icon: Sliders },
];

export function BottomNav({ activeTab, onChangeTab, expiringSoonCount }: BottomNavProps) {
  return (
    <nav
      aria-label="Primary navigation"
      className="fixed inset-x-0 bottom-0 z-30 border-t pb-safe chrome-bar md:hidden"
      style={{ borderColor: 'var(--border-subtle)' }}
    >
      <div className="grid h-16 grid-cols-5">
        {ITEMS.map(({ id, label, Icon }) => {
          const active = activeTab === id;
          return (
            <button
              key={id}
              type="button"
              id={`nav-mobile-${id}`}
              onClick={() => onChangeTab(id)}
              aria-current={active ? 'page' : undefined}
              className="relative flex min-h-[44px] flex-col items-center justify-center gap-1 px-1 text-[11px] font-medium transition-colors"
              style={{ color: active ? 'var(--lane-freebie-text)' : 'var(--text-muted)' }}
            >
              {active && (
                <span
                  className="absolute top-0 h-0.5 w-8 rounded-full"
                  style={{ backgroundColor: 'var(--lane-freebie)' }}
                  aria-hidden="true"
                />
              )}
              <span className="relative">
                <Icon className="h-5 w-5" aria-hidden="true" />
                {id === 'trials' && expiringSoonCount > 0 && (
                  <span
                    className="absolute -right-2.5 -top-1.5 flex h-4 min-w-[16px] items-center justify-center rounded-full px-1 font-mono text-[10px] font-bold tabular-nums"
                    style={{ backgroundColor: 'var(--trap-accent)', color: '#FFFFFF' }}
                  >
                    {expiringSoonCount}
                  </span>
                )}
              </span>
              <span className="leading-none">{label}</span>
            </button>
          );
        })}
      </div>
    </nav>
  );
}
