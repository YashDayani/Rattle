import { appendTrailingSpace, runInsertionStrategies } from './index-strategy';
import { describe, expect, it } from 'vitest';
import type { InsertionStrategy } from './index-strategy';

describe('runInsertionStrategies', () => {
  it('uses the first strategy that handles the insertion', async () => {
    const attempts: string[] = [];
    const strategies: InsertionStrategy[] = [
      {
        name: 'native-input',
        tryInsert: () => {
          attempts.push('native-input');
          return { handled: false, ok: false };
        },
      },
      {
        name: 'contenteditable',
        tryInsert: () => {
          attempts.push('contenteditable');
          return { handled: true, ok: true };
        },
      },
      {
        name: 'clipboard-fallback',
        tryInsert: () => {
          attempts.push('clipboard-fallback');
          return { handled: true, ok: false };
        },
      },
    ];

    await expect(runInsertionStrategies(strategies, { target: null, text: 'hello' })).resolves.toEqual({
      ok: true,
      strategy: 'contenteditable',
    });
    expect(attempts).toEqual(['native-input', 'contenteditable']);
  });

  it('reports a clipboard fallback without claiming the text was inserted', async () => {
    const strategies: InsertionStrategy[] = [
      { name: 'native-input', tryInsert: () => ({ handled: false, ok: false }) },
      { name: 'contenteditable', tryInsert: () => ({ handled: false, ok: false }) },
      { name: 'clipboard-fallback', tryInsert: () => ({ handled: true, ok: false }) },
    ];

    await expect(runInsertionStrategies(strategies, { target: null, text: 'hello' })).resolves.toEqual({
      ok: false,
      strategy: 'clipboard-fallback',
    });
  });
});

describe('appendTrailingSpace', () => {
  it('adds one space only when enabled and absent', () => {
    expect(appendTrailingSpace('dictated text', true)).toBe('dictated text ');
    expect(appendTrailingSpace('dictated text ', true)).toBe('dictated text ');
    expect(appendTrailingSpace('dictated text', false)).toBe('dictated text');
  });
});
