import { createIconElement, ensureBrandFont, FLOW_BAR_CSS } from '@extension/shared';

const TOAST_HOST_ID = 'rattle-toast';

type ToastTone = 'info' | 'working' | 'done' | 'failed';

let toast: { element: HTMLElement; icon: HTMLElement; label: HTMLElement } | null = null;
let hideTimer: number | undefined;

const styles = `
  ${FLOW_BAR_CSS}
  .toast { max-width:min(520px, 90vw); opacity:0; pointer-events:none; transform:translateY(6px); transition:opacity var(--motion-standard), transform var(--motion-standard); }
  .toast[data-open="true"] { opacity:1; transform:none; }
  .toast .icon { display:flex; }
  .toast .icon:empty { display:none; }
  .toast[data-tone="failed"] .icon { color:#f5a04a; }
  .toast[data-tone="working"] .icon { opacity:.7; }
  @media (prefers-reduced-motion: reduce) { .toast { transform:none; } }
`;

/**
 * Infers the tone from the background's wording, which is all a TOAST carries:
 * "Saving…" is work in progress, "couldn’t"/"isn’t" is a failure.
 */
const toneFor = (text: string): ToastTone => {
  if (/…$|\.\.\.$/.test(text.trim())) return 'working';
  if (/couldn.t|can.t|isn.t|failed|error|no text/i.test(text)) return 'failed';
  if (/saved|copied|done|recording|stopped/i.test(text)) return 'done';
  return 'info';
};

const mountToast = (doc: Document) => {
  if (toast?.element.isConnected) return toast;

  ensureBrandFont();
  const host = doc.createElement('div');
  host.id = TOAST_HOST_ID;
  host.setAttribute('aria-live', 'polite');
  host.setAttribute('role', 'status');
  host.tabIndex = -1;
  host.style.cssText =
    'all:initial;bottom:24px;display:block;left:50%;pointer-events:none;position:fixed;transform:translateX(-50%);z-index:2147483647;';

  const shadowRoot = host.attachShadow({ mode: 'closed' });
  const style = doc.createElement('style');
  style.textContent = styles;
  const element = doc.createElement('div');
  element.className = 'flow toast';
  const icon = doc.createElement('span');
  icon.className = 'icon';
  const label = doc.createElement('span');
  label.className = 'label';
  element.append(icon, label);
  shadowRoot.append(style, element);
  (doc.body ?? doc.documentElement).append(host);

  toast = { element, icon, label };
  return toast;
};

/** A short, non-interactive status line at the bottom of the page, drawn like the Flow Bar. */
const showToast = (text: string, durationMs = 3000, doc: Document = document): void => {
  const { element, icon, label } = mountToast(doc);
  const tone = toneFor(text);
  label.textContent = text;
  element.dataset.tone = tone;
  icon.replaceChildren(
    ...(tone === 'failed'
      ? [createIconElement(doc, 'warn', 14, 2)]
      : tone === 'done'
        ? [createIconElement(doc, 'check', 14, 2)]
        : []),
  );
  element.dataset.open = 'true';

  if (hideTimer !== undefined) window.clearTimeout(hideTimer);
  hideTimer = window.setTimeout(() => {
    element.dataset.open = 'false';
  }, durationMs);
};

export { showToast, toneFor };
