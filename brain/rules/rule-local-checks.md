---
type: rule
created: 2026-12-10
verified: 2026-12-10
status: active
summary: Run the full checks on this Mac before opening or updating any PR; CI no longer runs on pull requests.
---
# Check every PR on this Mac before opening it; GitHub Actions does not run on PRs

Owner's decision (2026-12-10): Actions minutes are limited, so `ci.yml` runs only on pushes to main (the release
workflows wait for it there) and by hand (`workflow_dispatch`). A PR gets no CI. Opening or pushing to a PR
without the checks below is not allowed.

Before `gh pr create` and before every push to an open PR, run what the change touches, on the branch alone
(export the tip with `git archive refs/heads/<branch> | tar -x -C <scratch dir>` when other branches are
applied in the workspace) and say in the PR's Verification section what ran and passed:
- Mac (Sources, Tests, scripts, Package.*, assets): `swift test` and `./scripts/build.sh`.
- Extension (`extension/`): `pnpm install --frozen-lockfile --ignore-scripts`, `pnpm build`, `pnpm test`,
  `pnpm type-check`, `pnpm lint`, `pnpm zip:store` (build before test: tests import built packages).
- Workflows (`.github/`): `ruby -ryaml -e 'YAML.load_file(ARGV[0])' <file>` for each changed workflow.
- Brain: `bash _meta/build-tree.sh && bash _meta/lint.sh`.
Something failing is fixed before the PR, never left for CI. Stacked PRs: check the top of the stack and each
lower branch tip.

To run CI on a branch anyway: `gh workflow run CI --ref <branch>` (uses minutes; only when asked).

## Related
- [[ref-ci-cd-releases]] - what CI runs on main
- [[rule-dependencies]] - the pre-release dependency check
