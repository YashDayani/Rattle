// @vitest-environment jsdom

import { startMeetingWatcher } from './meeting-watcher.js';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { MeetingUi } from './meeting-ui.js';

const CALL = `
  <div data-participant-id="1"><div class="notranslate">Priya Shah</div><div data-audio-level="4"></div></div>
  <div data-participant-id="2"><div class="notranslate">Sam Lee</div></div>
  <button aria-label="Leave call"></button>`;

const location = () => ({
  hostname: 'meet.google.com',
  pathname: '/abc-defg-hij',
  href: 'https://meet.google.com/abc-defg-hij',
});

const fakeUi = () => {
  const ui = {
    prompt: null as null | { onRecord: () => void; onDismiss: () => void },
    recording: false,
    showPrompt: vi.fn((handlers: { onRecord: () => void; onDismiss: () => void }) => (ui.prompt = handlers)),
    hidePrompt: vi.fn(() => (ui.prompt = null)),
    stopHandler: null as null | (() => void),
    setRecording: vi.fn((recording: boolean, info?: { onStop: () => void }) => {
      ui.recording = recording;
      ui.stopHandler = info?.onStop ?? null;
    }),
    destroy: vi.fn(),
  };
  return ui;
};

const setup = (replies: Record<string, unknown>) => {
  const ui = fakeUi();
  const listeners: Array<(message: unknown) => void> = [];
  const send = vi.fn(async (message: { t: string }) => replies[message.t]);
  const notify = vi.fn();
  const stop = startMeetingWatcher({
    doc: document,
    location,
    send,
    onMessage: listener => listeners.push(listener),
    ui: ui as unknown as MeetingUi,
    notify,
  });
  return { listeners, notify, send, stop, ui };
};

