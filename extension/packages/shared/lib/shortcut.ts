/**
 * Chrome owns keyboard command bindings. An extension can read the current one
 * through `chrome.commands.getAll()` and send the user to the browser's own
 * editor, but it can never assign one itself — so everything here reads and
 * interprets the binding rather than setting it.
 */

type Chord = {
  alt: boolean;
  ctrl: boolean;
  /** The non-modifier key, lowercased. Empty when the binding is modifiers only. */
  key: string;
  meta: boolean;
  shift: boolean;
};

/** The modifier-key state carried by any keyboard event. */
type ModifierState = {
  altKey: boolean;
  /** Physical key. Preferred over `key` when present, as `key` follows layout and modifiers. */
  code?: string;
  ctrlKey: boolean;
  key: string;
  metaKey: boolean;
  shiftKey: boolean;
};

const MODIFIER_TOKENS: Record<string, keyof Omit<Chord, 'key'>> = {
  alt: 'alt',
  command: 'meta',
  meta: 'meta',
  ctrl: 'ctrl',
  control: 'ctrl',
  // Chrome writes the literal Control key on macOS as MacCtrl, reserving Ctrl
  // for the Command key in its own cross-platform shorthand.
  macctrl: 'ctrl',
  option: 'alt',
  shift: 'shift',
};

const SYMBOLS: Record<string, string> = {
  alt: '⌥',
  ctrl: '⌃',
  meta: '⌘',
  shift: '⇧',
};

/**
 * Parses a Chrome shortcut string such as `Ctrl+Shift+U` or `Command+Shift+U`.
 * Returns null for an empty or unassigned binding.
 */
const parseShortcut = (shortcut: string | null | undefined): Chord | null => {
  const tokens = (shortcut ?? '')
    .split('+')
    .map(token => token.trim())
    .filter(Boolean);

  if (tokens.length === 0) return null;

  const chord: Chord = { alt: false, ctrl: false, key: '', meta: false, shift: false };

  for (const token of tokens) {
    const modifier = MODIFIER_TOKENS[token.toLowerCase()];

    if (modifier) {
      chord[modifier] = true;
      continue;
    }

    chord.key = token.toLowerCase();
  }

  return chord;
};

/**
 * True when a keyup ends the chord: either the non-modifier key came up, or a
 * modifier the chord needs is no longer held. Both count as letting go.
 */
const isChordReleased = (chord: Chord | null, event: ModifierState): boolean => {
  if (!chord) return false;

  if (chord.key && (event.code ? keyTokenFromCode(event.code) : event.key).toLowerCase() === chord.key) return true;

  return (
    (chord.ctrl && !event.ctrlKey) ||
    (chord.meta && !event.metaKey) ||
    (chord.shift && !event.shiftKey) ||
    (chord.alt && !event.altKey)
  );
};

/** Renders a binding for display, using platform glyphs where they read better. */
const formatShortcut = (shortcut: string | null | undefined): string => {
  const chord = parseShortcut(shortcut);

  if (!chord) return 'Not set';

  const parts: string[] = [];

  if (chord.ctrl) parts.push(SYMBOLS.ctrl);
  if (chord.alt) parts.push(SYMBOLS.alt);
  if (chord.shift) parts.push(SYMBOLS.shift);
  if (chord.meta) parts.push(SYMBOLS.meta);
  if (chord.key) parts.push(chord.key.length === 1 ? chord.key.toUpperCase() : chord.key);

  return parts.join(' ');
};

/** The in-page key event fields needed to capture or match a chord. */
type KeyEventLike = ModifierState & { code: string };

const MODIFIER_CODES = /^(Alt|Control|Meta|Shift|OS)(Left|Right)?$/;

/**
 * Chords are matched on the physical key (`event.code`), not the typed
 * character: Option+V types a different glyph on macOS, and Shift changes
 * `event.key` for every letter.
 */
const keyTokenFromCode = (code: string): string => {
  if (code.startsWith('Key')) return code.slice(3);
  if (code.startsWith('Digit')) return code.slice(5);
  return code;
};

const isModifierCode = (code: string): boolean => MODIFIER_CODES.test(code);

/**
 * Serialises a key press into the stored chord grammar, e.g. `Alt+Shift+V`.
 * Returns null while only modifiers are down.
 */
const chordFromEvent = (event: KeyEventLike): string | null => {
  if (!event.code || isModifierCode(event.code)) return null;

  const parts: string[] = [];

  if (event.ctrlKey) parts.push('Ctrl');
  if (event.altKey) parts.push('Alt');
  if (event.shiftKey) parts.push('Shift');
  if (event.metaKey) parts.push('Meta');
  parts.push(keyTokenFromCode(event.code));

  return parts.join('+');
};

