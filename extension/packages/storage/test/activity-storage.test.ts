import { createActivityStorage } from '../lib/impl/activity-storage.js';
import { describe, expect, it } from 'vitest';
import type { ActivityEntry } from '@extension/shared';

const makeArea = () => {
  const data: Record<string, unknown> = {};
  return {
    data,
    get: async (key: string | string[]) => ({ [String(key)]: data[String(key)] }),
    set: async (items: Record<string, unknown>) => void Object.assign(data, items),
  };
};

const entry = (id: string, at: number): ActivityEntry => ({ id, at, feature: 'dictation', title: id, ok: true });

describe('activity storage', () => {
  it('stores entries newest first, capped, and survives concurrent writes', async () => {
    const area = makeArea();
    const storage = createActivityStorage(area, 3);

    await Promise.all([1, 2, 3, 4, 5].map(index => storage.add(entry(`e${index}`, index))));

    expect((await storage.list()).map(item => item.id)).toEqual(['e5', 'e4', 'e3']);
  });

  it('ignores malformed stored values and clears', async () => {
    const area = makeArea();
    area.data['rattle.activity'] = [entry('ok', 1), { id: 'bad' }, 'junk'];
    const storage = createActivityStorage(area);

    expect((await storage.list()).map(item => item.id)).toEqual(['ok']);
    await storage.clear();
    expect(await storage.list()).toEqual([]);
  });
});
