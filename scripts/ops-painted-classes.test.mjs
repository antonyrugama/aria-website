/* Every stage class App releases writes is painted by a stylesheet it loads.
 *
 * WHY THIS FILE IS DIFFERENT FROM THE OTHER PANE TESTS
 *
 * The rest of scripts/*.test.mjs run the panes against scripts/ops-dom-harness.mjs,
 * a fake DOM with no cascade: it can say that an element carries a class and
 * cannot say whether anything paints it. That is the exact blind spot the defect
 * class lives in. Stadiora/Aria#10456 shipped a `is-selected` row on the users
 * pane that no rule matched — the selection was in the DOM, and invisible.
 * Stadiora/Aria#10646 is the same fault on App releases: a class written into the
 * DOM and painted by nothing, because ops.css defined it and a v2 pane loads
 * aria.css, shell-pane-v2.css and its own sheet, never ops.css.
 *
 * So this file drives real Chrome over the DevTools protocol and asserts on
 * RESOLVED values: computed styles, laid-out geometry, and the accessibility
 * tree. Nothing here reads a stylesheet as text. Asserting that a sheet CONTAINS
 * `.done { ... }` pins the string and not the painting, and would stay green
 * against a rule that is overridden, misspelled in the selector, or scoped to a
 * page the pane is not on.
 *
 * Every assertion binds BOTH arms: the value with the class, and the value the
 * same element takes when the class is removed and the page is laid out again.
 * A rule that is deleted from the stylesheet collapses the two, and the test
 * goes red. That is the mutation this file exists for, and the PR that added it
 * publishes the anchor and payload for each one.
 *
 * It needs a browser and fails closed without one: CHROME_PATH, or Chrome or
 * Chromium on one of the usual paths. The ops-pane-tests workflow's own comment
 * says its job uses only what ships with Node; that is still true of the client
 * below — node:test, node:http, the global WebSocket and fetch, no package —
 * but not of the browser, which this file launches and the others do not.
 */
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { stub, RELEASES } from './ops-api-stub.mjs';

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
let androidState = null;

function releasesVariant() {
  const payload = JSON.parse(JSON.stringify(RELEASES));
  const android = payload.platforms.find((p) => p.platform === 'android');
  android.tracks.find((t) => t.track === 'production').state = androidState;
  return { data: payload };
}

