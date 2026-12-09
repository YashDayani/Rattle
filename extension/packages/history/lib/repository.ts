import { openDB } from 'idb';
import type {
  HistoryFilters,
  HistoryQueryResult,
  HistorySyncRecord,
  HistoryTombstone,
  SttModel,
  TranscriptRecord,
} from '@extension/shared';
import type { DBSchema, IDBPDatabase } from 'idb';

/** A record as stored: `pending` marks a local change not yet sent to Rattle for Mac. */
type StoredTranscript = TranscriptRecord & { pending?: boolean };
type StoredTombstone = HistoryTombstone & { pending?: boolean };

interface RattleHistoryDb extends DBSchema {
  transcripts: {
    key: string;
    value: StoredTranscript;
    // `idb` models index keys separately from record fields. The pinned
    // index is retained for schema completeness; queries use in-memory v1
    // filtering because the panel loads fewer than ~2,000 records.
    indexes: { [indexName: string]: IDBValidKey; createdAt: number; pinned: number; origin: string };
  };
  /** Deleted ids, so a sync never brings a deleted record back. */
  tombstones: { key: string; value: StoredTombstone };
  /** Sync bookkeeping, e.g. the pull cursor. */
  meta: { key: string; value: { key: string; value: number } };
}

const DB_VERSION = 2;
const STT_MODELS: readonly string[] = ['whisper-large-v3', 'whisper-large-v3-turbo'];
const DEFAULT_PAGE_SIZE = 100;
const CROCKFORD_BASE32 = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';

interface TranscriptRepository {
  add(record: TranscriptRecord): Promise<TranscriptRecord>;
  get(id: string): Promise<TranscriptRecord | undefined>;
  query(query: string, filters: HistoryFilters, cursor?: string, limit?: number): Promise<HistoryQueryResult>;
  setPinned(id: string, pinned: boolean): Promise<void>;
  delete(id: string): Promise<void>;
  clear(): Promise<void>;
  all(): Promise<TranscriptRecord[]>;
  /** Local changes Rattle for Mac hasn't confirmed yet. */
  pendingChanges(): Promise<{ records: HistorySyncRecord[]; deleted: HistoryTombstone[] }>;
  /** Clears `pending` on what the app accepted, unless the record changed again meanwhile. */
  markPushed(records: HistorySyncRecord[], deleted: HistoryTombstone[]): Promise<void>;
  /** Merges records and deletes from the app. Resolves to how many local records changed. */
  applyRemote(records: HistorySyncRecord[], deleted: HistoryTombstone[]): Promise<number>;
  /** Marks every record and tombstone to be sent again (the app's history was reset). */
  markAllPending(): Promise<void>;
  getMeta(key: string): Promise<number | undefined>;
  setMeta(key: string, value: number): Promise<void>;
}

const encode = (value: number, length: number): string => {
  let remaining = Math.floor(value);
  let result = '';
  for (let index = 0; index < length; index += 1) {
    result = CROCKFORD_BASE32[remaining % 32] + result;
    remaining = Math.floor(remaining / 32);
  }
  return result;
};

/** A lexicographically sortable ULID suitable for IndexedDB keys. */
const createUlid = (timestamp = Date.now()): string => {
  const bytes = new Uint8Array(16);
  if (globalThis.crypto?.getRandomValues) globalThis.crypto.getRandomValues(bytes);
  else for (let index = 0; index < bytes.length; index += 1) bytes[index] = Math.floor(Math.random() * 256);

  const randomness = Array.from(bytes, byte => CROCKFORD_BASE32[byte % 32]).join('');
  return `${encode(timestamp, 10)}${randomness}`;
};

const hostnameOnly = (origin: string | null): string | null => {
  if (!origin?.trim()) return null;
  try {
    return new URL(origin).hostname || null;
  } catch {
    return origin.includes('/') || origin.includes('?') || origin.includes('#') ? null : origin.trim().toLowerCase();
  }
};

const matchesFilters = (record: TranscriptRecord, filters: HistoryFilters): boolean => {
  if (filters.pinned !== undefined && record.pinned !== filters.pinned) return false;
  if (filters.models?.length && !filters.models.includes(record.model)) return false;
  if (filters.dateFrom !== undefined && record.createdAt < filters.dateFrom) return false;
  if (filters.dateTo !== undefined && record.createdAt > filters.dateTo) return false;
  if (filters.origin !== undefined && record.origin !== filters.origin) return false;
  return true;
};

