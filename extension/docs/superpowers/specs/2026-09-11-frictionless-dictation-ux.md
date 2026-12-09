# Frictionless dictation UX

## Goal

Make dictation usable from an already-open web page without requiring a page
reload, and make the controls visible, direct, and honest about their state.

## User journey

1. A permitted HTTP(S) page immediately receives the content runtime and a
   compact floating Blurt control after an extension reload or site-permission
   grant.
2. The user can focus a supported editable element, press the browser shortcut,
   or press the floating control. The extension captures the focused target
   before recording begins.
3. The control keeps its focus in the page, toggles recording, displays the
   current phase, and makes the configured shortcut discoverable.
4. Dictated text replaces the selected range or inserts at the caret in native
   fields, while preserving the existing contenteditable and clipboard
   fallbacks.
5. A failed setup or transcription stays visibly failed long enough to be read;
   it must never be relabelled as a successful history save.

## Constraints

- Work on normal HTTP(S) pages only and never inject into Chrome-internal pages.
- Use idempotent page bootstraps because registered scripts and imperative
  injection can overlap.
- Preserve the active iframe target; reports from unfocused frames must not
  overwrite it.
- Keep the existing monochrome visual language, keyboard accessibility, and
  reduced-motion support.
- Keep all audio capture and network work in the existing offscreen/background
  architecture.

## Non-goals

- Circumventing closed shadow DOM or a site's own permission restrictions.
- Replacing the existing popup, options, or history surfaces.
- Introducing a new backend or persistent permissions beyond the current
  optional website access model.
