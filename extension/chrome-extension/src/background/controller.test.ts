import { DictationController, billedAudioSeconds, shouldRunCleanup } from './controller.js';
import { DictationSession } from './session.js';
import { DEFAULT_SETTINGS } from '@extension/storage';
import { describe, expect, it, vi } from 'vitest';
import type { DictationControllerDependencies } from './controller.js';

describe('dictation controller helpers', () => {
  it('skips cleanup for a short utterance', () => {
    expect(shouldRunCleanup('yeah sounds good', { enabled: true, minWords: 10 })).toBe(false);
    expect(
      shouldRunCleanup('this utterance has enough individual words to justify cleanup now', {
        enabled: true,
        minWords: 10,
      }),
    ).toBe(true);
  });

  it('tracks Groq audio billing at a 10-second minimum', () => {
    expect(billedAudioSeconds(3_200)).toBe(10);
    expect(billedAudioSeconds(12_001)).toBe(13);
  });

  it('bootstraps content scripts in an allowed tab before recording from a shortcut or floating control', async () => {
    const executeScript = vi
      .fn()
      .mockResolvedValueOnce([{ frameId: 0 }])
      .mockResolvedValueOnce([{ frameId: 0 }]);
    const sendToContent = vi.fn().mockResolvedValue({ hasTarget: true });
    const chromeApi = {
      permissions: { contains: vi.fn().mockResolvedValue(true) },
      runtime: { sendMessage: vi.fn().mockResolvedValue(undefined) },
      scripting: { executeScript },
      tabs: {
        get: vi.fn().mockResolvedValue({ id: 42, url: 'https://example.com/editor' }),
        query: vi.fn().mockResolvedValue([]),
        sendMessage: sendToContent,
      },
    } as unknown as typeof chrome;
    const controller = new DictationController({
      apiKeyStorage: {
        clear: vi.fn(),
        get: vi.fn().mockResolvedValue({ key: 'valid-key', lastValidatedAt: 1, status: 'valid' }),
        set: vi.fn(),
      },
      chromeApi,
      history: {
        add: vi.fn(),
        all: vi.fn(),
        clear: vi.fn(),
        delete: vi.fn(),
        get: vi.fn(),
        query: vi.fn(),
        setPinned: vi.fn(),
        pendingChanges: vi.fn(),
        markPushed: vi.fn(),
        applyRemote: vi.fn(),
        markAllPending: vi.fn(),
        getMeta: vi.fn(),
        setMeta: vi.fn(),
      },
      offscreen: { ensure: vi.fn().mockResolvedValue(undefined), scheduleClose: vi.fn() } as never,
      settingsStorage: {
        get: vi.fn().mockResolvedValue(structuredClone({ ...DEFAULT_SETTINGS, micGranted: true })),
        replace: vi.fn(),
        update: vi.fn(),
      },
    });

    await controller.toggle(42);
    await controller.cancel();

    expect(executeScript).toHaveBeenNthCalledWith(1, {
      target: { allFrames: true, tabId: 42 },
      files: ['content/all.iife.js'],
    });
    expect(executeScript).toHaveBeenNthCalledWith(2, {
      target: { allFrames: true, tabId: 42 },
      files: ['content-ui/all.iife.js'],
    });
    expect(sendToContent).toHaveBeenCalledWith(42, { t: 'TARGET_PROBE' }, { frameId: 0 });
  });

  it('keeps the focused iframe target when an inactive injected frame reports no field', async () => {
    const session = new DictationSession();
    const executeScript = vi
      .fn()
      .mockResolvedValueOnce([{ frameId: 0 }, { frameId: 7 }])
      .mockResolvedValueOnce([{ frameId: 0 }, { frameId: 7 }]);
    const chromeApi = {
      permissions: { contains: vi.fn().mockResolvedValue(true) },
      runtime: { sendMessage: vi.fn().mockResolvedValue(undefined) },
      scripting: { executeScript },
      tabs: {
        get: vi.fn().mockResolvedValue({ id: 42, url: 'https://example.com/editor' }),
        query: vi.fn().mockResolvedValue([]),
        sendMessage: vi.fn().mockResolvedValue(undefined),
      },
    } as unknown as typeof chrome;
    const controller = new DictationController({
      apiKeyStorage: {
        clear: vi.fn(),
        get: vi.fn().mockResolvedValue({ key: 'valid-key', lastValidatedAt: 1, status: 'valid' }),
        set: vi.fn(),
      },
      chromeApi,
      history: {
        add: vi.fn(),
        all: vi.fn(),
        clear: vi.fn(),
        delete: vi.fn(),
        get: vi.fn(),
        query: vi.fn(),
        setPinned: vi.fn(),
        pendingChanges: vi.fn(),
        markPushed: vi.fn(),
        applyRemote: vi.fn(),
        markAllPending: vi.fn(),
        getMeta: vi.fn(),
        setMeta: vi.fn(),
      },
      offscreen: { ensure: vi.fn().mockResolvedValue(undefined), scheduleClose: vi.fn() } as never,
      session,
      settingsStorage: {
        get: vi.fn().mockResolvedValue(structuredClone({ ...DEFAULT_SETTINGS, micGranted: true })),
        replace: vi.fn(),
        update: vi.fn(),
      },
    });

    await controller.noteTarget(42, 7, { tagName: 'TEXTAREA' });
    await controller.noteTarget(42, 0, null);
    await controller.toggle(42);

    expect(session.snapshot.frameId).toBe(7);
    await controller.cancel();
  });

  it('hydrates the allowed page already open when the worker initializes after an extension reload', async () => {
    const executeScript = vi
      .fn()
      .mockResolvedValueOnce([{ frameId: 0 }])
      .mockResolvedValueOnce([{ frameId: 0 }]);
    const sendToContent = vi.fn().mockResolvedValue({ hasTarget: false });
    const chromeApi = {
      commands: { onCommand: { addListener: vi.fn() } },
      permissions: {
        contains: vi.fn().mockResolvedValue(true),
        onAdded: { addListener: vi.fn() },
      },
      runtime: {
        getURL: vi.fn(),
        onConnect: { addListener: vi.fn() },
        onInstalled: { addListener: vi.fn() },
        onMessage: { addListener: vi.fn() },
        onStartup: { addListener: vi.fn() },
        sendMessage: vi.fn().mockResolvedValue(undefined),
      },
      scripting: {
        executeScript,
        registerContentScripts: vi.fn().mockResolvedValue(undefined),
        unregisterContentScripts: vi.fn().mockResolvedValue(undefined),
      },
      tabs: {
        create: vi.fn(),
        query: vi.fn().mockResolvedValue([{ id: 42, url: 'https://example.com/editor' }]),
        sendMessage: sendToContent,
      },
    } as unknown as typeof chrome;
    const controller = new DictationController({
      apiKeyStorage: {
        clear: vi.fn(),
        get: vi.fn(),
        set: vi.fn(),
      },
      chromeApi,
      history: {
        add: vi.fn(),
        all: vi.fn(),
        clear: vi.fn(),
        delete: vi.fn(),
        get: vi.fn(),
        query: vi.fn(),
        setPinned: vi.fn(),
        pendingChanges: vi.fn(),
        markPushed: vi.fn(),
        applyRemote: vi.fn(),
        markAllPending: vi.fn(),
        getMeta: vi.fn(),
        setMeta: vi.fn(),
      },
      offscreen: { ensure: vi.fn(), scheduleClose: vi.fn() } as never,
      settingsStorage: {
        get: vi.fn(),
        replace: vi.fn(),
        update: vi.fn(),
      },
    });

    controller.initialize();
    await vi.waitFor(() => expect(executeScript).toHaveBeenCalledTimes(2));

    expect(sendToContent).toHaveBeenCalledWith(42, { t: 'TARGET_PROBE' }, { frameId: 0 });
  });

  it('gives every open, allowed page the new scripts after an extension update', async () => {
    const executeScript = vi.fn().mockResolvedValue([{ frameId: 0 }]);
    let onInstalled: ((details: { reason: string }) => void) | undefined;
    const chromeApi = {
      commands: { onCommand: { addListener: vi.fn() } },
      permissions: {
        contains: vi.fn(async ({ origins }: { origins: string[] }) => !origins.includes('https://private.test/*')),
        onAdded: { addListener: vi.fn() },
      },
      runtime: {
        getURL: vi.fn(),
        onConnect: { addListener: vi.fn() },
        onInstalled: { addListener: vi.fn(listener => (onInstalled = listener)) },
        onMessage: { addListener: vi.fn() },
        onStartup: { addListener: vi.fn() },
        sendMessage: vi.fn().mockResolvedValue(undefined),
      },
      scripting: {
        executeScript,
        registerContentScripts: vi.fn().mockResolvedValue(undefined),
        unregisterContentScripts: vi.fn().mockResolvedValue(undefined),
      },
      tabs: {
        create: vi.fn(),
        query: vi.fn(async (filter: { url?: string[] }) =>
          filter.url
            ? [
                { id: 1, url: 'https://docs.example.com/a' },
                { id: 2, url: 'https://mail.example.com/', discarded: true },
                { id: 3, url: 'https://private.test/x' },
                { id: 4, url: 'http://intranet.local/' },
              ]
            : [],
        ),
        sendMessage: vi.fn().mockResolvedValue({ hasTarget: false }),
      },
    } as unknown as typeof chrome;
    const controller = new DictationController({
      apiKeyStorage: { clear: vi.fn(), get: vi.fn(), set: vi.fn() },
      chromeApi,
      history: {} as never,
      offscreen: { ensure: vi.fn(), scheduleClose: vi.fn() } as never,
      settingsStorage: { get: vi.fn(), replace: vi.fn(), update: vi.fn() },
    });

    controller.initialize();
    onInstalled?.({ reason: 'update' });

    // Two scripts per tab, for the allowed, loaded tabs only: not the discarded one or the site without access.
    await vi.waitFor(() => expect(executeScript).toHaveBeenCalledTimes(4));
    const tabIds = new Set(executeScript.mock.calls.map(([injection]) => injection.target.tabId));
    expect([...tabIds].sort()).toEqual([1, 4]);
    expect(chromeApi.tabs.create).not.toHaveBeenCalled();
  });
});

