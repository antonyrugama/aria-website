/* Sign-in and setup paint in the vendored Geist and Geist Mono
   (Stadiora/Aria#10839).

   Both pages load assets/ops.css, whose stacks named Fira Sans and JetBrains
   Mono and which declares no @font-face for either, so both fell through to
   whatever the visitor's system had. ops-webfont.test.mjs sweeps the registry
   panes and says in its header that these two pages are out of its scope; this
   is the check for them.

   The proof is what Chrome says it drew the glyphs with
   (`CSS.getPlatformFontsForNode`), read on the real pages over HTTP, because a
   webfont that 404s or is refused by the CSP falls back without any sign.

   Held, for each page in both themes:
     1. both faces reach `loaded`, and the CSP reports no violation;
     2. every visible element that renders text paints in Geist, and nothing
        paints in a family that is not vendored;
     3. an element on the page's own `.mono` stack paints in Geist Mono, not
        in the sans face: pointing the mono face at the sans file would leave
        claim 2 green;
     4. the page loads no stylesheet other than ops.css and the font sheet, so
        the v2 shell was not brought in to get here.

   NOT COVERED: that sign-in or setup still work. Their scripts are not read
   here and this change does not touch them. A codepoint the Geist subset
   drops would paint in a third family and fail claim 2 only if the page draws
   it, and neither page draws any outside Latin text. */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { after, before, test } from 'node:test';
import { fileURLToPath } from 'node:url';

const ROOT = fs.realpathSync(path.join(path.dirname(fileURLToPath(import.meta.url)), '..'));
const PAGES = ['/ops/login.html', '/ops/setup.html'];
const THEMES = ['dark', 'light'];
const VENDORED = ['Geist', 'Geist Mono'];
const ALLOWED_SHEETS = ['ops.css', 'auth-fonts.css'];
const KILL_GRACE_MS = 5000;

const MIME = {
  '.html': 'text/html', '.css': 'text/css', '.js': 'text/javascript',
  '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png',
  '.woff2': 'font/woff2'
};

const fontRequests = [];
const server = http.createServer((req, res) => {
  const url = new URL(req.url, 'http://127.0.0.1');
  const file = path.join(ROOT, url.pathname.replace(/^\/+/, ''));
  if (!file.startsWith(ROOT) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) {
    res.writeHead(404); res.end('not found');
    if (url.pathname.endsWith('.woff2')) fontRequests.push({ path: url.pathname, status: 404 });
    return;
  }
  if (url.pathname.endsWith('.woff2')) fontRequests.push({ path: url.pathname, status: 200 });
  res.writeHead(200, { 'content-type': MIME[path.extname(file)] || 'text/plain' });
  res.end(fs.readFileSync(file));
});

function chromePath() {
  const candidates = [
    process.env.CHROME_PATH, process.env.CHROME_BIN,
    '/usr/bin/google-chrome', '/usr/bin/google-chrome-stable',
    '/usr/bin/chromium', '/usr/bin/chromium-browser'
  ].filter(Boolean);
  for (const c of candidates) if (fs.existsSync(c)) return c;
  throw new Error('No Chrome or Chromium found. Set CHROME_PATH.');
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function until(fn, what) {
  for (let i = 0; i < 300; i++) {
    try { const v = await fn(); if (v) return v; } catch { /* not yet */ }
    await sleep(100);
  }
  throw new Error('Timed out waiting for ' + what);
}

function connect(url) {
  const ws = new WebSocket(url);
  let nextId = 0;
  const pending = new Map();
  const listeners = [];
  ws.onmessage = (e) => {
    const m = JSON.parse(e.data);
    if (m.id === undefined) { listeners.forEach((l) => l(m)); return; }
    const p = pending.get(m.id);
    pending.delete(m.id);
    if (m.error) p.reject(new Error(JSON.stringify(m.error)));
    else p.resolve(m.result);
  };
  return {
    ready: new Promise((resolve, reject) => { ws.onopen = resolve; ws.onerror = reject; }),
    isOpen: () => ws.readyState === WebSocket.OPEN,
    close: () => { if (ws.readyState < WebSocket.CLOSING) ws.close(); },
    on: (fn) => listeners.push(fn),
    send(method, params = {}) {
      const id = ++nextId;
      ws.send(JSON.stringify({ id, method, params }));
      return new Promise((resolve, reject) => pending.set(id, { resolve, reject }));
    }
  };
}

let browser = null;
let cdp = null;
let profile = null;
let base = '';
const readings = [];

async function evaluate(expression, awaitPromise = false) {
  const res = await cdp.send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise });
  if (res.exceptionDetails) throw new Error(res.exceptionDetails.exception?.description || 'evaluate failed');
  return res.result.value;
}

