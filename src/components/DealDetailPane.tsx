import { useEffect, useRef } from 'react';
import {
  AlertTriangle,
  Bookmark,
  ExternalLink,
  EyeOff,
  Flame,
  MessageSquareText,
  Radio,
  Sparkles,
  Timer,
  X,
} from 'lucide-react';
import { resolveDealLinkApi } from '../lib/api.js';
import {
  formatRawTimestamp,
  formatRelativeTime,
  getDealLinkInfo,
  LANE_META,
  safeExternalUrl,
  sanitizeDisplayText,
  TRAP_META,
} from '../lib/format.js';
import type { DealWithSources } from '../lib/types.js';
import { PromoCodeButton } from './PromoCodeButton.js';

const RESOLVE_RETRY_COOLDOWN_MS = 24 * 3_600_000;

interface DealDetailPaneProps {
  deal: DealWithSources | null;
  variant: 'pane' | 'sheet';
  copiedCode: string | null;
  onClose?: () => void;
  onCopyCode: (code: string) => void;
  onToggleSave: (deal: DealWithSources) => void;
  onToggleDismiss: (deal: DealWithSources) => void;
  onTrackTrial: (deal: DealWithSources) => void;
  onDealUpdated?: (deal: DealWithSources) => void;
}

export function DealDetailPane({
  deal,
  variant,
  copiedCode,
  onClose,
  onCopyCode,
  onToggleSave,
  onToggleDismiss,
  onTrackTrial,
  onDealUpdated,
}: DealDetailPaneProps) {
  const attemptedResolveIds = useRef<Set<string>>(new Set());

  useEffect(() => {
    if (variant !== 'sheet' || !deal) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose?.();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [variant, deal, onClose]);

  useEffect(() => {
    if (!deal || !onDealUpdated) return;
    if (deal.linkStatus !== 'REDIRECT_PENDING') return;
    if (attemptedResolveIds.current.has(deal.id)) return;
    if (deal.linkResolvedAt) {
      const ageMs = Date.now() - Date.parse(deal.linkResolvedAt);
      if (Number.isFinite(ageMs) && ageMs < RESOLVE_RETRY_COOLDOWN_MS) return;
    }

    attemptedResolveIds.current.add(deal.id);
    let cancelled = false;
    void resolveDealLinkApi(deal.id)
      .then((res) => {
        if (!cancelled && res?.deal) {
          onDealUpdated(res.deal);
        }
      })
      .catch(() => {
        // Silent background fallback — keep existing URL intact
      });
    return () => {
      cancelled = true;
    };
  }, [deal, onDealUpdated]);

  if (!deal) {
    if (variant === 'sheet') return null;
    return (
      <aside
        className="flex h-full min-h-[360px] flex-col items-center justify-center rounded-xl border p-8 text-center"
        style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-subtle)' }}
      >
        <Radio className="h-7 w-7 mb-3" style={{ color: 'var(--text-muted)' }} aria-hidden="true" />
        <p className="text-sm font-medium" style={{ color: 'var(--text-secondary)' }}>
          Select any deal card to inspect full catches, promo codes, and cross-feed provenance.
        </p>
      </aside>
    );
  }

  const lane = LANE_META[deal.lane];
  const linkInfo = getDealLinkInfo(deal);
  const summary = sanitizeDisplayText(deal.sanitizedSummary);
  const aiSummary = deal.aiSummary ? sanitizeDisplayText(deal.aiSummary) : null;

  const content = (
    <div className="flex flex-col gap-4">
      {/* Header row */}
      <div className="flex items-start justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2 min-w-0">
          <span
            className="rounded border px-2 py-0.5 text-xs font-semibold uppercase tracking-wide"
            style={{ backgroundColor: lane.bg, borderColor: lane.color, color: lane.text }}
          >
            {lane.label}
          </span>
          <span
            className="rounded px-2 py-0.5 font-mono text-xs font-semibold tabular-nums"
            style={{ backgroundColor: 'var(--bg-elevated)', color: 'var(--text-primary)' }}
          >
            Score {deal.finalScore.toFixed(1)}
          </span>
          {deal.communityScore !== null && deal.communityScore !== undefined && (
            <span
              className="rounded px-2 py-0.5 font-mono text-xs font-semibold tabular-nums"
              style={{
                backgroundColor: deal.communityScore >= 25 ? 'var(--lane-freebie-bg)' : 'var(--bg-elevated)',
                color: deal.communityScore >= 25 ? 'var(--lane-freebie-text)' : 'var(--text-secondary)',
              }}
              title={`Community thumb score: ${deal.communityScore}`}
            >
              ▲ {deal.communityScore}
            </span>
          )}
          {deal.seenCount >= 2 && (
            <span
              className="inline-flex items-center gap-1 rounded px-2 py-0.5 text-xs font-medium tabular-nums"
              style={{ backgroundColor: 'var(--lane-coupon-bg)', color: 'var(--lane-coupon-text)' }}
            >
              <Flame className="h-3.5 w-3.5" aria-hidden="true" />
              {deal.seenCount} feeds
            </span>
          )}
        </div>
        {variant === 'sheet' && onClose && (
          <button
            type="button"
            id="deal-sheet-close"
            onClick={onClose}
            aria-label="Close deal details"
            className="inline-flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-lg border"
            style={{
              backgroundColor: 'var(--bg-elevated)',
              borderColor: 'var(--border-subtle)',
              color: 'var(--text-primary)',
            }}
          >
            <X className="h-5 w-5" aria-hidden="true" />
          </button>
        )}
      </div>

      {/* Title & pricing */}
      <div>
        <p className="text-xs font-medium uppercase tracking-wider" style={{ color: 'var(--text-secondary)' }}>
          {sanitizeDisplayText(deal.merchant)}
          {linkInfo.isDirect && linkInfo.directDomain ? ` · ${linkInfo.directDomain}` : ''}
          {' · '}
          {deal.subCategory === 'GEAR_TECH' ? 'Gear & Tech' : deal.subCategory}
        </p>
        <h2 className="mt-1 text-lg font-semibold leading-snug break-words" style={{ color: 'var(--text-primary)' }}>
          {sanitizeDisplayText(deal.cleanTitle)}
        </h2>
        <div className="mt-2 flex flex-wrap items-center gap-3 text-xs">
          {deal.valueLabel && (
            <span className="font-mono text-sm font-semibold tabular-nums" style={{ color: lane.text }}>
              {sanitizeDisplayText(deal.valueLabel)}
            </span>
          )}
          <span className="font-mono tabular-nums" style={{ color: 'var(--text-muted)' }}>
            {formatRelativeTime(deal.lastSeenAt)} ({formatRawTimestamp(deal.lastSeenAt)})
          </span>
        </div>
      </div>

      {/* Promo Code */}
      {deal.promoCode && (
        <div>
          <p className="mb-1.5 text-[11px] font-semibold uppercase tracking-wider" style={{ color: 'var(--text-muted)' }}>
            Promo Code ({deal.promoCodeConfidence})
          </p>
          <PromoCodeButton
            code={deal.promoCode}
            confidence={deal.promoCodeConfidence}
            copiedCode={copiedCode}
            onCopy={onCopyCode}
            size="lg"
          />
        </div>
      )}

      {/* Breakdown */}
      <div
        className="rounded-lg border p-3.5 text-sm leading-relaxed"
        style={{ backgroundColor: 'var(--bg-canvas)', borderColor: 'var(--border-subtle)', color: 'var(--text-secondary)' }}
      >
        {summary || 'No extra snippet provided by the source feed. Open the deal link for full retailer terms.'}
      </div>

      {aiSummary && (
        <div
          className="rounded-lg border p-3 text-sm"
          style={{ backgroundColor: 'var(--lane-bogo-bg)', borderColor: 'var(--lane-bogo)', color: 'var(--text-primary)' }}
        >
          <p className="mb-1 flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider" style={{ color: 'var(--lane-bogo-text)' }}>
            <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
            AI Check {deal.aiScore !== null ? `(${deal.aiScore.toFixed(1)})` : ''}
          </p>
          <p>{aiSummary}</p>
        </div>
      )}

      {/* The Catch */}
      <div>
        <h3 className="mb-2 text-[11px] font-semibold uppercase tracking-wider" style={{ color: 'var(--text-muted)' }}>
          The Catch ({deal.trapFlags.length})
        </h3>
        {deal.trapFlags.length === 0 ? (
          <p
            className="rounded-lg border px-3 py-2 text-xs font-medium"
            style={{ backgroundColor: 'var(--lane-freebie-bg)', borderColor: 'var(--lane-freebie)', color: 'var(--lane-freebie-text)' }}
          >
            No common traps detected by Pass 1 rules. Still verify terms at checkout.
          </p>
        ) : (
          <ul className="space-y-1.5">
            {deal.trapFlags.map((flag) => (
              <li
                key={flag}
                className="flex items-start gap-2 rounded-lg border px-3 py-2 text-xs"
                style={{ backgroundColor: 'var(--trap-bg)', borderColor: 'var(--trap-border)', color: 'var(--trap-text)' }}
              >
                <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <div>
                  <span className="font-semibold">{TRAP_META[flag].label}: </span>
                  <span>{TRAP_META[flag].explain}</span>
                </div>
              </li>
            ))}
          </ul>
        )}
      </div>

      {/* Provenance */}
      {deal.sources.length > 0 && (
        <div>
          <h3 className="mb-2 text-[11px] font-semibold uppercase tracking-wider" style={{ color: 'var(--text-muted)' }}>
            Also Spotted On ({deal.sources.length})
          </h3>
          <ul className="space-y-1.5">
            {deal.sources.map((src) => {
              const srcHref = safeExternalUrl(src.sourceUrl);
              return (
                <li
                  key={src.id}
                  className="flex items-center justify-between gap-2 rounded-lg border px-3 py-2 text-xs"
                  style={{ backgroundColor: 'var(--bg-elevated)', borderColor: 'var(--border-subtle)' }}
                >
                  <div className="min-w-0">
                    <p className="font-medium truncate" style={{ color: 'var(--text-primary)' }}>
                      {sanitizeDisplayText(src.feedName)}
                    </p>
                    <p className="font-mono text-[11px] tabular-nums" style={{ color: 'var(--text-muted)' }}>
                      {formatRelativeTime(src.publishedAt)}
                    </p>
                  </div>
                  {srcHref && (
                    <a
                      href={srcHref}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex min-h-[36px] shrink-0 items-center gap-1 rounded px-2 text-xs font-medium"
                      style={{ color: 'var(--lane-bogo-text)' }}
                    >
                      <span>Source</span>
                      <ExternalLink className="h-3 w-3" aria-hidden="true" />
                    </a>
                  )}
                </li>
              );
            })}
          </ul>
        </div>
      )}

      {/* Primary actions */}
      <div className="flex flex-wrap items-center gap-2 border-t pt-3" style={{ borderColor: 'var(--border-subtle)' }}>
        {linkInfo.bestUrl && (
          <a
            href={linkInfo.bestUrl}
            target="_blank"
            rel="noopener noreferrer"
            onClick={() => {
              if (deal.promoCode) onCopyCode(deal.promoCode);
            }}
            className="inline-flex min-h-[44px] flex-1 items-center justify-center gap-1.5 rounded-lg border px-4 text-sm font-semibold whitespace-nowrap"
            style={{ backgroundColor: lane.bg, borderColor: lane.color, color: lane.text }}
          >
            <span className="truncate">
              {deal.promoCode ? `Copy & ${linkInfo.primaryLabel}` : linkInfo.primaryLabel}
            </span>
            <ExternalLink className="h-4 w-4 shrink-0" aria-hidden="true" />
          </a>
        )}
        {linkInfo.showSourceLink && linkInfo.sourceUrl && (
          <a
            href={linkInfo.sourceUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex min-h-[44px] items-center gap-1.5 rounded-lg border px-3 text-xs font-semibold whitespace-nowrap"
            style={{
              backgroundColor: 'var(--bg-elevated)',
              borderColor: 'var(--border-subtle)',
              color: 'var(--text-primary)',
            }}
          >
            <MessageSquareText className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>Source</span>
          </a>
        )}
        <button
          type="button"
          onClick={() => onToggleSave(deal)}
          className="inline-flex min-h-[44px] items-center gap-1.5 rounded-lg border px-3 text-xs font-semibold"
          style={{
            backgroundColor: deal.isSaved ? 'var(--lane-coupon-bg)' : 'var(--bg-elevated)',
            borderColor: deal.isSaved ? 'var(--lane-coupon)' : 'var(--border-subtle)',
            color: deal.isSaved ? 'var(--lane-coupon-text)' : 'var(--text-primary)',
          }}
        >
          <Bookmark className={`h-4 w-4 ${deal.isSaved ? 'fill-current' : ''}`} aria-hidden="true" />
          <span>{deal.isSaved ? 'Saved' : 'Save'}</span>
        </button>
        <button
          type="button"
          onClick={() => onTrackTrial(deal)}
          className="inline-flex min-h-[44px] items-center gap-1.5 rounded-lg border px-3 text-xs font-semibold"
          style={{ backgroundColor: 'var(--bg-elevated)', borderColor: 'var(--border-subtle)', color: 'var(--text-primary)' }}
        >
          <Timer className="h-4 w-4" aria-hidden="true" />
          <span>Track</span>
        </button>
        <button
          type="button"
          onClick={() => onToggleDismiss(deal)}
          className="inline-flex min-h-[44px] items-center gap-1.5 rounded-lg border px-3 text-xs font-semibold"
          style={{ backgroundColor: 'var(--bg-elevated)', borderColor: 'var(--border-subtle)', color: 'var(--text-secondary)' }}
        >
          <EyeOff className="h-4 w-4" aria-hidden="true" />
          <span>{deal.isDismissed ? 'Restore' : 'Hide'}</span>
        </button>
      </div>
    </div>
  );

  if (variant === 'pane') {
    return (
      <aside
        className="sticky top-[calc(72px+env(safe-area-inset-top,0px))] max-h-[calc(100vh-88px)] overflow-y-auto rounded-xl border p-5"
        style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-subtle)' }}
      >
        {content}
      </aside>
    );
  }

  return (
    <div className="fixed inset-0 z-40 flex items-end justify-center" role="dialog" aria-modal="true" aria-label="Deal details">
      <div
        className="fixed inset-0 bg-black/60"
        onClick={onClose}
        aria-hidden="true"
      />
      <div
        className="relative z-50 max-h-[88vh] w-full overflow-y-auto rounded-t-2xl border-t px-4 pb-[calc(1.25rem+env(safe-area-inset-bottom,0px))] pt-4 sheet-shadow"
        style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-strong)' }}
      >
        <div className="mx-auto mb-3 h-1 w-10 rounded-full" style={{ backgroundColor: 'var(--border-strong)' }} aria-hidden="true" />
        {content}
      </div>
    </div>
  );
}
