/**
 * Captures the shipping Rattle UI straight out of Chrome.
 *
 * The built extension is loaded into a throwaway profile, seeded with a
 * plausible local state, and photographed at 2x, light and dark. Output lands
 * in screenshots/app/ and feeds generate-store-screenshots.mjs.
 *
 * Linked shots try the real Rattle for Mac first: the user's native host
 * manifest is copied into the throwaway profile and nativeMessaging granted.
 * If the app can't be reached, the capture page alone gets a stand-in for the
 * background's Mac replies (injected over CDP, never built into the extension).
 *
 *   pnpm build && node scripts/capture-app-screenshots.mjs
 */
import { copyFileSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';
import { Browser, sleep } from './lib/cdp-pipe.mjs';

const DIST = join(process.cwd(), 'dist');
const OUT = join(process.cwd(), 'screenshots', 'app');

const HOUR = 3_600_000;
const now = Date.now();

const CROCKFORD = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';

const encode = (value, length) => {
  let remaining = Math.floor(value);
  let result = '';
  for (let index = 0; index < length; index += 1) {
    result = CROCKFORD[remaining % 32] + result;
    remaining = Math.floor(remaining / 32);
  }
  return result;
};

/** Mirrors the repository's ULID shape so seeded rows sort like real ones. */
const ulid = timestamp =>
  `${encode(timestamp, 10)}${Array.from({ length: 16 }, () => CROCKFORD[Math.floor(Math.random() * 32)]).join('')}`;

const transcript = (
  createdAt,
  finalText,
  { origin, model = 'whisper-large-v3-turbo', pinned = false, durationMs },
) => ({
  id: ulid(createdAt),
  createdAt,
  rawText: finalText,
  finalText,
  model,
  durationMs,
  wordCount: finalText.trim().split(/\s+/).length,
  language: 'en',
  origin,
  insertedOk: true,
  pinned,
});

const HISTORY = [
  transcript(now - 8 * 60_000, 'Ship the onboarding copy today, then pick up the empty states tomorrow morning.', {
    origin: 'linear.app',
    durationMs: 7_400,
  }),
  transcript(
    now - 52 * 60_000,
    'Thanks for the thorough review. I have folded your notes into the brief and flagged the two open questions for Thursday.',
    { origin: 'mail.google.com', durationMs: 11_900, pinned: true },
  ),
  transcript(
    now - 4 * HOUR,
    'The transcription runs on Groq, so the round trip finishes before you have stopped thinking about the sentence.',
    { origin: 'github.com', model: 'whisper-large-v3', durationMs: 9_600 },
  ),
  transcript(
    now - 27 * HOUR,
    'Draft the release notes in plain language, no jargon, and keep it under two hundred words.',
    { origin: 'docs.google.com', durationMs: 8_200 },
  ),
  transcript(now - 3 * 24 * HOUR, 'Remember to ask the design team for the dark mode tokens before the handoff call.', {
    origin: 'notion.so',
    model: 'whisper-large-v3',
    durationMs: 6_300,
  }),
];

const SETTINGS = {
  sttModel: 'whisper-large-v3-turbo',
  language: 'auto',
  vocabulary: ['Rattle', 'Groq', 'Whisper', 'Ahmedabad'],
  cleanup: { enabled: true, model: 'llama-3.1-8b-instant', customInstruction: null, minWords: 10 },
  insertion: { mode: 'auto', trailingSpace: true },
  ui: { theme: 'system', showIndicator: true, linkedIntroDismissed: true },
  mac: { enabled: false, useMacApp: true, offerMeetingRecording: true },
  micGranted: true,
  onboardedAt: now - 9 * 24 * HOUR,
};

/** The extension's own activity log, as it would be after a morning's use. */
const CHROME_ACTIVITY = [
  {
    id: 'chrome-seed-1',
    at: now - 3 * 60_000,
    feature: 'dictation',
    title: 'Sent mail.google.com to Rattle for Mac for context',
    detail: 'Email style · cursor in the message body',
    site: 'mail.google.com',
    ok: true,
  },
  {
    id: 'chrome-seed-2',
    at: now - 41 * 60_000,
    feature: 'meeting',
    title: 'Offered to record a Google Meet call',
    site: 'meet.google.com',
    ok: true,
  },
  {
    id: 'chrome-seed-3',
    at: now - 2 * HOUR,
    feature: 'note',
    title: 'Couldn’t save the selection',
    detail: 'Rattle for Mac isn’t running',
    site: 'github.com',
    ok: false,
  },
  {
    id: 'chrome-seed-4',
    at: now - 26 * HOUR,
    feature: 'dictation',
    title: 'Dictated in Chrome',
    detail: '42 words · Groq Whisper',
    site: 'linear.app',
    ok: true,
  },
  {
    id: 'chrome-seed-5',
    at: now - 27 * HOUR,
    feature: 'connection',
    title: 'Linked to Rattle for Mac 1.2.3',
    detail: 'Dictation, meetings and notes now go through the app',
    ok: true,
  },
];

/**
 * Structurally valid, entirely fictitious. The Connection tab only ever renders
 * the masked form, so a real credential must never enter a capture profile.
 */
// Built at runtime so secret scanners don't mistake this placeholder for a real Groq key.
const FAKE_KEY = ['gsk', 'RaTtLeDemoKeyNotARealCredential0000x7Qz'].join('_');

const setSettings = (page, patch) =>
  page.evaluate(`(async () => {
    const current = (await chrome.storage.local.get('rattle.settings'))['rattle.settings'] ?? {};
    const patch = ${JSON.stringify(patch)};
    const next = { ...current, ...patch };
    for (const key of ['ui', 'mac']) if (patch[key]) next[key] = { ...current[key], ...patch[key] };
    await chrome.storage.local.set({ 'rattle.settings': next });
    return 'ok';
  })()`);

const seed = page =>
  page.evaluate(`(async () => {
    await chrome.storage.local.set({
      'rattle.settings': ${JSON.stringify(SETTINGS)},
      'rattle.apiKey': { key: ${JSON.stringify(FAKE_KEY)}, lastValidatedAt: ${now - 2 * HOUR}, status: 'valid' },
      'rattle.activity': ${JSON.stringify(CHROME_ACTIVITY)},
    });
    const records = ${JSON.stringify(HISTORY)};
    await new Promise((resolve, reject) => {
      const request = indexedDB.open('rattle-history');
      // Extension pages share the service worker's origin, so this is the same
      // database the background repository reads from.
      request.onupgradeneeded = () => {
        const db = request.result;
        if (db.objectStoreNames.contains('transcripts')) return;
        const store = db.createObjectStore('transcripts', { keyPath: 'id' });
        store.createIndex('createdAt', 'createdAt');
        store.createIndex('pinned', 'pinned');
        store.createIndex('origin', 'origin');
      };
      request.onerror = () => reject(request.error);
      request.onsuccess = () => {
        const db = request.result;
        const tx = db.transaction('transcripts', 'readwrite');
        for (const record of records) tx.objectStore('transcripts').put(record);
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
      };
    });
    return 'ok';
  })()`);

/**
 * Capture-only stand-in for the background's Rattle for Mac replies, used when
 * the real app can't be reached. It wraps chrome.runtime.sendMessage in the
 * captured page; the extension itself is untouched.
 */
const macStandIn = ({ recording }) => `(() => {
  const now = Date.now();
  const status = {
    state: 'connected', enabled: true, permitted: true, appVersion: '1.2.3', dictation: 'idle',
    ${recording ? "meeting: { recording: true, id: 'm1', title: 'Design review', participants: ['Priya Shah', 'Sam Lee', 'Ana Ortiz'], startedAt: now - 192000 }," : ''}
  };
  const macActivity = [
    { id: 'mac-1', at: now - 6 * 60000, feature: 'dictation', title: 'Dictated into Gmail', detail: 'Email style · 38 words', site: 'mail.google.com', ok: true },
    { id: 'mac-2', at: now - 34 * 60000, feature: 'meeting', title: 'Recorded “Weekly sync”', detail: '24 min · 4 people · notes ready', site: 'meet.google.com', ok: true },
    { id: 'mac-3', at: now - 70 * 60000, feature: 'summary', title: 'Saved a summary of a page', detail: 'Rate limits for the Groq API', site: 'console.groq.com', ok: true },
    { id: 'mac-4', at: now - 5 * 3600000, feature: 'ask', title: 'Answered “What did we decide about pricing?”', detail: 'From 3 meetings', ok: true },
    { id: 'mac-5', at: now - 25 * 3600000, feature: 'followup', title: 'Drafted a follow-up email', detail: 'Design review', ok: true },
  ];
  const replies = {
    'activity.list': { entries: macActivity },
    'meeting.status': status.meeting ?? { recording: false },
    ask: { answer: 'You agreed to keep the Pro plan at $12 a month and revisit annual pricing after the April launch. Priya owns the pricing page copy.' },
    'people.brief': { brief: '', people: [] },
  };
  const original = chrome.runtime.sendMessage.bind(chrome.runtime);
  chrome.runtime.sendMessage = async (message, ...rest) => {
    if (message?.t === 'MAC_STATUS' || message?.t === 'MAC_CONNECT') return status;
    if (message?.t === 'MAC_REQUEST') {
      const result = replies[message.request?.type];
      return result ? { ok: true, result } : { ok: false, error: 'Not in this capture', code: 'failed' };
    }
    return original(message, ...rest);
  };
})();`;

const capture = async (page, { url, width, name, settle = 1400, maxHeight = 2000, dark = false, height: fixed }) => {
  // Every page follows the OS preference under the System theme, so emulating
  // the media query is the genuine dark-mode path.
  await page.send('Emulation.setEmulatedMedia', {
    features: [{ name: 'prefers-color-scheme', value: dark ? 'dark' : 'light' }],
  });
  // html/body carry min-height:100%, so the viewport has to be collapsed before
  // scrollHeight reports content height rather than window height.
  await page.send('Emulation.setDeviceMetricsOverride', {
    width,
    height: fixed ?? 120,
    deviceScaleFactor: 2,
    mobile: false,
  });
  await page.send('Page.navigate', { url: 'about:blank' });
  await sleep(100);
  await page.send('Page.navigate', { url });
  await sleep(settle);

  const height =
    fixed ??
    (await page.evaluate(
      `Math.min(${maxHeight}, Math.ceil(Math.max(document.body.scrollHeight, document.documentElement.scrollHeight)))`,
    ));
  await page.send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 2, mobile: false });
  await sleep(500);

  const shot = await page.send('Page.captureScreenshot', { format: 'png' });
  writeFileSync(join(OUT, `${name}.png`), Buffer.from(shot.data, 'base64'));
  console.log(`captured ${name} (${width}x${height} @2x)`);
};

