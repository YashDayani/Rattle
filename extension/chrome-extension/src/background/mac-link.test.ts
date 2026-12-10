import { BridgeError } from './bridge.js';
import { MacLink } from './mac-link.js';
import { createActivityStorage, DEFAULT_SETTINGS } from '@extension/storage';
import { describe, expect, it, vi } from 'vitest';
import type { NativeBridge } from './bridge.js';
import type { BridgeStatus, Settings } from '@extension/shared';

const makeBridge = (status: BridgeStatus = { state: 'connected', appVersion: '1.0', dictation: 'idle' }) => {
  const bridge = {
    status,
    enabled: true,
    start: vi.fn(),
    stop: vi.fn(),
    ensureConnected: vi.fn(),
    onStatus: vi.fn(() => () => undefined),
    onEvent: vi.fn(() => () => undefined),
    updateMeeting: vi.fn(meeting => (bridge.status = { ...bridge.status, meeting })),
    request: vi.fn(async (...args: [type: string, params?: unknown]): Promise<unknown> => {
      const [type] = args;
      if (type === 'meeting.start') return { recording: true, id: 'm1' };
      return {};
    }),
  };
  return bridge;
};

const makeChrome = () => ({
  action: {
    setBadgeText: vi.fn().mockResolvedValue(undefined),
    setBadgeBackgroundColor: vi.fn().mockResolvedValue(undefined),
    setTitle: vi.fn().mockResolvedValue(undefined),
    setBadgeTextColor: vi.fn().mockResolvedValue(undefined),
  },
  contextMenus: { removeAll: vi.fn().mockResolvedValue(undefined), create: vi.fn() },
  permissions: { contains: vi.fn().mockResolvedValue(true) },
  runtime: { sendMessage: vi.fn().mockResolvedValue(undefined), lastError: undefined },
  scripting: { executeScript: vi.fn() },
  tabs: {
    get: vi.fn().mockResolvedValue({ id: 5, url: 'https://mail.google.com/mail/u/0/#inbox', title: 'Inbox' }),
    query: vi.fn().mockResolvedValue([{ id: 5, url: 'https://mail.google.com/mail/u/0/#inbox', title: 'Inbox' }]),
    sendMessage: vi.fn().mockResolvedValue({
      url: 'https://mail.google.com/compose-frame',
      title: 'frame',
      host: 'mail.google.com',
      field: { kind: 'contenteditable', label: 'Message Body', before: 'Hi Sam,', after: '' },
    }),
  },
});

/** In-memory `chrome.storage.local` stand-in for the activity log. */
const makeArea = () => {
  const data: Record<string, unknown> = {};
  return {
    data,
    get: vi.fn(async (key: string) => ({ [key]: data[key] })),
    set: vi.fn(async (items: Record<string, unknown>) => void Object.assign(data, items)),
    remove: vi.fn(async (key: string) => void delete data[key]),
  };
};

const setup = (
  options: {
    settings?: Partial<Settings['mac']>;
    status?: BridgeStatus;
    targetFrame?: number | null;
    favicon?: string;
  } = {},
) => {
  const bridge = makeBridge(options.status);
  const chromeApi = makeChrome();
  const activityStorage = createActivityStorage(makeArea() as never);
  const settings = { ...DEFAULT_SETTINGS, mac: { ...DEFAULT_SETTINGS.mac, enabled: true, ...options.settings } };
  const link = new MacLink({
    bridge: bridge as unknown as NativeBridge,
    chromeApi: chromeApi as unknown as typeof chrome,
    settingsStorage: { get: vi.fn().mockResolvedValue(settings), update: vi.fn(), replace: vi.fn() },
    targetFrame: () => options.targetFrame ?? null,
    activityStorage,
    now: () => 1_700_000_000_000,
    favicons: options.favicon === undefined ? null : { dataUrl: vi.fn().mockResolvedValue(options.favicon) },
  });
  return { activityStorage, bridge, chromeApi, link };
};

describe('MacLink connection', () => {
  it('opens the bridge and shows the menus only when enabled and permitted', async () => {
    const on = setup();
    await on.link.sync();
    expect(on.bridge.start).toHaveBeenCalled();
    expect(on.chromeApi.contextMenus.create).toHaveBeenCalledTimes(2);
    expect(on.link.status()).toMatchObject({ enabled: true, permitted: true, state: 'connected' });

    const off = setup({ settings: { enabled: false } });
    await off.link.sync();
    expect(off.bridge.stop).toHaveBeenCalled();
    expect(off.chromeApi.contextMenus.create).not.toHaveBeenCalled();

    const unpermitted = setup();
    unpermitted.chromeApi.permissions.contains.mockResolvedValue(false);
    await unpermitted.link.sync();
    expect(unpermitted.bridge.stop).toHaveBeenCalled();
  });
});

