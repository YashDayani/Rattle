/**
 * A small Chrome DevTools Protocol client speaking the --remote-debugging-pipe
 * transport (NUL-delimited JSON over fd 3/4).
 *
 * The websocket endpoint would be less code, but Chrome only honours
 * Extensions.loadUnpacked over the pipe, and --load-extension has been ignored
 * since Chrome 137. Loading the real extension is the whole point here: the
 * store screenshots have to come from the shipping UI, not a mockup of it.
 */
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const CHROME = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
export const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

export class Browser {
  #child;
  #write;
  #id = 0;
  #pending = new Map();
  #buffer = Buffer.alloc(0);
  #profile;

  /** `prepare(profileDir)` runs before Chrome starts, e.g. to add NativeMessagingHosts. */
  static async launch({ headless = true, extra = [], prepare } = {}) {
    const browser = new Browser();
    browser.#profile = mkdtempSync(join(tmpdir(), 'rattle-shots-'));
    prepare?.(browser.#profile);
    const args = [
      '--remote-debugging-pipe',
      '--enable-unsafe-extension-debugging',
      `--user-data-dir=${browser.#profile}`,
      '--no-first-run',
      '--no-default-browser-check',
      '--disable-background-timer-throttling',
      '--hide-scrollbars',
      '--window-size=1440,900',
      '--window-position=0,0',
      ...extra,
      'about:blank',
    ];
    if (headless) args.unshift('--headless=new');

    browser.#child = spawn(CHROME, args, { stdio: ['ignore', 'ignore', 'ignore', 'pipe', 'pipe'] });
    browser.#write = browser.#child.stdio[3];
    browser.#child.stdio[4].on('data', chunk => browser.#consume(chunk));
    await sleep(1200);
    return browser;
  }

  #consume(chunk) {
    this.#buffer = Buffer.concat([this.#buffer, chunk]);
    let index;
    while ((index = this.#buffer.indexOf(0)) !== -1) {
      const raw = this.#buffer.subarray(0, index).toString('utf8');
      this.#buffer = this.#buffer.subarray(index + 1);
      if (!raw) continue;
      const message = JSON.parse(raw);
      const pending = this.#pending.get(message.id);
      if (!pending) continue;
      this.#pending.delete(message.id);
      message.error ? pending.reject(new Error(JSON.stringify(message.error))) : pending.resolve(message.result);
    }
  }

  send(method, params = {}, sessionId) {
    const id = ++this.#id;
    const payload = { id, method, params };
    if (sessionId) payload.sessionId = sessionId;
    this.#write.write(JSON.stringify(payload) + '\0');
    return new Promise((resolve, reject) => this.#pending.set(id, { resolve, reject }));
  }

  /** Opens a tab and returns a session bound to it. */
  async page(url = 'about:blank') {
    const { targetId } = await this.send('Target.createTarget', { url });
    const { sessionId } = await this.send('Target.attachToTarget', { targetId, flatten: true });
    return new Page(this, sessionId, targetId);
  }

  kill() {
    this.#child.kill('SIGKILL');
    rmSync(this.#profile, { recursive: true, force: true });
  }
}

export class Page {
  constructor(browser, sessionId, targetId) {
    this.browser = browser;
    this.sessionId = sessionId;
    this.targetId = targetId;
  }

  send(method, params = {}) {
    return this.browser.send(method, params, this.sessionId);
  }

  async evaluate(expression, { userGesture = false } = {}) {
    const result = await this.send('Runtime.evaluate', {
      expression,
      awaitPromise: true,
      returnByValue: true,
      userGesture,
    });
    if (result.exceptionDetails) throw new Error(result.exceptionDetails.exception?.description ?? 'evaluate failed');
    return result.result.value;
  }
}