/* The page's text-bearing elements, plus one element on its own `.mono`
   stack, added through the DOM (a style attribute would be blocked by the
   page's CSP, a class is not). */
const MARK = `(() => {
  const probe = document.createElement('span');
  probe.className = 'mono';
  probe.textContent = 'ab12:CD34';
  document.body.appendChild(probe);
  const out = [];
  const walk = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  let node;
  const seen = new Set();
  while ((node = walk.nextNode())) {
    if (!node.nodeValue.trim()) continue;
    const el = node.parentElement;
    if (!el || seen.has(el)) continue;
    seen.add(el);
    const rect = el.getBoundingClientRect();
    const cs = getComputedStyle(el);
    if (rect.width < 1 || rect.height < 1 || cs.visibility === 'hidden' || cs.display === 'none') continue;
    el.setAttribute('data-fontprobe', String(out.length));
    out.push({ mono: el === probe, text: node.nodeValue.trim().slice(0, 24) });
  }
  return JSON.stringify(out);
})()`;

before(async () => {
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  base = `http://127.0.0.1:${server.address().port}`;
  profile = fs.mkdtempSync(path.join(fs.realpathSync(process.env.RUNNER_TEMP || ROOT), '.ops-auth-fonts-'));
  browser = spawn(chromePath(), [
    '--headless=new', '--remote-debugging-port=0', `--user-data-dir=${profile}`,
    '--no-first-run', '--no-default-browser-check', '--disable-gpu', '--hide-scrollbars',
    '--force-device-scale-factor=1', 'about:blank'
  ], { stdio: 'ignore' });
  const port = await until(() => {
    const n = Number(fs.readFileSync(path.join(profile, 'DevToolsActivePort'), 'utf8').split('\n')[0]);
    return n > 0 ? n : 0;
  }, 'Chrome\'s DevTools port');
  const tab = await until(async () => {
    const res = await fetch(`http://127.0.0.1:${port}/json/new?about:blank`, { method: 'PUT' });
    return res.ok ? res.json() : null;
  }, 'a tab');
  cdp = connect(tab.webSocketDebuggerUrl);
  await cdp.ready;
  for (const domain of ['Page', 'Runtime', 'DOM', 'CSS']) await cdp.send(domain + '.enable');
  await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 900, deviceScaleFactor: 1, mobile: false });
  await cdp.send('Page.addScriptToEvaluateOnNewDocument', {
    source: 'window.__csp = []; addEventListener("securitypolicyviolation", function (e) {' +
      ' window.__csp.push(e.effectiveDirective + " blocked " + e.blockedURI); });'
  });

  for (const page of PAGES) {
    for (const theme of THEMES) {
      await cdp.send('Page.navigate', { url: `${base}/ops/login.html` });
      await until(() => evaluate('document.readyState === "complete"'), 'the seed page');
      await evaluate(`localStorage.setItem('ops-theme', ${JSON.stringify(theme)})`);
      await cdp.send('Page.navigate', { url: base + page });
      await until(() => evaluate(`location.pathname === ${JSON.stringify(page)} && document.readyState === "complete"`), page);
      await evaluate('document.fonts.ready.then(() => true)', true);
      await sleep(300);

      const marked = JSON.parse(await evaluate(MARK));
      await evaluate('document.fonts.ready.then(() => true)', true);
      const { root } = await cdp.send('DOM.getDocument', { depth: -1 });
      const { nodeIds } = await cdp.send('DOM.querySelectorAll', { nodeId: root.nodeId, selector: '[data-fontprobe]' });
      const families = [];
      for (let i = 0; i < nodeIds.length; i++) {
        const { fonts } = await cdp.send('CSS.getPlatformFontsForNode', { nodeId: nodeIds[i] });
        families.push({ ...marked[i], fonts: fonts.map((f) => f.familyName) });
      }
      readings.push({
        page, theme, marked, families,
        theme_attr: await evaluate('document.documentElement.getAttribute("data-theme")'),
        faces: await evaluate(`(() => { const a = []; document.fonts.forEach((f) =>
          a.push({ family: f.family, status: f.status })); return a; })()`),
        sheets: await evaluate(`Array.from(document.querySelectorAll('link[rel="stylesheet"]'))
          .map((l) => l.getAttribute('href'))`),
        csp: await evaluate('window.__csp')
      });
    }
  }
});

