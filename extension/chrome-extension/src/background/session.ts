import type { SessionSnapshot, SessionState, SessionTranscript } from '@extension/shared';

type DictationSessionState = SessionState;
type DictationSessionSnapshot = SessionSnapshot;

class SessionTransitionError extends Error {
  constructor(from: DictationSessionState, to: DictationSessionState) {
    super(`Cannot transition dictation session from ${from} to ${to}.`);
    this.name = 'SessionTransitionError';
  }
}

const transitions: Record<DictationSessionState, readonly DictationSessionState[]> = {
  IDLE: ['ARMING'],
  ARMING: ['RECORDING', 'ERROR', 'BAD_KEY', 'RATE_LIMITED', 'PERSISTING'],
  RECORDING: ['FINALIZING', 'ERROR', 'PERSISTING'],
  FINALIZING: ['TRANSCRIBING', 'ERROR', 'PERSISTING'],
  TRANSCRIBING: ['CLEANING', 'INSERTING', 'ERROR', 'BAD_KEY', 'RATE_LIMITED', 'PERSISTING'],
  CLEANING: ['INSERTING', 'ERROR', 'BAD_KEY', 'RATE_LIMITED', 'PERSISTING'],
  INSERTING: ['PERSISTING', 'ERROR'],
  PERSISTING: ['IDLE'],
  ERROR: ['PERSISTING'],
  RATE_LIMITED: ['PERSISTING'],
  BAD_KEY: ['PERSISTING'],
};

interface DictationSessionOptions {
  captureCapMs?: number;
  onCaptureCap?: () => void;
  now?: () => number;
}

type SnapshotListener = (snapshot: DictationSessionSnapshot) => void;

/**
 * A dependency-free state machine for the single global dictation session.
 * Chrome side effects live in the controller; this class makes illegal state
 * transitions impossible and guarantees failure can still reach persistence.
 */
class DictationSession {
  #snapshot: DictationSessionSnapshot = {
    state: 'IDLE',
    tabId: null,
    frameId: null,
    startedAt: null,
  };
  #captureCapTimer: ReturnType<typeof setTimeout> | undefined;
  #listeners = new Set<SnapshotListener>();
  #captureCapMs: number;
  #onCaptureCap?: () => void;
  #now: () => number;

  constructor(options: DictationSessionOptions = {}) {
    this.#captureCapMs = options.captureCapMs ?? 120_000;
    this.#onCaptureCap = options.onCaptureCap;
    this.#now = options.now ?? Date.now;
  }

  get snapshot(): DictationSessionSnapshot {
    return { ...this.#snapshot };
  }

  subscribe(listener: SnapshotListener): () => void {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  }

  arm(target: { tabId: number; frameId?: number | null }): void {
    this.#move('ARMING', {
      tabId: target.tabId,
      frameId: target.frameId ?? null,
      startedAt: this.#now(),
      detail: undefined,
    });
  }

  setTarget(target: Pick<DictationSessionSnapshot, 'tabId' | 'frameId'>): void {
    if (this.#snapshot.state === 'IDLE') {
      throw new SessionTransitionError('IDLE', 'ARMING');
    }

    this.#snapshot = { ...this.#snapshot, ...target };
    this.#emit();
  }

  setTranscript(transcript: SessionTranscript): void {
    if (this.#snapshot.state === 'IDLE') {
      throw new SessionTransitionError('IDLE', 'PERSISTING');
    }

    this.#snapshot = { ...this.#snapshot, lastTranscript: transcript };
    this.#emit();
  }

  record(): void {
    this.#move('RECORDING');
    this.#captureCapTimer = setTimeout(() => this.#onCaptureCap?.(), this.#captureCapMs);
  }

  finalize(): void {
    this.#clearCaptureCap();
    this.#move('FINALIZING');
  }

  transcribe(): void {
    this.#move('TRANSCRIBING');
  }

  clean(): void {
    this.#move('CLEANING');
  }

  insert(): void {
    this.#move('INSERTING');
  }

  persist(): void {
    this.#clearCaptureCap();
    this.#move('PERSISTING');
  }

  fail(state: Extract<DictationSessionState, 'ERROR' | 'RATE_LIMITED' | 'BAD_KEY'>, detail?: string): void {
    this.#clearCaptureCap();
    this.#move(state, { detail });
  }

  finish(): void {
    this.#move('IDLE');
  }

  dispose(): void {
    this.#clearCaptureCap();
    this.#listeners.clear();
  }

  #move(next: DictationSessionState, patch: Partial<DictationSessionSnapshot> = {}): void {
    const current = this.#snapshot.state;
    if (!transitions[current].includes(next)) {
      throw new SessionTransitionError(current, next);
    }

    this.#snapshot =
      next === 'IDLE'
        ? { state: 'IDLE', tabId: null, frameId: null, startedAt: null }
        : { ...this.#snapshot, ...patch, state: next };
    this.#emit();
  }

  #clearCaptureCap(): void {
    if (this.#captureCapTimer !== undefined) {
      clearTimeout(this.#captureCapTimer);
      this.#captureCapTimer = undefined;
    }
  }

  #emit(): void {
    const snapshot = this.snapshot;
    for (const listener of this.#listeners) listener(snapshot);
  }
}

export { DictationSession, SessionTransitionError };
export type { DictationSessionOptions, DictationSessionSnapshot, DictationSessionState };
