import { createApiKeyStorage } from '../lib/impl/api-key-storage.js';
import { describe, expect, it } from 'vitest';

const createMemoryStorageArea = () => {
  const values: Record<string, unknown> = {};

  return {
    get: async (keys: string | string[]) => {
      const requested = Array.isArray(keys) ? keys : [keys];
      return Object.fromEntries(requested.flatMap(key => (key in values ? [[key, values[key]]] : [])));
    },
    set: async (next: Record<string, unknown>) => {
      Object.assign(values, next);
    },
  };
};

describe('API key storage', () => {
  it('keeps a validated key locally and clearing it restores the unset state', async () => {
    const apiKeys = createApiKeyStorage(createMemoryStorageArea());

    await apiKeys.set('  gsk_secret  ', { status: 'valid', lastValidatedAt: 1700000000000 });

    await expect(apiKeys.get()).resolves.toEqual({
      key: 'gsk_secret',
      status: 'valid',
      lastValidatedAt: 1700000000000,
    });

    await apiKeys.clear();

    await expect(apiKeys.get()).resolves.toEqual({
      key: null,
      status: 'unset',
      lastValidatedAt: null,
    });
  });
});
