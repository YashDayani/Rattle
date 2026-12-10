/**
 * Wire types for the native-messaging link to Rattle for Mac. This module is the
 * extension's copy of docs/bridge-protocol.md in the Mac app repository: keep the
 * two in step, and keep every protocol type here rather than in its callers.
 */

// Not exported; declared first because the lint config wants exports last.
const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null;

/** Chrome's native host name; the Mac app installs a manifest for it at launch. */
export const BRIDGE_HOST_NAME = 'com.rattle.bridge';

export const BRIDGE_DEFAULT_TIMEOUT_MS = 15_000;
export const BRIDGE_LONG_TIMEOUT_MS = 90_000;

/** Limits the spec places on `BrowserContext` and `page.summarize`. */
export const CONTEXT_BEFORE_LIMIT = 1000;
export const CONTEXT_AFTER_LIMIT = 300;
export const CONTEXT_SELECTION_LIMIT = 4000;
export const PAGE_TEXT_LIMIT = 30_000;

export type DictationState = 'idle' | 'listening' | 'processing';

export type MeetingPlatform = 'meet' | 'zoom' | 'teams' | 'other';

export interface BrowserContextField {
  kind: 'input' | 'textarea' | 'contenteditable';
  label?: string;
  /** At most 1000 characters before the cursor. */
  before: string;
  /** At most 300 characters after the cursor. */
  after: string;
}

export interface BrowserContext {
  url: string;
  title: string;
  host: string;
  field?: BrowserContextField;
  /** At most 4000 characters. */
  selection?: string;
  /** The site's icon from Chrome's favicon cache: a `data:image/png;base64,` URL of a 32px PNG, under 48,000 characters. */
  favicon?: string;
}

export interface MeetingState {
  recording: boolean;
  id?: string;
  title?: string;
  /** Epoch milliseconds. */
  startedAt?: number;
  participants?: string[];
}

export interface SpeakingSample {
  name: string;
  /** Epoch milliseconds. */
  at: number;
}

export interface PageText {
  url: string;
  title: string;
  text: string;
}

export interface PersonMeeting {
  id: string;
  title: string;
  date: string;
  snippet: string;
}

/** The Style category the app picks for a site (Gmail → email, Slack → work, WhatsApp → personal). */
export type StyleCategory = 'email' | 'work' | 'personal' | 'other';

export const STYLE_CATEGORIES: readonly StyleCategory[] = ['email', 'work', 'personal', 'other'];

/** What the app did for the browser, in words for the user. */
export type ActivityFeature =
  | 'connection'
  | 'dictation'
  | 'meeting'
  | 'note'
  | 'summary'
  | 'ask'
  | 'brief'
  | 'followup';

export const ACTIVITY_FEATURES: readonly ActivityFeature[] = [
  'connection',
  'dictation',
  'meeting',
  'note',
  'summary',
  'ask',
  'brief',
  'followup',
];

export interface ActivityEntry {
  id: string;
  /** Epoch milliseconds. */
  at: number;
  feature: ActivityFeature;
  title: string;
  detail?: string;
  site?: string;
  ok: boolean;
}

/**
 * A dictation record as it crosses the bridge in `history.push` / `history.pull`.
 * `id` is the key both sides match on, so sending a record twice never adds it twice.
 */
export interface HistorySyncRecord {
  id: string;
  createdAt: number;
  /** When the user last changed it (pin); the newer side wins. */
  updatedAt: number;
  rawText: string;
  finalText: string;
  durationMs: number;
  wordCount?: number;
  language: string | null;
  /** A hostname only. */
  origin: string | null;
  pinned: boolean;
  /** Where the dictation happened. */
  source: 'chrome' | 'mac';
  model?: string;
  /** The Mac app it was dictated into, for Mac records. */
  app?: string;
  insertedOk?: boolean;
}

/** A deleted record. Deletes always win, so a tombstoned id is never re-added. */
export interface HistoryTombstone {
  id: string;
  /** Epoch milliseconds. */
  at: number;
}

export interface PersonBrief {
  name: string;
  meetings: PersonMeeting[];
}

