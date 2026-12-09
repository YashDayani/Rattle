import { BridgeError, NativeBridge } from './bridge.js';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { BridgePort } from './bridge.js';

class FakePort implements BridgePort {
  sent: Array<Record<string, unknown>> = [];
  disconnected = false;
  #messageListeners: Array<(message: unknown) => void> = [];
  #disconnectListeners: Array<() => void> = [];

  postMessage(message: unknown) {
    if (this.disconnected) throw new Error('Attempting to use a disconnected port object');
    this.sent.push(message as Record<string, unknown>);
  }
  disconnect() {
    this.disconnected = true;
  }
  onMessage = { addListener: (listener: (message: unknown) => void) => void this.#messageListeners.push(listener) };
  onDisconnect = { addListener: (listener: () => void) => void this.#disconnectListeners.push(listener) };

  /** The app writes a frame. */
  deliver(message: unknown) {
    this.#messageListeners.forEach(listener => listener(message));
  }
  /** The native host exits or Chrome refuses the connection. */
  drop() {
    this.disconnected = true;
    this.#disconnectListeners.forEach(listener => listener());
  }
  last(type: string) {
    return [...this.sent].reverse().find(frame => frame.type === type);
  }
}

const helloResult = { appVersion: '1.2.3', dictation: 'idle', meeting: { recording: false } };

const setup = (options: { lastError?: string; maxReconnectAttempts?: number } = {}) => {
  const ports: FakePort[] = [];
  let ids = 0;
  const connect = vi.fn(() => {
    const port = new FakePort();
    ports.push(port);
    return port;
  });
  const bridge = new NativeBridge({
    connect,
    extensionVersion: '0.5.0',
    lastError: () => options.lastError,
    createId: () => `r${++ids}`,
    backoffMs: [1_000, 2_000],
    maxReconnectAttempts: options.maxReconnectAttempts ?? 3,
  });
  const completeHello = (port = ports.at(-1)!) => {
    const hello = port.last('hello');
    port.deliver({ id: hello?.id, ok: true, result: helloResult });
  };
  return { bridge, completeHello, connect, ports };
};

describe('NativeBridge', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('sends hello on connect and reports the app version once it answers', async () => {
    const { bridge, completeHello, ports } = setup();
    const statuses: string[] = [];
    bridge.onStatus(status => statuses.push(status.state));

    bridge.start();
    expect(ports[0]?.sent[0]).toEqual({ id: 'r1', type: 'hello', extensionVersion: '0.5.0' });
    expect(bridge.status.state).toBe('connecting');

    completeHello();
    await Promise.resolve();

    expect(bridge.status).toMatchObject({ state: 'connected', appVersion: '1.2.3', dictation: 'idle' });
    expect(statuses).toEqual(['connecting', 'connected']);
  });

  it('matches replies to requests by id, including out-of-order replies and errors', async () => {
    const { bridge, completeHello, ports } = setup();
    bridge.start();
    completeHello();
    await Promise.resolve();
    const port = ports[0]!;

    const note = bridge.request('note.create', { text: 'hello', url: 'https://a.test/' });
    const ask = bridge.request('ask', { question: 'why?' });
    const noteFrame = port.last('note.create');
    const askFrame = port.last('ask');
    expect(noteFrame).toEqual({ id: 'r2', type: 'note.create', text: 'hello', url: 'https://a.test/' });

    port.deliver({ id: askFrame?.id, ok: false, error: 'Set up an AI model first.', code: 'no_ai' });
    port.deliver({ id: noteFrame?.id, ok: true, result: { id: 'n1', title: 'Hello' } });

    await expect(note).resolves.toEqual({ id: 'n1', title: 'Hello' });
    await expect(ask).rejects.toMatchObject({ code: 'no_ai', message: 'Set up an AI model first.' });
  });

  it('times out with the default and long budgets', async () => {
    const { bridge, completeHello } = setup();
    bridge.start();
    completeHello();
    await Promise.resolve();

    const quick = bridge.request('meeting.status', {});
    const slow = bridge.request('page.summarize', { url: 'u', title: 't', text: 'x' });
    const quickResult = quick.catch(error => error);
    let slowSettled = false;
    void slow.catch(() => (slowSettled = true));

    await vi.advanceTimersByTimeAsync(15_000);
    expect(await quickResult).toMatchObject({ code: 'timeout' });
    expect(slowSettled).toBe(false);

    await vi.advanceTimersByTimeAsync(75_000);
    expect(slowSettled).toBe(true);
  });

  it('queues requests until hello completes', async () => {
    const { bridge, completeHello, ports } = setup();
    bridge.start();
    const pending = bridge.request('meeting.status', {});

    expect(ports).toHaveLength(1);
    expect(ports[0]?.sent.map(frame => frame.type)).toEqual(['hello']);

    completeHello();
    await Promise.resolve();
    const frame = ports[0]?.last('meeting.status');
    ports[0]?.deliver({ id: frame?.id, ok: true, result: { recording: true, id: 'm1' } });

    await expect(pending).resolves.toEqual({ recording: true, id: 'm1' });
  });

  it('fails in-flight requests on disconnect, then reconnects with backoff and says hello again', async () => {
    const { bridge, completeHello, connect, ports } = setup();
    bridge.start();
    completeHello();
    await Promise.resolve();

    const inFlight = bridge.request('meeting.stop', {}).catch(error => error);
    ports[0]?.drop();

    expect(await inFlight).toBeInstanceOf(BridgeError);
    expect(bridge.status.state).toBe('disconnected');
    expect(connect).toHaveBeenCalledTimes(1);

    await vi.advanceTimersByTimeAsync(1_000);
    expect(connect).toHaveBeenCalledTimes(2);
    expect(ports[1]?.sent[0]).toMatchObject({ type: 'hello' });

    ports[1]?.drop();
    await vi.advanceTimersByTimeAsync(1_999);
    expect(connect).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(1);
    expect(connect).toHaveBeenCalledTimes(3);

    completeHello(ports[2]);
    await Promise.resolve();
    expect(bridge.status.state).toBe('connected');
  });

  it('stops retrying after the attempt budget, until something asks to connect again', async () => {
    const { bridge, connect, ports } = setup({ maxReconnectAttempts: 1 });
    bridge.start();
    ports[0]?.drop();
    await vi.advanceTimersByTimeAsync(1_000);
    ports[1]?.drop();
    await vi.advanceTimersByTimeAsync(60_000);
    expect(connect).toHaveBeenCalledTimes(2);

    bridge.ensureConnected();
    expect(connect).toHaveBeenCalledTimes(3);
  });

  it('flags a missing native host so Settings can say to open the app once', () => {
    const { bridge, ports } = setup({ lastError: 'Specified native messaging host not found.' });
    bridge.start();
    ports[0]?.drop();

    expect(bridge.status).toMatchObject({ state: 'disconnected', hostMissing: true });
  });

  it('treats a throwing connectNative as a disconnect', () => {
    const bridge = new NativeBridge({
      connect: () => {
        throw new Error('Access to the specified native messaging host is forbidden.');
      },
      extensionVersion: '0.5.0',
    });
    bridge.start();
    expect(bridge.status).toMatchObject({ state: 'disconnected', error: expect.stringContaining('forbidden') });
    bridge.stop();
  });

  it('dispatches events and keeps dictation and meeting state current', async () => {
    const { bridge, completeHello, ports } = setup();
    const events: unknown[] = [];
    bridge.onEvent(event => events.push(event));
    bridge.start();
    completeHello();
    await Promise.resolve();

    ports[0]?.deliver({ event: 'context.request' });
    ports[0]?.deliver({ event: 'dictation.state', dictation: 'listening' });
    ports[0]?.deliver({ event: 'meeting.state', recording: true, id: 'm1', title: 'Standup' });
    ports[0]?.deliver({ event: 'unknown.thing' });

    expect(events).toEqual([
      { event: 'context.request' },
      { event: 'dictation.state', dictation: 'listening' },
      { event: 'meeting.state', recording: true, id: 'm1', title: 'Standup' },
    ]);
    expect(bridge.status.dictation).toBe('listening');
    expect(bridge.status.meeting).toEqual({ recording: true, id: 'm1', title: 'Standup' });
  });

  it('refuses requests while disabled and fails queued work on stop', async () => {
    const { bridge } = setup();
    await expect(bridge.request('meeting.status', {})).rejects.toMatchObject({ code: 'not_connected' });

    bridge.start();
    const queued = bridge.request('meeting.status', {}).catch(error => error);
    bridge.stop();

    expect(await queued).toMatchObject({ code: 'not_connected' });
    expect(bridge.status.state).toBe('disconnected');
  });

  it('gives up on a relay that never answers hello', async () => {
    const { bridge, connect, ports } = setup();
    bridge.start();

    await vi.advanceTimersByTimeAsync(15_000);

    expect(ports[0]?.disconnected).toBe(true);
    expect(bridge.status.state).toBe('disconnected');
    await vi.advanceTimersByTimeAsync(1_000);
    expect(connect).toHaveBeenCalledTimes(2);
  });
});