describe('MacLink meeting prompt ownership', () => {
  const prefsSent = (bridge: ReturnType<typeof makeBridge>) =>
    bridge.request.mock.calls.filter(([type]) => type === 'prefs').map(([, params]) => params);

  it('tells the app it offers browser calls, so the app leaves those to the tab', async () => {
    const on = setup();
    await on.link.sync();
    await vi.waitFor(() => expect(prefsSent(on.bridge)).toEqual([{ offersMeetings: true }]));
  });

  it('says no when the offer is off or it has no website access, so the app keeps offering', async () => {
    const off = setup({ settings: { offerMeetingRecording: false } });
    await off.link.sync();
    await vi.waitFor(() => expect(prefsSent(off.bridge)).toEqual([{ offersMeetings: false }]));

    const noAccess = setup();
    noAccess.chromeApi.permissions.contains.mockImplementation(async (p: { origins?: string[] }) => !p.origins);
    await noAccess.link.sync();
    await vi.waitFor(() => expect(prefsSent(noAccess.bridge)).toEqual([{ offersMeetings: false }]));
  });
});

describe('MacLink vocabulary merge', () => {
  const withStorage = (vocabulary: string[], sentBefore?: string[]) => {
    const harness = setup();
    const data: Record<string, unknown> = sentBefore ? { 'rattle.vocabularySentToMac': sentBefore } : {};
    Object.assign(harness.chromeApi, {
      storage: {
        local: {
          get: vi.fn(async (key: string) => ({ [key]: data[key] })),
          set: vi.fn(async (items: Record<string, unknown>) => void Object.assign(data, items)),
        },
      },
    });
    harness.link = new MacLink({
      bridge: harness.bridge as never,
      chromeApi: harness.chromeApi as unknown as typeof chrome,
      settingsStorage: {
        get: vi.fn().mockResolvedValue({ ...DEFAULT_SETTINGS, vocabulary }),
        update: vi.fn(),
        replace: vi.fn(),
      },
      targetFrame: () => null,
      activityStorage: harness.activityStorage,
      now: () => 1_700_000_000_000,
      favicons: null,
    });
    harness.bridge.request.mockImplementation(async (type: string) =>
      type === 'dictionary.merge' ? { added: 1 } : {},
    );
    return { ...harness, data };
  };
  const merges = (bridge: ReturnType<typeof makeBridge>) =>
    bridge.request.mock.calls.filter(([type]) => type === 'dictionary.merge').map(([, params]) => params);

  it('sends only words never sent before, and remembers them once the app took them', async () => {
    const h = withStorage(['Groq', 'pnpm', ' '], ['groq']);
    await h.link.mergeVocabulary();
    expect(merges(h.bridge)).toEqual([{ words: ['pnpm'] }]);
    expect(h.data['rattle.vocabularySentToMac']).toEqual(['groq', 'pnpm']);

    await h.link.mergeVocabulary();
    expect(merges(h.bridge)).toHaveLength(1);
  });

  it('keeps the words for next time when the app could not take them', async () => {
    const h = withStorage(['pnpm']);
    h.bridge.request.mockRejectedValue(new BridgeError('Unknown request', 'unknown_type'));
    await h.link.mergeVocabulary();
    expect(h.data['rattle.vocabularySentToMac']).toBeUndefined();
  });
});

