/* What App releases does at a phone width, resolved from the rendered page.
 *
 * At 375px the pane was laid out by rules written for a desktop and never
 * looked at narrow, because the approved mock set has no drawing of it on a
 * phone: the whole set stops at 560px.
 *
 *   Stadiora/Aria#10826  the four-stage release track wrapped into a 2x2 grid,
 *                        so one progression drew as two, each with its own
 *                        rail, and "Released" read as the start of a second
 *                        one. A false statement rather than a cramped layout.
 *
 * Everything here is measured from laid-out geometry or resolved computed
 * style. Nothing reads a stylesheet as text: this
 * repository has shipped a guard that asserted a sheet CONTAINS a rule and
 * stayed green while the rule painted nothing (Stadiora/Aria#10456), and a
 * source-grep assertion pins the string rather than the painting.
 *
 * Both arms of every invariant are bound. A test that only proves the track is
 * vertical at 375 does not notice that it went vertical at 1280 as well.
 *
 * It needs a browser and fails closed without one: CHROME_PATH, or Chrome or
 * Chromium on the usual paths. CI runs it on ubuntu-latest, which is a
 * documented exception for this repository's ops guards.
 */
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { stub } from './ops-api-stub.mjs';

const ROOT = fileURLToPath(new URL('..', import.meta.url));

/* ---------------------------------------------------------------- serving */

const MIME = {
  '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8', '.json': 'application/json',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon'
};

/* The stub ships one App releases payload, in which every build has reached its
   last stage — so both rows are done, done, done, current and no stage is ever
   `todo`. One test needs all three rails in one pipeline at once, and the pane
   asks for /api/ops/releases with no querystring (ops-releases-v2.test.mjs
   asserts that it does), so the variant is selected here rather than in the URL. */
const server = http.createServer((req, res) => {
  const url = new URL(req.url, 'http://127.0.0.1');
  if (url.pathname.startsWith('/api/')) {
    res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
    res.end(JSON.stringify(stub(url.pathname)));
    return;
  }
  const abs = path.join(ROOT, decodeURIComponent(url.pathname));
  if (!abs.startsWith(ROOT) || !fs.existsSync(abs) || fs.statSync(abs).isDirectory()) {
    res.writeHead(404, { 'Content-Type': 'text/plain' });
    res.end('not found');
    return;
  }
  res.writeHead(200, { 'Content-Type': MIME[path.extname(abs)] || 'application/octet-stream' });
  fs.createReadStream(abs).pipe(res);
});

/* -------------------------------------------------------------------- CDP */

function chromePath() {
  const candidates = [
    process.env.CHROME_PATH, process.env.CHROME_BIN,
    '/usr/bin/google-chrome', '/usr/bin/google-chrome-stable',
    '/usr/bin/chromium', '/usr/bin/chromium-browser',
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/Applications/Chromium.app/Contents/MacOS/Chromium',
    'C:/Program Files/Google/Chrome/Application/chrome.exe',
    'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'
  ].filter(Boolean);
  for (const candidate of candidates) if (fs.existsSync(candidate)) return candidate;
  throw new Error('No Chrome or Chromium found. Set CHROME_PATH. This file cannot ' +
    'fall back to the fake DOM: a fake DOM has no cascade, and the cascade is the ' +
    'thing under test.');
}

/* Chrome writes the port it actually took to DevToolsActivePort. Asking it
   rather than dictating one is what keeps two runs on one machine from
   silently driving each other's browser. */
