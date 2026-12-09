import type { ActivityItem } from './activity.js';
import type {
  ActivityEntry,
  BridgeParams,
  BridgeRequest,
  BridgeRequestType,
  BridgeResult,
  BrowserContext,
  MacReply,
  MacStatus,
  MeetingPlatform,
  MeetingState,
  PageText,
  SpeakingSample,
  StyleCategory,
  DictationState,
} from './bridge-protocol.js';
import type {
  GroqErrorCode,
  HistoryFilters,
  HistoryQueryResult,
  InsertStrategy,
  SessionSnapshot,
  SessionState,
  Settings,
  SettingsPatch,
  SttModel,
  TargetInfo,
  TranscriptRecord,
} from './domain.js';
import type { ShortcutBindings } from './shortcut.js';

/**
 * One-shot messages passed between extension contexts. High-frequency capture
 * levels and session-state broadcasts should use a runtime Port instead.
 */
type Msg =
  | { t: 'SESSION_TOGGLE'; tabId?: number }
  | { t: 'SESSION_CANCEL' }
  | { t: 'SESSION_GET' }
  | { t: 'KEY_VALIDATE'; key: string }
  | { t: 'SETTINGS_GET' }
  | { t: 'SETTINGS_UPDATE'; patch: SettingsPatch }
  | { t: 'MIC_STATUS' }
  | { t: 'SHORTCUT_GET' }
  | { t: 'LAST_TRANSCRIPT'; op: 'paste' | 'copy' }
  | { t: 'TARGET_READY'; tabId?: number; frameId?: number; target?: TargetInfo | null }
  | { t: 'TARGET_PROBE' }
  | { t: 'HISTORY_QUERY'; q: string; filters: HistoryFilters; cursor?: string }
  | { t: 'HISTORY_MUTATE'; op: 'pin' | 'delete' | 'clear'; id?: string }
  | { t: 'HISTORY_EXPORT' }
  | { t: 'REINSERT'; id: string }
  | { t: 'CAPTURE_START'; apiKey: string; model: SttModel; language?: string; prompt?: string }
  | { t: 'CAPTURE_STOP' }
  | { t: 'CAPTURE_ABORT' }
  | { t: 'CAPTURE_LEVEL'; rms: number }
  | { t: 'CAPTURE_RESULT'; text: string; durationMs: number; language: string | null }
  | { t: 'CAPTURE_ERROR'; code: GroqErrorCode; detail?: string }
  | { t: 'INSERT_TEXT'; text: string; trailingSpace: boolean }
  | { t: 'INDICATOR'; state: SessionState; rms?: number }
  | { t: 'INSERT_RESULT'; ok: boolean; strategy: InsertStrategy | null }
  | { t: 'SESSION_STATE'; snapshot: SessionSnapshot }
  // Rattle for Mac: extension pages → background.
  | { t: 'MAC_STATUS' }
  | { t: 'MAC_CONNECT' }
  | { t: 'MAC_REQUEST'; request: BridgeRequest }
  | { t: 'ACTIVE_PAGE_GET' }
  /** The extension's own activity log, newest first. */
  | { t: 'ACTIVITY_GET' }
  // Rattle for Mac: background → extension pages (broadcast).
  | { t: 'MAC_STATUS_CHANGED'; status: MacStatus }
  /** A new activity row, from the app (`activity` event) or the extension. */
  | { t: 'ACTIVITY_ADDED'; item: ActivityItem }
  /** History changed from a sync with Rattle for Mac: lists should reload. */
  | { t: 'HISTORY_CHANGED' }
  // Background → content UI (top frame): the app's dictation, mirrored in the page that gave it context.
  | { t: 'MAC_DICTATION'; state: DictationState; style?: StyleCategory }
  // Background → content script.
  | { t: 'CONTEXT_GET' }
  | { t: 'PAGE_TEXT_GET' }
  | { t: 'TOAST'; text: string }
  | { t: 'MEETING_STATE'; state: MeetingState; here: boolean }
  // Content script (meeting watcher) → background.
  | { t: 'MEETING_DETECTED'; platform: MeetingPlatform; url: string; title?: string }
  | { t: 'MEETING_START'; platform: MeetingPlatform; url: string; title?: string; participants?: string[] }
  | { t: 'MEETING_UPDATE'; title?: string; participants?: string[]; speaking?: SpeakingSample[] }
  | { t: 'MEETING_ENDED' }
  /** The in-page prompt was shown or dismissed (accepting it is MEETING_START). */
  | { t: 'MEETING_PROMPT'; outcome: 'shown' | 'dismissed'; platform: MeetingPlatform; url: string }
  /** The in-page badge's Stop button. */
  | { t: 'MEETING_STOP' };