const server = http.createServer((req, res) => {
  const url = new URL(req.url, 'http://127.0.0.1');
  if (url.pathname.startsWith('/api/')) {
    const answer = (url.pathname.startsWith('/api/ops/releases') && androidState)
      ? releasesVariant()
      : stub(url.pathname);
    res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
    res.end(JSON.stringify(answer));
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

/* What the browser is currently showing. Tests are grouped by it so a run
   costs five page loads rather than one per test; a test asking for a state
   that is not up navigates, so the grouping is an optimisation and never a
   correctness assumption about the order tests run in. */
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
  /* The expression is evaluated inside a try because Page.navigate resolves as
     soon as the navigation STARTS: the document under it is whatever was there
     before, or a half-parsed new one with no body yet, and a probe that reaches
     through a null is a wait, not a failure. */
  const guarded = `(() => { try { return !!(${expression}); } catch (e) { return false; } })()`;
  for (let i = 0; i < 300; i++) {
    if (await evaluate(guarded)) return;
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error('timed out waiting for ' + what);
}

async function show(state) {
  if (showing === state.key) return;
  showing = null;
  androidState = state.android || null;

  await cdp.send('Emulation.setDeviceMetricsOverride', {
    width: state.width, height: 900, deviceScaleFactor: 1, mobile: false
  });

  /* theme.js decides the theme before first paint, out of localStorage, so the
     choice has to be in place before the document exists rather than set on a
     page that has already been laid out in the other one. */
  if (themeScript) await cdp.send('Page.removeScriptToEvaluateOnNewDocument', { identifier: themeScript });
  themeScript = (await cdp.send('Page.addScriptToEvaluateOnNewDocument', {
    source: `try { localStorage.setItem('ops-theme', ${JSON.stringify(state.theme)}); } catch (e) {}`
  })).identifier;

  await cdp.send('Page.navigate', { url: origin + state.url });
  await waitFor("document.body.classList.contains('is-ready')", 'the shell to boot ' + state.url);
  await waitFor(`document.documentElement.getAttribute('data-theme') === ${JSON.stringify(state.theme)}`,
    'the ' + state.theme + ' theme on ' + state.url);
  await waitFor(`document.querySelector(${JSON.stringify(state.ready)})`,
    state.ready + ' on ' + state.url);

  showing = state.key;
}

const SHIP_DARK = { key: 'ship/1280/dark', url: '/ops/releases.html', width: 1280, theme: 'dark', ready: '.pipe-step.done' };
const SHIP_MID = { key: 'ship/1280/dark/in-review', url: '/ops/releases.html', width: 1280, theme: 'dark', ready: '.pipe-step.todo', android: 'in_review' };
/* The same unreached stage at both widths the rail is drawn at and in both
   themes, for Stadiora/Aria#10834. At 560px and below the rail turns vertical
   and is written by a second rule, so a width the narrow block does not reach
   would leave that rule unjudged. */
const SHIP_TODO = [1280, 375].flatMap((width) => ['dark', 'light'].map((theme) => ({
  key: `ship/${width}/${theme}/in-review`, url: '/ops/releases.html', width, theme,
  ready: '.pipe-step.todo', android: 'in_review'
})));

/* Chromium's own answer to "what is composited behind this", the one DevTools'
   contrast readout uses. It resolves gradients and translucent stacks, which
   walking parentElement and reading background-color does not: every ancestor
   of a callout here reports a transparent background-color and the card behind
   it is a gradient. */
async function backdrop(selector) {
  /* Read twice around a frame and insist on the same answer: getBackgroundColors
     is resolved against what has been painted, so a read taken while the pane is
     still settling can report the surface a layer up and turn a contrast figure
     into a coin toss. */
  let last = null;
  for (let i = 0; i < 40; i++) {
    const now = await backdropOnce(selector);
    if (now && last && last.join() === now.join()) return now;
    last = now;
    await evaluate('new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)))');
  }
  throw new Error(`Chromium never settled on a backdrop for ${selector}`);
}

async function backdropOnce(selector) {
  const { root } = await cdp.send('DOM.getDocument', { depth: -1 });
  const { nodeId } = await cdp.send('DOM.querySelector', { nodeId: root.nodeId, selector });
  assert.ok(nodeId, `no element matches ${selector}`);
  const answer = await cdp.send('CSS.getBackgroundColors', { nodeId });
  /* An empty answer means Chromium has not painted the stack yet rather than
     that the element has no backdrop, so it is a reason to look again. */
  if (!answer.backgroundColors || !answer.backgroundColors.length) return null;
  return answer.backgroundColors.map(parseColour).reduce((under, over) => composite(under, over));
}

function parseColour(text) {
  let m = /^rgba?\(([^)]+)\)$/.exec(text);
  if (m) {
    const parts = m[1].split(/[\s,/]+/).filter(Boolean).map(Number);
    return [parts[0], parts[1], parts[2], parts[3] === undefined ? 1 : parts[3]];
  }
  m = /^color\(srgb ([^)]+)\)$/.exec(text);
  if (m) {
    const parts = m[1].split(/[\s/]+/).filter(Boolean).map(Number);
    return [parts[0] * 255, parts[1] * 255, parts[2] * 255, parts[3] === undefined ? 1 : parts[3]];
  }
  throw new Error('cannot read colour ' + text);
}

const composite = (over, under) => [0, 1, 2]
  .map((i) => over[i] * over[3] + under[i] * (1 - over[3])).concat(1);

const luminance = (colour) => {
  const channel = (v) => {
    const n = v / 255;
    return n <= 0.03928 ? n / 12.92 : Math.pow((n + 0.055) / 1.055, 2.4);
  };
  return 0.2126 * channel(colour[0]) + 0.7152 * channel(colour[1]) + 0.0722 * channel(colour[2]);
};

/* WCAG 2.2 relative contrast, with the ink composited onto the surface first so
   a translucent ink is measured as it is drawn rather than as it is written. */
function contrast(ink, surface) {
  const [light, dark] = [luminance(composite(ink, surface)), luminance(surface)]
    .sort((a, b) => b - a);
  return (light + 0.05) / (dark + 0.05);
}

const show3 = (colour) => `rgb(${colour.slice(0, 3).map(Math.round).join(' ')})`;

before(async () => {
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  origin = `http://127.0.0.1:${server.address().port}`;

  profile = fs.mkdtempSync(path.join(process.env.RUNNER_TEMP || os.tmpdir(), 'ops-painted-'));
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
  await cdp.send('DOM.enable');
  await cdp.send('CSS.enable');
  await cdp.send('Accessibility.enable');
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
  /* Chrome keeps writing its profile out as it shuts down, and on a CI runner
     it can still be doing so after the process has gone. The directory is
     inside RUNNER_TEMP and the runner discards it either way, so failing to
     remove it is not a reason to fail a test about stylesheets. */
  try {
    if (profile) fs.rmSync(profile, { recursive: true, force: true, maxRetries: 20, retryDelay: 150 });
  } catch (e) { /* the runner sweeps it up */ }
});

/* ===================== Stadiora/Aria#10646 — App releases ================= */

/* The anchor for all three of these is ops/assets/pane-releases-v2.css,
   `.pipe-step.done::before`. Delete that block and the done rail collapses onto
   the base `.pipe-step::before` rule, which is what shipped. */

test('a stage the build is past draws a different rail from one it has not reached', async () => {
  await show(SHIP_DARK);
  const rail = await evaluate(`(() => {
    const step = document.querySelector('.pipe-step.done');
    const read = () => {
      const s = getComputedStyle(step, '::before');
      return {
        height: s.height, left: s.left, right: s.right, top: s.top,
        background: s.backgroundColor
      };
    };
    const on = read();
    step.classList.remove('done');
    step.getBoundingClientRect();
    const off = read();
    step.classList.add('done');
    return { on, off };
  })()`);

  assert.notDeepStrictEqual(rail.on, rail.off,
    'the rail behind a done stage renders exactly as it does with the word `done` taken ' +
    'off the element, so `done` paints nothing — Stadiora/Aria#10646');
  assert.strictEqual(rail.on.height, '3px', 'a done stage should leave a 3px rail');
  assert.strictEqual(rail.off.height, '2px', 'without `done` the base 2px hairline is what is left');

  /* The rail is a shape before it is a colour: it is thicker, and it is drawn
     clear of both nodes instead of running under them. Weight and extent are
     what survive greyscale and forced colours; the tone on top agrees with the
     reading rather than carrying it. */
  assert.strictEqual(rail.on.left, '22px', 'the done rail should start where the 22px node ends');
  assert.strictEqual(rail.off.left, '11px', 'the base rail runs from the node centre');
  /* Both ends, not one. `.pipe-node` is a 16% tint rather than an opaque disc,
     so a rail that runs past the far node is drawn straight through its
     checkmark. Asserted as the resolved value rather than as a difference from
     the base rail, because the height and background differ anyway and an
     inequality would pass with this end unchanged. */
  assert.strictEqual(rail.on.right, '0px',
    `the done rail should stop at the next node's edge, and ends at ${rail.on.right}`);
  assert.strictEqual(rail.off.right, '-11px', 'the base rail runs on to the next node centre');
  /* And the third edge. A 3px rail replacing a 2px one keeps its centreline
     only by rising half a pixel; `9.5px` and `10px` are different strings, so
     the read above separates them on any machine and there is no reason to
     leave the declaration to the whole-rule payload. */
  assert.strictEqual(rail.on.top, '9.5px',
    `the thicker rail should sit half a pixel up to stay centred, and sits at ${rail.on.top}`);
  assert.strictEqual(rail.off.top, '10px', 'the base hairline sits on the 10px line');

  /* And it is opaque, where the base rail is 38% of the tone. Deleting only the
     background line of the rule would leave the height and still be caught. */
  assert.match(rail.on.background, /^rgb\(\d+, \d+, \d+\)$/,
    `the done rail should be the solid tone, and is ${rail.on.background}`);
  assert.notStrictEqual(rail.on.background, rail.off.background);
});

test('the three stage states draw three different rails in one pipeline', async () => {
  await show(SHIP_MID);
  const rails = await evaluate(`(() => {
    const track = document.querySelectorAll('.pipe-track')[1];
    const of = (cls) => {
      const step = track.querySelector('.pipe-step.' + cls);
      if (!step) return null;
      const s = getComputedStyle(step, '::before');
      return { height: s.height, background: s.backgroundColor, image: s.backgroundImage };
    };
    return { done: of('done'), now: of('now'), todo: of('todo') };
  })()`);

  assert.ok(rails.done && rails.now && rails.todo,
    'this fixture should put one stage in each state, and drew ' + JSON.stringify(rails));

  /* Three states, three rails, told apart without reference to hue: solid and
     3px, a 2px hairline, and a dash pattern. */
  assert.strictEqual(rails.done.height, '3px');
  assert.strictEqual(rails.now.height, '2px');
  assert.strictEqual(rails.todo.image.startsWith('repeating-linear-gradient'), true,
    'an unreached stage should draw a dashed rail, and drew ' + rails.todo.image);
  assert.strictEqual(rails.done.image, 'none',
    'a done stage should draw a solid rail, and drew ' + rails.done.image);

  /* Solid against washed, not one hue against another. Done stages are toned
     `ok` and the current stage takes the row's own tone, so two rails painted
     by the SAME base rule already differ in colour: comparing the two colours
     passes with the done rule's `background` line deleted and says nothing.
     What the rule actually does is replace a 38% wash with the tone itself, so
     the reading is alpha, and it holds whatever tone the row is in. */
  assert.strictEqual(parseColour(rails.done.background)[3], 1,
    'the done rail should be the solid tone, and is ' + rails.done.background);
  assert.ok(parseColour(rails.now.background)[3] < 1,
    'the base rail should stay a wash, and is ' + rails.now.background);
});

test('the done rail clears AA non-text contrast against the card behind it', async () => {
  await show(SHIP_DARK);
  const rail = parseColour(await evaluate(
    "getComputedStyle(document.querySelector('.pipe-step.done'), '::before').backgroundColor"));
  const card = await backdrop('.pipe-label');
  const ratio = contrast(rail, card);
  assert.ok(ratio >= 3, `the done rail is ${show3(rail)} on ${show3(card)} — the release ` +
    `card fill behind the pipeline — which is ${ratio.toFixed(2)}:1, under the 3:1 WCAG ` +
    '1.4.11 asks of a graphic that carries meaning');
});

/* Every colour a computed background-image names, in order. Chromium
   serialises a resolved color-mix() as color(srgb ...), and a token as rgb(). */
function coloursIn(image) {
  return (image.match(/rgba?\([^)]*\)|color\(srgb [^)]*\)/g) || []).map(parseColour);
}

