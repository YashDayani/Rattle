import type { ShortcutBindings } from './shortcut.js';

export const STT_MODELS = ['whisper-large-v3', 'whisper-large-v3-turbo'] as const;

export type SttModel = (typeof STT_MODELS)[number];

export interface CleanupSettings {
  enabled: boolean;
  model: string;
  customInstruction: string | null;
  minWords: number;
}

export interface InsertionSettings {
  mode: 'auto' | 'clipboard-only';
  trailingSpace: boolean;
}

export interface ShortcutSettings {
  /**
   * In-page key chords per action, in the grammar of `parseShortcut`. These work
   * wherever the content script runs; the Chrome-owned global command is
   * separate and always toggles hands-free dictation.
   */
  bindings: ShortcutBindings;
}
export interface UiSettings {
  theme: 'light' | 'dark' | 'system';
  showIndicator: boolean;
  /** The popup's one-time "You're linked" card was dismissed. */
  linkedIntroDismissed: boolean;
}

export interface MacSettings {
  /** The user connected Rattle for Mac; the background opens no native port until this is on. */
  enabled: boolean;
  /** Hand dictation to the Mac app whenever it is connected, instead of recording in the browser. */
  useMacApp: boolean;
  /** Offer to record a detected Meet, Zoom or Teams call in the Mac app. */
  offerMeetingRecording: boolean;
}

export interface Settings {
  sttModel: SttModel;
  language: string | 'auto';
  vocabulary: string[];
  cleanup: CleanupSettings;
  insertion: InsertionSettings;
  shortcut: ShortcutSettings;
  ui: UiSettings;
  mac: MacSettings;
  micGranted: boolean;
  onboardedAt: number | null;
}

export interface SettingsPatch {
  sttModel?: SttModel;
  language?: string | 'auto';
  vocabulary?: string[];
  cleanup?: Partial<CleanupSettings>;
  insertion?: Partial<InsertionSettings>;
  shortcut?: Partial<ShortcutSettings>;
  ui?: Partial<UiSettings>;
  mac?: Partial<MacSettings>;
  micGranted?: boolean;
  onboardedAt?: number | null;
}

export interface ApiKeyState {
  key: string | null;
  lastValidatedAt: number | null;
  status: 'unset' | 'valid' | 'invalid' | 'unchecked';
}

export interface TranscriptRecord {
  id: string;
  createdAt: number;
  rawText: string;
  finalText: string;
  /** The Groq model for Chrome dictation; `mac` for dictation done in Rattle for Mac. */
  model: SttModel | 'mac';
  durationMs: number;
  wordCount: number;
  language: string | null;
  /** A hostname only. Never persist a full page URL or title. */
  origin: string | null;
  insertedOk: boolean;
  pinned: boolean;
  /** When the user last changed it (pin), epoch ms. Missing on records saved before sync. */
  updatedAt?: number;
  /** Where the dictation happened. Missing means this browser. */
  source?: 'chrome' | 'mac';
  /** The Mac app it was dictated into, for Mac records. */
  app?: string;
}

export interface HistoryFilters {
  pinned?: boolean;
  models?: TranscriptRecord['model'][];
  dateFrom?: number;
  dateTo?: number;
  origin?: string | null;
}

export interface HistoryQueryResult {
  records: TranscriptRecord[];
  nextCursor?: string;
}

export type InsertStrategy = 'native-input' | 'contenteditable' | 'clipboard-fallback';

export type SessionState =
  | 'IDLE'
  | 'ARMING'
  | 'RECORDING'
  | 'FINALIZING'
  | 'TRANSCRIBING'
  | 'CLEANING'
  | 'INSERTING'
  | 'PERSISTING'
  | 'ERROR'
  | 'RATE_LIMITED'
  | 'BAD_KEY';

export interface TranscriptResult {
  text: string;
  language: string | null;
}

export type GroqErrorCode =
  | 'BAD_KEY'
  | 'AUDIO_TOO_LARGE'
  | 'RATE_LIMITED'
  | 'FLEX_CAPACITY'
  | 'SERVER_ERROR'
  | 'NETWORK_ERROR'
  | 'REQUEST_FAILED';

export interface SessionTranscript {
  text: string;
  rawText?: string;
  durationMs?: number;
  language?: string | null;
  insertedOk?: boolean;
}

export interface SessionSnapshot {
  state: SessionState;
  tabId: number | null;
  frameId: number | null;
  startedAt: number | null;
  detail?: string;
  lastTranscript?: SessionTranscript | null;
}

export interface TargetInfo {
  tagName?: string;
  isContentEditable?: boolean;
}
