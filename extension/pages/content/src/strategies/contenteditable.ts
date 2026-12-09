import type { InsertAttempt, InsertionInput } from '../index-strategy';

export const didContentEditableChange = (before: string, after: string) => before !== after;

/**
 * execCommand keeps the browser undo stack and lets rich-text editors run
 * their normal input handlers. It remains more compatible than direct DOM
 * mutation despite its deprecated status.
 */
export const tryContentEditable = (input: InsertionInput): InsertAttempt => {
  const target = input.target;

  if (!target?.isContentEditable) {
    return { handled: false, ok: false };
  }

  const before = target.textContent ?? '';

  try {
    target.focus({ preventScroll: true });
    document.execCommand('insertText', false, input.text);
  } catch {
    return { handled: false, ok: false };
  }

  const changed = didContentEditableChange(before, target.textContent ?? '');
  return { handled: changed, ok: changed };
};
