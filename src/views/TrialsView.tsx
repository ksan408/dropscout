import { useState } from 'react';
import { CalendarPlus, Check, Edit3, Plus, Trash2 } from 'lucide-react';
import { EmptyState } from '../components/EmptyState.js';
import { formatCountdown, formatRawTimestamp } from '../lib/format.js';
import { downloadTrialIcs } from '../lib/ics.js';
import type { TrackedTrial, TrialStatus } from '../lib/types.js';

interface TrialsViewProps {
  trials: TrackedTrial[];
  onAddTrial: () => void;
  onEditTrial: (trial: TrackedTrial) => void;
  onUpdateStatus: (id: string, status: TrialStatus) => void;
  onDeleteTrial: (id: string) => void;
  onNotify: (text: string, tone?: 'success' | 'info' | 'error') => void;
}

export function TrialsView({
  trials,
  onAddTrial,
  onEditTrial,
  onUpdateStatus,
  onDeleteTrial,
  onNotify,
}: TrialsViewProps) {
  const [statusFilter, setStatusFilter] = useState<'ALL' | TrialStatus>('ACTIVE');

  const visible = trials
    .filter((t) => (statusFilter === 'ALL' ? true : t.status === statusFilter))
    .sort((a, b) => Date.parse(a.cancelByAt) - Date.parse(b.cancelByAt));

  return (
    <div className="mx-auto max-w-4xl p-3 md:p-5 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-lg font-semibold" style={{ color: 'var(--text-primary)' }}>
            Trial Kill-Switch Tracker
          </h1>
          <p className="text-xs" style={{ color: 'var(--text-secondary)' }}>
            Export a local RFC 5545 <span className="font-mono">.ics</span> reminder (2-day alert) with zero calendar OAuth.
          </p>
        </div>
        <button
          type="button"
          id="trials-add-btn"
          onClick={onAddTrial}
          className="inline-flex min-h-[44px] items-center gap-1.5 rounded-lg border px-4 text-sm font-semibold"
          style={{
            backgroundColor: 'var(--lane-trial-bg)',
            borderColor: 'var(--lane-trial)',
            color: 'var(--lane-trial-text)',
          }}
        >
          <Plus className="h-4 w-4" aria-hidden="true" />
          <span>Add Trial</span>
        </button>
      </div>

      <div className="flex flex-wrap gap-1.5">
        {(['ACTIVE', 'CANCELLED', 'CLAIMED', 'ALL'] as const).map((status) => {
          const active = statusFilter === status;
          const label = status === 'ALL' ? 'All' : status.charAt(0) + status.slice(1).toLowerCase();
          return (
            <button
              key={status}
              type="button"
              onClick={() => setStatusFilter(status)}
              className="min-h-[44px] rounded-lg border px-3 text-xs font-semibold"
              style={{
                backgroundColor: active ? 'var(--bg-elevated)' : 'transparent',
                borderColor: active ? 'var(--lane-trial)' : 'var(--border-subtle)',
                color: active ? 'var(--text-primary)' : 'var(--text-secondary)',
              }}
            >
              {label}
            </button>
          );
        })}
      </div>

      {visible.length === 0 ? (
        <EmptyState
          title="No tracked trials here"
          description="Tap Track on any deal card or add a trial manually to get a cancellation countdown and .ics reminder."
          onResetFilters={statusFilter !== 'ALL' ? () => setStatusFilter('ALL') : undefined}
        />
      ) : (
        <div className="grid gap-3 md:grid-cols-2">
          {visible.map((trial) => {
            const countdown = formatCountdown(trial.cancelByAt);
            const isActive = trial.status === 'ACTIVE';
            const badgeColor =
              !isActive
                ? 'var(--lane-freebie)'
                : countdown.isUrgent3d
                  ? 'var(--trap-accent)'
                  : countdown.isUrgent7d
                    ? 'var(--lane-coupon)'
                    : 'var(--lane-trial)';
            const badgeBg =
              !isActive
                ? 'var(--lane-freebie-bg)'
                : countdown.isUrgent3d
                  ? 'var(--trap-bg)'
                  : countdown.isUrgent7d
                    ? 'var(--lane-coupon-bg)'
                    : 'var(--lane-trial-bg)';
            const badgeText =
              !isActive
                ? 'var(--lane-freebie-text)'
                : countdown.isUrgent3d
                  ? 'var(--trap-text)'
                  : countdown.isUrgent7d
                    ? 'var(--lane-coupon-text)'
                    : 'var(--lane-trial-text)';

            return (
              <article
                key={trial.id}
                className="flex flex-col rounded-xl border p-4 space-y-3"
                style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-subtle)' }}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="text-xs font-medium uppercase tracking-wider" style={{ color: 'var(--text-secondary)' }}>
                      {trial.merchant} · {trial.kind.replace('_', ' ')}
                    </p>
                    <h2 className="mt-0.5 text-sm font-semibold leading-snug" style={{ color: 'var(--text-primary)' }}>
                      {trial.title}
                    </h2>
                  </div>
                  <span
                    className="shrink-0 rounded border px-2 py-0.5 font-mono text-xs font-semibold tabular-nums"
                    style={{ backgroundColor: badgeBg, borderColor: badgeColor, color: badgeText }}
                  >
                    {isActive ? countdown.label : trial.status}
                  </span>
                </div>

                <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs font-mono tabular-nums" style={{ color: 'var(--text-muted)' }}>
                  <span>Cancel by: {formatRawTimestamp(trial.cancelByAt).slice(0, 10)}</span>
                  {trial.renewalCost !== null && <span>Renews: ${trial.renewalCost.toFixed(2)}</span>}
                </div>

                {trial.notes && (
                  <p className="text-xs leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
                    {trial.notes}
                  </p>
                )}

                <div className="mt-auto flex flex-wrap gap-1.5 border-t pt-3" style={{ borderColor: 'var(--border-subtle)' }}>
                  <button
                    type="button"
                    onClick={() => {
                      downloadTrialIcs(trial);
                      onNotify(`Exported .ics reminder for ${trial.merchant}`, 'success');
                    }}
                    className="inline-flex min-h-[44px] flex-1 items-center justify-center gap-1.5 rounded-lg border px-3 text-xs font-semibold whitespace-nowrap"
                    style={{
                      backgroundColor: 'var(--lane-bogo-bg)',
                      borderColor: 'var(--lane-bogo)',
                      color: 'var(--lane-bogo-text)',
                    }}
                  >
                    <CalendarPlus className="h-4 w-4" aria-hidden="true" />
                    <span>Export .ics</span>
                  </button>

                  {isActive && (
                    <button
                      type="button"
                      onClick={() => onUpdateStatus(trial.id, trial.kind === 'REBATE' ? 'CLAIMED' : 'CANCELLED')}
                      className="inline-flex min-h-[44px] items-center gap-1 rounded-lg border px-3 text-xs font-semibold whitespace-nowrap"
                      style={{
                        backgroundColor: 'var(--lane-freebie-bg)',
                        borderColor: 'var(--lane-freebie)',
                        color: 'var(--lane-freebie-text)',
                      }}
                    >
                      <Check className="h-4 w-4" aria-hidden="true" />
                      <span>{trial.kind === 'REBATE' ? 'Claimed' : 'Cancelled'}</span>
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={() => onEditTrial(trial)}
                    aria-label="Edit trial"
                    className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-lg border"
                    style={{ backgroundColor: 'var(--bg-elevated)', borderColor: 'var(--border-subtle)', color: 'var(--text-secondary)' }}
                  >
                    <Edit3 className="h-4 w-4" aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    onClick={() => onDeleteTrial(trial.id)}
                    aria-label="Delete trial"
                    className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-lg border"
                    style={{ backgroundColor: 'var(--bg-elevated)', borderColor: 'var(--border-subtle)', color: 'var(--trap-text)' }}
                  >
                    <Trash2 className="h-4 w-4" aria-hidden="true" />
                  </button>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
