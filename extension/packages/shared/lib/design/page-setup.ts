import { applyThemePreference, installDesignTokens } from './tokens.js';
import type { ThemePreference } from './tokens.js';

const SETTINGS_KEY = 'rattle.settings';

const themeOf = (value: unknown): ThemePreference => {
  const theme = (value as { ui?: { theme?: unknown } } | undefined)?.ui?.theme;
  return theme === 'light' || theme === 'dark' ? theme : 'system';
};

/**
 * Run once at the top of every extension page, before React renders: installs
 * the design tokens and keeps the page on the Appearance setting (System, Light
 * or Dark), including when it changes in another page.
 */
const setupExtensionPage = (doc: Document = document): void => {
  installDesignTokens(doc);
  const storage = globalThis.chrome?.storage?.local;
  if (!storage) return;
  void storage
    .get(SETTINGS_KEY)
    .then(stored => applyThemePreference(themeOf(stored[SETTINGS_KEY]), doc))
    .catch(() => undefined);
  globalThis.chrome.storage.onChanged?.addListener((changes, area) => {
    if (area === 'local' && changes[SETTINGS_KEY]) applyThemePreference(themeOf(changes[SETTINGS_KEY].newValue), doc);
  });
};

export { setupExtensionPage };
