import { installShortcuts } from './shortcuts';
import { cloneDefaultBindings } from '@extension/shared';
import { describe, expect, it, vi } from 'vitest';
import type { ShortcutBindings } from '@extension/shared';

type Listener = (event: unknown) => void;

const setup = async (bindings: Partial<ShortcutBindings> = {}) => {
  const listeners: Record<string, Listener> = {};
  let onMessage: Listener | undefined;
  const send = vi.fn().mockResolvedValue({ ok: true, text: 'last words' });
  const writeClipboard = vi.fn().mockResolvedValue(undefined);

  installShortcuts({
    documentLike: {
      addEventListener: vi.fn((type: string, listener: Listener) => {
        listeners[type] = listener;
      }),
    } as never,
    loadConfig: async () => ({ bindings: { ...cloneDefaultBindings(), ...bindings }, shortcut: null }),
    onSettingsChanged: () => undefined,
    runtime: { onMessage: { addListener: (listener: Listener) => (onMessage = listener) } },
    send,
    writeClipboard,
  });

  await new Promise(resolve => setTimeout(resolve));

  const base = {
    altKey: false,
    code: '',
    ctrlKey: false,
    isComposing: false,
    isTrusted: true,
    key: '',
    metaKey: false,
    repeat: false,
    shiftKey: false,
  };
  const event = (extra: Record<string, unknown>) => ({
    ...base,
    preventDefault: vi.fn(),
    stopPropagation: vi.fn(),
    ...extra,
  });

  return {
    indicator: (state: string) => onMessage?.({ t: 'INDICATOR', state }),
    keydown: (extra: Record<string, unknown>) => {
      const e = event(extra);
      listeners.keydown?.(e);
      return e;
    },
    keyup: (extra: Record<string, unknown>) => listeners.keyup?.(event(extra)),
    send,
    writeClipboard,
  };
};

const pushDown = { code: 'Space', ctrlKey: true, key: ' ', shiftKey: true };

describe('installShortcuts', () => {
  it('starts on push-to-talk keydown and stops when the key is released', async () => {
    const h = await setup();
    const e = h.keydown(pushDown);
    h.indicator('RECORDING');
    h.keyup({ code: 'Space', key: ' ', ctrlKey: true, shiftKey: true });

    expect(e.preventDefault).toHaveBeenCalled();
    expect(h.send).toHaveBeenNthCalledWith(1, { t: 'SESSION_TOGGLE' });
    expect(h.send).toHaveBeenCalledTimes(2);
  });

  it('ignores auto-repeat so holding the keys does not toggle again', async () => {
    const h = await setup();
    h.keydown(pushDown);
    h.keydown({ ...pushDown, repeat: true });

    expect(h.send).toHaveBeenCalledTimes(1);
  });

  it('stops as soon as recording starts when the key was released first', async () => {
    const h = await setup();
    h.keydown(pushDown);
    h.keyup({ code: 'Space', key: ' ', ctrlKey: true, shiftKey: true });
    expect(h.send).toHaveBeenCalledTimes(1);

    h.indicator('RECORDING');

    expect(h.send).toHaveBeenCalledTimes(2);
  });

  it('does not end a hands-free session when the push chord is released', async () => {
    const h = await setup();
    h.indicator('RECORDING');
    h.keydown(pushDown);
    h.keyup({ code: 'Space', key: ' ', ctrlKey: true, shiftKey: true });

    expect(h.send).not.toHaveBeenCalled();
  });

  it('toggles on a hands-free binding', async () => {
    const h = await setup({ handsFree: ['Alt+H'] });
    h.keydown({ code: 'KeyH', altKey: true });

    expect(h.send).toHaveBeenCalledWith({ t: 'SESSION_TOGGLE' });
  });

  it('cancels with Escape only while dictation is running', async () => {
    const h = await setup();
    const idle = h.keydown({ code: 'Escape', key: 'Escape' });
    expect(idle.preventDefault).not.toHaveBeenCalled();
    expect(h.send).not.toHaveBeenCalled();

    h.indicator('RECORDING');
    h.keydown({ code: 'Escape', key: 'Escape' });

    expect(h.send).toHaveBeenCalledWith({ t: 'SESSION_CANCEL' });
  });

  it('pastes the last transcript', async () => {
    const h = await setup();
    h.keydown({ code: 'KeyV', altKey: true, shiftKey: true });

    expect(h.send).toHaveBeenCalledWith({ t: 'LAST_TRANSCRIPT', op: 'paste' });
  });

  it('copies the last transcript to the clipboard', async () => {
    const h = await setup();
    h.keydown({ code: 'KeyC', altKey: true, shiftKey: true });
    await vi.waitFor(() => expect(h.writeClipboard).toHaveBeenCalledWith('last words'));
  });

  it('ignores synthetic events dispatched by page scripts', async () => {
    const h = await setup();
    const e = h.keydown({ code: 'KeyV', altKey: true, shiftKey: true, isTrusted: false });
    h.keydown({ ...pushDown, isTrusted: false });

    expect(e.preventDefault).not.toHaveBeenCalled();
    expect(h.send).not.toHaveBeenCalled();
  });

  it('leaves an unbound action alone', async () => {
    const h = await setup({ pasteLast: [] });
    const e = h.keydown({ code: 'KeyV', altKey: true, shiftKey: true });

    expect(e.preventDefault).not.toHaveBeenCalled();
    expect(h.send).not.toHaveBeenCalled();
  });
});

describe('handing the page to a newer copy', () => {
  it('ties the key listeners to the stop signal, so an outdated copy goes quiet', () => {
    const addEventListener = vi.fn();
    const { signal } = new AbortController();
    installShortcuts({
      documentLike: { addEventListener } as never,
      loadConfig: async () => ({ bindings: cloneDefaultBindings(), shortcut: null }),
      onSettingsChanged: () => undefined,
      runtime: { onMessage: { addListener: vi.fn() } },
      send: vi.fn(),
      signal,
    });

    expect(addEventListener.mock.calls.map(([type, , options]) => [type, options])).toEqual([
      ['keydown', { capture: true, signal }],
      ['keyup', { capture: true, signal }],
    ]);
  });
});
