---
type: ref
created: 2026-12-09
verified: 2026-12-09
status: active
summary: Two-way dictation history sync app <-> extension: pending queue, rev cursor, id match, tombstones, LWW.
group: Architecture
---
# History syncs both ways; ids prevent duplicates and tombstones stop resurrection

- One history in both places. Mac: `history.json` + `history-deleted.json` (tombstones), logic in
  `Sources/Rattle/HistorySync.swift`, stamping in `AppStore.historyDidChange` (`Store.swift`).
  Extension: IndexedDB `rattle-history` v2 (`transcripts`, `tombstones`, `meta`), engine in
  `extension/packages/history/lib/sync.ts`, wired in `chrome-extension/src/background/index.ts`.
- Offline: extension marks local adds/pins/deletes `pending`; pushed when the link is up (connect,
  `history.changed` event, each local change). `markPushed` clears pending only if `updatedAt` is unchanged.
- Pull cursor is the app's `rev` (strictly increasing, ms-based), not a clock: records pushed with old
  timestamps by another browser are still picked up. Pages never split equal stamps (old records share seconds).
- Match key: `syncKey` = extension ULID (`syncID`) or the app's UUID. Deletes always win; else newer `updatedAt`.
- Any removal from `store.history` (Hub trash, Settings > Delete all) becomes a tombstone and deletes in Chrome.
- Pull `rev` below the cursor = app history reset: extension resends everything (`markAllPending`).
- Only hostnames cross to the extension (`origin`); full URLs stay in the app.

## Related
- [[ref-bridge-native-messaging]] - transport and limits
- [[rule-security]] - message caps and origin checks
