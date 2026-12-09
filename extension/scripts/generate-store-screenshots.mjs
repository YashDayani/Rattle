/**
 * Composes the Chrome Web Store artwork from real captures of the extension.
 *
 * The UI in every frame is a genuine screenshot taken by
 * capture-app-screenshots.mjs — nothing here redraws the product. This script
 * only supplies the surrounding canvas, and it does so with the extension's own
 * design tokens (packages/ui/global.css) and its own typeface, so the listing
 * and the product read as one thing.
 *
 *   node scripts/capture-app-screenshots.mjs
 *   node scripts/generate-store-screenshots.mjs
 */
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Browser, sleep } from './lib/cdp-pipe.mjs';

const ROOT = process.cwd();
const APP = join(ROOT, 'screenshots', 'app');
const OUT = join(ROOT, 'screenshots');

const dataUri = (path, mime) => `data:${mime};base64,${readFileSync(path).toString('base64')}`;
const shot = name => dataUri(join(APP, `${name}.png`), 'image/png');
const FONT = dataUri(
  join(ROOT, 'chrome-extension', 'public', 'fonts', 'space-grotesk-latin-wght-normal.woff2'),
  'font/woff2',
);

/** The popup's own mic, lifted from packages/ui MicGlyph so the mark matches. */
const MIC = `<svg viewBox="0 0 24 24" fill="none">
  <rect height="11" rx="4" stroke="currentColor" stroke-width="1.75" width="8" x="8" y="2.5"/>
  <path d="M5.5 11.25a6.5 6.5 0 0 0 13 0M12 17.75v3.75M8.75 21.5h6.5" stroke="currentColor" stroke-width="1.75"/>
</svg>`;

const escape = value => value.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
/** A headline breaks where the copy reads best, so "|" marks a deliberate line. */
const headline = value => value.split('|').map(escape).join('<br/>');
const meta = items => `<ul class="meta">${items.map(item => `<li>${escape(item)}</li>`).join('')}</ul>`;
const brand = () => `<div class="brand"><span class="mark">${MIC}</span><span class="wordmark">Rattle</span></div>`;

/** Copy column shared by the split and stacked layouts. */
const copy = ({ title, sub, items }) => `<div class="copy">
  ${brand()}
  <h1>${headline(title)}</h1>
  <p class="sub">${escape(sub)}</p>
  <div class="rule"></div>
  ${meta(items)}
</div>`;

/** Screenshot beside the copy, for the narrow popup and side-panel surfaces. */
const split = ({ id, theme, width, height, image, frameWidth, frameHeight, ...text }) => `
<section class="canvas split ${theme}" id="${id}" style="width:${width}px;height:${height}px">
  ${copy(text)}
  <div class="stage">
    <div class="frame" style="width:${frameWidth}px;height:${frameHeight}px">
      <img alt="" src="${image}" style="width:${frameWidth}px"/>
    </div>
  </div>
</section>`;

/** Screenshot under the copy, bleeding off the bottom edge, for wide surfaces. */
const stacked = ({ id, theme, width, height, image, frameWidth, frameHeight, crop = 0, ...text }) => `
<section class="canvas stacked ${theme}" id="${id}" style="width:${width}px;height:${height}px">
  ${copy(text)}
  <div class="stage">
    <div class="frame" style="width:${frameWidth}px;height:${frameHeight}px">
      <img alt="" src="${image}" style="width:${frameWidth}px;margin-top:${-Math.round((crop * frameWidth) / 906)}px"/>
    </div>
  </div>
</section>`;

const GLOBALS = [
  split({
    id: 'global-01-dictate',
    theme: 'light',
    width: 1280,
    height: 800,
    image: shot('popup'),
    frameWidth: 400,
    frameHeight: 534,
    title: 'Speak.|Rattle types.',
    sub: 'Press the shortcut, say the sentence, and the words land in the field you were already working in.',
    items: ['One shortcut', 'Any text field', 'Speed or accuracy'],
  }),
  split({
    id: 'global-02-history',
    theme: 'light',
    width: 1280,
    height: 800,
    image: shot('side-panel'),
    frameWidth: 400,
    frameHeight: 644,
    title: 'Every dictation,|kept close.',
    sub: 'Search what you have said, copy it again, or drop it back into the page — without leaving the tab.',
    items: ['Search', 'Re-insert', 'Pin what matters'],
  }),
  stacked({
    id: 'global-03-dictation',
    theme: 'light',
    width: 1280,
    height: 800,
    image: shot('options-dictation'),
    frameWidth: 1112,
    frameHeight: 470,
    crop: 170,
    title: 'Tuned to the way you talk.',
    sub: 'Choose speed or accuracy, hint the language, and teach it the names it keeps getting wrong.',
    items: ['Whisper large v3', 'Custom vocabulary', 'Optional cleanup'],
  }),
  stacked({
    id: 'global-04-permissions',
    theme: 'light',
    width: 1280,
    height: 800,
    image: shot('options-permissions'),
    frameWidth: 1112,
    frameHeight: 470,
    crop: 170,
    title: 'Two permissions.|Both yours to give.',
    sub: 'Microphone and website access are explicit, one-time extension prompts — never a request from a page.',
    items: ['No browsing history', 'Hostnames only', 'Revoke any time'],
  }),
  split({
    id: 'global-05-dark',
    theme: 'dark',
    width: 1280,
    height: 800,
    image: shot('popup-dark'),
    frameWidth: 400,
    frameHeight: 534,
    title: 'Dark when|you are.',
    sub: 'Rattle follows the system theme — true black, the same hairline layout, nothing to configure.',
    items: ['Light', 'Dark', 'Follows system'],
  }),
];

