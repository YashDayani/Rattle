---
type: fact
created: 2026-12-09
verified: 2026-12-09
status: active
summary: Extension ids: store macfbandfffgldjgfibcbnlpinagjggc (no manifest key), dev njfgkfbjjmofmcajbdkmkogdlanjjepo (key).
---
# The extension has two ids and the app trusts both

- **Store (prod):** `macfbandfffgldjgfibcbnlpinagjggc` -
  https://chromewebstore.google.com/detail/rattle/macfbandfffgldjgfibcbnlpinagjggc. Built by
  `pnpm zip:store` (`CLI_CEB_STORE=true`), which drops the manifest `key`; the store rejects uploads with one.
- **Dev (unpacked):** `njfgkfbjjmofmcajbdkmkogdlanjjepo`, pinned by the public `key` in
  `extension/chrome-extension/manifest.ts`; normal `pnpm build` keeps it.
- Both are in `Bridge.extensionIDs` (Bridge.swift), BridgeTests, ci.yml and docs/bridge-protocol.md.
- To make dev builds use the store id instead, replace the manifest `key` with the store item's public key
  (Developer Dashboard > Package > View public key).

## Related
- [[ref-bridge-native-messaging]] - allowed_origins uses these
- [[howto-release-the-extension]] - building the store zip
