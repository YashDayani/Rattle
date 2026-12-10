/**
 * Composes the Chrome Web Store artwork from real captures of the extension.
 *
 * The UI in every frame is a genuine screenshot taken by
 * capture-app-screenshots.mjs — nothing here redraws the product. This script
 * only supplies the surrounding canvas, with the extension's own palette
 * (packages/shared/lib/design/tokens.ts) and typefaces (Figtree, EB Garamond),
 * so the listing and the product read as one thing.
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
const PUBLIC = join(ROOT, 'chrome-extension', 'public');

const dataUri = (path, mime) => `data:${mime};base64,${readFileSync(path).toString('base64')}`;
const font = file => dataUri(join(PUBLIC, 'fonts', file), 'font/ttf');
const shot = name => dataUri(join(APP, `${name}.png`), 'image/png');
const MARK = dataUri(join(PUBLIC, 'icon-128.png'), 'image/png');

const escape = value => value.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
/** "|" breaks a headline where it reads best; *words* are set in italic, as in the app's banners. */
const headline = value =>
  value
    .split('|')
    .map(line => escape(line).replace(/\*(.+?)\*/g, '<em>$1</em>'))
    .join('<br/>');
const meta = items => `<ul class="meta">${items.map(item => `<li>${escape(item)}</li>`).join('')}</ul>`;
const brand = () => `<div class="brand"><img alt="" class="mark" src="${MARK}"/><span class="wordmark">Rattle</span></div>`;

const copy = ({ title, sub, items }) => `<div class="copy">
  ${brand()}
  <h1>${headline(title)}</h1>
  <p class="sub">${escape(sub)}</p>
  ${items ? `<div class="rule"></div>${meta(items)}` : ''}
</div>`;

/**
 * One capture, cropped to a region and scaled. Captures are 2x, so `css` is the
 * page's own CSS width; `region` is in those CSS pixels.
 */
const frame = ({ name, css, region, scale, className = '' }) => {
  const { x = 0, y = 0, w = css, h } = region;
  return `<div class="frame ${className}" style="width:${Math.round(w * scale)}px;height:${Math.round(h * scale)}px">
    <img alt="" src="${shot(name)}" style="width:${Math.round(css * scale)}px;margin-left:${-Math.round(x * scale)}px;margin-top:${-Math.round(y * scale)}px"/>
  </div>`;
};

const glow = () => `<div class="glow"><i class="g1"></i><i class="g2"></i><i class="g3"></i></div>`;

/** Copy on the left, the product on a lit stage on the right. */
const split = ({ id, theme, shots, ...text }) => `
<section class="canvas split ${theme}" id="${id}" style="width:1280px;height:800px">
  ${copy(text)}
  <div class="stage">${glow()}${shots.map(frame).join('')}</div>
</section>`;

const GLOBALS = [
  split({
    id: 'global-01-dictate',
    theme: 'light',
    shots: [{ name: 'popup-not-linked', css: 360, region: { h: 459 }, scale: 1.18 }],
    title: 'Speak.|*Rattle types.*',
    sub: 'Press the shortcut, say it, and the words land in the field you are already in: Gmail, Docs, Slack, anywhere.',
    items: ['Any text field', 'One shortcut', 'Speed or accuracy'],
  }),
  split({
    id: 'global-02-history',
    theme: 'light',
    shots: [{ name: 'side-panel', css: 400, region: { h: 700 }, scale: 0.98 }],
    title: 'Every dictation,|*kept close.*',
    sub: 'Search what you said, copy it again or pin it. History syncs with Rattle for Mac once they are linked.',
    items: ['Search', 'Pin', 'Syncs with the Mac app'],
  }),
  split({
    id: 'global-03-meetings',
    theme: 'light',
    shots: [{ name: 'side-panel-meeting', css: 400, region: { h: 350 }, scale: 1.3 }],
    title: 'Calls, with|*names attached.*',
    sub: 'Record Google Meet, Zoom and Teams calls in Rattle for Mac. Chrome knows who is speaking, so the transcript does too.',
    items: ['Speaker names', 'Briefs', 'Follow-up emails'],
  }),
  split({
    id: 'global-04-mac',
    theme: 'light',
    shots: [{ name: 'options-mac', css: 1100, region: { x: 244, y: 20, w: 856, h: 668 }, scale: 0.8 }],
    title: 'Better with|*Rattle for Mac.*',
    sub: 'Link the app once. Dictation runs through it with the page as context, and meetings, notes and Ask come along.',
    items: ['Private link on your Mac', 'No server in between'],
  }),
  split({
    id: 'global-05-activity',
    theme: 'dark',
    shots: [{ name: 'side-panel-activity-dark', css: 400, region: { h: 700 }, scale: 0.98 }],
    title: 'See what|*Rattle did.*',
    sub: 'Every dictation, recording and saved page, in Chrome and in the app, with where it happened.',
    items: ['Chrome and Mac', 'Light and dark'],
  }),
];

const SMALL_PROMO = `
<section class="canvas promo-small light" id="small-promo-tile" style="width:440px;height:280px">
  ${glow()}
  <div class="copy">
    ${brand()}
    <h1>Speak.<br/><em>It types.</em></h1>
    <p class="sub">Voice dictation for any text field in Chrome.</p>
  </div>
</section>`;

const MARQUEE_PROMO = `
<section class="canvas promo-marquee light" id="marquee-promo-tile" style="width:1400px;height:560px">
  ${copy({
    title: 'Speak.|*It types.*',
    sub: 'Dictate into any field in Chrome. Link Rattle for Mac for meetings with names, notes and answers from your library.',
  })}
  <div class="stage">
    ${glow()}
    ${frame({ name: 'side-panel', css: 400, region: { h: 520 }, scale: 0.9, className: 'frame--back' })}
    ${frame({ name: 'popup-not-linked', css: 360, region: { h: 459 }, scale: 0.92, className: 'frame--front' })}
  </div>
</section>`;

