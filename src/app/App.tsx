import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ArrowUp } from 'lucide-react';
import { FilterDrawer } from '../components/FilterDrawer.js';
import { OfflineBanner } from '../components/OfflineBanner.js';
import { Toast } from '../components/Toast.js';
import { TrialSheet } from '../components/TrialSheet.js';
import { useCopyCode } from '../hooks/useCopyCode.js';
import { useNetworkStatus } from '../hooks/useNetworkStatus.js';
import { useScrollRestore } from '../hooks/useScrollRestore.js';
import {
  createFeed,
  createTrial,
  createWatchRule,
  deleteFeed,
  deleteTrial,
  deleteWatchRule,
  fetchFeeds,
  fetchSettings,
  fetchTrials,
  fetchWatchRules,
  patchFeed,
  patchSettings,
  patchTrial,
  testFeed,
  triggerSeed,
  triggerSync,
} from '../lib/api.js';
import { syncCheapSharkFromBrowser } from '../lib/cheapsharkClient.js';
import {
  DEFAULT_APP_SETTINGS,
  DEFAULT_HIDE_TRAPS,
  type AiStatusExtended,
  type AppSettings,
  type DealWithSources,
  type FeedConfig,
  type TabId,
  type ToastMessage,
  type TrackedTrial,
  type TrapFlag,
  type TrialKind,
  type WatchRule,
} from '../lib/types.js';
import { BogoView } from '../views/BogoView.js';
import { FeedView } from '../views/FeedView.js';
import { FreebiesView } from '../views/FreebiesView.js';
import { TrialsView } from '../views/TrialsView.js';
import { WatchView } from '../views/WatchView.js';
import { BottomNav } from './BottomNav.js';
import { LeftRail } from './LeftRail.js';
import { TopHeader } from './TopHeader.js';

