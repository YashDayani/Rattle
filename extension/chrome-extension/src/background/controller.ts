import { bindCommandListener } from './commands.js';
import { bootstrapContentScripts } from './content-bootstrap.js';
import { OffscreenManager } from './offscreen-manager.js';
import { MessageRouter } from './router.js';
import { DictationSession } from './session.js';
import { cleanup, GroqApiError, validateKey } from '@extension/groq';
import { createTranscriptRepository, createUlid } from '@extension/history';
import { STYLE_GUIDES, styleForHost } from '@extension/shared';
import { getApiKeyStorage, getSettingsStorage } from '@extension/storage';
import type { MacLink } from './mac-link.js';
import type { TranscriptRepository } from '@extension/history';
import type {
  InsertStrategy,
  Msg,
  SessionSnapshot,
  SessionState,
  Settings,
  SettingsPatch,
  ShortcutConfig,
  TargetInfo,
  TranscriptRecord,
} from '@extension/shared';
import type { ApiKeyStorage, SettingsStorage } from '@extension/storage';

const SITE_MATCHES = ['http://*/*', 'https://*/*'];
const CAPTURE_PORT_NAME = 'rattle-capture';
const SESSION_PORT_NAME = 'rattle-session';

type InsertionResult = { ok: boolean; strategy: InsertStrategy | null };

const shouldRunCleanup = (text: string, cleanupSettings: Pick<Settings['cleanup'], 'enabled' | 'minWords'>): boolean =>
  cleanupSettings.enabled && text.trim().split(/\s+/).filter(Boolean).length >= cleanupSettings.minWords;

/** Groq charges each audio request as at least 10 seconds. */
const billedAudioSeconds = (durationMs: number): number => Math.max(10, Math.ceil(Math.max(0, durationMs) / 1000));

const wordCount = (text: string) => text.trim().split(/\s+/).filter(Boolean).length;

const hostnameFrom = (url?: string): string | null => {
  if (!url) return null;
  try {
    return new URL(url).hostname || null;
  } catch {
    return null;
  }
};

const isAppMessage = (message: unknown): message is Msg =>
  typeof message === 'object' &&
  message !== null &&
  't' in message &&
  typeof (message as { t?: unknown }).t === 'string';

const readableError = (error: unknown): string => {
  if (error instanceof GroqApiError) return error.message;
  if (error instanceof Error) return error.message;
  return 'Dictation could not complete.';
};

/** The slice of MacLink dictation needs, so the Groq flow can be tested without a native port. */
type MacDictation = Pick<MacLink, 'shouldHandleDictation' | 'toggleDictation' | 'cancelDictation' | 'sync'> &
  Partial<
    Pick<
      MacLink,
      | 'status'
      | 'connect'
      | 'request'
      | 'activePageText'
      | 'meetingDetected'
      | 'meetingStart'
      | 'meetingUpdate'
      | 'meetingEnded'
      | 'meetingPrompt'
      | 'meetingStop'
      | 'activityLog'
      | 'logActivity'
    >
  >;

interface DictationControllerDependencies {
  apiKeyStorage?: ApiKeyStorage;
  chromeApi?: typeof chrome;
  cleanupFn?: typeof cleanup;
  history?: TranscriptRepository;
  /** Called after this browser's history changed (a dictation, pin or delete), so it can sync. */
  onHistoryChange?: () => void;
  /** Rattle for Mac. When it is connected and preferred, dictation goes there instead of Groq. */
  mac?: MacDictation;
  offscreen?: OffscreenManager;
  session?: DictationSession;
  settingsStorage?: SettingsStorage;
  validateKeyFn?: typeof validateKey;
}

/**
 * Coordinates the extension contexts. Audio and multipart upload stay in the
 * offscreen document; this worker owns state, cleanup, insertion, and history.
 */
