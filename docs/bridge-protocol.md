# Rattle bridge: Chrome extension ↔ Rattle for Mac

The Rattle Chrome extension (`~/Desktop/Rattle`) talks to Rattle for Mac through Chrome **native messaging**.

## Transport

- Native host name: `com.rattle.bridge`.
- The Mac app writes the host manifest `com.rattle.bridge.json` into each installed Chromium browser's
  `NativeMessagingHosts` folder (Chrome, Chrome Beta/Canary, Chromium, Brave, Edge, Arc) at launch.
  `path` is the Rattle executable; `allowed_origins` lists the Chrome Web Store build
  `chrome-extension://macfbandfffgldjgfibcbnlpinagjggc/` and local unpacked builds
  `chrome-extension://njfgkfbjjmofmcajbdkmkogdlanjjepo/` (fixed by the public `key` in `extension/chrome-extension/manifest.ts`;
  `pnpm zip:store` drops that key because the store assigns the id). The host refuses to start for any other origin.
- That extension id comes from the `key` in the extension's manifest (unpacked/dev builds):
  `MIIBIjANBgkqhkiG9w0BAQEFAAOCAQ8AMIIBCgKCAQEAvgfmBjeSf+I+4oqlfKdxd5uNSF29xCXMxK0RHrxCS8Oh5sIUOgd1DfdS2U7dMeBKLPPeXFmP5qiZUQyRiqep2mMz6DKi6DAyqaVyjRE27l/a2+TN84JRzgnTSYpziirx6ZAMCp71coGA0N8/4KBb4zT7et49KawsGh8DaPPBy+sA//4aM7Z3W0FHMQZ+MtxuuOTdRIMKeckM2wfy119C42UB240jma0YuhLYA2V0mMSHQ0g0DBh6qkLz2GHd3hI8Wzk9pb1qKEJ6QAjR6zhtDK9fXbx5KxDtThXNBysJMr9qvDMhKnFlG5VSv4H/KDIH9l4hRqszqKoUkSfa37q8qwIDAQAB`
- Chrome starts `Rattle chrome-extension://<id>/`. In that mode Rattle is a thin relay: Chrome's frames
  (4-byte little-endian length + UTF-8 JSON) on stdin/stdout ↔ newline-delimited JSON on the Unix socket
  `~/Library/Application Support/Rattle/bridge.sock`, served by the running app. If the app isn't running,
  the relay launches it in the background and retries for up to 10 s.
- The extension needs the optional permission `nativeMessaging` (requested from the options page) and
  connects with `chrome.runtime.connectNative('com.rattle.bridge')`.

## Messages

Requests (extension → app): `{ "id": "<unique string>", "type": "<name>", ...fields }`
Replies: `{ "id": "<same>", "ok": true, "result": { ... } }` or `{ "id": "<same>", "ok": false, "error": "<human message>", "code": "<code>" }`
Events (app → extension, no id): `{ "event": "<name>", ...fields }`

Error codes: `bad_request`, `unknown_type`, `app_unavailable`, `not_recording`, `already_recording`, `no_ai` (no AI model set up), `failed`.

### Requests

| type | fields | result |
|---|---|---|
| `hello` | `extensionVersion: string` | `{ appVersion, dictation: "idle"\|"listening"\|"processing", meeting: MeetingState }` |
| `context` | `BrowserContext` (below) | `{ style: "email"\|"work"\|"personal"\|"other" }`, the Style the app will use for this site |
| `dictation.toggle` | `context?: BrowserContext` | `{ dictation: "idle"\|"listening"\|"processing" }` |
| `dictation.cancel` | – | `{}` |
| `meeting.start` | `platform: "meet"\|"zoom"\|"teams"\|"other", url: string, title?: string, participants?: string[]` | `MeetingState` |
| `meeting.update` | `title?: string, participants?: string[], speaking?: { name: string, at: number /* epoch ms */ }[]` | `{}` |
| `meeting.stop` | – | `{ id?: string }` |
| `meeting.status` | – | `MeetingState` |
| `note.create` | `text: string, title?: string, url?: string, pageTitle?: string` | `{ id, title }` |
| `page.summarize` | `url: string, title: string, text: string` (text ≤ 30000 chars) | `{ id, title }` (a new note) |
| `ask` | `question: string, page?: { url, title, text }` | `{ answer: string }` |
| `people.brief` | `names: string[]` | `{ people: { name, meetings: { id, title, date, snippet }[] }[], brief?: string }` |
| `followup.draft` | `meetingId?: string` (default: latest meeting) | `{ meetingId, subject, body }` |
| `prefs` | `offersMeetings: boolean` | `{}`. The extension offers to record calls in Meet, Zoom and Teams tabs; while any linked extension says so, the app's own prompt skips browsers |
| `dictionary.merge` | `words: string[]` (≤ 500, each ≤ 100 chars) | `{ added: number }`. Adds the extension's vocabulary to the dictionary as plain words, skipping ones already there. The extension sends each word once, ever, so a word deleted in the app stays deleted |
| `activity.list` | `limit?: number` (default 50, max 200) | `{ entries: ActivityEntry[] }`, newest first |
| `app.open` | `target: "dictation"\|"model"\|"style"\|"dictionary"` | `{}`. Brings the app forward on that page; the extension's settings link here while the app owns dictation |
| `history.push` | `records: HistorySyncRecord[]` (≤ 300), `deleted: { id, at }[]` | `{ accepted, deleted, rev }` |
| `history.pull` | `since: number` (a `rev`, 0 for everything), `limit?: number` (≤ 300) | `{ records: HistorySyncRecord[], deleted: { id, at }[], next: number, more: boolean, rev: number }` |

