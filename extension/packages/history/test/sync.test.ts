import 'fake-indexeddb/auto';
import { createTranscriptRepository } from '../lib/repository.js';
import { describe, expect, it } from 'vitest';
import type { HistorySyncRecord, TranscriptRecord } from '@extension/shared';

const local = (id: string, createdAt: number): TranscriptRecord => ({
  id,
  createdAt,
  rawText: `raw ${id}`,
  finalText: `text ${id}`,
  model: 'whisper-large-v3-turbo',
  durationMs: 2_000,
  wordCount: 2,
  language: 'en',
  origin: 'mail.google.com',
  insertedOk: true,
  pinned: false,
});

const fromMac = (id: string, createdAt: number, patch: Partial<HistorySyncRecord> = {}): HistorySyncRecord => ({
  id,
  createdAt,
  updatedAt: createdAt,
  rawText: 'raw',
  finalText: `mac ${id}`,
  durationMs: 3_000,
  language: null,
  origin: null,
  pinned: false,
  source: 'mac',
  app: 'Slack',
  ...patch,
});

const freshRepo = () => createTranscriptRepository(`sync-${crypto.randomUUID()}`);

describe('TranscriptRepository sync', () => {
  it('queues local dictation, pins and deletes until the app confirms them', async () => {
    const repo = freshRepo();
    await repo.add(local('01A', 100));
    await repo.add(local('01B', 200));
    await repo.delete('01B');

    const pending = await repo.pendingChanges();
    expect(pending.records.map(record => record.id)).toEqual(['01A']);
    expect(pending.records[0]).toMatchObject({ source: 'chrome', updatedAt: 100, origin: 'mail.google.com' });
    expect(pending.deleted.map(tombstone => tombstone.id)).toEqual(['01B']);

    await repo.markPushed(pending.records, pending.deleted);
    expect(await repo.pendingChanges()).toEqual({ records: [], deleted: [] });

    await repo.setPinned('01A', true);
    expect((await repo.pendingChanges()).records).toMatchObject([{ id: '01A', pinned: true }]);
  });

  it('keeps a record pending when it changed again while a push was in flight', async () => {
    const repo = freshRepo();
    await repo.add(local('01A', 100));
    const sent = await repo.pendingChanges();
    await new Promise(resolve => setTimeout(resolve, 2));
    await repo.setPinned('01A', true);
    await repo.markPushed(sent.records, sent.deleted);
    expect((await repo.pendingChanges()).records).toHaveLength(1);
  });

  it('never duplicates a record the app sends more than once', async () => {
    const repo = freshRepo();
    await repo.add(local('01A', 100));
    const echo = (await repo.pendingChanges()).records[0];

    expect(await repo.applyRemote([fromMac('MAC-1', 300)], [])).toBe(1);
    expect(await repo.applyRemote([fromMac('MAC-1', 300), echo], [])).toBe(0);
    expect(await repo.all()).toHaveLength(2);
    expect(await repo.get('MAC-1')).toMatchObject({ model: 'mac', source: 'mac', app: 'Slack' });
  });

  it('takes the newer edit and ignores an older one', async () => {
    const repo = freshRepo();
    await repo.applyRemote([fromMac('MAC-1', 300)], []);
    expect(await repo.applyRemote([fromMac('MAC-1', 300, { pinned: true, updatedAt: 400 })], [])).toBe(1);
    expect(await repo.applyRemote([fromMac('MAC-1', 300, { pinned: false, updatedAt: 350 })], [])).toBe(0);
    expect(await repo.get('MAC-1')).toMatchObject({ pinned: true, updatedAt: 400 });
  });

  it('lets a delete on either side win, and never brings a deleted record back', async () => {
    const repo = freshRepo();
    await repo.applyRemote([fromMac('MAC-1', 300), fromMac('MAC-2', 310)], []);

    expect(await repo.applyRemote([], [{ id: 'MAC-1', at: 500 }])).toBe(1);
    expect(await repo.applyRemote([fromMac('MAC-1', 300, { updatedAt: 900 })], [])).toBe(0);

    await repo.delete('MAC-2');
    expect(await repo.applyRemote([fromMac('MAC-2', 310)], [])).toBe(0);
    expect(await repo.all()).toEqual([]);
    expect((await repo.pendingChanges()).deleted.map(tombstone => tombstone.id)).toEqual(['MAC-2']);
  });

  it('turns clear into deletes the app will receive', async () => {
    const repo = freshRepo();
    await repo.add(local('01A', 100));
    await repo.applyRemote([fromMac('MAC-1', 300)], []);
    await repo.clear();
    expect((await repo.pendingChanges()).deleted.map(tombstone => tombstone.id).sort()).toEqual(['01A', 'MAC-1']);
  });

  it('stores only a hostname from the app', async () => {
    const repo = freshRepo();
    await repo.applyRemote([fromMac('MAC-1', 300, { origin: 'https://x.com/private/path' })], []);
    expect(await repo.get('MAC-1')).toMatchObject({ origin: 'x.com' });
  });
});
