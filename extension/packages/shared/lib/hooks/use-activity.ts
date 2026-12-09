import { mergeActivity } from '../activity.js';
import { macRequest, sendMessage } from '../messages.js';
import { useCallback, useEffect, useMemo, useState } from 'react';
import type { ActivityItem } from '../activity.js';
import type { ActivityEntry } from '../bridge-protocol.js';

type ActivityHook = {
  items: ActivityItem[];
  loading: boolean;
  /** Set when the app could not be asked; the extension's own rows still show. */
  macError: string | null;
  refresh: () => Promise<void>;
};

const isAdded = (message: unknown): message is { t: 'ACTIVITY_ADDED'; item: ActivityItem } =>
  typeof message === 'object' &&
  message !== null &&
  (message as { t?: unknown }).t === 'ACTIVITY_ADDED' &&
  typeof (message as { item?: unknown }).item === 'object';

/**
 * One live timeline of what Rattle did: the app's entries (`activity.list` on
 * open, then `activity` events) merged with the extension's own log.
 */
const useActivity = (linked: boolean): ActivityHook => {
  const [mac, setMac] = useState<ActivityEntry[]>([]);
  const [chromeLog, setChromeLog] = useState<ActivityEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [macError, setMacError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    setLoading(true);
    try {
      const [own, fromMac] = await Promise.all([
        sendMessage({ t: 'ACTIVITY_GET' }).catch(() => [] as ActivityEntry[]),
        linked ? macRequest('activity.list', { limit: 200 }) : Promise.resolve(null),
      ]);
      setChromeLog(Array.isArray(own) ? own : []);
      if (fromMac?.ok) {
        setMac(fromMac.result.entries ?? []);
        setMacError(null);
      } else if (fromMac) {
        setMacError(fromMac.error);
      }
    } finally {
      setLoading(false);
    }
  }, [linked]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  useEffect(() => {
    const listener = (message: unknown) => {
      if (!isAdded(message)) return;
      const { source, ...entry } = message.item;
      if (source === 'mac') setMac(current => [entry, ...current.filter(item => item.id !== entry.id)]);
      else setChromeLog(current => [entry, ...current.filter(item => item.id !== entry.id)]);
    };
    chrome.runtime.onMessage.addListener(listener);
    return () => chrome.runtime.onMessage.removeListener(listener);
  }, []);

  const items = useMemo(() => mergeActivity(mac, chromeLog), [mac, chromeLog]);
  return { items, loading, macError, refresh };
};

export { useActivity };
export type { ActivityHook };
