import { AlertCircle, CheckCircle2, Info } from 'lucide-react';
import type { ToastMessage } from '../lib/types.js';

export function Toast({ toast }: { toast: ToastMessage | null }) {
  if (!toast) return null;
  const tone = toast.tone ?? 'success';
  const color =
    tone === 'error'
      ? 'var(--trap-text)'
      : tone === 'info'
        ? 'var(--lane-bogo-text)'
        : 'var(--lane-freebie-text)';
  const Icon = tone === 'error' ? AlertCircle : tone === 'info' ? Info : CheckCircle2;

  return (
    <div
      role="status"
      aria-live="polite"
      className="pointer-events-none fixed left-1/2 z-[60] -translate-x-1/2 bottom-[calc(4.75rem+env(safe-area-inset-bottom,0px))] md:left-auto md:right-6 md:bottom-6 md:translate-x-0"
    >
      <div
        className="flex max-w-[90vw] items-center gap-2 rounded-lg border px-4 py-2.5 text-sm font-medium shadow-lg"
        style={{
          backgroundColor: 'var(--bg-elevated)',
          borderColor: 'var(--border-strong)',
          color: 'var(--text-primary)',
        }}
      >
        <Icon className="h-4 w-4 shrink-0" style={{ color }} aria-hidden="true" />
        <span className="truncate">{toast.text}</span>
      </div>
    </div>
  );
}
