import { isEditableTarget, resolveTarget } from './target-resolver';
import { describe, expect, it } from 'vitest';

describe('resolveTarget', () => {
  it('returns the deepest focused editable element through nested open shadow roots', () => {
    const input = {
      disabled: false,
      readOnly: false,
      tagName: 'INPUT',
      type: 'text',
    };
    const documentLike = {
      activeElement: {
        shadowRoot: {
          activeElement: {
            shadowRoot: { activeElement: input },
            tagName: 'VOICE-COMPOSER',
          },
        },
        tagName: 'SLACK-COMPOSER',
      },
    };

    expect(resolveTarget(documentLike as unknown as Document)).toBe(input);
  });

  it('rejects disabled, readonly, and non-text native controls', () => {
    expect(isEditableTarget({ disabled: true, readOnly: false, tagName: 'TEXTAREA' } as unknown as Element)).toBe(
      false,
    );
    expect(
      isEditableTarget({ disabled: false, readOnly: true, tagName: 'INPUT', type: 'text' } as unknown as Element),
    ).toBe(false);
    expect(
      isEditableTarget({ disabled: false, readOnly: false, tagName: 'INPUT', type: 'checkbox' } as unknown as Element),
    ).toBe(false);
  });

  it('recognizes an editable host even when it is not a native form control', () => {
    const editor = { isContentEditable: true, tagName: 'DIV' };

    expect(isEditableTarget(editor as unknown as Element)).toBe(true);
  });
});
