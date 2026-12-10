---
type: ref
created: 2026-12-09
verified: 2026-12-10
status: active
summary: Per-area CI; Mac and extension releases start themselves on a new version after green CI on main.
group: Delivery
---
# CI checks both halves; the app and the extension release separately

**ci.yml** (push to main and manual only, never on PRs: see [[rule-local-checks]]; `contents: read`): job *What changed* (ubuntu) diffs against the base and gates
the rest: *Mac app* runs only for Sources/ Tests/ scripts/ assets Package.* install.sh .github/scripts/ ci.yml
release.yml; *Chrome extension* only for extension/ ci.yml extension-release.yml. Skipped = passed. Job *Mac app* (macOS: swift test, universal build,
codesign verify, system-libs-only, both extension ids present in Bridge.swift, release scripts parse) and
job *Chrome extension* (ubuntu, in `extension/`: install `--frozen-lockfile --ignore-scripts`, build, test,
type-check, lint, `pnpm zip:store`, `pnpm audit --prod` report-only).

**release.yml** (Mac): runs on `workflow_run` after CI passes on a push to main; job *Is there a new version*
reads the default VERSION in scripts/build.sh and stops unless `v<version>` is untagged. Also manual dispatch
with a version. Then: tag `vX.Y.Z`, test, sign/notarize, sign update
(`UPDATE_SIGNING_KEY`), attest, GitHub Release. The updater and install.sh read *latest release*.
`release_notes.py` only diffs against `v[0-9]*` tags and lists only commits touching the app (Sources, assets,
Package.*, install.sh), so extension/CI work stays out of the update sheet.

**extension-release.yml** (Chrome): same `workflow_run` trigger, keyed on extension/package.json and
`extension-v<version>`; an automatic run always uploads and submits for review. Also manual dispatch. Reads `extension/package.json` version, refuses an
existing `extension-vX` tag or a commit whose CI did not pass, runs `pnpm zip:store`, attests, uploads the zip
as an artifact (90 days), pushes tag `extension-vX`. Optional `upload` job in environment `chrome-web-store`
(required reviewer; secrets CWS_CLIENT_ID / CWS_CLIENT_SECRET / CWS_REFRESH_TOKEN) PUTs to the Chrome Web
Store API for item macfbandfffgldjgfibcbnlpinagjggc; `publish` input submits for review, else draft.
It never creates a GitHub Release (would hijack the Mac updater's "latest").

No Dependabot: removed 2026-12-10 to save Actions minutes. Dependencies are checked locally before each
release instead, see [[rule-dependencies]].

## Related
- [[rule-local-checks]] - PRs are checked on the Mac instead
- [[rule-dependencies]] - the pre-release dependency check
- [[rule-security]] - workflow hardening rules
- [[howto-release-the-extension]] - step by step
- [[fact-extension-ids]] - the store item id
