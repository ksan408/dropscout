import { Check, Copy } from 'lucide-react';

interface PromoCodeButtonProps {
  code: string;
  confidence?: 'HIGH' | 'MED' | 'NONE';
  copiedCode: string | null;
  onCopy: (code: string) => void;
  size?: 'sm' | 'lg';
}

export function PromoCodeButton({
  code,
  confidence = 'HIGH',
  copiedCode,
  onCopy,
  size = 'sm',
}: PromoCodeButtonProps) {
  const isCopied = copiedCode === code;
  return (
    <button
      type="button"
      onClick={(e) => {
        e.stopPropagation();
        onCopy(code);
      }}
      aria-label={`Copy promo code ${code}`}
      className={`group flex w-full items-center justify-between gap-3 rounded-lg border border-dashed transition-colors min-h-[44px] ${
        size === 'lg' ? 'px-4 py-3' : 'px-3 py-2'
      }`}
      style={{
        backgroundColor: 'var(--bg-elevated)',
        borderColor: isCopied ? 'var(--lane-freebie)' : 'var(--border-strong)',
      }}
    >
      <div className="flex min-w-0 items-center gap-2">
        <span
          className={`truncate font-mono font-semibold tracking-wider ${
            size === 'lg' ? 'text-base' : 'text-sm'
          }`}
          style={{ color: 'var(--text-primary)' }}
        >
          {code}
        </span>
        {confidence === 'MED' && (
          <span
            className="rounded px-1.5 py-0.5 text-[10px] font-medium uppercase"
            style={{ backgroundColor: 'var(--lane-coupon-bg)', color: 'var(--lane-coupon-text)' }}
          >
            Check
          </span>
        )}
      </div>
      <span
        className="inline-flex shrink-0 items-center gap-1.5 rounded px-2 py-1 text-xs font-semibold uppercase tracking-wide"
        style={{
          color: isCopied ? 'var(--lane-freebie-text)' : 'var(--text-secondary)',
          backgroundColor: isCopied ? 'var(--lane-freebie-bg)' : 'transparent',
        }}
      >
        {isCopied ? <Check className="h-3.5 w-3.5" aria-hidden="true" /> : <Copy className="h-3.5 w-3.5" aria-hidden="true" />}
        <span>{isCopied ? 'Copied' : 'Copy'}</span>
      </span>
    </button>
  );
}
