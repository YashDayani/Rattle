---
type: ref
created: 2026-12-09
verified: 2026-12-09
status: active
summary: Mac offers to record a call when another app holds the mic for 5s; Core Audio process list, no permission needed.
group: Architecture
---
# A call is "another app has held the mic for 5 seconds"

- `Sources/Rattle/MeetingDetector.swift`. Polls every 2 s: `kAudioHardwarePropertyProcessObjectList`, keeps processes with
  `kAudioProcessPropertyIsRunningInput == 1` (macOS 14.2+; the package targets 14.4). Reading this needs no mic or TCC
  permission: Rattle never opens the mic to detect.
- Ignored: Rattle's own pid/bundle, Siri / dictation / corespeech system listeners. Helper bundle ids
  (`com.google.Chrome.helper…`) map to the owning app for the name, so browser calls read "Google Chrome".
- `MeetingDetector.Rules` (pure, tested): offer after `settle` = 5 s of continuous use; never while Rattle dictates or
  records; the X silences it until the mic is released, then the next call is offered again.
- UI: `MeetingPromptView` in a non-activating panel at the top right ("Record this call?", Record, X). Record calls
  `NotetakerController.shared.start()`. Setting: `notetakerOfferWhenMicInUse` (Settings > Meetings), default on.
- Not detected: a call that only plays audio with the mic muted from the start (no input process).

## Related

- [[ref-bridge-native-messaging]]
