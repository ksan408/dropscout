import { useEffect, useState } from 'react';

export function useNetworkStatus() {
  const [isOnline, setIsOnline] = useState(() =>
    typeof navigator !== 'undefined' ? navigator.onLine : true,
  );
  const [apiUnreachable, setApiUnreachable] = useState(false);

  useEffect(() => {
    const handleOnline = () => {
      setIsOnline(true);
      setApiUnreachable(false);
    };
    const handleOffline = () => setIsOnline(false);
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, []);

  return {
    isOffline: !isOnline || apiUnreachable,
    setApiUnreachable,
  };
}
