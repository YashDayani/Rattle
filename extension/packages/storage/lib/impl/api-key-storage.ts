import type { ApiKeyState } from '@extension/shared';

interface LocalStorageArea {
  get(keys: string | string[]): Promise<Record<string, unknown>>;
  set(values: Record<string, unknown>): Promise<void>;
}

interface ApiKeyStorage {
  get(): Promise<ApiKeyState>;
  set(key: string, metadata?: Partial<Omit<ApiKeyState, 'key'>>): Promise<void>;
  clear(): Promise<void>;
}

const API_KEY_STORAGE_KEY = 'rattle.apiKey';

const unsetKeyState: ApiKeyState = {
  key: null,
  lastValidatedAt: null,
  status: 'unset',
};

const getChromeLocalStorage = (): LocalStorageArea => {
  const area = globalThis.chrome?.storage?.local;
  if (!area) throw new Error('Chrome local storage is unavailable in this context.');
  return area;
};

/**
 * The API key intentionally lives in chrome.storage.local, never storage.sync.
 * Sync replicates plaintext secrets to every signed-in browser profile.
 */
export const createApiKeyStorage = (area: LocalStorageArea = getChromeLocalStorage()): ApiKeyStorage => ({
  async get() {
    const stored = (await area.get(API_KEY_STORAGE_KEY))[API_KEY_STORAGE_KEY];
    if (!stored || typeof stored !== 'object') return { ...unsetKeyState };

    const candidate = stored as Partial<ApiKeyState>;
    return {
      key: typeof candidate.key === 'string' && candidate.key.trim() ? candidate.key.trim() : null,
      lastValidatedAt: typeof candidate.lastValidatedAt === 'number' ? candidate.lastValidatedAt : null,
      status:
        candidate.status === 'valid' || candidate.status === 'invalid' || candidate.status === 'unchecked'
          ? candidate.status
          : candidate.key
            ? 'unchecked'
            : 'unset',
    };
  },

  async set(key, metadata = {}) {
    const normalizedKey = key.trim();
    if (!normalizedKey) return this.clear();

    await area.set({
      [API_KEY_STORAGE_KEY]: {
        key: normalizedKey,
        lastValidatedAt: metadata.lastValidatedAt ?? null,
        status: metadata.status ?? 'unchecked',
      } satisfies ApiKeyState,
    });
  },

  async clear() {
    await area.set({ [API_KEY_STORAGE_KEY]: { ...unsetKeyState } });
  },
});

export const getApiKeyStorage = (): ApiKeyStorage => createApiKeyStorage();

export type { ApiKeyStorage, LocalStorageArea };
