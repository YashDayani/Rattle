# state

## Now
- Released 2026-12-09: Mac v1.3.0 (GitHub release, latest) from PR #13; extension 0.6.0 zip given to the user to upload by hand (store review status unconfirmed).
- Store id macfbandfffgldjgfibcbnlpinagjggc wired in Bridge.swift, CI and extension-release.yml.

## Next
- Call detection prompt is unverified with a real call; see [[ref-call-detection]]. Try a Zoom/Meet call and check the prompt appears after ~5 s.
- Store uploads from CI: `chrome-web-store` environment has CWS_CLIENT_ID and CWS_CLIENT_SECRET; CWS_REFRESH_TOKEN still missing (OAuth Playground). A stray `chrome-web-stor` environment (typo) can be deleted.
- First CI upload will show whether the store's v1.1 API still works; if not, move the upload step to the newer API.
- Dependabot is grouped (one Actions PR, one npm minor/patch PR a week); review major bumps by hand.

## Blockers
- None.

## Recently learned
- extension-release.yml must build before `pnpm test`: the tests import workspace packages from their built output.
- Store uploads must not contain the manifest `key`; `pnpm zip:store` strips and checks it.
