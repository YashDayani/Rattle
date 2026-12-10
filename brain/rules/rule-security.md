---
type: rule
created: 2026-12-09
verified: 2026-12-09
status: active
summary: Security rules: no secrets in git, pinned least-privilege workflows, no pull_request_target, bridge limits stay.
---
# Security rules for every change

Secrets and keys
- Never commit `.env*` (except `extension/.example.env`), `*.pem`, `*.crx`, `*.p12`, or the extension's
  private key `ext.der`. The manifest `key` is the *public* key and is fine to commit.
- Never read or print `.env` files. Real credentials live in GitHub secrets / environments only.
- Placeholder keys in code must not look real to scanners (build them at runtime, see capture-app-screenshots.mjs).
- `extension/scripts/check-store-build.mjs` fails the store build on a manifest key, HMR scripts, .env/pem
  files, Groq-key-shaped strings or private keys in `dist/`.

Workflows
- Never use `pull_request_target`; PR runs get no secrets and a read-only token.
- Default `permissions: contents: read`; grant more per job only (release jobs: contents/id-token/attestations).
- Pin every third-party action by full commit SHA with a `# vN` comment; bump them per [[rule-dependencies]].
- `persist-credentials: false` on checkouts that do not push.
- Install with `--frozen-lockfile --ignore-scripts`; no dependency cache in release builds.
- Never put `${{ github.event.* }}` user-controlled text straight into `run:`; pass via `env:`.
- Store uploads only through the `chrome-web-store` environment with a required reviewer.

Bridge
- Keep the origin allowlist check in main.swift and the 8 MiB frame / line caps in Bridge.swift.
- Add a new extension id to `Bridge.extensionIDs` *and* the test and CI grep, never a wildcard.

## Related
- [[ref-ci-cd-releases]] - where these rules are applied
- [[ref-bridge-native-messaging]] - the bridge limits
