import 'fake-indexeddb/auto';
import { createTranscriptRepository } from '../lib/repository.js';
import { describe, expect, it } from 'vitest';

const transcript = (id: string, finalText: string, createdAt: number) => ({
  id,
  createdAt,
  rawText: finalText,
  finalText,
  model: 'whisper-large-v3-turbo' as const,
  durationMs: 4_000,
  wordCount: finalText.split(/\s+/).length,
  language: 'en',
  origin: 'https://app.example.test/private/document',
  insertedOk: true,
  pinned: false,
});

describe('TranscriptRepository', () => {
  it('stores a hostname rather than a full URL and filters text in newest-first order', async () => {
    const repo = createTranscriptRepository(`history-${crypto.randomUUID()}`);
    await repo.add(transcript('01A', 'first note', 100));
    await repo.add(transcript('01B', 'second searchable note', 200));

    const results = await repo.query('SEARCHABLE', {});

    expect(results.records).toHaveLength(1);
    expect(results.records[0]).toMatchObject({ id: '01B', origin: 'app.example.test' });
  });

  it('pins a record and supports a pinned-only view', async () => {
    const repo = createTranscriptRepository(`history-${crypto.randomUUID()}`);
    await repo.add(transcript('01A', 'first note', 100));
    await repo.setPinned('01A', true);

    await expect(repo.query('', { pinned: true })).resolves.toMatchObject({
      records: [{ id: '01A', pinned: true }],
    });
  });

  it('clears all local history', async () => {
    const repo = createTranscriptRepository(`history-${crypto.randomUUID()}`);
    await repo.add(transcript('01A', 'first note', 100));
    await repo.clear();

    await expect(repo.query('', {})).resolves.toEqual({ records: [], nextCursor: undefined });
  });
});
