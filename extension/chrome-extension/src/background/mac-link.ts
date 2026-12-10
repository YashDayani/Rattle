import { BridgeError, NativeBridge } from './bridge.js';
import { bootstrapContentScripts } from './content-bootstrap.js';
import { handleContextMenuClick, MENU_SAVE_SELECTION, syncContextMenus } from './context-menu.js';
import { FaviconCache } from './favicon.js';
import {
  BRIDGE_HOST_NAME,
  capPageText,
  createActivityId,
  LONG_BRIDGE_REQUESTS,
  meetingStateFromEvent,
  styleFromReply,
  styleLabel,
  updateMacPromo,
} from '@extension/shared';
import { createActivityStorage, getSettingsStorage } from '@extension/storage';
import type { BridgePort } from './bridge.js';
import type { ContextMenusApi, MenuClickInfo, MenuTab } from './context-menu.js';
import type {
  ActivityEntry,
  ActivityItem,
  BridgeEvent,
  BridgeRequest,
  BrowserContext,
  MacReply,
  MacStatus,
  MeetingOffer,
  MeetingState,
  Msg,
  PageText,
  StyleCategory,
} from '@extension/shared';
import type { ActivityStorage, SettingsStorage } from '@extension/storage';

const NATIVE_PERMISSION: chrome.permissions.Permissions = { permissions: ['nativeMessaging'] };
/** Website access, which the in-tab meeting prompt needs: without it the app keeps offering browser calls. */
const SITE_ORIGINS = ['http://*/*', 'https://*/*'];
/** Vocabulary words already given to the app, so each goes once and a word deleted there stays deleted. */
const VOCABULARY_SENT_KEY = 'rattle.vocabularySentToMac';
const CONNECT_WAIT_MS = 12_000;
const BADGE_CLEAR_MS = 4_000;

type MeetingStart = Extract<Msg, { t: 'MEETING_START' }>;
type MeetingUpdate = Extract<Msg, { t: 'MEETING_UPDATE' }>;
type MeetingDetected = Extract<Msg, { t: 'MEETING_DETECTED' }>;
type MeetingPrompt = Extract<Msg, { t: 'MEETING_PROMPT' }>;

/** An extension-side activity row before it gets an id and a time. */
type ActivityDraft = Omit<ActivityEntry, 'id' | 'at'>;

const PLATFORM_NAMES: Record<MeetingDetected['platform'], string> = {
  meet: 'Google Meet',
  zoom: 'Zoom',
  teams: 'Microsoft Teams',
  other: 'a call',
};

/** The tab whose call is (or is being) recorded, and whether this extension started it. */
interface MeetingTab {
  tabId: number;
  url: string;
  startedHere: boolean;
}

interface MacLinkDependencies {
  chromeApi?: typeof chrome;
  settingsStorage?: SettingsStorage;
  activityStorage?: ActivityStorage;
  bridge?: NativeBridge;
  now?: () => number;
  /** The frame that last held a dictation target in a tab, as the dictation controller tracks it. */
  targetFrame?: (tabId: number) => number | null;
  /** The site icon shown in the app's Flow Bar; off in tests that don't need it. */
  favicons?: Pick<FaviconCache, 'dataUrl'> | null;
}

const toReply = <T>(promise: Promise<T>): Promise<MacReply<T>> =>
  promise.then(
    result => ({ ok: true as const, result }),
    (error: unknown) =>
      error instanceof BridgeError
        ? { ok: false as const, error: error.message, code: error.code }
        : {
            ok: false as const,
            error: error instanceof Error ? error.message : String(error),
            code: 'failed' as const,
          },
  );

/** "a text field", "the message box": how an activity row names where the cursor was. */
const describeField = (context: BrowserContext): string | undefined => {
  if (!context.field) return context.selection ? 'the selection' : undefined;
  const label = context.field.label?.trim();
  if (label && label.length <= 40) return label;
  return context.field.kind === 'contenteditable' ? 'an editor' : 'a text field';
};

const hostnameOf = (url: string | undefined): string | null => {
  try {
    return url ? new URL(url).hostname : null;
  } catch {
    return null;
  }
};