/* Stadiora/Aria#10834. The dash colour is read out of the rule that paints it,
   and the surface is taken two ways: every stop of the fill on the card the
   pipeline sits in (a gradient's stops, or the one colour of a flat card), and
   Chromium's own composited backdrop, in case a tinted layer ever sits between
   the card and the rail. The worst of them is the one judged. */
test('the rail of a stage nobody has reached clears 3:1 against the card behind it', async () => {
  for (const state of SHIP_TODO) {
    await show(state);
    const seen = await evaluate(`(() => {
      const step = document.querySelector('.pipe-step.todo');
      const card = step.closest('.card');
      const page = getComputedStyle(document.body).backgroundColor;
      return {
        rail: getComputedStyle(step, '::before').backgroundImage,
        card: card ? getComputedStyle(card).backgroundImage : null,
        cardColour: card ? getComputedStyle(card).backgroundColor : null,
        page
      };
    })()`);
    /* A two-position stop may serialise as two stops of the same colour. */
    const inks = [...new Map(coloursIn(seen.rail).filter((c) => c[3] > 0)
      .map((c) => [c.join(), c])).values()];
    assert.strictEqual(inks.length, 1,
      `${state.key}: the unreached rail should dash one colour against transparent, and drew ` +
      seen.rail);
    assert.ok(seen.card, `${state.key}: the unreached stage is not inside a .card`);
    const page = parseColour(seen.page);
    const gradient = coloursIn(seen.card).map((c) => composite(c, page));
    const flat = parseColour(seen.cardColour);
    /* A card with no gradient is painted by its own background-color, and one
       that is transparent is the page behind it: reading that as the card would
       judge the rail against a surface it is not on. */
    assert.ok(gradient.length >= 2 || flat[3] > 0,
      `${state.key}: the card should be a gradient or a painted colour, and its ` +
      `background-image is ${seen.card} over ${seen.cardColour}`);
    const stops = gradient.length >= 2 ? gradient : [composite(flat, page)];
    const surfaces = [...stops, await backdrop('.pipe-step.todo .pipe-label')];
    const worst = surfaces
      .map((surface) => ({ surface, ratio: contrast(inks[0], surface) }))
      .reduce((a, b) => (a.ratio <= b.ratio ? a : b));
    assert.ok(worst.ratio >= 3, `${state.key}: the unreached rail is ${show3(inks[0])} at ` +
      `${inks[0][3]} alpha on ${show3(worst.surface)}, which is ${worst.ratio.toFixed(2)}:1, ` +
      'under the 3:1 WCAG 1.4.11 asks of the graphic that says a stage has not happened');
  }
});