const SMALL_PROMO = `
<section class="canvas promo-small dark" id="small-promo-tile" style="width:440px;height:280px">
  <div class="copy">
    ${brand()}
    <h1>Speak. It types.</h1>
    <p class="sub">Voice dictation for any text field in Chrome.</p>
    <div class="rule"></div>
    <ul class="meta"><li>History stays in your browser</li></ul>
  </div>
  <span class="dial">${MIC}</span>
</section>`;

const MARQUEE_PROMO = `
<section class="canvas promo-marquee dark" id="marquee-promo-tile" style="width:1400px;height:560px">
  <div class="copy">
    ${brand()}
    <h1>Speak.<br/>It types.</h1>
    <p class="sub">Rattle turns speech into clean text in whatever field you are already using, and keeps the history in your browser.</p>
    <div class="rule"></div>
    ${meta(['Groq Whisper', 'Local history', 'Light and dark'])}
  </div>
  <div class="stage">
    <div class="frame frame--back"><img alt="" src="${shot('side-panel-dark')}" style="width:360px"/></div>
    <div class="frame frame--front"><img alt="" src="${shot('popup-dark')}" style="width:340px"/></div>
  </div>
</section>`;

const CSS = `
@font-face {
  font-family: 'Space Grotesk Variable';
  font-style: normal;
  font-weight: 300 700;
  src: url('${FONT}') format('woff2-variations');
}

/* Straight from packages/ui/global.css: the artwork and the product share one palette. */
:root {
  --ink-900: #000000;
  --ink-500: #666666;
  --ink-300: #8f8f8f;
  --ink-200: #d4d4d4;
  --ink-100: #eaeaea;
  --paper: #ffffff;
  --paper-sunk: #fafafa;
}

.dark {
  --ink-900: #ffffff;
  --ink-500: #a1a1a1;
  --ink-300: #8f8f8f;
  --ink-200: #444444;
  --ink-100: #2e2e2e;
  --paper: #000000;
  --paper-sunk: #0a0a0a;
}

* { box-sizing: border-box; }

body {
  margin: 0;
  background: #d9d9d9;
  font-family: 'Space Grotesk Variable', sans-serif;
  font-synthesis: none;
  -webkit-font-smoothing: antialiased;
  text-rendering: optimizeLegibility;
}

.canvas {
  position: relative;
  overflow: hidden;
  background: var(--paper);
  color: var(--ink-900);
}

.brand { display: flex; align-items: center; gap: 11px; }
.mark {
  display: grid;
  place-items: center;
  width: 30px;
  height: 30px;
  border-radius: 9px;
  background: var(--ink-900);
  color: var(--paper);
}
.mark svg { width: 18px; height: 18px; }
.wordmark { font-size: 19px; font-weight: 700; letter-spacing: -0.02em; }

h1 {
  margin: 0;
  font-size: 50px;
  font-weight: 700;
  line-height: 1.04;
  letter-spacing: -0.035em;
}
.sub {
  margin: 18px 0 0;
  color: var(--ink-500);
  font-size: 17px;
  font-weight: 400;
  line-height: 1.55;
}
.rule { height: 1px; background: var(--ink-100); }
.meta {
  display: flex;
  flex-wrap: wrap;
  gap: 9px 13px;
  margin: 0;
  padding: 0;
  list-style: none;
  color: var(--ink-300);
  font-size: 10.5px;
  font-weight: 650;
  letter-spacing: 0.1em;
  text-transform: uppercase;
}
.meta li + li { display: flex; align-items: center; gap: 13px; }
.meta li + li::before { color: var(--ink-200); content: '\\2022'; }

.frame {
  overflow: hidden;
  border: 1px solid var(--ink-100);
  border-radius: 10px;
  background: var(--paper);
  box-shadow: 0 30px 70px rgb(0 0 0 / 0.13), 0 4px 12px rgb(0 0 0 / 0.05);
}
.frame img { display: block; }
.dark .frame { box-shadow: 0 30px 70px rgb(0 0 0 / 0.55); }

/* Copy beside the screenshot. */
.split { display: grid; grid-template-columns: 560px 1fr; }
.split .copy {
  display: flex;
  flex-direction: column;
  justify-content: center;
  padding: 0 66px;
}
.split .copy h1 { margin-top: 42px; max-width: 415px; }
.split .sub { max-width: 400px; }
.split .rule { margin: 36px 0 20px; }
.split .stage {
  display: grid;
  place-items: center;
  border-left: 1px solid var(--ink-100);
  background: var(--paper-sunk);
}

/* Copy above a screenshot that runs off the bottom edge. */
.stacked .copy { padding: 68px 0 0 84px; }
.stacked .copy h1 { margin-top: 38px; font-size: 46px; max-width: 640px; }
.stacked .sub { max-width: 620px; font-size: 16.5px; }
.stacked .rule { margin: 30px 84px 18px 0; }
.stacked .stage { display: grid; justify-items: start; margin-top: 34px; padding-left: 84px; }
.stacked .frame { border-bottom: 0; border-radius: 12px 12px 0 0; }

.promo-small .copy { position: relative; z-index: 1; display: flex; flex-direction: column; height: 100%; width: 300px; padding: 30px 0 30px 32px; }
.promo-small h1 { margin-top: 26px; font-size: 27px; }
.promo-small .sub { margin-top: 9px; font-size: 12px; max-width: 230px; line-height: 1.4; }
.promo-small .rule { margin: auto 0 12px; }
.promo-small .meta { font-size: 8.5px; }
/* The popup's record control, enlarged and cropped by the tile edge. */
.dial {
  position: absolute;
  top: 50%;
  right: -74px;
  display: grid;
  place-items: center;
  width: 212px;
  height: 212px;
  border: 2px solid var(--ink-100);
  border-radius: 50%;
  color: var(--ink-200);
  transform: translateY(-50%);
}
.dial svg { width: 62px; height: 62px; margin-right: 62px; }

.promo-marquee { display: grid; grid-template-columns: 690px 1fr; }
.promo-marquee .copy {
  display: flex;
  flex-direction: column;
  justify-content: center;
  padding: 0 80px;
}
.promo-marquee h1 { margin-top: 44px; font-size: 72px; letter-spacing: -0.04em; }
.promo-marquee .sub { margin-top: 22px; max-width: 430px; font-size: 17px; }
.promo-marquee .rule { margin: 34px 0 20px; max-width: 430px; }
.promo-marquee .stage { position: relative; }
.promo-marquee .frame--back { position: absolute; top: 62px; left: 372px; }
.promo-marquee .frame--front { position: absolute; top: 148px; left: 0; }
`;

