import { sendMessage } from '../lib/messages.js';
import { describe, expect, it } from 'vitest';

describe('sendMessage', () => {
  it('forwards a message and returns its typed response', async () => {
    let received: unknown;
    const runtime = {
      sendMessage: async (message: unknown) => {
        received = message;
        return { valid: true };
      },
    };

    const response = await sendMessage({ t: 'KEY_VALIDATE', key: 'gsk_test_key' }, runtime);

    expect(received).toEqual({ t: 'KEY_VALIDATE', key: 'gsk_test_key' });
    expect(response).toEqual({ valid: true });
  });
});
