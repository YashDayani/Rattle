// @vitest-environment jsdom

import { replaceNativeSelection, tryNativeInput } from './native-input';
import { describe, expect, it } from 'vitest';

describe('replaceNativeSelection', () => {
  it('replaces the selected range and moves the caret to the inserted text end', () => {
    expect(replaceNativeSelection('hello world', 6, 11, 'voice')).toEqual({
      selectionEnd: 11,
      selectionStart: 11,
      value: 'hello voice',
    });
  });

  it('appends when the control does not expose a text selection', () => {
    expect(replaceNativeSelection('42', null, null, ' seconds')).toEqual({
      selectionEnd: null,
      selectionStart: null,
      value: '42 seconds',
    });
  });

  it('replaces the selection and emits an insert-text input event for controlled fields', () => {
    const input = document.createElement('input');
    input.value = 'hello world';
    input.setSelectionRange(6, 11);
    const events: InputEvent[] = [];
    input.addEventListener('input', event => events.push(event as InputEvent));

    const result = tryNativeInput({ target: input, text: 'voice' });

    expect(result).toEqual({ handled: true, ok: true });
    expect(input.value).toBe('hello voice');
    expect(events).toHaveLength(1);
    expect(events[0]?.bubbles).toBe(true);
    expect(events[0]?.inputType).toBe('insertText');
    expect(events[0]?.data).toBe('voice');
  });
});