/** True when a keydown is exactly this chord: same modifiers, same physical key. */
const matchesChord = (chord: Chord | null, event: KeyEventLike): boolean => {
  if (!chord || !chord.key) return false;

  return (
    chord.ctrl === event.ctrlKey &&
    chord.alt === event.altKey &&
    chord.shift === event.shiftKey &&
    chord.meta === event.metaKey &&
    keyTokenFromCode(event.code).toLowerCase() === chord.key
  );
};

type ShortcutAction = 'pushToTalk' | 'handsFree' | 'pasteLast' | 'copyLast' | 'cancel';

const SHORTCUT_ACTIONS: readonly ShortcutAction[] = ['pushToTalk', 'handsFree', 'pasteLast', 'copyLast', 'cancel'];

type ShortcutBindings = Record<ShortcutAction, string[]>;

const MAX_BINDINGS_PER_ACTION = 3;

const DEFAULT_SHORTCUT_BINDINGS: ShortcutBindings = {
  pushToTalk: ['Ctrl+Shift+Space'],
  handsFree: [],
  pasteLast: ['Alt+Shift+V'],
  copyLast: ['Alt+Shift+C'],
  cancel: ['Escape'],
};

const cloneDefaultBindings = (): ShortcutBindings => ({
  pushToTalk: [...DEFAULT_SHORTCUT_BINDINGS.pushToTalk],
  handsFree: [...DEFAULT_SHORTCUT_BINDINGS.handsFree],
  pasteLast: [...DEFAULT_SHORTCUT_BINDINGS.pasteLast],
  copyLast: [...DEFAULT_SHORTCUT_BINDINGS.copyLast],
  cancel: [...DEFAULT_SHORTCUT_BINDINGS.cancel],
});

type ShortcutCheck = { ok: true } | { ok: false; reason: string };

/**
 * A binding must not steal typing. A bare key is only allowed for the actions
 * that are inert until dictation is running (cancel) and for function keys.
 */
const validateShortcut = (
  action: ShortcutAction,
  shortcut: string,
  bindings: ShortcutBindings,
  replacing?: string,
): ShortcutCheck => {
  const chord = parseShortcut(shortcut);

  if (!chord?.key) return { ok: false, reason: 'Press a key together with any modifier.' };

  const hasModifier = chord.alt || chord.ctrl || chord.meta || chord.shift;
  const isFunctionKey = /^f([1-9]|1[0-2])$/.test(chord.key);

  if (!hasModifier && !isFunctionKey && action !== 'cancel') {
    return { ok: false, reason: 'Add Ctrl, Alt, Shift or Cmd so it cannot interfere with typing.' };
  }

  const normalised = shortcut.toLowerCase();

  for (const other of SHORTCUT_ACTIONS) {
    for (const existing of bindings[other]) {
      if (existing === replacing && other === action) continue;
      if (existing.toLowerCase() === normalised) {
        return { ok: false, reason: `Already used for ${SHORTCUT_ACTION_LABELS[other]}.` };
      }
    }
  }

  return { ok: true };
};

const SHORTCUT_ACTION_LABELS: Record<ShortcutAction, string> = {
  pushToTalk: 'Push to talk',
  handsFree: 'Hands-free mode',
  pasteLast: 'Paste last transcript',
  copyLast: 'Copy last transcript',
  cancel: 'Cancel',
};

const KEY_LABELS: Record<string, string> = {
  arrowdown: '↓',
  arrowleft: '←',
  arrowright: '→',
  arrowup: '↑',
  backspace: '⌫',
  enter: '↵',
  escape: 'esc',
  space: 'Space',
  tab: 'Tab',
};

/** Splits a stored chord into display chips, in the order macOS prints them. */
const shortcutChips = (shortcut: string | null | undefined, mac = true): string[] => {
  const chord = parseShortcut(shortcut);

  if (!chord) return [];

  const chips: string[] = [];

  if (chord.ctrl) chips.push(mac ? '⌃ Ctrl' : 'Ctrl');
  if (chord.alt) chips.push(mac ? '⌥ Opt' : 'Alt');
  if (chord.shift) chips.push(mac ? '⇧ Shift' : 'Shift');
  if (chord.meta) chips.push(mac ? '⌘ Cmd' : 'Win');
  if (chord.key) chips.push(KEY_LABELS[chord.key] ?? (chord.key.length === 1 ? chord.key : chord.key.toUpperCase()));

  return chips;
};

export {
  chordFromEvent,
  cloneDefaultBindings,
  DEFAULT_SHORTCUT_BINDINGS,
  formatShortcut,
  isChordReleased,
  isModifierCode,
  matchesChord,
  MAX_BINDINGS_PER_ACTION,
  parseShortcut,
  SHORTCUT_ACTION_LABELS,
  SHORTCUT_ACTIONS,
  shortcutChips,
  validateShortcut,
};
export type { Chord, KeyEventLike, ModifierState, ShortcutAction, ShortcutBindings, ShortcutCheck };
