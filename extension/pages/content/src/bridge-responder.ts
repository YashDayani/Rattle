import { buildBrowserContext, readPageText } from './context.js';

type ResponderRuntime = {
  onMessage: {
    addListener: (
      listener: (message: unknown, sender: unknown, sendResponse: (response: unknown) => void) => boolean | void,
    ) => void;
  };
};

interface BridgeResponderDependencies {
  runtime?: ResponderRuntime;
  doc?: Document;
  win?: Window;
  toast?: (text: string) => void;
}

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null;

/**
 * Answers the background's Rattle for Mac questions from inside the page: the
 * focused field's context, the page text, and status toasts.
 */
const installBridgeResponder = ({
  runtime = chrome.runtime as unknown as ResponderRuntime,
  doc = document,
  win = window,
  toast,
}: BridgeResponderDependencies = {}): void => {
  runtime.onMessage.addListener((message, _sender, sendResponse) => {
    if (!isRecord(message)) return;
    switch (message.t) {
      case 'CONTEXT_GET':
        sendResponse(buildBrowserContext(doc, win));
        return;
      case 'PAGE_TEXT_GET':
        // Only the top document speaks for the page.
        if (win.top !== win) return;
        sendResponse(readPageText(doc));
        return;
      case 'TOAST':
        if (win.top === win && typeof message.text === 'string') toast?.(message.text);
        return;
      default:
        return;
    }
  });
};

export { installBridgeResponder };
