/**
 * The site's icon for Rattle for Mac's Flow Bar, read from Chrome's own favicon
 * cache (the `favicon` permission's `/_favicon/` endpoint). Nothing is fetched
 * from the site itself, so it needs no website access and sends no cookies.
 */

/** Pixels: the Flow Bar draws it at 16pt, so 32px covers Retina screens. */
const FAVICON_SIZE = 32;
/** Bytes. A 32px PNG is a few KB; anything bigger is not a favicon. The app's own cap is 48,000 characters. */
const MAX_FAVICON_BYTES = 24_000;
const LOOKUP_TIMEOUT_MS = 400;
const CACHE_LIMIT = 50;

type FaviconDeps = {
  fetch: typeof fetch;
  getURL: (path: string) => string;
};

const defaultDeps = (): FaviconDeps => ({
  fetch: (...args) => fetch(...args),
  getURL: path => chrome.runtime.getURL(path),
});

const toBase64 = (bytes: Uint8Array): string => {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(binary);
};

const sameBytes = (a: Uint8Array, b: Uint8Array): boolean => a.length === b.length && a.every((v, i) => v === b[i]);

class FaviconCache {
  #cache = new Map<string, string | null>();
  /** Chrome's grey globe, which it returns for sites without an icon: those get no icon at all. */
  #placeholder: Promise<Uint8Array | null> | undefined;

  constructor(private readonly deps: FaviconDeps = defaultDeps()) {}

  /** A `data:image/png;base64,…` URL for the page's icon, or undefined (no icon, not cached yet, too slow). */
  async dataUrl(pageUrl: string): Promise<string | undefined> {
    let origin: string;
    try {
      const url = new URL(pageUrl);
      if (url.protocol !== 'https:' && url.protocol !== 'http:') return undefined;
      origin = url.origin;
    } catch {
      return undefined;
    }
    if (this.#cache.has(origin)) return this.#cache.get(origin) ?? undefined;

    const timeout = new Promise<undefined>(resolve => setTimeout(() => resolve(undefined), LOOKUP_TIMEOUT_MS));
    const found = await Promise.race([this.#lookup(pageUrl).catch(() => null), timeout]);
    if (found === undefined) return undefined; // timed out: try again next time
    if (this.#cache.size >= CACHE_LIMIT) this.#cache.delete(this.#cache.keys().next().value!);
    this.#cache.set(origin, found);
    return found ?? undefined;
  }

  async #bytes(pageUrl: string): Promise<Uint8Array | null> {
    const src = `${this.deps.getURL('/_favicon/')}?pageUrl=${encodeURIComponent(pageUrl)}&size=${FAVICON_SIZE}`;
    const response = await this.deps.fetch(src);
    if (!response.ok) return null;
    const bytes = new Uint8Array(await response.arrayBuffer());
    return bytes.length > 0 && bytes.length <= MAX_FAVICON_BYTES ? bytes : null;
  }

  async #lookup(pageUrl: string): Promise<string | null> {
    this.#placeholder ??= this.#bytes('https://rattle-no-favicon.invalid/').catch(() => null);
    const [bytes, placeholder] = await Promise.all([this.#bytes(pageUrl), this.#placeholder]);
    if (!bytes || (placeholder && sameBytes(bytes, placeholder))) return null;
    return `data:image/png;base64,${toBase64(bytes)}`;
  }
}

export { FaviconCache, FAVICON_SIZE, MAX_FAVICON_BYTES };
export type { FaviconDeps };
