import type { DealWithSources, WatchRule, WebhookType } from '../../shared/types.js';
import type { AppConfig } from '../config.js';
import type { DealRepository } from '../db/repositoryTypes.js';
import { isSafeOutboundUrl } from '../ingest/urlNormalizer.js';

export const MAX_ALERTS_PER_SYNC = 5;
const ALERT_TIMEOUT_MS = 8_000;

export interface WebhookResult {
  ok: boolean;
  statusCode?: number;
  message: string;
}

function resolveWebhookUrl(
  type: WebhookType,
  settingsUrl: string,
  config?: AppConfig,
): string {
  const trimmed = settingsUrl.trim();
  if (trimmed) return trimmed;
  if (type === 'NTFY') return config?.defaultNtfyUrl ?? '';
  if (type === 'DISCORD') return config?.defaultDiscordUrl ?? '';
  return '';
}

function formatAlertSummary(deal: DealWithSources): string {
  const parts = [`[${deal.lane}] ${deal.merchant} — Score ${deal.finalScore.toFixed(1)}`];
  if (deal.valueLabel) parts.push(deal.valueLabel);
  if (deal.promoCode) parts.push(`Code: ${deal.promoCode}`);
  if (deal.trapFlags.length > 0) parts.push(`Catch: ${deal.trapFlags.join(', ')}`);
  parts.push(deal.canonicalUrl);
  return parts.join('\n');
}

export async function sendWebhookAlert(
  type: WebhookType,
  webhookUrl: string,
  deal: DealWithSources,
  fetchFn: typeof fetch = fetch,
): Promise<WebhookResult> {
  if (type === 'OFF') {
    return { ok: false, message: 'Webhooks are disabled' };
  }
  if (!isSafeOutboundUrl(webhookUrl)) {
    return { ok: false, message: 'Webhook URL must use http: or https:' };
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), ALERT_TIMEOUT_MS);
  try {
    let res: Response;
    if (type === 'NTFY') {
      res = await fetchFn(webhookUrl, {
        method: 'POST',
        signal: controller.signal,
        headers: {
          Title: `DropScout [${deal.lane}] ${deal.finalScore.toFixed(1)}: ${deal.cleanTitle.slice(0, 90)}`,
          Tags: deal.lane.toLowerCase(),
          Click: deal.canonicalUrl,
          'Content-Type': 'text/plain; charset=utf-8',
        },
        body: formatAlertSummary(deal),
      });
    } else {
      const fields = [
        { name: 'Lane', value: deal.lane, inline: true },
        { name: 'Score', value: deal.finalScore.toFixed(1), inline: true },
        { name: 'Merchant', value: deal.merchant, inline: true },
      ];
      if (deal.valueLabel) fields.push({ name: 'Value', value: deal.valueLabel, inline: true });
      if (deal.promoCode) fields.push({ name: 'Promo Code', value: `\`${deal.promoCode}\``, inline: true });
      if (deal.trapFlags.length > 0) {
        fields.push({ name: 'The Catch', value: deal.trapFlags.join(', '), inline: false });
      }
      res = await fetchFn(webhookUrl, {
        method: 'POST',
        signal: controller.signal,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          embeds: [
            {
              title: deal.cleanTitle.slice(0, 240),
              url: deal.canonicalUrl,
              description: deal.aiSummary ?? deal.sanitizedSummary.slice(0, 220),
              fields,
            },
          ],
        }),
      });
    }

    if (!res.ok) {
      return { ok: false, statusCode: res.status, message: `Webhook returned HTTP ${res.status}` };
    }
    return { ok: true, statusCode: res.status, message: `Alert delivered (${type})` };
  } catch (err) {
    return {
      ok: false,
      message: err instanceof Error ? err.message : 'Failed to deliver webhook alert',
    };
  } finally {
    clearTimeout(timer);
  }
}

