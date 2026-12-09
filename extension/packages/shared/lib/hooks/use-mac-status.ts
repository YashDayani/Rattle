import { sendMessage } from '../messages.js';
import { useCallback, useEffect, useState } from 'react';
import type { MacStatus } from '../bridge-protocol.js';

type MacStatusHook = {
  /** Null until the background first answers. */
  status: MacStatus | null;
  refresh: () => Promise<void>;
  /** Connects now (the caller requests the permission first) and returns the outcome. */
  connect: () => Promise<MacStatus>;
};

const isStatusMessage = (message: unknown): message is { t: 'MAC_STATUS_CHANGED'; status: MacStatus } =>
  typeof message === 'object' &&
  message !== null &&
  (message as { t?: unknown }).t === 'MAC_STATUS_CHANGED' &&
  typeof (message as { status?: unknown }).status === 'object';

/** Live Rattle for Mac connection status for extension pages. */
const useMacStatus = (): MacStatusHook => {
  const [status, setStatus] = useState<MacStatus | null>(null);

  const refresh = useCallback(async () => {
    try {
      setStatus(await sendMessage({ t: 'MAC_STATUS' }));
    } catch {
      // The worker is restarting; the next broadcast fills this in.
    }
  }, []);

  const connect = useCallback(async () => {
    const next = await sendMessage({ t: 'MAC_CONNECT' });
    setStatus(next);
    return next;
  }, []);

  useEffect(() => {
    void refresh();
    const listener = (message: unknown) => {
      if (isStatusMessage(message)) setStatus(message.status);
    };
    chrome.runtime.onMessage.addListener(listener);
    return () => chrome.runtime.onMessage.removeListener(listener);
  }, [refresh]);

  return { status, refresh, connect };
};

/** One line describing the connection, for Settings and the side panel. */
const describeMacStatus = (status: MacStatus | null): string => {
  if (!status) return 'Checking Rattle for Mac…';
  if (!status.permitted || !status.enabled) return 'Not connected.';
  switch (status.state) {
    case 'connected':
      return status.appVersion ? `Connected to Rattle for Mac ${status.appVersion}.` : 'Connected to Rattle for Mac.';
    case 'connecting':
      return 'Connecting to Rattle for Mac…';
    default:
      if (status.hostMissing) {
        return 'Rattle for Mac isn’t installed here yet. Open Rattle for Mac once so it can register with Chrome, then click Connect.';
      }
      return 'Rattle for Mac isn’t running. Open it, then click Connect.';
  }
};

export { describeMacStatus, useMacStatus };
export type { MacStatusHook };
