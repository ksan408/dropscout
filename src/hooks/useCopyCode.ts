import { useCallback, useEffect, useRef, useState } from 'react';

function legacyCopySync(text: string): boolean {
  try {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.setAttribute('readonly', '');
    ta.style.position = 'fixed';
    ta.style.top = '-9999px';
    ta.style.left = '-9999px';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.focus();
    ta.select();
    ta.setSelectionRange(0, text.length);
    const ok = document.execCommand('copy');
    document.body.removeChild(ta);
    return ok;
  } catch {
    return false;
  }
}

export function useCopyCode(onNotify: (text: string, tone?: 'success' | 'info' | 'error') => void) {
  const [copiedCode, setCopiedCode] = useState<string | null>(null);
  const timerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (timerRef.current !== null) window.clearTimeout(timerRef.current);
    };
  }, []);

  const copyCode = useCallback(
    (code: string, label?: string) => {
      if (!code) return false;
      // Trigger synchronous execCommand fallback immediately for plain-HTTP mobile Safari & headless contexts
      let ok = false;
      if (typeof navigator !== 'undefined' && navigator.clipboard && window.isSecureContext) {
        void navigator.clipboard.writeText(code).catch(() => {
          legacyCopySync(code);
        });
        ok = true;
      } else {
        ok = legacyCopySync(code);
      }

      if (ok) {
        setCopiedCode(code);
        onNotify(label ?? `Copied ${code}`, 'success');
        if (timerRef.current !== null) window.clearTimeout(timerRef.current);
        timerRef.current = window.setTimeout(() => setCopiedCode(null), 1800);
      } else {
        onNotify(`Copy manually: ${code}`, 'info');
      }
      return ok;
    },
    [onNotify],
  );

  return { copiedCode, copyCode };
}