export function App() {
  const [activeTab, setActiveTab] = useState<TabId>('feed');
  const [searchQuery, setSearchQuery] = useState('');
  const [settings, setSettings] = useState<AppSettings>(DEFAULT_APP_SETTINGS);
  const [aiStatus, setAiStatus] = useState<AiStatusExtended | null>(null);
  const [feeds, setFeeds] = useState<FeedConfig[]>([]);
  const [trials, setTrials] = useState<TrackedTrial[]>([]);
  const [expiringSoonCount, setExpiringSoonCount] = useState(0);
  const [watchRules, setWatchRules] = useState<WatchRule[]>([]);
  const [savedOnly, setSavedOnly] = useState(false);
  const [includeDismissed, setIncludeDismissed] = useState(false);
  const [filterOpen, setFilterOpen] = useState(false);
  const [trialSheetOpen, setTrialSheetOpen] = useState(false);
  const [trialPrefill, setTrialPrefill] = useState<DealWithSources | null>(null);
  const [editingTrial, setEditingTrial] = useState<TrackedTrial | null>(null);
  const [syncing, setSyncing] = useState(false);
  const [syncTick, setSyncTick] = useState(0);
  const [lastSyncedAt, setLastSyncedAt] = useState<string | null>(null);
  const [toast, setToast] = useState<ToastMessage | null>(null);
  const [showScrollTop, setShowScrollTop] = useState(false);
  const toastTimer = useRef<number | null>(null);

  const { isOffline, setApiUnreachable } = useNetworkStatus();
  const { scrollToTop } = useScrollRestore(activeTab);

  const notify = useCallback((text: string, tone: ToastMessage['tone'] = 'success') => {
    setToast({ id: Date.now(), text, tone });
    if (toastTimer.current !== null) window.clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(() => setToast(null), 2800);
  }, []);

  const { copiedCode, copyCode } = useCopyCode(notify);

  const loadControlData = useCallback(async (): Promise<FeedConfig[] | null> => {
    try {
      const [sRes, fRes, tRes, wRes] = await Promise.all([
        fetchSettings(),
        fetchFeeds(),
        fetchTrials(),
        fetchWatchRules(),
      ]);
      setSettings(sRes.settings);
      setAiStatus(sRes.aiStatus);
      setFeeds(fRes.feeds);
      setTrials(tRes.trials);
      setExpiringSoonCount(tRes.expiringSoonCount);
      setWatchRules(wRes.rules);
      setApiUnreachable(false);
      return fRes.feeds;
    } catch {
      setApiUnreachable(true);
      return null;
    }
  }, [setApiUnreachable]);

  useEffect(() => {
    void loadControlData();
  }, [loadControlData]);

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', settings.theme);
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute('content', settings.theme === 'light' ? '#F3F5F7' : '#121417');
  }, [settings.theme]);

  useEffect(() => {
    const onScroll = () => setShowScrollTop(window.scrollY > 420);
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  const updateSettings = useCallback(
    async (patch: Partial<AppSettings>) => {
      setSettings((prev) => ({ ...prev, ...patch, hideTraps: { ...prev.hideTraps, ...(patch.hideTraps ?? {}) } }));
      try {
        const res = await patchSettings(patch);
        setSettings(res.settings);
      } catch (err) {
        notify(err instanceof Error ? err.message : 'Failed to save setting', 'error');
      }
    },
    [notify],
  );

  const toggleTrap = useCallback(
    (flag: TrapFlag) => {
      void updateSettings({ hideTraps: { ...settings.hideTraps, [flag]: !settings.hideTraps[flag] } });
    },
    [settings.hideTraps, updateSettings],
  );

  const handleSync = useCallback(async () => {
    if (syncing) return;
    setSyncing(true);
    try {
      const summary = await triggerSync({ force: true });
      setLastSyncedAt(summary.syncedAt);
      setSyncTick((n) => n + 1);
      const latestFeeds = await loadControlData();

      let extraAdded = 0;
      let extraMerged = 0;
      let recoveredCheapShark = false;

      const blockedCheapShark = (latestFeeds ?? []).find(
        (f) =>
          f.enabled &&
          (f.feedType === 'JSON_CHEAPSHARK' || f.url.toLowerCase().includes('cheapshark.com')) &&
          Boolean(f.lastError && /\b403\b/.test(f.lastError)),
      );
      if (blockedCheapShark) {
        const fallbackRes = await syncCheapSharkFromBrowser({
          feedId: blockedCheapShark.id,
          url: blockedCheapShark.url,
          ignoreCooldown: false,
        });
        if (fallbackRes.ok && !fallbackRes.skippedCooldown) {
          extraAdded = fallbackRes.added;
          extraMerged = fallbackRes.merged;
          recoveredCheapShark = true;
          await loadControlData();
          setSyncTick((n) => n + 1);
        }
      }

      const remainingErrors = Math.max(0, summary.errors - (recoveredCheapShark ? 1 : 0));
      const suffix = recoveredCheapShark ? ' (+CheapShark browser sync)' : '';
      notify(
        `Synced ${summary.feedsChecked} feeds: +${summary.added + extraAdded} new, ${summary.merged + extraMerged} merged${suffix}`,
        remainingErrors > 0 ? 'info' : 'success',
      );
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Sync failed', 'error');
    } finally {
      setSyncing(false);
    }
  }, [syncing, loadControlData, notify]);

  const handleLoadSeed = useCallback(async () => {
    try {
      const res = await triggerSeed(false);
      setSyncTick((n) => n + 1);
      await loadControlData();
      notify(`Loaded ${res.dealsSeeded} demo deals & ${res.trialsSeeded} trials`, 'success');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Could not load seed data', 'error');
    }
  }, [loadControlData, notify]);

  const activeFilterCount = useMemo(() => {
    let n = Object.values(settings.hideTraps).filter(Boolean).length;
    if (savedOnly) n += 1;
    if (includeDismissed) n += 1;
    return n;
  }, [settings.hideTraps, savedOnly, includeDismissed]);

  const handleSaveTrial = async (data: {
    id?: string;
    dealId?: string | null;
    title: string;
    merchant: string;
    kind: TrialKind;
    startedAt: string;
    cancelByAt: string;
    renewalCost: number | null;
    notes: string;
  }) => {
    try {
      if (data.id) {
        await patchTrial(data.id, data);
        notify('Trial updated', 'success');
      } else {
        await createTrial(data);
        notify('Trial added to tracker', 'success');
      }
      await loadControlData();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Could not save trial', 'error');
    }
  };

  return (
    <div className="flex min-h-screen w-full min-w-0" style={{ backgroundColor: 'var(--bg-canvas)' }}>
      <LeftRail
        activeTab={activeTab}
        onChangeTab={setActiveTab}
        expiringSoonCount={expiringSoonCount}
        hideTraps={settings.hideTraps}
        onToggleTrap={toggleTrap}
        feeds={feeds}
      />

      <div className="flex min-w-0 flex-1 flex-col pb-[calc(4rem+env(safe-area-inset-bottom,0px))] md:pb-6">
        <TopHeader
          searchQuery={searchQuery}
          onSearchChange={setSearchQuery}
          syncing={syncing}
          isOffline={isOffline}
          lastSyncedAt={lastSyncedAt}
          activeFilterCount={activeFilterCount}
          onSync={() => void handleSync()}
          onOpenFilters={() => setFilterOpen(true)}
        />

        {isOffline && <OfflineBanner lastSyncedAt={lastSyncedAt} />}

        <main className="min-w-0 flex-1">
          {activeTab === 'feed' && (
            <FeedView
              searchQuery={searchQuery}
              sort={settings.defaultSort}
              onChangeSort={(s) => void updateSettings({ defaultSort: s })}
              hideTraps={settings.hideTraps}
              qualityMode={settings.qualityMode}
              minScore={settings.minScore}
              minCommunityThumbs={settings.minCommunityThumbs}
              savedOnly={savedOnly}
              includeDismissed={includeDismissed}
              syncTick={syncTick}
              copiedCode={copiedCode}
              onCopyCode={copyCode}
              onTrackTrial={(d) => {
                setEditingTrial(null);
                setTrialPrefill(d);
                setTrialSheetOpen(true);
              }}
              onResetFilters={() => {
                setSearchQuery('');
                setSavedOnly(false);
                setIncludeDismissed(false);
                void updateSettings({
                  hideTraps: { ...DEFAULT_HIDE_TRAPS },
                  qualityMode: DEFAULT_APP_SETTINGS.qualityMode,
                  minScore: DEFAULT_APP_SETTINGS.minScore,
                  minCommunityThumbs: DEFAULT_APP_SETTINGS.minCommunityThumbs,
                });
              }}
              onLoadSeed={() => void handleLoadSeed()}
              onApiStatus={setApiUnreachable}
              onNotify={notify}
              onSyncMeta={setLastSyncedAt}
            />
          )}
          {activeTab === 'freebies' && (
            <FreebiesView
              searchQuery={searchQuery}
              sort={settings.defaultSort}
              hideTraps={settings.hideTraps}
              qualityMode={settings.qualityMode}
              minScore={settings.minScore}
              minCommunityThumbs={settings.minCommunityThumbs}
              syncTick={syncTick}
              copiedCode={copiedCode}
              onCopyCode={copyCode}
              onTrackTrial={(d) => {
                setEditingTrial(null);
                setTrialPrefill(d);
                setTrialSheetOpen(true);
              }}
              onLoadSeed={() => void handleLoadSeed()}
              onApiStatus={setApiUnreachable}
              onNotify={notify}
            />
          )}
          {activeTab === 'bogo' && (
            <BogoView
              searchQuery={searchQuery}
              sort={settings.defaultSort}
              hideTraps={settings.hideTraps}
              qualityMode={settings.qualityMode}
              minScore={settings.minScore}
              minCommunityThumbs={settings.minCommunityThumbs}
              syncTick={syncTick}
              copiedCode={copiedCode}
              onCopyCode={copyCode}
              onTrackTrial={(d) => {
                setEditingTrial(null);
                setTrialPrefill(d);
                setTrialSheetOpen(true);
              }}
              onLoadSeed={() => void handleLoadSeed()}
              onApiStatus={setApiUnreachable}
              onNotify={notify}
            />
          )}
          {activeTab === 'trials' && (
            <TrialsView
              trials={trials}
              onAddTrial={() => {
                setEditingTrial(null);
                setTrialPrefill(null);
                setTrialSheetOpen(true);
              }}
              onEditTrial={(t) => {
                setTrialPrefill(null);
                setEditingTrial(t);
                setTrialSheetOpen(true);
              }}
              onUpdateStatus={(id, status) =>
                void patchTrial(id, { status })
                  .then(() => {
                    notify(`Marked ${status.toLowerCase()}`, 'success');
                    return loadControlData();
                  })
                  .catch(() => notify('Could not update trial', 'error'))
              }
              onDeleteTrial={(id) =>
                void deleteTrial(id)
                  .then(() => {
                    notify('Trial removed', 'info');
                    return loadControlData();
                  })
                  .catch(() => notify('Could not delete trial', 'error'))
              }
              onNotify={notify}
            />
          )}
          {activeTab === 'watch' && (
            <WatchView
              settings={settings}
              aiStatus={aiStatus}
              feeds={feeds}
              watchRules={watchRules}
              syncing={syncing}
              onSyncNow={() => void handleSync()}
              onUpdateSettings={updateSettings}
              onToggleTrap={toggleTrap}
              onAddFeed={async (data) => {
                try {
                  await createFeed({ ...data, enabled: true });
                  await loadControlData();
                  notify('Feed added', 'success');
                } catch (err) {
                  notify(err instanceof Error ? err.message : 'Failed to add feed', 'error');
                }
              }}
              onToggleFeed={(feed) =>
                void patchFeed(feed.id, { enabled: !feed.enabled })
                  .then(() => loadControlData())
                  .catch(() => notify('Could not toggle feed', 'error'))
              }
              onDeleteFeed={(id) =>
                void deleteFeed(id)
                  .then(() => {
                    notify('Feed deleted', 'info');
                    return loadControlData();
                  })
                  .catch(() => notify('Could not delete feed', 'error'))
              }
              onTestFeed={async (id) => {
                const targetFeed = feeds.find((f) => f.id === id);
                const res = await testFeed(id);
                const isCheapShark =
                  targetFeed &&
                  (targetFeed.feedType === 'JSON_CHEAPSHARK' ||
                    targetFeed.url.toLowerCase().includes('cheapshark.com'));
                if (!res.ok && res.statusCode === 403 && isCheapShark) {
                  const fallbackRes = await syncCheapSharkFromBrowser({
                    feedId: targetFeed.id,
                    url: targetFeed.url,
                    ignoreCooldown: true,
                  });
                  await loadControlData();
                  if (fallbackRes.ok) {
                    setSyncTick((n) => n + 1);
                    notify(
                      `OK via browser CORS fallback — ${fallbackRes.parsed} deals (+${fallbackRes.added} new)`,
                      'success',
                    );
                    return;
                  }
                  notify(
                    `Server 403 & browser fallback failed: ${fallbackRes.error ?? res.error ?? 'Failed'}`,
                    'error',
                  );
                  return;
                }
                await loadControlData();
                notify(
                  res.ok ? `OK — ${res.itemCount} items parsed` : `Error: ${res.error ?? 'Failed'}`,
                  res.ok ? 'success' : 'error',
                );
              }}
              onAddWatchRule={async (data) => {
                try {
                  await createWatchRule(data);
                  await loadControlData();
                  setSyncTick((n) => n + 1);
                  notify(`Added watch rule: ${data.keyword}`, 'success');
                } catch (err) {
                  notify(err instanceof Error ? err.message : 'Could not add watch rule', 'error');
                }
              }}
              onDeleteWatchRule={(id) =>
                void deleteWatchRule(id)
                  .then(() => {
                    setSyncTick((n) => n + 1);
                    return loadControlData();
                  })
                  .catch(() => notify('Could not delete rule', 'error'))
              }
              onLoadSeed={() => void handleLoadSeed()}
              onImported={() => {
                void loadControlData();
                setSyncTick((n) => n + 1);
              }}
              onNotify={notify}
            />
          )}
        </main>
      </div>

      <BottomNav activeTab={activeTab} onChangeTab={setActiveTab} expiringSoonCount={expiringSoonCount} />

      {showScrollTop && (
        <button
          type="button"
          onClick={scrollToTop}
          aria-label="Scroll back to top"
          className="fixed right-4 z-[35] bottom-[calc(5rem+env(safe-area-inset-bottom,0px))] md:bottom-6 md:right-6 inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-full border shadow-md"
          style={{ backgroundColor: 'var(--bg-elevated)', borderColor: 'var(--border-strong)', color: 'var(--text-primary)' }}
        >
          <ArrowUp className="h-4 w-4" aria-hidden="true" />
        </button>
      )}

      <FilterDrawer
        open={filterOpen}
        hideTraps={settings.hideTraps}
        qualityMode={settings.qualityMode}
        minScore={settings.minScore}
        minCommunityThumbs={settings.minCommunityThumbs}
        savedOnly={savedOnly}
        includeDismissed={includeDismissed}
        onClose={() => setFilterOpen(false)}
        onToggleTrap={toggleTrap}
        onChangeQualityMode={(mode) =>
          void updateSettings({
            qualityMode: mode,
            minScore: (mode === 'STRICT' || mode === 'WOW') && settings.minScore === 0 ? 6.0 : settings.minScore,
          })
        }
        onChangeMinScore={(score) => void updateSettings({ minScore: score })}
        onChangeMinCommunityThumbs={(thumbs) => void updateSettings({ minCommunityThumbs: thumbs })}
        onToggleSavedOnly={() => setSavedOnly((v) => !v)}
        onToggleIncludeDismissed={() => setIncludeDismissed((v) => !v)}
        onReset={() => {
          setSavedOnly(false);
          setIncludeDismissed(false);
          void updateSettings({
            hideTraps: { ...DEFAULT_HIDE_TRAPS },
            qualityMode: DEFAULT_APP_SETTINGS.qualityMode,
            minScore: DEFAULT_APP_SETTINGS.minScore,
            minCommunityThumbs: DEFAULT_APP_SETTINGS.minCommunityThumbs,
          });
        }}
      />

      <TrialSheet
        open={trialSheetOpen}
        prefillDeal={trialPrefill}
        editingTrial={editingTrial}
        onClose={() => setTrialSheetOpen(false)}
        onSubmit={handleSaveTrial}
      />

      <Toast toast={toast} />
    </div>
  );
}
