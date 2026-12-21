import { useState } from 'react';
import { ChevronDown, ChevronUp, Plus, RotateCcw, Shield, Trash2 } from 'lucide-react';
import {
  DEFAULT_JUNK_BLOCKLIST,
  DEFAULT_TRINKET_BLOCKLIST,
  type AppSettings,
  type QualityMode,
} from '../lib/types.js';

interface WatchQualitySectionProps {
  settings: AppSettings;
  onUpdateSettings: (patch: Partial<AppSettings>) => Promise<void>;
}

export function WatchQualitySection({ settings, onUpdateSettings }: WatchQualitySectionProps) {
  const [expanded, setExpanded] = useState(false);
  const [junkDraft, setJunkDraft] = useState('');
  const [trinketDraft, setTrinketDraft] = useState('');

  const addTerm = (listKey: 'junkBlocklist' | 'trinketBlocklist', raw: string) => {
    const term = raw.trim().toLowerCase();
    if (!term) return;
    const current = settings[listKey] ?? [];
    if (current.some((t) => t.toLowerCase() === term)) return;
    void onUpdateSettings({ [listKey]: [...current, term] });
    if (listKey === 'junkBlocklist') setJunkDraft('');
    else setTrinketDraft('');
  };

  const removeTerm = (listKey: 'junkBlocklist' | 'trinketBlocklist', term: string) => {
    const current = settings[listKey] ?? [];
    void onUpdateSettings({ [listKey]: current.filter((t) => t !== term) });
  };

  const setQualityMode = (mode: QualityMode) => {
    const patch: Partial<AppSettings> = { qualityMode: mode };
    if ((mode === 'STRICT' || mode === 'WOW') && settings.minScore === 0) patch.minScore = 6.0;
    void onUpdateSettings(patch);
  };

  const isStrictLike = settings.qualityMode === 'STRICT' || settings.qualityMode === 'WOW';

  return (
    <section
      className="rounded-xl border p-4 space-y-4"
      style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-subtle)' }}
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="flex items-center gap-1.5 text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>
            <Shield className="h-4 w-4" style={{ color: 'var(--lane-freebie-text)' }} aria-hidden="true" />
            <span>Quality Gate &amp; Anti-Junk</span>
          </h2>
          <p className="text-xs mt-0.5" style={{ color: 'var(--text-muted)' }}>
            Strict drops filler, roundups, banners, and shipping-only codes; Wow Only requires high community thumbs, true $0 freebies, genuine B1G1/credit bundles, or ≥45% verified off.
          </p>
        </div>

        <div className="inline-flex rounded-lg border p-0.5" style={{ backgroundColor: 'var(--bg-canvas)', borderColor: 'var(--border-subtle)' }}>
          {(
            [
              ['WOW', 'Wow Only'],
              ['STRICT', 'Strict'],
              ['ALL', 'All Deals'],
            ] as const
          ).map(([mode, label]) => {
            const active = settings.qualityMode === mode;
            const activeBg =
              mode === 'WOW'
                ? 'var(--lane-coupon-bg)'
                : mode === 'STRICT'
                  ? 'var(--lane-freebie-bg)'
                  : 'var(--bg-elevated)';
            const activeText =
              mode === 'WOW'
                ? 'var(--lane-coupon-text)'
                : mode === 'STRICT'
                  ? 'var(--lane-freebie-text)'
                  : 'var(--text-primary)';
            return (
              <button
                key={mode}
                type="button"
                id={`quality-mode-${mode.toLowerCase()}`}
                onClick={() => setQualityMode(mode)}
                className="min-h-[38px] rounded-md px-3 text-xs font-semibold transition-colors whitespace-nowrap"
                style={{
                  backgroundColor: active ? activeBg : 'transparent',
                  color: active ? activeText : 'var(--text-secondary)',
                }}
              >
                {label}
              </button>
            );
          })}
        </div>
      </div>

      {/* Min score slider + Min community thumbs + GamerPower extras toggle */}
      <div className="grid gap-3 sm:grid-cols-3">
        <label
          className="flex flex-col gap-2 rounded-lg border p-3"
          style={{ backgroundColor: 'var(--bg-canvas)', borderColor: 'var(--border-subtle)' }}
        >
          <div className="flex items-center justify-between text-xs">
            <span className="font-medium" style={{ color: 'var(--text-primary)' }}>
              Minimum Score
            </span>
            <span className="font-mono font-semibold tabular-nums" style={{ color: isStrictLike ? 'var(--lane-freebie-text)' : 'var(--text-secondary)' }}>
              {settings.minScore.toFixed(1)} / 10
            </span>
          </div>
          <input
            type="range"
            min="0"
            max="9"
            step="0.5"
            value={settings.minScore}
            onChange={(e) => void onUpdateSettings({ minScore: Number(e.target.value) })}
            aria-label="Minimum deal score"
            className="w-full accent-[#5F8D6A]"
          />
        </label>

        <label
          className="flex flex-col gap-2 rounded-lg border p-3"
          style={{ backgroundColor: 'var(--bg-canvas)', borderColor: 'var(--border-subtle)' }}
        >
          <div className="flex items-center justify-between text-xs">
            <span className="font-medium" style={{ color: 'var(--text-primary)' }}>
              Min Community Thumbs
            </span>
            <span className="font-mono font-semibold tabular-nums" style={{ color: isStrictLike ? 'var(--lane-freebie-text)' : 'var(--text-secondary)' }}>
              ▲ {settings.minCommunityThumbs}
            </span>
          </div>
          <input
            type="range"
            min="0"
            max="100"
            step="5"
            value={settings.minCommunityThumbs}
            onChange={(e) => void onUpdateSettings({ minCommunityThumbs: Number(e.target.value) })}
            aria-label="Minimum community thumbs"
            className="w-full accent-[#5F8D6A]"
          />
        </label>

        <label
          className="flex min-h-[44px] cursor-pointer items-center justify-between gap-3 rounded-lg border p-3"
          style={{ backgroundColor: 'var(--bg-canvas)', borderColor: 'var(--border-subtle)' }}
        >
          <div className="min-w-0">
            <p className="text-xs font-medium" style={{ color: 'var(--text-primary)' }}>
              Include Game Extras
            </p>
            <p className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
              Allow GamerPower DLC, beta keys &amp; loot boxes.
            </p>
          </div>
          <input
            type="checkbox"
            checked={settings.includeGameExtras}
            onChange={() => void onUpdateSettings({ includeGameExtras: !settings.includeGameExtras })}
            className="h-4 w-4 shrink-0 accent-[#5F8D6A]"
          />
        </label>
      </div>

      {/* Collapsible editable blocklist presets */}
      <div className="border-t pt-3" style={{ borderColor: 'var(--border-subtle)' }}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => setExpanded((v) => !v)}
            className="inline-flex min-h-[40px] items-center gap-1.5 text-xs font-semibold"
            style={{ color: 'var(--text-secondary)' }}
          >
            {expanded ? <ChevronUp className="h-4 w-4" aria-hidden="true" /> : <ChevronDown className="h-4 w-4" aria-hidden="true" />}
            <span>
              Edit Hard Junk Presets ({settings.junkBlocklist.length} filler · {settings.trinketBlocklist.length} gear trinkets)
            </span>
          </button>
          <button
            type="button"
            onClick={() =>
              void onUpdateSettings({
                junkBlocklist: [...DEFAULT_JUNK_BLOCKLIST],
                trinketBlocklist: [...DEFAULT_TRINKET_BLOCKLIST],
              })
            }
            className="inline-flex min-h-[36px] items-center gap-1 rounded-lg border px-2.5 text-[11px] font-medium"
            style={{ backgroundColor: 'var(--bg-elevated)', borderColor: 'var(--border-subtle)', color: 'var(--text-secondary)' }}
          >
            <RotateCcw className="h-3 w-3" aria-hidden="true" />
            <span>Reset Presets</span>
          </button>
        </div>

        {expanded && (
          <div className="mt-3 space-y-4">
            <BlocklistEditor
              title="General Filler Blocklist"
              placeholder="Add junk word (e.g. socks)"
              terms={settings.junkBlocklist}
              draft={junkDraft}
              onDraftChange={setJunkDraft}
              onAdd={() => addTerm('junkBlocklist', junkDraft)}
              onRemove={(term) => removeTerm('junkBlocklist', term)}
            />
            <BlocklistEditor
              title="Gear / gun.deals Trinket Blocklist"
              placeholder="Add trinket word (e.g. keychain)"
              terms={settings.trinketBlocklist}
              draft={trinketDraft}
              onDraftChange={setTrinketDraft}
              onAdd={() => addTerm('trinketBlocklist', trinketDraft)}
              onRemove={(term) => removeTerm('trinketBlocklist', term)}
            />
          </div>
        )}
      </div>
    </section>
  );
}