class DictationController {
  #activeTabUrl: string | undefined;
  #apiKeyStorage: ApiKeyStorage;
  #chrome: typeof chrome;
  #cleanup: typeof cleanup;
  #history: TranscriptRepository;
  #onHistoryChange: () => void;
  #lastDurationMs = 0;
  #lastRawText = '';
  #lastTargetFrames = new Map<number, number | null>();
  #mac: MacDictation | undefined;
  #offscreen: OffscreenManager;
  #ports = new Set<chrome.runtime.Port>();
  #session: DictationSession;
  #settingsStorage: SettingsStorage;
  #startSettings: Settings | null = null;
  #validateKey: typeof validateKey;
  #router: MessageRouter;

  constructor(dependencies: DictationControllerDependencies = {}) {
    this.#chrome = dependencies.chromeApi ?? chrome;
    this.#apiKeyStorage = dependencies.apiKeyStorage ?? getApiKeyStorage();
    this.#settingsStorage = dependencies.settingsStorage ?? getSettingsStorage();
    this.#history = dependencies.history ?? createTranscriptRepository();
    this.#onHistoryChange = dependencies.onHistoryChange ?? (() => undefined);
    this.#cleanup = dependencies.cleanupFn ?? cleanup;
    this.#validateKey = dependencies.validateKeyFn ?? validateKey;
    this.#mac = dependencies.mac;
    const mac = this.#mac;
    this.#offscreen = dependencies.offscreen ?? new OffscreenManager(this.#chrome.offscreen);
    this.#session = dependencies.session ?? new DictationSession({ onCaptureCap: () => void this.stopCapture() });
    this.#router = new MessageRouter({
      toggle: tabId => this.toggle(tabId),
      cancel: () => this.cancel(),
      getSession: async () => this.#session.snapshot,
      validateKey: key => this.saveAndValidateKey(key),
      getSettings: () => this.#settingsStorage.get(),
      updateSettings: patch => this.updateSettings(patch),
      micStatus: () => this.micStatus(),
      getShortcut: () => this.shortcutConfig(),
      lastTranscript: op => this.lastTranscript(op),
      targetReady: target => this.noteTarget(target.tabId, target.frameId, target.target),
      historyQuery: (query, filters, cursor) => this.#history.query(query, filters, cursor),
      historyMutate: (operation, id) => this.mutateHistory(operation, id),
      historyExport: () => this.#history.all(),
      reinsert: id => this.reinsert(id),
      captureLevel: rms => this.broadcastLevel(rms),
      captureResult: result => this.handleCaptureResult(result),
      captureError: (code, detail) => this.handleCaptureError(code, detail),
      insertResult: async () => undefined,
      macStatus: mac?.status ? async () => mac.status!() : undefined,
      macConnect: mac?.connect ? () => mac.connect!() : undefined,
      macRequest: mac?.request ? request => mac.request!(request) : undefined,
      activePage: mac?.activePageText ? () => mac.activePageText!() : undefined,
      meetingDetected: mac?.meetingDetected ? (tabId, message) => mac.meetingDetected!(tabId, message) : undefined,
      meetingStart: mac?.meetingStart ? (tabId, message) => mac.meetingStart!(tabId, message) : undefined,
      meetingUpdate: mac?.meetingUpdate ? (tabId, message) => mac.meetingUpdate!(tabId, message) : undefined,
      meetingEnded: mac?.meetingEnded ? tabId => mac.meetingEnded!(tabId) : undefined,
      meetingPrompt: mac?.meetingPrompt ? (tabId, message) => mac.meetingPrompt!(tabId, message) : undefined,
      meetingStop: mac?.meetingStop ? () => mac.meetingStop!() : undefined,
      activityLog: mac?.activityLog ? () => mac.activityLog!() : async () => [],
    });
  }

  initialize(): void {
    this.#session.subscribe(snapshot => this.publishState(snapshot));
    bindCommandListener(this.#chrome.commands, tabId => this.toggle(tabId));

    this.#chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
      if (!isAppMessage(message)) return;
      void this.#router
        .route(message, sender)
        .then(sendResponse)
        .catch(error => {
          console.error('Rattle message failed', error);
          sendResponse({ error: readableError(error) });
        });
      return true;
    });

    this.#chrome.runtime.onConnect.addListener(port => {
      if (port.name === CAPTURE_PORT_NAME) {
        port.onMessage.addListener((message: unknown) => {
          if (isAppMessage(message) && message.t === 'CAPTURE_LEVEL') void this.broadcastLevel(message.rms);
        });
        return;
      }
      if (port.name !== SESSION_PORT_NAME) return;
      this.#ports.add(port);
      port.postMessage({ t: 'SESSION_STATE', snapshot: this.#session.snapshot });
      port.onDisconnect.addListener(() => this.#ports.delete(port));
    });

    this.#chrome.runtime.onInstalled.addListener(details => {
      if (details.reason === 'install')
        void this.#chrome.tabs.create({ url: this.#chrome.runtime.getURL('options/index.html') });
      // An update cuts off the scripts in every open tab; give each tab the new version, so nobody has to reload.
      if (details.reason === 'update') void this.registerContentScripts().then(() => this.bootstrapOpenTabs());
      else void this.refreshContentScripts();
    });
    this.#chrome.runtime.onStartup.addListener(() => void this.refreshContentScripts());
    this.#chrome.permissions.onAdded.addListener(() => void this.refreshContentScripts());
    void this.refreshContentScripts();
  }

  async registerContentScripts(): Promise<void> {
    const hasAccess = await this.#chrome.permissions.contains({ origins: SITE_MATCHES });
    const ids = ['rattle-content', 'rattle-content-ui'];
    if (!hasAccess) {
      await this.#chrome.scripting.unregisterContentScripts({ ids }).catch(() => undefined);
      return;
    }

    await this.#chrome.scripting.unregisterContentScripts({ ids }).catch(() => undefined);
    await this.#chrome.scripting.registerContentScripts([
      {
        id: 'rattle-content',
        matches: SITE_MATCHES,
        js: ['content/all.iife.js'],
        allFrames: true,
        persistAcrossSessions: true,
        runAt: 'document_idle',
      },
      {
        id: 'rattle-content-ui',
        matches: SITE_MATCHES,
        js: ['content-ui/all.iife.js'],
        allFrames: true,
        persistAcrossSessions: true,
        runAt: 'document_idle',
      },
    ]);
  }

  /** The frame that last reported a dictation target in a tab, if any. */
  targetFrame(tabId: number): number | null {
    return this.#lastTargetFrames.get(tabId) ?? null;
  }

  async updateSettings(patch: SettingsPatch): Promise<Settings> {
    const next = await this.#settingsStorage.update(patch);
    if (patch.mac) await this.#mac?.sync().catch(error => console.warn('Rattle for Mac sync failed', error));
    return next;
  }

  /**
   * Every dictation entry point (Chrome command, popup, floating control, in-page
   * shortcut) lands here. A browser session already under way always finishes in
   * the browser; otherwise Rattle for Mac takes it when connected and preferred,
   * and anything it refuses falls back to the Groq flow below.
   */
  async toggle(tabId?: number): Promise<SessionSnapshot> {
    if (this.#session.snapshot.state === 'RECORDING') return this.stopCapture();
    if (this.#session.snapshot.state !== 'IDLE') return this.#session.snapshot;
    if (this.#mac && (await this.#mac.shouldHandleDictation()) && (await this.#mac.toggleDictation(tabId))) {
      return this.#session.snapshot;
    }

    const tab = await this.resolveTab(tabId);
    if (!tab?.id || !tab.url?.match(/^https?:/)) {
      return this.failBeforeCapture(tab?.id, 'ERROR', 'Dictation is available on normal web pages only.');
    }
    this.#activeTabUrl = tab.url;
    const settings = await this.#settingsStorage.get();
    const apiKey = await this.#apiKeyStorage.get();
    const hasSiteAccess = await this.#chrome.permissions.contains({ origins: [`${new URL(tab.url).origin}/*`] });

    if (!hasSiteAccess)
      return this.failBeforeCapture(tab.id, 'ERROR', 'Allow website access in Settings before dictating.');
    if (!settings.micGranted)
      return this.failBeforeCapture(tab.id, 'ERROR', 'Enable microphone in Settings before dictating.');
    if (!apiKey.key) return this.failBeforeCapture(tab.id, 'BAD_KEY', 'Add and validate a Groq API key in Settings.');

    try {
      await this.bootstrapTab(tab.id);
    } catch (error) {
      console.warn('Rattle page bootstrap failed', error);
      return this.failBeforeCapture(tab.id, 'ERROR', 'Rattle could not load on this page. Reload it and try again.');
    }

    this.#startSettings = settings;
    this.#session.arm({ tabId: tab.id, frameId: this.#lastTargetFrames.get(tab.id) ?? null });
    try {
      await this.#offscreen.ensure();
      this.#session.record();
      await this.sendIndicator('RECORDING');
      await this.#chrome.runtime.sendMessage({
        t: 'CAPTURE_START',
        apiKey: apiKey.key,
        model: settings.sttModel,
        language: settings.language === 'auto' ? undefined : settings.language,
        prompt: settings.vocabulary.join(', ') || undefined,
      });
    } catch (error) {
      return this.failBeforeCapture(tab.id, 'ERROR', readableError(error));
    }
    return this.#session.snapshot;
  }

  async cancel(): Promise<SessionSnapshot> {
    if (this.#session.snapshot.state === 'IDLE') {
      if (this.#mac && (await this.#mac.shouldHandleDictation())) await this.#mac.cancelDictation();
      return this.#session.snapshot;
    }
    await this.#chrome.runtime.sendMessage({ t: 'CAPTURE_ABORT' }).catch(() => undefined);
    this.failAndFinish('ERROR', 'Dictation cancelled.');
    this.#offscreen.scheduleClose();
    return this.#session.snapshot;
  }

  async stopCapture(): Promise<SessionSnapshot> {
    if (this.#session.snapshot.state !== 'RECORDING') return this.#session.snapshot;
    this.#session.finalize();
    this.#session.transcribe();
    await this.#chrome.runtime
      .sendMessage({ t: 'CAPTURE_STOP' })
      .catch(error => this.handleCaptureError('NETWORK_ERROR', readableError(error)));
    return this.#session.snapshot;
  }

  async saveAndValidateKey(key: string): Promise<{ valid: boolean }> {
    try {
      const valid = await this.#validateKey(key);
      await this.#apiKeyStorage.set(key, {
        status: valid ? 'valid' : 'invalid',
        lastValidatedAt: Date.now(),
      });
      return { valid };
    } catch (error) {
      await this.#apiKeyStorage.set(key, { status: 'unchecked', lastValidatedAt: null });
      throw error;
    }
  }

  async micStatus(): Promise<{ granted: boolean }> {
    const settings = await this.#settingsStorage.get();
    return { granted: settings.micGranted };
  }

  /**
   * The live binding as Chrome reports it, which is the only authority: the user
   * can rebind or clear the command at any time and an extension cannot set it.
   */
  async shortcutConfig(): Promise<ShortcutConfig> {
    const settings = await this.#settingsStorage.get();
    let shortcut: string | null = null;

    try {
      const commands = await this.#chrome.commands.getAll();
      shortcut = commands.find(command => command.name === 'toggle-dictation')?.shortcut || null;
    } catch {
      // Older runtimes and test doubles may not expose getAll; the in-page bindings still apply.
    }

    return { bindings: settings.shortcut.bindings, shortcut };
  }

  async noteTarget(tabId?: number, frameId?: number, target?: TargetInfo | null): Promise<void> {
    if (tabId === undefined) return;
    const resolvedFrameId = frameId ?? null;

    if (target === null) {
      if (this.#lastTargetFrames.get(tabId) !== resolvedFrameId) return;
      this.#lastTargetFrames.delete(tabId);

      if (
        this.#session.snapshot.state !== 'IDLE' &&
        this.#session.snapshot.tabId === tabId &&
        this.#session.snapshot.frameId === resolvedFrameId
      ) {
        this.#session.setTarget({ tabId, frameId: null });
      }
      return;
    }

    this.#lastTargetFrames.set(tabId, resolvedFrameId);
    if (this.#session.snapshot.state === 'IDLE') return;
    if (this.#session.snapshot.tabId !== null && this.#session.snapshot.tabId !== tabId) return;
    this.#session.setTarget({ tabId, frameId: resolvedFrameId });
  }

  async handleCaptureResult({ text, durationMs, language }: Extract<Msg, { t: 'CAPTURE_RESULT' }>): Promise<void> {
    if (this.#session.snapshot.state === 'IDLE') return;
    this.#lastRawText = text.trim();
    this.#lastDurationMs = durationMs;
    const settings = this.#startSettings ?? (await this.#settingsStorage.get());
    const apiKey = await this.#apiKeyStorage.get();
    let finalText = this.#lastRawText;

    if (apiKey.key && shouldRunCleanup(finalText, settings.cleanup)) {
      this.#session.clean();
      try {
        finalText = await this.#cleanup({
          text: finalText,
          apiKey: apiKey.key,
          model: settings.cleanup.model,
          customInstruction: settings.cleanup.customInstruction,
          styleGuide: STYLE_GUIDES[styleForHost(hostnameFrom(this.#activeTabUrl))],
        });
      } catch (error) {
        console.warn('Rattle cleanup skipped', error);
      }
    }

    let insertion: InsertionResult = { ok: false, strategy: null };
    try {
      this.#session.insert();
      insertion = await this.insertIntoTarget(finalText, settings.insertion.trailingSpace);
    } catch (error) {
      this.#session.fail('ERROR', readableError(error));
    }

    this.#session.setTranscript({
      text: finalText,
      rawText: this.#lastRawText,
      durationMs: this.#lastDurationMs,
      language,
      insertedOk: insertion.ok,
    });
    void this.#mac?.logActivity?.({
      feature: 'dictation',
      title: insertion.ok ? 'Dictated in Chrome with Groq' : 'Dictated in Chrome with Groq, copied instead',
      detail: [
        `${wordCount(finalText)} ${wordCount(finalText) === 1 ? 'word' : 'words'}`,
        settings.sttModel === 'whisper-large-v3' ? 'Accuracy model' : 'Speed model',
        insertion.ok ? null : 'paste it with ⌘V',
      ]
        .filter(Boolean)
        .join(' · '),
      site: hostnameFrom(this.#activeTabUrl) ?? undefined,
      ok: true,
    });
    try {
      await this.persistTranscript(finalText, language, settings, insertion.ok);
    } catch (error) {
      console.error('Rattle history persistence failed', error);
    } finally {
      if (this.#session.snapshot.state !== 'PERSISTING') this.#session.persist();
      this.#session.finish();
      this.#offscreen.scheduleClose();
      this.#startSettings = null;
    }
  }

  async handleCaptureError(
    code:
      | Extract<SessionState, 'BAD_KEY' | 'RATE_LIMITED'>
      | 'NETWORK_ERROR'
      | 'AUDIO_TOO_LARGE'
      | 'FLEX_CAPACITY'
      | 'SERVER_ERROR'
      | 'REQUEST_FAILED',
    detail?: string,
  ): Promise<void> {
    const state: Extract<SessionState, 'ERROR' | 'BAD_KEY' | 'RATE_LIMITED'> =
      code === 'BAD_KEY' ? 'BAD_KEY' : code === 'RATE_LIMITED' ? 'RATE_LIMITED' : 'ERROR';
    if (this.#session.snapshot.state !== 'IDLE') {
      void this.#mac?.logActivity?.({
        feature: 'dictation',
        title: 'Chrome dictation with Groq failed',
        detail: detail ?? errorDetail(code),
        site: hostnameFrom(this.#activeTabUrl) ?? undefined,
        ok: false,
      });
    }
    this.failAndFinish(state, detail ?? errorDetail(code));
    this.#offscreen.scheduleClose();
  }

  async broadcastLevel(rms: number): Promise<void> {
    const tabId = this.#session.snapshot.tabId;
    if (tabId === null) return;
    await this.sendIndicator(this.#session.snapshot.state, rms);
  }

  async mutateHistory(operation: 'pin' | 'delete' | 'clear', id?: string): Promise<void> {
    if (operation === 'clear') await this.#history.clear();
    else if (!id) throw new Error('A transcript id is required.');
    else if (operation === 'delete') await this.#history.delete(id);
    else await this.#history.setPinned(id, true);
    this.#onHistoryChange();
  }

  /**
   * Serves the in-page "paste/copy last transcript" shortcuts. Paste goes back
   * through the normal insertion path; copy hands the text to the page, because
   * only a document with a user gesture may write the clipboard.
   */
  async lastTranscript(op: 'paste' | 'copy'): Promise<{ ok: boolean; text?: string }> {
    const [latest] = (await this.#history.query('', {}, undefined, 1)).records;
    if (!latest?.finalText) return { ok: false };
    if (op === 'copy') return { ok: true, text: latest.finalText };
    return this.reinsert(latest.id);
  }

  async reinsert(id: string): Promise<{ ok: boolean }> {
    const record = await this.#history.get(id);
    if (!record?.finalText) return { ok: false };
    const settings = await this.#settingsStorage.get();
    const tab = await this.resolveTab();
    if (!tab?.id) return { ok: false };
    this.#session.arm({ tabId: tab.id });
    try {
      this.#session.insert();
      const result = await this.insertIntoTarget(record.finalText, settings.insertion.trailingSpace);
      this.#session.persist();
      return { ok: result.ok };
    } catch {
      this.#session.fail('ERROR', 'Could not re-insert the saved transcript.');
      this.#session.persist();
      return { ok: false };
    } finally {
      this.#session.finish();
    }
  }

  private async resolveTab(tabId?: number): Promise<chrome.tabs.Tab | undefined> {
    if (tabId !== undefined) return this.#chrome.tabs.get(tabId);
    const [tab] = await this.#chrome.tabs.query({ active: true, currentWindow: true });
    return tab;
  }

  private async refreshContentScripts(): Promise<void> {
    await this.registerContentScripts();
    await this.bootstrapActiveTab();
  }

  private async bootstrapActiveTab(): Promise<void> {
    const [tab] = await this.#chrome.tabs.query({ active: true, currentWindow: true });
    if (!tab?.id || !tab.url?.match(/^https?:/)) return;

    const origin = `${new URL(tab.url).origin}/*`;
    if (!(await this.#chrome.permissions.contains({ origins: [origin] }))) return;

    await this.bootstrapTab(tab.id).catch(error => console.warn('Rattle active-tab bootstrap failed', error));
  }

  /**
   * After an update: inject the new page scripts into every open web page Rattle may use. Each new copy retires
   * the one the old version left there (claimPage in @extension/shared). Discarded tabs load fresh scripts when
   * they come back, so they are skipped.
   */
  private async bootstrapOpenTabs(): Promise<void> {
    const tabs = await this.#chrome.tabs.query({ url: SITE_MATCHES });
    await Promise.all(
      tabs.map(async tab => {
        if (!tab.id || tab.discarded || !tab.url?.match(/^https?:/)) return;
        const origin = `${new URL(tab.url).origin}/*`;
        if (!(await this.#chrome.permissions.contains({ origins: [origin] }))) return;
        await this.bootstrapTab(tab.id).catch(() => undefined); // Chrome pages, the store, closing tabs.
      }),
    );
  }

  private async bootstrapTab(tabId: number): Promise<void> {
    const frameIds = await bootstrapContentScripts(this.#chrome.scripting, tabId);
    await Promise.all(
      frameIds.map(frameId =>
        this.sendToContent<{ hasTarget: boolean }>(tabId, { t: 'TARGET_PROBE' }, frameId).catch(() => undefined),
      ),
    );
  }

  private async insertIntoTarget(text: string, trailingSpace: boolean): Promise<InsertionResult> {
    const { frameId, tabId } = this.#session.snapshot;
    if (tabId === null) return { ok: false, strategy: null };
    const result = await this.sendToContent<InsertionResult>(tabId, { t: 'INSERT_TEXT', text, trailingSpace }, frameId);
    return result && typeof result.ok === 'boolean' ? result : { ok: false, strategy: null };
  }

  private async persistTranscript(
    finalText: string,
    language: string | null,
    settings: Settings,
    insertedOk: boolean,
  ): Promise<void> {
    if (!this.#lastRawText) return;
    const record: TranscriptRecord = {
      id: createUlid(),
      createdAt: Date.now(),
      rawText: this.#lastRawText,
      finalText,
      model: settings.sttModel,
      durationMs: this.#lastDurationMs,
      wordCount: wordCount(finalText),
      language,
      origin: hostnameFrom(this.#activeTabUrl),
      insertedOk,
      pinned: false,
    };
    await this.#history.add(record);
    this.#onHistoryChange();
  }

  private async sendIndicator(state: SessionState, rms?: number): Promise<void> {
    const { frameId, tabId } = this.#session.snapshot;
    if (tabId === null) return;
    await this.sendToContent<void>(tabId, { t: 'INDICATOR', state, rms }, frameId).catch(() => undefined);
  }

  private sendToContent<Result>(tabId: number, message: unknown, frameId: number | null): Promise<Result> {
    const send = this.#chrome.tabs.sendMessage as unknown as (
      targetTabId: number,
      payload: unknown,
      options?: { frameId: number },
    ) => Promise<Result>;
    return frameId === null ? send(tabId, message) : send(tabId, message, { frameId });
  }

  private publishState(snapshot: SessionSnapshot): void {
    for (const port of this.#ports) {
      try {
        port.postMessage({ t: 'SESSION_STATE', snapshot });
      } catch {
        this.#ports.delete(port);
      }
    }
    void this.sendIndicator(snapshot.state);
    void this.#chrome.runtime.sendMessage({ t: 'SESSION_STATE', snapshot }).catch(() => undefined);
  }

  private failBeforeCapture(
    tabId: number | undefined,
    state: Extract<SessionState, 'ERROR' | 'BAD_KEY' | 'RATE_LIMITED'>,
    detail: string,
  ): SessionSnapshot {
    if (tabId === undefined) return this.#session.snapshot;
    this.#session.arm({ tabId });
    this.failAndFinish(state, detail);
    return this.#session.snapshot;
  }

  private failAndFinish(state: Extract<SessionState, 'ERROR' | 'BAD_KEY' | 'RATE_LIMITED'>, detail: string): void {
    if (this.#session.snapshot.state === 'IDLE') return;
    this.#session.fail(state, detail);
    this.#session.persist();
    this.#session.finish();
  }
}

const errorDetail = (code: string): string => {
  switch (code) {
    case 'AUDIO_TOO_LARGE':
      return 'The recording was too large. Keep dictation under two minutes.';
    case 'FLEX_CAPACITY':
      return 'Groq capacity is temporarily unavailable. Try again in a moment.';
    case 'NETWORK_ERROR':
      return 'Could not reach Groq. Check your connection and try again.';
    case 'RATE_LIMITED':
      return 'Groq rate limit reached. Check your audio quota and try again later.';
    default:
      return 'Groq could not transcribe this recording.';
  }
};

export { DictationController, billedAudioSeconds, shouldRunCleanup };
export type { DictationControllerDependencies, MacDictation };
