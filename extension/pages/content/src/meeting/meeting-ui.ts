import { createIconElement, ensureBrandFont, FLOW_BAR_CSS, formatElapsed } from '@extension/shared';

/**
 * The in-call prompt and the "Recording in Rattle" badge, drawn as the Mac
 * app's Flow Bar: a black capsule with a #30302f edge, white glyphs, a red
 * recording dot. A closed shadow root, built with DOM calls (no innerHTML) so
 * Trusted Types pages accept it. It sits top-right so it never covers the
 * call's own bottom toolbar.
 */
const styles = `
  ${FLOW_BAR_CSS}
  .stack { align-items:flex-end; display:flex; flex-direction:column; gap:8px; }
  .prompt { gap:10px; padding:0 5px 0 14px; }
  .badge { gap:8px; padding:0 5px 0 13px; }
  .badge--stopping .flow-btn { opacity:.6; }
`;

interface RecordingInfo {
  /** Epoch ms the app started recording; the badge counts up from it. */
  startedAt?: number;
  onStop?: () => void;
}

interface MeetingUi {
  showPrompt(handlers: { onRecord: () => void; onDismiss: () => void }): void;
  hidePrompt(): void;
  setRecording(recording: boolean, info?: RecordingInfo): void;
  destroy(): void;
}

const createMeetingUi = (doc: Document = document, now: () => number = Date.now): MeetingUi => {
  let host: HTMLDivElement | null = null;
  let root: HTMLDivElement | null = null;
  let prompt: HTMLDivElement | null = null;
  let badge: HTMLDivElement | null = null;
  let timer: number | undefined;

  const mount = (): HTMLDivElement => {
    if (root && host?.isConnected) return root;
    ensureBrandFont();
    host = doc.createElement('div');
    host.setAttribute('data-rattle', 'meeting');
    host.style.cssText = 'all:initial;position:fixed;right:20px;top:20px;z-index:2147483647;display:block;';
    const shadow = host.attachShadow({ mode: 'closed' });
    const style = doc.createElement('style');
    style.textContent = styles;
    root = doc.createElement('div');
    root.className = 'stack';
    shadow.append(style, root);
    (doc.body ?? doc.documentElement).append(host);
    return root;
  };

  const button = (label: string, tone: 'primary' | 'quiet', onClick: () => void) => {
    const element = doc.createElement('button');
    element.type = 'button';
    element.className = tone === 'primary' ? 'flow-btn flow-btn--primary' : 'flow-btn';
    element.textContent = label;
    element.addEventListener('click', onClick);
    return element;
  };

  const stopTimer = () => {
    if (timer !== undefined) window.clearInterval(timer);
    timer = undefined;
  };

  return {
    showPrompt({ onRecord, onDismiss }) {
      if (prompt) return;
      const stack = mount();
      prompt = doc.createElement('div');
      prompt.className = 'flow prompt';
      prompt.setAttribute('role', 'dialog');
      prompt.setAttribute('aria-label', 'Record this meeting in Rattle for Mac?');
      const icon = createIconElement(doc, 'meeting', 15, 2);
      icon.classList.add('flow-icon');
      const text = doc.createElement('span');
      text.className = 'label';
      text.textContent = 'Record this meeting in Rattle?';
      prompt.append(icon, text, button('Record', 'primary', onRecord), button('Not now', 'quiet', onDismiss));
      stack.prepend(prompt);
    },
    hidePrompt() {
      prompt?.remove();
      prompt = null;
    },
    setRecording(recording, info = {}) {
      if (!recording) {
        stopTimer();
        badge?.remove();
        badge = null;
        return;
      }
      const startedAt = info.startedAt ?? Number(badge?.dataset.startedAt || now());
      if (!badge) {
        const stack = mount();
        badge = doc.createElement('div');
        badge.className = 'flow badge';
        badge.setAttribute('role', 'status');
        const dot = doc.createElement('span');
        dot.className = 'rec-dot';
        dot.setAttribute('aria-hidden', 'true');
        const label = doc.createElement('span');
        label.className = 'label';
        label.textContent = 'Recording in Rattle';
        const time = doc.createElement('span');
        time.className = 'time muted';
        badge.append(dot, label, time);
        if (info.onStop) {
          const onStop = info.onStop;
          const stop = button('Stop', 'quiet', () => {
            badge?.classList.add('badge--stopping');
            stop.disabled = true;
            onStop();
          });
          stop.setAttribute('aria-label', 'Stop recording in Rattle for Mac');
          badge.append(stop);
        }
        stack.append(badge);
      } else {
        badge.classList.remove('badge--stopping');
        badge.querySelector('button')?.removeAttribute('disabled');
      }
      badge.dataset.startedAt = String(startedAt);
      const time = badge.querySelector('.time');
      const tick = () => {
        if (time) time.textContent = `· ${formatElapsed(now() - startedAt)}`;
      };
      tick();
      stopTimer();
      timer = window.setInterval(tick, 1000);
    },
    destroy() {
      stopTimer();
      host?.remove();
      host = null;
      root = null;
      prompt = null;
      badge = null;
    },
  };
};

export { createMeetingUi };
export type { MeetingUi, RecordingInfo };
