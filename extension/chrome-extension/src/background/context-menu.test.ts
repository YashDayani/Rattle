import { handleContextMenuClick, MENU_SAVE_SELECTION, MENU_SUMMARIZE_PAGE, syncContextMenus } from './context-menu.js';
import { describe, expect, it, vi } from 'vitest';

const tab = { id: 9, url: 'https://news.example/story', title: 'A story' };

const deps = (reply: unknown = { ok: true, result: { id: 'n1', title: 'Note' } }) => ({
  request: vi.fn().mockResolvedValue(reply),
  readPage: vi.fn().mockResolvedValue({ url: tab.url, title: tab.title, text: 'Body text' }),
  feedback: vi.fn(),
});

describe('syncContextMenus', () => {
  it('creates both items only while Rattle for Mac is set up', async () => {
    const menus = { removeAll: vi.fn().mockResolvedValue(undefined), create: vi.fn() };

    await syncContextMenus(menus, true);
    expect(menus.create.mock.calls.map(([item]) => [item.id, item.contexts])).toEqual([
      [MENU_SAVE_SELECTION, ['selection']],
      [MENU_SUMMARIZE_PAGE, ['page']],
    ]);

    menus.create.mockClear();
    await syncContextMenus(menus, false);
    expect(menus.removeAll).toHaveBeenCalledTimes(2);
    expect(menus.create).not.toHaveBeenCalled();
  });
});

describe('handleContextMenuClick', () => {
  it('saves the selection as a note with the page url and title', async () => {
    const d = deps();
    const ok = await handleContextMenuClick(
      { menuItemId: MENU_SAVE_SELECTION, selectionText: '  key quote  ' },
      tab,
      d,
    );

    expect(ok).toBe(true);
    expect(d.request).toHaveBeenCalledWith({
      type: 'note.create',
      params: { text: 'key quote', url: tab.url, pageTitle: tab.title },
    });
    expect(d.feedback).toHaveBeenLastCalledWith(9, 'done', 'Saved to Rattle.');
  });

  it('summarizes the page text into a note', async () => {
    const d = deps();
    await handleContextMenuClick({ menuItemId: MENU_SUMMARIZE_PAGE }, tab, d);

    expect(d.readPage).toHaveBeenCalledWith(9);
    expect(d.request).toHaveBeenCalledWith({
      type: 'page.summarize',
      params: { url: tab.url, title: tab.title, text: 'Body text' },
    });
    expect(d.feedback).toHaveBeenLastCalledWith(9, 'done', 'Summary saved as a Rattle note.');
  });

  it('reports a disconnected app and an unreadable page as failures', async () => {
    const offline = deps({ ok: false, error: 'Rattle for Mac is not connected.', code: 'not_connected' });
    expect(await handleContextMenuClick({ menuItemId: MENU_SAVE_SELECTION, selectionText: 'x' }, tab, offline)).toBe(
      false,
    );
    expect(offline.feedback).toHaveBeenLastCalledWith(9, 'failed', expect.stringContaining('isn’t connected'));

    const unreadable = deps();
    unreadable.readPage.mockRejectedValue(new Error('Cannot access a chrome:// URL'));
    await handleContextMenuClick({ menuItemId: MENU_SUMMARIZE_PAGE }, tab, unreadable);
    expect(unreadable.request).not.toHaveBeenCalled();
    expect(unreadable.feedback).toHaveBeenLastCalledWith(9, 'failed', 'Rattle couldn’t read this page.');
  });

  it('passes the app’s own error through', async () => {
    const d = deps({ ok: false, error: 'No AI model is set up.', code: 'no_ai' });
    await handleContextMenuClick({ menuItemId: MENU_SUMMARIZE_PAGE }, tab, d);
    expect(d.feedback).toHaveBeenLastCalledWith(9, 'failed', 'Rattle couldn’t save that: No AI model is set up.');
  });

  it('ignores other menu items', async () => {
    const d = deps();
    expect(await handleContextMenuClick({ menuItemId: 'something-else' }, tab, d)).toBe(false);
    expect(d.request).not.toHaveBeenCalled();
  });
});
