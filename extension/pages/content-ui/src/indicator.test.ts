// @vitest-environment jsdom

import { indicatorMode, installFloatingIndicator, shouldRetainTerminalFeedback } from './indicator.js';
import { describe, expect, it, vi } from 'vitest';

describe('indicatorMode', () => {
  it('uses motion states for capture and transcription', () => {
    expect(indicatorMode('RECORDING')).toEqual({ kind: 'recording', label: 'Recording' });
    expect(indicatorMode('TRANSCRIBING')).toEqual({ kind: 'busy', label: 'Transcribing' });
  });

  it('keeps an idle control available and retains terminal errors over the quick persistence transition', () => {
    expect(indicatorMode('IDLE')).toEqual({ kind: 'idle', label: 'Dictate' });
    expect(shouldRetainTerminalFeedback('ERROR', 'PERSISTING')).toBe(true);
    expect(shouldRetainTerminalFeedback('BAD_KEY', 'IDLE')).toBe(true);
    expect(shouldRetainTerminalFeedback('RECORDING', 'PERSISTING')).toBe(false);
  });

  it('always pairs errors with a written label in monochrome UI', () => {
    expect(indicatorMode('BAD_KEY')).toEqual({ kind: 'error', label: 'Groq key needs attention' });
  });

  it('keeps page focus, exposes the shortcut, and toggles or cancels from the floating control', async () => {
    const listeners: Array<(message: unknown) => void> = [];
    const runtime = {
      onMessage: { addListener: vi.fn(listener => listeners.push(listener)) },
      sendMessage: vi.fn().mockResolvedValue({ ui: { showIndicator: true } }),
    };
    const originalAttachShadow = HTMLElement.prototype.attachShadow;
    let shadowRoot: ShadowRoot | undefined;
    const attachShadow = vi.spyOn(HTMLElement.prototype, 'attachShadow').mockImplementation(function (
      this: HTMLElement,
      init: ShadowRootInit,
    ) {
      const root = originalAttachShadow.call(this, init);
      shadowRoot = root;
      return root;
    });
    const input = document.createElement('input');
    document.body.append(input);
    input.focus();

    try {
      installFloatingIndicator(document, runtime);
      await Promise.resolve();
      const button = shadowRoot?.querySelector('button') as HTMLButtonElement;
      const pointerDown = new Event('pointerdown', { bubbles: true, cancelable: true });

      button.dispatchEvent(pointerDown);
      button.click();

      expect(pointerDown.defaultPrevented).toBe(true);
      expect(document.activeElement).toBe(input);
      expect(button.title).toContain('Ctrl/⌘ + Shift + U');
      expect(runtime.sendMessage).toHaveBeenCalledWith({ t: 'SESSION_TOGGLE' });

      listeners[0]?.({
        t: 'SESSION_STATE',
        snapshot: { frameId: 0, startedAt: 1, state: 'TRANSCRIBING', tabId: 42 },
      });
      button.click();

      expect(button.textContent).toContain('Transcribing');
      expect(runtime.sendMessage).toHaveBeenCalledWith({ t: 'SESSION_CANCEL' });
    } finally {
      attachShadow.mockRestore();
      input.remove();
    }
  });

  it('steps aside while Rattle for Mac dictates here, since the app shows its own Flow Bar', async () => {
    const listeners: Array<(message: unknown) => void> = [];
    const runtime = {
      onMessage: { addListener: vi.fn(listener => listeners.push(listener)) },
      sendMessage: vi.fn().mockResolvedValue({ ui: { showIndicator: true } }),
    };
    const originalAttachShadow = HTMLElement.prototype.attachShadow;
    let shadowRoot: ShadowRoot | undefined;
    let host: HTMLElement | undefined;
    const attachShadow = vi.spyOn(HTMLElement.prototype, 'attachShadow').mockImplementation(function (
      this: HTMLElement,
      init: ShadowRootInit,
    ) {
      shadowRoot = originalAttachShadow.call(this, init);
      host = shadowRoot.host as HTMLElement;
      return shadowRoot;
    });

    try {
      installFloatingIndicator(document, runtime);
      await Promise.resolve();
      await Promise.resolve();
      expect(host?.style.display).toBe('block');

      listeners[0]?.({ t: 'MAC_DICTATION', state: 'listening', style: 'email' });
      expect(host?.style.display).toBe('none');

      listeners[0]?.({ t: 'MAC_DICTATION', state: 'processing' });
      expect(host?.style.display).toBe('none');

      listeners[0]?.({ t: 'MAC_DICTATION', state: 'idle' });
      expect(host?.style.display).toBe('block');
    } finally {
      attachShadow.mockRestore();
      host?.remove();
    }
  });
});
