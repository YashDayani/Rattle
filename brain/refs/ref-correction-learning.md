---
type: ref
created: 2026-12-26
verified: 2026-12-26
status: active
summary: Mac learns dictionary entries from words the user corrects after a dictation; reads the field via Accessibility.
group: Architecture
---
# Rattle learns the dictionary from words the user corrects after dictating

Level 1 of "self-improving dictation" (owner's ask, 2026-12-26). The speech model never changes; the dictionary grows.

- `Sources/Rattle/FixWatcher.swift`: 0.7 s after `TextInserter.insert`, reads the focused field's `AXValue` and caret,
  finds the typed text, then polls every 1.5 s for up to 90 s. Ends when focus leaves, the field is cleared or sent,
  time runs out, or the next dictation starts (`DictationController.start`). Skips password fields, fields over
  20,000 UTF-16 units, and apps that expose no `AXValue`.
- `Sources/Rattle/CorrectionLearner.swift` (pure, tested in `CorrectionLearnerTests`): `FixFinder` word-diffs the
  field before and after, keeps changes of 1-3 words inside what Rattle typed that are spelled at least half the same
  (so rewording is ignored). `Learning.apply` then:
  - first time: an unusual word the user typed (not an everyday word by `NSSpellChecker`) is added as a plain word;
  - second time the same fix is made: it becomes a replacement, unless the heard side is a single everyday word
    ("cloud" must stay usable).
- Data: counts in `learned-fixes.json` (`AppStore.seenFixes`, cap 500); entries carry `DictionaryEntry.learned`, shown
  as a "Learned" tag on the Dictionary page. The field's text is never saved. Setting: `Settings.learnFromFixes` (on).
- Not learned from: Command Mode, translation, onboarding practice.
- Unverified in the running app (2026-12-26): which apps expose their field (Chrome and Electron often don't).
- Not built: level 2 (frequent words as model hints; Parakeet gets no vocabulary today, `Transcriber.swift`) and
  level 3 (saving audio and training an adapter on the user's voice).

## Related
- [[ref-architecture-monorepo]] - where the Mac app sits
