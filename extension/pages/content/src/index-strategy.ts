import { tryClipboardFallback } from './strategies/clipboard-fallback';
import { tryContentEditable } from './strategies/contenteditable';
import { tryNativeInput } from './strategies/native-input';
import type { EditableTarget } from './target-resolver';
import type { InsertStrategy as SharedInsertStrategy } from '@extension/shared';

export type InsertStrategy = SharedInsertStrategy;

export type InsertionInput = {
  target: EditableTarget | null;
  text: string;
};

export type InsertAttempt = {
  handled: boolean;
  ok: boolean;
};

export type InsertionResult = {
  ok: boolean;
  strategy: InsertStrategy | null;
};

export type InsertionStrategy = {
  name: InsertStrategy;
  tryInsert: (input: InsertionInput) => InsertAttempt | Promise<InsertAttempt>;
};

export const appendTrailingSpace = (text: string, enabled: boolean) => {
  if (!enabled || text.endsWith(' ')) {
    return text;
  }

  return `${text} `;
};

/** Runs strategies in compatibility order and stops at the first handled result. */
export const runInsertionStrategies = async (
  strategies: readonly InsertionStrategy[],
  input: InsertionInput,
): Promise<InsertionResult> => {
  for (const strategy of strategies) {
    const result = await strategy.tryInsert(input);

    if (result.handled) {
      return { ok: result.ok, strategy: strategy.name };
    }
  }

  return { ok: false, strategy: null };
};

export type InsertTextOptions = InsertionInput & {
  onClipboardFallback?: () => void;
  trailingSpace: boolean;
};

export const insertText = async ({
  onClipboardFallback,
  target,
  text,
  trailingSpace,
}: InsertTextOptions): Promise<InsertionResult> => {
  const input = { target, text: appendTrailingSpace(text, trailingSpace) };

  return runInsertionStrategies(
    [
      { name: 'native-input', tryInsert: tryNativeInput },
      { name: 'contenteditable', tryInsert: tryContentEditable },
      {
        name: 'clipboard-fallback',
        tryInsert: clipboardInput => tryClipboardFallback(clipboardInput, onClipboardFallback),
      },
    ],
    input,
  );
};
