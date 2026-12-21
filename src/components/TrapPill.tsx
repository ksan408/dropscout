import { AlertTriangle } from 'lucide-react';
import { TRAP_META } from '../lib/format.js';
import type { TrapFlag } from '../lib/types.js';

interface TrapPillProps {
  flag: TrapFlag;
  compact?: boolean;
}

export function TrapPill({ flag, compact = false }: TrapPillProps) {
  const meta = TRAP_META[flag];
  return (
    <span
      title={meta.explain}
      className="inline-flex items-center gap-1 rounded border px-1.5 py-0.5 text-[11px] font-medium leading-tight whitespace-nowrap"
      style={{
        backgroundColor: 'var(--trap-bg)',
        borderColor: 'var(--trap-border)',
        color: 'var(--trap-text)',
      }}
    >
      <AlertTriangle className="h-3 w-3 shrink-0" aria-hidden="true" />
      <span>{compact ? meta.short : meta.label}</span>
    </span>
  );
}
