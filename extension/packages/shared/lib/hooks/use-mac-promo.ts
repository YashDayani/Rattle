import { MAC_PROMO_STORAGE_KEY, macPromoState, readMacPromo, updateMacPromo } from '../mac-promo.js';
import { useCallback, useEffect, useState } from 'react';
import type { MacStatus } from '../bridge-protocol.js';
import type { MacPromoFlags, MacPromoState } from '../mac-promo.js';

/** Which Rattle for Mac banner to show, kept in step with storage across extension pages. */
const useMacPromo = (status: MacStatus | null): { state: MacPromoState; dismiss: () => void } => {
  const [flags, setFlags] = useState<MacPromoFlags | null>(null);

  useEffect(() => {
    void readMacPromo()
      .then(setFlags)
      .catch(() => setFlags({ linkedOnce: false, dismissed: false }));
    const onChanged = globalThis.chrome?.storage?.onChanged;
    if (!onChanged) return;
    const listener = (changes: Record<string, chrome.storage.StorageChange>, area: string) => {
      if (area === 'local' && MAC_PROMO_STORAGE_KEY in changes) void readMacPromo().then(setFlags);
    };
    onChanged.addListener(listener);
    return () => onChanged.removeListener(listener);
  }, []);

  const dismiss = useCallback(() => {
    setFlags(current => (current ? { ...current, dismissed: true } : current));
    void updateMacPromo({ dismissed: true });
  }, []);

  return { state: macPromoState(flags, status), dismiss };
};

export { useMacPromo };
