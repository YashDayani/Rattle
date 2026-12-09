import { MessageRouter } from './router.js';
import { describe, expect, it, vi } from 'vitest';

const idleSession = { state: 'IDLE' as const, tabId: null, frameId: null, startedAt: null };

describe('MessageRouter', () => {
  it('routes a popup toggle request with its selected tab', async () => {
    const toggle = vi.fn().mockResolvedValue(idleSession);
    const router = new MessageRouter({ toggle });

    const result = await router.route({ t: 'SESSION_TOGGLE', tabId: 41 });

    expect(toggle).toHaveBeenCalledWith(41);
    expect(result).toEqual(idleSession);
  });

  it('uses the sender tab when the floating control has no explicit tab ID', async () => {
    const toggle = vi.fn().mockResolvedValue(idleSession);
    const router = new MessageRouter({ toggle });

    await router.route({ t: 'SESSION_TOGGLE' }, { tab: { id: 41 } });

    expect(toggle).toHaveBeenCalledWith(41);
  });

  it('attaches Chrome sender tab and frame metadata to a resolved target', async () => {
    const targetReady = vi.fn().mockResolvedValue(undefined);
    const router = new MessageRouter({ targetReady });

    await router.route({ t: 'TARGET_READY', target: { tagName: 'TEXTAREA' } }, { tab: { id: 41 }, frameId: 2 });

    expect(targetReady).toHaveBeenCalledWith({
      tabId: 41,
      frameId: 2,
      target: { tagName: 'TEXTAREA' },
    });
  });

  it('routes meeting prompt logging, Stop and the activity log', async () => {
    const meetingPrompt = vi.fn().mockResolvedValue(undefined);
    const meetingStop = vi.fn().mockResolvedValue({ ok: true, result: {} });
    const activityLog = vi.fn().mockResolvedValue([{ id: 'a', at: 1, feature: 'note', title: 'Saved', ok: true }]);
    const router = new MessageRouter({ meetingPrompt, meetingStop, activityLog });
    const prompt = {
      t: 'MEETING_PROMPT',
      outcome: 'shown',
      platform: 'meet',
      url: 'https://meet.google.com/x',
    } as const;

    await router.route(prompt, { tab: { id: 9 } });
    expect(meetingPrompt).toHaveBeenCalledWith(9, prompt);
    expect(await router.route({ t: 'MEETING_STOP' })).toEqual({ ok: true, result: {} });
    expect(await router.route({ t: 'ACTIVITY_GET' })).toHaveLength(1);
  });

  it('rejects a message the background does not own', async () => {
    const router = new MessageRouter({});

    await expect(router.route({ t: 'INDICATOR', state: 'RECORDING' })).rejects.toThrow(
      'Unsupported background message',
    );
  });
});