const HTML = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"/><style>${CSS}</style></head>
<body>${[...GLOBALS, SMALL_PROMO, MARQUEE_PROMO].join('\n')}</body></html>`;

const ASSETS = [
  'global-01-dictate',
  'global-02-history',
  'global-03-dictation',
  'global-04-permissions',
  'global-05-dark',
  'small-promo-tile',
  'marquee-promo-tile',
];

mkdirSync(OUT, { recursive: true });
const page = join(tmpdir(), `rattle-store-${Date.now()}.html`);
writeFileSync(page, HTML);

const browser = await Browser.launch({ headless: true });
try {
  const tab = await browser.page('about:blank');
  await tab.send('Page.enable');
  await tab.send('Runtime.enable');
  await tab.send('Emulation.setDeviceMetricsOverride', {
    width: 1440,
    height: 900,
    deviceScaleFactor: 1,
    mobile: false,
  });
  await tab.send('Page.navigate', { url: `file://${page}` });
  await sleep(2500);
  await tab.evaluate('document.fonts.ready.then(() => "ready")');
  await sleep(600);

  for (const id of ASSETS) {
    const box = await tab.evaluate(`(() => {
      const node = document.getElementById('${id}');
      const rect = node.getBoundingClientRect();
      return { x: rect.x + scrollX, y: rect.y + scrollY, width: rect.width, height: rect.height };
    })()`);

    const capture = await tab.send('Page.captureScreenshot', {
      format: 'png',
      captureBeyondViewport: true,
      clip: { ...box, scale: 1 },
    });

    const file = join(OUT, `${id}.png`);
    writeFileSync(file, Buffer.from(capture.data, 'base64'));
    // The store rejects PNGs that carry an alpha channel, so every asset is
    // flattened to opaque RGB before it leaves this script.
    const flattened = file.replace(/\.png$/, '.rgb.png');
    execFileSync('ffmpeg', ['-y', '-i', file, '-vf', 'format=rgb24', '-pix_fmt', 'rgb24', flattened], {
      stdio: 'ignore',
    });
    execFileSync('mv', [flattened, file]);
    console.log(`wrote screenshots/${id}.png (${box.width}x${box.height})`);
  }
} finally {
  browser.kill();
  rmSync(page, { force: true });
}
