import {
  createDots,
  createIconElement,
  createWave,
  ensureBrandFont,
  FLOW_BAR_CSS,
  waveBarHeight,
} from '@extension/shared';
import type { DictationState, SessionSnapshot, SessionState, StyleCategory } from '@extension/shared';

type IndicatorKind = 'busy' | 'error' | 'idle' | 'recording' | 'success';
type IndicatorMode = { kind: IndicatorKind; label: string };
type FloatingAction = 'cancel' | 'toggle';

type FloatingRuntime = {
  onMessage: { addListener: (listener: (message: unknown) => void) => void };
  sendMessage: (message: unknown) => Promise<unknown>;
};

const terminalErrorStates = new Set<SessionState>(['BAD_KEY', 'ERROR', 'RATE_LIMITED']);
const busyStates = new Set<SessionState>(['CLEANING', 'FINALIZING', 'INSERTING', 'TRANSCRIBING']);

/** As many bars as the app's Flow Bar draws in its push-to-talk pill. */
const WAVE_BARS = 9;

const indicatorMode = (state: SessionState): IndicatorMode => {
  switch (state) {
    case 'IDLE':
      return { kind: 'idle', label: 'Dictate' };
    case 'RECORDING':
      return { kind: 'recording', label: 'Recording' };
    case 'FINALIZING':
      return { kind: 'busy', label: 'Finishing recording' };
    case 'TRANSCRIBING':
      return { kind: 'busy', label: 'Transcribing' };
    case 'CLEANING':
      return { kind: 'busy', label: 'Polishing text' };
    case 'INSERTING':
      return { kind: 'busy', label: 'Inserting text' };
    case 'PERSISTING':
      return { kind: 'success', label: 'Saved to history' };
    case 'BAD_KEY':
      return { kind: 'error', label: 'Groq key needs attention' };
    case 'RATE_LIMITED':
      return { kind: 'error', label: 'Groq limit reached' };
    case 'ERROR':
      return { kind: 'error', label: 'Dictation needs attention' };
    default:
      return { kind: 'idle', label: 'Dictate' };
  }
};

const shouldRetainTerminalFeedback = (previous: SessionState, next: SessionState): boolean =>
  (previous === 'PERSISTING' && next === 'IDLE') ||
  (terminalErrorStates.has(previous) && (next === 'PERSISTING' || next === 'IDLE'));

/** Position and the idle circle; the capsule itself comes from the shared Flow Bar sheet. */
const styles = `
  ${FLOW_BAR_CSS}
  .rattle-control { justify-content:center; max-width:340px; min-width:34px; }
  .rattle-control[data-mode="idle"] { gap:0; padding:0 8.5px; }
  .rattle-control[data-mode="idle"]:hover, .rattle-control[data-mode="idle"]:focus-visible { gap:8px; padding:0 14px 0 11px; }
  .rattle-control .text { display:inline-flex; max-width:280px; overflow:hidden; transition:max-width var(--motion-standard), opacity var(--motion-standard); }
  .rattle-control[data-mode="idle"] .text { max-width:0; opacity:0; }
  .rattle-control[data-mode="idle"]:hover .text, .rattle-control[data-mode="idle"]:focus-visible .text { max-width:200px; opacity:1; }
  .rattle-control .wave, .rattle-control .dots, .rattle-control .status-icon { display:none; }
  .rattle-control:not([data-mode="idle"]) .mic { display:none; }
  .rattle-control[data-mode="recording"] .wave { display:flex; }
  .rattle-control[data-mode="busy"] .dots { display:flex; }
  .rattle-control[data-source="chrome"][data-mode="recording"] .text,
  .rattle-control[data-source="chrome"][data-mode="busy"] .text { display:none; }
  .rattle-control[data-mode="error"] .status-icon--warn, .rattle-control[data-mode="success"] .status-icon--ok { display:block; }
  .rattle-control[data-mode="error"] .status-icon--warn { color:#f5a04a; }
`;

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null;

const isIndicatorMessage = (message: unknown): message is { t: 'INDICATOR'; state: SessionState; rms?: number } =>
  isRecord(message) &&
  message.t === 'INDICATOR' &&
  typeof message.state === 'string' &&
  (message.rms === undefined || typeof message.rms === 'number');