/**
 * Everything the extension does with Rattle for Mac: owns the native bridge
 * (opened only when the user connected the app and granted nativeMessaging),
 * answers the app's context requests, tracks the recorded meeting's tab, and
 * serves the side panel, options page and context menus.
 */
class MacLink {
  readonly #bridge: NativeBridge;
  readonly #chrome: typeof chrome;
  readonly #settings: SettingsStorage;
  readonly #targetFrame: (tabId: number) => number | null;
  readonly #activity: ActivityStorage;
  readonly #now: () => number;
  readonly #favicons: Pick<FaviconCache, 'dataUrl'> | null;
  #enabled = false;
  #linked = false;
  #unlinking = false;
  #aiMissing = false;
  /** The tab that gave the app its context for the current dictation, and the Style the app chose. */
  #dictationTab: { tabId: number; style?: StyleCategory } | null = null;
  #permitted = false;
  #meeting: MeetingTab | null = null;
  #badgeTimer: ReturnType<typeof setTimeout> | undefined;
  #lastNoAccessNote = 0;

  constructor(dependencies: MacLinkDependencies = {}) {
    this.#chrome = dependencies.chromeApi ?? chrome;
    this.#settings = dependencies.settingsStorage ?? getSettingsStorage();
    this.#targetFrame = dependencies.targetFrame ?? (() => null);
    this.#now = dependencies.now ?? Date.now;
    this.#activity = dependencies.activityStorage ?? createActivityStorage();
    this.#favicons = dependencies.favicons === undefined ? new FaviconCache() : dependencies.favicons;
    this.#bridge =
      dependencies.bridge ??
      new NativeBridge({
        connect: () => this.#chrome.runtime.connectNative(BRIDGE_HOST_NAME) as unknown as BridgePort,
        lastError: () => this.#chrome.runtime.lastError?.message,
        extensionVersion: this.#chrome.runtime.getManifest().version,
      });
  }

  get bridge(): NativeBridge {
    return this.#bridge;
  }

  get meetingTab(): MeetingTab | null {
    return this.#meeting;
  }