async function devtoolsPort(profile) {
  const file = path.join(profile, 'DevToolsActivePort');
  for (let i = 0; i < 200; i++) {
    try {
      const port = Number(fs.readFileSync(file, 'utf8').split('\n')[0]);
      if (port > 0) return port;
    } catch { /* not written yet */ }
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error('Chrome never reported a DevTools port');
}

async function devtools(port, pathname, method) {
  for (let i = 0; i < 100; i++) {
    try {
      const res = await fetch(`http://127.0.0.1:${port}${pathname}`, { method });
      if (res.ok) return await res.json();
    } catch { /* not listening yet */ }
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error('Chrome never opened its DevTools endpoint');
}

function connect(url) {
  const ws = new WebSocket(url);
  let nextId = 0;
  const pending = new Map();
  ws.onmessage = (event) => {
    const message = JSON.parse(event.data);
    if (message.id === undefined) return;
    const waiter = pending.get(message.id);
    pending.delete(message.id);
    if (message.error) waiter.reject(new Error(JSON.stringify(message.error)));
    else waiter.resolve(message.result);
  };
  return {
    ready: new Promise((resolve, reject) => { ws.onopen = resolve; ws.onerror = reject; }),
    close: () => ws.close(),
    send(method, params = {}) {
      const id = ++nextId;
      ws.send(JSON.stringify({ id, method, params }));
      return new Promise((resolve, reject) => pending.set(id, { resolve, reject }));
    }
  };
}


let cdp;
let browser;
let profile;
let origin;
let themeScript = null;
let showing = null;

async function evaluate(expression) {
  const result = await cdp.send('Runtime.evaluate', {
    expression, returnByValue: true, awaitPromise: true
  });
  if (result.exceptionDetails) {
    throw new Error('probe threw: ' + (result.exceptionDetails.exception
      ? result.exceptionDetails.exception.description
      : result.exceptionDetails.text));
  }
  return result.result.value;
}

async function waitFor(expression, what) {
  const guarded = `(() => { try { return !!(${expression}); } catch (e) { return false; } })()`;
  for (let i = 0; i < 300; i++) {
    if (await evaluate(guarded)) return;
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error('timed out waiting for ' + what);
}


before(async () => {
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  origin = `http://127.0.0.1:${server.address().port}`;

  profile = fs.mkdtempSync(path.join(process.env.RUNNER_TEMP || os.tmpdir(), 'ops-narrow-'));
  browser = spawn(chromePath(), [
    '--headless=new', '--remote-debugging-port=0', `--user-data-dir=${profile}`,
    '--no-first-run', '--no-default-browser-check', '--no-sandbox',
    '--disable-gpu', '--disable-extensions', '--hide-scrollbars',
    '--force-device-scale-factor=1', '--force-prefers-reduced-motion', 'about:blank'
  ], { stdio: 'ignore' });

  const port = await devtoolsPort(profile);
  const target = await devtools(port, '/json/new?about:blank', 'PUT');
  cdp = connect(target.webSocketDebuggerUrl);
  await cdp.ready;
  await cdp.send('Page.enable');
  await cdp.send('Runtime.enable');
  await cdp.send('Page.addScriptToEvaluateOnNewDocument', {
    source: 'try {' +
      `localStorage.setItem('ops-api-base', ${JSON.stringify(origin)});` +
      "sessionStorage.setItem('ops-refresh', JSON.stringify({ t: 'stub', s: 'adm_1' }));" +
      '} catch (e) {}'
  });
});

after(async () => {
  if (cdp) cdp.close();
  if (browser) {
    const gone = new Promise((done) => browser.once('exit', done));
    browser.kill();
    await Promise.race([gone, new Promise((r) => setTimeout(r, 5000))]);
  }
  server.close();
  /* Chrome is still writing its profile out as it shuts down, and the runner
     discards RUNNER_TEMP either way, so failing to remove it is not a reason
     to fail a test about layout. */
  try {
    if (profile) fs.rmSync(profile, { recursive: true, force: true, maxRetries: 20, retryDelay: 150 });
  } catch (e) { /* the runner sweeps it up */ }
});

/* The two widths this file has something to say about: a phone and plain
   desktop. */
const SHIP_375 = { key: 'ship/375', url: '/ops/releases.html', width: 375, theme: 'dark', ready: '.pipe-step.done' };
const SHIP_1280 = { key: 'ship/1280', url: '/ops/releases.html', width: 1280, theme: 'dark', ready: '.pipe-step.done' };

async function show(state) {
  if (showing === state.key) return;
  await cdp.send('Emulation.setDeviceMetricsOverride', {
    width: state.width, height: 900, deviceScaleFactor: 1, mobile: false
  });
  if (themeScript) await cdp.send('Page.removeScriptToEvaluateOnNewDocument', { identifier: themeScript });
  themeScript = (await cdp.send('Page.addScriptToEvaluateOnNewDocument', {
    source: `try { localStorage.setItem('ops-theme', ${JSON.stringify(state.theme)}); } catch (e) {}`
  })).identifier;
  await cdp.send('Page.navigate', { url: origin + state.url });
  await waitFor("document.body.classList.contains('is-ready')", `the shell on ${state.url}`);
  await waitFor(`document.querySelector(${JSON.stringify(state.ready)})`, `${state.ready} at ${state.width}`);
  await waitFor(`document.documentElement.getAttribute('data-theme') === ${JSON.stringify(state.theme)}`,
    `the ${state.theme} theme`);
  showing = state.key;
}

/* =============== Stadiora/Aria#10826 — the release track ================== */

/* The anchor for the three vertical-rail tests is the
   `@media (max-width: 560px)` block at the foot of
   ops/assets/pane-releases-v2.css. Delete it and the track falls back to the
   2x2 grid that shipped. */

test('at 375 the four stages are one column, not two rows of two', async () => {
  await show(SHIP_375);
  const seen = await evaluate(`(() => {
    const track = document.querySelector('.pipe-track');
    const steps = [...track.children].map((li) => {
      const box = li.getBoundingClientRect();
      return { label: li.querySelector('.pipe-label').textContent,
        top: Math.round(box.top), left: Math.round(box.left) };
    });
    return { count: steps.length,
      rows: [...new Set(steps.map((s) => s.top))].length,
      columns: [...new Set(steps.map((s) => s.left))].length,
      labels: steps.map((s) => s.label) };
  })()`);

  /* Derived from the track rather than typed, so a fifth stage cannot make
     this assertion quietly weaker than it reads. */
  assert.equal(seen.rows, seen.count,
    `all ${seen.count} stages should sit on their own row at 375: ${JSON.stringify(seen.labels)}`);
  assert.equal(seen.columns, 1, 'the stages should share one left edge at 375');
});

test('at 1280 the four stages are one row, not one column', async () => {
  await show(SHIP_1280);
  const seen = await evaluate(`(() => {
    const steps = [...document.querySelector('.pipe-track').children].map((li) => {
      const box = li.getBoundingClientRect();
      return { top: Math.round(box.top), left: Math.round(box.left) };
    });
    return { count: steps.length,
      rows: [...new Set(steps.map((s) => s.top))].length,
      columns: [...new Set(steps.map((s) => s.left))].length };
  })()`);

  /* The other arm. Turning the track vertical at every width would satisfy
     the test above and wreck the pane. */
  assert.equal(seen.rows, 1, 'the stages should share one row at 1280');
  assert.equal(seen.columns, seen.count, 'each stage should have its own column at 1280');
});

test('at 375 the rail runs unbroken from the first stage to the last', async () => {
  await show(SHIP_375);
  const rails = await evaluate(`(() => {
    const steps = [...document.querySelector('.pipe-track').children];
    /* The ::before box is not an element, so it is reconstructed from the
       step's own border box and the resolved values — which is a resolution
       of the rendered value, not a read of the sheet.

       The bottom edge comes from the USED HEIGHT, not from the 'bottom'
       inset, and the difference is not pedantry. An absolutely positioned box
       with 'top', 'bottom' and 'height' all set is over-constrained, and CSS
       resolves that by ignoring 'bottom'. Deriving the run from 'bottom'
       therefore reports the rail the sheet asks for rather than the rail
       Chrome draws: deleting 'height: auto' from the '.done' rule collapses
       every rail to 3px on screen and left this test green, which is the
       false green the battery for this PR caught in its own author's work. */
    return steps.map((li, i) => {
      const box = li.getBoundingClientRect();
      const before = getComputedStyle(li, '::before');
      const node = li.querySelector('.pipe-node').getBoundingClientRect();
      const next = steps[i + 1] ? steps[i + 1].querySelector('.pipe-node').getBoundingClientRect() : null;
      const shown = before.display !== 'none';
      const railTop = box.top + parseFloat(before.top);
      const railBottom = railTop + parseFloat(before.height);
      return { label: li.querySelector('.pipe-label').textContent,
        last: i === steps.length - 1,
        shown,
        run: shown ? +(railBottom - railTop).toFixed(1) : 0,
        fromNode: shown ? +(railTop - node.bottom).toFixed(1) : null,
        toNextNode: (shown && next) ? +(next.top - railBottom).toFixed(1) : null,
        railCentre: shown ? +(parseFloat(before.left) + parseFloat(before.width) / 2).toFixed(2) : null,
        nodeCentre: +(node.left - box.left + node.width / 2).toFixed(2) };
    });
  })()`);

  for (const rail of rails) {
    if (rail.last) {
      assert.equal(rail.shown, false, 'the last stage should have no rail after it');
      continue;
    }
    assert.equal(rail.shown, true, `${rail.label} should carry a rail to the stage after it`);
    /* Continuity is the whole point: a rail that starts below the node it
       leaves or stops above the node it reaches draws a column of dashes,
       which is this sheet's own spelling for a stage nobody has got to. */
    assert.equal(rail.fromNode, 0, `${rail.label}: the rail should start at its node's edge`);
    assert.equal(rail.toNextNode, 0, `${rail.label}: the rail should reach the next node`);
    assert.ok(rail.run >= 15, `${rail.label}: a ${rail.run}px rail reads as a dot, not a connector`);
    assert.equal(rail.railCentre, rail.nodeCentre,
      `${rail.label}: the rail should run down the middle of the nodes`);
  }
});

test('at 375 no stage but the last has its rail switched off', async () => {
  await show(SHIP_375);
  const hidden = await evaluate(`(() => {
    const steps = [...document.querySelector('.pipe-track').children];
    return steps.map((li, i) => ({ label: li.querySelector('.pipe-label').textContent, i,
        off: getComputedStyle(li, '::before').display === 'none' }))
      .filter((s) => s.off && s.i !== steps.length - 1)
      .map((s) => s.label);
  })()`);

  /* The rule that shipped was `.pipe-step:nth-child(2)::before { display:
     none }` — the half-fix that hid the connector dangling off the end of the
     first row and left two progressions on screen. Naming the offenders
     rather than counting them makes the failure say which stage lost its
     rail. */
  assert.deepEqual(hidden, [], 'only the last stage may have no rail after it');
});

test('at 375 a stage that has not been reached still rails down the column', async () => {
  await show(SHIP_375);
  const seen = await evaluate(`(() => {
    /* The live fixture carries no 'todo' stage, so the class is put on a
       stage to resolve what the sheet would draw for one. Restored before the
       read returns, so no later test sees it. */
    const steps = [...document.querySelector('.pipe-track').children];
    const step = steps[0];
    const had = step.className;
    step.className = 'pipe-step todo';
    const cs = getComputedStyle(step, '::before');
    const out = { width: cs.width, height: cs.height, image: cs.backgroundImage,
      left: cs.left, top: cs.top, bottom: cs.bottom, right: cs.right };
    step.className = had;
    return out;
  })()`);

  await show(SHIP_1280);
  const wide = await evaluate(`(() => {
    const step = document.querySelector('.pipe-track').children[0];
    const had = step.className;
    step.className = 'pipe-step todo';
    const cs = getComputedStyle(step, '::before');
    const out = { width: cs.width, height: cs.height, image: cs.backgroundImage };
    step.className = had;
    return out;
  })()`);

  /* Vertical: a narrow strip taller than it is wide. The horizontal form was
     the other way round, so this fails if the 560 block does not apply. */
  assert.ok(parseFloat(seen.width) <= 4,
    `an unreached stage's rail should be a narrow vertical strip, saw ${seen.width} wide`);
  assert.ok(parseFloat(seen.height) > parseFloat(seen.width),
    `it should be taller than it is wide, saw ${seen.width} x ${seen.height}`);
  /* `right` is not readable here: getComputedStyle resolves `auto` to a used
     pixel value on a positioned element, so the assertion that the horizontal
     rail's `right` was unset has to be made through its consequence. Unset it
     is not, and the strip spans the step instead of the gutter — which is what
     the width above rules out. This binds the run: a rail under an unreached
     stage that is only a few pixels long reads as a gap, and four gaps down a
     column read as no rail at all. */
  assert.ok(parseFloat(seen.height) >= 15,
    `it should run a real distance, saw ${seen.height}`);
  /* The dashes have to run down the rail, not across it: the base rule's
     `90deg` on a 2px-wide vertical strip draws one dash filling the whole
     run — a solid line, which is this sheet's spelling for a stage that HAS
     been reached, so the rail would say the opposite of what it means.

     Bound through the resolved value and its other arm rather than by
     matching `180deg` in the text: 180deg IS the default direction, so Chrome
     serialises it away and the computed value carries no angle at all. A
     regex looking for the angle it was written with could never match, which
     is the same shape as a source grep that pins a string instead of a
     behaviour. 90deg is not the default, so it survives serialisation — the
     horizontal arm below is what gives this one its teeth. */
  assert.equal(/\d+deg|to (top|bottom|left|right)/.test(seen.image), false,
    `at 375 the dashes should run down the column, which is the default ` +
    `direction and carries no angle, saw ${seen.image}`);
  assert.match(wide.image, /90deg/,
    `at 1280 the same dashes should run along the row, saw ${wide.image}`);
  assert.notEqual(seen.image, wide.image,
    'the unreached rail should not be drawn the same way at both widths');
});
