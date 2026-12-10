---
type: ref
created: 2026-12-10
verified: 2026-12-10
status: active
summary: When the extension is linked, the Mac app owns text settings and browser call prompts; styles shape text with AI.
group: Architecture
---
# Linked: the Mac app owns how text sounds and reads; the extension owns the browser

Decided 2026-12-10 (owner). "Linked" = `macOwnsDictation()` in `extension/packages/shared/lib/mac-ui.ts`:
mac.enabled + mac.useMacApp + bridge connected. Then Chrome dictation is done by the app with the app's settings.

Mac app owns (extension hides its copies, Dictation pane says "Managed in Rattle for Mac" and opens the app
via bridge `app.open` target dictation|model|style|dictionary): speech model, language, cleanup, styles/tones,
dictionary, snippets, insertion. The Groq key is set aside while linked.
Extension owns: in-page shortcuts, the page pill, theme, website access, the in-tab meeting offer.
Unlinked, the extension's own settings apply as before.

Styles: `StyleCategory` (email/work/personal/other) picks a Tone (capitals + final full stop only, TextProcessor)
and, with an AI model set up (`Settings.aiConfigured`: llmModel or llmKey set) and `styleWithAI` on, an AI guide
(`StyleCategory.aiGuide`): one AI call, joined to auto-transform's context if one is set, else
`Transforms.style` (10 s, plain text on failure). Snippets never reshaped; tone reapplied after AI. Other has
no guide. The extension's Groq cleanup gets the same guide per site: `extension/packages/shared/lib/style.ts`
mirrors `StyleCategory.forHost` (BridgeRouter.swift) and the guide wording; keep both in step.

Meeting prompts: extension sends `prefs {offersMeetings}` (offer on + website access) on link and on sync; while
any linked extension says yes, `MeetingDetector` skips Chromium browsers (`skipped(owner:)`). Native apps and
Safari stay the app's.

Vocabulary: on link the extension sends unsent words via `dictionary.merge`; it remembers sent words in
`chrome.storage.local` `rattle.vocabularySentToMac`, so words deleted in the app never return.

## Related
- [[ref-bridge-native-messaging]] - the link itself
- [[ref-call-detection]] - the Mac meeting prompt
