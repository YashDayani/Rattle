import 'fake-indexeddb/auto';
import { createTranscriptRepository } from '../lib/repository.js';
import { HistorySync } from '../lib/sync.js';
import { describe, expect, it, vi } from 'vitest';
import type { BridgeParams, BridgeResult, HistorySyncRecord, TranscriptRecord } from '@extension/shared';

/** A stand-in for Rattle for Mac's history: records by id, tombstones, and a change stamp per change. */
class FakeMac {
  records = new Map<string, HistorySyncRecord & { rev: number }>();
  deleted = new Map<string, { id: string; at: number; rev: number }>();
  rev = 0;
  pushes = 0;

  dictate(id: string, createdAt: number): void {
    this.records.set(id, {
      id,
      createdAt,
      updatedAt: createdAt,
      rawText: 'raw',
      finalText: `mac ${id}`,
      durationMs: 1_000,
      language: null,
      origin: null,
      pinned: false,
      source: 'mac',
      app: 'Notes',
      rev: ++this.rev,
    });
  }

  remove(id: string): void {
    this.records.delete(id);
    this.deleted.set(id, { id, at: 1, rev: ++this.rev });
  }

  reset(): void {
    this.records.clear();
    this.deleted.clear();
    this.rev = 0;
  }

  request = async <K extends 'history.push' | 'history.pull'>(
    type: K,
    params: BridgeParams<K>,
  ): Promise<BridgeResult<K>> => {
    if (type === 'history.push') {
      this.pushes += 1;
      const { records, deleted } = params as BridgeParams<'history.push'>;
      for (const gone of deleted) {
        this.records.delete(gone.id);
        if (!this.deleted.has(gone.id)) this.deleted.set(gone.id, { ...gone, rev: ++this.rev });
      }
      for (const record of records) {
        if (this.deleted.has(record.id)) continue;
        const current = this.records.get(record.id);
        if (current && record.updatedAt <= current.updatedAt) continue;
        this.records.set(record.id, { ...record, rev: ++this.rev });
      }
      return { accepted: records.length, deleted: deleted.length, rev: this.rev } as BridgeResult<K>;
    }
    const { since, limit = 300 } = params as BridgeParams<'history.pull'>;
    const changes = [
      ...[...this.records.values()].map(record => ({ rev: record.rev, record })),
      ...[...this.deleted.values()].map(tombstone => ({ rev: tombstone.rev, tombstone })),
    ]
      .filter(change => change.rev > since)
      .sort((left, right) => left.rev - right.rev);
    const page = changes.slice(0, limit);
    return {
      records: page.flatMap(change => ('record' in change ? [change.record] : [])),
      deleted: page.flatMap(change =>
        'tombstone' in change ? [{ id: change.tombstone.id, at: change.tombstone.at }] : [],
      ),
      next: page.at(-1)?.rev ?? since,
      more: changes.length > page.length,
      rev: this.rev,
    } as BridgeResult<K>;
  };
}

const chromeRecord = (id: string, createdAt: number): TranscriptRecord => ({
  id,
  createdAt,
  rawText: 'raw',
  finalText: `chrome ${id}`,
  model: 'whisper-large-v3',
  durationMs: 1_000,
  wordCount: 2,
  language: 'en',
  origin: 'mail.google.com',
  insertedOk: true,
  pinned: false,
});

const setup = (connected = { value: true }) => {
  const mac = new FakeMac();
  const repository = createTranscriptRepository(`hs-${crypto.randomUUID()}`);
  const onChanged = vi.fn();
  const sync = new HistorySync({ repository, request: mac.request, isConnected: () => connected.value, onChanged });
  return { mac, repository, sync, onChanged, connected };
};

describe('HistorySync', () => {
  it('keeps dictation made while the app was closed and sends it once the link is up', async () => {
    const { mac, repository, sync, connected } = setup({ value: false });
    await repository.add(chromeRecord('01A', 100));
    await sync.run();
    expect(mac.records.size).toBe(0);

    connected.value = true;
    await sync.connected();
    expect([...mac.records.keys()]).toEqual(['01A']);
    expect(await repository.pendingChanges()).toEqual({ records: [], deleted: [] });
  });

  it('brings the app’s dictation in and tells pages to reload', async () => {
    const { mac, repository, sync, onChanged } = setup();
    mac.dictate('MAC-1', 200);
    await sync.run();
    expect((await repository.all()).map(record => record.id)).toEqual(['MAC-1']);
    expect(onChanged).toHaveBeenCalledTimes(1);
  });

  it('never duplicates anything across repeated and overlapping syncs', async () => {
    const { mac, repository, sync } = setup();
    await repository.add(chromeRecord('01A', 100));
    mac.dictate('MAC-1', 200);
    await Promise.all([sync.run(), sync.run(), sync.run()]);
    await sync.run();

    expect((await repository.all()).map(record => record.id).sort()).toEqual(['01A', 'MAC-1']);
    expect([...mac.records.keys()].sort()).toEqual(['01A', 'MAC-1']);
  });

  it('pages through a large history', async () => {
    const { mac, repository, sync } = setup();
    for (let index = 0; index < 650; index += 1) mac.dictate(`MAC-${index}`, index + 1);
    await sync.run();
    expect(await repository.all()).toHaveLength(650);
  });

  it('carries deletes both ways', async () => {
    const { mac, repository, sync } = setup();
    mac.dictate('MAC-1', 200);
    mac.dictate('MAC-2', 210);
    await sync.run();

    mac.remove('MAC-1');
    await repository.delete('MAC-2');
    await sync.run();

    expect(await repository.all()).toEqual([]);
    expect(mac.records.size).toBe(0);
  });

  it('carries a pin made in the browser to the app', async () => {
    const { mac, repository, sync } = setup();
    mac.dictate('MAC-1', 200);
    await sync.run();
    await new Promise(resolve => setTimeout(resolve, 2));
    await repository.setPinned('MAC-1', true);
    await sync.run();
    expect(mac.records.get('MAC-1')?.pinned).toBe(true);
  });

  it('sends everything again when the app’s history was reset', async () => {
    const { mac, repository, sync } = setup();
    await repository.add(chromeRecord('01A', 100));
    mac.dictate('MAC-1', 200);
    await sync.run();

    mac.reset();
    mac.dictate('MAC-9', 300);
    await sync.run();

    expect([...mac.records.keys()].sort()).toEqual(['01A', 'MAC-1', 'MAC-9']);
    expect((await repository.all()).map(record => record.id).sort()).toEqual(['01A', 'MAC-1', 'MAC-9']);
  });

  it('stops quietly against an app without history sync and keeps changes pending', async () => {
    const { repository } = setup();
    const request = vi
      .fn()
      .mockRejectedValue(Object.assign(new Error('Unknown request history.push.'), { code: 'unknown_type' }));
    const sync = new HistorySync({ repository, request, isConnected: () => true, onChanged: vi.fn() });
    await repository.add(chromeRecord('01A', 100));

    await sync.run();
    await sync.run();
    expect(request).toHaveBeenCalledTimes(1);
    expect((await repository.pendingChanges()).records).toHaveLength(1);

    await sync.connected();
    expect(request).toHaveBeenCalledTimes(2);
  });
});
