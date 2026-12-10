/**
 * Lets a page script take over a tab from a copy left behind by an extension update.
 *
 * When Chrome updates or reloads the extension, scripts already running in open tabs lose their connection
 * (`chrome.runtime.id` becomes undefined) but keep their DOM nodes and listeners. After an update the background
 * injects the new version into those tabs; the new copy announces itself with a DOM event, which reaches every
 * copy in the page whatever world it runs in. A copy whose extension context is gone tears itself down; a live
 * copy ignores it, and the newcomer then steps back, so a tab never runs two live copies.
 */

type HandoverWindow = Pick<Window, 'document'>;

/** False once the extension that injected this script was updated, reloaded or removed. */
const extensionContextAlive = (): boolean => {
  try {
    return Boolean(globalThis.chrome?.runtime?.id);
  } catch {
    return false;
  }
};

/**
 * Claims the page for the script called `name`. Returns false when a live copy already runs here (in this
 * script's world); then the caller starts nothing. Otherwise the caller starts, and `teardown` runs if a later
 * copy takes over after this one's extension context is gone.
 */
const claimPage = (
  name: string,
  teardown: () => void,
  win: HandoverWindow = window,
  alive: () => boolean = extensionContextAlive,
): boolean => {
  const eventName = `rattle:handover:${name}`;
  const flags = win as unknown as Record<string, unknown>;
  const flag = `__rattle_${name}`;

  // Orphaned copies remove themselves synchronously, clearing their flag if they share this world.
  win.document.dispatchEvent(new CustomEvent(eventName));
  if (flags[flag]) return false;
  flags[flag] = true;

  const onHandover = () => {
    if (alive()) return;
    win.document.removeEventListener(eventName, onHandover);
    delete flags[flag];
    teardown();
  };
  win.document.addEventListener(eventName, onHandover);
  return true;
};

export { claimPage, extensionContextAlive };
