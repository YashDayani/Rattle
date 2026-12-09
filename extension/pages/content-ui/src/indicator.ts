import {
  createDots,
  createIconElement,
  createWave,
  ensureBrandFont,
  FLOW_BAR_CSS,
  styleLabel,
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

/** "Rattle for Mac · Email style": what the pill says while the app listens for this page. */
const macPillLabel = (style?: StyleCategory): string => {
  const label = styleLabel(style);
  return label ? `Rattle for Mac · ${label}` : 'Rattle for Mac';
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
  /* While Rattle for Mac dictates here, the pill leads with the Rattle mark, like the app's own bar. */
  .rattle-control[data-source="mac"]:not([data-mode="idle"]) .mic { display:block; }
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
  #dismissTimer: number | undefined;
  #host: HTMLDivElement | undefined;
  #label: HTMLSpanElement | undefined;
  #lastState: SessionState = 'IDLE';
  /** Rolling input levels, oldest first, so the bars move like the app's waveform. */
  #levels: number[] = new Array(WAVE_BARS).fill(0);
  #mac: { state: DictationState; style?: StyleCategory } | null = null;
  #wave: HTMLElement | undefined;
  #autoWave: HTMLElement | undefined;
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
   * Mirrors Rattle for Mac's dictation in this page: the app listens (fn on the
   * Mac, or the shortcut here) and this tab gave it context, so the pill says so
   * and names the Style the app chose. The app sends no levels, so the bars run
   * on their own. Back to the browser state when the app goes idle.
   */
  setMac(state: DictationState, style?: StyleCategory): void {
    this.#mac = state === 'idle' ? null : { state, style: style ?? this.#mac?.style };
    this.#render(this.#lastState);
  }

  setVisible(visible: boolean): void {
    this.#visible = visible;
    this.mount();
    this.#applyVisibility();
  }

  #applyVisibility(): void {
    if (!this.#host) return;
    // The app's pill shows even with the floating control hidden: it is feedback, not a control.
    const show = this.#visible || this.#mac !== null || this.#lastState !== 'IDLE';
    this.#host.style.display = show ? 'block' : 'none';
  }

  #render(state: SessionState, detail?: string): void {
    this.mount();
    if (!this.#button || !this.#label || !this.#wave || !this.#autoWave) return;

    const mac = this.#mac;
    if (mac && state === 'IDLE') {
      const listening = mac.state === 'listening';
      const label = macPillLabel(mac.style);
      this.#action = 'toggle';
      this.#button.dataset.mode = listening ? 'recording' : 'busy';
      this.#button.dataset.source = 'mac';
      this.#button.setAttribute('aria-pressed', String(listening));
      this.#button.setAttribute('aria-label', listening ? `${label}, listening. Click to stop.` : `${label}, writing.`);
      this.#button.title = listening ? 'Stop dictation in Rattle for Mac' : 'Rattle for Mac is writing';
      this.#label.textContent = label;
      // Inline display wins over the stylesheet: the app's bars run on their own.
      this.#wave.style.display = 'none';
      this.#autoWave.style.display = listening ? 'flex' : 'none';
      this.#applyVisibility();
      return;
    }

    const mode = indicatorMode(state);
    this.#action = busyStates.has(state) ? 'cancel' : 'toggle';
    this.#button.dataset.mode = mode.kind;
    this.#button.dataset.source = 'chrome';
    this.#button.setAttribute('aria-pressed', String(state === 'RECORDING'));
    this.#button.setAttribute('aria-label', this.#accessibleLabel(mode.label, state));
    this.#button.title = this.#title(state);
    this.#label.textContent = detail || mode.label;
    this.#wave.style.display = '';
    this.#autoWave.style.display = 'none';
    this.#applyVisibility();
    this.#updateWave();
  }

  private mount(): void {
    if (this.#host) return;
    ensureBrandFont();
    const doc = this.document;
    const host = doc.createElement('div');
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
    const autoWave = createWave(doc, 5, true);
    const dots = createDots(doc);
    const text = doc.createElement('span');
    text.className = 'text';
    const label = doc.createElement('span');
    label.className = 'label';
    text.append(label);
    button.append(mic, warn, ok, wave.element, autoWave.element, dots, text);
    shadow.append(style, button);
    (doc.body ?? doc.documentElement).append(host);

    this.#host = host;
    this.#button = button;
    this.#label = label;
    this.#bars = wave.bars;
    this.#wave = wave.element;
    this.#autoWave = autoWave.element;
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

const installFloatingIndicator = (
  documentLike: Document = document,
  runtime: FloatingRuntime = chrome.runtime as unknown as FloatingRuntime,
): void => {
  const indicator = new FloatingIndicator(documentLike, runtime);
  indicator.update('IDLE');

  runtime.onMessage.addListener(message => {
    if (isIndicatorMessage(message)) indicator.update(message.state, message.rms);
    if (isSessionStateMessage(message)) indicator.update(message.snapshot.state, 0, message.snapshot.detail);
    if (isMacDictationMessage(message)) indicator.setMac(message.state, message.style);
  });

  void runtime.sendMessage({ t: 'SETTINGS_GET' }).then(
    settings => indicator.setVisible(!isSettingsWithIndicator(settings) || settings.ui.showIndicator !== false),
    () => undefined,
  );
};

export { indicatorMode, installFloatingIndicator, macPillLabel, shouldRetainTerminalFeedback };
export type { FloatingRuntime, IndicatorMode };
