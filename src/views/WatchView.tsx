import { useRef, useState } from 'react';
import { Bell, Database, Download, Moon, Plus, Sparkles, Sun, Trash2, Upload } from 'lucide-react';
import { exportBackupApi, importBackupApi, sendTestAlertApi } from '../lib/api.js';
import { TRAP_META } from '../lib/format.js';
import {
  TRAP_FLAGS,
  type AiStatusExtended,
  type AppSettings,
  type FeedCategoryHint,
  type FeedConfig,
  type FeedType,
  type TrapFlag,
  type WatchRule,
  type WatchRuleMode,
  type WebhookType,
} from '../lib/types.js';
import { WatchFeedsSection } from './WatchFeedsSection.js';
import { WatchQualitySection } from './WatchQualitySection.js';

interface WatchViewProps {
  settings: AppSettings;
  aiStatus: AiStatusExtended | null;
  feeds: FeedConfig[];
  watchRules: WatchRule[];
  syncing: boolean;
  onSyncNow: () => void;
  onUpdateSettings: (patch: Partial<AppSettings>) => Promise<void>;
  onToggleTrap: (flag: TrapFlag) => void;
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
  onAddWatchRule: (data: { keyword: string; mode: WatchRuleMode; notify: boolean; minScore: number }) => Promise<void>;
  onDeleteWatchRule: (id: string) => void;
  onLoadSeed: () => void;
  onImported: () => void;
  onNotify: (text: string, tone?: 'success' | 'info' | 'error') => void;
}