  initialize(): void {
    this.#bridge.onStatus(() => {
      this.#noteLinkChange();
      this.#broadcastStatus();
    });
    this.#bridge.onEvent(event => void this.handleEvent(event));

    this.#chrome.permissions.onAdded.addListener(() => void this.sync());
    this.#chrome.permissions.onRemoved.addListener(() => void this.sync());
    this.#chrome.tabs.onRemoved.addListener(tabId => void this.tabClosed(tabId));
    this.#chrome.tabs.onUpdated.addListener((tabId, change) => {
      if (change.url) void this.tabNavigated(tabId, change.url);
    });
    this.#chrome.contextMenus.onClicked.addListener((info, tab) => void this.handleMenuClick(info, tab));
    void this.sync().catch(error => console.warn('Rattle for Mac sync failed', error));
  }

  status(): MacStatus {
    return {
      ...this.#bridge.status,
      enabled: this.#enabled,
      permitted: this.#permitted,
      ...(this.#aiMissing ? { aiMissing: true } : {}),
    };
  }

  /** The extension's own activity log, newest first. */
  activityLog(): Promise<ActivityEntry[]> {
    return this.#activity.list().catch(() => []);
  }

  /** Records something the extension did and tells open extension pages. */
  async logActivity(draft: ActivityDraft): Promise<void> {
    const entry: ActivityEntry = { ...draft, id: createActivityId(this.#now()), at: this.#now() };
    try {
      await this.#activity.add(entry);
    } catch (error) {
      console.warn('Rattle activity log failed', error);
    }
    this.#broadcastActivity({ ...entry, source: 'chrome' });
  }

  /** Re-reads the setting and permission, then opens or closes the bridge to match. */
  async sync(): Promise<MacStatus> {
    const settings = await this.#settings.get();
    this.#permitted = await this.#chrome.permissions.contains(NATIVE_PERMISSION).catch(() => false);
    this.#enabled = settings.mac.enabled;

    if (this.#enabled && this.#permitted) this.#bridge.start();
    else {
      // A stop the user asked for is "Unlinked", not "Lost the link".
      this.#unlinking = true;
      this.#bridge.stop();
      this.#unlinking = false;
    }

    await syncContextMenus(
      this.#chrome.contextMenus as unknown as ContextMenusApi,
      this.#enabled && this.#permitted,
      () => this.#chrome.runtime.lastError,
    ).catch(error => console.warn('Rattle context menus failed', error));
    this.#broadcastStatus();
    if (this.#bridge.status.state === 'connected') void this.#sendPrefs();
    return this.status();
  }

  /**
   * Tells the app whether this extension offers to record calls in Meet, Zoom and Teams tabs. While it does, the
   * app's own "a call started" prompt skips browsers, so one call never gets two prompts. Older apps ignore it.
   */
  async #sendPrefs(): Promise<void> {
    const settings = await this.#settings.get();
    const siteAccess = await this.#chrome.permissions.contains({ origins: SITE_ORIGINS }).catch(() => false);
    const offersMeetings = settings.mac.enabled && settings.mac.offerMeetingRecording && siteAccess;
    await this.#bridge.request('prefs', { offersMeetings }).catch(() => undefined);
  }

  /**
   * One word list: while linked the app's dictionary applies, so the browser's vocabulary joins it. Only words never
   * sent before go, and they are remembered only once the app took them (an older app answers `unknown_type`).
   */
  async mergeVocabulary(): Promise<void> {
    const local = this.#chrome.storage?.local;
    if (!local) return;
    const settings = await this.#settings.get();
    const stored = (await local.get(VOCABULARY_SENT_KEY))[VOCABULARY_SENT_KEY];
    const sent = new Set(Array.isArray(stored) ? (stored as string[]).map(word => word.toLowerCase()) : []);
    const words = settings.vocabulary.map(word => word.trim()).filter(word => word && !sent.has(word.toLowerCase()));
    if (words.length === 0) return;
    try {
      const { added } = await this.#bridge.request('dictionary.merge', { words: words.slice(0, 500) });
      for (const word of words.slice(0, 500)) sent.add(word.toLowerCase());
      await local.set({ [VOCABULARY_SENT_KEY]: [...sent] });
      if (added > 0)
        void this.logActivity({
          feature: 'connection',
          title: 'Added your vocabulary to Rattle for Mac',
          detail: `${added} word${added === 1 ? '' : 's'} now in the app’s dictionary`,
          ok: true,
        });
    } catch {
      // Not linked any more, or an app without this request: try again next time.
    }
  }

  /** The options page's Connect: connect now and wait (briefly) for the outcome. */
  async connect(): Promise<MacStatus> {
    await this.sync();
    if (!this.#bridge.enabled) return this.status();
    this.#bridge.ensureConnected();
    if (this.#bridge.status.state === 'connecting') await this.#settled(CONNECT_WAIT_MS);
    return this.status();
  }

  /** Resolves once the bridge leaves `connecting`, or after `timeoutMs`. */
  #settled(timeoutMs: number): Promise<void> {
    return new Promise<void>(resolve => {
      let unsubscribe: () => void = () => undefined;
      const timer = setTimeout(() => {
        unsubscribe();
        resolve();
      }, timeoutMs);
      unsubscribe = this.#bridge.onStatus(status => {
        if (status.state === 'connecting') return;
        clearTimeout(timer);
        unsubscribe();
        resolve();
      });
    });
  }

  async shouldHandleDictation(): Promise<boolean> {
    if (this.#bridge.status.state !== 'connected') return false;
    const settings = await this.#settings.get();
    return settings.mac.enabled && settings.mac.useMacApp;
  }

  /** Hands dictation to the app with the focused field's context. False means "use the browser flow". */
  async toggleDictation(tabId?: number): Promise<boolean> {
    const stopping = this.#bridge.status.dictation === 'listening' || this.#bridge.status.dictation === 'processing';
    const context = stopping ? undefined : await this.collectContext(tabId);
    try {
      // The context travels twice on purpose: as its own `context` message, which
      // the app keeps for two minutes like any other, and inside the toggle.
      if (context) void this.#sendContext(context, tabId);
      await this.#bridge.request('dictation.toggle', context ? { context } : {});
      return true;
    } catch (error) {
      // Starting failed: let the browser record instead. Stopping failed: never
      // start a second, browser-side recording on top of the app's.
      console.warn('Rattle for Mac dictation toggle failed', error);
      return stopping;
    }
  }

  async cancelDictation(): Promise<boolean> {
    if (this.#bridge.status.dictation === 'idle') return false;
    try {
      await this.#bridge.request('dictation.cancel', {});
      return true;
    } catch {
      return false;
    }
  }

  async request(request: BridgeRequest): Promise<MacReply<unknown>> {
    // The union is checked at the call site; the bridge only needs the pair to match.
    const reply = await toReply(this.#bridge.request(request.type, request.params as never));
    // Only the app can say whether it has an AI model; remember its answer so
    // the "How it works" cards can say so too.
    const aiMissing =
      !reply.ok && reply.code === 'no_ai'
        ? true
        : reply.ok && LONG_BRIDGE_REQUESTS.has(request.type)
          ? false
          : this.#aiMissing;
    if (aiMissing !== this.#aiMissing) {
      this.#aiMissing = aiMissing;
      this.#broadcastStatus();
    }
    return reply;
  }

  /**
   * Hands the app the focused tab's context and keeps the Style it answers with,
   * so the page can show "Rattle for Mac · Email style" while the app listens.
   */
  async #sendContext(context: BrowserContext, tabId?: number): Promise<StyleCategory | undefined> {
    const tab = tabId ?? (await this.#resolveTab())?.id;
    let style: StyleCategory | undefined;
    try {
      style = styleFromReply(await this.#bridge.request('context', context));
    } catch {
      return undefined;
    }
    if (tab !== undefined) {
      this.#dictationTab = { tabId: tab, style };
      const state = this.#bridge.status.dictation;
      // The app may already be listening (fn pressed): show the pill right away.
      if (state && state !== 'idle') this.#sendDictationToTab(state);
    }
    const where = describeField(context);
    void this.logActivity({
      feature: 'dictation',
      title: `Sent ${context.host || 'this page'} to Rattle for Mac for context`,
      detail: [styleLabel(style), where ? `cursor in ${where}` : 'page title only'].filter(Boolean).join(' · '),
      site: context.host || undefined,
      ok: true,
    });
    return style;
  }

  #sendDictationToTab(state: NonNullable<MacStatus['dictation']>): void {
    const target = this.#dictationTab;
    if (!target) return;
    const message = { t: 'MAC_DICTATION', state, style: target.style } as const;
    void this.#sendToTab(target.tabId, message, 0).catch(async () => {
      // No page script in this tab yet: load it (only works with site access) and show the pill.
      if (state !== 'idle' && (await this.#loadPageScripts(target.tabId)))
        await this.#sendToTab(target.tabId, message, 0).catch(() => undefined);
    });
    if (state === 'idle') this.#dictationTab = null;
  }

  /** Injects the page scripts into a tab that lacks them. False without site access. */
  async #loadPageScripts(tabId: number): Promise<boolean> {
    const scripting = this.#chrome.scripting;
    if (!scripting?.executeScript) return false;
    try {
      await bootstrapContentScripts(scripting as unknown as Parameters<typeof bootstrapContentScripts>[0], tabId);
      return true;
    } catch {
      return false;
    }
  }

  /**
   * The toolbar icon mirrors the app's dictation, so there is feedback in Chrome
   * even on pages Rattle can't draw on (no site access, chrome:// pages).
   */
  #showDictationBadge(state: NonNullable<MacStatus['dictation']>): void {
    const action = this.#chrome.action;
    if (!action) return;
    if (this.#badgeTimer !== undefined) clearTimeout(this.#badgeTimer);
    this.#badgeTimer = undefined;
    const text = state === 'listening' ? '●' : state === 'processing' ? '…' : '';
    const title =
      state === 'listening' ? 'Rattle for Mac is listening' : state === 'processing' ? 'Rattle for Mac is writing' : '';
    void action.setBadgeBackgroundColor?.({ color: '#1a1a1a' })?.catch?.(() => undefined);
    void action.setBadgeTextColor?.({ color: '#ffffff' })?.catch?.(() => undefined);
    void action.setBadgeText?.({ text })?.catch?.(() => undefined);
    void action.setTitle?.({ title })?.catch?.(() => undefined);
  }

  /** `BrowserContext` for a tab (the active one by default), or nothing if the page is out of reach. */
  async collectContext(tabId?: number): Promise<BrowserContext | undefined> {
    const tab = await this.#resolveTab(tabId);
    if (!tab?.id) return undefined;
    if (tab.url && !/^https?:/.test(tab.url)) return undefined;

    let fromPage: BrowserContext | null = null;
    const ask = () =>
      this.#sendToTab<BrowserContext | null>(tab.id!, { t: 'CONTEXT_GET' }, this.#targetFrame(tab.id!) ?? 0);
    try {
      fromPage = await ask();
    } catch {
      // A tab opened before site access was granted has no page script yet: load it and ask again.
      if (await this.#loadPageScripts(tab.id)) fromPage = await ask().catch(() => null);
    }

    const url = tab.url ?? fromPage?.url;
    if (!url) return undefined;
    const favicon = await this.#favicons?.dataUrl(url).catch(() => undefined);
    return {
      ...fromPage,
      // Report the tab's page, even when the focused field lives in an iframe.
      url,
      title: tab.title ?? fromPage?.title ?? '',
      host: hostnameOf(url) ?? fromPage?.host ?? '',
      ...(favicon ? { favicon } : {}),
    };
  }

  /** Visible text of a tab for summaries and questions. */
  async readPage(tabId: number): Promise<PageText> {
    try {
      const [injection] = await this.#chrome.scripting.executeScript({
        target: { tabId },
        func: () => ({
          url: location.href,
          title: document.title,
          text: document.body?.innerText ?? '',
        }),
      });
      const page = injection?.result as PageText | undefined;
      if (page) return { ...page, text: capPageText(page.text) };
    } catch {
      // Fall through to the content script, which exists wherever site access was granted.
    }
    const page = await this.#sendToTab<PageText>(tabId, { t: 'PAGE_TEXT_GET' }, 0);
    if (!page) throw new Error('This page cannot be read.');
    return { ...page, text: capPageText(page.text) };
  }

  async activePageText(): Promise<MacReply<PageText>> {
    const tab = await this.#resolveTab();
    if (!tab?.id || (tab.url && !/^https?:/.test(tab.url))) {
      return { ok: false, error: 'Open a web page to include it.', code: 'failed' };
    }
    try {
      return { ok: true, result: await this.readPage(tab.id) };
    } catch {
      return { ok: false, error: 'Rattle can’t read this page. Allow website access in Settings.', code: 'failed' };
    }
  }

  async handleEvent(event: BridgeEvent): Promise<void> {
    switch (event.event) {
      case 'context.request': {
        this.#dictationTab = null;
        const tab = await this.#resolveTab().catch(() => undefined);
        const context = tab?.id !== undefined ? await this.collectContext(tab.id).catch(() => undefined) : undefined;
        if (context) await this.#sendContext(context, tab?.id);
        else if (tab && !tab.url && this.#now() - this.#lastNoAccessNote > 30 * 60_000) {
          // Without site access Chrome hides the tab's address: say why the app got no context.
          this.#lastNoAccessNote = this.#now();
          void this.logActivity({
            feature: 'dictation',
            title: 'Rattle for Mac dictated without the page',
            detail: 'Allow website access so Chrome can share the page and show the pill there',
            ok: false,
          });
        }
        return;
      }
      case 'dictation.state':
        this.#showDictationBadge(event.dictation);
        this.#sendDictationToTab(event.dictation);
        return;
      case 'activity':
        this.#broadcastActivity({ ...event.entry, source: 'mac' });
        return;
      case 'meeting.state': {
        const state = meetingStateFromEvent(event);
        const meeting = this.#meeting;
        if (meeting) {
          await this.#sendToTab(meeting.tabId, { t: 'MEETING_STATE', state, here: true }).catch(() => undefined);
          if (!state.recording) this.#meeting = null;
        }
        return;
      }
      default:
        return;
    }
  }

  async meetingDetected(tabId: number | undefined, message: MeetingDetected): Promise<MeetingOffer> {
    const none = { offer: false, recordingHere: false };
    if (tabId === undefined) return none;
    const settings = await this.#settings.get();
    const status = this.#bridge.status;
    if (!settings.mac.enabled || !settings.mac.offerMeetingRecording || status.state !== 'connected') return none;

    if (status.meeting?.recording) {
      // The app is already recording, most likely this very call: let this tab
      // feed it participants and speakers, but never stop what it didn't start.
      if (!this.#meeting) this.#meeting = { tabId, url: message.url, startedHere: false };
      return { offer: false, recordingHere: this.#meeting.tabId === tabId, startedAt: status.meeting.startedAt };
    }
    return { offer: true, recordingHere: false };
  }

  async meetingStart(tabId: number | undefined, message: MeetingStart): Promise<MacReply<MeetingState>> {
    if (tabId === undefined) return { ok: false, error: 'Meetings can only start from a tab.', code: 'bad_request' };
    const { platform, url, title, participants } = message;
    const reply = await toReply(this.#bridge.request('meeting.start', { platform, url, title, participants }));
    if (reply.ok) {
      this.#meeting = { tabId, url, startedHere: true };
      this.#bridge.updateMeeting(reply.result);
    }
    void this.logActivity({
      feature: 'meeting',
      title: reply.ok
        ? `Recording ${title || PLATFORM_NAMES[platform]} in Rattle for Mac`
        : 'Couldn’t start recording the meeting',
      detail: reply.ok
        ? participants?.length
          ? `You chose Record · ${participants.length} ${participants.length === 1 ? 'person' : 'people'} on the call`
          : 'You chose Record'
        : reply.error,
      site: hostnameOf(url) ?? undefined,
      ok: reply.ok,
    });
    return reply;
  }

  /** The in-page prompt was shown or dismissed. */
  async meetingPrompt(_tabId: number | undefined, message: MeetingPrompt): Promise<void> {
    await this.logActivity({
      feature: 'meeting',
      title:
        message.outcome === 'shown'
          ? `Offered to record ${PLATFORM_NAMES[message.platform]}`
          : `You skipped recording ${PLATFORM_NAMES[message.platform]}`,
      detail: message.outcome === 'shown' ? 'Asked on the call page' : 'Not now',
      site: hostnameOf(message.url) ?? undefined,
      ok: true,
    });
  }

  /** Stop from the in-page badge, the popup or the side panel. */
  async meetingStop(): Promise<MacReply<{ id?: string }>> {
    const reply = await toReply(this.#bridge.request('meeting.stop', {}));
    if (reply.ok) {
      this.#bridge.updateMeeting({ recording: false });
      const meeting = this.#meeting;
      this.#meeting = null;
      if (meeting) {
        await this.#sendToTab(meeting.tabId, { t: 'MEETING_STATE', state: { recording: false }, here: true }).catch(
          () => undefined,
        );
      }
    }
    void this.logActivity({
      feature: 'meeting',
      title: reply.ok ? 'Stopped recording from Chrome' : 'Couldn’t stop the recording',
      detail: reply.ok ? 'Rattle for Mac is writing the notes' : reply.error,
      ok: reply.ok,
    });
    return reply;
  }

  async meetingUpdate(tabId: number | undefined, message: MeetingUpdate): Promise<void> {
    if (tabId === undefined || this.#meeting?.tabId !== tabId) return;
    const { title, participants, speaking } = message;
    await this.#bridge.request('meeting.update', { title, participants, speaking }).catch(() => undefined);
  }

  async meetingEnded(tabId: number | undefined): Promise<void> {
    if (tabId !== undefined && this.#meeting?.tabId === tabId) await this.#stopMeeting();
  }

  async tabClosed(tabId: number): Promise<void> {
    if (this.#meeting?.tabId === tabId) await this.#stopMeeting();
  }

  /** Leaving the meeting site in the recording tab ends the call; in-site navigation is the watcher's call. */
  async tabNavigated(tabId: number, url: string): Promise<void> {
    if (this.#meeting?.tabId !== tabId) return;
    if (hostnameOf(url) !== hostnameOf(this.#meeting.url)) await this.#stopMeeting();
  }

  async handleMenuClick(info: MenuClickInfo, tab?: MenuTab): Promise<boolean> {
    const feature = info.menuItemId === MENU_SAVE_SELECTION ? 'note' : 'summary';
    const site = hostnameOf(tab?.url ?? info.pageUrl) ?? undefined;
    return handleContextMenuClick(info, tab, {
      request: request => this.request(request),
      readPage: tabId => this.readPage(tabId),
      feedback: (tabId, state, message) => {
        this.#feedback(tabId, state, message);
        if (state === 'working') return;
        void this.logActivity({
          feature,
          title: feature === 'note' ? 'Saved a selection to Rattle' : 'Summarized a page into a note',
          detail: state === 'done' ? `From the right-click menu${tab?.title ? ` · ${tab.title}` : ''}` : message,
          site,
          ok: state === 'done',
        });
      },
    });
  }

  async #stopMeeting(): Promise<void> {
    const meeting = this.#meeting;
    this.#meeting = null;
    if (!meeting?.startedHere) return;
    try {
      await this.#bridge.request('meeting.stop', {});
      this.#bridge.updateMeeting({ recording: false });
    } catch (error) {
      console.warn('Rattle for Mac could not stop the meeting', error);
    }
  }

  #feedback(tabId: number | undefined, state: 'working' | 'done' | 'failed', message: string): void {
    const action = this.#chrome.action;
    const text = state === 'working' ? '…' : state === 'done' ? '✓' : '!';
    void action?.setBadgeBackgroundColor?.({ color: '#000000' })?.catch?.(() => undefined);
    void action?.setBadgeText?.({ text })?.catch?.(() => undefined);
    void action?.setTitle?.({ title: message })?.catch?.(() => undefined);
    if (this.#badgeTimer !== undefined) clearTimeout(this.#badgeTimer);
    if (state !== 'working') {
      this.#badgeTimer = setTimeout(() => {
        void action?.setBadgeText?.({ text: '' })?.catch?.(() => undefined);
        void action?.setTitle?.({ title: '' })?.catch?.(() => undefined);
      }, BADGE_CLEAR_MS);
    }
    if (tabId !== undefined) void this.#sendToTab(tabId, { t: 'TOAST', text: message }, 0).catch(() => undefined);
  }

  /** Logs the link coming up or going away; reconnect attempts in between stay quiet. */
  #noteLinkChange(): void {
    const status = this.#bridge.status;
    const linked = status.state === 'connected';
    if (linked === this.#linked) return;
    if (!linked && status.state === 'connecting') return;
    this.#linked = linked;
    if (linked) {
      this.#aiMissing = false;
      void this.mergeVocabulary();
      void this.#sendPrefs();
      // Linked once: the "Link Rattle for Mac" banner never shows again.
      void updateMacPromo({ linkedOnce: true }).catch(() => undefined);
      void this.logActivity({
        feature: 'connection',
        title: status.appVersion ? `Linked to Rattle for Mac ${status.appVersion}` : 'Linked to Rattle for Mac',
        detail: 'Dictation, meetings and notes now go through the app',
        ok: true,
      });
      return;
    }
    this.#dictationTab = null;
    void this.logActivity(
      this.#unlinking
        ? {
            feature: 'connection',
            title: 'Unlinked Rattle for Mac',
            detail: 'Chrome dictates with Groq again',
            ok: true,
          }
        : {
            feature: 'connection',
            title: 'Lost the link to Rattle for Mac',
            detail: status.error || 'The app quit or stopped answering',
            ok: false,
          },
    );
  }

  #broadcastActivity(item: ActivityItem): void {
    void this.#chrome.runtime.sendMessage({ t: 'ACTIVITY_ADDED', item })?.catch?.(() => undefined);
  }

  #broadcastStatus(): void {
    void this.#chrome.runtime.sendMessage({ t: 'MAC_STATUS_CHANGED', status: this.status() })?.catch?.(() => undefined);
  }

  async #resolveTab(tabId?: number): Promise<chrome.tabs.Tab | undefined> {
    if (tabId !== undefined) return this.#chrome.tabs.get(tabId).catch(() => undefined);
    const [tab] = await this.#chrome.tabs.query({ active: true, lastFocusedWindow: true });
    return tab;
  }

  #sendToTab<Result>(tabId: number, message: Msg, frameId?: number): Promise<Result> {
    const send = this.#chrome.tabs.sendMessage as unknown as (
      targetTabId: number,
      payload: unknown,
      options?: { frameId: number },
    ) => Promise<Result>;
    return frameId === undefined ? send(tabId, message) : send(tabId, message, { frameId });
  }
}

export { MacLink };
export type { MacLinkDependencies, MeetingTab };