/** Request params and result for every request type, keyed by `type`. */
/** Pages of Rattle for Mac the extension can open: dictation settings, speech model, Style, Dictionary. */
export type MacSettingsTarget = 'dictation' | 'model' | 'style' | 'dictionary';

export interface BridgeRequestMap {
  hello: {
    params: { extensionVersion: string };
    result: { appVersion: string; dictation: DictationState; meeting: MeetingState };
  };
  context: { params: BrowserContext; result: { style?: StyleCategory } };
  'dictation.toggle': { params: { context?: BrowserContext }; result: { dictation: DictationState } };
  'dictation.cancel': { params: Record<string, never>; result: Record<string, never> };
  'meeting.start': {
    params: { platform: MeetingPlatform; url: string; title?: string; participants?: string[] };
    result: MeetingState;
  };
  'meeting.update': {
    params: { title?: string; participants?: string[]; speaking?: SpeakingSample[] };
    result: Record<string, never>;
  };
  'meeting.stop': { params: Record<string, never>; result: { id?: string } };
  'meeting.status': { params: Record<string, never>; result: MeetingState };
  'note.create': {
    params: { text: string; title?: string; url?: string; pageTitle?: string };
    result: { id: string; title: string };
  };
  'page.summarize': { params: PageText; result: { id: string; title: string } };
  ask: { params: { question: string; page?: PageText }; result: { answer: string } };
  'people.brief': { params: { names: string[] }; result: { people: PersonBrief[]; brief?: string } };
  'followup.draft': {
    params: { meetingId?: string };
    result: { meetingId: string; subject: string; body: string };
  };
  /** The extension offers to record calls in its tabs, so the app's own prompt leaves browsers to it. */
  prefs: { params: { offersMeetings: boolean }; result: Record<string, never> };
  /** Adds the extension's vocabulary to the app's dictionary; words already there are skipped. */
  'dictionary.merge': { params: { words: string[] }; result: { added: number } };
  'activity.list': { params: { limit?: number }; result: { entries: ActivityEntry[] } };
  /** Brings the app forward on one of its settings pages. Apps older than 0.6.2's partner answer `unknown_type`. */
  'app.open': { params: { target: MacSettingsTarget }; result: Record<string, never> };
  'history.push': {
    params: { records: HistorySyncRecord[]; deleted: HistoryTombstone[] };
    result: { accepted: number; deleted: number; rev: number };
  };
  'history.pull': {
    params: { since: number; limit?: number };
    /** `rev` is the app's latest change stamp; below the cursor means the app's history was reset. */
    result: { records: HistorySyncRecord[]; deleted: HistoryTombstone[]; next: number; more: boolean; rev?: number };
  };
}

/** Most records in one `history.push` or `history.pull`; the app refuses larger pushes. */
export const HISTORY_SYNC_BATCH = 300;

export type BridgeRequestType = keyof BridgeRequestMap;
export type BridgeParams<K extends BridgeRequestType> = BridgeRequestMap[K]['params'];
export type BridgeResult<K extends BridgeRequestType> = BridgeRequestMap[K]['result'];

/** A request as it travels inside the extension, before an id is attached. */
export type BridgeRequest = {
  [K in BridgeRequestType]: { type: K; params: BridgeParams<K> };
}[BridgeRequestType];

/** Request types that wait on the app's AI and so get the long timeout. */
export const LONG_BRIDGE_REQUESTS: ReadonlySet<BridgeRequestType> = new Set<BridgeRequestType>([
  'ask',
  'page.summarize',
  'people.brief',
  'followup.draft',
]);

export const bridgeTimeoutFor = (type: BridgeRequestType): number =>
  LONG_BRIDGE_REQUESTS.has(type) ? BRIDGE_LONG_TIMEOUT_MS : BRIDGE_DEFAULT_TIMEOUT_MS;

/** Error codes the app sends. */
export type BridgeAppErrorCode =
  | 'bad_request'
  | 'unknown_type'
  | 'app_unavailable'
  | 'not_recording'
  | 'already_recording'
  | 'no_ai'
  | 'failed';