describe('dictation routing between Rattle for Mac and Groq', () => {
  const groqController = (mac: DictationControllerDependencies['mac']) => {
    const executeScript = vi
      .fn()
      .mockResolvedValueOnce([{ frameId: 0 }])
      .mockResolvedValueOnce([{ frameId: 0 }]);
    const runtimeSend = vi.fn().mockResolvedValue(undefined);
    const chromeApi = {
      permissions: { contains: vi.fn().mockResolvedValue(true) },
      runtime: { sendMessage: runtimeSend },
      scripting: { executeScript },
      tabs: {
        get: vi.fn().mockResolvedValue({ id: 42, url: 'https://example.com/editor' }),
        query: vi.fn().mockResolvedValue([]),
        sendMessage: vi.fn().mockResolvedValue({ hasTarget: true }),
      },
    } as unknown as typeof chrome;
    const controller = new DictationController({
      apiKeyStorage: {
        clear: vi.fn(),
        get: vi.fn().mockResolvedValue({ key: 'valid-key', lastValidatedAt: 1, status: 'valid' }),
        set: vi.fn(),
      },
      chromeApi,
      history: {
        add: vi.fn(),
        all: vi.fn(),
        clear: vi.fn(),
        delete: vi.fn(),
        get: vi.fn(),
        query: vi.fn(),
        setPinned: vi.fn(),
        pendingChanges: vi.fn(),
        markPushed: vi.fn(),
        applyRemote: vi.fn(),
        markAllPending: vi.fn(),
        getMeta: vi.fn(),
        setMeta: vi.fn(),
      },
      mac,
      offscreen: { ensure: vi.fn().mockResolvedValue(undefined), scheduleClose: vi.fn() } as never,
      settingsStorage: {
        get: vi.fn().mockResolvedValue(structuredClone({ ...DEFAULT_SETTINGS, micGranted: true })),
        replace: vi.fn(),
        update: vi.fn().mockResolvedValue(DEFAULT_SETTINGS),
      },
    });
    const startedGroq = () => runtimeSend.mock.calls.some(([message]) => message?.t === 'CAPTURE_START');
    return { controller, startedGroq };
  };

  const macStub = (handles: boolean, accepts = true) => ({
    shouldHandleDictation: vi.fn().mockResolvedValue(handles),
    toggleDictation: vi.fn().mockResolvedValue(accepts),
    cancelDictation: vi.fn().mockResolvedValue(true),
    sync: vi.fn().mockResolvedValue(undefined),
  });

  it('hands the toggle to the Mac app when it is connected and preferred', async () => {
    const mac = macStub(true);
    const { controller, startedGroq } = groqController(mac as never);

    const snapshot = await controller.toggle(42);

    expect(mac.toggleDictation).toHaveBeenCalledWith(42);
    expect(snapshot.state).toBe('IDLE');
    expect(startedGroq()).toBe(false);
  });

  it('records with Groq when the Mac app is not connected or not preferred', async () => {
    const mac = macStub(false);
    const { controller, startedGroq } = groqController(mac as never);

    await controller.toggle(42);

    expect(mac.toggleDictation).not.toHaveBeenCalled();
    expect(startedGroq()).toBe(true);
    await controller.cancel();
  });

  it('falls back to Groq when the Mac app refuses the toggle', async () => {
    const { controller, startedGroq } = groqController(macStub(true, false) as never);

    await controller.toggle(42);

    expect(startedGroq()).toBe(true);
    await controller.cancel();
  });

  it('finishes a browser recording in the browser even if the Mac app connects mid-way', async () => {
    const mac = macStub(false);
    const { controller } = groqController(mac as never);
    await controller.toggle(42);
    mac.shouldHandleDictation.mockResolvedValue(true);

    const snapshot = await controller.toggle(42);

    expect(mac.toggleDictation).not.toHaveBeenCalled();
    expect(snapshot.state).toBe('TRANSCRIBING');
  });

  it('resyncs the Mac link only when a settings patch touches it', async () => {
    const mac = macStub(false);
    const { controller } = groqController(mac as never);

    await controller.updateSettings({ ui: { theme: 'dark' } });
    expect(mac.sync).not.toHaveBeenCalled();
    await controller.updateSettings({ mac: { enabled: true } });
    expect(mac.sync).toHaveBeenCalledTimes(1);
  });
});
