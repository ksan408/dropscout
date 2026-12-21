import { useCallback, useEffect, useRef } from 'react';
import type { TabId } from '../lib/types.js';

export function useScrollRestore(activeTab: TabId) {
  const positions = useRef<Record<string, number>>({});
  const prevTab = useRef<TabId>(activeTab);

  useEffect(() => {
    positions.current[prevTab.current] = window.scrollY;
    prevTab.current = activeTab;
    const saved = positions.current[activeTab] ?? 0;
    requestAnimationFrame(() => {
      window.scrollTo({ top: saved, behavior: 'auto' });
    });
  }, [activeTab]);

  const scrollToTop = useCallback(() => {
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, []);

  return { scrollToTop };
}
