// @vitest-environment jsdom
import { claimPage } from '../lib/page-handover.js';
import { describe, expect, it, vi } from 'vitest';

/** A fresh window-like object per test, so flags from one test never leak into another. */
const freshWindow = () => ({ document: document.implementation.createHTMLDocument('page') });

describe('claimPage', () => {
  it('starts the first copy in a page', () => {
    const win = freshWindow();
    expect(claimPage('content', vi.fn(), win, () => true)).toBe(true);
  });

  it('keeps a live copy and lets the newcomer step back', () => {
    const win = freshWindow();
    const firstTeardown = vi.fn();
    expect(claimPage('content', firstTeardown, win, () => true)).toBe(true);

    expect(claimPage('content', vi.fn(), win, () => true)).toBe(false);
    expect(firstTeardown).not.toHaveBeenCalled();
  });

  it('replaces a copy whose extension context is gone, after an update', () => {
    const win = freshWindow();
    let oldContextAlive = true;
    const oldTeardown = vi.fn();
    expect(claimPage('content', oldTeardown, win, () => oldContextAlive)).toBe(true);

    oldContextAlive = false; // Chrome updated the extension: the old copy is cut off.
    const newTeardown = vi.fn();
    expect(claimPage('content', newTeardown, win, () => true)).toBe(true);
    expect(oldTeardown).toHaveBeenCalledTimes(1);
    expect(newTeardown).not.toHaveBeenCalled();

    // A third copy now meets the new, live one and steps back.
    expect(claimPage('content', vi.fn(), win, () => true)).toBe(false);
    expect(oldTeardown).toHaveBeenCalledTimes(1);
  });

  it('keeps the page script and the pill apart', () => {
    const win = freshWindow();
    expect(claimPage('content', vi.fn(), win, () => true)).toBe(true);
    expect(claimPage('content-ui', vi.fn(), win, () => true)).toBe(true);
  });
});