const openHistoryDb = (name: string): Promise<IDBPDatabase<RattleHistoryDb>> =>
  openDB<RattleHistoryDb>(name, DB_VERSION, {
    async upgrade(db, oldVersion, _newVersion, transaction) {
      if (!db.objectStoreNames.contains('transcripts')) {
        const store = db.createObjectStore('transcripts', { keyPath: 'id' });
        store.createIndex('createdAt', 'createdAt');
        store.createIndex('pinned', 'pinned');
        store.createIndex('origin', 'origin');
      }
      if (!db.objectStoreNames.contains('tombstones')) db.createObjectStore('tombstones', { keyPath: 'id' });
      if (!db.objectStoreNames.contains('meta')) db.createObjectStore('meta', { keyPath: 'key' });
      // Everything dictated before sync existed still has to reach the app once.
      if (oldVersion > 0 && oldVersion < 2) {
        const store = transaction.objectStore('transcripts');
        for (const record of await store.getAll()) await store.put({ ...record, pending: true });
      }
    },
  });

/** A stored record without sync bookkeeping, as pages see it. */
const visible = (stored: StoredTranscript): TranscriptRecord => {
  const record = { ...stored };
  delete record.pending;
  return record;
};

const updatedAtOf = (record: TranscriptRecord): number => record.updatedAt ?? record.createdAt;

const toWire = (record: TranscriptRecord): HistorySyncRecord => ({
  id: record.id,
  createdAt: record.createdAt,
  updatedAt: updatedAtOf(record),
  rawText: record.rawText,
  finalText: record.finalText,
  durationMs: record.durationMs,
  wordCount: record.wordCount,
  language: record.language,
  origin: record.origin,
  pinned: record.pinned,
  source: record.source ?? 'chrome',
  ...(record.model !== 'mac' ? { model: record.model } : {}),
  ...(record.app ? { app: record.app } : {}),
  insertedOk: record.insertedOk,
});

const fromWire = (record: HistorySyncRecord): TranscriptRecord => ({
  id: record.id,
  createdAt: record.createdAt,
  updatedAt: record.updatedAt,
  rawText: record.rawText,
  finalText: record.finalText,
  model:
    record.source === 'mac'
      ? 'mac'
      : STT_MODELS.includes(record.model ?? '')
        ? (record.model as SttModel)
        : 'whisper-large-v3-turbo',
  durationMs: record.durationMs,
  wordCount: record.wordCount ?? record.finalText.split(/\s+/).filter(Boolean).length,
  language: record.language,
  origin: hostnameOnly(record.origin),
  insertedOk: record.insertedOk ?? true,
  pinned: record.pinned,
  source: record.source,
  ...(record.app ? { app: record.app } : {}),
});

