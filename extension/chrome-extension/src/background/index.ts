import 'webextension-polyfill';
import { DictationController } from './controller.js';
import { MacLink } from './mac-link.js';
import { createTranscriptRepository, HistorySync } from '@extension/history';

// The link asks the controller which frame holds the focused field; the
// closure runs only after both exist.
const mac: MacLink = new MacLink({ targetFrame: (tabId): number | null => controller.targetFrame(tabId) });
const history = createTranscriptRepository();
const historySync = new HistorySync({
  repository: history,
  request: (type, params) => mac.bridge.request(type, params),
  isConnected: () => mac.bridge.status.state === 'connected',
  onChanged: () => void chrome.runtime.sendMessage({ t: 'HISTORY_CHANGED' })?.catch?.(() => undefined),
});
const controller: DictationController = new DictationController({
  mac,
  history,
  onHistoryChange: () => void historySync.run(),
});
controller.initialize();
mac.initialize();

// Sync history whenever the link comes up and whenever the app says its history changed.
let wasConnected = false;
mac.bridge.onStatus(status => {
  const connected = status.state === 'connected';
  if (connected && !wasConnected) void historySync.connected();
  wasConnected = connected;
});
mac.bridge.onEvent(event => {
  if (event.event === 'history.changed') void historySync.run();
});

console.info('Rattle background service worker ready.');