`BrowserContext`: `{ url: string, title: string, host: string, field?: { kind: "input"\|"textarea"\|"contenteditable", label?: string, before: string /* ≤1000 chars before the cursor */, after: string /* ≤300 chars after */ }, selection?: string /* ≤4000 */, favicon?: string /* data:image/png;base64 URL, 32px, ≤48000 chars; shown in the Flow Bar */ }`

`HistorySyncRecord`: `{ id, createdAt, updatedAt /* epoch ms */, rawText, finalText, durationMs, wordCount?, language: string|null, origin: string|null /* hostname only */, pinned, source: "chrome"|"mac", model?, app?, insertedOk? }`

`MeetingState`: `{ recording: boolean, id?: string, title?: string, startedAt?: number /* epoch ms */, participants?: string[] }`

`ActivityEntry`: `{ id: string, at: number /* epoch ms */, feature: "connection"|"dictation"|"meeting"|"note"|"summary"|"ask"|"brief"|"followup", title: string, detail?: string, site?: string, ok: boolean }`
What the app did for the browser, in words for the user, e.g. `{ feature: "dictation", title: "Dictated into mail.google.com", detail: "Email style · 42 words · used the page for context" }`.
The app keeps the last 200 in `bridge-activity.json`.

### Events

| event | fields | meaning |
|---|---|---|
| `context.request` | – | Dictation just started in the app. Reply with a `context` request for the focused tab if it is the active browser tab. |
| `dictation.state` | `dictation` | Dictation state changed. |
| `meeting.state` | `MeetingState` | A meeting started or stopped (from either side). |
| `activity` | `entry: ActivityEntry` | The app just did something for the browser. |
| `history.changed` | `rev` | The app's dictation history changed. Pull. |

## What the app does with it

- **Context:** a `context` less than 2 minutes old is used while a Chromium browser is frontmost. Its host picks the
  Style category (Gmail/Outlook → Email; Slack, Teams, Linear, Notion… → Work; WhatsApp/Messenger/Discord/Telegram web → Personal),
  the history shows the site, and the field text and page title go to the AI (auto-transform and Command Mode).
- **Meetings:** `meeting.start` starts the notetaker with the page's title and participants. `speaking` events name the
  "Others" lines: each 20 s chunk of call audio gets the name heard speaking most in that window.
- **Notes, ask, briefs, follow-ups** use the same data and AI settings as the app.
- **History sync:** one dictation history in both places. The app's `history.json` is the copy on disk; the extension
  keeps a copy in IndexedDB that works while the app is closed. Local changes are marked pending and pushed when the
  link is up (on connect, on `history.changed`, after each local change); then the extension pulls with a cursor on
  `rev`, a strictly increasing stamp the app sets on every add, edit and delete. Records match by `id` (the extension's
  ULID for Chrome dictation, the app's UUID for its own), so re-sending never duplicates. Deletes leave tombstones on
  both sides (`history-deleted.json` in the app) and always win; otherwise the later `updatedAt` wins. A pull whose
  `rev` is below the extension's cursor means the app's history was reset: the extension sends everything again.
  An app that answers `unknown_type` is older than sync: the extension stops asking until the next connect.
