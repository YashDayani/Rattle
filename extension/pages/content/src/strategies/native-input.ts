import type { InsertAttempt, InsertionInput } from '../index-strategy';

type NativeTextControl = HTMLInputElement | HTMLTextAreaElement;

type NativeSelectionReplacement = {
  selectionEnd: number | null;
  selectionStart: number | null;
  value: string;
};

const replaceNativeSelection = (
  value: string,
  selectionStart: number | null,
  selectionEnd: number | null,
  text: string,
): NativeSelectionReplacement => {
  if (selectionStart === null || selectionEnd === null) {
    return { selectionEnd: null, selectionStart: null, value: `${value}${text}` };
  }

  const nextValue = `${value.slice(0, selectionStart)}${text}${value.slice(selectionEnd)}`;
  const caret = selectionStart + text.length;

  return { selectionEnd: caret, selectionStart: caret, value: nextValue };
};

const isNativeTextControl = (target: InsertionInput['target']): target is NativeTextControl => {
  if (!target) {
    return false;
  }

  const tagName = target.tagName.toLowerCase();
  return tagName === 'input' || tagName === 'textarea';
};

const createNativeInputEvent = (text: string): Event => {
  try {
    return new InputEvent('input', {
      bubbles: true,
      composed: true,
      data: text,
      inputType: 'insertText',
    });
  } catch {
    return new Event('input', { bubbles: true });
  }
};

/**
 * Uses the element prototype setter so React and other controlled-input
 * runtimes observe the value change after the bubbling input event.
 */
export const tryNativeInput = (input: InsertionInput): InsertAttempt => {
  if (!isNativeTextControl(input.target)) {
    return { handled: false, ok: false };
  }

  const target = input.target;
  const prototype =
    target.tagName.toLowerCase() === 'textarea' ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
  const setter = Object.getOwnPropertyDescriptor(prototype, 'value')?.set;

  if (!setter) {
    return { handled: false, ok: false };
  }

  const replacement = replaceNativeSelection(target.value, target.selectionStart, target.selectionEnd, input.text);

  try {
    setter.call(target, replacement.value);

    if (replacement.selectionStart !== null && replacement.selectionEnd !== null) {
      target.setSelectionRange(replacement.selectionStart, replacement.selectionEnd);
    }

    target.dispatchEvent(createNativeInputEvent(input.text));
  } catch {
    return { handled: false, ok: false };
  }

  return { handled: target.value === replacement.value, ok: target.value === replacement.value };
};

export { replaceNativeSelection };
export type { NativeSelectionReplacement };
