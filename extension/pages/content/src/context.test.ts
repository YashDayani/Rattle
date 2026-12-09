// @vitest-environment jsdom

import { buildBrowserContext, readPageText } from './context.js';
import { afterEach, describe, expect, it } from 'vitest';

const mount = (html: string) => {
  document.body.innerHTML = html;
  document.title = 'Compose – Mail';
};

/** jsdom has no editing model, so isContentEditable is always undefined there. */
const markEditable = (element: HTMLElement) => Object.defineProperty(element, 'isContentEditable', { value: true });

afterEach(() => {
  document.body.innerHTML = '';
  window.getSelection()?.removeAllRanges();
});

describe('buildBrowserContext', () => {
  it('describes a focused textarea with its label and the text around the caret', () => {
    mount('<label for="msg">Message body</label><textarea id="msg"></textarea>');
    const textarea = document.getElementById('msg') as HTMLTextAreaElement;
    textarea.value = 'Hello Sam, see you at noon.';
    textarea.focus();
    textarea.setSelectionRange(11, 11);

    expect(buildBrowserContext()).toEqual({
      url: window.location.href,
      title: 'Compose – Mail',
      host: window.location.hostname,
      field: { kind: 'textarea', label: 'Message body', before: 'Hello Sam, ', after: 'see you at noon.' },
    });
  });

  it('caps the text before and after the caret and the selection', () => {
    mount('<input aria-label="Search" id="q" type="text">');
    const input = document.getElementById('q') as HTMLInputElement;
    input.value = `${'a'.repeat(1500)}${'s'.repeat(5000)}${'b'.repeat(500)}`;
    input.focus();
    input.setSelectionRange(1500, 6500);

    const context = buildBrowserContext();

    expect(context.field?.kind).toBe('input');
    expect(context.field?.label).toBe('Search');
    expect(context.field?.before).toBe('a'.repeat(1000));
    expect(context.field?.after).toBe('b'.repeat(300));
    expect(context.selection).toBe('s'.repeat(4000));
  });

  it('never reads a password field, its label, or the page selection while one is focused', () => {
    mount('<p id="p">Visible paragraph</p><label for="pw">Password</label><input id="pw" type="password">');
    const password = document.getElementById('pw') as HTMLInputElement;
    password.value = 'hunter2';
    password.focus();
    password.select();

    const context = buildBrowserContext();

    expect(context.field).toBeUndefined();
    expect(context.selection).toBeUndefined();
    expect(JSON.stringify(context)).not.toContain('hunter2');
  });

  it('skips one-time-code and card fields marked by autocomplete', () => {
    mount('<input id="otp" type="text" autocomplete="one-time-code">');
    const otp = document.getElementById('otp') as HTMLInputElement;
    otp.value = '123456';
    otp.focus();

    expect(buildBrowserContext().field).toBeUndefined();
  });

  it('reads the caret position inside a contenteditable editor', () => {
    mount('<div id="ed" contenteditable="true" aria-label="Reply"><p>First line</p><p>Second line</p></div>');
    const editor = document.getElementById('ed') as HTMLDivElement;
    markEditable(editor);
    editor.tabIndex = 0;
    editor.focus();
    const second = editor.querySelectorAll('p')[1]!.firstChild!;
    const range = document.createRange();
    range.setStart(second, 6);
    range.setEnd(second, 6);
    window.getSelection()?.removeAllRanges();
    window.getSelection()?.addRange(range);

    expect(buildBrowserContext().field).toEqual({
      kind: 'contenteditable',
      label: 'Reply',
      before: 'First lineSecond',
      after: ' line',
    });
  });

  it('falls back to the page selection when no field is focused', () => {
    mount('<p id="p">Quarterly numbers look strong</p>');
    const range = document.createRange();
    range.selectNodeContents(document.getElementById('p')!);
    window.getSelection()?.addRange(range);

    const context = buildBrowserContext();

    expect(context.field).toBeUndefined();
    expect(context.selection).toBe('Quarterly numbers look strong');
  });
});

describe('readPageText', () => {
  it('returns the page identity and caps text at 30000 characters', () => {
    mount(`<main>${'word '.repeat(10_000)}</main>`);

    const page = readPageText();

    expect(page.title).toBe('Compose – Mail');
    expect(page.url).toBe(window.location.href);
    expect(page.text.length).toBe(30_000);
  });
});
