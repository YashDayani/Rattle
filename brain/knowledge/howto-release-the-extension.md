---
type: howto
created: 2026-12-09
verified: 2026-12-09
status: active
summary: Ship a Chrome extension release: bump version, wait for CI, run Extension release, approve upload.
---
# How to release the Chrome extension

1. Bump `version` in `extension/package.json` (numeric, higher than the store's current one).
2. Merge to `main`; wait for CI to go green on that commit.
3. Actions > **Extension release** > Run workflow. Tick `upload` to send it to the store, and `publish`
   to also submit for review (otherwise it lands as a draft).
4. Approve the `chrome-web-store` environment when GitHub asks.
5. No store credentials yet? Download the `rattle-chrome-<version>` artifact and upload the zip in the
   Developer Dashboard. Verify it first: `gh attestation verify <zip> --repo YashDayani/Rattle`.

Local check before releasing: `cd extension && pnpm zip:store` (fails if the zip is unsafe).

## Related
- [[ref-ci-cd-releases]] - what the workflow does
- [[fact-extension-ids]] - which id the store build gets
