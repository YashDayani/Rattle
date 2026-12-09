const editableInputTypes = new Set(['email', 'number', 'password', 'search', 'tel', 'text', 'url']);

type EditableTarget = HTMLInputElement | HTMLTextAreaElement | HTMLElement;

type ElementWithEditableState = Element & {
  disabled?: boolean;
  isContentEditable?: boolean;
  readOnly?: boolean;
  shadowRoot?: ShadowRoot | null;
  type?: string;
};

const isNativeTextControl = (element: ElementWithEditableState) => {
  const tagName = element.tagName.toLowerCase();

  if (tagName === 'textarea') {
    return true;
  }

  if (tagName !== 'input') {
    return false;
  }

  return editableInputTypes.has((element.type ?? 'text').toLowerCase());
};

export const isEditableTarget = (element: Element | null): element is EditableTarget => {
  if (!element) {
    return false;
  }

  const candidate = element as ElementWithEditableState;

  if (candidate.disabled || candidate.readOnly) {
    return false;
  }

  return candidate.isContentEditable === true || isNativeTextControl(candidate);
};

/** Returns the deepest focused element that can accept dictated text. */
export const resolveTarget = (documentLike: Pick<Document, 'activeElement'> = document): EditableTarget | null => {
  let element = documentLike.activeElement as ElementWithEditableState | null;

  while (element?.shadowRoot?.activeElement) {
    element = element.shadowRoot.activeElement as ElementWithEditableState;
  }

  return isEditableTarget(element) ? element : null;
};

/**
 * Keeps the element that had focus when recording began. The content UI is
 * deliberately non-focusable, but preserving this target also protects us
 * from pages that move focus while the recording indicator is mounted.
 */
export class TargetTracker {
  #target: EditableTarget | null = null;

  capture(documentLike: Pick<Document, 'activeElement'> = document) {
    const resolved = resolveTarget(documentLike);

    if (resolved) {
      this.#target = resolved;
    }

    return this.#target;
  }

  get(documentLike: Pick<Document, 'activeElement'> = document) {
    if (this.#target?.isConnected !== false && isEditableTarget(this.#target)) {
      return this.#target;
    }

    return this.capture(documentLike);
  }

  clear() {
    this.#target = null;
  }
}

export type { EditableTarget };
