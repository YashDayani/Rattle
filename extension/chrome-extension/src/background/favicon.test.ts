import { FaviconCache, MAX_FAVICON_BYTES } from './favicon.js';
import { describe, expect, it, vi } from 'vitest';

const PLACEHOLDER = new Uint8Array([1, 2, 3]);
const ICON = new Uint8Array([137, 80, 78, 71]);

const respond = (bytes: Uint8Array | null) =>
  ({ ok: bytes !== null, arrayBuffer: async () => (bytes ?? new Uint8Array()).buffer }) as Response;

const setup = (icons: Record<string, Uint8Array | null>) => {
  const fetch = vi.fn(async (input: string | URL | Request) => {
    const pageUrl = new URL(String(input)).searchParams.get('pageUrl') ?? '';
    if (pageUrl.includes('rattle-no-favicon.invalid')) return respond(PLACEHOLDER);
    return respond(icons[new URL(pageUrl).origin] ?? PLACEHOLDER);
  });
  const cache = new FaviconCache({
    fetch: fetch as typeof globalThis.fetch,
    getURL: path => `chrome-extension://id${path}`,
  });
  return { cache, fetch };
};

describe('FaviconCache', () => {
  it('reads the icon from Chrome’s favicon cache as a PNG data URL', async () => {
    const { cache, fetch } = setup({ 'https://mail.google.com': ICON });

    expect(await cache.dataUrl('https://mail.google.com/mail/u/0/#inbox')).toBe('data:image/png;base64,iVBORw==');
    expect(fetch.mock.calls.map(([input]) => String(input))).toContain(
      'chrome-extension://id/_favicon/?pageUrl=https%3A%2F%2Fmail.google.com%2Fmail%2Fu%2F0%2F%23inbox&size=32',
    );
  });

  it('gives no icon for Chrome’s placeholder globe', async () => {
    const { cache } = setup({});
    expect(await cache.dataUrl('https://example.com/')).toBeUndefined();
  });

  it('refuses oversized images and non-web pages', async () => {
    const { cache, fetch } = setup({ 'https://big.example': new Uint8Array(MAX_FAVICON_BYTES + 1) });
    expect(await cache.dataUrl('https://big.example/')).toBeUndefined();
    expect(await cache.dataUrl('chrome://settings')).toBeUndefined();
    expect(await cache.dataUrl('not a url')).toBeUndefined();
    expect(fetch.mock.calls.some(([input]) => String(input).includes('chrome%3A'))).toBe(false);
  });

  it('looks each site up once', async () => {
    const { cache, fetch } = setup({ 'https://mail.google.com': ICON });
    await cache.dataUrl('https://mail.google.com/a');
    const calls = fetch.mock.calls.length;
    expect(await cache.dataUrl('https://mail.google.com/b')).toBe('data:image/png;base64,iVBORw==');
    expect(fetch.mock.calls.length).toBe(calls);
  });
});
