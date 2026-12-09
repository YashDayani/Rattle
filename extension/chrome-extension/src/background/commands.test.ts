import { bindCommandListener } from './commands.js';
import { describe, expect, it, vi } from 'vitest';

describe('bindCommandListener', () => {
  it('forwards only the dictation shortcut and preserves its tab id', async () => {
    let listener: ((command: string, tab?: { id?: number }) => void) | undefined;
    const commands = { onCommand: { addListener: vi.fn(callback => (listener = callback)) } };
    const onToggle = vi.fn().mockResolvedValue(undefined);

    bindCommandListener(commands, onToggle);
    listener?.('unrelated-command', { id: 2 });
    listener?.('toggle-dictation', { id: 7 });
    await Promise.resolve();

    expect(onToggle).toHaveBeenCalledTimes(1);
    expect(onToggle).toHaveBeenCalledWith(7);
  });
});
