# state

## Now
- Live: Mac v1.3.0 (GitHub release) and extension 0.6.0 (store, approved 2026-12-10). 0.6.1 (page pill hides while the Mac app dictates) is merged; uploaded and submitted for review by CI on 2026-12-10 (first automatic upload).
- Store id macfbandfffgldjgfibcbnlpinagjggc wired in Bridge.swift, CI and extension-release.yml.

## Next
- Call detection prompt is unverified with a real call; see [[ref-call-detection]]. Try a Zoom/Meet call and check the prompt appears after ~5 s.
- Store uploads from CI work (v1.1 API, all three CWS_* secrets; first used for 0.6.1 on 2026-12-10).
- Dependabot removed (Actions minutes); dependencies are checked locally before each release, see [[rule-dependencies]]. Open Dependabot PRs #25-#27 to close or fold into the next release.

## Blockers
- None.

## Recently learned
- CI runs per area (Mac job only for Mac paths, extension job only for extension/); releases start themselves after green CI on main when the version has no tag.
- extension-release.yml must build before `pnpm test`: the tests import workspace packages from their built output.
- Store uploads must not contain the manifest `key`; `pnpm zip:store` strips and checks it.
