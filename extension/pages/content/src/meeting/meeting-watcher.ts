import { readCall } from './detectors.js';
import type { CallSnapshot } from './detectors.js';
import type { MeetingUi } from './meeting-ui.js';
import type { MacReply, MeetingOffer, MeetingState, Msg, SpeakingSample } from '@extension/shared';

type WatcherMessage = Extract<
  Msg,
  { t: 'MEETING_DETECTED' | 'MEETING_START' | 'MEETING_UPDATE' | 'MEETING_ENDED' | 'MEETING_PROMPT' | 'MEETING_STOP' }
>;

interface MeetingWatcherDependencies {
  doc?: Document;
  location?: () => Pick<Location, 'hostname' | 'pathname' | 'href'>;
  send: (message: WatcherMessage) => Promise<unknown>;
  onMessage: (listener: (message: unknown) => void) => void;
  ui: MeetingUi;
  notify?: (text: string) => void;
  now?: () => number;
  /** How often the page is checked for a call and for who is talking. */
  pollMs?: number;
  /** How often participants and speaking samples go to the app while recording. */
  updateMs?: number;
  /** How often to ask again whether to offer recording, e.g. after the app connects mid-call. */
  recheckMs?: number;
}

const MAX_BUFFERED_SAMPLES = 600;

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null;

const isMeetingStateMessage = (
  message: unknown,
): message is { t: 'MEETING_STATE'; state: MeetingState; here: boolean } =>
  isRecord(message) && message.t === 'MEETING_STATE' && isRecord(message.state) && typeof message.here === 'boolean';

/**
 * Watches a meeting page: offers to record once a call is up, then streams
 * participants and active speakers to the background every few seconds, and
 * reports the end of the call. Detection itself lives in detectors.ts.
 */
const startMeetingWatcher = (dependencies: MeetingWatcherDependencies): (() => void) => {
  const doc = dependencies.doc ?? document;
  const location = dependencies.location ?? (() => window.location);
  const now = dependencies.now ?? Date.now;
  const { send, ui } = dependencies;
  const notify = dependencies.notify ?? (() => undefined);
  const updateMs = dependencies.updateMs ?? 5_000;
  const recheckMs = dependencies.recheckMs ?? 15_000;

  let inCall = false;
  let prompted = false;
  let dismissed = false;
  let checking = false;
  let recordingHere = false;
  let lastOfferCheck = 0;
  let lastUpdate = 0;
  let latest: CallSnapshot | null = null;
  let samples: SpeakingSample[] = [];
  let recordingStartedAt: number | undefined;

  const stopRecording = async () => {
    try {
      const reply = (await send({ t: 'MEETING_STOP' })) as MacReply<{ id?: string }> | undefined;
      if (reply?.ok) {
        setRecordingHere(false);
        notify('Stopped. Rattle for Mac is writing the notes.');
      } else {
        // Leave the badge up: the app is still recording.
        ui.setRecording(true, { startedAt: recordingStartedAt, onStop: () => void stopRecording() });
        notify(reply?.error ? `Rattle couldn’t stop recording: ${reply.error}` : 'Rattle couldn’t stop recording.');
      }
    } catch {
      notify('Rattle couldn’t stop recording.');
    }
  };

  const setRecordingHere = (recording: boolean, startedAt?: number) => {
    recordingHere = recording;
    recordingStartedAt = recording ? (startedAt ?? recordingStartedAt) : undefined;
    ui.setRecording(
      recording,
      recording ? { startedAt: recordingStartedAt, onStop: () => void stopRecording() } : undefined,
    );
    if (recording) {
      ui.hidePrompt();
      lastUpdate = now();
    } else {
      samples = [];
    }
  };

  const checkOffer = async (snapshot: CallSnapshot) => {
    if (checking) return;
    checking = true;
    lastOfferCheck = now();
    try {
      const offer = (await send({
        t: 'MEETING_DETECTED',
        platform: snapshot.platform,
        url: location().href,
        title: snapshot.title,
      })) as MeetingOffer | undefined;
      if (!inCall) return;
      if (offer?.recordingHere) setRecordingHere(true, offer.startedAt);
      else if (offer?.offer && !dismissed && !recordingHere && !prompted) {
        prompted = true;
        ui.showPrompt({ onRecord: () => void record(), onDismiss: dismiss });
        void send({ t: 'MEETING_PROMPT', outcome: 'shown', platform: snapshot.platform, url: location().href }).catch(
          () => undefined,
        );
      }
    } catch {
      // Background asleep or reloading: the next recheck asks again.
    } finally {
      checking = false;
    }
  };

  const record = async () => {
    ui.hidePrompt();
    const snapshot = readCall(doc, location()) ?? latest;
    if (!snapshot?.inCall) return;
    try {
      const reply = (await send({
        t: 'MEETING_START',
        platform: snapshot.platform,
        url: location().href,
        title: snapshot.title,
        participants: snapshot.participants,
      })) as MacReply<MeetingState> | undefined;
      if (reply?.ok) setRecordingHere(true, reply.result.startedAt);
      else
        notify(reply?.error ? `Rattle couldn’t start recording: ${reply.error}` : 'Rattle couldn’t start recording.');
    } catch {
      notify('Rattle couldn’t start recording.');
    }
  };

  const dismiss = () => {
    dismissed = true;
    ui.hidePrompt();
    const platform = latest?.platform ?? 'other';
    void send({ t: 'MEETING_PROMPT', outcome: 'dismissed', platform, url: location().href }).catch(() => undefined);
  };

  const flush = (snapshot: CallSnapshot) => {
    lastUpdate = now();
    const speaking = samples;
    samples = [];
    void send({
      t: 'MEETING_UPDATE',
      title: snapshot.title,
      participants: snapshot.participants,
      speaking,
    }).catch(() => undefined);
  };

  const endCall = () => {
    inCall = false;
    prompted = false;
    dismissed = false;
    ui.hidePrompt();
    if (recordingHere) {
      setRecordingHere(false);
      void send({ t: 'MEETING_ENDED' }).catch(() => undefined);
    }
  };

  const tick = () => {
    const snapshot = readCall(doc, location());
    if (!snapshot?.inCall) {
      if (inCall) endCall();
      return;
    }
    latest = snapshot;

    if (!inCall) {
      inCall = true;
      void checkOffer(snapshot);
    } else if (!recordingHere && !prompted && !dismissed && now() - lastOfferCheck >= recheckMs) {
      void checkOffer(snapshot);
    }

    if (!recordingHere) return;
    const at = now();
    for (const name of snapshot.speaking) samples.push({ name, at });
    if (samples.length > MAX_BUFFERED_SAMPLES) samples = samples.slice(-MAX_BUFFERED_SAMPLES);
    if (at - lastUpdate >= updateMs) flush(snapshot);
  };

  dependencies.onMessage(message => {
    if (!isMeetingStateMessage(message)) return;
    if (message.state.recording && message.here) setRecordingHere(true, message.state.startedAt);
    else if (!message.state.recording && recordingHere) setRecordingHere(false);
    else if (message.state.recording && !message.here) ui.hidePrompt();
  });

  const onPageHide = () => {
    if (recordingHere) void send({ t: 'MEETING_ENDED' }).catch(() => undefined);
  };
  const view = doc.defaultView;
  view?.addEventListener('pagehide', onPageHide);
  const timer = setInterval(tick, dependencies.pollMs ?? 1_000);
  tick();

  return () => {
    clearInterval(timer);
    view?.removeEventListener('pagehide', onPageHide);
    ui.destroy();
  };
};

export { startMeetingWatcher };
export type { MeetingWatcherDependencies };
