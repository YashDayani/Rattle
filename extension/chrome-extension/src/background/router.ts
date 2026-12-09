import type {
  ActivityEntry,
  BridgeRequest,
  GroqErrorCode,
  HistoryFilters,
  HistoryQueryResult,
  InsertStrategy,
  MacReply,
  MacStatus,
  MeetingOffer,
  MeetingState,
  Msg,
  PageText,
  SessionSnapshot,
  Settings,
  SettingsPatch,
  ShortcutConfig,
  TargetInfo,
  TranscriptRecord,
} from '@extension/shared';

export type ChromeMessageSender = {
  frameId?: number;
  tab?: { id?: number };
};

export interface BackgroundMessageHandlers {
  toggle?: (tabId?: number) => Promise<SessionSnapshot>;
  cancel?: () => Promise<SessionSnapshot>;
  getSession?: () => Promise<SessionSnapshot>;
  validateKey?: (key: string) => Promise<{ valid: boolean }>;
  getSettings?: () => Promise<Settings>;
  updateSettings?: (patch: SettingsPatch) => Promise<Settings>;
  micStatus?: () => Promise<{ granted: boolean }>;
  getShortcut?: () => Promise<ShortcutConfig>;
  lastTranscript?: (op: 'paste' | 'copy') => Promise<{ ok: boolean; text?: string }>;
  targetReady?: (target: { tabId?: number; frameId?: number; target?: TargetInfo | null }) => Promise<void>;
  historyQuery?: (query: string, filters: HistoryFilters, cursor?: string) => Promise<HistoryQueryResult>;
  historyMutate?: (operation: 'pin' | 'delete' | 'clear', id?: string) => Promise<void>;
  historyExport?: () => Promise<TranscriptRecord[]>;
  reinsert?: (id: string) => Promise<{ ok: boolean }>;
  captureLevel?: (rms: number) => Promise<void>;
  captureResult?: (message: Extract<Msg, { t: 'CAPTURE_RESULT' }>) => Promise<void>;
  captureError?: (code: GroqErrorCode, detail?: string) => Promise<void>;
  insertResult?: (ok: boolean, strategy: InsertStrategy | null) => Promise<void>;
  macStatus?: () => Promise<MacStatus>;
  macConnect?: () => Promise<MacStatus>;
  macRequest?: (request: BridgeRequest) => Promise<MacReply<unknown>>;
  activePage?: () => Promise<MacReply<PageText>>;
  meetingDetected?: (
    tabId: number | undefined,
    message: Extract<Msg, { t: 'MEETING_DETECTED' }>,
  ) => Promise<MeetingOffer>;
  meetingStart?: (
    tabId: number | undefined,
    message: Extract<Msg, { t: 'MEETING_START' }>,
  ) => Promise<MacReply<MeetingState>>;
  meetingUpdate?: (tabId: number | undefined, message: Extract<Msg, { t: 'MEETING_UPDATE' }>) => Promise<void>;
  meetingEnded?: (tabId: number | undefined) => Promise<void>;
  meetingPrompt?: (tabId: number | undefined, message: Extract<Msg, { t: 'MEETING_PROMPT' }>) => Promise<void>;
  meetingStop?: () => Promise<MacReply<{ id?: string }>>;
  activityLog?: () => Promise<ActivityEntry[]>;
}

export class MessageRouter {
  constructor(private readonly handlers: BackgroundMessageHandlers) {}

  async route(message: Msg, sender: ChromeMessageSender = {}): Promise<unknown> {
    switch (message.t) {
      case 'SESSION_TOGGLE':
        return this.#required(this.handlers.toggle, message.t)(message.tabId ?? sender.tab?.id);
      case 'SESSION_CANCEL':
        return this.#required(this.handlers.cancel, message.t)();
      case 'SESSION_GET':
        return this.#required(this.handlers.getSession, message.t)();
      case 'KEY_VALIDATE':
        return this.#required(this.handlers.validateKey, message.t)(message.key);
      case 'SETTINGS_GET':
        return this.#required(this.handlers.getSettings, message.t)();
      case 'SETTINGS_UPDATE':
        return this.#required(this.handlers.updateSettings, message.t)(message.patch);
      case 'MIC_STATUS':
        return this.#required(this.handlers.micStatus, message.t)();
      case 'SHORTCUT_GET':
        return this.#required(this.handlers.getShortcut, message.t)();
      case 'LAST_TRANSCRIPT':
        return this.#required(this.handlers.lastTranscript, message.t)(message.op);
      case 'TARGET_READY':
        return this.#required(
          this.handlers.targetReady,
          message.t,
        )({
          tabId: message.tabId ?? sender.tab?.id,
          frameId: message.frameId ?? sender.frameId,
          target: message.target,
        });
      case 'HISTORY_QUERY':
        return this.#required(this.handlers.historyQuery, message.t)(message.q, message.filters, message.cursor);
      case 'HISTORY_MUTATE':
        return this.#required(this.handlers.historyMutate, message.t)(message.op, message.id);
      case 'HISTORY_EXPORT':
        return this.#required(this.handlers.historyExport, message.t)();
      case 'REINSERT':
        return this.#required(this.handlers.reinsert, message.t)(message.id);
      case 'CAPTURE_LEVEL':
        return this.#required(this.handlers.captureLevel, message.t)(message.rms);
      case 'CAPTURE_RESULT':
        return this.#required(this.handlers.captureResult, message.t)(message);
      case 'CAPTURE_ERROR':
        return this.#required(this.handlers.captureError, message.t)(message.code, message.detail);
      case 'INSERT_RESULT':
        return this.#required(this.handlers.insertResult, message.t)(message.ok, message.strategy);
      case 'MAC_STATUS':
        return this.#required(this.handlers.macStatus, message.t)();
      case 'MAC_CONNECT':
        return this.#required(this.handlers.macConnect, message.t)();
      case 'MAC_REQUEST':
        return this.#required(this.handlers.macRequest, message.t)(message.request);
      case 'ACTIVE_PAGE_GET':
        return this.#required(this.handlers.activePage, message.t)();
      case 'MEETING_DETECTED':
        return this.#required(this.handlers.meetingDetected, message.t)(sender.tab?.id, message);
      case 'MEETING_START':
        return this.#required(this.handlers.meetingStart, message.t)(sender.tab?.id, message);
      case 'MEETING_UPDATE':
        return this.#required(this.handlers.meetingUpdate, message.t)(sender.tab?.id, message);
      case 'MEETING_ENDED':
        return this.#required(this.handlers.meetingEnded, message.t)(sender.tab?.id);
      case 'MEETING_PROMPT':
        return this.#required(this.handlers.meetingPrompt, message.t)(sender.tab?.id, message);
      case 'MEETING_STOP':
        return this.#required(this.handlers.meetingStop, message.t)();
      case 'ACTIVITY_GET':
        return this.#required(this.handlers.activityLog, message.t)();
      default:
        throw new Error(`Unsupported background message: ${message.t}`);
    }
  }

  #required<Handler>(handler: Handler | undefined, type: string): Handler {
    if (!handler) throw new Error(`Unsupported background message: ${type}`);
    return handler;
  }
}