function matchesNotifyRule(deal: DealWithSources, rules: WatchRule[]): boolean {
  const haystack = `${deal.cleanTitle} ${deal.merchant} ${deal.sanitizedSummary}`.toLowerCase();
  for (const rule of rules) {
    if (!rule.notify || rule.mode !== 'BOOST') continue;
    const kw = rule.keyword.trim().toLowerCase();
    if (kw && haystack.includes(kw) && deal.finalScore >= rule.minScore) {
      return true;
    }
  }
  return false;
}

export async function dispatchAlertsForDeals(
  repo: DealRepository,
  deals: DealWithSources[],
  config?: AppConfig,
  fetchFn: typeof fetch = fetch,
): Promise<{ sent: number; skipped: number }> {
  const settings = await repo.getSettings();
  if (settings.webhookType === 'OFF' || deals.length === 0) {
    return { sent: 0, skipped: deals.length };
  }
  const url = resolveWebhookUrl(settings.webhookType, settings.webhookUrl, config);
  if (!isSafeOutboundUrl(url)) {
    return { sent: 0, skipped: deals.length };
  }

  const rules = await repo.listWatchRules();
  const channel = settings.webhookType;
  let sent = 0;
  let skipped = 0;

  for (const deal of deals) {
    if (sent >= MAX_ALERTS_PER_SYNC) {
      skipped += 1;
      continue;
    }
    if (deal.isExpired || deal.isDismissed || !settings.webhookLanes.includes(deal.lane)) {
      skipped += 1;
      continue;
    }
    const meetsThreshold = deal.finalScore >= settings.webhookMinScore || matchesNotifyRule(deal, rules);
    if (!meetsThreshold) {
      skipped += 1;
      continue;
    }
    if (await repo.hasAlertBeenSent(deal.id, channel)) {
      skipped += 1;
      continue;
    }

    const res = await sendWebhookAlert(channel, url, deal, fetchFn);
    if (res.ok) {
      await repo.recordAlertSent(deal.id, channel);
      sent += 1;
    } else {
      skipped += 1;
    }
  }

  return { sent, skipped };
}

export async function sendTestAlert(
  repo: DealRepository,
  override: { webhookType?: WebhookType; webhookUrl?: string } = {},
  config?: AppConfig,
  fetchFn: typeof fetch = fetch,
): Promise<WebhookResult> {
  const settings = await repo.getSettings();
  const type = override.webhookType ?? settings.webhookType;
  const url = resolveWebhookUrl(type, override.webhookUrl ?? settings.webhookUrl, config);
  const nowIso = new Date().toISOString();
  const sampleDeal: DealWithSources = {
    id: 'test-alert-deal',
    dedupeKey: 'test:alert',
    canonicalUrl: 'https://example.com/dropscout-test',
    directUrl: null,
    sourceUrl: 'https://example.com/dropscout-test',
    linkStatus: 'SOURCE_ONLY',
    linkResolvedAt: null,
    merchant: 'DropScout',
    cleanTitle: 'Test Alert — Webhook Connected Successfully',
    rawTitle: 'Test Alert — Webhook Connected Successfully',
    sanitizedSummary: 'Your DropScout push notification pipeline is live.',
    lane: 'FREEBIE',
    subCategory: 'DIGITAL',
    salePrice: 0,
    origPrice: 19.99,
    discountPct: 100,
    valueLabel: '$0.00 (Test)',
    promoCode: 'SCOUTOK',
    promoCodeConfidence: 'HIGH',
    trapFlags: [],
    hasHardTrap: false,
    ruleScore: 9.0,
    aiScore: null,
    aiSummary: null,
    finalScore: 9.0,
    communityScore: null,
    seenCount: 2,
    heatScore: 10.5,
    firstSeenAt: nowIso,
    lastSeenAt: nowIso,
    expiresAt: null,
    isExpired: false,
    isSaved: false,
    isDismissed: false,
    sources: [],
  };
  return sendWebhookAlert(type, url, sampleDeal, fetchFn);
}