/** Whether a detected call should get the "Record this meeting?" prompt, and whether this tab is already recording. */
interface MeetingOffer {
  offer: boolean;
  recordingHere: boolean;
  /** When the app's recording began, for the badge's timer. */
  startedAt?: number;
}

/** `shortcut` is Chrome's global command binding; `bindings` are the in-page chords. */
interface ShortcutConfig {
  bindings: ShortcutBindings;
  shortcut: string | null;
}

interface MessageResponseMap {
  SESSION_TOGGLE: SessionSnapshot;
  SESSION_CANCEL: SessionSnapshot;
  SESSION_GET: SessionSnapshot;
  KEY_VALIDATE: { valid: boolean };
  SETTINGS_GET: Settings;
  SETTINGS_UPDATE: Settings;
  MIC_STATUS: { granted: boolean };
  TARGET_READY: void;
  TARGET_PROBE: { hasTarget: boolean };
  SHORTCUT_GET: ShortcutConfig;
  LAST_TRANSCRIPT: { ok: boolean; text?: string };
  HISTORY_QUERY: HistoryQueryResult;
  HISTORY_MUTATE: void;
  HISTORY_EXPORT: TranscriptRecord[];
  REINSERT: { ok: boolean };
  CAPTURE_START: void;
  CAPTURE_STOP: void;
  CAPTURE_ABORT: void;
  CAPTURE_LEVEL: void;
  CAPTURE_RESULT: void;
  CAPTURE_ERROR: void;
  INSERT_TEXT: void;
  INDICATOR: void;
  INSERT_RESULT: void;
  SESSION_STATE: void;
  MAC_STATUS: MacStatus;
  MAC_CONNECT: MacStatus;
  MAC_REQUEST: MacReply<unknown>;
  ACTIVE_PAGE_GET: MacReply<PageText>;
  ACTIVITY_GET: ActivityEntry[];
  MAC_STATUS_CHANGED: void;
  ACTIVITY_ADDED: void;
  HISTORY_CHANGED: void;
  MAC_DICTATION: void;
  CONTEXT_GET: BrowserContext | null;
  PAGE_TEXT_GET: PageText;
  TOAST: void;
  MEETING_STATE: void;
  MEETING_DETECTED: MeetingOffer;
  MEETING_START: MacReply<MeetingState>;
  MEETING_UPDATE: void;
  MEETING_ENDED: void;
  MEETING_PROMPT: void;
  MEETING_STOP: MacReply<{ id?: string }>;
}

type MsgResponse<T extends Msg> = MessageResponseMap[T['t']];

interface MessageRuntime {
  sendMessage(message: unknown): Promise<unknown>;
}

/**
 * Sends a one-shot extension message while preserving the response type for
 * the discriminator supplied by the caller.
 */
const sendMessage = async <T extends Msg>(
  message: T,
  runtime: MessageRuntime = globalThis.chrome.runtime,
): Promise<MsgResponse<T>> => (await runtime.sendMessage(message)) as MsgResponse<T>;

/**
 * Sends one bridge request through the background, which owns the native port,
 * and types the reply by request type.
 */
const macRequest = async <K extends BridgeRequestType>(
  type: K,
  params: BridgeParams<K>,
  runtime: MessageRuntime = globalThis.chrome.runtime,
): Promise<MacReply<BridgeResult<K>>> => {
  const reply = (await runtime.sendMessage({ t: 'MAC_REQUEST', request: { type, params } })) as
    | MacReply<BridgeResult<K>>
    | { error: string }
    | undefined;
  if (reply && 'ok' in reply) return reply;
  return {
    ok: false,
    error: reply && 'error' in reply ? reply.error : 'Rattle could not reach its background worker.',
    code: 'failed',
  };
};

export { macRequest, sendMessage };
export type { MeetingOffer, MessageResponseMap, MessageRuntime, Msg, MsgResponse, ShortcutConfig };
