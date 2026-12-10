import { installBridgeResponder } from './bridge-responder';
import { isMeetingHost } from './meeting/detectors';
import { createMeetingUi } from './meeting/meeting-ui';
import { startMeetingWatcher } from './meeting/meeting-watcher';
import { startContentRuntime } from './runtime';
import { installShortcuts } from './shortcuts';
import { showToast } from './toast';
import { claimPage, sendMessage } from '@extension/shared';

// After an extension update the background injects this script into open tabs; claimPage retires the copy the
// old version left behind, so its key and focus listeners stop and a page reload is never needed.
const stop = new AbortController();
let stopMeetingWatcher: (() => void) | undefined;

if (
  claimPage('content', () => {
    stop.abort();
    stopMeetingWatcher?.();
  })
) {
  const { signal } = stop;
  // Owning the page means any meeting prompt or badge already here belongs to an older copy.
  for (const stale of Array.from(document.querySelectorAll('[data-rattle="meeting"]'))) stale.remove();
  startContentRuntime({ onClipboardFallback: () => showToast('Copied — press Ctrl+V'), signal });
  installShortcuts({ signal });
  installBridgeResponder({ toast: text => showToast(text, 4000) });

  // Meeting clients only. Zoom's web client may render the call inside a frame,
  // so any frame on a meeting host watches; only the one with the call UI fires.
  if (isMeetingHost(window.location.hostname)) {
    stopMeetingWatcher = startMeetingWatcher({
      send: message => sendMessage(message),
      onMessage: listener => chrome.runtime.onMessage.addListener(message => listener(message)),
      ui: createMeetingUi(),
      notify: text => showToast(text, 5000),
    });
  }
}
