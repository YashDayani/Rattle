import { bootstrapContentScripts } from './content-bootstrap.js';
import { describe, expect, it, vi } from 'vitest';

describe('bootstrapContentScripts', () => {
  it('loads the runtime and floating control into every frame of the already-open tab', async () => {
    const executeScript = vi
      .fn()
      .mockResolvedValueOnce([{ frameId: 0 }, { frameId: 7 }])
      .mockResolvedValueOnce([{ frameId: 0 }, { frameId: 7 }]);

    const frameIds = await bootstrapContentScripts({ executeScript }, 42);

    expect(frameIds).toEqual([0, 7]);
    expect(executeScript).toHaveBeenNthCalledWith(1, {
      target: { allFrames: true, tabId: 42 },
      files: ['content/all.iife.js'],
    });
    expect(executeScript).toHaveBeenNthCalledWith(2, {
      target: { allFrames: true, tabId: 42 },
      files: ['content-ui/all.iife.js'],
    });
  });
});
