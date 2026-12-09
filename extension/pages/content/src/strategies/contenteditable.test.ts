import { didContentEditableChange } from './contenteditable';
import { describe, expect, it } from 'vitest';

describe('didContentEditableChange', () => {
  it('accepts an execCommand insertion only when the editor content changes', () => {
    expect(didContentEditableChange('draft', 'draft dictated text')).toBe(true);
  });

  it('falls through when a rich-text editor ignores execCommand', () => {
    expect(didContentEditableChange('draft', 'draft')).toBe(false);
  });
});
