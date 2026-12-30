# state

## Now
- Released 2026-12-10: Mac v1.4.0 (GitHub release, signed and notarized) and extension 0.6.2 (uploaded and
  submitted for store review; store answered OK). 0.6.2 contains 0.6.1. Shipped in them: #29 security pins,
  #30 open tabs survive an extension update, #31 site icons in chips, #35 styles shaped with AI, #32 #36 #37
  linked-settings streamlining ([[ref-linked-settings-ownership]]), #39 dependency updates.

## Next
- Mac 1.5.0 to 1.5.3 (2026-12-31): [[ref-correction-learning]], [[ref-speech-services]] and [[ref-dictation-audio-retry]] (no real key tried yet).
- Watch the store review of 0.6.2.
- Untested in the running apps: the "Managed in Rattle for Mac" card, AI email layout with a live model, the
  update handover in a real Chrome update (0.6.1 -> 0.6.2 is the first chance), one prompt per browser call
  ([[ref-call-detection]] also unverified).
- Majors left out of the 0.6.2 dependency batch (27, e.g. @types/chrome 0.3, esbuild 0.28, wdio 9.33): take
  them on their own when needed ([[rule-dependencies]]). Raising extension/.nvmrc to Node >=22.23.4 lets the
  @wdio/logger override and the ~9.19 wdio ranges in tests/e2e go.

## Blockers
- None.

## Recently learned
- No CI on pull requests: check locally first, see [[rule-local-checks]]. CI runs per area on main only.
- GitHub closes a stacked PR when its base branch is deleted on merge: retarget the next PR to main before
  deleting. GitButler cannot push a stack whose PRs it can't update (its forge login lacks access): rename
  the branch, push without force (the guard hook blocks force pushes), open a new PR.
- `pnpm -r update` re-resolves the whole workspace, e2e included, and engine-strict then fails on packages that
  need a newer Node; a named update does not move direct dependencies. What worked: update with
  `--config.engine-strict=false`, hold back what needs newer Node, then prove it with a strict frozen install.
- `pnpm update-version` rewrote any line holding the old version (fixed in #39); still check its diff.
