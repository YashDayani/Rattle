import { cloneDefaultBindings, SHORTCUT_ACTIONS } from '@extension/shared';
import type { LocalStorageArea } from './api-key-storage.js';
import type { Settings, SettingsPatch, ShortcutBindings } from '@extension/shared';

interface SettingsStorage {
  get(): Promise<Settings>;
  update(patch: SettingsPatch): Promise<Settings>;
  replace(settings: Settings): Promise<void>;
}

const DEFAULT_SETTINGS: Settings = {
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
  shortcut: { bindings: cloneDefaultBindings() },
  ui: { theme: 'system', showIndicator: true, linkedIntroDismissed: false },
  mac: { enabled: false, useMacApp: true, offerMeetingRecording: true },
  micGranted: false,
  onboardedAt: null,
};

const SETTINGS_STORAGE_KEY = 'rattle.settings';

const getChromeLocalStorage = (): LocalStorageArea => {
  const area = globalThis.chrome?.storage?.local;
  if (!area) throw new Error('Chrome local storage is unavailable in this context.');
  return area;
};

/** Keeps every action present and drops anything that is not a chord string. */
const toBindings = (candidate: unknown, base: ShortcutBindings): ShortcutBindings => {
  const next = cloneDefaultBindings();
  const source = typeof candidate === 'object' && candidate !== null ? (candidate as Record<string, unknown>) : {};

  for (const action of SHORTCUT_ACTIONS) {
    const value = source[action] ?? base[action];
    next[action] = Array.isArray(value)
      ? value.filter((chord): chord is string => typeof chord === 'string' && Boolean(chord.trim()))
      : next[action];
  }

  return next;
};

const toSettings = (candidate: unknown): Settings => {
  if (!candidate || typeof candidate !== 'object') return structuredClone(DEFAULT_SETTINGS);
  const value = candidate as Partial<Settings>;

  return {
    ...DEFAULT_SETTINGS,
    ...value,
    vocabulary: Array.isArray(value.vocabulary)
      ? value.vocabulary.filter((word): word is string => typeof word === 'string' && Boolean(word.trim()))
      : [],
    cleanup: { ...DEFAULT_SETTINGS.cleanup, ...value.cleanup },
    insertion: { ...DEFAULT_SETTINGS.insertion, ...value.insertion },
    shortcut: { bindings: toBindings(value.shortcut?.bindings, DEFAULT_SETTINGS.shortcut.bindings) },
    ui: { ...DEFAULT_SETTINGS.ui, ...value.ui },
    mac: { ...DEFAULT_SETTINGS.mac, ...value.mac },
  };
};

export const createSettingsStorage = (area: LocalStorageArea = getChromeLocalStorage()): SettingsStorage => ({
  async get() {
    return toSettings((await area.get(SETTINGS_STORAGE_KEY))[SETTINGS_STORAGE_KEY]);
  },

  async update(patch) {
    const current = await this.get();
    const next: Settings = {
      ...current,
      ...patch,
      vocabulary: patch.vocabulary ?? current.vocabulary,
      cleanup: { ...current.cleanup, ...patch.cleanup },
      insertion: { ...current.insertion, ...patch.insertion },
      shortcut: { bindings: toBindings(patch.shortcut?.bindings, current.shortcut.bindings) },
      ui: { ...current.ui, ...patch.ui },
      mac: { ...current.mac, ...patch.mac },
    };
    await this.replace(next);
    return next;
  },

  async replace(settings) {
    await area.set({ [SETTINGS_STORAGE_KEY]: settings });
  },
});

export const getSettingsStorage = (): SettingsStorage => createSettingsStorage();

export { DEFAULT_SETTINGS };
export type { SettingsStorage };
