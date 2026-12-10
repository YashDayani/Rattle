// @vitest-environment jsdom

import {
  indicatorMode,
  installFloatingIndicator,
  removeStalePills,
  shouldRetainTerminalFeedback,
} from './indicator.js';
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

describe('replacing the pill after an extension update', () => {
  it('removes its own pill when torn down, and a late settings reply does not bring it back', async () => {
    const pills = () => document.querySelectorAll('[data-rattle="pill"]').length;
    const before = pills();
    let answerSettings: (value: unknown) => void = () => undefined;
    const runtime = {
      onMessage: { addListener: vi.fn() },
      sendMessage: vi.fn(() => new Promise(resolve => (answerSettings = resolve))),
    };
    const destroy = installFloatingIndicator(document, runtime);
    expect(pills()).toBe(before + 1);

    destroy();
    answerSettings({ ui: { showIndicator: true } });
    await Promise.resolve();
    expect(pills()).toBe(before);
  });

  it('clears tagged pills and untagged pills from 0.6.1, and leaves the page alone', () => {
    const tagged = document.createElement('div');
    tagged.setAttribute('data-rattle', 'pill');
    const legacy = document.createElement('div');
    legacy.style.cssText = 'bottom:20px;display:none;pointer-events:auto;position:fixed;right:20px;z-index:2147483647;';
    const pageWidget = document.createElement('div');
    pageWidget.style.cssText = 'bottom:20px;position:fixed;right:20px;z-index:2147483647;';
    pageWidget.textContent = 'Chat with us';
    const meeting = document.createElement('div');
    meeting.setAttribute('data-rattle', 'meeting');
    document.body.append(tagged, legacy, pageWidget, meeting);

    removeStalePills(document);

    expect(tagged.isConnected).toBe(false);
    expect(legacy.isConnected).toBe(false);
    expect(pageWidget.isConnected).toBe(true);
    expect(meeting.isConnected).toBe(true);
    pageWidget.remove();
    meeting.remove();
  });
});
