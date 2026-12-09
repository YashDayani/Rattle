---
type: gotcha
created: 2026-12-09
verified: 2026-12-09
status: active
summary: Local hooks block recursive deletes and plain git writes; move files to the scratchpad and use but.
---
# Local guard hooks block recursive deletes and git write commands

- `destructive-command-guard` blocks recursive `rm`, even when the text only appears inside a heredoc:
  move unwanted folders to the session scratchpad instead.
- `git-guard` blocks git writes (tag, commit, stash...) and also matches those words inside file text
  written through Bash. Write such files with the file tool; do git writes through GitButler `but`.

## Related
- (none yet)
