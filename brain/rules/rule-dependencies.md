---
type: rule
created: 2026-12-10
verified: 2026-12-10
status: active
summary: Check dependencies locally before every release (no Dependabot): audit, outdated, action versions; fix in one batch.
---
# Check dependencies on this Mac before every release, not in GitHub Actions

Dependabot was removed (2026-12-10): its weekly PRs each ran CI and cost Actions minutes. The same check now runs
locally, only when it matters.

When: before any version bump (extension/package.json or VERSION in scripts/build.sh), and when the owner asks
to update dependencies. Not on every build or commit. The Mac app has
one Swift package, FluidAudio, pinned to an exact version in Package.swift.

1. Security (blocking), from `extension/`: `pnpm audit --prod`. High or critical -> fix before releasing
   (update the package, or a `pnpm.overrides` pin if the fix is only in a sub-dependency). Low or moderate:
   fix if the update is a patch/minor; else tell the owner and go on.
2. Outdated (batch, not blocking), from `extension/`: `pnpm -r outdated`. Take patch and minor updates in one
   commit "Update dependencies" with the release. Majors only for a security fix, a deprecation, or when asked;
   each on its own, with its changelog read.
3. GitHub Actions: if run logs warn about a deprecated runtime (e.g. "Node.js 20 is deprecated"), or about every
   few months, compare each `uses:` pin with `gh api repos/<owner>/<action>/releases/latest --jq .tag_name`.
   Update to the new full commit SHA with its `# vN` comment ([[rule-security]]). Read the release notes for
   upload-artifact, download-artifact and attest-build-provenance: the release workflows depend on them.
4. After any update: `pnpm install` (lockfile), then build, test, type-check, lint, `pnpm zip:store`; all green
   before the release PR.
5. Report in one line what was found and changed (or "dependencies: nothing to update").

Optional and free (no Actions minutes): GitHub "Dependabot alerts" in repo settings only notifies about
vulnerabilities; it opens no PRs. Off as of 2026-12-10 (owner's call).

## Related
- [[ref-ci-cd-releases]] - what CI and the release workflows run
- [[howto-release-the-extension]] - the release steps this check precedes
- [[rule-security]] - action pinning and install flags
