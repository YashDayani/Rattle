import {
  chordFromEvent,
  cloneDefaultBindings,
  formatShortcut,
  isChordReleased,
  matchesChord,
  parseShortcut,
  shortcutChips,
  validateShortcut,
} from '../lib/shortcut.js';
import { describe, expect, it } from 'vitest';

const held = { altKey: false, ctrlKey: true, key: 'u', metaKey: false, shiftKey: true };

describe('parseShortcut', () => {
  it('reads a Windows-style binding', () => {
    expect(parseShortcut('Ctrl+Shift+U')).toEqual({ alt: false, ctrl: true, key: 'u', meta: false, shift: true });
  });

  it('maps Command to the meta key', () => {
    expect(parseShortcut('Command+Shift+U')?.meta).toBe(true);
  });

  it('maps MacCtrl to the control key, which Chrome spells separately from Ctrl', () => {
    const chord = parseShortcut('MacCtrl+Shift+U');
    expect(chord).toMatchObject({ ctrl: true, meta: false });
  });

  it('returns null for an unassigned command', () => {
    expect(parseShortcut('')).toBeNull();
    expect(parseShortcut(null)).toBeNull();
  });
});

describe('isChordReleased', () => {
  it('is true when the main key comes up', () => {
    expect(isChordReleased(parseShortcut('Ctrl+Shift+U'), { ...held, key: 'u' })).toBe(true);
  });

  it('is true when a required modifier is no longer held', () => {
    expect(isChordReleased(parseShortcut('Ctrl+Shift+U'), { ...held, key: 'Shift', shiftKey: false })).toBe(true);
  });

  it('is false while the chord is still fully held', () => {
    expect(isChordReleased(parseShortcut('Ctrl+Shift+U'), { ...held, key: 'a' })).toBe(false);
  });

  it('ignores a modifier the chord never required', () => {
    expect(isChordReleased(parseShortcut('Ctrl+Shift+U'), { ...held, altKey: false, key: 'Alt' })).toBe(false);
  });

  it('is false without a binding', () => {
    expect(isChordReleased(null, held)).toBe(false);
  });
});

describe('formatShortcut', () => {
  it('renders glyphs for modifiers', () => {
    expect(formatShortcut('Command+Shift+U')).toBe('⇧ ⌘ U');
  });

  it('reports an unassigned command', () => {
    expect(formatShortcut(null)).toBe('Not set');
  });
});

const press = (code: string, mods: Partial<Record<'altKey' | 'ctrlKey' | 'metaKey' | 'shiftKey', boolean>> = {}) => ({
  altKey: false,
  code,
  ctrlKey: false,
  key: '',
  metaKey: false,
  shiftKey: false,
  ...mods,
});

describe('chordFromEvent', () => {
  it('captures the physical key rather than the typed glyph', () => {
    expect(chordFromEvent({ ...press('KeyV', { altKey: true, shiftKey: true }), key: 'ˇ' })).toBe('Alt+Shift+V');
  });

  it('waits while only modifiers are held', () => {
    expect(chordFromEvent(press('ShiftLeft', { shiftKey: true }))).toBeNull();
  });

  it('names non-letter keys by their code', () => {
    expect(chordFromEvent(press('Space', { ctrlKey: true, shiftKey: true }))).toBe('Ctrl+Shift+Space');
    expect(chordFromEvent(press('Digit4', { metaKey: true }))).toBe('Meta+4');
  });
});

describe('matchesChord', () => {
  const chord = parseShortcut('Alt+Shift+V');

  it('matches the exact modifiers and key', () => {
    expect(matchesChord(chord, press('KeyV', { altKey: true, shiftKey: true }))).toBe(true);
  });

  it('rejects a chord with an extra modifier', () => {
    expect(matchesChord(chord, press('KeyV', { altKey: true, ctrlKey: true, shiftKey: true }))).toBe(false);
  });

  it('rejects a different key', () => {
    expect(matchesChord(chord, press('KeyC', { altKey: true, shiftKey: true }))).toBe(false);
  });
});

describe('validateShortcut', () => {
  it('refuses a bare letter that would steal typing', () => {
    expect(validateShortcut('pushToTalk', 'A', cloneDefaultBindings()).ok).toBe(false);
  });

  it('allows a bare Escape only for cancel', () => {
    expect(validateShortcut('cancel', 'Escape', { ...cloneDefaultBindings(), cancel: [] }).ok).toBe(true);
    expect(validateShortcut('copyLast', 'Escape', cloneDefaultBindings()).ok).toBe(false);
  });

  it('names the action that already owns a chord', () => {
    const result = validateShortcut('copyLast', 'Alt+Shift+V', cloneDefaultBindings());
    expect(result).toEqual({ ok: false, reason: 'Already used for Paste last transcript.' });
  });

  it('lets a binding be re-recorded as itself', () => {
    expect(validateShortcut('pasteLast', 'Alt+Shift+V', cloneDefaultBindings(), 'Alt+Shift+V').ok).toBe(true);
  });
});

describe('shortcutChips', () => {
  it('prints mac modifiers in order with glyphs', () => {
    expect(shortcutChips('Ctrl+Shift+Space')).toEqual(['⌃ Ctrl', '⇧ Shift', 'Space']);
    expect(shortcutChips('Escape')).toEqual(['esc']);
  });

  it('uses plain names off macOS', () => {
    expect(shortcutChips('Alt+Shift+V', false)).toEqual(['Alt', 'Shift', 'v']);
  });
});
