import { isChordReleased, matchesChord, parseShortcut, SHORTCUT_ACTIONS, sendMessage } from '@extension/shared';
import type { Chord, ShortcutAction, ShortcutConfig } from '@extension/shared';

type ShortcutDocument = Pick<Document, 'addEventListener'>;

type ShortcutRuntime = { onMessage: { addListener: (listener: (message: unknown) => void) => void } };

interface ShortcutDependencies {
  documentLike?: ShortcutDocument;
  loadConfig?: () => Promise<ShortcutConfig>;
  onSettingsChanged?: (listener: () => void) => void;
  runtime?: ShortcutRuntime;
  send?: ShortcutSender;
  /** Aborted when a newer copy of this script takes over the page after an extension update. */
  signal?: AbortSignal;
  writeClipboard?: (text: string) => Promise<void>;
}

type ShortcutSender = (message: Parameters<typeof sendMessage>[0]) => Promise<unknown>;

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null;

const isIndicator = (message: unknown): message is { state: string; t: 'INDICATOR' } =>
  isRecord(message) && message.t === 'INDICATOR' && typeof message.state === 'string';

const SETTINGS_STORAGE_KEY = 'rattle.settings';

const watchSettings = (listener: () => void): void => {
  chrome.storage?.onChanged?.addListener((changes, area) => {
    if (area === 'local' && SETTINGS_STORAGE_KEY in changes) listener();
  });
};

const writeClipboardText = (text: string): Promise<void> => navigator.clipboard.writeText(text);

type ParsedBindings = Record<ShortcutAction, Chord[]>;

const parseBindings = (config: ShortcutConfig): ParsedBindings => {
  const parsed = {} as ParsedBindings;

  for (const action of SHORTCUT_ACTIONS) {
    parsed[action] = config.bindings[action].flatMap(binding => parseShortcut(binding) ?? []);
  }

  return parsed;
};

const IDLE_STATES = new Set(['IDLE', 'ERROR', 'RATE_LIMITED', 'BAD_KEY']);

/**
 * In-page shortcuts: push to talk, hands-free, paste/copy last transcript and
 * cancel.
 *
 * Push to talk is a real hold here, unlike the Chrome-owned global command that
 * only reports a key press: this listener sees both edges. A release that
 * arrives before the background reports RECORDING is remembered and applied as
 * soon as recording starts, so a quick tap still ends cleanly.
 *
 * These only work on pages where the content script runs; the Chrome command
 * (hands-free) remains the fallback everywhere else.
 */
const installShortcuts = (dependencies: ShortcutDependencies = {}): void => {
  const documentLike = dependencies.documentLike ?? document;
  const runtime = dependencies.runtime ?? (chrome.runtime as unknown as ShortcutRuntime);
  const loadConfig = dependencies.loadConfig ?? (() => sendMessage({ t: 'SHORTCUT_GET' }));
  const send: ShortcutSender = dependencies.send ?? (message => sendMessage(message));
  const writeClipboard = dependencies.writeClipboard ?? writeClipboardText;
  const onSettingsChanged = dependencies.onSettingsChanged ?? watchSettings;

  let bindings: ParsedBindings | null = null;
  let recording = false;
  let busy = false;
  let holding: Chord | null = null;
  let releasedEarly = false;

  const refresh = async () => {
    try {
      bindings = parseBindings(await loadConfig());
    } catch {
      // Background asleep or mid-reload; the previous bindings still apply.
    }
  };

  void refresh();
  onSettingsChanged(() => void refresh());

  const stop = () => {
    holding = null;
    releasedEarly = false;
    void send({ t: 'SESSION_TOGGLE' });
  };

  runtime.onMessage.addListener(message => {
    if (!isIndicator(message)) return;

    const nowRecording = message.state === 'RECORDING';
    recording = nowRecording;
    busy = !IDLE_STATES.has(message.state);

    if (nowRecording && releasedEarly) stop();
    if (!busy) {
      holding = null;
      releasedEarly = false;
    }
  });

  const matching = (action: ShortcutAction, event: KeyboardEvent): Chord | undefined =>
    bindings?.[action].find(chord => matchesChord(chord, event));

  const swallow = (event: KeyboardEvent) => {
    event.preventDefault();
    event.stopPropagation();
  };

  documentLike.addEventListener(
    'keydown',
    rawEvent => {
      const event = rawEvent as KeyboardEvent;

      // Page scripts can dispatch synthetic key events; only real key presses may
      // start the microphone or touch the user's transcripts.
      if (!event.isTrusted || !bindings || event.isComposing) return;

      // Only cancel while dictation is in flight, so a bare Esc never leaves the
      // page's own handlers (closing a dialog, leaving full screen) unreachable.
      if (matching('cancel', event) && busy) {
        swallow(event);
        holding = null;
        releasedEarly = false;
        void send({ t: 'SESSION_CANCEL' });
        return;
      }

      const pushChord = matching('pushToTalk', event);

      if (pushChord) {
        swallow(event);
        // Key auto-repeat keeps firing keydown while held; the first one started it.
        if (event.repeat || holding) return;
        // Hold must not end a session something else (hands-free) started.
        if (busy) return;
        holding = pushChord;
        releasedEarly = false;
        void send({ t: 'SESSION_TOGGLE' });
        return;
      }

      if (event.repeat) return;

      if (matching('handsFree', event)) {
        swallow(event);
        void send({ t: 'SESSION_TOGGLE' });
        return;
      }

      if (matching('pasteLast', event)) {
        swallow(event);
        void send({ t: 'LAST_TRANSCRIPT', op: 'paste' });
        return;
      }

      if (matching('copyLast', event)) {
        swallow(event);
        void (async () => {
          const result = (await send({ t: 'LAST_TRANSCRIPT', op: 'copy' })) as { ok?: boolean; text?: string };
          if (result?.ok && result.text) await writeClipboard(result.text).catch(() => undefined);
        })();
      }
    },
    { capture: true, signal: dependencies.signal },
  );

  documentLike.addEventListener(
    'keyup',
    rawEvent => {
      const event = rawEvent as KeyboardEvent;

      if (!event.isTrusted || !holding || !isChordReleased(holding, event)) return;

      // A chord emits one keyup per key; clearing on the first keeps the
      // trailing modifier releases from toggling dictation twice.
      if (recording) {
        stop();
        return;
      }

      // Recording has not been reported yet; end it the moment it is.
      holding = null;
      releasedEarly = true;
    },
    { capture: true, signal: dependencies.signal },
  );
};

export { installShortcuts };
export type { ShortcutDependencies };
