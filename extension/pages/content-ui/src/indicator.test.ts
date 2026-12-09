// @vitest-environment jsdom

import { indicatorMode, installFloatingIndicator, macPillLabel, shouldRetainTerminalFeedback } from './indicator.js';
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

  it('names the Style the app chose', () => {
    expect(macPillLabel('email')).toBe('Rattle for Mac · Email style');
    expect(macPillLabel('personal')).toBe('Rattle for Mac · Personal style');
    expect(macPillLabel('other')).toBe('Rattle for Mac');
    expect(macPillLabel()).toBe('Rattle for Mac');
  });

  it('shows the app’s pill while it listens for this tab, even with the floating button off, then hides', async () => {
    const listeners: Array<(message: unknown) => void> = [];
    const runtime = {
      onMessage: { addListener: vi.fn(listener => listeners.push(listener)) },
      sendMessage: vi.fn().mockResolvedValue({ ui: { showIndicator: false } }),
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
      const button = shadowRoot?.querySelector('button') as HTMLButtonElement;
      expect(host?.style.display).toBe('none');

      listeners[0]?.({ t: 'MAC_DICTATION', state: 'listening', style: 'email' });
      expect(host?.style.display).toBe('block');
      expect(button.dataset.source).toBe('mac');
      expect(button.dataset.mode).toBe('recording');
      expect(button.textContent).toContain('Rattle for Mac · Email style');

      listeners[0]?.({ t: 'MAC_DICTATION', state: 'processing' });
      expect(button.dataset.mode).toBe('busy');
      expect(button.textContent).toContain('Email style');

      listeners[0]?.({ t: 'MAC_DICTATION', state: 'idle' });
      expect(button.dataset.source).toBe('chrome');
      expect(host?.style.display).toBe('none');
    } finally {
      attachShadow.mockRestore();
      host?.remove();
    }
  });
});
