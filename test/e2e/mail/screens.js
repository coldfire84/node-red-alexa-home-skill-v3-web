'use strict';
///////////////////////////////////////////////////////////////////////////
// Screenshots for the mail rehearsal (test/e2e/mail/run.js): headless
// Chromium over the DevTools protocol, with no browser driver. Each tab is
// its own browser context (its own cookies) at one width; shot() saves the
// whole page as a PNG.
///////////////////////////////////////////////////////////////////////////
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn, execFileSync } = require('child_process');

/** The Chromium to use: CHROME, Playwright's, or one on PATH; null if none. */
function findChrome() {
  if (process.env.CHROME) return process.env.CHROME;
  const cache = path.join(os.homedir(), '.cache', 'ms-playwright');
  if (fs.existsSync(cache)) {
    const dirs = fs
      .readdirSync(cache)
      .filter((d) => /^chromium-\d+$/.test(d))
      .sort((a, b) => Number(b.split('-')[1]) - Number(a.split('-')[1]));
    for (const d of dirs) {
      const p = path.join(cache, d, 'chrome-linux64', 'chrome');
      if (fs.existsSync(p)) return p;
    }
  }
  for (const name of ['chromium', 'chromium-browser', 'google-chrome']) {
    try {
      return execFileSync('which', [name], { encoding: 'utf8' }).trim();
    } catch (e) {
      // not on PATH
    }
  }
  return null;
}

async function launch() {
  const chrome = findChrome();
  if (!chrome) throw new Error('No Chromium found: set CHROME');
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'mail-e2e-chrome-'));
  const proc = spawn(
    chrome,
    [
      '--headless=new',
      '--no-sandbox',
      '--disable-gpu',
      '--no-first-run',
      '--hide-scrollbars',
      '--remote-debugging-port=0',
      '--user-data-dir=' + profile,
      'about:blank',
    ],
    { stdio: ['ignore', 'ignore', 'pipe'] }
  );
  const wsUrl = await new Promise((resolve, reject) => {
    let buf = '';
    proc.stderr.on('data', (d) => {
      buf += d;
      const m = buf.match(/DevTools listening on (ws:\/\/\S+)/);
      if (m) resolve(m[1]);
    });
    proc.on('exit', (code) =>
      reject(new Error('Chromium exited: ' + code + '\n' + buf))
    );
  });
  const ws = new WebSocket(wsUrl);
  await new Promise((resolve, reject) => {
    ws.onopen = resolve;
    ws.onerror = reject;
  });
  let id = 0;
  const pending = new Map();
  const listeners = new Set();
  ws.onmessage = (e) => {
    const msg = JSON.parse(e.data);
    if (msg.id && pending.has(msg.id)) {
      const { resolve, reject } = pending.get(msg.id);
      pending.delete(msg.id);
      if (msg.error) reject(new Error(msg.error.message));
      else resolve(msg.result);
    } else if (msg.method) {
      for (const l of listeners) l(msg);
    }
  };
  const send = (method, params = {}, sessionId) =>
    new Promise((resolve, reject) => {
      const n = ++id;
      pending.set(n, { resolve, reject });
      ws.send(JSON.stringify({ id: n, method, params, sessionId }));
    });

  /** A tab of its own context at width (390 and below: a phone). */
  async function tab(width, headers = {}) {
    const { browserContextId } = await send('Target.createBrowserContext', {
      disposeOnDetach: true,
    });
    const { targetId } = await send('Target.createTarget', {
      url: 'about:blank',
      browserContextId,
    });
    const { sessionId } = await send('Target.attachToTarget', {
      targetId,
      flatten: true,
    });
    const s = (m, p) => send(m, p, sessionId);
    const phone = width < 600;
    const height = phone ? 844 : 900;
    await s('Page.enable');
    await s('Runtime.enable');
    await s('Network.enable');
    await s('Network.setExtraHTTPHeaders', { headers });
    await s('Emulation.setDeviceMetricsOverride', {
      width,
      height,
      deviceScaleFactor: 1,
      mobile: phone,
    });
    const nextLoad = (ms) =>
      new Promise((resolve) => {
        const l = (msg) => {
          if (
            msg.sessionId === sessionId &&
            msg.method === 'Page.loadEventFired'
          ) {
            listeners.delete(l);
            resolve();
          }
        };
        listeners.add(l);
        setTimeout(() => {
          listeners.delete(l);
          resolve();
        }, ms);
      });
    const evaluate = async (expression) => {
      const r = await s('Runtime.evaluate', {
        expression,
        awaitPromise: true,
        returnByValue: true,
      });
      if (r.exceptionDetails)
        throw new Error(
          (r.exceptionDetails.exception &&
            r.exceptionDetails.exception.description) ||
            r.exceptionDetails.text
        );
      return r.result.value;
    };
    return {
      evaluate,
      async goto(url) {
        const loaded = nextLoad(15000);
        await s('Page.navigate', { url });
        await loaded;
      },
      /** Runs expression, which submits a form, and waits for the next page. */
      async submit(expression) {
        const loaded = nextLoad(15000);
        await evaluate(expression);
        await loaded;
      },
      /** Saves the whole page as a PNG at file. */
      async shot(file) {
        await evaluate(
          'document.fonts ? document.fonts.ready.then(() => true) : true'
        );
        const { cssContentSize } = await s('Page.getLayoutMetrics');
        const full = Math.max(height, Math.ceil(cssContentSize.height));
        await s('Emulation.setDeviceMetricsOverride', {
          width,
          height: full,
          deviceScaleFactor: 1,
          mobile: phone,
        });
        const { data } = await s('Page.captureScreenshot', { format: 'png' });
        await s('Emulation.setDeviceMetricsOverride', {
          width,
          height,
          deviceScaleFactor: 1,
          mobile: phone,
        });
        fs.writeFileSync(file, Buffer.from(data, 'base64'));
      },
      async close() {
        await send('Target.disposeBrowserContext', { browserContextId });
      },
    };
  }

  async function close() {
    try {
      await send('Browser.close');
    } catch (e) {
      // already gone
    }
    proc.kill();
    fs.rmSync(profile, { recursive: true, force: true });
  }
  return { tab, close };
}

module.exports = { launch, findChrome };
