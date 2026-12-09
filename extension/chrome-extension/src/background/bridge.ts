import {
  bridgeTimeoutFor,
  hostMissingError,
  isBridgeEvent,
  isBridgeReply,
  meetingStateFromEvent,
} from '@extension/shared';
import type {
  BridgeErrorCode,
  BridgeEvent,
  BridgeParams,
  BridgeRequestType,
  BridgeResult,
  BridgeStatus,
  MeetingState,
} from '@extension/shared';

/** The slice of `chrome.runtime.Port` the bridge uses, so tests can hand it a fake. */
interface BridgePort {
  postMessage(message: unknown): void;
  disconnect(): void;
  onMessage: { addListener(listener: (message: unknown) => void): void };
  onDisconnect: { addListener(listener: () => void): void };
}

interface NativeBridgeDependencies {
  /** Opens the native port; `chrome.runtime.connectNative(BRIDGE_HOST_NAME)` in production. */
  connect: () => BridgePort;
  extensionVersion: string;
  /** Reads `chrome.runtime.lastError` inside onDisconnect, where Chrome reports why the port closed. */
  lastError?: () => string | undefined;
  createId?: () => string;
  /** Delay before each successive reconnect attempt; the last value repeats. */
  backoffMs?: readonly number[];
  /**
   * Reconnect attempts after a drop before the bridge goes quiet. Each attempt
   * starts the native relay, which launches the app, so a quit app must not be
   * relaunched forever. `ensureConnected` (any user action) starts a fresh round.
   */
  maxReconnectAttempts?: number;
  timeoutFor?: (type: BridgeRequestType) => number;
}

class BridgeError extends Error {
  constructor(
    message: string,
    readonly code: BridgeErrorCode,
  ) {
    super(message);
    this.name = 'BridgeError';
  }
}

type Pending = {
  type: BridgeRequestType;
  frame: Record<string, unknown>;
  sent: boolean;
  resolve: (value: unknown) => void;
  reject: (error: BridgeError) => void;
  timer: ReturnType<typeof setTimeout>;
};

const DEFAULT_BACKOFF_MS = [1_000, 2_000, 5_000, 10_000, 30_000, 60_000] as const;

let idCounter = 0;
const defaultCreateId = () => `ext-${Date.now().toString(36)}-${(idCounter++).toString(36)}`;

/**
 * One native-messaging link to Rattle for Mac: request/response matching by id,
 * per-request timeouts, `hello` on every connect, reconnect with backoff, and
 * app events fanned out to listeners.
 */
class NativeBridge {
  #attempts = 0;
  #enabled = false;
  #eventListeners = new Set<(event: BridgeEvent) => void>();
  #pending = new Map<string, Pending>();
  #port: BridgePort | null = null;
  #reconnectTimer: ReturnType<typeof setTimeout> | undefined;
  #status: BridgeStatus = { state: 'disconnected' };
  #statusListeners = new Set<(status: BridgeStatus) => void>();
  readonly #deps: Required<Omit<NativeBridgeDependencies, 'lastError'>> & Pick<NativeBridgeDependencies, 'lastError'>;

