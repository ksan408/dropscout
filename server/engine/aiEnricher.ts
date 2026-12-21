import { AiEnrichmentBatchSchema } from '../../shared/schemas.js';
import { HARD_TRAP_FLAGS, type DealWithSources, type TrapFlag } from '../../shared/types.js';
import type { AppConfig } from '../config.js';
import type { DealRepository } from '../db/repositoryTypes.js';

export interface AiEnrichmentItem {
  id: string;
  aiScore: number;
  aiSummary: string;
  extraTraps: TrapFlag[];
}

export interface AiBatchResult {
  enriched: number;
  skipped?: boolean;
  error?: string;
}

const MAX_BATCH_DEALS = 18;
const AI_TIMEOUT_MS = 20_000;

function stripMarkdownFences(raw: string): string {
  const trimmed = raw.trim();
  const fenced = /^```(?:json)?\s*([\s\S]*?)\s*```$/i.exec(trimmed);
  return fenced ? fenced[1].trim() : trimmed;
}

export function parseAiEnrichmentResponse(rawText: string): {
  ok: boolean;
  items: AiEnrichmentItem[];
  error?: string;
} {
  try {
    const jsonText = stripMarkdownFences(rawText);
    const parsed: unknown = JSON.parse(jsonText);
    const validated = AiEnrichmentBatchSchema.safeParse(parsed);
    if (!validated.success) {
      return {
        ok: false,
        items: [],
        error: validated.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; '),
      };
    }
    return { ok: true, items: validated.data.items };
  } catch (err) {
    return {
      ok: false,
      items: [],
      error: err instanceof Error ? err.message : 'Invalid JSON from AI provider',
    };
  }
}

function buildBatchPrompt(deals: DealWithSources[]): string {
  const payload = deals.map((d) => ({
    id: d.id,
    lane: d.lane,
    merchant: d.merchant,
    title: d.cleanTitle,
    summary: d.sanitizedSummary.slice(0, 260),
    valueLabel: d.valueLabel,
    existingTraps: d.trapFlags,
    ruleScore: d.ruleScore,
  }));
  return (
    'You evaluate shopping deals for practical value and hidden catches. ' +
    'Return ONLY valid JSON matching {"items":[{"id":"...","aiScore":0-10,"aiSummary":"one crisp sentence","extraTraps":[]}]}. ' +
    'Allowed extraTraps: NEW_LINE_PORTIN, BILL_CREDITS, TRADE_IN, YMMV, IN_STORE_ONLY, AUTO_RENEWS, MEMBERSHIP_REQUIRED, REBATE, EXPIRED. ' +
    'Deals:\n' +
    JSON.stringify(payload)
  );
}

async function callOllama(prompt: string, config: AppConfig, fetchFn: typeof fetch): Promise<string> {
  const endpoint = `${config.ollamaBaseUrl.replace(/\/+$/, '')}/api/chat`;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), AI_TIMEOUT_MS);
  try {
    const res = await fetchFn(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal: controller.signal,
      body: JSON.stringify({
        model: config.ollamaModel,
        stream: false,
        format: 'json',
        messages: [{ role: 'user', content: prompt }],
      }),
    });
    if (!res.ok) throw new Error(`Ollama HTTP ${res.status}`);
    const data = (await res.json()) as { message?: { content?: string } };
    return data.message?.content ?? '';
  } finally {
    clearTimeout(timer);
  }
}

async function callGemini(prompt: string, config: AppConfig, fetchFn: typeof fetch): Promise<string> {
  const model = encodeURIComponent(config.geminiModel);
  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), AI_TIMEOUT_MS);
  try {
    const res = await fetchFn(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-goog-api-key': config.geminiApiKey,
      },
      signal: controller.signal,
      body: JSON.stringify({
        contents: [{ parts: [{ text: prompt }] }],
        generationConfig: { responseMimeType: 'application/json' },
      }),
    });
    if (!res.ok) throw new Error(`Gemini HTTP ${res.status}`);
    const data = (await res.json()) as {
      candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
    };
    return data.candidates?.[0]?.content?.parts?.[0]?.text ?? '';
  } finally {
    clearTimeout(timer);
  }
}

export async function enrichTopDeals(
  repo: DealRepository,
  config: AppConfig,
  fetchFn: typeof fetch = fetch,
): Promise<AiBatchResult> {
  if (config.aiProvider === 'OFF') {
    return { enriched: 0, skipped: true };
  }
  if (config.aiProvider === 'GEMINI' && !config.geminiApiKey) {
    return { enriched: 0, skipped: true };
  }

  const { deals } = await repo.listDeals({
    sort: 'score',
    limit: 60,
    hideTraps: { EXPIRED: true },
  });
  const candidates = deals.filter((d) => d.aiScore === null && !d.isExpired).slice(0, MAX_BATCH_DEALS);
  if (candidates.length === 0) {
    return { enriched: 0, skipped: true };
  }

  const nowIso = new Date().toISOString();
  try {
    const prompt = buildBatchPrompt(candidates);
    const rawText =
      config.aiProvider === 'OLLAMA'
        ? await callOllama(prompt, config, fetchFn)
        : await callGemini(prompt, config, fetchFn);
    const parsed = parseAiEnrichmentResponse(rawText);
    if (!parsed.ok) {
      await repo.setMetaValue('ai_last_batch', {
        lastBatchAt: nowIso,
        lastBatchCount: 0,
        lastError: parsed.error ?? 'Schema validation failed',
      });
      return { enriched: 0, error: parsed.error };
    }

    const byId = new Map(candidates.map((d) => [d.id, d]));
    let enriched = 0;
    for (const item of parsed.items) {
      const target = byId.get(item.id);
      if (!target) continue;
      const mergedTraps = [...new Set<TrapFlag>([...target.trapFlags, ...item.extraTraps])];
      const hasHardTrap = mergedTraps.some((f) => HARD_TRAP_FLAGS.includes(f));
      await repo.updateDealAi(target.id, {
        aiScore: Number(item.aiScore.toFixed(1)),
        aiSummary: item.aiSummary,
        trapFlags: mergedTraps,
        hasHardTrap,
      });
      enriched += 1;
    }

    await repo.setMetaValue('ai_last_batch', {
      lastBatchAt: nowIso,
      lastBatchCount: enriched,
      lastError: null,
    });
    return { enriched };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    await repo.setMetaValue('ai_last_batch', {
      lastBatchAt: nowIso,
      lastBatchCount: 0,
      lastError: msg.slice(0, 240),
    });
    return { enriched: 0, error: msg };
  }
}