function browserExited() {
  return browser.exitCode !== null || browser.signalCode !== null;
}

function exitsWithin(ms) {
  if (browserExited()) return Promise.resolve(true);
  return new Promise((resolve) => {
    const onExit = () => { clearTimeout(timer); resolve(true); };
    const timer = setTimeout(() => { browser.off('exit', onExit); resolve(false); }, ms);
    browser.once('exit', onExit);
  });
}

async function stopBrowser() {
  if (browserExited()) return;
  try {
    if (cdp?.isOpen()) {
      const exited = exitsWithin(KILL_GRACE_MS);
      // The socket can close before Chrome sends the reply.
      await Promise.race([cdp.send('Browser.close').then(() => exited), exited]);
    }
  } finally {
    for (const signal of ['SIGTERM', 'SIGKILL']) {
      if (browserExited()) break;
      const exited = exitsWithin(KILL_GRACE_MS);
      browser.kill(signal);
      await exited;
    }
    if (!browserExited()) throw new Error('Chrome did not exit; its profile was left intact');
  }
}

after(async () => {
  try {
    if (browser) await stopBrowser();
    if (profile) {
      await fs.promises.rm(profile, { recursive: true, force: true, maxRetries: 20, retryDelay: 150 });
    }
  } finally {
    cdp?.close();
    if (server.listening) {
      await new Promise((resolve, reject) => server.close((err) => err ? reject(err) : resolve()));
    }
  }
});

test('both pages were read in both themes, with text on them', () => {
  assert.equal(readings.length, PAGES.length * THEMES.length);
  for (const r of readings) {
    assert.equal(r.theme_attr, r.theme, `${r.page} was asked for ${r.theme}`);
    assert.ok(r.families.length >= 4, `${r.page} in ${r.theme}: only ${r.families.length} text elements were read`);
    assert.ok(r.families.every((f) => f.fonts.length > 0), `${r.page} in ${r.theme}: an element answered with no face`);
  }
});

test('both faces load on sign-in and setup, and the CSP permits them', () => {
  for (const r of readings) {
    const loaded = r.faces.filter((f) => f.status === 'loaded').map((f) => f.family.replace(/["']/g, ''));
    assert.deepEqual([...new Set(loaded)].sort(), [...VENDORED].sort(),
      `${r.page} in ${r.theme}: faces that reached loaded: ${JSON.stringify(r.faces)}`);
    assert.deepEqual(r.csp, [], `${r.page} in ${r.theme}: the CSP blocked something`);
  }
  assert.ok(fontRequests.length >= 2, 'no font file was requested');
  assert.deepEqual(fontRequests.filter((f) => f.status !== 200), [], 'a font file was not served');
});

test('every glyph on sign-in and setup is painted in a vendored face', () => {
  for (const r of readings) {
    const outside = r.families.filter((f) => f.fonts.some((name) => !VENDORED.includes(name)))
      .map((f) => `${f.text} -> ${f.fonts.join(', ')}`);
    assert.deepEqual(outside, [], `${r.page} in ${r.theme}: text painted outside the vendored faces`);
    const sans = r.families.filter((f) => !f.mono && f.fonts.includes('Geist'));
    assert.ok(sans.length >= 4, `${r.page} in ${r.theme}: only ${sans.length} elements painted in Geist`);
  }
});

test('the page\'s mono stack paints in Geist Mono, not in the sans face', () => {
  for (const r of readings) {
    const mono = r.families.filter((f) => f.mono);
    assert.equal(mono.length, 1, `${r.page} in ${r.theme}: the mono probe was not read`);
    assert.deepEqual(mono[0].fonts, ['Geist Mono'], `${r.page} in ${r.theme}: the mono stack painted in ${mono[0].fonts}`);
  }
});

test('the v2 shell was not imported to get the typeface', () => {
  for (const r of readings) {
    const names = r.sheets.map((href) => href.split('/').pop());
    assert.deepEqual(names, ALLOWED_SHEETS, `${r.page} loads ${JSON.stringify(r.sheets)}`);
  }
});