const NATIVE_HOST = join(
  homedir(),
  'Library/Application Support/Google/Chrome/NativeMessagingHosts/com.rattle.bridge.json',
);

mkdirSync(OUT, { recursive: true });

/**
 * nativeMessaging is optional and its prompt can't be clicked headless, so the
 * capture loads a copy of dist/ that asks for it up front. Same key, same
 * extension id, so the user's host manifest accepts it. dist/ is untouched.
 */
const captureDist = () => {
  const copy = mkdtempSync(join(tmpdir(), 'rattle-dist-'));
  cpSync(DIST, copy, { recursive: true });
  const manifestPath = join(copy, 'manifest.json');
  const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
  manifest.permissions = [...new Set([...(manifest.permissions ?? []), 'nativeMessaging'])];
  manifest.optional_permissions = (manifest.optional_permissions ?? []).filter(name => name !== 'nativeMessaging');
  writeFileSync(manifestPath, JSON.stringify(manifest, null, 2));
  return copy;
};

const EXTENSION = existsSync(NATIVE_HOST) ? captureDist() : DIST;

const browser = await Browser.launch({
  headless: true,
  prepare: profile => {
    if (!existsSync(NATIVE_HOST)) return;
    const hosts = join(profile, 'NativeMessagingHosts');
    mkdirSync(hosts, { recursive: true });
    copyFileSync(NATIVE_HOST, join(hosts, 'com.rattle.bridge.json'));
  },
});
try {
  const { id } = await browser.send('Extensions.loadUnpacked', { path: EXTENSION });
  const origin = `chrome-extension://${id}`;
  console.log(`loaded ${EXTENSION} as ${id}`);

  // The popup re-checks navigator.permissions and repairs micGranted when the
  // grant is missing, so the profile needs a real one or it captures the
  // "enable your microphone" state instead.
  await browser.send('Browser.grantPermissions', { origin, permissions: ['audioCapture'] });
  await sleep(1500);

  const page = await browser.page('about:blank');
  await page.send('Page.enable');
  await page.send('Runtime.enable');
  await page.send('Page.navigate', { url: `${origin}/options/index.html` });
  await sleep(2500);
  console.log(`seed: ${await seed(page)}`);

  const popup = `${origin}/popup/index.html`;
  const panel = `${origin}/side-panel/index.html`;
  const options = `${origin}/options/index.html`;

  const pair = (shot, light = true) => [
    ...(light ? [{ ...shot }] : []),
    { ...shot, name: `${shot.name}-dark`, dark: true },
  ];

  // Not linked: the bridge stays off.
  for (const shot of [
    ...pair({ name: 'popup-not-linked', url: popup, width: 360, maxHeight: 760 }),
    ...pair({ name: 'side-panel', url: `${panel}#history`, width: 400, height: 760 }),
    ...pair({ name: 'options-connection', url: `${options}#connection`, width: 1100, height: 820 }),
    ...pair({ name: 'options-permissions', url: `${options}#permissions`, width: 1100, height: 820 }),
    { name: 'options-dictation', url: `${options}#dictation`, width: 1100, height: 980 },
    { name: 'options-shortcuts', url: `${options}#shortcuts`, width: 1100, height: 900 },
    { name: 'options-history', url: `${options}#history`, width: 1100, height: 980 },
    ...pair({ name: 'options-mac-not-linked', url: `${options}#mac`, width: 1100, maxHeight: 2200 }),
  ])
    await capture(page, shot);

  // Linked: try the real app first.
  let real = false;
  if (existsSync(NATIVE_HOST)) {
    await setSettings(page, { mac: { enabled: true } });
    await page.evaluate(`chrome.runtime.sendMessage({ t: 'MAC_CONNECT' }).catch(() => null)`).catch(() => null);
    for (let attempt = 0; attempt < 10 && !real; attempt += 1) {
      await sleep(800);
      const status = await page.evaluate(`chrome.runtime.sendMessage({ t: 'MAC_STATUS' })`).catch(() => null);
      real = status?.state === 'connected';
      if (attempt === 9 || real) console.log(`real link: ${JSON.stringify(status)}`);
    }
  }

  let standIn;
  const useStandIn = async options => {
    if (standIn) await page.send('Page.removeScriptToEvaluateOnNewDocument', { identifier: standIn });
    ({ identifier: standIn } = await page.send('Page.addScriptToEvaluateOnNewDocument', {
      source: macStandIn(options),
    }));
  };
  if (!real) {
    console.log('Rattle for Mac not reachable: linked shots use the capture-only stand-in');
    await setSettings(page, { mac: { enabled: true } });
    await useStandIn({ recording: false });
  }

  await setSettings(page, { ui: { linkedIntroDismissed: false } });
  for (const shot of pair({ name: 'popup-linked-intro', url: popup, width: 360, maxHeight: 900 }))
    await capture(page, shot);
  await setSettings(page, { ui: { linkedIntroDismissed: true } });

  for (const shot of [
    ...pair({ name: 'popup-linked', url: popup, width: 360, maxHeight: 900 }),
    ...pair({ name: 'side-panel-ask', url: `${panel}#ask`, width: 400, height: 760 }),
    ...pair({ name: 'side-panel-activity', url: `${panel}#activity`, width: 400, height: 900 }),
    ...pair({ name: 'options-mac', url: `${options}#mac`, width: 1100, maxHeight: 2200 }),
  ])
    await capture(page, shot);

  // A call in progress. The real app is only recording if a call is up, so
  // this one always uses the stand-in.
  await useStandIn({ recording: true });
  for (const shot of [
    ...pair({ name: 'popup-recording', url: popup, width: 360, maxHeight: 900 }),
    ...pair({ name: 'side-panel-meeting', url: `${panel}#meeting`, width: 400, height: 760 }),
  ])
    await capture(page, shot);

  console.log(real ? 'linked shots: real Rattle for Mac' : 'linked shots: capture-only stand-in');
} finally {
  browser.kill();
  if (EXTENSION !== DIST) rmSync(EXTENSION, { recursive: true, force: true });
}
