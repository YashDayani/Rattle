---
type: ref
created: 2026-12-09
verified: 2026-12-09
status: active
summary: CI for both halves, Mac release (v* tags, GitHub Release), extension store release (extension-v* tags, no Release).
group: Delivery
---
# CI checks both halves; the app and the extension release separately

**ci.yml** (push to main, PRs; `contents: read`): job *Mac app* (macOS: swift test, universal build,
codesign verify, system-libs-only, both extension ids present in Bridge.swift, release scripts parse) and
job *Chrome extension* (ubuntu, in `extension/`: install `--frozen-lockfile --ignore-scripts`, build, test,
type-check, lint, `pnpm zip:store`, `pnpm audit --prod` report-only).

**release.yml** (Mac): manual dispatch with a version -> tag `vX.Y.Z`, test, sign/notarize, sign update
(`UPDATE_SIGNING_KEY`), attest, GitHub Release. The updater and install.sh read *latest release*.
`release_notes.py` only diffs against `v[0-9]*` tags.

**extension-release.yml** (Chrome): manual dispatch. Reads `extension/package.json` version, refuses an
existing `extension-vX` tag or a commit whose CI did not pass, runs `pnpm zip:store`, attests, uploads the zip
as an artifact (90 days), pushes tag `extension-vX`. Optional `upload` job in environment `chrome-web-store`
(required reviewer; secrets CWS_CLIENT_ID / CWS_CLIENT_SECRET / CWS_REFRESH_TOKEN) PUTs to the Chrome Web
Store API for item macfbandfffgldjgfibcbnlpinagjggc; `publish` input submits for review, else draft.
It never creates a GitHub Release (would hijack the Mac updater's "latest").

**dependabot.yml**: weekly github-actions and `/extension` npm updates, no auto-merge.

## Related
- [[rule-security]] - workflow hardening rules
- [[howto-release-the-extension]] - step by step
- [[fact-extension-ids]] - the store item id