describe('startMeetingWatcher', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    document.title = 'Meet - Design review';
  });
  afterEach(() => {
    vi.useRealTimers();
    document.body.innerHTML = '';
  });

  it('offers to record once a call is up, and starts with the call details on Record', async () => {
    const { send, stop, ui } = setup({
      MEETING_DETECTED: { offer: true, recordingHere: false },
      MEETING_START: { ok: true, result: { recording: true, id: 'm1' } },
    });
    expect(ui.showPrompt).not.toHaveBeenCalled();

    document.body.innerHTML = CALL;
    await vi.advanceTimersByTimeAsync(1_000);

    expect(send).toHaveBeenCalledWith({
      t: 'MEETING_DETECTED',
      platform: 'meet',
      url: 'https://meet.google.com/abc-defg-hij',
      title: 'Design review',
    });
    expect(ui.showPrompt).toHaveBeenCalledTimes(1);

    ui.prompt?.onRecord();
    await vi.advanceTimersByTimeAsync(0);

    expect(send).toHaveBeenCalledWith({
      t: 'MEETING_START',
      platform: 'meet',
      url: 'https://meet.google.com/abc-defg-hij',
      title: 'Design review',
      participants: ['Priya Shah', 'Sam Lee'],
    });
    expect(ui.recording).toBe(true);
    stop();
  });

  it('streams participants and speaking samples every five seconds, then stops when the leave control goes', async () => {
    const { send, stop, ui } = setup({ MEETING_DETECTED: { offer: false, recordingHere: true } });
    document.body.innerHTML = CALL;
    await vi.advanceTimersByTimeAsync(1_000);
    expect(ui.recording).toBe(true);

    await vi.advanceTimersByTimeAsync(5_000);
    const update = send.mock.calls
      .map(([message]) => message)
      .find(message => message.t === 'MEETING_UPDATE') as unknown as {
      participants: string[];
      speaking: Array<{ name: string; at: number }>;
    };
    expect(update.participants).toEqual(['Priya Shah', 'Sam Lee']);
    expect(update.speaking.length).toBeGreaterThanOrEqual(4);
    expect(new Set(update.speaking.map(sample => sample.name))).toEqual(new Set(['Priya Shah']));

    document.body.innerHTML = '<p>You left the meeting</p>';
    await vi.advanceTimersByTimeAsync(1_000);

    expect(send).toHaveBeenCalledWith({ t: 'MEETING_ENDED' });
    expect(ui.recording).toBe(false);
    stop();
  });

  it('respects Not now for the rest of the call and never offers when the background says no', async () => {
    const declined = setup({ MEETING_DETECTED: { offer: true, recordingHere: false } });
    document.body.innerHTML = CALL;
    await vi.advanceTimersByTimeAsync(1_000);
    declined.ui.prompt?.onDismiss();
    await vi.advanceTimersByTimeAsync(60_000);
    expect(declined.ui.showPrompt).toHaveBeenCalledTimes(1);
    declined.stop();

    const refused = setup({ MEETING_DETECTED: { offer: false, recordingHere: false } });
    await vi.advanceTimersByTimeAsync(1_000);
    expect(refused.ui.showPrompt).not.toHaveBeenCalled();
    refused.stop();
  });

  it('asks again later when the app was not connected at first', async () => {
    const replies: Record<string, unknown> = { MEETING_DETECTED: { offer: false, recordingHere: false } };
    const { stop, ui } = setup(replies);
    document.body.innerHTML = CALL;
    await vi.advanceTimersByTimeAsync(1_000);
    expect(ui.showPrompt).not.toHaveBeenCalled();

    replies.MEETING_DETECTED = { offer: true, recordingHere: false };
    await vi.advanceTimersByTimeAsync(15_000);
    expect(ui.showPrompt).toHaveBeenCalledTimes(1);
    stop();
  });

  it('reflects meeting.state from the app and reports a failed start', async () => {
    const { listeners, notify, stop, ui } = setup({
      MEETING_DETECTED: { offer: true, recordingHere: false },
      MEETING_START: { ok: false, error: 'Already recording', code: 'already_recording' },
    });
    document.body.innerHTML = CALL;
    await vi.advanceTimersByTimeAsync(1_000);
    ui.prompt?.onRecord();
    await vi.advanceTimersByTimeAsync(0);
    expect(notify).toHaveBeenCalledWith(expect.stringContaining('Already recording'));

    listeners[0]?.({ t: 'MEETING_STATE', state: { recording: true, id: 'm2' }, here: true });
    expect(ui.recording).toBe(true);
    listeners[0]?.({ t: 'MEETING_STATE', state: { recording: false }, here: true });
    expect(ui.recording).toBe(false);
    stop();
  });

  it('logs the prompt being shown and dismissed', async () => {
    const { send, stop, ui } = setup({ MEETING_DETECTED: { offer: true, recordingHere: false } });
    document.body.innerHTML = CALL;
    await vi.advanceTimersByTimeAsync(1_000);
    ui.prompt?.onDismiss();

    expect(send).toHaveBeenCalledWith({
      t: 'MEETING_PROMPT',
      outcome: 'shown',
      platform: 'meet',
      url: 'https://meet.google.com/abc-defg-hij',
    });
    expect(send).toHaveBeenCalledWith(expect.objectContaining({ t: 'MEETING_PROMPT', outcome: 'dismissed' }));
    stop();
  });

  it('stops the recording from the badge and passes the start time for the timer', async () => {
    const { notify, send, stop, ui } = setup({
      MEETING_DETECTED: { offer: false, recordingHere: true, startedAt: 1_000 },
      MEETING_STOP: { ok: true, result: { id: 'm1' } },
    });
    document.body.innerHTML = CALL;
    await vi.advanceTimersByTimeAsync(1_000);
    expect(ui.setRecording).toHaveBeenLastCalledWith(true, expect.objectContaining({ startedAt: 1_000 }));

    ui.stopHandler?.();
    await vi.advanceTimersByTimeAsync(0);

    expect(send).toHaveBeenCalledWith({ t: 'MEETING_STOP' });
    expect(ui.recording).toBe(false);
    expect(notify).toHaveBeenCalledWith(expect.stringContaining('Stopped'));
    stop();
  });
});