  constructor(dependencies: NativeBridgeDependencies) {
    this.#deps = {
      createId: defaultCreateId,
      backoffMs: DEFAULT_BACKOFF_MS,
      maxReconnectAttempts: DEFAULT_BACKOFF_MS.length,
      timeoutFor: bridgeTimeoutFor,
      ...dependencies,
    };
  }

  get status(): BridgeStatus {
    return this.#status;
  }

  get enabled(): boolean {
    return this.#enabled;
  }

  /** Allows the bridge to connect and connects now if it is not already. */
  start(): void {
    this.#enabled = true;
    this.ensureConnected();
  }

  /** Closes the port and fails everything outstanding; no reconnects until `start`. */
  stop(): void {
    this.#enabled = false;
    this.#clearReconnect();
    const port = this.#port;
    this.#port = null;
    try {
      port?.disconnect();
    } catch {
      // Already closed.
    }
    this.#failAll(new BridgeError('Rattle for Mac is not connected.', 'not_connected'), true);
    this.#setStatus({ state: 'disconnected' });
  }

  /** Starts a fresh round of connect attempts if the bridge is enabled and idle. */
  ensureConnected(): void {
    if (!this.#enabled || this.#port) return;
    this.#clearReconnect();
    this.#attempts = 0;
    this.#open();
  }

  /** Records meeting state learned from a reply (meeting.start/stop), not only from events. */
  updateMeeting(meeting: MeetingState): void {
    this.#setStatus({ ...this.#status, meeting });
  }

  onStatus(listener: (status: BridgeStatus) => void): () => void {
    this.#statusListeners.add(listener);
    return () => this.#statusListeners.delete(listener);
  }

  onEvent(listener: (event: BridgeEvent) => void): () => void {
    this.#eventListeners.add(listener);
    return () => this.#eventListeners.delete(listener);
  }

  /**
   * Sends a request once connected. While connecting the request waits in a
   * queue; its timeout covers the wait, so a missing app fails it on time.
   */
  request<K extends BridgeRequestType>(
    type: K,
    params: BridgeParams<K>,
    options: { timeoutMs?: number } = {},
  ): Promise<BridgeResult<K>> {
    if (!this.#enabled) {
      return Promise.reject(new BridgeError('Rattle for Mac is not connected.', 'not_connected'));
    }
    const result = this.#enqueue(type, { ...params, type }, options.timeoutMs, false);
    this.ensureConnected();
    return result as Promise<BridgeResult<K>>;
  }

  #enqueue(
    type: BridgeRequestType,
    body: Record<string, unknown>,
    timeoutMs: number | undefined,
    immediate: boolean,
  ): Promise<unknown> {
    const id = this.#deps.createId();
    const frame = { id, ...body };
    return new Promise((resolve, reject) => {
      const timer = setTimeout(
        () => {
          this.#pending.delete(id);
          reject(new BridgeError('Rattle for Mac did not answer in time.', 'timeout'));
        },
        timeoutMs ?? this.#deps.timeoutFor(type),
      );
      const pending: Pending = { type, frame, sent: false, resolve, reject, timer };
      this.#pending.set(id, pending);
      if (immediate || this.#status.state === 'connected') this.#send(id, pending);
    });
  }

  #send(id: string, pending: Pending): void {
    if (!this.#port) return;
    try {
      this.#port.postMessage(pending.frame);
      pending.sent = true;
    } catch (error) {
      clearTimeout(pending.timer);
      this.#pending.delete(id);
      pending.reject(
        new BridgeError(error instanceof Error ? error.message : 'Could not reach Rattle for Mac.', 'disconnected'),
      );
    }
  }

  #open(): void {
    this.#setStatus({ ...this.#status, state: 'connecting' });
    let port: BridgePort;
    try {
      port = this.#deps.connect();
    } catch (error) {
      this.#handleDisconnect(error instanceof Error ? error.message : String(error));
      return;
    }
    this.#port = port;

    port.onMessage.addListener(message => {
      if (this.#port === port) this.#receive(message);
    });
    port.onDisconnect.addListener(() => {
      // Read lastError unconditionally: Chrome logs an unchecked error otherwise.
      const reason = this.#deps.lastError?.();
      if (this.#port !== port) return;
      this.#port = null;
      this.#handleDisconnect(reason);
    });

    void this.#enqueue('hello', { type: 'hello', extensionVersion: this.#deps.extensionVersion }, undefined, true).then(
      result => {
        if (this.#port !== port) return;
        const hello = result as BridgeResult<'hello'>;
        this.#attempts = 0;
        this.#setStatus({
          state: 'connected',
          appVersion: hello.appVersion,
          dictation: hello.dictation,
          meeting: hello.meeting,
        });
        for (const [id, pending] of this.#pending) if (!pending.sent) this.#send(id, pending);
      },
      (error: BridgeError) => {
        if (this.#port !== port) return;
        // A relay that never answers hello is as good as no app at all.
        this.#port = null;
        try {
          port.disconnect();
        } catch {
          // Already closed.
        }
        this.#handleDisconnect(error.message);
      },
    );
  }

  #receive(message: unknown): void {
    if (isBridgeReply(message)) {
      const pending = this.#pending.get(message.id);
      if (!pending) return;
      this.#pending.delete(message.id);
      clearTimeout(pending.timer);
      if (message.ok) pending.resolve(message.result ?? {});
      else
        pending.reject(new BridgeError(message.error || 'Rattle for Mac reported an error.', message.code ?? 'failed'));
      return;
    }

    if (!isBridgeEvent(message)) return;
    if (message.event === 'dictation.state') this.#setStatus({ ...this.#status, dictation: message.dictation });
    if (message.event === 'meeting.state')
      this.#setStatus({ ...this.#status, meeting: meetingStateFromEvent(message) });
    for (const listener of this.#eventListeners) {
      try {
        listener(message);
      } catch (error) {
        console.error('Rattle bridge event listener failed', error);
      }
    }
  }

  #handleDisconnect(reason: string | undefined): void {
    this.#failAll(new BridgeError(reason || 'Rattle for Mac disconnected.', 'disconnected'), false);
    const hostMissing = hostMissingError(reason);
    this.#setStatus({ state: 'disconnected', error: reason, hostMissing: hostMissing || undefined });
    this.#scheduleReconnect();
  }

  /** Fails requests already on the wire; queued ones wait for the next connection unless `all`. */
  #failAll(error: BridgeError, all: boolean): void {
    for (const [id, pending] of this.#pending) {
      if (!all && !pending.sent && pending.type !== 'hello') continue;
      clearTimeout(pending.timer);
      this.#pending.delete(id);
      pending.reject(error);
    }
  }

  #scheduleReconnect(): void {
    this.#clearReconnect();
    if (!this.#enabled || this.#attempts >= this.#deps.maxReconnectAttempts) {
      // Nothing will reconnect, so nothing queued can ever be sent.
      this.#failAll(new BridgeError('Rattle for Mac is not running.', 'not_connected'), true);
      return;
    }
    const schedule = this.#deps.backoffMs;
    const delay = schedule[Math.min(this.#attempts, schedule.length - 1)] ?? 60_000;
    this.#attempts += 1;
    this.#reconnectTimer = setTimeout(() => {
      this.#reconnectTimer = undefined;
      if (this.#enabled && !this.#port) this.#open();
    }, delay);
  }

  #clearReconnect(): void {
    if (this.#reconnectTimer === undefined) return;
    clearTimeout(this.#reconnectTimer);
    this.#reconnectTimer = undefined;
  }

  #setStatus(status: BridgeStatus): void {
    this.#status = status;
    for (const listener of this.#statusListeners) {
      try {
        listener(status);
      } catch (error) {
        console.error('Rattle bridge status listener failed', error);
      }
    }
  }
}

export { BridgeError, DEFAULT_BACKOFF_MS, NativeBridge };
export type { BridgePort, NativeBridgeDependencies };
