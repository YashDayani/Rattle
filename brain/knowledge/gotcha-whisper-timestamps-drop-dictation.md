---
type: gotcha
created: 2026-12-30
verified: 2026-12-30
status: active
summary: Whisper timestamps plus the dictionary prompt can turn a 20-30s dictation into "," or ".com,"; off up to 30s.
---
# With timestamps on, Whisper can answer the dictionary prompt and drop the whole dictation

- The dictionary goes to whisper-server as a comma-separated prompt. On 14-30s audio with pauses, small.en
  sometimes continued that list ("," or ".com,"), wrote an end timestamp, and whisper.cpp 1.9.5 took it as
  "single timestamp ending - skip entire chunk". Sign in history: `raw` with no leading space. 15 cases since
  2026-10-13; it also put stray ", " or ". " at the start of good dictations.
- Fix: `WhisperServer.fields` (Sources/Rattle/Transcriber.swift) sends `no_timestamps=true` up to 30s.
  Synthetic speech with pauses and noise: 5 of 66 collapsed before, 0 of 66 after.
- Real use, first 16 dictations after the fix: none lost, but one (20.8s) still began ", ui, tat, ...", so the prompt
  can still leak into the start.
- Keep timestamps past 30s: they pick where the next window starts. Off, word recall on 39-56s audio fell
  from 97% to 82%.
- Rewording the prompt ("Glossary: ...", ending in a full stop) did not cure it.
- Not covered: Groq gets the same prompt (untested), and 1-3s clips can still loop or come out as nonsense.

## Related
- [[ref-correction-learning]] - learned words make the dictionary prompt longer
