import { isInsertTextMessage, isRecordingIndicator, isTargetProbeMessage } from './content-message.js';
import { insertText } from './index-strategy.js';
import { resolveTarget, TargetTracker } from './target-resolver.js';
import { sendMessage } from '@extension/shared';
import type { Msg } from '@extension/shared';

type ContentDocument = Pick<Document, 'activeElement' | 'addEventListener'>;
type ContentMessageListener = (
  message: unknown,
  sender: unknown,
  sendResponse: (response: unknown) => void,
) => boolean | void;
type ContentRuntime = { onMessage: { addListener: (listener: ContentMessageListener) => void } };
type ContentMessage = Extract<Msg, { t: 'INSERT_RESULT' | 'TARGET_READY' }>;
type ContentMessageSender = (message: ContentMessage) => Promise<unknown>;

interface ContentRuntimeDependencies {
  documentLike?: ContentDocument;
  insert?: typeof insertText;
  onClipboardFallback?: () => void;
  runtime?: ContentRuntime;
  send?: ContentMessageSender;
  /** Aborted when a newer copy of this script takes over the page after an extension update. */
  signal?: AbortSignal;
}

const sendRuntimeMessage: ContentMessageSender = message => sendMessage(message);

/**
 * Tracks targets as soon as a document is available, including the field that
 * was focused before an imperative post-reload injection ran.
 */
const startContentRuntime = (dependencies: ContentRuntimeDependencies = {}): void => {
  const documentLike = dependencies.documentLike ?? document;
  const runtime = dependencies.runtime ?? (chrome.runtime as unknown as ContentRuntime);
  const send = dependencies.send ?? sendRuntimeMessage;
  const insert = dependencies.insert ?? insertText;
  const targetTracker = new TargetTracker();

  /**
   * `current` asks only about the field focused right now: a probe from the
   * background must not let a frame claim a field it merely remembers.
   */
  const reportTarget = async (current = false): Promise<boolean> => {
    const remembered = targetTracker.capture(documentLike);
    const target = current ? resolveTarget(documentLike) : remembered;
    try {
      await send({
        t: 'TARGET_READY',
        target: target ? { tagName: target.tagName, isContentEditable: target.isContentEditable } : null,
      });
      return Boolean(target);
    } catch {
      return false;
    }
  };

  // Preserve the active iframe's field before a global hotkey ever fires.
  documentLike.addEventListener('focusin', () => void reportTarget(), { capture: true, signal: dependencies.signal });
  void reportTarget();

  runtime.onMessage.addListener((message, _sender, sendResponse) => {
    if (isTargetProbeMessage(message)) {
      void reportTarget(true).then(hasTarget => sendResponse({ hasTarget }));
      return true;
    }

    if (isRecordingIndicator(message)) {
      void reportTarget();
      return;
    }

    if (!isInsertTextMessage(message)) return;

    void (async () => {
      const result = await insert({
        onClipboardFallback: dependencies.onClipboardFallback ?? (() => undefined),
        target: targetTracker.get(documentLike),
        text: message.text,
        trailingSpace: message.trailingSpace,
      });

      targetTracker.clear();
      sendResponse(result);
      await send({ t: 'INSERT_RESULT', ...result });
    })().catch(() => sendResponse({ ok: false, strategy: null }));

    return true;
  });
};

export { startContentRuntime };
export type { ContentRuntimeDependencies };