/** Codes the extension raises itself; never sent by the app. */
export type BridgeLocalErrorCode = 'timeout' | 'disconnected' | 'not_connected';

export type BridgeErrorCode = BridgeAppErrorCode | BridgeLocalErrorCode;

export type BridgeReply =
  | { id: string; ok: true; result: unknown }
  | { id: string; ok: false; error: string; code?: BridgeAppErrorCode };

export type BridgeEvent =
  | { event: 'context.request' }
  | { event: 'dictation.state'; dictation: DictationState }
  | ({ event: 'meeting.state' } & MeetingState)
  | { event: 'activity'; entry: ActivityEntry }
  /** The app's history changed: pull. */
  | { event: 'history.changed'; rev?: number };

export type BridgeConnectionState = 'disconnected' | 'connecting' | 'connected';

export interface BridgeStatus {
  state: BridgeConnectionState;
  appVersion?: string;
  dictation?: DictationState;
  meeting?: MeetingState;
  /** The last connection failure, as Chrome or the app reported it. */
  error?: string;
  /** Chrome found no `com.rattle.bridge` manifest: the app has never run on this machine. */
  hostMissing?: boolean;
}

/**
 * What extension pages see: the bridge status plus the two preconditions the
 * background checks before it ever opens a native port.
 */
export interface MacStatus extends BridgeStatus {
  enabled: boolean;
  permitted: boolean;
  /** The app answered an AI request with `no_ai` since the link came up. */
  aiMissing?: boolean;
}

/** A bridge result as it crosses extension contexts, where thrown errors lose their code. */
export type MacReply<T> = { ok: true; result: T } | { ok: false; error: string; code: BridgeErrorCode };

export const isBridgeReply = (value: unknown): value is BridgeReply =>
  isRecord(value) && typeof value.id === 'string' && typeof value.ok === 'boolean';

export const isActivityEntry = (value: unknown): value is ActivityEntry =>
  isRecord(value) &&
  typeof value.id === 'string' &&
  typeof value.at === 'number' &&
  typeof value.title === 'string' &&
  typeof value.ok === 'boolean' &&
  typeof value.feature === 'string' &&
  (ACTIVITY_FEATURES as readonly string[]).includes(value.feature);

/** A `context` reply's style, or undefined for an older app or an unknown value. */
export const styleFromReply = (value: unknown): StyleCategory | undefined =>
  isRecord(value) && typeof value.style === 'string' && (STYLE_CATEGORIES as readonly string[]).includes(value.style)
    ? (value.style as StyleCategory)
    : undefined;

/** "Email style", as the in-page pill and activity rows say it. `other` has no label. */
export const styleLabel = (style: StyleCategory | undefined): string | undefined => {
  switch (style) {
    case 'email':
      return 'Email style';
    case 'work':
      return 'Work style';
    case 'personal':
      return 'Personal style';
    default:
      return undefined;
  }
};

export const isBridgeEvent = (value: unknown): value is BridgeEvent => {
  if (!isRecord(value) || typeof value.event !== 'string') return false;
  switch (value.event) {
    case 'context.request':
      return true;
    case 'dictation.state':
      return typeof value.dictation === 'string';
    case 'meeting.state':
      return typeof value.recording === 'boolean';
    case 'activity':
      return isActivityEntry(value.entry);
    case 'history.changed':
      return true;
    default:
      return false;
  }
};

/** The `MeetingState` carried by a `meeting.state` event, without the `event` key. */
export const meetingStateFromEvent = (event: Extract<BridgeEvent, { event: 'meeting.state' }>): MeetingState => {
  const state: Record<string, unknown> & { event?: string } = { ...event };
  delete state.event;
  return state as unknown as MeetingState;
};

/** Normalises whitespace in visible page text and caps it at the `page.summarize` limit. */
export const capPageText = (raw: string): string =>
  raw
    .replace(/[ \t\f\v]+/g, ' ')
    .replace(/\n\s*\n\s*/g, '\n\n')
    .trim()
    .slice(0, PAGE_TEXT_LIMIT);

export const hostMissingError = (message: string | undefined): boolean =>
  Boolean(message && /native messaging host not found/i.test(message));