describe('MacLink dictation routing', () => {
  it('takes dictation only when connected and preferred', async () => {
    expect(await setup().link.shouldHandleDictation()).toBe(true);
    expect(await setup({ settings: { useMacApp: false } }).link.shouldHandleDictation()).toBe(false);
    expect(await setup({ status: { state: 'connecting' } }).link.shouldHandleDictation()).toBe(false);
  });

  it('sends dictation.toggle with the focused frame’s context under the tab’s own url', async () => {
    const { bridge, chromeApi, link } = setup({ targetFrame: 3 });

    expect(await link.toggleDictation(5)).toBe(true);

    const context = {
      url: 'https://mail.google.com/mail/u/0/#inbox',
      title: 'Inbox',
      host: 'mail.google.com',
      field: { kind: 'contenteditable', label: 'Message Body', before: 'Hi Sam,', after: '' },
    };
    expect(chromeApi.tabs.sendMessage).toHaveBeenCalledWith(5, { t: 'CONTEXT_GET' }, { frameId: 3 });
    expect(bridge.request.mock.calls).toEqual([
      ['context', context],
      ['dictation.toggle', { context }],
    ]);
  });

  it('still sends page identity when the page has no content script', async () => {
    const { bridge, chromeApi, link } = setup();
    chromeApi.tabs.sendMessage.mockRejectedValue(new Error('Receiving end does not exist.'));

    await link.toggleDictation(5);

    expect(bridge.request).toHaveBeenCalledWith('dictation.toggle', {
      context: { url: 'https://mail.google.com/mail/u/0/#inbox', title: 'Inbox', host: 'mail.google.com' },
    });
  });

  it('adds the site icon, for the app’s Flow Bar, when Chrome has one', async () => {
    const favicon = 'data:image/png;base64,iVBORw0KGgo=';
    const { bridge, link } = setup({ favicon });

    await link.toggleDictation(5);

    expect(bridge.request).toHaveBeenCalledWith('context', expect.objectContaining({ favicon }));
  });

  it('reports a failed start so the caller can fall back to browser dictation', async () => {
    const { bridge, link } = setup();
    bridge.request.mockRejectedValue(new Error('timeout'));
    expect(await link.toggleDictation(5)).toBe(false);
  });

  it('stops app dictation without context, and never falls back while the app is listening', async () => {
    const { bridge, chromeApi, link } = setup({ status: { state: 'connected', dictation: 'listening' } });
    bridge.request.mockRejectedValue(new Error('timeout'));

    expect(await link.toggleDictation(5)).toBe(true);
    expect(chromeApi.tabs.sendMessage).not.toHaveBeenCalled();
    expect(bridge.request.mock.calls).toEqual([['dictation.toggle', {}]]);
  });

  it('answers context.request with the active tab’s context', async () => {
    const { bridge, chromeApi, link } = setup();

    await link.handleEvent({ event: 'context.request' });

    expect(chromeApi.tabs.query).toHaveBeenCalledWith({ active: true, lastFocusedWindow: true });
    expect(bridge.request).toHaveBeenCalledWith('context', expect.objectContaining({ host: 'mail.google.com' }));
  });
});

describe('MacLink meetings', () => {
  const detected = { t: 'MEETING_DETECTED', platform: 'meet', url: 'https://meet.google.com/abc-defg-hij' } as const;
  const start = { ...detected, t: 'MEETING_START' as const, title: 'Sync', participants: ['Ana'] };

  it('offers recording only when connected, enabled and not already recording', async () => {
    expect(await setup().link.meetingDetected(7, detected)).toEqual({ offer: true, recordingHere: false });
    expect(await setup({ settings: { offerMeetingRecording: false } }).link.meetingDetected(7, detected)).toEqual({
      offer: false,
      recordingHere: false,
    });
    expect(await setup({ status: { state: 'disconnected' } }).link.meetingDetected(7, detected)).toEqual({
      offer: false,
      recordingHere: false,
    });
  });

  it('starts, forwards updates only from the recording tab, and stops when that tab closes', async () => {
    const { bridge, link } = setup();
    const reply = await link.meetingStart(7, start);

    expect(reply).toEqual({ ok: true, result: { recording: true, id: 'm1' } });
    expect(bridge.request).toHaveBeenCalledWith('meeting.start', {
      platform: 'meet',
      url: detected.url,
      title: 'Sync',
      participants: ['Ana'],
    });

    await link.meetingUpdate(8, { t: 'MEETING_UPDATE', participants: ['Other'] });
    await link.meetingUpdate(7, {
      t: 'MEETING_UPDATE',
      participants: ['Ana', 'Bo'],
      speaking: [{ name: 'Bo', at: 1 }],
    });
    expect(bridge.request).toHaveBeenCalledTimes(2);
    expect(bridge.request).toHaveBeenLastCalledWith('meeting.update', {
      title: undefined,
      participants: ['Ana', 'Bo'],
      speaking: [{ name: 'Bo', at: 1 }],
    });

    await link.tabClosed(8);
    expect(bridge.request).not.toHaveBeenCalledWith('meeting.stop', {});
    await link.tabClosed(7);
    expect(bridge.request).toHaveBeenCalledWith('meeting.stop', {});
    expect(link.meetingTab).toBeNull();
  });

  it('stops when the recording tab leaves the meeting site, not on in-site navigation', async () => {
    const { bridge, link } = setup();
    await link.meetingStart(7, start);

    await link.tabNavigated(7, 'https://meet.google.com/landing');
    expect(bridge.request).not.toHaveBeenCalledWith('meeting.stop', {});
    await link.tabNavigated(7, 'https://example.com/');
    expect(bridge.request).toHaveBeenCalledWith('meeting.stop', {});
  });

  it('attaches to a recording the app started, without ever stopping it', async () => {
    const { bridge, link } = setup({ status: { state: 'connected', meeting: { recording: true, id: 'app' } } });

    expect(await link.meetingDetected(7, detected)).toEqual({ offer: false, recordingHere: true });
    await link.meetingEnded(7);

    expect(bridge.request).not.toHaveBeenCalledWith('meeting.stop', {});
  });

  it('tells the recording tab when the app stops the meeting', async () => {
    const { chromeApi, link } = setup();
    await link.meetingStart(7, start);

    await link.handleEvent({ event: 'meeting.state', recording: false });

    expect(chromeApi.tabs.sendMessage).toHaveBeenCalledWith(7, {
      t: 'MEETING_STATE',
      state: { recording: false },
      here: true,
    });
    expect(link.meetingTab).toBeNull();
  });
});

