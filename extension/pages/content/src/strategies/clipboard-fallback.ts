import type { InsertAttempt, InsertionInput } from '../index-strategy';

export const tryClipboardFallback = async (input: InsertionInput, onCopied?: () => void): Promise<InsertAttempt> => {
  if (!input.text || !navigator.clipboard) {
    return { handled: false, ok: false };
  }

  try {
    await navigator.clipboard.writeText(input.text);
    onCopied?.();
    // The user must paste manually; this is intentionally not counted as an insertion.
    return { handled: true, ok: false };
  } catch {
    return { handled: false, ok: false };
  }
};
