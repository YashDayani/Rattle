---
type: ref
created: 2026-12-09
verified: 2026-12-09
status: active
summary: Cross-promotion banners: app promotes the extension, extension promotes the app; hidden for good once linked or closed.
group: Architecture
---
# Each side promotes the other until the first link, then never again

- Mac: `ChromePromoBanner` at the top of Home (`Sources/Rattle/ChromePromo.swift`), a slim row on warm paper with
  peach/sky/rose glows (`Theme.promo*`, mirrored as `--promo-*` tokens in the extension). States: `install` (no extension found) -> Chrome Web Store; `connect` (found, never linked)
  -> Settings > Chrome. Detection scans every Chromium browser root in `BridgeInstaller.browserRoots`, profiles
  `Default` / `Profile N`, for `Extensions/<storeID>` or either extension id inside `Preferences` / `Secure Preferences`
  (unpacked dev builds only appear there).
- Mac flags (UserDefaults): `promo.chrome.linkedOnce` set in `BridgeServer.markLinked`; `promo.chrome.dismissed` from the X.
- Extension: `MacPromoBanner` (`packages/ui/lib/components/MacPromoBanner.tsx`, CSS `.r-promo*` in `global.css`
  mirrors the Mac hero) at the top of every Settings tab except Rattle for Mac, and atop the side panel History tab.
  State from `macPromoState` in `packages/shared/lib/mac-promo.ts`: `hostMissing` -> download (GitHub releases),
  otherwise -> Link (also covers "can't tell yet" before nativeMessaging is granted).
- Extension flags: `chrome.storage.local` `rattle.macPromo {linkedOnce, dismissed}`; `linkedOnce` set by
  `MacLink` when the link comes up; `useMacPromo` follows `storage.onChanged` so every open page hides at once.
- Why "linked once" and not "linked now": a later disconnect (app quit, Chrome restart) must not bring the ad back.

## Related

- [[ref-bridge-native-messaging]]
- [[ref-history-sync]]