export function WatchView({
  settings,
  aiStatus,
  feeds,
  watchRules,
  syncing,
  onSyncNow,
  onUpdateSettings,
  onToggleTrap,
  onAddFeed,
  onToggleFeed,
  onDeleteFeed,
  onTestFeed,
  onAddWatchRule,
  onDeleteWatchRule,
  onLoadSeed,
  onImported,
  onNotify,
}: WatchViewProps) {
  const [kw, setKw] = useState('');
  const [mode, setMode] = useState<WatchRuleMode>('BOOST');
  const [notifyFlag, setNotifyFlag] = useState(true);
  const [webhookUrlDraft, setWebhookUrlDraft] = useState(settings.webhookUrl);
  const [testingAlert, setTestingAlert] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  const handleExport = async () => {
    try {
      const payload = await exportBackupApi();
      const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `dropscout-backup-${new Date().toISOString().slice(0, 10)}.json`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      onNotify('Backup exported (webhook URL omitted for safety)', 'success');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Export failed', 'error');
    }
  };

  const handleImportFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const json: unknown = JSON.parse(await file.text());
      const res = await importBackupApi(json);
      onNotify(`Restored ${res.restored.deals} deals, ${res.restored.trials} trials, ${res.restored.feeds} feeds`, 'success');
      onImported();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Invalid backup file', 'error');
    } finally {
      e.target.value = '';
    }
  };

  return (
    <div className="mx-auto max-w-4xl p-3 md:p-5 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-lg font-semibold" style={{ color: 'var(--text-primary)' }}>
          Watch &amp; Control Center
        </h1>
        <button
          type="button"
          id="theme-toggle-btn"
          onClick={() => void onUpdateSettings({ theme: settings.theme === 'dark' ? 'light' : 'dark' })}
          className="inline-flex min-h-[44px] items-center gap-2 rounded-lg border px-3 text-xs font-semibold"
          style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-subtle)', color: 'var(--text-primary)' }}
        >
          {settings.theme === 'dark' ? <Sun className="h-4 w-4" aria-hidden="true" /> : <Moon className="h-4 w-4" aria-hidden="true" />}
          <span>{settings.theme === 'dark' ? 'Matte Light' : 'Matte Dark'}</span>
        </button>
      </div>

      {/* Quality Mode & Anti-Junk Gate */}
      <WatchQualitySection settings={settings} onUpdateSettings={onUpdateSettings} />

      {/* Watchlist Keywords */}
      <section className="rounded-xl border p-4 space-y-3" style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-subtle)' }}>
        <h2 className="text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>Watchlist Keywords</h2>
        <div className="flex flex-wrap gap-2">
          {watchRules.map((rule) => {
            const isBoost = rule.mode === 'BOOST';
            return (
              <span
                key={rule.id}
                className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border px-2.5 text-xs font-medium"
                style={{
                  backgroundColor: isBoost ? 'var(--lane-freebie-bg)' : 'var(--trap-bg)',
                  borderColor: isBoost ? 'var(--lane-freebie)' : 'var(--trap-border)',
                  color: isBoost ? 'var(--lane-freebie-text)' : 'var(--trap-text)',
                }}
              >
                <span className="font-mono text-[10px] uppercase">{isBoost ? '+' : '×'}</span>
                <span>{rule.keyword}</span>
                {rule.notify && isBoost && <Bell className="h-3 w-3" aria-hidden="true" />}
                <button
                  type="button"
                  onClick={() => onDeleteWatchRule(rule.id)}
                  aria-label={`Remove rule ${rule.keyword}`}
                  className="ml-1 inline-flex h-6 w-6 items-center justify-center rounded hover:opacity-80"
                >
                  <Trash2 className="h-3 w-3" aria-hidden="true" />
                </button>
              </span>
            );
          })}
        </div>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (!kw.trim()) return;
            void onAddWatchRule({ keyword: kw.trim(), mode, notify: mode === 'BOOST' && notifyFlag, minScore: 7.0 }).then(() => setKw(''));
          }}
          className="flex flex-wrap gap-2 pt-1"
        >
          <input
            value={kw}
            onChange={(e) => setKw(e.target.value)}
            placeholder="Add keyword (e.g. Anker, Steam)"
            className="min-h-[44px] min-w-[180px] flex-1 rounded-lg border px-3 text-sm"
            style={{ backgroundColor: 'var(--bg-canvas)', borderColor: 'var(--border-subtle)', color: 'var(--text-primary)' }}
          />
          <select
            value={mode}
            onChange={(e) => setMode(e.target.value as WatchRuleMode)}
            className="min-h-[44px] rounded-lg border px-3 text-xs font-medium"
            style={{ backgroundColor: 'var(--bg-canvas)', borderColor: 'var(--border-subtle)', color: 'var(--text-primary)' }}
          >
            <option value="BOOST">Boost Score</option>
            <option value="HARD_MUTE">Hard Mute</option>
          </select>
          {mode === 'BOOST' && (
            <label className="inline-flex min-h-[44px] cursor-pointer items-center gap-1.5 rounded-lg border px-3 text-xs" style={{ backgroundColor: 'var(--bg-canvas)', borderColor: 'var(--border-subtle)', color: 'var(--text-secondary)' }}>
              <input type="checkbox" checked={notifyFlag} onChange={(e) => setNotifyFlag(e.target.checked)} className="h-4 w-4 accent-[#5F8D6A]" />
              <span>Alert</span>
            </label>
          )}
          <button
            type="submit"
            className="inline-flex min-h-[44px] items-center gap-1 rounded-lg border px-4 text-xs font-semibold"
            style={{ backgroundColor: 'var(--bg-elevated)', borderColor: 'var(--border-strong)', color: 'var(--text-primary)' }}
          >
            <Plus className="h-4 w-4" aria-hidden="true" />
            <span>Add</span>
          </button>
        </form>
      </section>

      {/* Global Trap Toggles */}
      <section className="rounded-xl border p-4 space-y-3" style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-subtle)' }}>
        <h2 className="text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>Default Trap Hiding</h2>
        <div className="grid gap-2 sm:grid-cols-3">
          {TRAP_FLAGS.map((flag) => (
            <label
              key={flag}
              className="flex min-h-[44px] cursor-pointer items-center justify-between gap-2 rounded-lg border px-3 text-xs font-medium"
              style={{ backgroundColor: 'var(--bg-canvas)', borderColor: 'var(--border-subtle)', color: 'var(--text-primary)' }}
            >
              <span>{TRAP_META[flag].short}</span>
              <input type="checkbox" checked={settings.hideTraps[flag]} onChange={() => onToggleTrap(flag)} className="h-4 w-4 accent-[#B85A52]" />
            </label>
          ))}
        </div>
      </section>

      {/* Feed Manager */}
      <WatchFeedsSection
        feeds={feeds}
        pollEnabled={settings.pollEnabled}
        syncing={syncing}
        onSyncNow={onSyncNow}
        onTogglePoll={() => void onUpdateSettings({ pollEnabled: !settings.pollEnabled })}
        onAddFeed={onAddFeed}
        onToggleFeed={onToggleFeed}
        onDeleteFeed={onDeleteFeed}
        onTestFeed={onTestFeed}
      />

      {/* Webhooks + AI Status */}
      <div className="grid gap-4 md:grid-cols-2">
        <section className="rounded-xl border p-4 space-y-3" style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-subtle)' }}>
          <h2 className="text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>Alert Webhooks</h2>
          <div className="flex gap-2">
            <select
              value={settings.webhookType}
              onChange={(e) => void onUpdateSettings({ webhookType: e.target.value as WebhookType })}
              className="min-h-[44px] rounded-lg border px-3 text-xs font-semibold"
              style={{ backgroundColor: 'var(--bg-canvas)', borderColor: 'var(--border-subtle)', color: 'var(--text-primary)' }}
            >
              <option value="OFF">OFF</option>
              <option value="NTFY">ntfy.sh</option>
              <option value="DISCORD">Discord</option>
            </select>
            <input
              type="number"
              step="0.5"
              min="0"
              max="10"
              value={settings.webhookMinScore}
              onChange={(e) => void onUpdateSettings({ webhookMinScore: Number(e.target.value) || 0 })}
              aria-label="Minimum alert score"
              className="min-h-[44px] w-24 rounded-lg border px-3 text-xs font-mono tabular-nums"
              style={{ backgroundColor: 'var(--bg-canvas)', borderColor: 'var(--border-subtle)', color: 'var(--text-primary)' }}
            />
          </div>
          <input
            type="url"
            value={webhookUrlDraft}
            onChange={(e) => setWebhookUrlDraft(e.target.value)}
            placeholder="https://ntfy.sh/your-topic or Discord webhook"
            className="min-h-[44px] w-full rounded-lg border px-3 text-xs"
            style={{ backgroundColor: 'var(--bg-canvas)', borderColor: 'var(--border-subtle)', color: 'var(--text-primary)' }}
          />
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => void onUpdateSettings({ webhookUrl: webhookUrlDraft.trim() })}
              className="min-h-[44px] flex-1 rounded-lg border px-3 text-xs font-semibold"
              style={{ backgroundColor: 'var(--bg-elevated)', borderColor: 'var(--border-strong)', color: 'var(--text-primary)' }}
            >
              Save Webhook
            </button>
            <button
              type="button"
              disabled={testingAlert || settings.webhookType === 'OFF'}
              onClick={() => {
                setTestingAlert(true);
                void sendTestAlertApi({ webhookType: settings.webhookType, webhookUrl: webhookUrlDraft.trim() || undefined })
                  .then((r) => onNotify(r.message, r.ok ? 'success' : 'error'))
                  .catch((err) => onNotify(err instanceof Error ? err.message : 'Test alert failed', 'error'))
                  .finally(() => setTestingAlert(false));
              }}
              className="min-h-[44px] rounded-lg border px-3 text-xs font-semibold disabled:opacity-50"
              style={{ backgroundColor: 'var(--lane-bogo-bg)', borderColor: 'var(--lane-bogo)', color: 'var(--lane-bogo-text)' }}
            >
              Test Alert
            </button>
          </div>
        </section>

        <section className="rounded-xl border p-4 space-y-3" style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-subtle)' }}>
          <h2 className="flex items-center gap-1.5 text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>
            <Sparkles className="h-4 w-4" style={{ color: 'var(--lane-bogo-text)' }} aria-hidden="true" />
            <span>Pass 2 AI Enricher (Read-Only)</span>
          </h2>
          <p className="text-xs" style={{ color: 'var(--text-secondary)' }}>
            Provider: <span className="font-mono font-semibold">{aiStatus?.provider ?? 'OFF'}</span>{' '}
            {aiStatus?.model ? `(${aiStatus.model})` : ''} · Configured: {aiStatus?.configured ? 'Yes' : 'No'}
          </p>
          <p className="text-xs" style={{ color: 'var(--text-muted)' }}>
            Configure optional <span className="font-mono">AI_PROVIDER=OLLAMA</span> or <span className="font-mono">GEMINI</span> inside <span className="font-mono">.env.local</span>. API keys are never sent to the browser.
          </p>
          <div className="flex flex-wrap gap-2 pt-2 border-t" style={{ borderColor: 'var(--border-subtle)' }}>
            <button type="button" onClick={onLoadSeed} className="inline-flex min-h-[44px] items-center gap-1.5 rounded-lg border px-3 text-xs font-semibold" style={{ backgroundColor: 'var(--lane-freebie-bg)', borderColor: 'var(--lane-freebie)', color: 'var(--lane-freebie-text)' }}>
              <Database className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Load Demo Seed</span>
            </button>
            <button type="button" onClick={() => void handleExport()} className="inline-flex min-h-[44px] items-center gap-1.5 rounded-lg border px-3 text-xs font-semibold" style={{ backgroundColor: 'var(--bg-elevated)', borderColor: 'var(--border-subtle)', color: 'var(--text-primary)' }}>
              <Download className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Export JSON</span>
            </button>
            <button type="button" onClick={() => fileRef.current?.click()} className="inline-flex min-h-[44px] items-center gap-1.5 rounded-lg border px-3 text-xs font-semibold" style={{ backgroundColor: 'var(--bg-elevated)', borderColor: 'var(--border-subtle)', color: 'var(--text-primary)' }}>
              <Upload className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Import</span>
            </button>
            <input ref={fileRef} type="file" accept="application/json" onChange={(e) => void handleImportFile(e)} className="hidden" />
          </div>
        </section>
      </div>
    </div>
  );
}
