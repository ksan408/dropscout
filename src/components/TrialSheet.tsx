import { useEffect, useState } from 'react';
import { X } from 'lucide-react';
import type { DealWithSources, TrackedTrial, TrialKind } from '../lib/types.js';

interface TrialSheetProps {
  open: boolean;
  prefillDeal: DealWithSources | null;
  editingTrial: TrackedTrial | null;
  onClose: () => void;
  onSubmit: (data: {
    id?: string;
    dealId?: string | null;
    title: string;
    merchant: string;
    kind: TrialKind;
    startedAt: string;
    cancelByAt: string;
    renewalCost: number | null;
    notes: string;
  }) => Promise<void>;
}

function toDateInput(iso: string): string {
  const d = new Date(iso);
  if (!Number.isFinite(d.getTime())) return new Date().toISOString().slice(0, 10);
  return d.toISOString().slice(0, 10);
}

export function TrialSheet({ open, prefillDeal, editingTrial, onClose, onSubmit }: TrialSheetProps) {
  const [title, setTitle] = useState('');
  const [merchant, setMerchant] = useState('');
  const [kind, setKind] = useState<TrialKind>('TRIAL');
  const [startedAt, setStartedAt] = useState(() => toDateInput(new Date().toISOString()));
  const [cancelByAt, setCancelByAt] = useState(() => toDateInput(new Date(Date.now() + 30 * 86_400_000).toISOString()));
  const [renewalCost, setRenewalCost] = useState('');
  const [notes, setNotes] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    if (editingTrial) {
      setTitle(editingTrial.title);
      setMerchant(editingTrial.merchant);
      setKind(editingTrial.kind);
      setStartedAt(toDateInput(editingTrial.startedAt));
      setCancelByAt(toDateInput(editingTrial.cancelByAt));
      setRenewalCost(editingTrial.renewalCost !== null ? String(editingTrial.renewalCost) : '');
      setNotes(editingTrial.notes);
    } else if (prefillDeal) {
      setTitle(prefillDeal.cleanTitle);
      setMerchant(prefillDeal.merchant);
      setKind(prefillDeal.lane === 'TRIAL' ? 'TRIAL' : 'CREDIT_PROMO');
      setStartedAt(toDateInput(new Date().toISOString()));
      setCancelByAt(toDateInput(new Date(Date.now() + 30 * 86_400_000).toISOString()));
      setRenewalCost(prefillDeal.origPrice !== null ? String(prefillDeal.origPrice) : '');
      setNotes(prefillDeal.promoCode ? `Promo code: ${prefillDeal.promoCode}` : '');
    } else {
      setTitle('');
      setMerchant('');
      setKind('TRIAL');
      setStartedAt(toDateInput(new Date().toISOString()));
      setCancelByAt(toDateInput(new Date(Date.now() + 30 * 86_400_000).toISOString()));
      setRenewalCost('');
      setNotes('');
    }
  }, [open, prefillDeal, editingTrial]);

  useEffect(() => {
    if (!open) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.body.style.overflow = prev;
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [open, onClose]);

  if (!open) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim() || !merchant.trim()) return;
    setSaving(true);
    try {
      const parsedCost = renewalCost.trim() === '' ? null : Number(renewalCost);
      await onSubmit({
        id: editingTrial?.id,
        dealId: editingTrial?.dealId ?? prefillDeal?.id ?? null,
        title: title.trim(),
        merchant: merchant.trim(),
        kind,
        startedAt: new Date(`${startedAt}T12:00:00Z`).toISOString(),
        cancelByAt: new Date(`${cancelByAt}T12:00:00Z`).toISOString(),
        renewalCost: parsedCost !== null && Number.isFinite(parsedCost) && parsedCost >= 0 ? parsedCost : null,
        notes: notes.trim(),
      });
      onClose();
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-40 flex items-end justify-center md:items-center" role="dialog" aria-modal="true" aria-label="Track trial deadline">
      <div className="fixed inset-0 bg-black/60" onClick={onClose} aria-hidden="true" />
      <form
        onSubmit={handleSubmit}
        className="relative z-50 w-full max-w-md rounded-t-2xl border p-5 pb-[calc(1.25rem+env(safe-area-inset-bottom,0px))] md:rounded-2xl sheet-shadow space-y-3"
        style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-strong)' }}
      >
        <div className="flex items-center justify-between">
          <h2 className="text-base font-semibold" style={{ color: 'var(--text-primary)' }}>
            {editingTrial ? 'Edit Tracked Trial' : 'Track Trial / Credit Deadline'}
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close trial sheet"
            className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-lg border"
            style={{ backgroundColor: 'var(--bg-elevated)', borderColor: 'var(--border-subtle)', color: 'var(--text-primary)' }}
          >
            <X className="h-5 w-5" aria-hidden="true" />
          </button>
        </div>

        <label className="block space-y-1 text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>
          <span>Merchant</span>
          <input
            required
            value={merchant}
            onChange={(e) => setMerchant(e.target.value)}
            placeholder="Paramount+"
            className="min-h-[44px] w-full rounded-lg border px-3 text-sm"
            style={{ backgroundColor: 'var(--bg-canvas)', borderColor: 'var(--border-subtle)', color: 'var(--text-primary)' }}
          />
        </label>

        <label className="block space-y-1 text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>
          <span>Title</span>
          <input
            required
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="30-Day Free Trial"
            className="min-h-[44px] w-full rounded-lg border px-3 text-sm"
            style={{ backgroundColor: 'var(--bg-canvas)', borderColor: 'var(--border-subtle)', color: 'var(--text-primary)' }}
          />
        </label>

        <div className="grid grid-cols-2 gap-3">
          <label className="block space-y-1 text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>
            <span>Kind</span>
            <select
              value={kind}
              onChange={(e) => setKind(e.target.value as TrialKind)}
              className="min-h-[44px] w-full rounded-lg border px-3 text-sm"
              style={{ backgroundColor: 'var(--bg-canvas)', borderColor: 'var(--border-subtle)', color: 'var(--text-primary)' }}
            >
              <option value="TRIAL">Free Trial</option>
              <option value="CREDIT_PROMO">Credit Promo</option>
              <option value="REBATE">Mail-In Rebate</option>
            </select>
          </label>
          <label className="block space-y-1 text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>
            <span>Renewal Cost ($)</span>
            <input
              type="number"
              step="0.01"
              min="0"
              value={renewalCost}
              onChange={(e) => setRenewalCost(e.target.value)}
              placeholder="12.99"
              className="min-h-[44px] w-full rounded-lg border px-3 text-sm tabular-nums"
              style={{ backgroundColor: 'var(--bg-canvas)', borderColor: 'var(--border-subtle)', color: 'var(--text-primary)' }}
            />
          </label>
        </div>

        <div className="grid grid-cols-2 gap-3">
          <label className="block space-y-1 text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>
            <span>Started</span>
            <input
              type="date"
              required
              value={startedAt}
              onChange={(e) => setStartedAt(e.target.value)}
              className="min-h-[44px] w-full rounded-lg border px-3 text-sm tabular-nums"
              style={{ backgroundColor: 'var(--bg-canvas)', borderColor: 'var(--border-subtle)', color: 'var(--text-primary)' }}
            />
          </label>
          <label className="block space-y-1 text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>
            <span>Cancel By</span>
            <input
              type="date"
              required
              value={cancelByAt}
              onChange={(e) => setCancelByAt(e.target.value)}
              className="min-h-[44px] w-full rounded-lg border px-3 text-sm tabular-nums"
              style={{ backgroundColor: 'var(--bg-canvas)', borderColor: 'var(--border-subtle)', color: 'var(--text-primary)' }}
            />
          </label>
        </div>

        <label className="block space-y-1 text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>
          <span>Notes</span>
          <textarea
            rows={2}
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="Where to cancel, confirmation code..."
            className="w-full rounded-lg border px-3 py-2 text-sm"
            style={{ backgroundColor: 'var(--bg-canvas)', borderColor: 'var(--border-subtle)', color: 'var(--text-primary)' }}
          />
        </label>

        <div className="flex gap-2 pt-2">
          <button
            type="button"
            onClick={onClose}
            className="min-h-[44px] rounded-lg border px-4 text-sm font-medium"
            style={{ backgroundColor: 'var(--bg-elevated)', borderColor: 'var(--border-subtle)', color: 'var(--text-secondary)' }}
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={saving}
            className="min-h-[44px] flex-1 rounded-lg border px-4 text-sm font-semibold disabled:opacity-60"
            style={{ backgroundColor: 'var(--lane-trial-bg)', borderColor: 'var(--lane-trial)', color: 'var(--lane-trial-text)' }}
          >
            {saving ? 'Saving…' : editingTrial ? 'Save Changes' : 'Start Tracking'}
          </button>
        </div>
      </form>
    </div>
  );
}
