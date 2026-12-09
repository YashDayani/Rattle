import type { BridgeRequest, MacReply, PageText } from '@extension/shared';

const MENU_SAVE_SELECTION = 'rattle-save-selection';
const MENU_SUMMARIZE_PAGE = 'rattle-summarize-page';

type MenuContext = 'selection' | 'page';

interface ContextMenusApi {
  removeAll(): Promise<void>;
  create(
    properties: { id: string; title: string; contexts: [MenuContext, ...MenuContext[]] },
    callback?: () => void,
  ): unknown;
}

interface MenuClickInfo {
  menuItemId: string | number;
  selectionText?: string;
  pageUrl?: string;
}

interface MenuTab {
  id?: number;
  url?: string;
  title?: string;
}

interface ContextMenuDependencies {
  request: (request: BridgeRequest) => Promise<MacReply<unknown>>;
  readPage: (tabId: number) => Promise<PageText>;
  /** Progress and outcome for the user: badge text and, where the page allows, the in-page toast. */
  feedback: (tabId: number | undefined, state: 'working' | 'done' | 'failed', message: string) => void;
}

/** Shows the two "send to Rattle" menu items only while Rattle for Mac is set up. */
const syncContextMenus = async (menus: ContextMenusApi, visible: boolean, lastError?: () => unknown): Promise<void> => {
  await menus.removeAll();
  if (!visible) return;
  // create() reports a duplicate id through lastError; reading it keeps Chrome quiet.
  const done = () => void lastError?.();
  menus.create({ id: MENU_SAVE_SELECTION, title: 'Save selection to Rattle', contexts: ['selection'] }, done);
  menus.create({ id: MENU_SUMMARIZE_PAGE, title: 'Summarize this page into a Rattle note', contexts: ['page'] }, done);
};

const failureText = (reply: Extract<MacReply<unknown>, { ok: false }>) =>
  reply.code === 'not_connected' || reply.code === 'disconnected'
    ? 'Rattle for Mac isn’t connected. Open it, or connect it in Rattle settings.'
    : `Rattle couldn’t save that: ${reply.error}`;

const handleContextMenuClick = async (
  info: MenuClickInfo,
  tab: MenuTab | undefined,
  { feedback, readPage, request }: ContextMenuDependencies,
): Promise<boolean> => {
  const tabId = tab?.id;

  if (info.menuItemId === MENU_SAVE_SELECTION) {
    const text = info.selectionText?.trim();
    if (!text) return false;
    feedback(tabId, 'working', 'Saving to Rattle…');
    const reply = await request({
      type: 'note.create',
      params: { text, url: tab?.url ?? info.pageUrl, pageTitle: tab?.title },
    });
    if (reply.ok) feedback(tabId, 'done', 'Saved to Rattle.');
    else feedback(tabId, 'failed', failureText(reply));
    return reply.ok;
  }

  if (info.menuItemId === MENU_SUMMARIZE_PAGE) {
    if (tabId === undefined) return false;
    feedback(tabId, 'working', 'Summarizing this page in Rattle…');
    let page: PageText;
    try {
      page = await readPage(tabId);
    } catch {
      feedback(tabId, 'failed', 'Rattle couldn’t read this page.');
      return false;
    }
    if (!page.text.trim()) {
      feedback(tabId, 'failed', 'This page has no text to summarize.');
      return false;
    }
    const reply = await request({
      type: 'page.summarize',
      params: {
        url: page.url || tab?.url || info.pageUrl || '',
        title: page.title || tab?.title || '',
        text: page.text,
      },
    });
    if (reply.ok) feedback(tabId, 'done', 'Summary saved as a Rattle note.');
    else feedback(tabId, 'failed', failureText(reply));
    return reply.ok;
  }

  return false;
};

export { handleContextMenuClick, MENU_SAVE_SELECTION, MENU_SUMMARIZE_PAGE, syncContextMenus };
export type { ContextMenuDependencies, ContextMenusApi, MenuClickInfo, MenuTab };
