# Figtree and EB Garamond (vendored)

The same faces Rattle for Mac bundles (`FreeFlow/Fonts`), copied verbatim as
variable TTFs so the extension and the app render identically:

- `figtree-wght.ttf`, `figtree-italic-wght.ttf`: Figtree, weight axis `300..900`.
  Every piece of UI text.
- `eb-garamond-wght.ttf`, `eb-garamond-italic-wght.ttf`: EB Garamond, weight axis
  `400..800`. Large serif titles on extension pages (the italic is for the
  Rattle for Mac banner's headline); never loaded into web pages.

Vendored rather than pulled from Google Fonts at runtime because:

- the content-script UI renders inside pages whose own CSP governs font loading,
  so a `fonts.gstatic.com` request fails on any site with a strict `font-src`;
- extension pages (popup, options, side panel) are short-lived, and a network
  round trip on open would flash fallback text every time;
- no request leaves the browser, so dictation usage is not observable by a CDN.

`chrome-extension/public/` is copied to the extension root, so these resolve as
`/fonts/<file>.ttf` from extension pages and via `chrome.runtime.getURL()` from
content scripts (`ensureBrandFont`). Only Figtree is web-accessible.

Licensed under the SIL Open Font License 1.1: see `LICENSE-figtree.txt` and
`LICENSE-eb-garamond.txt`. TTF is served as-is because no woff2 converter is part
of the toolchain; convert with `woff2_compress` if one is added.
