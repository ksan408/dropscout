import type {
  AiStatusExtended,
  AppSettings,
  BackupPayload,
  DealQueryFilter,
  DealWithSources,
  FeedConfig,
  LaneCounts,
  SyncStatusResponse,
  SyncSummary,
  TrackedTrial,
  TrialKind,
  TrialStatus,
  WatchRule,
  WebhookType,
} from './types.js';

async function requestJson<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    ...init,
    headers: {
      'Content-Type': 'application/json',
      ...(init?.headers ?? {}),
    },
  });
  const contentType = res.headers.get('content-type')?.toLowerCase() ?? '';
  const isJson = contentType.includes('application/json') || contentType.includes('+json');

  if (!res.ok) {
    if (isJson) {
      try {
        const errObj = (await res.json()) as {
          error?: string;
          message?: string;
          issues?: Array<{ message: string }>;
        } | null;
        const msg =
          errObj?.error ||
          errObj?.message ||
          errObj?.issues?.[0]?.message ||
          `Request failed (${res.status})`;
        throw new Error(msg);
      } catch (err) {
        if (err instanceof Error && !err.message.startsWith('Unexpected')) {
          throw err;
        }
      }
    }
    throw new Error(`Request failed (${res.status})`);
  }

  if (!isJson) {
    throw new Error(
      `Expected JSON from ${url}, received ${contentType || 'unknown content-type'} (API backend may be unavailable)`,
    );
  }

  let data: unknown;
  try {
    data = await res.json();
  } catch {
    throw new Error(`Invalid JSON response from ${url}`);
  }
  if (data === null || data === undefined) {
    throw new Error(`Invalid JSON response from ${url}`);
  }
  return data as T;
}

export interface DealsResponse {
  deals: DealWithSources[];
  total: number;
  countsByLane: LaneCounts;
  lastSyncedAt: string | null;
}

export function fetchDeals(filter: DealQueryFilter = {}): Promise<DealsResponse> {
  const params = new URLSearchParams();
  if (filter.lane) params.set('lane', filter.lane);
  if (filter.subCategory) params.set('subCategory', filter.subCategory);
  if (filter.sort) params.set('sort', filter.sort);
  if (filter.q?.trim()) params.set('q', filter.q.trim());
  if (filter.savedOnly) params.set('savedOnly', 'true');
  if (filter.includeDismissed) params.set('includeDismissed', 'true');
  if (filter.hideTraps) {
    const active = Object.entries(filter.hideTraps)
      .filter(([, hidden]) => Boolean(hidden))
      .map(([flag]) => flag);
    params.set('hideTraps', active.length > 0 ? active.join(',') : 'none');
  }
  if (filter.minScore !== undefined) params.set('minScore', String(filter.minScore));
  if (filter.minCommunityThumbs !== undefined) {
    params.set('minCommunityThumbs', String(filter.minCommunityThumbs));
  }
  if (filter.qualityMode) params.set('qualityMode', filter.qualityMode);
  if (filter.limit) params.set('limit', String(filter.limit));
  if (filter.offset) params.set('offset', String(filter.offset));
  const qs = params.toString();
  return requestJson<DealsResponse>(`/api/deals${qs ? `?${qs}` : ''}`);
}

export function patchDeal(
  id: string,
  patch: { isSaved?: boolean; isDismissed?: boolean },
): Promise<{ deal: DealWithSources }> {
  return requestJson(`/api/deals/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    body: JSON.stringify(patch),
  });
}

export function resolveDealLinkApi(id: string): Promise<{
  deal: DealWithSources;
  resolved: boolean;
  cached: boolean;
  fallbackUrl: string;
  error?: string;
}> {
  return requestJson(`/api/deals/${encodeURIComponent(id)}/resolve`, {
    method: 'POST',
  });
}

export function triggerSync(body: { feedId?: string; force?: boolean } = {}): Promise<SyncSummary> {
  return requestJson('/api/sync', { method: 'POST', body: JSON.stringify(body) });
}

export function fetchSyncStatus(): Promise<SyncStatusResponse> {
  return requestJson('/api/sync/status');
}

export function triggerSeed(reset = false): Promise<{
  ok: boolean;
  dealsSeeded: number;
  feedsSeeded: number;
  trialsSeeded: number;
  rulesSeeded: number;
}> {
  return requestJson('/api/seed', { method: 'POST', body: JSON.stringify({ reset }) });
}

export function fetchFeeds(): Promise<{ feeds: FeedConfig[] }> {
  return requestJson('/api/feeds');
}

export function createFeed(body: {
  name: string;
  url: string;
  categoryHint: FeedConfig['categoryHint'];
  feedType?: FeedConfig['feedType'];
  pollIntervalMin: number;
  enabled: boolean;
}): Promise<{ feed: FeedConfig }> {
  return requestJson('/api/feeds', { method: 'POST', body: JSON.stringify(body) });
}

export function patchFeed(
  id: string,
  patch: Partial<Pick<FeedConfig, 'name' | 'url' | 'categoryHint' | 'feedType' | 'pollIntervalMin' | 'enabled'>>,
): Promise<{ feed: FeedConfig }> {
  return requestJson(`/api/feeds/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    body: JSON.stringify(patch),
  });
}

