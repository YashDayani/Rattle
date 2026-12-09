// @vitest-environment jsdom

import { installBridgeResponder } from './bridge-responder.js';
import { describe, expect, it, vi } from 'vitest';

type Listener = (message: unknown, sender: unknown, sendResponse: (response: unknown) => void) => boolean | void;

const install = (win: Window = window) => {
  let listener: Listener | undefined;
  const toast = vi.fn();
  installBridgeResponder({
    runtime: { onMessage: { addListener: next => (listener = next) } },
    doc: document,
    win,
    toast,
  });
  const ask = (message: unknown) => {
    const sendResponse = vi.fn();
    listener?.(message, {}, sendResponse);
    return sendResponse;
  };
  return { ask, toast };
};

describe('installBridgeResponder', () => {
  it('answers context and page-text requests and shows toasts in the top frame', () => {
    document.body.innerHTML = '<textarea id="t"></textarea><p>Page body</p>';
    document.title = 'Doc';
    const textarea = document.getElementById('t') as HTMLTextAreaElement;
    textarea.value = 'Draft';
    textarea.focus();
    const { ask, toast } = install();

    expect(ask({ t: 'CONTEXT_GET' })).toHaveBeenCalledWith(
      expect.objectContaining({ title: 'Doc', field: expect.objectContaining({ kind: 'textarea', before: 'Draft' }) }),
    );
    expect(ask({ t: 'PAGE_TEXT_GET' })).toHaveBeenCalledWith(
      expect.objectContaining({ text: expect.stringContaining('Page body') }),
    );
    ask({ t: 'TOAST', text: 'Saved to Rattle.' });
    expect(toast).toHaveBeenCalledWith('Saved to Rattle.');
  });

  it('leaves page text and toasts to the top frame', () => {
    const frameWindow = { ...window, top: {} } as unknown as Window;
    const { ask, toast } = install(frameWindow);

    expect(ask({ t: 'PAGE_TEXT_GET' })).not.toHaveBeenCalled();
    ask({ t: 'TOAST', text: 'x' });
    expect(toast).not.toHaveBeenCalled();
    expect(ask({ t: 'SOMETHING_ELSE' })).not.toHaveBeenCalled();
  });
});
