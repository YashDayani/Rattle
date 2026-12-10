# state

## Now
- Live: Mac v1.3.0 (GitHub release) and extension 0.6.0 (store); 0.6.1 submitted for store review by CI on 2026-12-10.
- Merged to main 2026-12-10, not yet released: #29 security pins, #30 open tabs survive an extension update,
  #31 site icons in chips, #35 styles shaped with AI, #32 #36 #37 linked-settings streamlining
  ([[ref-linked-settings-ownership]]). Needs Mac 1.4.0 + extension 0.6.2 to ship.

## Next
- Release: run [[rule-dependencies]] first (64 outdated npm packages; the closed Dependabot PRs #25-#27 were
  actions 4->7/8 and 59 npm bumps), then bump VERSION in scripts/build.sh and extension/package.json.
- Untested in the running apps: the "Managed in Rattle for Mac" card, AI email layout with a live model, the
  update handover in a real Chrome update, one prompt per browser call ([[ref-call-detection]] also unverified).

## Blockers
- None.

## Recently learned
- No CI on pull requests: check locally first, see [[rule-local-checks]]. CI runs per area on main only.
- GitHub closes a stacked PR when its base branch is deleted on merge: retarget the next PR to main before
  deleting. GitButler cannot push a stack whose PRs it can't update (its forge login lacks access): rename
  the branch, push without force (the guard hook blocks force pushes), open a new PR.
- extension-release.yml must build before `pnpm test`: the tests import workspace packages from their built output.
