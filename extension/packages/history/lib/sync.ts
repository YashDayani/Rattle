import { HISTORY_SYNC_BATCH } from '@extension/shared';
import type { TranscriptRepository } from './repository.js';
import type { BridgeParams, BridgeResult } from '@extension/shared';

type SyncRequestType = 'history.push' | 'history.pull';

interface HistorySyncDependencies {
  repository: TranscriptRepository;
  request: <K extends SyncRequestType>(type: K, params: BridgeParams<K>) => Promise<BridgeResult<K>>;
  isConnected: () => boolean;
  /** Called after a pull changed local records, so open pages can reload. */
  onChanged: () => void;
}

/** Where the last pull stopped: the app's change stamp, not a clock. */
const PULL_CURSOR = 'pulledRev';

const chunks = <T>(items: T[], size: number): T[][] => {
  const out: T[][] = [];
  for (let index = 0; index < items.length; index += size) out.push(items.slice(index, index + size));
  return out;
};

/**
 * Keeps this browser's history and Rattle for Mac's in step.
 *
 * While the app is closed, dictation and edits are saved here and marked pending.
 * Whenever the link is up (on connect, on the app's `history.changed` event, after
 * a local change) one run pushes the pending changes, then pulls what changed in
 * the app since the last pull. Records match by id on both sides and deletes leave
 * tombstones, so re-sending anything after a dropped connection never duplicates
 * a record or brings a deleted one back.
 */
class HistorySync {
  readonly #deps: HistorySyncDependencies;
  #running: Promise<void> | null = null;
  #again = false;
  /** The app is older than history sync: stop asking until the link comes up again. */
  #unsupported = false;

  constructor(dependencies: HistorySyncDependencies) {
    this.#deps = dependencies;
  }

  /** The link came up: an app that was just updated may support sync now. */
  connected(): Promise<void> {
    this.#unsupported = false;
    return this.run();
  }

  /** Runs one sync, or queues one more if a run is in progress. */
  run(): Promise<void> {
    if (this.#running) {
      this.#again = true;
      return this.#running;
    }
    this.#running = (async () => {
      try {
        do {
          this.#again = false;
          await this.#once();
        } while (this.#again);
      } catch (error) {
        if ((error as { code?: unknown } | null)?.code === 'unknown_type') this.#unsupported = true;
        // Anything else (app quit mid-sync, timeout): pending changes stay pending for the next run.
        else console.warn('Rattle history sync failed', error);
      } finally {
        this.#running = null;
      }
    })();
    return this.#running;
  }

  async #once(): Promise<void> {
    if (this.#unsupported || !this.#deps.isConnected()) return;
    const { repository, request } = this.#deps;

    const pending = await repository.pendingChanges();
    const deletes = chunks(pending.deleted, HISTORY_SYNC_BATCH * 10);
    const records = chunks(pending.records, HISTORY_SYNC_BATCH);
    for (let index = 0; index < Math.max(deletes.length, records.length); index += 1) {
      const batch = { records: records[index] ?? [], deleted: deletes[index] ?? [] };
      await request('history.push', batch);
      await repository.markPushed(batch.records, batch.deleted);
    }

    let since = (await repository.getMeta(PULL_CURSOR)) ?? 0;
    let changed = 0;
    for (;;) {
      const page = await request('history.pull', { since, limit: HISTORY_SYNC_BATCH });
      if (page.rev !== undefined && page.rev < since) {
        // The app's history was reset or restored from an older copy: send it everything again, then pull it all.
        await repository.markAllPending();
        await repository.setMeta(PULL_CURSOR, 0);
        this.#again = true;
        return;
      }
      changed += await repository.applyRemote(page.records, page.deleted);
      // Never move the cursor backwards, and stop if the app hands back the same cursor.
      if (page.next <= since) break;
      since = page.next;
      await repository.setMeta(PULL_CURSOR, since);
      if (!page.more) break;
    }
    if (changed > 0) this.#deps.onChanged();
  }
}

export { HistorySync };
export type { HistorySyncDependencies };
