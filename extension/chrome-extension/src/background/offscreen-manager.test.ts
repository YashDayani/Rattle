import { OffscreenManager } from './offscreen-manager.js';
import { describe, expect, it, vi } from 'vitest';

describe('OffscreenManager', () => {
  it('creates the single microphone document only when one does not exist', async () => {
    const api = {
      hasDocument: vi.fn().mockResolvedValue(false),
      createDocument: vi.fn().mockResolvedValue(undefined),
      closeDocument: vi.fn().mockResolvedValue(undefined),
    };
    const manager = new OffscreenManager(api);

    await manager.ensure();

    expect(api.createDocument).toHaveBeenCalledWith({
      url: 'offscreen/index.html',
      reasons: ['USER_MEDIA'],
      justification: 'Record microphone audio for speech-to-text transcription.',
    });
  });

  it('does not create a duplicate document', async () => {
    const api = {
      hasDocument: vi.fn().mockResolvedValue(true),
      createDocument: vi.fn().mockResolvedValue(undefined),
      closeDocument: vi.fn().mockResolvedValue(undefined),
    };
    const manager = new OffscreenManager(api);

    await manager.ensure();

    expect(api.createDocument).not.toHaveBeenCalled();
  });

  it('closes the document after its idle grace period', async () => {
    vi.useFakeTimers();
    const api = {
      hasDocument: vi.fn().mockResolvedValue(true),
      createDocument: vi.fn().mockResolvedValue(undefined),
      closeDocument: vi.fn().mockResolvedValue(undefined),
    };
    const manager = new OffscreenManager(api, 30_000);

    manager.scheduleClose();
    await vi.advanceTimersByTimeAsync(30_000);

    expect(api.closeDocument).toHaveBeenCalledOnce();
    vi.useRealTimers();
  });
});
