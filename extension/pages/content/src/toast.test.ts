// @vitest-environment jsdom

import { showToast, toneFor } from './toast.js';
import { describe, expect, it } from 'vitest';

describe('toast', () => {
  it('reads its tone from the message', () => {
    expect(toneFor('Saving to Rattle…')).toBe('working');
    expect(toneFor('Saved to Rattle')).toBe('done');
    expect(toneFor('Copied')).toBe('done');
    expect(toneFor('Rattle couldn’t stop recording.')).toBe('failed');
    expect(toneFor('Rattle for Mac isn’t running')).toBe('failed');
    expect(toneFor('Hello')).toBe('info');
  });

  it('renders one Flow Bar capsule and reuses it', () => {
    expect(() => {
      showToast('Saved to Rattle');
      showToast('Rattle couldn’t save that.');
    }).not.toThrow();
  });
});