/* The anchor for these two is ops/assets/pane-releases.js, in pipeTrack: the
   aria-current line and the .sr line beside it. */

test('a stage says which of the three states it is in to a reader who cannot see the rail', async () => {
  await show(SHIP_MID);

  /* Resolved from the accessibility tree, not from the markup. A visually
     hidden span is only worth anything if it is still announced, and the
     difference between `clip` and `display: none` is invisible in the DOM. */
  const { nodes } = await cdp.send('Accessibility.getFullAXTree', {});
  const spoken = nodes
    .filter((n) => n.role && n.role.value === 'StaticText' && n.name)
    .map((n) => n.name.value);
  assert.ok(spoken.includes('Done.'),
    'no accessibility node says a passed stage is done; the rail is then the only ' +
    'channel, and a screen reader has none');
  assert.ok(spoken.includes('Not reached.'),
    'no accessibility node says an unreached stage has not been reached');

  /* And the word costs no space on screen. */
  const hidden = await evaluate(`(() => {
    const sr = document.querySelector('.pipe-step.done .sr');
    const box = sr.getBoundingClientRect();
    return { width: box.width, height: box.height, display: getComputedStyle(sr).display };
  })()`);
  assert.ok(hidden.width <= 1 && hidden.height <= 1,
    `the hidden word occupies ${hidden.width}x${hidden.height}px on screen`);
  assert.notStrictEqual(hidden.display, 'none',
    'display:none would take it out of the accessibility tree as well as off the screen');
});

test('the stage the build is at is the only one marked as current', async () => {
  await show(SHIP_MID);
  /* A DOM assertion rather than an accessibility-tree one, and deliberately:
     Chromium's CDP accessibility serialisation does not report `current` as a
     property at all — this page's own sidebar marks its active link
     aria-current="page", the most ordinary use there is, and that does not
     appear in getFullAXTree either. The attribute is the API; the tree cannot
     be asked about it here. The two words above are what the accessibility
     tree does carry. */
  const marked = await evaluate(`(() => {
    const track = document.querySelectorAll('.pipe-track')[1];
    return [...track.querySelectorAll('.pipe-step')].map((step) => ({
      state: step.classList.contains('done') ? 'done'
        : step.classList.contains('now') ? 'now' : 'todo',
      current: step.getAttribute('aria-current')
    }));
  })()`);
  const current = marked.filter((step) => step.current === 'step');
  assert.strictEqual(current.length, 1, 'exactly one stage should be the current one');
  assert.strictEqual(current[0].state, 'now');
  assert.deepStrictEqual(
    marked.filter((step) => step.state !== 'now').map((step) => step.current),
    marked.filter((step) => step.state !== 'now').map(() => null),
    'no stage other than the current one should claim to be current');
});
