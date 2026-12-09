/**
 * The design tokens, copied from Rattle for Mac (Sources/Rattle/Theme.swift) so
 * the extension and the app share one palette. This module is the single source:
 * extension pages get it as a stylesheet from `installDesignTokens`, and the
 * shadow-DOM UI in web pages gets the same declarations scoped to `:host`.
 */

type Palette = Record<string, string>;

/** Light / dark pairs, named as in Theme.swift. */
const DESIGN_COLORS: Record<string, readonly [light: string, dark: string]> = {
  window: ['#f5f4f0', '#202020'],
  /** The content area beside the sidebar (Theme.page in the app). */
  page: ['#fcfcfb', '#1a1a1a'],
  /** Inputs, menus, sheets. */
  panel: ['#ffffff', '#1a1a1a'],
  card: ['#f5f4f0', '#202020'],
  button: ['#eeebe3', '#30302f'],
  selected: ['#eeebe3', '#30302f'],
  ink: ['#1a1a1a', '#e9e8e1'],
  muted: ['#71716e', '#9d9c98'],
  line: ['#eeebe3', '#30302f'],
  'on-ink': ['#ffffff', '#1a1a1a'],
  'switch-off': ['#c5c0b3', '#5b5b59'],
  warn: ['#f28c1a', '#f5a04a'],
  speaker: ['#3366b3', '#7ba7e0'],
  success: ['#34c759', '#30d158'],
  danger: ['#dd3333', '#ff6961'],
  /** The red recording dot, as the Flow Bar draws it. */
  record: ['#ff3b30', '#ff453a'],
  /** The cross-promotion banner: warm paper lit by peach, sky and rose glows. */
  'promo-base': ['#f8f1e6', '#262320'],
  'promo-warm': ['#f7bf8f', '#94521f'],
  'promo-cool': ['#b9d2f2', '#2b4c78'],
  'promo-rose': ['#f4c2bb', '#5e3431'],
};

/** The Flow Bar is always dark, whatever the appearance. */
const FLOW_COLORS: Palette = {
  'flow-fill': '#000000',
  'flow-edge': '#30302f',
  'flow-edge-lit': '#5b5b59',
  'flow-well': '#1a1a1a',
  'flow-ink': '#ffffff',
};

const SCALE: Palette = {
  'radius-xs': '4px',
  'radius-sm': '6px',
  'radius-md': '8px',
  'radius-lg': '16px',
  'radius-xl': '20px',
  'motion-quick': '150ms cubic-bezier(0, 0, 0.58, 1)',
  'motion-standard': '200ms cubic-bezier(0, 0, 0.58, 1)',
  'font-sans': "'Figtree', system-ui, -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif",
  'font-serif': "'EB Garamond', 'Iowan Old Style', Georgia, serif",
};

const declarations = (palette: Palette): string =>
  Object.entries(palette)
    .map(([name, value]) => `--${name}:${value};`)
    .join('');

const colors = (mode: 0 | 1): Palette =>
  Object.fromEntries(Object.entries(DESIGN_COLORS).map(([name, pair]) => [name, pair[mode]]));

/**
 * The token stylesheet for a document (`:root`) or a shadow root (`:host`).
 * Dark applies with `data-theme="dark"` on the root element, or with the OS
 * preference unless `data-theme="light"` pins it light.
 */
const designTokensCss = (scope: ':root' | ':host' = ':root'): string => {
  const light = declarations({ ...colors(0), ...FLOW_COLORS, ...SCALE });
  const dark = `${declarations(colors(1))}color-scheme:dark;`;
  // A web page's own data-theme means nothing to us, so shadow roots follow the OS only.
  const auto = scope === ':root' ? ":root:not([data-theme='light'])" : ':host';
  return [
    `${scope}{${light}color-scheme:light;}`,
    scope === ':root' ? `:root[data-theme='dark']{${dark}}` : '',
    `@media (prefers-color-scheme: dark){${auto}{${dark}}}`,
  ]
    .filter(Boolean)
    .join('\n');
};

const TOKENS_STYLE_ID = 'rattle-design-tokens';

/** Puts the tokens in an extension page's head; run before the first render. */
const installDesignTokens = (doc: Document = document): void => {
  if (doc.getElementById(TOKENS_STYLE_ID)) return;
  const style = doc.createElement('style');
  style.id = TOKENS_STYLE_ID;
  style.textContent = designTokensCss(':root');
  doc.head.prepend(style);
};

type ThemePreference = 'light' | 'dark' | 'system';

/** Follows the extension's Appearance setting; `system` defers to the OS. */
const applyThemePreference = (theme: ThemePreference, doc: Document = document): void => {
  doc.documentElement.dataset.theme = theme;
};

export { applyThemePreference, DESIGN_COLORS, designTokensCss, FLOW_COLORS, installDesignTokens };
export type { ThemePreference };
