---
type: ref
created: 2026-12-30
verified: 2026-12-30
status: active
summary: Saved dictation audio and "transcribe again" in the Mac app: where files live, what deletes them, traps.
group: Architecture
---
# Saved dictation audio and retry (Mac app)

`Sources/Rattle/DictationAudio.swift`. One AAC file per dictation: `Dictations/<history id>.m4a` in the data folder.

- `Settings.dictationAudio` is off by default. Off never deletes by itself, because an unreadable settings file
  falls back to Off; choosing Off in Settings asks, then deletes.
- Age comes from the file's modification date. Old files go at launch, hourly and after each save.
- Removing a history record removes its audio (`AppStore.historyDidChange`). Audio without a record is left alone, so
  a damaged history file can't wipe recordings.
- Not saved: Command Mode (its selection is gone) and onboarding practice. A translated dictation comes back from a
  retry in the language that was spoken.
- A retry sets `updatedAt`, so linked Chrome takes the new text. Undo lasts until Rattle quits.
- `HistoryItem.speech` records the model used; it is not synced.
- Tests must not call the local model path: `WhisperServer.ensure` kills any server on port 18765, including the
  one the installed app is using.

## Related
- [[ref-speech-services]] - the hosted models a retry can use
- [[ref-history-sync]] - how edited text reaches Chrome