const isSessionStateMessage = (message: unknown): message is { t: 'SESSION_STATE'; snapshot: SessionSnapshot } =>
  isRecord(message) &&
  message.t === 'SESSION_STATE' &&
  isRecord(message.snapshot) &&
  typeof message.snapshot.state === 'string';

const isMacDictationMessage = (
  message: unknown,
): message is { t: 'MAC_DICTATION'; state: DictationState; style?: StyleCategory } =>
  isRecord(message) && message.t === 'MAC_DICTATION' && typeof message.state === 'string';

const isSettingsWithIndicator = (value: unknown): value is { ui: { showIndicator?: boolean } } =>
  isRecord(value) && isRecord(value.ui);

class FloatingIndicator {
  #action: FloatingAction = 'toggle';
  #bars: HTMLElement[] = [];
  #button: HTMLButtonElement | undefined;
  /** Set once a newer copy took over; late replies (settings, messages) must not mount the pill again. */
  #destroyed = false;
  #dismissTimer: number | undefined;
  #host: HTMLDivElement | undefined;
  #label: HTMLSpanElement | undefined;
  #lastState: SessionState = 'IDLE';
  /** Rolling input levels, oldest first, so the bars move like the app's waveform. */
  #levels: number[] = new Array(WAVE_BARS).fill(0);
  /** Rattle for Mac is dictating into this tab; its own Flow Bar shows that, so this pill stays out of the way. */
  #macActive = false;
  #wave: HTMLElement | undefined;
  #visible = true;

  constructor(
    private readonly document: Document,
    private readonly runtime: FloatingRuntime,
  ) {}

  update(state: SessionState, rms = 0, detail?: string): void {
    if (shouldRetainTerminalFeedback(this.#lastState, state)) return;

    this.#clearDismissTimer();
    this.#lastState = state;
    if (state !== 'RECORDING') this.#levels.fill(0);
    else this.#levels = [...this.#levels.slice(1), Math.max(0, Math.min(1, rms * 1.6))];
    this.#render(state, detail);

    if (state === 'PERSISTING') this.#scheduleReset(900);
    if (terminalErrorStates.has(state)) this.#scheduleReset(5_000);
  }

  /**
   * Rattle for Mac dictates into this tab (fn on the Mac, or the shortcut here).
   * The app shows its own Flow Bar with this site's icon, so a second pill here
   * would only repeat it: hide until the app goes idle.
   */
  setMac(state: DictationState): void {
    this.#macActive = state !== 'idle';
    this.#applyVisibility();
  }

  /** Removes the pill from the page, for a newer copy of this script taking over after an extension update. */
  destroy(): void {
    this.#destroyed = true;
    this.#clearDismissTimer();
    this.#host?.remove();
    this.#host = undefined;
    this.#button = undefined;
  }

  setVisible(visible: boolean): void {
    this.#visible = visible;
    this.mount();
    this.#applyVisibility();
  }

  #applyVisibility(): void {
    if (!this.#host) return;
    const show = !this.#macActive && (this.#visible || this.#lastState !== 'IDLE');
    this.#host.style.display = show ? 'block' : 'none';
  }

  #render(state: SessionState, detail?: string): void {
    this.mount();
    if (!this.#button || !this.#label || !this.#wave) return;

    const mode = indicatorMode(state);
    this.#action = busyStates.has(state) ? 'cancel' : 'toggle';
    this.#button.dataset.mode = mode.kind;
    this.#button.dataset.source = 'chrome';
    this.#button.setAttribute('aria-pressed', String(state === 'RECORDING'));
    this.#button.setAttribute('aria-label', this.#accessibleLabel(mode.label, state));
    this.#button.title = this.#title(state);
    this.#label.textContent = detail || mode.label;
    this.#wave.style.display = '';
    this.#applyVisibility();
    this.#updateWave();
  }

  private mount(): void {
    if (this.#host || this.#destroyed) return;
    ensureBrandFont();
    const doc = this.document;
    const host = doc.createElement('div');
    host.setAttribute('data-rattle', 'pill');
    host.style.cssText = 'bottom:20px;display:block;pointer-events:auto;position:fixed;right:20px;z-index:2147483647;';
    const shadow = host.attachShadow({ mode: 'closed' });
    const style = doc.createElement('style');
    style.textContent = styles;
    const button = doc.createElement('button');
    button.className = 'flow rattle-control';
    button.type = 'button';
    button.addEventListener('pointerdown', event => event.preventDefault());
    button.addEventListener('click', () => {
      const message = this.#action === 'cancel' ? { t: 'SESSION_CANCEL' } : { t: 'SESSION_TOGGLE' };
      void this.runtime.sendMessage(message).catch(() => undefined);
    });

    const mic = createIconElement(doc, 'rattle', 16, 2.25);
    mic.classList.add('flow-icon', 'mic');
    const warn = createIconElement(doc, 'warn', 14, 2);
    warn.classList.add('flow-icon', 'status-icon', 'status-icon--warn');
    const ok = createIconElement(doc, 'check', 14, 2);
    ok.classList.add('flow-icon', 'status-icon', 'status-icon--ok');
    const wave = createWave(doc, WAVE_BARS);
    const dots = createDots(doc);
    const text = doc.createElement('span');
    text.className = 'text';
    const label = doc.createElement('span');
    label.className = 'label';
    text.append(label);
    button.append(mic, warn, ok, wave.element, dots, text);
    shadow.append(style, button);
    (doc.body ?? doc.documentElement).append(host);

    this.#host = host;
    this.#button = button;
    this.#label = label;
    this.#bars = wave.bars;
    this.#wave = wave.element;
  }

  #accessibleLabel(label: string, state: SessionState): string {
    if (busyStates.has(state)) return `${label}. Click to cancel dictation.`;
    if (state === 'RECORDING') return 'Recording. Click to stop dictation.';
    return `${label}. Start dictation with Ctrl/⌘ + Shift + U.`;
  }

  #title(state: SessionState): string {
    if (busyStates.has(state)) return 'Cancel dictation';
    if (state === 'RECORDING') return 'Stop dictation · Ctrl/⌘ + Shift + U';
    return 'Start dictation · Ctrl/⌘ + Shift + U';
  }

  #scheduleReset(delay: number): void {
    this.#dismissTimer = window.setTimeout(() => {
      this.#dismissTimer = undefined;
      this.#lastState = 'IDLE';
      this.#render('IDLE');
    }, delay);
  }

  #clearDismissTimer(): void {
    if (this.#dismissTimer === undefined) return;
    window.clearTimeout(this.#dismissTimer);
    this.#dismissTimer = undefined;
  }

  #updateWave(): void {
    this.#bars.forEach((bar, index) => {
      bar.style.height = `${waveBarHeight(this.#levels[index] ?? 0)}px`;
    });
  }
}

