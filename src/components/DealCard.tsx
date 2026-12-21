import { Bookmark, Clock, ExternalLink, EyeOff, Flame, MessageSquareText, Timer } from 'lucide-react';
import {
  formatRelativeTime,
  getDealLinkInfo,
  LANE_META,
  sanitizeDisplayText,
} from '../lib/format.js';
import type { DealWithSources } from '../lib/types.js';
import { PromoCodeButton } from './PromoCodeButton.js';
import { TrapPill } from './TrapPill.js';

interface DealCardProps {
  deal: DealWithSources;
  selected?: boolean;
  copiedCode: string | null;
  onSelect: (deal: DealWithSources) => void;
  onCopyCode: (code: string) => void;
  onToggleSave: (deal: DealWithSources) => void;
  onToggleDismiss: (deal: DealWithSources) => void;
  onTrackTrial: (deal: DealWithSources) => void;
}

export function DealCard({
  deal,
  selected = false,
  copiedCode,
  onSelect,
  onCopyCode,
  onToggleSave,
  onToggleDismiss,
  onTrackTrial,
}: DealCardProps) {
  const lane = LANE_META[deal.lane];
  const linkInfo = getDealLinkInfo(deal);
  const title = sanitizeDisplayText(deal.cleanTitle);
  const valueLabel = sanitizeDisplayText(deal.valueLabel);

  // Synchronous promo-code copy only (never await before opening link — iOS Safari popup safety)
  const handleOpenDeal = (e: React.MouseEvent) => {
    e.stopPropagation();
    if (deal.promoCode) {
      onCopyCode(deal.promoCode);
    }
  };

  return (
    <article
      onClick={() => onSelect(deal)}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          onSelect(deal);
        }
      }}
      tabIndex={0}
      role="button"
      aria-pressed={selected}
      className="group cursor-pointer rounded-xl border p-3.5 transition-colors min-w-0"
      style={{
        backgroundColor: selected ? 'var(--bg-elevated)' : 'var(--bg-surface)',
        borderColor: selected ? lane.color : 'var(--border-subtle)',
      }}
    >
      {/* Header strip */}
      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
        <div className="flex flex-wrap items-center gap-1.5 min-w-0">
          <span
            className="rounded border px-2 py-0.5 font-semibold uppercase tracking-wide"
            style={{ backgroundColor: lane.bg, borderColor: lane.color, color: lane.text }}
          >
            {lane.label}
          </span>
          <span
            className="rounded px-1.5 py-0.5 font-mono font-semibold tabular-nums"
            style={{ backgroundColor: 'var(--bg-elevated)', color: 'var(--text-primary)' }}
            title={`Final deal score: ${deal.finalScore.toFixed(1)} / 10`}
          >
            {deal.finalScore.toFixed(1)}
          </span>
          {deal.communityScore !== null && deal.communityScore !== undefined && (
            <span
              className="rounded px-1.5 py-0.5 font-mono font-semibold tabular-nums"
              style={{
                backgroundColor: deal.communityScore >= 25 ? 'var(--lane-freebie-bg)' : 'var(--bg-elevated)',
                color: deal.communityScore >= 25 ? 'var(--lane-freebie-text)' : 'var(--text-secondary)',
              }}
              title={`Community thumb score: ${deal.communityScore}`}
            >
              ▲ {deal.communityScore}
            </span>
          )}
          {deal.subCategory === 'GEAR_TECH' && (
            <span
              className="rounded px-1.5 py-0.5 font-mono text-[10px] font-semibold uppercase tracking-wide"
              style={{ backgroundColor: 'var(--lane-bogo-bg)', color: 'var(--lane-bogo-text)' }}
            >
              Gear/Tech
            </span>
          )}
          {deal.seenCount >= 2 && (
            <span
              className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 font-medium tabular-nums"
              style={{ backgroundColor: 'var(--lane-coupon-bg)', color: 'var(--lane-coupon-text)' }}
              title="Spotted across multiple deal feeds"
            >
              <Flame className="h-3 w-3 shrink-0" aria-hidden="true" />
              {deal.seenCount} feeds
            </span>
          )}
        </div>
        <span
          className="inline-flex items-center gap-1 font-mono text-[11px] tabular-nums shrink-0"
          style={{ color: 'var(--text-muted)' }}
        >
          <Clock className="h-3 w-3 shrink-0" aria-hidden="true" />
          {formatRelativeTime(deal.lastSeenAt)}
        </span>
      </div>

      {/* Merchant + resolved domain + title */}
      <div className="mt-2 min-w-0">
        <p className="flex items-center gap-1.5 truncate text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>
          <span className="truncate">{sanitizeDisplayText(deal.merchant)}</span>
          {linkInfo.isDirect && linkInfo.directDomain && (
            <span className="shrink-0 font-mono text-[10px]" style={{ color: 'var(--text-muted)' }}>
              · {linkInfo.directDomain}
            </span>
          )}
        </p>
        <h3
          className="mt-0.5 text-[15px] font-semibold leading-snug break-words"
          style={{ color: 'var(--text-primary)' }}
        >
          {title}
        </h3>
      </div>

      {/* Value callout + trap pills */}
      {(valueLabel || deal.trapFlags.length > 0) && (
        <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
          {valueLabel && (
            <span
              className="font-mono text-xs font-semibold tabular-nums mr-1"
              style={{ color: lane.text }}
            >
              {valueLabel}
            </span>
          )}
          {deal.trapFlags.map((flag) => (
            <TrapPill key={flag} flag={flag} compact />
          ))}
        </div>
      )}

      {/* One-tap promo code */}
      {deal.promoCode && (
        <div className="mt-3">
          <PromoCodeButton
            code={deal.promoCode}
            confidence={deal.promoCodeConfidence}
            copiedCode={copiedCode}
            onCopy={onCopyCode}
          />
        </div>
      )}

      {/* Actions row */}
      <div
        className="mt-3 flex flex-wrap items-center gap-1.5 border-t pt-2.5"
        style={{ borderColor: 'var(--border-subtle)' }}
      >
        {linkInfo.bestUrl && (
          <a
            href={linkInfo.bestUrl}
            target="_blank"
            rel="noopener noreferrer"
            onClick={handleOpenDeal}
            className="inline-flex min-h-[44px] flex-1 items-center justify-center gap-1.5 rounded-lg border px-3 text-xs font-semibold transition-colors whitespace-nowrap"
            style={{
              backgroundColor: lane.bg,
              borderColor: lane.color,
              color: lane.text,
            }}
          >
            <span className="truncate">{linkInfo.primaryLabel}</span>
            <ExternalLink className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          </a>
        )}
        {linkInfo.showSourceLink && linkInfo.sourceUrl && (
          <a
            href={linkInfo.sourceUrl}
            target="_blank"
            rel="noopener noreferrer"
            onClick={(e) => e.stopPropagation()}
            aria-label="Open original deal post for comments and instructions"
            title="Source post / comments"
            className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center gap-1 rounded-lg border px-2.5 text-[11px] font-medium transition-colors whitespace-nowrap"
            style={{
              backgroundColor: 'var(--bg-elevated)',
              borderColor: 'var(--border-subtle)',
              color: 'var(--text-secondary)',
            }}
          >
            <MessageSquareText className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span className="hidden sm:inline">Source</span>
          </a>
        )}
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onToggleSave(deal);
          }}
          aria-label={deal.isSaved ? 'Remove saved deal' : 'Save deal'}
          aria-pressed={deal.isSaved}
          className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-lg border px-2.5 text-xs transition-colors"
          style={{
            backgroundColor: deal.isSaved ? 'var(--lane-coupon-bg)' : 'var(--bg-elevated)',
            borderColor: deal.isSaved ? 'var(--lane-coupon)' : 'var(--border-subtle)',
            color: deal.isSaved ? 'var(--lane-coupon-text)' : 'var(--text-secondary)',
          }}
        >
          <Bookmark className={`h-4 w-4 ${deal.isSaved ? 'fill-current' : ''}`} aria-hidden="true" />
        </button>
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onTrackTrial(deal);
          }}
          aria-label="Track trial deadline"
          className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-lg border px-2.5 text-xs transition-colors"
          style={{
            backgroundColor: 'var(--bg-elevated)',
            borderColor: 'var(--border-subtle)',
            color: 'var(--text-secondary)',
          }}
        >
          <Timer className="h-4 w-4" aria-hidden="true" />
        </button>
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onToggleDismiss(deal);
          }}
          aria-label={deal.isDismissed ? 'Restore deal' : 'Hide deal'}
          className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-lg border px-2.5 text-xs transition-colors"
          style={{
            backgroundColor: 'var(--bg-elevated)',
            borderColor: 'var(--border-subtle)',
            color: 'var(--text-secondary)',
          }}
        >
          <EyeOff className="h-4 w-4" aria-hidden="true" />
        </button>
      </div>
    </article>
  );
}
