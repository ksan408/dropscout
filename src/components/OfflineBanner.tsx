import { WifiOff } from 'lucide-react';

export function OfflineBanner({ lastSyncedAt }: { lastSyncedAt: string | null }) {
  return (
    <div
      role="status"
      className="flex items-center justify-center gap-2 border-b px-4 py-2 text-xs font-medium"
      style={{
        backgroundColor: 'var(--lane-coupon-bg)',
        borderColor: 'var(--border-subtle)',
        color: 'var(--lane-coupon-text)',
      }}
    >
      <WifiOff className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
      <span>
        Offline — showing cached deals{lastSyncedAt ? ' from last sync' : ''}. Live actions resume when back online.
      </span>
    </div>
  );
}