/**
 * Removes pills left on the page by an older copy of the extension. Called only once this copy owns the page
 * (claimPage), so any pill already here is stale. Pills from 0.6.1 and earlier carry no data-rattle tag: they
 * are recognised by their exact shape, an empty fixed div in the bottom-right corner at the top z-index.
 */
const removeStalePills = (doc: Document = document): void => {
  for (const element of Array.from(doc.querySelectorAll<HTMLElement>('body > div, html > div'))) {
    const { style } = element;
    const tagged = element.getAttribute('data-rattle') === 'pill';
    const legacy =
      !element.hasAttribute('data-rattle') &&
      element.childNodes.length === 0 &&
      style.position === 'fixed' &&
      style.right === '20px' &&
      style.bottom === '20px' &&
      style.zIndex === '2147483647' &&
      style.pointerEvents === 'auto';
    if (tagged || legacy) element.remove();
  }
};

const installFloatingIndicator = (
  documentLike: Document = document,
  runtime: FloatingRuntime = chrome.runtime as unknown as FloatingRuntime,
): (() => void) => {
  const indicator = new FloatingIndicator(documentLike, runtime);
  indicator.update('IDLE');

  runtime.onMessage.addListener(message => {
    if (isIndicatorMessage(message)) indicator.update(message.state, message.rms);
    if (isSessionStateMessage(message)) indicator.update(message.snapshot.state, 0, message.snapshot.detail);
    if (isMacDictationMessage(message)) indicator.setMac(message.state);
  });

  void runtime.sendMessage({ t: 'SETTINGS_GET' }).then(
    settings => indicator.setVisible(!isSettingsWithIndicator(settings) || settings.ui.showIndicator !== false),
    () => undefined,
  );
  return () => indicator.destroy();
};

export { indicatorMode, installFloatingIndicator, removeStalePills, shouldRetainTerminalFeedback };
export type { FloatingRuntime, IndicatorMode };