export const createTranscriptRepository = (databaseName = 'rattle-history'): TranscriptRepository => {
  const database = openHistoryDb(databaseName);
  const sortedRecords = async (): Promise<TranscriptRecord[]> => {
    const db = await database;
    return (await db.getAll('transcripts'))
      .map(visible)
      .sort((left, right) => right.createdAt - left.createdAt || right.id.localeCompare(left.id));
  };

  return {
    async add(record) {
      const normalized: TranscriptRecord = {
        ...record,
        origin: hostnameOnly(record.origin),
        updatedAt: record.updatedAt ?? record.createdAt,
        source: record.source ?? 'chrome',
      };
      const db = await database;
      await db.put('transcripts', { ...normalized, pending: true });
      return normalized;
    },

    async get(id) {
      const record = await (await database).get('transcripts', id);
      return record && visible(record);
    },

    async query(query, filters, cursor, limit = DEFAULT_PAGE_SIZE) {
      const normalizedQuery = query.trim().toLocaleLowerCase();
      const records = (await sortedRecords()).filter(
        record =>
          matchesFilters(record, filters) &&
          (!normalizedQuery || record.finalText.toLocaleLowerCase().includes(normalizedQuery)),
      );
      const cursorIndex = cursor ? records.findIndex(record => record.id === cursor) + 1 : 0;
      const page = records.slice(Math.max(0, cursorIndex), Math.max(0, cursorIndex) + limit);
      const hasMore = cursorIndex + page.length < records.length;
      return { records: page, nextCursor: hasMore ? page.at(-1)?.id : undefined };
    },

    async setPinned(id, pinned) {
      const db = await database;
      const record = await db.get('transcripts', id);
      if (record) await db.put('transcripts', { ...record, pinned, updatedAt: Date.now(), pending: true });
    },

    async delete(id) {
      const tx = (await database).transaction(['transcripts', 'tombstones'], 'readwrite');
      await tx.objectStore('transcripts').delete(id);
      await tx.objectStore('tombstones').put({ id, at: Date.now(), pending: true });
      await tx.done;
    },

    async clear() {
      const tx = (await database).transaction(['transcripts', 'tombstones'], 'readwrite');
      const at = Date.now();
      const tombstones = tx.objectStore('tombstones');
      for (const id of await tx.objectStore('transcripts').getAllKeys())
        await tombstones.put({ id, at, pending: true });
      await tx.objectStore('transcripts').clear();
      await tx.done;
    },

    async all() {
      return sortedRecords();
    },

    async pendingChanges() {
      const db = await database;
      const records = (await db.getAll('transcripts'))
        .filter(record => record.pending)
        .sort((left, right) => left.createdAt - right.createdAt);
      const deleted = (await db.getAll('tombstones')).filter(tombstone => tombstone.pending);
      return {
        records: records.map(record => toWire(visible(record))),
        deleted: deleted.map(({ id, at }) => ({ id, at })),
      };
    },

    async markPushed(records, deleted) {
      const tx = (await database).transaction(['transcripts', 'tombstones'], 'readwrite');
      const transcripts = tx.objectStore('transcripts');
      for (const sent of records) {
        const current = await transcripts.get(sent.id);
        if (current?.pending && updatedAtOf(current) === sent.updatedAt)
          await transcripts.put({ ...current, pending: false });
      }
      const tombstones = tx.objectStore('tombstones');
      for (const sent of deleted) {
        const current = await tombstones.get(sent.id);
        if (current?.pending) await tombstones.put({ ...current, pending: false });
      }
      await tx.done;
    },

    async applyRemote(records, deleted) {
      const tx = (await database).transaction(['transcripts', 'tombstones'], 'readwrite');
      const transcripts = tx.objectStore('transcripts');
      const tombstones = tx.objectStore('tombstones');
      let changed = 0;

      for (const gone of deleted) {
        if (await transcripts.get(gone.id)) {
          await transcripts.delete(gone.id);
          changed += 1;
        }
        if (!(await tombstones.get(gone.id))) await tombstones.put({ id: gone.id, at: gone.at, pending: false });
      }

      for (const incoming of records) {
        // A delete on either side wins; a pending local delete reaches the app on the next push.
        if (await tombstones.get(incoming.id)) continue;
        const current = await transcripts.get(incoming.id);
        if (!current) {
          await transcripts.put({ ...fromWire(incoming), pending: false });
          changed += 1;
          continue;
        }
        if (incoming.updatedAt <= updatedAtOf(current)) continue;
        // Keep what only this browser knows (model, language…); take the edit.
        await transcripts.put({
          ...current,
          pinned: incoming.pinned,
          finalText: incoming.finalText,
          updatedAt: incoming.updatedAt,
          pending: false,
        });
        changed += 1;
      }

      await tx.done;
      return changed;
    },

    async markAllPending() {
      const tx = (await database).transaction(['transcripts', 'tombstones'], 'readwrite');
      const transcripts = tx.objectStore('transcripts');
      for (const record of await transcripts.getAll()) await transcripts.put({ ...record, pending: true });
      const tombstones = tx.objectStore('tombstones');
      for (const tombstone of await tombstones.getAll()) await tombstones.put({ ...tombstone, pending: true });
      await tx.done;
    },

    async getMeta(key) {
      return (await (await database).get('meta', key))?.value;
    },

    async setMeta(key, value) {
      await (await database).put('meta', { key, value });
    },
  };
};

export { createUlid };
export type { TranscriptRepository };
