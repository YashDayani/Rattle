---
type: index
created: 2026-12-09
verified: 2026-12-09
status: active
summary: Brain entry point for rattle-brain. Layout, read/recall/write protocol, note template.
---
# brain: rattle-brain

> Human (non-technical)? Start at [[start-here]], not here. Agent? Follow the protocol below.

This brain is the single context source for the Rattle monorepo: the Mac app (Swift, repo root) and the
Chrome extension (`extension/`). Store only what is durable and non-obvious; no secrets (store pointers:
a GitHub secret name, a file path that stays out of git). The filename is the index; `summary:` is the map line.

## Layout (tree: home -> map -> note; notes cross-link via ## Related)
- rules/       binding conventions - rule-*.md (cap 200)
- refs/        how things work: architecture, bridge, ids, CI - ref-*.md (cap 1000)
- knowledge/   things learned while working - decision-* gotcha-* howto-* fact-* (cap 60)
- map-*.md     AUTO-GENERATED table of contents per category; never hand-edit.
- state.md     where was I (overwrite-only, <=30 lines)
- preferences.md  how the owner wants work done
- archive/     superseded notes, off the recall path. _meta/ holds the tooling.

## READ (session start)
1. Read this file, even when the first request is a slash command or skill.
2. Read state.md and preferences.md. Leftover "- capture:" bullets -> turn into real notes or carry forward.
3. Then load ONLY what the task touches (use the maps).

## RECALL (mid-task: max 2 hops, or 1 grep)
- Read a branch map (map-<category>.md); follow the wikilink.
- Or grep filenames (they state the point), triage by `summary:`, read the winner.
- Follow a note's ## Related instead of a fresh search.
- About to RELY on a note whose verified: is >90 days old? Re-confirm it in reality first, then bump verified:.
- Note contradicts reality? Fix it in place now. Never write a second note for the same thing.
- Recalled note is status: superseded? Follow its superseded-by: instead.

## WRITE (the moment you learn something durable)
Triggers: a decision + why; a surprise that cost real time; a reusable procedure; a stable fact; the system changed.
1. A convention or the system changed? Edit the matching note in place, bump verified:.
2. Dedup first (one grep on the strongest noun); near-match -> edit it, never a near-duplicate.
3. Else write one note from _meta/templates/note.md: <category>/<type>-<slug>.md. Slug: 2-5 kebab words, noun first.
4. Supersede: write the replacement with supersedes:, mv the old file to archive/, set status: superseded + superseded-by:.
5. Session end: overwrite state.md (Now / Next / Blockers / Recently learned).
6. Finish: run `bash _meta/build-tree.sh && bash _meta/lint.sh` and get it clean before you stop.

## Lifecycle
- verified: bumps ONLY on observing the fact true in reality this session.
- Note at its body cap: delete what is no longer true first; still full? Split by narrowing scope.

## Types (this brain)
- rule: a convention every change must follow (security, git, release).
- ref: how a part of the system works, current truth.
- decision: a choice made and why.
- gotcha: a surprise that cost time.
- howto: a reusable procedure.
- fact: a stable fact (an id, a path, a limit).

## Template
See _meta/templates/note.md. Every note: frontmatter (type/created/verified/status/summary) + a title stating the point + a ## Related section.
