/**
 * Figtree, the face Rattle for Mac uses, is vendored at the extension root
 * (chrome-extension/public/fonts), which the popup, options and side panel reach
 * straight from CSS. Content scripts cannot: they render inside a closed shadow
 * root, and Chrome ignores `@font-face` rules declared inside one, so the face
 * has to be registered against the host document instead.
 *
 * Two deliberate choices here:
 *
 * - The family is namespaced rather than named 'Figtree'. We are adding a face
 *   to a page we do not own, and a page that defines its own Figtree must not
 *   end up matching ours (or ours theirs).
 * - Registration is lazy: pages that never mount our UI pay nothing.
 */

/**
 * `document.fonts.add` exists in every browser we target, but the workspace
 * compiles with `lib: ["DOM", "ESNext"]` and TypeScript only gives `FontFaceSet`
 * its Set members under `DOM.Iterable`. Narrow it structurally here rather than
 * widening the shared base tsconfig for one call site.
 */
type FontFaceSetWithAdd = FontFaceSet & { add: (font: FontFace) => void };

const BRAND_FONT_FAMILY = 'Rattle Figtree';

const BRAND_FONT_FILE = 'fonts/figtree-wght.ttf';

const BRAND_FONT_STACK = `'${BRAND_FONT_FAMILY}', Figtree, system-ui, -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif`;

let registered = false;

/**
 * Registers the brand font on the host document. Safe to call on every mount:
 * the work happens once, and a host page that blocks the face degrades to the
 * system stack in {@link BRAND_FONT_STACK} rather than throwing.
 */
const ensureBrandFont = (): void => {
  if (registered || typeof document === 'undefined' || typeof FontFace === 'undefined' || !document.fonts) {
    return;
  }

  registered = true;

  try {
    const source = `url(${chrome.runtime.getURL(BRAND_FONT_FILE)}) format('truetype')`;
    (document.fonts as FontFaceSetWithAdd).add(
      new FontFace(BRAND_FONT_FAMILY, source, { display: 'swap', style: 'normal', weight: '300 900' }),
    );
  } catch {
    // A hardened host page can refuse the face; the system stack still renders.
  }
};

export { BRAND_FONT_FAMILY, BRAND_FONT_FILE, BRAND_FONT_STACK, ensureBrandFont };
