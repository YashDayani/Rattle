import { ACTIVITY_LOG_LIMIT, appendActivity, isActivityEntry } from '@extension/shared';
import type { LocalStorageArea } from './api-key-storage.js';
import type { ActivityEntry } from '@extension/shared';

interface ActivityStorage {
  /** Newest first. */
  list(): Promise<ActivityEntry[]>;
  /** Adds one entry and trims the log to the cap; returns the stored log. */
  add(entry: ActivityEntry): Promise<ActivityEntry[]>;
  clear(): Promise<void>;
}

const ACTIVITY_STORAGE_KEY = 'rattle.activity';

const getChromeLocalStorage = (): LocalStorageArea => {
  const area = globalThis.chrome?.storage?.local;
  if (!area) throw new Error('Chrome local storage is unavailable in this context.');
  return area;
};

/**
 * The extension's own activity log: what it did for the user in Chrome (linking,
 * browser dictation, context handed to the app, meeting prompts, menu actions).
 * The app keeps its own; the side panel shows both. Writes are serialised so two
 * quick events never drop each other in a read-modify-write race.
 */
const createActivityStorage = (
  area: LocalStorageArea = getChromeLocalStorage(),
  limit = ACTIVITY_LOG_LIMIT,
): ActivityStorage => {
  let queue: Promise<unknown> = Promise.resolve();

  const read = async (): Promise<ActivityEntry[]> => {
    const raw = (await area.get(ACTIVITY_STORAGE_KEY))[ACTIVITY_STORAGE_KEY];
    return Array.isArray(raw) ? raw.filter(isActivityEntry) : [];
  };

  const serial = <T>(task: () => Promise<T>): Promise<T> => {
    const next = queue.then(task, task);
    queue = next.catch(() => undefined);
    return next;
  };

  return {
    list: read,
    add: entry =>
      serial(async () => {
        const next = appendActivity(await read(), entry, limit);
        await area.set({ [ACTIVITY_STORAGE_KEY]: next });
        return next;
      }),
    clear: () => serial(() => area.set({ [ACTIVITY_STORAGE_KEY]: [] })),
  };
};

export { ACTIVITY_STORAGE_KEY, createActivityStorage };
export type { ActivityStorage };
