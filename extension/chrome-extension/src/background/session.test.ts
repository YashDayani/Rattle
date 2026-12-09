import { DictationSession, SessionTransitionError } from './session.js';
import { describe, expect, it, vi } from 'vitest';

describe('DictationSession', () => {
  it('moves through a successful dictation lifecycle and preserves its target', () => {
    const session = new DictationSession();

    session.arm({ tabId: 17, frameId: 3 });
    session.record();
    session.finalize();
    session.transcribe();
    session.clean();
    session.insert();
    session.persist();

    expect(session.snapshot).toMatchObject({
      state: 'PERSISTING',
      tabId: 17,
      frameId: 3,
    });

    session.finish();

    expect(session.snapshot.state).toBe('IDLE');
  });

  it('rejects an invalid transition instead of silently corrupting a session', () => {
    const session = new DictationSession();

    expect(() => session.insert()).toThrow(SessionTransitionError);
    expect(session.snapshot.state).toBe('IDLE');
  });

  it('raises the capture cap after 120 seconds while recording', () => {
    vi.useFakeTimers();
    const onCap = vi.fn();
    const session = new DictationSession({ onCaptureCap: onCap });

    session.arm({ tabId: 17 });
    session.record();
    vi.advanceTimersByTime(120_000);

    expect(onCap).toHaveBeenCalledOnce();
    expect(session.snapshot.state).toBe('RECORDING');
    vi.useRealTimers();
  });

  it('allows a failed session to persist recoverable text before returning idle', () => {
    const session = new DictationSession();

    session.arm({ tabId: 17 });
    session.record();
    session.finalize();
    session.transcribe();
    session.fail('BAD_KEY', 'The Groq key was rejected.');
    session.persist();
    session.finish();

    expect(session.snapshot.state).toBe('IDLE');
  });

  it('publishes the latest recoverable transcript to connected UI surfaces', () => {
    const session = new DictationSession();
    session.arm({ tabId: 17 });
    session.record();
    session.setTranscript({ text: 'Recovered words', insertedOk: false });

    expect(session.snapshot.lastTranscript).toEqual({ text: 'Recovered words', insertedOk: false });
  });
});