export function deleteFeed(id: string): Promise<{ ok: boolean }> {
  return requestJson(`/api/feeds/${encodeURIComponent(id)}`, { method: 'DELETE' });
}

export function testFeed(id: string): Promise<{
  ok: boolean;
  statusCode?: number;
  cfMitigated?: string | null;
  bodySnippet?: string;
  itemCount: number;
  sampleTitles: string[];
  error?: string;
}> {
  return requestJson(`/api/feeds/${encodeURIComponent(id)}/test`, { method: 'POST' });
}

export interface CheapSharkIngestPayloadItem {
  title: string;
  dealID: string;
  storeID: string;
  salePrice: string | number;
  normalPrice: string | number;
  savings: string | number;
  isOnSale?: string | number;
  metacriticScore?: string | number;
  steamRatingPercent?: string | number;
  steamRatingText?: string | null;
  steamRatingCount?: string | number;
  lastChange?: string | number;
}

export function ingestCheapSharkApi(body: {
  feedId?: string;
  deals: CheapSharkIngestPayloadItem[];
}): Promise<{ ok: boolean; parsed: number; added: number; merged: number; feedId: string | null }> {
  return requestJson('/api/ingest/cheapshark', {
    method: 'POST',
    body: JSON.stringify(body),
  });
}

export function fetchTrials(
  status?: TrialStatus,
): Promise<{ trials: TrackedTrial[]; expiringSoonCount: number }> {
  const qs = status ? `?status=${status}` : '';
  return requestJson(`/api/trials${qs}`);
}

export function createTrial(body: {
  dealId?: string | null;
  title: string;
  merchant: string;
  kind: TrialKind;
  startedAt: string;
  cancelByAt: string;
  renewalCost?: number | null;
  notes?: string;
}): Promise<{ trial: TrackedTrial }> {
  return requestJson('/api/trials', { method: 'POST', body: JSON.stringify(body) });
}

export function patchTrial(
  id: string,
  patch: Partial<Omit<TrackedTrial, 'id'>>,
): Promise<{ trial: TrackedTrial }> {
  return requestJson(`/api/trials/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    body: JSON.stringify(patch),
  });
}

export function deleteTrial(id: string): Promise<{ ok: boolean }> {
  return requestJson(`/api/trials/${encodeURIComponent(id)}`, { method: 'DELETE' });
}

export function fetchWatchRules(): Promise<{ rules: WatchRule[] }> {
  return requestJson('/api/watch');
}

export function createWatchRule(body: {
  keyword: string;
  mode: WatchRule['mode'];
  notify: boolean;
  minScore: number;
}): Promise<{ rule: WatchRule }> {
  return requestJson('/api/watch', { method: 'POST', body: JSON.stringify(body) });
}

export function deleteWatchRule(id: string): Promise<{ ok: boolean }> {
  return requestJson(`/api/watch/${encodeURIComponent(id)}`, { method: 'DELETE' });
}

export function patchWatchRule(
  id: string,
  patch: Partial<Omit<WatchRule, 'id'>>,
): Promise<{ rule: WatchRule }> {
  return requestJson(`/api/watch/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    body: JSON.stringify(patch),
  });
}

export function fetchSettings(): Promise<{ settings: AppSettings; aiStatus: AiStatusExtended }> {
  return requestJson('/api/settings');
}

export function patchSettings(patch: Partial<AppSettings>): Promise<{ settings: AppSettings }> {
  return requestJson('/api/settings', { method: 'PATCH', body: JSON.stringify(patch) });
}

export function sendTestAlertApi(body: {
  webhookType?: WebhookType;
  webhookUrl?: string;
}): Promise<{ ok: boolean; statusCode?: number; message: string }> {
  return requestJson('/api/alerts/test', { method: 'POST', body: JSON.stringify(body) });
}

export function exportBackupApi(): Promise<BackupPayload> {
  return requestJson('/api/backup/export');
}

export function importBackupApi(
  payload: unknown,
): Promise<{ ok: boolean; restored: { deals: number; trials: number; feeds: number; watchRules: number } }> {
  return requestJson('/api/backup/import', { method: 'POST', body: JSON.stringify(payload) });
}
