# Chrome Web Store: Privacy practices tab

Answers for the Privacy practices tab in the developer dashboard, in the order the form asks for them. Paste
each block into its field; every one is under the 1,000-character limit. Keep them in step with
[PRIVACY.md](../../PRIVACY.md) and [manifest.ts](../../chrome-extension/manifest.ts): a mismatch between the
listing, the policy and the code is a policy violation.

## Single purpose description

```text
Rattle lets people dictate into text fields on web pages. When the user starts dictation (with the keyboard shortcut, the toolbar popup or the on-page microphone button), Rattle records their voice, transcribes it with Groq's speech-to-text API using the user's own API key, and inserts the text where they were typing. Everything else in the extension supports that one purpose: settings for the speech model, language, vocabulary and optional punctuation clean-up, and a local history of past dictation that the user can search, re-insert or delete.
```

## Permission justifications

### storage

```text
Stores the user's settings (speech model, language hint, custom vocabulary, clean-up and insertion options, shortcut mode and theme) and the Groq API key they enter, in chrome.storage.local on their device. The key authenticates transcription requests to Groq, and the settings control how dictation behaves. None of this is sent to the developer.
```

### offscreen

```text
Service workers cannot capture audio, so when the user starts dictation Rattle creates an offscreen document with the USER_MEDIA reason. It records microphone audio with getUserMedia and MediaRecorder, uploads the recording to Groq's speech-to-text API, and reports the live input level for the on-screen recording indicator. The document is closed shortly after dictation ends.
```

### scripting

```text
After the user grants website access in Rattle's settings, Rattle uses chrome.scripting.registerContentScripts to run its bundled content scripts on web pages, and chrome.scripting.executeScript to add them to tabs that were already open. The scripts find the text field the user is typing in, insert the dictated text there, show the floating microphone button, and detect the release of the hold-to-talk shortcut. Only files packaged with the extension are injected, never code strings.
```

### activeTab

```text
When the user starts dictation with the keyboard shortcut or from the toolbar popup, Rattle reads the current tab's URL to check that it is a regular web page and that website access has been granted for it. It then starts dictation, or tells the user what they need to enable. activeTab is used in place of the broader "tabs" permission.
```

### sidePanel

```text
Rattle's dictation history opens in Chrome's side panel, so the user can search, copy, pin, re-insert or delete past transcripts while staying on the page they are writing in.
```

### contextMenus

```text
Adds two items to the right-click menu: "Save selection to Rattle", which saves the highlighted text as a note in the user's Rattle library, and "Summarize this page into a Rattle note". They only do something when the user clicks one. The extension does not read or change any other menu.
```

### favicon

```text
Shows the current site's icon next to dictations in Rattle's interface (the history list and the Flow Bar in the linked Rattle for Mac app), so users can see where they dictated. The icon comes from Chrome's local favicon cache through the _favicon endpoint. Nothing is fetched from the website, no cookies are sent, and no website access is needed.
```

### nativeMessaging

```text
Connects the extension to Rattle for Mac, the user's own desktop app, through its native messaging host (com.rattle.bridge), when the user chooses to link the two. Once linked, dictation, meeting recording, notes and history sync go through the app on the same computer, over a local connection; nothing passes through a server. This is an optional permission: Chrome only asks for it when the user clicks "Link" and approves it, and the extension works fully without it.
```

### Host permission

```text
https://api.groq.com/* is Rattle's only network destination. Recordings are sent to Groq's speech-to-text API, and longer transcripts optionally to Groq's language model for punctuation clean-up, authenticated with the user's own API key.

http://*/* and https://*/* are optional host permissions and are not granted at install. Rattle requests them only when the user clicks "Enable websites" in its settings. They let Rattle's content scripts run where the user dictates: to find the focused text field and insert the dictated text, show the floating microphone button, and detect the release of the hold-to-talk shortcut. Dictation has to work on whichever site the user is writing in, so access can't be limited to a fixed list. The scripts don't read, collect or transmit page content.
```

The dashboard warns that host permissions may mean an in-depth review. That's expected with access to all sites
and needs no action.

## Are you using remote code?

**No, I am not using Remote code.** Every script ships in the package, and the extension pages load only their
own local files. Nothing runs code from strings (no `eval` or `new Function`), and content scripts are injected
from packaged files only. Groq's replies are handled as plain text. There's no justification to write.

## Data usage

This part is shown publicly on the store listing. Chrome's user data FAQ says data that is only processed or
stored on the device must be disclosed too.

| Category | Tick | Why |
| --- | --- | --- |
| Personally identifiable information | No | Not handled. |
| Health information | No | Not handled. |
| Financial and payment information | No | Not handled. |
| Authentication information | **Yes** | The user's Groq API key: stored locally and sent only to Groq. |
| Personal communications | **Yes** | Dictated speech and its text are often the content of emails and messages. Sent to Groq; transcripts stored locally. |
| Location | No | Not collected. |
| Web history | **Yes** | Each saved transcript records the site's hostname and the time. Stored locally only. This is the cautious choice. |
| User activity | No | Hold-to-talk only checks for the shortcut's release, and nothing is logged. |
| Website content | No | The content script notes only the type of the focused field, and never reads page content. |

Tick all three certifications. Groq processing requests to deliver the single purpose is an approved use.

- I do not sell or transfer user data to third parties, apart from the approved use cases
- I do not use or transfer user data for purposes that are unrelated to my item's single purpose
- I do not use or transfer user data to determine creditworthiness or for lending purposes

## Privacy policy URL

Host [PRIVACY.md](../../PRIVACY.md) at a public URL, such as a public GitHub repo or gist, GitHub Pages, or the
product site, and paste the link here. Replace `[contact email]` in the policy first.
