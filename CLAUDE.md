# Rattle monorepo

Read `brain/home.md` first and follow its protocol: it is the single context source for this repo
(Mac app at the root, Chrome extension in `extension/`), including security rules and release flows.

Before any release or version bump (Mac `scripts/build.sh` VERSION or `extension/package.json`), run the
dependency check in `brain/rules/rule-dependencies.md`. Dependabot is off to save GitHub Actions minutes.

GitHub Actions does not run on pull requests. Before opening or pushing to any PR, run the local checks in
`brain/rules/rule-local-checks.md` and list them under Verification in the PR.