describe('MacLink page text', () => {
  it('reads the active page with an injected function and caps it', async () => {
    const { chromeApi, link } = setup();
    chromeApi.scripting.executeScript.mockResolvedValue([
      { result: { url: 'https://a.test/', title: 'A', text: 'x'.repeat(40_000) } },
    ]);

    const reply = await link.activePageText();

    expect(reply.ok && reply.result.text.length).toBe(30_000);
  });
});

const flush = () => new Promise(resolve => setTimeout(resolve, 0));

describe('MacLink style and activity', () => {
  it('passes the Style the app picked to the tab while it listens, then clears it', async () => {
    const { bridge, chromeApi, link } = setup();
    bridge.request.mockImplementation(async (type: string) => (type === 'context' ? { style: 'email' } : {}));

    await link.handleEvent({ event: 'context.request' });
    await link.handleEvent({ event: 'dictation.state', dictation: 'listening' });
    await link.handleEvent({ event: 'dictation.state', dictation: 'idle' });
    await link.handleEvent({ event: 'dictation.state', dictation: 'listening' });

    const frames = chromeApi.tabs.sendMessage.mock.calls.filter(
      ([, message]) => (message as { t: string }).t === 'MAC_DICTATION',
    );
    expect(frames).toEqual([
      [5, { t: 'MAC_DICTATION', state: 'listening', style: 'email' }, { frameId: 0 }],
      [5, { t: 'MAC_DICTATION', state: 'idle', style: 'email' }, { frameId: 0 }],
    ]);
  });

  it('mirrors the app’s dictation on the toolbar badge', async () => {
    const { chromeApi, link } = setup();
    await link.handleEvent({ event: 'dictation.state', dictation: 'listening' });
    expect(chromeApi.action.setBadgeText).toHaveBeenLastCalledWith({ text: '●' });
    expect(chromeApi.action.setTitle).toHaveBeenLastCalledWith({ title: 'Rattle for Mac is listening' });
    await link.handleEvent({ event: 'dictation.state', dictation: 'processing' });
    expect(chromeApi.action.setBadgeText).toHaveBeenLastCalledWith({ text: '…' });
    await link.handleEvent({ event: 'dictation.state', dictation: 'idle' });
    expect(chromeApi.action.setBadgeText).toHaveBeenLastCalledWith({ text: '' });
  });

  it('loads the page scripts into a tab that lacks them, then shows the pill', async () => {
    const { bridge, chromeApi, link } = setup();
    bridge.request.mockImplementation(async (type: string) => (type === 'context' ? { style: 'email' } : {}));
    chromeApi.scripting.executeScript.mockResolvedValue([{ frameId: 0 }]);
    // CONTEXT_GET and the first MAC_DICTATION find no receiver; after injection they do.
    let injected = false;
    chromeApi.scripting.executeScript.mockImplementation(async () => {
      injected = true;
      return [{ frameId: 0 }];
    });
    chromeApi.tabs.sendMessage.mockImplementation(async (_tab: number, message: { t: string }) => {
      if (!injected) throw new Error('Could not establish connection. Receiving end does not exist.');
      return message.t === 'CONTEXT_GET'
        ? { url: 'https://mail.google.com/', title: 'Inbox', host: 'mail.google.com' }
        : undefined;
    });

    await link.handleEvent({ event: 'context.request' });
    expect(chromeApi.scripting.executeScript).toHaveBeenCalled();
    expect(bridge.request).toHaveBeenCalledWith('context', expect.objectContaining({ host: 'mail.google.com' }));

    injected = false;
    chromeApi.scripting.executeScript.mockClear();
    await link.handleEvent({ event: 'dictation.state', dictation: 'listening' });
    await flush();
    await flush();
    expect(chromeApi.scripting.executeScript).toHaveBeenCalled();
    expect(chromeApi.tabs.sendMessage).toHaveBeenLastCalledWith(
      5,
      { t: 'MAC_DICTATION', state: 'listening', style: 'email' },
      { frameId: 0 },
    );
  });

  it('notes when the app dictated without the page because Chrome hid it', async () => {
    const { activityStorage, chromeApi, link } = setup();
    chromeApi.tabs.query.mockResolvedValue([{ id: 7 }]);
    chromeApi.tabs.get.mockResolvedValue({ id: 7 });
    chromeApi.tabs.sendMessage.mockRejectedValue(new Error('no receiver'));
    chromeApi.scripting.executeScript.mockRejectedValue(new Error('no access'));
    await link.handleEvent({ event: 'context.request' });
    await link.handleEvent({ event: 'context.request' });
    await flush();
    const entries = (await activityStorage.list()).filter(e => e.title === 'Rattle for Mac dictated without the page');
    expect(entries.map(e => e.title)).toEqual(['Rattle for Mac dictated without the page']);
    expect(entries[0]).toMatchObject({ ok: false });
  });

  it('logs the context it sent and rebroadcasts the app’s own activity as Mac entries', async () => {
    const { activityStorage, bridge, chromeApi, link } = setup();
    bridge.request.mockImplementation(async (type: string) => (type === 'context' ? { style: 'work' } : {}));

    await link.handleEvent({ event: 'context.request' });
    await flush();
    const [entry] = await activityStorage.list();
    expect(entry).toMatchObject({
      feature: 'dictation',
      title: 'Sent mail.google.com to Rattle for Mac for context',
      site: 'mail.google.com',
      ok: true,
    });
    expect(entry?.detail).toContain('Work style');

    const macEntry = { id: 'a1', at: 1, feature: 'note' as const, title: 'Saved a note', ok: true };
    await link.handleEvent({ event: 'activity', entry: macEntry });
    expect(chromeApi.runtime.sendMessage).toHaveBeenCalledWith({
      t: 'ACTIVITY_ADDED',
      item: { ...macEntry, source: 'mac' },
    });
    // The app's entries are not copied into the extension's own log.
    expect(await activityStorage.list()).toHaveLength(1);
  });

  it('stops a recording on request, tells the tab, and logs it', async () => {
    const { activityStorage, bridge, chromeApi, link } = setup();
    await link.meetingStart(7, {
      t: 'MEETING_START',
      platform: 'meet',
      url: 'https://meet.google.com/abc-defg-hij',
      title: 'Sync',
      participants: [],
    });

    const reply = await link.meetingStop();
    await flush();

    expect(reply.ok).toBe(true);
    expect(bridge.request).toHaveBeenCalledWith('meeting.stop', {});
    expect(bridge.updateMeeting).toHaveBeenCalledWith({ recording: false });
    expect(chromeApi.tabs.sendMessage).toHaveBeenCalledWith(7, {
      t: 'MEETING_STATE',
      state: { recording: false },
      here: true,
    });
    expect(link.meetingTab).toBeNull();
    expect((await activityStorage.list()).map(item => item.title)).toContain('Stopped recording from Chrome');
  });

  it('remembers a missing AI model from no_ai replies', async () => {
    const { bridge, link } = setup();
    const error = new BridgeError('No AI model', 'no_ai');
    bridge.request.mockRejectedValue(error);

    await link.request({ type: 'ask', params: { question: 'What did we decide?' } } as never);

    expect(link.status().aiMissing).toBe(true);
  });
});
