import { createSettingsStorage } from '../lib/impl/settings-storage.js';
import { DEFAULT_SHORTCUT_BINDINGS } from '@extension/shared';
import { describe, expect, it } from 'vitest';

const createMemoryStorageArea = () => {
  const values: Record<string, unknown> = {};

  return {
    get: async (keys: string | string[]) => {
      const requested = Array.isArray(keys) ? keys : [keys];
      return Object.fromEntries(requested.flatMap(key => (key in values ? [[key, values[key]]] : [])));
    },
    set: async (next: Record<string, unknown>) => {
      Object.assign(values, next);
    },
  };
};

describe('settings storage', () => {
  it('returns defaults and merges nested updates without discarding sibling settings', async () => {
    const settings = createSettingsStorage(createMemoryStorageArea());

    await expect(settings.get()).resolves.toEqual({
      sttModel: 'whisper-large-v3-turbo',
      language: 'auto',
      vocabulary: [],
      cleanup: {
        enabled: true,
        model: 'llama-3.1-8b-instant',
        customInstruction: null,
        minWords: 10,
      },
      insertion: { mode: 'auto', trailingSpace: true },
      shortcut: { bindings: DEFAULT_SHORTCUT_BINDINGS },
      ui: { theme: 'system', showIndicator: true, linkedIntroDismissed: false },
      mac: { enabled: false, useMacApp: true, offerMeetingRecording: true },
      micGranted: false,
      onboardedAt: null,
    });

    await settings.update({ cleanup: { enabled: false }, ui: { theme: 'dark' } });

    await expect(settings.get()).resolves.toEqual({
      sttModel: 'whisper-large-v3-turbo',
      language: 'auto',
      vocabulary: [],
      cleanup: {
        enabled: false,
        model: 'llama-3.1-8b-instant',
        customInstruction: null,
        minWords: 10,
      },
      insertion: { mode: 'auto', trailingSpace: true },
      shortcut: { bindings: DEFAULT_SHORTCUT_BINDINGS },
      ui: { theme: 'dark', showIndicator: true, linkedIntroDismissed: false },
      mac: { enabled: false, useMacApp: true, offerMeetingRecording: true },
      micGranted: false,
      onboardedAt: null,
    });
  });

  it('merges a shortcut patch without disturbing the rest of the tree', async () => {
    const settings = createSettingsStorage(createMemoryStorageArea());

    await settings.update({ ui: { theme: 'dark' } });
    const next = await settings.update({
      shortcut: { bindings: { ...DEFAULT_SHORTCUT_BINDINGS, pushToTalk: ['Alt+Shift+T'], handsFree: ['Alt+H'] } },
    });

    expect(next.shortcut.bindings).toEqual({
      ...DEFAULT_SHORTCUT_BINDINGS,
      pushToTalk: ['Alt+Shift+T'],
      handsFree: ['Alt+H'],
    });
    expect(next.ui).toEqual({ theme: 'dark', showIndicator: true, linkedIntroDismissed: false });
  });

  it('repairs malformed stored bindings and keeps an intentionally cleared action empty', async () => {
    const area = createMemoryStorageArea();
    await area.set({
      'rattle.settings': { shortcut: { bindings: { pushToTalk: 'nope', cancel: [], copyLast: [42, 'Alt+K'] } } },
    });

    const { shortcut } = await createSettingsStorage(area).get();

    expect(shortcut.bindings.pushToTalk).toEqual(DEFAULT_SHORTCUT_BINDINGS.pushToTalk);
    expect(shortcut.bindings.cancel).toEqual([]);
    expect(shortcut.bindings.copyLast).toEqual(['Alt+K']);
  });

  it('merges a Rattle for Mac patch and defaults the group for older settings', async () => {
    const area = createMemoryStorageArea();
    await area.set({ 'rattle.settings': { ui: { theme: 'dark' } } });
    const settings = createSettingsStorage(area);

    expect((await settings.get()).mac).toEqual({ enabled: false, useMacApp: true, offerMeetingRecording: true });
    const next = await settings.update({ mac: { enabled: true } });

    expect(next.mac).toEqual({ enabled: true, useMacApp: true, offerMeetingRecording: true });
    expect(next.ui.theme).toBe('dark');
  });

  it('fills in the shortcut group for settings written before it existed', async () => {
    const area = createMemoryStorageArea();
    await area.set({ 'rattle.settings': { sttModel: 'whisper-large-v3', ui: { theme: 'dark' } } });

    await expect(createSettingsStorage(area).get()).resolves.toMatchObject({
      shortcut: { bindings: DEFAULT_SHORTCUT_BINDINGS },
      sttModel: 'whisper-large-v3',
    });
  });
});
