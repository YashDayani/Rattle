# state

## Now
- Monorepo move done (2026-12-09): extension copied from ~/Desktop/Rattle into extension/ (no .git, .env, dist, node_modules).
- Store id macfbandfffgldjgfibcbnlpinagjggc wired in Bridge.swift, CI and extension-release.yml.

## Next
- Call detection prompt + popup redesign built, unverified with a real call; see [[ref-call-detection]]. Try a Zoom/Meet call and check the prompt appears after ~5 s.
- Cross-promo banners (Mac Home + extension Settings/side panel) built and tested, uncommitted with history sync; see [[ref-cross-promo]]. Try live: fresh profile -> banner, link -> gone for good.
- History sync built (2026-12-09), uncommitted: needs a manual check with the real app + unpacked extension.
- Commit the move (user decides; GitButler `but`).
- Set up the `chrome-web-store` environment (required reviewer + CWS_* secrets) to enable store uploads.
- Bump extension/package.json version before the first store release (store has seen 0.5.0?).

## Blockers
- None.

## Recently learned
- Store uploads must not contain the manifest `key`; `pnpm zip:store` strips and checks it.