const CSS = `
@font-face { font-family: 'Figtree'; font-weight: 300 900; src: url('${font('figtree-wght.ttf')}') format('truetype'); }
@font-face { font-family: 'EB Garamond'; font-weight: 400 800; src: url('${font('eb-garamond-wght.ttf')}') format('truetype'); }
@font-face { font-family: 'EB Garamond'; font-style: italic; font-weight: 400 800; src: url('${font('eb-garamond-italic-wght.ttf')}') format('truetype'); }

/* From packages/shared/lib/design/tokens.ts: the artwork and the product share one palette. */
.light {
  --window: #f5f4f0; --page: #fcfcfb; --ink: #1a1a1a; --muted: #71716e; --line: #e4e1d8;
  --warm: #f7bf8f; --cool: #b9d2f2; --rose: #f4c2bb; --glow: 0.75;
}
.dark {
  --window: #202020; --page: #1a1a1a; --ink: #e9e8e1; --muted: #9d9c98; --line: #30302f;
  --warm: #94521f; --cool: #2b4c78; --rose: #5e3431; --glow: 0.55;
}

* { box-sizing: border-box; }
body {
  margin: 0;
  background: #d9d9d9;
  font-family: 'Figtree', sans-serif;
  font-synthesis: none;
  -webkit-font-smoothing: antialiased;
  text-rendering: optimizeLegibility;
}
.canvas { position: relative; overflow: hidden; background: var(--window); color: var(--ink); margin-bottom: 40px; }

.brand { display: flex; align-items: center; gap: 12px; }
.mark { width: 34px; height: 34px; }
.wordmark { font-size: 21px; font-weight: 650; letter-spacing: -0.01em; }

h1 { margin: 0; font-family: 'EB Garamond', serif; font-weight: 500; font-size: 66px; line-height: 1.02; letter-spacing: -0.02em; }
h1 em { font-style: italic; font-weight: 500; }
.sub { margin: 22px 0 0; color: var(--muted); font-size: 18px; line-height: 1.55; }
.rule { height: 1px; background: var(--line); margin: 34px 0 18px; }
.meta { display: flex; flex-wrap: wrap; gap: 8px; margin: 0; padding: 0; list-style: none; }
.meta li {
  padding: 6px 12px;
  border: 1px solid var(--line);
  border-radius: 999px;
  background: var(--page);
  color: var(--ink);
  font-size: 13px;
  font-weight: 550;
}

.frame {
  position: relative;
  z-index: 1;
  overflow: hidden;
  border: 1px solid rgb(0 0 0 / 0.07);
  border-radius: 16px;
  background: var(--page);
  box-shadow: 0 40px 80px -20px rgb(60 40 20 / 0.28), 0 6px 18px rgb(60 40 20 / 0.08);
}
.dark .frame { border-color: rgb(255 255 255 / 0.08); box-shadow: 0 40px 80px -20px rgb(0 0 0 / 0.7); }
.frame img { display: block; }

/* Warm paper lit by peach, sky and rose: the glow from the in-product banners. */
.glow { position: absolute; inset: 0; filter: blur(70px); opacity: var(--glow); }
.glow i { position: absolute; border-radius: 50%; }
.glow .g1 { width: 58%; height: 62%; left: 6%; top: 8%; background: var(--warm); }
.glow .g2 { width: 52%; height: 56%; right: 2%; top: 30%; background: var(--cool); }
.glow .g3 { width: 44%; height: 46%; left: 24%; bottom: -6%; background: var(--rose); }

.split { display: grid; grid-template-columns: 520px 1fr; }
.split .copy { position: relative; z-index: 1; display: flex; flex-direction: column; justify-content: center; padding: 0 40px 0 76px; }
.split .copy h1 { margin-top: 44px; }
.split .stage { position: relative; display: grid; place-items: center; }

.promo-small .copy { position: relative; z-index: 1; padding: 30px 34px; }
.promo-small h1 { margin-top: 26px; font-size: 44px; }
.promo-small .sub { margin-top: 10px; font-size: 14px; max-width: 250px; line-height: 1.4; color: var(--ink); opacity: 0.72; }
.promo-small .glow .g1 { left: 40%; top: -10%; width: 70%; height: 90%; }
.promo-small .glow .g2 { right: -20%; top: 40%; }
.promo-small .glow .g3 { left: 50%; bottom: -30%; }
.promo-small .glow { filter: blur(40px); }

.promo-marquee { display: grid; grid-template-columns: 660px 1fr; }
.promo-marquee .copy { position: relative; z-index: 1; display: flex; flex-direction: column; justify-content: center; padding: 0 60px 0 84px; }
.promo-marquee h1 { margin-top: 40px; font-size: 84px; }
.promo-marquee .sub { max-width: 470px; }
.promo-marquee .stage { position: relative; }
.promo-marquee .frame--back { position: absolute; top: 46px; left: 330px; }
.promo-marquee .frame--front { position: absolute; top: 118px; left: 20px; }
`;

const HTML = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"/><style>${CSS}</style></head>
<body>${[...GLOBALS, SMALL_PROMO, MARQUEE_PROMO].join('\n')}</body></html>`;

const ASSETS = [
  'global-01-dictate',
  'global-02-history',
  'global-03-meetings',
  'global-04-mac',
  'global-05-activity',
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
  await tab.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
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
