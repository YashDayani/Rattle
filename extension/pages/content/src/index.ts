import { installBridgeResponder } from './bridge-responder';
import { isMeetingHost } from './meeting/detectors';
import { createMeetingUi } from './meeting/meeting-ui';
import { startMeetingWatcher } from './meeting/meeting-watcher';
import { startContentRuntime } from './runtime';
import { installShortcuts } from './shortcuts';
import { showToast } from './toast';
import { sendMessage } from '@extension/shared';

type ContentGlobal = typeof globalThis & { __rattleContentRuntimeInstalled?: boolean };

const contentGlobal = globalThis as ContentGlobal;

if (!contentGlobal.__rattleContentRuntimeInstalled) {
  contentGlobal.__rattleContentRuntimeInstalled = true;
  startContentRuntime({ onClipboardFallback: () => showToast('Copied — press Ctrl+V') });
  installShortcuts();
  installBridgeResponder({ toast: text => showToast(text, 4000) });

  // Meeting clients only. Zoom's web client may render the call inside a frame,
  // so any frame on a meeting host watches; only the one with the call UI fires.
  if (isMeetingHost(window.location.hostname)) {
    startMeetingWatcher({
      send: message => sendMessage(message),
      onMessage: listener => chrome.runtime.onMessage.addListener(message => listener(message)),
      ui: createMeetingUi(),
      notify: text => showToast(text, 5000),
    });
  }
}
