import { useState } from 'react';
import { Play, Plus, RefreshCw, Trash2 } from 'lucide-react';
import { formatRelativeTime } from '../lib/format.js';
import type { FeedCategoryHint, FeedConfig, FeedType } from '../lib/types.js';

interface WatchFeedsSectionProps {
  feeds: FeedConfig[];
  pollEnabled: boolean;
  syncing: boolean;
  onSyncNow: () => void;
  onTogglePoll: () => void;
  onAddFeed: (data: {
    name: string;
    url: string;
    categoryHint: FeedCategoryHint;
    feedType?: FeedType;
    pollIntervalMin: number;
  }) => Promise<void>;
  onToggleFeed: (feed: FeedConfig) => void;
  onDeleteFeed: (id: string) => void;
  onTestFeed: (id: string) => Promise<void>;
}

export function WatchFeedsSection({
  feeds,
  pollEnabled,
  syncing,
  onSyncNow,
  onTogglePoll,
  onAddFeed,
  onToggleFeed,
  onDeleteFeed,
  onTestFeed,
}: WatchFeedsSectionProps) {
  const [name, setName] = useState('');
  const [url, setUrl] = useState('');
  const [hint, setHint] = useState<FeedCategoryHint>('ALL');
  const [feedType, setFeedType] = useState<FeedType>('RSS');
  const [interval, setIntervalMin] = useState('30');
  const [testingId, setTestingId] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim() || !url.trim()) return;
    setAdding(true);
    try {
      await onAddFeed({
        name: name.trim(),
        url: url.trim(),
        categoryHint: hint,
        feedType,
        pollIntervalMin: Math.max(5, Math.min(1440, Number(interval) || 30)),
      });
      setName('');
      setUrl('');
      setFeedType('RSS');
    } finally {
      setAdding(false);
    }
  };

  return (
    <section
      className="rounded-xl border p-4 space-y-4"
      style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-subtle)' }}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>
            RSS / Atom &amp; JSON Sources
          </h2>
          <p className="text-xs" style={{ color: 'var(--text-muted)' }}>
            Public http/https feeds only (private LAN/loopback IPs blocked).
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <label className="inline-flex min-h-[44px] cursor-pointer items-center gap-2 rounded-lg border px-3 text-xs font-medium" style={{ backgroundColor: 'var(--bg-elevated)', borderColor: 'var(--border-subtle)', color: 'var(--text-secondary)' }}>
            <input type="checkbox" checked={pollEnabled} onChange={onTogglePoll} className="h-4 w-4 accent-[#5F8D6A]" />
            <span>Auto-Poll</span>
          </label>
          <button
            type="button"
            onClick={onSyncNow}
            disabled={syncing}
            className="inline-flex min-h-[44px] items-center gap-1.5 rounded-lg border px-3 text-xs font-semibold disabled:opacity-60"
            style={{ backgroundColor: 'var(--lane-freebie-bg)', borderColor: 'var(--lane-freebie)', color: 'var(--lane-freebie-text)' }}
          >
            <RefreshCw className={`h-3.5 w-3.5 ${syncing ? 'animate-spin' : ''}`} aria-hidden="true" />
            <span>{syncing ? 'Syncing…' : 'Sync Now'}</span>
          </button>
        </div>
      </div>

      <ul className="space-y-2">
        {feeds.map((feed) => {
          const statusColor =
            feed.status === 'OK'
              ? 'var(--lane-freebie-text)'
              : feed.status === 'BACKOFF'
                ? 'var(--lane-coupon-text)'
                : feed.status === 'ERROR'
                  ? 'var(--trap-text)'
                  : 'var(--text-muted)';
          const statusBg =
            feed.status === 'OK'
              ? 'var(--lane-freebie-bg)'
              : feed.status === 'BACKOFF'
                ? 'var(--lane-coupon-bg)'
                : feed.status === 'ERROR'
                  ? 'var(--trap-bg)'
                  : 'var(--bg-elevated)';
          const isJson = feed.feedType && feed.feedType !== 'RSS';
          return (
            <li
              key={feed.id}
              className="flex flex-col gap-2 rounded-lg border p-3 sm:flex-row sm:items-center sm:justify-between"
              style={{ backgroundColor: 'var(--bg-canvas)', borderColor: 'var(--border-subtle)' }}
            >
              <div className="min-w-0 space-y-0.5">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="text-sm font-medium" style={{ color: 'var(--text-primary)' }}>
                    {feed.name}
                  </span>
                  <span
                    className="rounded px-1.5 py-0.5 font-mono text-[10px] font-semibold uppercase"
                    style={{ backgroundColor: statusBg, color: statusColor }}
                  >
                    {feed.status}
                  </span>
                  {isJson && (
                    <span
                      className="rounded px-1.5 py-0.5 font-mono text-[10px] font-semibold uppercase"
                      style={{ backgroundColor: 'var(--lane-bogo-bg)', color: 'var(--lane-bogo-text)' }}
                    >
                      JSON
                    </span>
                  )}
                  <span
                    className="rounded px-1.5 py-0.5 font-mono text-[10px] uppercase"
                    style={{ backgroundColor: 'var(--bg-elevated)', color: 'var(--text-secondary)' }}
                  >
                    {feed.categoryHint}
                  </span>
                  <span className="font-mono text-[11px] tabular-nums" style={{ color: 'var(--text-muted)' }}>
                    {feed.pollIntervalMin}m · {feed.lastItemCount} items · {formatRelativeTime(feed.lastOkAt)}
                  </span>
                </div>
                <p className="truncate font-mono text-[11px]" style={{ color: 'var(--text-muted)' }}>
                  {feed.url}
                </p>
                {feed.lastError && (
                  <p className="text-xs" style={{ color: 'var(--trap-text)' }}>
                    {feed.lastError}
                  </p>
                )}
              </div>

              <div className="flex shrink-0 items-center gap-1.5">
                <label className="inline-flex min-h-[44px] min-w-[44px] cursor-pointer items-center justify-center rounded-lg border" style={{ backgroundColor: 'var(--bg-elevated)', borderColor: 'var(--border-subtle)' }} title="Enable or disable feed">
                  <input type="checkbox" checked={feed.enabled} onChange={() => onToggleFeed(feed)} aria-label={`Toggle ${feed.name}`} className="h-4 w-4 accent-[#5F8D6A]" />
                </label>
                <button
                  type="button"
                  disabled={testingId === feed.id}
                  onClick={() => {
                    setTestingId(feed.id);
                    void onTestFeed(feed.id).finally(() => setTestingId(null));
                  }}
                  aria-label={`Test ${feed.name}`}
                  className="inline-flex min-h-[44px] items-center gap-1 rounded-lg border px-2.5 text-xs font-medium disabled:opacity-60"
                  style={{ backgroundColor: 'var(--bg-elevated)', borderColor: 'var(--border-subtle)', color: 'var(--text-primary)' }}
                >
                  <Play className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>{testingId === feed.id ? '…' : 'Test'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => onDeleteFeed(feed.id)}
                  aria-label={`Delete ${feed.name}`}
                  className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-lg border"
                  style={{ backgroundColor: 'var(--bg-elevated)', borderColor: 'var(--border-subtle)', color: 'var(--trap-text)' }}
                >
                  <Trash2 className="h-4 w-4" aria-hidden="true" />
                </button>
              </div>
            </li>
          );
        })}
      </ul>

      <form onSubmit={handleAdd} className="grid gap-2 border-t pt-3 sm:grid-cols-12" style={{ borderColor: 'var(--border-subtle)' }}>
        <input
          required
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="Feed name"
          className="min-h-[44px] rounded-lg border px-3 text-sm sm:col-span-3"
          style={{ backgroundColor: 'var(--bg-canvas)', borderColor: 'var(--border-subtle)', color: 'var(--text-primary)' }}
        />
        <input
          required
          type="url"
          value={url}
          onChange={(e) => setUrl(e.target.value)}
          placeholder="https://example.com/deals.rss"
          className="min-h-[44px] rounded-lg border px-3 text-sm sm:col-span-4"
          style={{ backgroundColor: 'var(--bg-canvas)', borderColor: 'var(--border-subtle)', color: 'var(--text-primary)' }}
        />
        <select
          value={hint}
          onChange={(e) => setHint(e.target.value as FeedCategoryHint)}
          aria-label="Feed category hint"
          className="min-h-[44px] rounded-lg border px-2 text-xs sm:col-span-2"
          style={{ backgroundColor: 'var(--bg-canvas)', borderColor: 'var(--border-subtle)', color: 'var(--text-primary)' }}
        >
          <option value="ALL">All Lanes</option>
          <option value="FREEBIE">Freebies</option>
          <option value="BOGO">BOGO</option>
          <option value="COUPON">Coupons</option>
          <option value="TRIAL">Trials</option>
          <option value="GEAR">Gear / Ammo</option>
          <option value="TECH">Tech / PC</option>
        </select>
        <select
          value={feedType}
          onChange={(e) => setFeedType(e.target.value as FeedType)}
          aria-label="Feed type"
          className="min-h-[44px] rounded-lg border px-2 text-xs sm:col-span-1"
          style={{ backgroundColor: 'var(--bg-canvas)', borderColor: 'var(--border-subtle)', color: 'var(--text-primary)' }}
        >
          <option value="RSS">RSS</option>
          <option value="JSON_GAMERPOWER">GP</option>
          <option value="JSON_CHEAPSHARK">CS</option>
          <option value="JSON_STEAM_SPECIALS">Steam</option>
          <option value="JSON_EPIC">Epic</option>
        </select>
        <input
          type="number"
          min="5"
          max="1440"
          value={interval}
          onChange={(e) => setIntervalMin(e.target.value)}
          aria-label="Poll interval minutes"
          className="min-h-[44px] rounded-lg border px-2 text-xs font-mono tabular-nums sm:col-span-1"
          style={{ backgroundColor: 'var(--bg-canvas)', borderColor: 'var(--border-subtle)', color: 'var(--text-primary)' }}
        />
        <button
          type="submit"
          disabled={adding}
          className="inline-flex min-h-[44px] items-center justify-center gap-1 rounded-lg border px-3 text-xs font-semibold sm:col-span-1"
          style={{ backgroundColor: 'var(--bg-elevated)', borderColor: 'var(--border-strong)', color: 'var(--text-primary)' }}
        >
          <Plus className="h-4 w-4" aria-hidden="true" />
          <span className="sm:sr-only">Add</span>
        </button>
      </form>
    </section>
  );
}
