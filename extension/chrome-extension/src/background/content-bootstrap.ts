const CONTENT_RUNTIME_FILE = 'content/all.iife.js';
const CONTENT_UI_FILE = 'content-ui/all.iife.js';

type ContentScriptExecutor = {
  executeScript: (injection: {
    files: string[];
    target: { allFrames: true; tabId: number };
  }) => Promise<Array<{ frameId: number }>>;
};

/**
 * Registered scripts handle future navigations. This fills the gap for a page
 * that was already open when the extension restarted or received permission.
 */
const bootstrapContentScripts = async (scripting: ContentScriptExecutor, tabId: number): Promise<number[]> => {
  const target = { allFrames: true as const, tabId };
  const runtimeFrames = await scripting.executeScript({ files: [CONTENT_RUNTIME_FILE], target });
  await scripting.executeScript({ files: [CONTENT_UI_FILE], target });

  return [...new Set(runtimeFrames.map(({ frameId }) => frameId))];
};

export { bootstrapContentScripts, CONTENT_RUNTIME_FILE, CONTENT_UI_FILE };
export type { ContentScriptExecutor };