function BlocklistEditor({
  title,
  placeholder,
  terms,
  draft,
  onDraftChange,
  onAdd,
  onRemove,
}: {
  title: string;
  placeholder: string;
  terms: string[];
  draft: string;
  onDraftChange: (v: string) => void;
  onAdd: () => void;
  onRemove: (term: string) => void;
}) {
  return (
    <div className="space-y-2">
      <p className="text-[11px] font-semibold uppercase tracking-wider" style={{ color: 'var(--text-muted)' }}>
        {title}
      </p>
      <div className="flex flex-wrap gap-1.5">
        {terms.map((term) => (
          <span
            key={term}
            className="inline-flex min-h-[30px] items-center gap-1 rounded-md border px-2 text-[11px]"
            style={{ backgroundColor: 'var(--trap-bg)', borderColor: 'var(--trap-border)', color: 'var(--trap-text)' }}
          >
            <span>{term}</span>
            <button
              type="button"
              onClick={() => onRemove(term)}
              aria-label={`Remove blocklist term ${term}`}
              className="inline-flex h-5 w-5 items-center justify-center rounded hover:opacity-80"
            >
              <Trash2 className="h-3 w-3" aria-hidden="true" />
            </button>
          </span>
        ))}
      </div>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          onAdd();
        }}
        className="flex gap-2"
      >
        <input
          value={draft}
          onChange={(e) => onDraftChange(e.target.value)}
          placeholder={placeholder}
          className="min-h-[40px] flex-1 rounded-lg border px-3 text-xs"
          style={{ backgroundColor: 'var(--bg-canvas)', borderColor: 'var(--border-subtle)', color: 'var(--text-primary)' }}
        />
        <button
          type="submit"
          className="inline-flex min-h-[40px] items-center gap-1 rounded-lg border px-3 text-xs font-semibold"
          style={{ backgroundColor: 'var(--bg-elevated)', borderColor: 'var(--border-strong)', color: 'var(--text-primary)' }}
        >
          <Plus className="h-3.5 w-3.5" aria-hidden="true" />
          <span>Add</span>
        </button>
      </form>
    </div>
  );
}
