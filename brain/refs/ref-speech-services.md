---
type: ref
created: 2026-12-30
verified: 2026-12-30
status: active
summary: Hosted transcription services in the Mac app: request shapes, why Claude is missing, and what is untested live.
group: Architecture
---
# Hosted speech to text (Mac app)

Settings → Model has three engines: Local, Cloud (Groq) and AI service (`SpeechEngine.api`). All hosted ones go
through `CloudSpeech` in `Sources/Rattle/SpeechService.swift`: `request()` builds, `text(from:status:)` reads.
Meetings can pick one on their own: `meetingSpeechModel = "api:<service>/<model>"`.

- Claude is left out on purpose: the Messages API has no audio block and its OpenAI-style endpoint returns 400
  for audio (docs, 2026-12-30). Recheck the docs before adding it.
- Gemini Transcribe uses `/v1beta/interactions`, not generateContent. Google stores those by default, so we send
  `store: false`. Languages need a region (`hi-IN`). Other Gemini models get a transcribe-only instruction.
- OpenAI `gpt-transcribe` takes `languages[]` and `keywords[]`; one keyword with `<`, `>` or a line break fails the
  whole request. whisper-1 and gpt-4o-transcribe shut down 2027-02-26, so they are not listed.
- Mistral takes `context_bias` (repeated), not `prompt`. Its size limit was not found; we send 100 at most.
- A service with no key of its own uses the Settings → AI key, only when the host is exactly the same.
- Checked with a fake key: every address answers and rejects the key. Not tested with a real key.

## Related
- [[ref-linked-settings-ownership]] - linked Chrome dictation uses this choice too
- [[rule-security]] - keys stay on the Mac and are never logged
