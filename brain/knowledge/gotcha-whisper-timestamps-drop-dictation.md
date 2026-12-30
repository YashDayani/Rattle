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
- That was not enough (1.5.0): a recording that starts mid-word could still come back as just "and", and first words
  were garbled (", kaniy put" = "Can you put"). `Transcriber.prompt` now ends the list with a full stop: 0 of 120 lost
  vs 8 of 120, first words right 94-96% vs 89-91%, dictionary terms unchanged (9 of 10; 3 of 10 with no prompt).
- `TextProcessor` also drops a leading ", " or ".com, " when `raw` has no space before it.
- Keep timestamps past 30s: they pick where the next window starts. Off, word recall on 39-56s audio fell
  from 97% to 82%.
- Neither half works alone: with timestamps on, a prompt ending in a full stop still gave stray or lost starts.
- Not covered: Groq gets the same prompt (untested), and 1-3s clips can still loop or come out as nonsense.

## Related
- [[ref-correction-learning]] - learned words make the dictionary prompt longer
