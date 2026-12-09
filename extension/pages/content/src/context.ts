import { resolveTarget } from './target-resolver.js';
import { capPageText, CONTEXT_AFTER_LIMIT, CONTEXT_BEFORE_LIMIT, CONTEXT_SELECTION_LIMIT } from '@extension/shared';
import type { BrowserContext, BrowserContextField, PageText } from '@extension/shared';

const LABEL_LIMIT = 200;

/**
 * Fields whose contents must never leave the page: passwords, and the
 * autocomplete tokens browsers use for card numbers and one-time codes.
 */
const isSensitiveField = (element: Element): boolean => {
  if (element.tagName.toLowerCase() === 'input' && (element as HTMLInputElement).type.toLowerCase() === 'password') {
    return true;
  }
  const autocomplete = (element.getAttribute('autocomplete') ?? '').toLowerCase();
  return /\b(cc-|one-time-code|current-password|new-password)/.test(autocomplete);
};

const collapse = (text: string) => text.replace(/\s+/g, ' ').trim();

const textOfIds = (doc: Document, ids: string): string =>
  ids
    .split(/\s+/)
    .map(id => doc.getElementById(id)?.textContent ?? '')
    .join(' ');

/** The field's accessible name, in roughly the order assistive tech resolves it. */
const accessibleLabel = (element: HTMLElement): string | undefined => {
  const doc = element.ownerDocument;
  const candidates = [
    element.getAttribute('aria-label'),
    element.getAttribute('aria-labelledby') ? textOfIds(doc, element.getAttribute('aria-labelledby') ?? '') : null,
    'labels' in element
      ? Array.from((element as HTMLInputElement).labels ?? [], label => label.textContent).join(' ')
      : null,
    element.getAttribute('placeholder') ?? element.getAttribute('aria-placeholder') ?? element.dataset.placeholder,
    element.getAttribute('title'),
  ];
  for (const candidate of candidates) {
    const label = collapse(candidate ?? '');
    if (label) return label.slice(0, LABEL_LIMIT);
  }
  return undefined;
};

const isContentEditable = (element: HTMLElement) =>
  element.isContentEditable === true ||
  ['', 'true', 'plaintext-only'].includes((element.getAttribute('contenteditable') ?? 'false').toLowerCase());

const textControlField = (element: HTMLInputElement | HTMLTextAreaElement) => {
  const value = element.value ?? '';
  const start = element.selectionStart ?? value.length;
  const end = element.selectionEnd ?? start;
  return {
    before: value.slice(Math.max(0, start - CONTEXT_BEFORE_LIMIT), start),
    after: value.slice(end, end + CONTEXT_AFTER_LIMIT),
    selection: value.slice(start, end),
  };
};

const editableField = (element: HTMLElement, win: Window) => {
  const doc = element.ownerDocument;
  const selection = win.getSelection();
  const range = selection && selection.rangeCount > 0 ? selection.getRangeAt(0) : null;
  const full = element.textContent ?? '';

  if (!range || !element.contains(range.startContainer) || !element.contains(range.endContainer)) {
    // No caret inside the field: treat the cursor as sitting at the end.
    return { before: full.slice(-CONTEXT_BEFORE_LIMIT), after: '', selection: '' };
  }

  const beforeRange = doc.createRange();
  beforeRange.selectNodeContents(element);
  beforeRange.setEnd(range.startContainer, range.startOffset);
  const afterRange = doc.createRange();
  afterRange.selectNodeContents(element);
  afterRange.setStart(range.endContainer, range.endOffset);

  return {
    before: beforeRange.toString().slice(-CONTEXT_BEFORE_LIMIT),
    after: afterRange.toString().slice(0, CONTEXT_AFTER_LIMIT),
    selection: range.toString(),
  };
};

/**
 * What Rattle for Mac may know about where the user is typing: page identity,
 * text around the caret in the focused field, and the current selection.
 * Sensitive fields contribute nothing, not even their label.
 */
const buildBrowserContext = (doc: Document = document, win: Window = window): BrowserContext => {
  const location = doc.location ?? win.location;
  const context: BrowserContext = {
    url: location?.href ?? '',
    title: doc.title ?? '',
    host: location?.hostname ?? '',
  };

  const target = resolveTarget(doc);
  let fieldSelection = '';
  let sensitive = false;

  if (target) {
    sensitive = isSensitiveField(target);
    if (!sensitive) {
      const tag = target.tagName.toLowerCase();
      let kind: BrowserContextField['kind'] | null = null;
      let parts: { before: string; after: string; selection: string } | null = null;
      if (tag === 'textarea' || tag === 'input') {
        kind = tag;
        parts = textControlField(target as HTMLInputElement | HTMLTextAreaElement);
      } else if (isContentEditable(target)) {
        kind = 'contenteditable';
        parts = editableField(target, win);
      }
      if (kind && parts) {
        const label = accessibleLabel(target);
        context.field = { kind, ...(label ? { label } : {}), before: parts.before, after: parts.after };
        fieldSelection = parts.selection;
      }
    }
  }

  // A page selection is still useful when no field is focused, but never
  // read the document selection while a sensitive field holds focus.
  const selection = sensitive ? '' : fieldSelection || (win.getSelection?.()?.toString() ?? '');
  if (selection.trim()) context.selection = selection.slice(0, CONTEXT_SELECTION_LIMIT);

  return context;
};

/** Visible page text for summaries and questions, capped to what the app accepts. */
const readPageText = (doc: Document = document): PageText => {
  const body = doc.body as (HTMLElement & { innerText?: string }) | null;
  // innerText skips hidden text and scripts; textContent is the fallback where layout is unavailable.
  const raw = (typeof body?.innerText === 'string' ? body.innerText : body?.textContent) ?? '';
  return { url: doc.location?.href ?? '', title: doc.title ?? '', text: capPageText(raw) };
};

export { buildBrowserContext, isSensitiveField, readPageText };
