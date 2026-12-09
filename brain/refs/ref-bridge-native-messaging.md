---
type: ref
created: 2026-12-09
verified: 2026-12-09
status: active
summary: Chrome native messaging host + Unix socket relay between the extension and the running app; ids, limits, checks.
group: Architecture
---
# The bridge: Chrome native messaging relayed to the app over a Unix socket

- Chrome starts `Rattle chrome-extension://<id>/` as native host `com.rattle.bridge` (manifest written by
  `BridgeInstaller` in `Sources/Rattle/Bridge.swift`, `allowed_origins` = `Bridge.extensionIDs`).
- `main.swift` runs `NativeHost` only if `Bridge.isAllowedOrigin(arg)`; any other origin exits 1.
- NativeHost relays Chrome's 4-byte-LE length frames <-> newline JSON on
  `~/Library/Application Support/Rattle/bridge.sock`, served by `BridgeServer`; `BridgeRouter` does the work.
- Size cap: `NativeFraming.maxMessage` = 8 MiB both ways. Oversized frames are dropped; a socket client
  that exceeds it is disconnected.
- Extension side: `extension/chrome-extension/src/background/mac-link.ts`. `nativeMessaging` is an
  optional permission; website access is optional host permission (popup `SiteAccessCard` asks for it).
- Without website access `tab.url` is null, so no page context is sent; the badge (● / …) still shows.
- Site icon: the extension reads Chrome's favicon cache (`favicon` permission, `/_favicon/`, 32px PNG, no
  network) in `background/favicon.ts` and sends it as `context.favicon`; the app decodes raster data URLs only
  (`BrowserContext.icon(fromDataURL:)`, <=48,000 chars) and the Flow Bar shows it while dictating into the page.
- Message shapes: `docs/bridge-protocol.md`.

## Related
- [[fact-extension-ids]] - the two ids the host accepts
- [[rule-security]] - limits and origin checks must stay
