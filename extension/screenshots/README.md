# Rattle store artwork

Everything here is generated. Nothing is hand-drawn, and no frame is a mockup of
the product — the UI in every screenshot is a real capture of the built
extension running in Chrome.

## Assets

| File | Size | Chrome Web Store slot |
| --- | --- | --- |
| `global-01-dictate.png` | 1280 × 800 | Global screenshot |
| `global-02-history.png` | 1280 × 800 | Global screenshot |
| `global-03-dictation.png` | 1280 × 800 | Global screenshot |
| `global-04-permissions.png` | 1280 × 800 | Global screenshot |
| `global-05-dark.png` | 1280 × 800 | Global screenshot |
| `small-promo-tile.png` | 440 × 280 | Small promo tile |
| `marquee-promo-tile.png` | 1400 × 560 | Marquee promo tile |

All seven are opaque RGB PNGs — the store rejects an alpha channel.

`app/` holds the raw 2x captures of the popup, side panel and settings tabs.
They are the source images for the composed artwork, and they are committed so
the layout can be re-composed without re-capturing.

## Regenerating

```bash
pnpm build
node scripts/capture-app-screenshots.mjs
node scripts/generate-store-screenshots.mjs
```

The first script loads `dist/` into a throwaway Chrome profile, seeds it with a
plausible local state, and photographs the real popup, side panel and settings
tabs in both themes. The second composes those captures onto the store canvases
using the extension's own tokens from `packages/ui/global.css` and its own
Space Grotesk files, so the listing and the product look like one thing.

Requires Chrome and `ffmpeg` (the alpha flatten) on the machine.

## Notes on what is shown

- The transcripts, the vocabulary list and the masked Groq key are seeded
  fixtures. The key is fictitious; a real credential never enters a capture
  profile.
- The dark screenshot is the genuine dark theme, captured by emulating
  `prefers-color-scheme: dark` — the popup and side panel follow the OS.
- Copy claims only what the extension does: history is stored locally, audio is
  transcribed by Groq.
