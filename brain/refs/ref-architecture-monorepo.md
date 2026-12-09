---
type: ref
created: 2026-12-09
verified: 2026-12-09
status: active
summary: Repo layout: Swift Mac app at the root, pnpm/turbo MV3 Chrome extension in extension/, docs and CI shared.
group: Architecture
---
# The repo is one monorepo: Mac app at the root, Chrome extension in extension/

| Path | What |
|---|---|
| `Sources/Rattle/` | SwiftPM Mac app (SwiftUI + AppKit). `./scripts/build.sh` -> `build/Rattle.app`; `swift test`. |
| `Tests/RattleTests/` | XCTest suite (incl. Bridge, BridgeActivity, WebSource, Persistence). |
| `extension/` | Chrome MV3 extension, pnpm 10 + turbo + vite, Node from `extension/.nvmrc`. Run commands inside it. |
| `docs/bridge-protocol.md` | The app<->extension wire protocol (source of truth for message shapes). |
| `.github/workflows/` | `ci.yml` (both halves), `release.yml` (Mac app), `extension-release.yml` (store). |
| `brain/` | This knowledge base. |

Extension commands (from `extension/`): `pnpm install`, `pnpm build` (dev-id build with manifest key, load
`extension/dist` unpacked), `pnpm test`, `pnpm type-check`, `pnpm lint`, `pnpm zip:store` (store package).

The extension came from `~/Desktop/Rattle`, whose git remote was the boilerplate upstream, so its history was
not carried over. That folder still exists and is now stale; edit only `extension/`.

Logo: toolbar/store icons come from the app icon via `extension/scripts/make-icons.py` (16/32 drawn on the
pixel grid); in-page mark is `AppMark` (packages/ui), same five bars.

Data the extension creates shows in the app: dictations carry `HistoryItem.web` and notes `Note.source`
(`WebSource` in Store.swift), rendered by `WebSourceChip` (WebSourceViews.swift); Settings > Chrome summarises it.

## Related
- [[ref-bridge-native-messaging]] - how the two halves talk
- [[ref-ci-cd-releases]] - how each half is checked and shipped
