import { startContentRuntime } from './runtime.js';
import { describe, expect, it, vi } from 'vitest';

describe('startContentRuntime', () => {
  it('reports the field that was focused before the content script was injected', () => {
    const send = vi.fn().mockResolvedValue(undefined);
    const focusedInput = {
      disabled: false,
      isConnected: true,
      isContentEditable: false,
      readOnly: false,
      tagName: 'INPUT',
      type: 'text',
    } as unknown as HTMLInputElement;
    const documentLike = {
      activeElement: focusedInput,
      addEventListener: vi.fn(),
    } as unknown as Document;
    const runtime = { onMessage: { addListener: vi.fn() } };

    startContentRuntime({ documentLike, runtime, send });

    expect(send).toHaveBeenCalledWith({
      t: 'TARGET_READY',
      target: { isContentEditable: false, tagName: 'INPUT' },
    });
  });

  it('answers a target probe only after it has reported the focused field', async () => {
    const send = vi.fn().mockResolvedValue(undefined);
    const focusedInput = {
      disabled: false,
      isConnected: true,
      isContentEditable: false,
      readOnly: false,
      tagName: 'TEXTAREA',
    } as unknown as HTMLTextAreaElement;
    const documentLike = {
      activeElement: focusedInput,
      addEventListener: vi.fn(),
    } as unknown as Document;
    let listener:
      | ((message: unknown, sender: unknown, sendResponse: (response: unknown) => void) => boolean | void)
      | undefined;
    const runtime = {
      onMessage: {
        addListener: vi.fn(callback => {
          listener = callback;
        }),
      },
    };

    startContentRuntime({ documentLike, runtime, send });
    send.mockClear();
    const sendResponse = vi.fn();

    const handled = listener?.({ t: 'TARGET_PROBE' }, {}, sendResponse);
    await vi.waitFor(() => expect(sendResponse).toHaveBeenCalledWith({ hasTarget: true }));

    expect(handled).toBe(true);
    expect(send).toHaveBeenCalledWith({
      t: 'TARGET_READY',
      target: { isContentEditable: false, tagName: 'TEXTAREA' },
    });
  });

  it('does not re-report a retained field when an inactive frame is probed', async () => {
    const send = vi.fn().mockResolvedValue(undefined);
    const oldInput = {
      disabled: false,
      isConnected: true,
      isContentEditable: false,
      readOnly: false,
      tagName: 'INPUT',
      type: 'text',
    } as unknown as HTMLInputElement;
    let activeElement: Element | null = oldInput;
    const documentLike = {
      get activeElement() {
        return activeElement;
      },
      addEventListener: vi.fn(),
    } as unknown as Document;
    let listener:
      | ((message: unknown, sender: unknown, sendResponse: (response: unknown) => void) => boolean | void)
      | undefined;
    const runtime = {
      onMessage: {
        addListener: vi.fn(callback => {
          listener = callback;
        }),
      },
    };

    startContentRuntime({ documentLike, runtime, send });
    await vi.waitFor(() => expect(send).toHaveBeenCalledTimes(1));
    send.mockClear();
    activeElement = { tagName: 'DIV' } as unknown as Element;
    const sendResponse = vi.fn();

    listener?.({ t: 'TARGET_PROBE' }, {}, sendResponse);
    await vi.waitFor(() => expect(sendResponse).toHaveBeenCalledWith({ hasTarget: false }));

    expect(send).toHaveBeenCalledWith({ t: 'TARGET_READY', target: null });
  });
});
