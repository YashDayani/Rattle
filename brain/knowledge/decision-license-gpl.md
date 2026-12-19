---
type: decision
created: 2026-12-19
verified: 2026-12-19
status: active
summary: Rattle (app and extension) moved from PolyForm Noncommercial to GPL-3.0; extension boilerplate notice stays MIT.
---
# Rattle is open source under GPL-3.0, not PolyForm Noncommercial

Owner asked (2026-12-19) for an open-source license. GPL-3.0 was picked because it allows commercial use but
requires distributors of changed versions to publish their source. ArchiveX moved to GPL-3.0 at the same time.

- Keep `extension/LICENSE`: it is the upstream boilerplate's MIT notice.
- New dependencies and copied code must be GPL-3.0 compatible.
- Versions released before the change stay under PolyForm.
- Rustyard does not list Rattle or ArchiveX: it takes Rust apps only.

## Related
- [[ref-architecture-monorepo]] - where the extension came from
