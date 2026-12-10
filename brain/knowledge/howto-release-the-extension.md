---
type: howto
created: 2026-12-09
verified: 2026-12-10
status: active
summary: Ship a Chrome extension release: bump version, wait for CI, run Extension release, approve upload.
---
# How to release the Chrome extension

0. Run the dependency check in [[rule-dependencies]].
1. Bump `version` in `extension/package.json` (numeric, higher than the store's current one): `cd extension && pnpm update-version X.Y.Z`.
2. Merge to `main`. CI runs only the jobs for what changed; when it passes, **Extension release starts by itself**
   because `extension-vX.Y.Z` has no tag yet. It builds, tags, uploads and submits for review.
3. Approve the `chrome-web-store` environment when GitHub asks (the only manual step).
4. Manual run still possible: Actions > Extension release > Run workflow, with `upload` / `publish` ticked or not.
5. Credentials: `chrome-web-store` environment holds CWS_CLIENT_ID, CWS_CLIENT_SECRET, CWS_REFRESH_TOKEN (Google
   OAuth client "Rattle releases", consent screen In production). A refresh token unused ~6 months must be renewed.

The Mac app works the same way: bump `VERSION` default in `scripts/build.sh`, merge, and Release runs on its own.

Local check before releasing: `cd extension && pnpm zip:store` (fails if the zip is unsafe).

## Related
- [[ref-ci-cd-releases]] - what the workflow does
- [[fact-extension-ids]] - which id the store build gets
