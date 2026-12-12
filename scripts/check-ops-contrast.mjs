/* WCAG AA contrast guard for the v2 operations shell — text, and focus rings.
 *
 * The token checks in check-ops-shell-v2.mjs pin every custom property to the
 * value the design writes, per theme. They cannot see a USAGE-SITE SWAP: a rule
 * that asks for the wrong token, where both tokens exist and both still hold
 * the value the design writes. Changing `.pill.acc` from `var(--cyan-ink)` to
 * `var(--cyan)` leaves every token resolving, every token holding its designed
 * value, both suites green — and the pill's text at 3.03:1 in light, under the
 * 4.5:1 AA needs for body text (Stadiora/Aria#10287).
 *
 * So this measures rendered pixels instead of names. For every visible
 * text-bearing element on the shell, in both themes and all four preview
 * states, it computes the contrast between the element's resolved text colour
 * and the topmost paint at that text with the glyphs lifted, and fails under
 * 4.5:1. That is WCAG AA for body text, applied to every site regardless of
 * type size: the large-text allowance is deliberately not implemented, for the
 * reasons at AA_RATIO below. That paint is the colour behind the glyphs only
 * while nothing paints ABOVE them; see NOT COVERED in ops/README.md.
 *
 * A SECOND SWEEP measures FOCUS INDICATORS against SC 1.4.11's 3:1, which is a
 * different comparison and not a fifth preview state: a ring is judged against
 * the surfaces BESIDE it, not the one behind it, and `outline-offset` decides
 * which those are. Positive, and the ring lands outside the control on
 * whatever the control sits on; negative, and it lands on the control itself.
 * Nothing here models that geometry — each control is photographed THREE
 * times: unfocused, focused, and focused again with the ring switched off.
 * The ring is the pixels the third photograph differs from the second in;
 * the surface it lands on is read from the third, where the ring is absent
 * but everything focus changed is present. An earlier version took only the
 * first two and read the surface from the unfocused one, which quietly
 * assumed focusing repaints nothing but the ring — false for any control
 * whose focus style also stands a glow down, and the count of controls where
 * it is false is now printed by every verbose run. See FOCUS_RATIO below,
 * Stadiora/Aria#10634 and Stadiora/Aria#10700. (ops/README.md's NOT COVERED
 * list still says focus rings are outside this check. That file belongs to
 * another agent's PR in this wave and was not edited here; the statement is
 * now too cautious rather than too generous.)
 *
 * Ported from the monorepo's docs/mocks/ops-dashboard-v2/scripts/
 * contrast-check.mjs, which took its own review rounds to become trustworthy.
 * Four things it learned are carried here rather than rediscovered:
 *
 *   1. MEASURE IN PLACE. Cloning a node to document.body drops every
 *      descendant selector styling it and every ancestor background, so the
 *      numbers come out wrong in both directions at once (monorepo #9691).
 *      Nothing here is cloned or re-parented.
 *
 *   2. DO NOT GUESS THE BACKGROUND FROM COMPUTED STYLES. This page is built on
 *      layered gradients and color-mix alpha, and no single ancestor holds the
 *      colour under the text — the surface behind a given word is a stack, not
 *      a value. Instead this takes a PLATE — a second screenshot of the same page
 *      with every glyph made transparent — and samples the rects of the
 *      element's own TEXT RUNS on it, not its box: a row that contains a chip
 *      is 12% chip and its words sit on none of it. That is the painted stack
 *      at the run, gradients and all, with no text pixels left to pull the
 *      average. It is the BACKDROP only while nothing paints over the glyphs:
 *      lifting the text cannot distinguish paint under it from paint on top of
 *      it, and over-paint moves the reported ratio the FLATTERING way. Not
 *      modelled, not refused, named in NOT COVERED.
 *
 *   3. A PARSER THAT CANNOT READ A COLOUR MUST SAY SO, NEVER SKIP. Chromium
 *      serialises color-mix() as `color(srgb r g b / a)`. The monorepo's parser
 *      understood only rgb(), so text sites were dropped in silence and some
 *      real AA failures went with them (monorepo #10255). parseColor here reads
 *      both, and anything else is REFUSED BY NAME and fails the run.
 *
 *   4. THE SAFE DIRECTION IS PER ROLE, NOT GLOBAL. "Assume opaque when the
 *      alpha is unresolvable" over-reports on a fill and HIDES a defect on an
 *      ink, because a faded ink read as solid clears AA. So an ink whose alpha
 *      this cannot resolve is refused rather than assumed. The matching
 *      backdrop refusal below is written and UNEXERCISED: Chromium returns
 *      this page's screenshot as PNG colour type 2, which has no alpha
 *      channel at all, so no mutation drives it. Read it as a guard on a
 *      decode path that could change, not as a mechanism this page proves.
 *
 * Usage:
 *   node scripts/check-ops-contrast.mjs               # serve, check, report
 *   node scripts/check-ops-contrast.mjs --self-test   # prove the tool only
 *   node scripts/check-ops-contrast.mjs --verbose     # per-pass site counts
 *
 * Chrome: CHROME_PATH, or the usual install locations. No package manager, no
 * dependency: the PNG decoder and the CDP client are in this file.
 */
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { inflateSync } from 'node:zlib';
import { spawn } from 'node:child_process';
import { pageReadiness } from './ops-page-ready.mjs';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SHELL = '/ops/shell-v2.html';
const THEMES = ['dark', 'light'];
const STATES = ['live', 'loading', 'empty', 'degraded'];
const VIEWPORT = { width: 1440, height: 1000 };

const MIME = {
  '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8', '.json': 'application/json',
  '.png': 'image/png', '.svg': 'image/svg+xml', '.ico': 'image/x-icon'
};

/* ---------------------------------------------------------------- server */

/* The shell reads no API and holds no session, so this serves files and
   nothing else. The one synthetic route is the self-test fixture, which is
   served rather than written to disk so that nothing about proving the tool
   can leak into what the tool measures. */
let fixtureHtml = '';

/* Self-test part G's page: six spellings of a nested browsing context, two
   author shadow roots, and five user-agent roots of which exactly one paints
   words no source reaches — so the three boundary censuses are proven by an
   executed assertion instead of by this comment. Served, not written to disk,
   for the same reason as the fixture above. The shell cannot reach five of the
   six frame spellings — its default-src 'none' blocks frame-src and
   object-src, and only about:srcdoc is exempt by spec — so this page is the
   only place they are exercised. */
const BOUNDARY_FRAG = '<!doctype html><html><body><p>framed text</p></body></html>';
const BOUNDARY_SVG =
  '<svg xmlns="http://www.w3.org/2000/svg" width="60" height="20"><text x="2" y="14">svg</text></svg>';
const BOUNDARY_HTML = `<!doctype html><html><head><meta charset="utf-8"><title>boundaries</title></head><body>
<iframe width="60" height="20" srcdoc="&lt;p&gt;srcdoc text&lt;/p&gt;"></iframe>
<iframe width="60" height="20" src="/__contrast-boundary-frag.html"></iframe>
<object type="text/html" data="/__contrast-boundary-frag.html" width="60" height="20"></object>
<embed type="text/html" src="/__contrast-boundary-frag.html" width="60" height="20">
<object type="image/svg+xml" data="/__contrast-boundary-frag.svg" width="60" height="20"></object>
<embed type="image/svg+xml" src="/__contrast-boundary-frag.svg" width="60" height="20">
<div id="shadowOpen"><template shadowrootmode="open">open root text</template></div>
<div id="shadowClosed"><template shadowrootmode="closed">closed root text</template></div>
<select><option>a user-agent root that must NOT be reported</option></select>
<input type="search" placeholder="a sourced placeholder that must NOT be reported">
<img alt="an empty user-agent root that must NOT be reported" width="20" height="20"
  src="data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7">
<input type="reset" style="display:none">
<input type="submit" style="width:0;height:0;padding:0;border:0">
<input type="file" id="uaUnsourced">
</body></html>`;

/* Self-test part H's page. Every case is a <button> because the focus sweep's
   census is a real focusable census, and each one is isolated by 150px of
   plain white so that one case's ring can never land on another case's paint.

   The two H2 cases are the point of the page: ONE ring declaration, one
   colour, one width, and two answers — 1.61:1 and 13.08:1 — decided entirely
   by the sign of outline-offset. A tool that reads the focused element's own
   background, or the page's, gives the same number twice and is wrong once. */
const FOCUS_HTML = `<!doctype html><html><head><meta charset="utf-8"><title>focus</title>
<style>
  html, body { margin: 0; background: #FFFFFF; }
  .case { margin: 150px; background: #FFFFFF; }
  button { appearance: none; -webkit-appearance: none; border: 0; padding: 0; margin: 0;
    width: 60px; height: 40px; font: 0/0 monospace; color: transparent; border-radius: 0; }
  .wrap { background: #FFFFFF; padding: 40px; width: 140px; }
  .h1 { background: #FFFFFF; }
  .h1:focus-visible { outline: 4px solid #767676; outline-offset: 6px; }
  .h2out, .h2in { background: #000000; }
  .h2out:focus-visible { outline: 4px solid #CCCCCC; outline-offset: 8px; }
  .h2in:focus-visible { outline: 4px solid #CCCCCC; outline-offset: -8px; }
  .h3, .h3:focus, .h3:focus-visible { background: #FFFFFF; outline: none; }
  .h4 { background: #FFFFFF; }
  .h4:focus-visible { outline: none; box-shadow: 0 0 0 4px #767676; }
  .h5 { background: #FFFFFF; }
  .h5:focus-visible { outline: 4px solid rgba(118, 118, 118, 0.5); outline-offset: 6px; }
  .h6 { background: #FFFFFF; }
  .h6:focus-visible { outline: 4px solid #767676; outline-offset: 60px; }
  .h8 { background: #FFFFFF; }
  .h8:focus-visible { outline: 4px solid #767676; outline-offset: 26px; }
  .h7wrap { background: #B0B0B0; padding: 4px; width: 60px; }
  .h7 { background: #000000; }
  .h7:focus-visible { outline: 4px solid #999999; outline-offset: -8px; }
  .h7far { width: 60px; height: 12px; background: #B0B0B0; margin-top: 4px; }
  .h7:focus-visible ~ .h7far { background: #A5A5A5; }
  .hdash { background: #FFFFFF; }
  .hdash:focus-visible { outline: 4px dashed #767676; outline-offset: 6px; }
  .hmot { background: #FFFFFF; outline: 4px solid #FFFFFF; outline-offset: 6px;
    transition: outline-color 3s linear; }
  .hmot:focus-visible { outline-color: #767676; }
  .caseflush { margin: 150px 150px 150px 0; background: #FFFFFF; }
  .hedge { background: #000000; }
  .hedge:focus-visible { outline: 4px solid #CCCCCC; outline-offset: 6px; }
  /* .hmove is the element that ARRIVES somewhere new on focus, parked 40px
     up and sliding into place. It used to be refused for exactly that. It is
     measured now, and that is the point of it: photographs 2 and 3 are both
     taken with the element already arrived, so the move is common-mode and
     subtracts out (Stadiora/Aria#10700, #10686).
     The 24px spread is solid rather than blurred so the surface beside the
     ring is a FLAT #000000 and the expected number is a constant rather than
     a sample off a blur gradient, which would differ between renderers. It
     sits inside .wrap's 40px padding, so the shadow never leaves the card. */
  .hmove { position: relative; top: -40px; background: #FFFFFF;
    box-shadow: 0 0 0 24px #000000; }
  .hmove:focus-visible { top: 0; outline: 4px solid #CCCCCC; outline-offset: 6px; }
  /* .hfloat is ops/assets/aria.css's .skip, reduced to the mechanism: an
     out-of-flow element painted OVER a sibling it does not own, so every
     point beside its ring belongs to something else. .hfloatunder covers the
     whole wrap, and .hfloat's ring band (6px out, 4px wide) lands entirely
     inside it, so the ownership sample comes back foreign on every point.
     Note what is NOT load-bearing here: .hfloat does not move. The refusal
     it pins is about whose surface the ring lands on, which is the reason
     .skip was never measurable and the move never was (Stadiora/Aria#10686). */
  .hfloatwrap { position: relative; width: 140px; height: 90px; background: #FFFFFF; }
  .hfloatunder { position: absolute; left: 0; top: 0; width: 140px; height: 90px;
    background: #B0B0B0; }
  .hfloat { position: absolute; left: 40px; top: 25px; z-index: 2; background: #FFFFFF; }
  .hfloat:focus-visible { outline: 4px solid #767676; outline-offset: 6px; }
  .h9wrap { position: relative; width: 140px; height: 60px; background: #CCCCCC; }
  .h9half { position: absolute; left: 0; top: 0; width: 70px; height: 60px; background: #FFFFFF; }
  .h9 { position: absolute; left: 50px; top: 18px; width: 40px; height: 24px; background: #FFFFFF; }
  .h9:focus-visible { outline: 4px solid #767676; outline-offset: 8px; }
  /* .hhalo is ops/assets/aria.css's .btn-primary, reduced to the mechanism:
     a halo standing down at the moment the ring goes up. The halo spreads
     20px, the ring lands 6px out and is 4px wide, so BOTH of the ring's
     immediate neighbours — 5px out and 11px out — are inside the halo and
     both are repainted by focusing. Nothing beside the ring is unchanged, so
     an adjacency taken over unchanged pixels has an empty sample. The colour
     under the halo is the card's own #FFFFFF, which is what makes the right
     answer a published one.

     The halo is painted EXACTLY the ring's own #767676, and that is
     load-bearing rather than tidy. It separates the two candidate
     definitions of "which pixels are the ring". Defining the ring as what
     FOCUSING changed, and ring-coloured, loses this ring entirely: where it
     lands, the halo was already #767676, so those pixels did not change and
     the pixels that did change went to white. Defining it as what the RING
     PAINTS — the second photograph against the third — finds it, because
     with the outline switched off that band is white. Both definitions agree
     on every other fixture here and on every control on the shell, so
     without this colour the old definition survives its own replacement. */
  .hhalo { background: #FFFFFF; box-shadow: 0 0 0 20px #767676; }
  .hhalo:focus-visible { box-shadow: none; outline: 4px solid #767676; outline-offset: 6px; }
  /* .hdeco is .hhalo run backwards, and it is the case Stadiora/Aria#10793
     names: a halo that goes UP with the ring rather than down. The ring
     lands 6px out and is 4px wide; the 12px spread reaches 12px out, so both
     of the ring's immediate neighbours - 5px out and 11px out - are halo
     rather than card. The halo is focus-painted decoration, and the third
     photograph leaves it standing, because that photograph suppresses
     outline and nothing else. So the surface reported for this ring is
     #EEEEEE, the decoration, and not the #FFFFFF card behind it.
     That is a KNOWN GAP pinned rather than a behaviour endorsed - see the
     third part of the NOT COVERED claim below for why every candidate fix
     is worse. Both readings clear 3:1, deliberately: the fixture exists to
     show WHICH surface is chosen, not to manufacture a finding. */
  .hdeco { background: #FFFFFF; }
  .hdeco:focus-visible { outline: 4px solid #767676; outline-offset: 6px;
    box-shadow: 0 0 0 12px #EEEEEE; }
  /* Expose one pixel of an inset ring at the document's left edge, where
     the surround has fewer pixels than an isolated pixel in mid-page. */
  .hstarved { background: #FFFFFF; clip-path: inset(16px 59px 23px 0); }
  .hstarved:focus-visible { outline: 1px solid #767676; outline-offset: -1px; }
  /* The ring touches white on both sides; a darker surface starts beyond
     those immediate neighbours. */
  .hnearby { background: #FFFFFF; box-shadow: 0 0 0 11px #FFFFFF, 0 0 0 16px #CCCCCC; }
  .hnearby:focus-visible { outline: 4px solid #767676; outline-offset: 6px; }
  /* .hclip is the fixture for Stadiora/Aria#10792, and it exists because the
     truncation gate has to see a ring the CHANGE MASK cannot.
     Geometry: the ring lands 26px out and is 4px wide, so its outer edge is
     30px out - past the first clip pad of 28px. Its halo is the RING'S OWN
     COLOUR and spreads 32px, so while unfocused every pixel the ring will
     later occupy is already #767676. Focusing swaps halo for ring at the same
     colour, so before and after are identical there and the change mask is
     blind to the whole ring. Only the third photograph, where the outline is
     off and the halo has gone, can see it.
     What makes the gate load-bearing rather than decorative: the two sides of
     the ring sit on DIFFERENT surfaces. Inside, 25px out, is .hclipmid's
     #FFFFFF; outside, 31px out, is .hclipouter's #EEEEEE. So a clip that
     truncates the ring drops the outer, worse surface and reports the inner,
     better one - 4.5426 instead of 3.9149. An optimistic answer from a
     shrunken sample, printed exactly like a healthy one. */
  .hclipouter { background: #EEEEEE; padding: 20px; width: 176px; }
  .hclipmid { background: #FFFFFF; padding: 28px; width: 60px; }
  .hclip { background: #FFFFFF; box-shadow: 0 0 0 32px #767676; }
  .hclip:focus-visible { box-shadow: none; outline: 4px solid #767676;
    outline-offset: 26px; background: #F5F5F5; }
  /* .hstub defeats the ring suppression on purpose: same !important, higher
     specificity. A page is allowed to do this, and when it does, the third
     photograph is not a photograph of the ring standing down — it is the
     same picture twice. Refused rather than measured. */
  .wrap .hstub:focus-visible { outline: 4px solid #767676 !important; outline-offset: 6px; }
  .hstub { background: #FFFFFF; }
</style></head><body>
<div class="case"><div class="wrap"><button class="h1"></button></div></div>
<div class="case"><div class="wrap"><button class="h2out"></button></div></div>
<div class="case"><div class="wrap"><button class="h2in"></button></div></div>
<div class="case"><div class="wrap"><button class="h3"></button></div></div>
<div class="case"><div class="wrap"><button class="h4"></button></div></div>
<div class="case"><div class="wrap"><button class="h5"></button></div></div>
<div class="case"><div class="wrap"><button class="hdash"></button></div></div>
<div class="case"><div class="wrap"><button class="hmot"></button></div></div>
<div class="case"><div class="wrap"><button class="h6"></button></div></div>
<div class="case"><div class="wrap"><button class="h8"></button></div></div>
<div class="case"><div class="wrap"><div class="h7wrap"><button class="h7"></button><div class="h7far"></div></div></div></div>
<div class="case"><div class="wrap"><div class="h9wrap"><div class="h9half"></div><button class="h9"></button></div></div></div>
<div class="case"><div class="wrap"><button class="hmove"></button></div></div>
<div class="case"><div class="wrap"><div class="hfloatwrap"><div class="hfloatunder"></div><button class="hfloat"></button></div></div></div>
<div class="case"><div class="wrap"><button class="hhalo"></button></div></div>
<div class="case"><div class="wrap"><button class="hdeco"></button></div></div>
<div class="caseflush"><button class="hstarved"></button></div>
<div class="case"><div class="wrap"><button class="hnearby"></button></div></div>
<div class="case"><div class="hclipouter"><div class="hclipmid"><button class="hclip"></button></div></div></div>
<div class="case"><div class="wrap"><button class="hstub"></button></div></div>
<div class="caseflush"><button class="hedge"></button></div>
</body></html>`;

const server = http.createServer((req, res) => {
  const url = new URL(req.url, 'http://127.0.0.1');
  const synthetic = {
    '/__contrast-self-test.html': [MIME['.html'], () => fixtureHtml],
    '/__contrast-boundary-test.html': [MIME['.html'], () => BOUNDARY_HTML],
    '/__contrast-focus-test.html': [MIME['.html'], () => FOCUS_HTML],
    '/__contrast-boundary-frag.html': [MIME['.html'], () => BOUNDARY_FRAG],
    '/__contrast-boundary-frag.svg': ['image/svg+xml', () => BOUNDARY_SVG]
  }[url.pathname];
  if (synthetic) {
    res.writeHead(200, { 'Content-Type': synthetic[0], 'Cache-Control': 'no-store' });
    res.end(synthetic[1]());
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

/* ------------------------------------------------------------------- CDP */

function chromePath() {
  const candidates = [
    process.env.CHROME_PATH, process.env.CHROME_BIN,
    '/usr/bin/google-chrome', '/usr/bin/google-chrome-stable',
    '/usr/bin/chromium', '/usr/bin/chromium-browser',
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    'C:/Program Files/Google/Chrome/Application/chrome.exe'
  ].filter(Boolean);
  for (const c of candidates) if (fs.existsSync(c)) return c;
  throw new Error('No Chrome or Chromium found. Set CHROME_PATH.');
}

async function devtoolsPort(profile) {
  const file = path.join(profile, 'DevToolsActivePort');
  for (let i = 0; i < 200; i++) {
    try {
      const port = Number(fs.readFileSync(file, 'utf8').split('\n')[0]);
      if (port > 0) return port;
    } catch { /* browser has not written it yet */ }
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error('Chrome never reported a DevTools port');
}

async function devtools(port, pathname, method) {
  for (let i = 0; i < 100; i++) {
    try {
      const res = await fetch(`http://127.0.0.1:${port}${pathname}`, { method });
      if (res.ok) return await res.json();
    } catch { /* browser not listening yet */ }
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error('Chrome never opened its DevTools endpoint');
}

function connect(url) {
  const ws = new WebSocket(url);
  let nextId = 0;
  const pending = new Map();
  const waiters = [];
  const seen = new Set();
  const listeners = [];
  ws.onmessage = (e) => {
    const m = JSON.parse(e.data);
    if (m.id !== undefined) {
      const p = pending.get(m.id);
      pending.delete(m.id);
      if (m.error) p.reject(new Error(JSON.stringify(m.error)));
      else p.resolve(m.result);
      return;
    }
    for (const listener of listeners) listener(m);
    seen.add(m.method);
    for (const w of waiters.splice(0)) w(m.method);
  };
  return {
    ready: new Promise((resolve, reject) => { ws.onopen = resolve; ws.onerror = reject; }),
    close: () => ws.close(),
    on(listener) { listeners.push(listener); },
    send(method, params = {}) {
      const id = ++nextId;
      ws.send(JSON.stringify({ id, method, params }));
      return new Promise((resolve, reject) => pending.set(id, { resolve, reject }));
    },
    once(method, timeoutMs = 30000) {
      if (seen.has(method)) return Promise.resolve();
      return new Promise((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error('timed out waiting for ' + method)), timeoutMs);
        const check = (m) => {
          if (m === method) { clearTimeout(timer); resolve(); }
          else waiters.push(check);
        };
        waiters.push(check);
      });
    },
    reset() { seen.delete('Page.loadEventFired'); }
  };
}

/* ------------------------------------------------------------------- PNG */

/* Minimal decoder for the 8-bit images Chromium's screenshots produce.
   Dependency-free on purpose: this guard has to run wherever node does, and
   this repo has no package manager. Returns RGBA bytes. */
function decodePNG(buf) {
  if (buf.readUInt32BE(0) !== 0x89504e47) throw new Error('not a PNG');
  let pos = 8;
  let width = 0, height = 0, depth = 0, colorType = 0, interlace = 0;
  const idat = [];
  let palette = null, trns = null;

  while (pos < buf.length) {
    const len = buf.readUInt32BE(pos);
    const type = buf.toString('ascii', pos + 4, pos + 8);
    const body = buf.subarray(pos + 8, pos + 8 + len);
    if (type === 'IHDR') {
      width = body.readUInt32BE(0);
      height = body.readUInt32BE(4);
      depth = body[8];
      colorType = body[9];
      interlace = body[12];
    } else if (type === 'PLTE') palette = Buffer.from(body);
    else if (type === 'tRNS') trns = Buffer.from(body);
    else if (type === 'IDAT') idat.push(Buffer.from(body));
    else if (type === 'IEND') break;
    pos += 12 + len;
  }

  if (depth !== 8) throw new Error(`unsupported PNG bit depth ${depth}`);
  if (interlace !== 0) throw new Error('interlaced PNG not supported');

  const channels = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 }[colorType];
  if (!channels) throw new Error(`unsupported PNG colour type ${colorType}`);

  const raw = inflateSync(Buffer.concat(idat));
  const bpp = channels;
  const stride = width * bpp;
  const out = Buffer.alloc(height * stride);

  /* Undo the per-scanline filters (PNG spec 9.2). */
  let rp = 0;
  for (let y = 0; y < height; y++) {
    const filter = raw[rp++];
    const line = raw.subarray(rp, rp + stride);
    rp += stride;
    const cur = out.subarray(y * stride, (y + 1) * stride);
    const prev = y > 0 ? out.subarray((y - 1) * stride, y * stride) : null;
    for (let x = 0; x < stride; x++) {
      const a = x >= bpp ? cur[x - bpp] : 0;
      const b = prev ? prev[x] : 0;
      const c = prev && x >= bpp ? prev[x - bpp] : 0;
      const v = line[x];
      let val;
      switch (filter) {
        case 0: val = v; break;
        case 1: val = v + a; break;
        case 2: val = v + b; break;
        case 3: val = v + ((a + b) >> 1); break;
        case 4: {
          const p = a + b - c;
          const pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c);
          val = v + (pa <= pb && pa <= pc ? a : pb <= pc ? b : c);
          break;
        }
        default: throw new Error(`unknown PNG filter ${filter}`);
      }
      cur[x] = val & 0xff;
    }
  }

  const data = new Uint8Array(width * height * 4);
  for (let i = 0, n = width * height; i < n; i++) {
    let r, g, b, a = 255;
    if (colorType === 0) { r = g = b = out[i]; }
    else if (colorType === 2) { r = out[i * 3]; g = out[i * 3 + 1]; b = out[i * 3 + 2]; }
    else if (colorType === 3) {
      const idx = out[i];
      r = palette[idx * 3]; g = palette[idx * 3 + 1]; b = palette[idx * 3 + 2];
      if (trns && idx < trns.length) a = trns[idx];
    } else if (colorType === 4) { r = g = b = out[i * 2]; a = out[i * 2 + 1]; }
    else { r = out[i * 4]; g = out[i * 4 + 1]; b = out[i * 4 + 2]; a = out[i * 4 + 3]; }
    data[i * 4] = r; data[i * 4 + 1] = g; data[i * 4 + 2] = b; data[i * 4 + 3] = a;
  }
  return { width, height, data };
}

/* ---------------------------------------------------------------- colour */

const srgbToLin = (c) => {
  const s = c / 255;
  return s <= 0.04045 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
};

const luminance = ({ r, g, b }) =>
  0.2126 * srgbToLin(r) + 0.7152 * srgbToLin(g) + 0.0722 * srgbToLin(b);

/* WCAG 2.x contrast ratio. Both colours must already be opaque. */
function contrast(fg, bg) {
  const a = luminance(fg), b = luminance(bg);
  const [hi, lo] = a > b ? [a, b] : [b, a];
  return (hi + 0.05) / (lo + 0.05);
}

/* Composite a possibly-translucent colour over an opaque one. */
function over(fg, bg) {
  const a = fg.a === undefined ? 1 : fg.a;
  return {
    r: fg.r * a + bg.r * (1 - a),
    g: fg.g * a + bg.g * (1 - a),
    b: fg.b * a + bg.b * (1 - a)
  };
}

/* Half a byte, in the 0..1 units `color(srgb …)` reports components in.

   The slack has to exist because Chromium's float round-trip through the
   mixing space overshoots for colours that are unambiguously IN gamut, and
   white itself does it: `color-mix(in srgb, oklch(1 0 0) 50%, white)` computes
   here to `color(srgb 0.999935 1.00003 1.00004)`. A gate at exactly 0..1
   refuses that, which means it refuses pure white and fails the run on a
   colour nothing is wrong with. `oklab` and `lab` overshoot the same way. How
   FAR they overshoot is not stated here; part F2 computes it from the
   browser's own serialisation and prints it as `overshootFloor`, because a
   magnitude typed into a comment is what Stadiora/Aria#10365 was. Both ends
   are pinned in part F2 rather than by this paragraph — the shape guards there
   bracket this constant from below, and a bound assertion caps it at one byte
   from above, because a window written in terms of itself is not a rounding
   allowance. The cap is a byte and not this half-byte on purpose: asserting
   the constant equals itself proves nothing.

   HOW FAR THIS CONSTANT MAY MOVE BEFORE SOMETHING GOES RED IS NOT WRITTEN
   DOWN, HERE OR IN F2. Part F2 works the band out from the browser's own
   serialisations, brackets each edge by calling the real gate either side of
   it, and prints the multiples. That is deliberate, and it is the whole of
   Stadiora/Aria#10365: the sentence this replaces said where a bound bit, the
   bound moved, and the sentence did not. A number a reader can rely on is a
   number this file computes at run time. */
const GAMUT_SLACK = 0.5 / 255;

/* The two serialisations getComputedStyle actually returns on this page.
   `color(srgb r g b / a)` is how Chromium writes a color-mix(), and its
   components are 0..1 floats rather than 0..255 bytes (CSS Color 4 §10) —
   reading them as bytes is not a dropped site but a wrong number, which is
   worse. Anything else returns null, and every caller turns null into a
   refusal by name rather than a skip.

   `color(srgb …)` is read only when its components are in gamut to within
   GAMUT_SLACK. Chromium does not clamp this serialisation, so a mix with a
   wide-gamut term hands back components outside 0..1 —
   `color-mix(in srgb, color(display-p3 1 0 0) 90%, white)` computes to
   `color(srgb 1.08372 -0.104021 -0.0350659)`, and scaling that by 255 invents
   the colour `#114-1B-9` and a confident ratio to go with it. It is refused
   instead. Chromium does clamp per channel when it PAINTS, so the pixel could
   be predicted, but that is a property of this rasteriser rather than of the
   stylesheet, and a predicted ink is the same confidently wrong number the
   paint-server refusal above exists to prevent. Carried across from the
   monorepo's oracle (Stadiora/Aria#10293).

   `slack` is a parameter so that part F2 can locate the window's edges by
   calling THIS gate either side of each candidate, rather than restating the
   comparison in the assertion and pinning a restatement. Every caller outside
   F2 takes the default. */
function parseColor(str, slack = GAMUT_SLACK) {
  const s = String(str).trim();
  const num = (t) => (/%$/.test(t) ? Number(t.slice(0, -1)) / 100 : Number(t));
  let m = s.match(/^rgba?\(([^)]+)\)$/i);
  if (m) {
    const parts = m[1].split(/[,\s/]+/).filter(Boolean);
    if (parts.length < 3) return null;
    const [r, g, b] = parts.slice(0, 3).map(Number);
    const a = parts.length > 3 ? num(parts[3]) : 1;
    if ([r, g, b, a].some((v) => Number.isNaN(v))) return null;
    return { r, g, b, a };
  }
  m = s.match(/^color\(\s*srgb\s+([^)]+)\)$/i);
  if (m) {
    const parts = m[1].split(/[\s/]+/).filter(Boolean);
    if (parts.length < 3) return null;
    const [r, g, b] = parts.slice(0, 3).map(num);
    const a = parts.length > 3 ? num(parts[3]) : 1;
    if ([r, g, b, a].some((v) => Number.isNaN(v))) return null;
    if ([r, g, b].some((v) => v < -slack || v > 1 + slack)) return null;
    /* Clamping is not the gate's job done twice. The gate lets a component
       through at 1.00003, and 1.00003 * 255 is 255.008 — a byte that cannot
       exist, fed to a luminance formula whose domain is 0..255. */
    const byte = (v) => Math.min(255, Math.max(0, v * 255));
    return { r: byte(r), g: byte(g), b: byte(b), a };
  }
  return null;
}

/* Why an ink cannot be resolved to the colour the glyphs are painted in, or
   null when it can.

   A paint server — `url("#g") rgb(238, 242, 247)` — is named before the parse
   is attempted. parseColor is anchored, so it would refuse this value anyway;
   what the url() test adds is the REASON, which is the difference between
   "teach the parser this syntax" and "this ink is a live reference that no
   parser can resolve". The anchoring is the load-bearing half: an unanchored
   rgb() regex matches the trailing FALLBACK, a colour that never paints, and
   hands back a confident wrong ratio — black glyphs reported against a
   near-white fallback is a 1:1 site read as 21:1. A wrong number is worse
   than an absent one, and part E of the self-test drives both halves. */
function unjudgeableReason(ink) {
  if (/^\s*url\(/.test(ink)) return 'paint-server fill';
  return parseColor(ink) ? null : 'unreadable ink syntax';
}

const hex = ({ r, g, b }) =>
  '#' + [r, g, b].map((v) => Math.round(v).toString(16).padStart(2, '0')).join('').toUpperCase();

/* ----------------------------------------------------------- measurement */

/* Every text site needs 4.5:1. WCAG's large-text allowance -- 3.0:1 at 24px,
   or at 18.66px bold -- is deliberately NOT implemented.

   Both of its numbers would have to come from getComputedStyle().fontSize,
   which is the size the stylesheet ASKED for and not the size the glyphs land
   at. Round 7 of this PR's review bought the weaker threshold with
   `font-size: 24px; transform: scale(.48)`, which renders glyphs NARROWER
   than the untouched 11.5px pill; round 8 then reproduced the identical
   output with `scale: .48` (an independent transform property Chromium keeps
   out of computed `transform`) and again with `font-size-adjust: .2`, which
   is not a transform at all. Each spelling was reachable from a stylesheet
   with no change to this file. Refusing them by name cost one round per
   spelling and closed nothing.

   So the allowance is gone rather than defended, and nothing here reads the
   rendered size. The cost is real and runs the safe way for an ink: text that
   WCAG AA would genuinely let sit at 3.0:1 fails this check. It costs 0 sites
   today -- with the allowance deleted the sweep still passes at 1636, and the
   lowest ratio it measures on any site is 4.89:1 -- and a site that
   ever earns it goes in KNOWN_BELOW_AA with an issue, where it is reconciled
   in both directions rather than granted silently. */
const AA_RATIO = 4.5;

/* The quantisation both sweeps sample surfaces at, in bytes per channel. One
   constant because there is one decision: how near two shades have to be
   before they are the same surface. */
const BUCKET = 8;

/* Every backdrop colour inside a rect on the plate, with the share of the box
   each one holds.

   Quantised into coarse buckets first, because the panel gradients spread a
   surface over dozens of near-identical shades and no single shade holds a
   majority — the modal shade of a gradient is noise, and a check that demands
   one dominant colour refuses every card on this page. Each bucket reports the
   MEAN of its real pixels, so bucketing decides which pixels to average and
   never rounds the answer itself.

   EVERY bucket is returned and every bucket counts, with no minimum share: a
   surface that covers a small part of a run is still painted under part of a
   letter. A floor here reads as housekeeping and behaves as a hole — at 5%, a
   1px stripe every 40px sank a site measuring 1.63:1 without a word. */
function sampleBackdrops(plate, rects, scale) {
  const counts = new Map();
  let translucent = 0;
  let total = 0;
  for (const rect of rects) {
    const x0 = Math.max(0, Math.round(rect.x * scale));
    const y0 = Math.max(0, Math.round(rect.y * scale));
    const x1 = Math.min(plate.width, Math.round((rect.x + rect.width) * scale));
    const y1 = Math.min(plate.height, Math.round((rect.y + rect.height) * scale));
    if (x1 <= x0 || y1 <= y0) continue;
    total += (x1 - x0) * (y1 - y0);
    for (let y = y0; y < y1; y++) {
      for (let x = x0; x < x1; x++) {
        const i = (y * plate.width + x) * 4;
        const r = plate.data[i], g = plate.data[i + 1], b = plate.data[i + 2];
        if (plate.data[i + 3] !== 255) translucent++;
        const key = ((r / BUCKET) | 0) * 65536 + ((g / BUCKET) | 0) * 256 + ((b / BUCKET) | 0);
        let e = counts.get(key);
        if (!e) counts.set(key, (e = { n: 0, r: 0, g: 0, b: 0 }));
        e.n++; e.r += r; e.g += g; e.b += b;
      }
    }
  }
  if (!total) return null;
  const all = [...counts.values()]
    .map((e) => ({ r: e.r / e.n, g: e.g / e.n, b: e.b / e.n, share: e.n / total }))
    .sort((a, b) => b.share - a.share);
  return { all: all, translucent: translucent / total };
}

/* ------------------------------------------------- focus indicators, 1.4.11

   A DIFFERENT COMPARISON from everything above, and the reason this is a
   second sweep rather than a fifth preview state. Text is judged ink against
   the surface BEHIND it; a focus ring is judged against the surfaces BESIDE
   it — SC 1.4.11 asks for 3:1 between the indicator and its adjacent
   colours. Nothing in the text sweep can answer that: `:focus-visible` paints
   nothing until something is focused, the ring is not a text node so COLLECT
   never sees it, and the plate that makes the text sweep honest would hide
   the ring's own pixels.

   Getting the ADJACENT SURFACE wrong is the classic error in this
   measurement, and it was made once already in the numbers on aria-website
   PR #72 before a reviewer caught it. `outline-offset` is why: a ring with a
   positive offset is painted OUTSIDE the element's border box, so on a
   flush-fitting control it lands wholly on the parent's surface and never
   touches the element's own. A negative offset paints it inside, over the
   element. The same declaration therefore has to be judged against two
   different colours depending on one number in a stylesheet, and no amount
   of reading `background-color` off the focused element answers it.

   So nothing here models geometry. The ring is found by PHOTOGRAPHING the
   same clip twice, unfocused and focused, and looking at which pixels moved.
   Whatever the offset does, the pixels are where they are.

   The two roles run the conservative direction the OTHER way round, which is
   the lesson this file already carries for inks and fills:

     the ring is an INK. An indicator this tool cannot resolve exactly — a
       translucent outline colour, an indicator that is not an outline at all,
       a computed outline that paints no pixel — is REFUSED BY NAME. Assuming
       it opaque would invent a ratio in the flattering direction.

     the adjacent surface is a FILL. Every bucket beside the ring counts, the
       WORST one decides, and a surface holding a small share of the ring's
       perimeter is still a place the ring disappears against. */
const FOCUS_RATIO = 3;

/* How far around the element to photograph, in CSS px, smallest first. The
   clip has to contain the whole indicator AND a margin of the surfaces it
   sits on, so every candidate is checked for the changed region touching its
   own edge and the next size is tried when it does. The last entry is the
   whole document, where there is nothing beyond the clip to have missed. */
const FOCUS_PADS = [28, 120, Infinity];

/* Chebyshev radius, in device pixels, for "beside the ring".
   One, because one is what adjacent means. The pixels between the ring and
   its surface on a curved corner are blends of the two, and they are excluded
   from BOTH sides — a blend is neither the indicator nor the thing it has to
   contrast with, and averaging it into either moves the answer towards a pass.
   Sampling further than this reads a surface through the ring rather than
   beside it. */
const FOCUS_ADJACENT_RADIUS = 1;

/* Below this many pixels of surface beside the ring there is nothing to take a
   worst-of over, so the site is refused instead of judged on a handful of
   corner pixels. How much headroom the shell actually has over this floor is
   not stated here — a number typed in a comment is exactly what
   Stadiora/Aria#10365 was. The run prints the thinnest sample it took. */
const FOCUS_MIN_ADJACENT = 8;
/* Calibrated between two measured populations rather than picked. The
   multiples are NOT written here, because a multiple written beside a
   literal is the thing that drifts: F3 computes them from these three
   constants and fails if the floor leaves the band. */
/* The fixture whose ring only fits in a whole-document clip. Named ONCE, as
   a value, because the NOT COVERED paragraph below argues from it and a
   fixture name written into prose drifts: that paragraph said `.hwide`,
   which has never existed in this file. H interpolates this constant into
   the sentence it prints, and asserts the same fixture measures at pad
   `whole document`, so the claim and the fixture cannot come apart. */
const WHOLE_DOC_FIXTURE = 'hedge';
const SETTLE_QUIET_CEILING = 17;
const SETTLE_DEFECT_FLOOR = 29719;
const FOCUS_SETTLE_FLOOR = 512;
const FOCUS_SETTLE_TRIES = 3;

/* Pixels whose RGB differs between two equally-sized shots; -1 if they are
   not the same size, which the caller already has a refusal for. */
function shotDiffPx(a, b) {
  if (!a || !b || a.width !== b.width || a.height !== b.height) return -1;
  let n = 0;
  for (let q = 0; q < a.data.length; q += 4) {
    if (a.data[q] !== b.data[q] || a.data[q + 1] !== b.data[q + 1] ||
        a.data[q + 2] !== b.data[q + 2]) n++;
  }
  return n;
}

/* Group a list of [r,g,b] pixels into surfaces the same way sampleBackdrops
   groups a rect, and for the same reason: a gradient is one surface spread
   over dozens of shades. Mean of the real pixels per bucket, every bucket
   returned, no minimum share. */
function bucketPixels(px) {
  const counts = new Map();
  for (const [r, g, b] of px) {
    const key = ((r / BUCKET) | 0) * 65536 + ((g / BUCKET) | 0) * 256 + ((b / BUCKET) | 0);
    let e = counts.get(key);
    if (!e) counts.set(key, (e = { n: 0, r: 0, g: 0, b: 0 }));
    e.n++; e.r += r; e.g += g; e.b += b;
  }
  return [...counts.values()]
    .map((e) => ({ r: e.r / e.n, g: e.g / e.n, b: e.b / e.n, n: e.n }))
    .sort((a, b) => b.n - a.n);
}

/* Transitions and animations off, through CSSOM rather than a <style> tag:
   the page's CSP has no 'unsafe-inline', so an injected stylesheet element is
   blocked and would fail silently. `--force-prefers-reduced-motion` is NOT
   enough — it sets the media query, and a transition not written behind that
   query still runs. Photographs of the same element taken at different
   moments mid-transition differ in pixels that have nothing to do with the
   indicator. */
const NO_MOTION = `(() => {
  const s = new CSSStyleSheet();
  s.replaceSync('*, *::before, *::after { transition: none !important; animation: none !important; }');
  document.adoptedStyleSheets = [...document.adoptedStyleSheets, s];
  return JSON.stringify({ sheets: document.adoptedStyleSheets.length });
})()`;

/* Everything a keyboard could put a focus ring on, tagged so the measurement
   below can find each one again after a navigation-free re-query. Elements
   that paint nothing (display:none, zero box, disabled) are not focus sites;
   everything else is, including tabindex="-1", which a script can focus even
   though Tab does not reach it. */
const FOCUS_CANDIDATES = `(() => {
  const SEL = 'a[href],button,input,select,textarea,summary,[tabindex],[contenteditable]';
  const out = [];
  let i = 0;
  for (const el of document.querySelectorAll(SEL)) {
    const cs = getComputedStyle(el);
    const r = el.getBoundingClientRect();
    if (cs.display === 'none' || cs.visibility === 'hidden' || el.disabled) continue;
    if (r.width < 1 || r.height < 1) continue;
    el.setAttribute('data-focus-site', String(i));
    /* Something a human can find the control by, in the order the control
       itself prefers: its own words, then its accessible name, then the words
       a user-agent root paints for it, then its id. An empty string here
       would make a freeze entry unreadable and two different inputs
       indistinguishable. */
    const label = (el.textContent || '').replace(/\\s+/g, ' ').trim() ||
      (el.getAttribute('aria-label') || '').trim() ||
      (el.getAttribute('placeholder') || '').trim() ||
      (el.getAttribute('title') || '').trim() ||
      (el.id ? '#' + el.id : '');
    out.push({
      i,
      tag: el.tagName.toLowerCase(),
      cls: typeof el.className === 'string' ? el.className.trim() : '',
      tabindex: el.getAttribute('tabindex'),
      text: label.slice(0, 40)
    });
    i++;
  }
  return JSON.stringify(out);
})()`;

/* Elements that paint their own text, with everything needed to judge them.
   A string because CDP evaluates expressions, not functions. */
const COLLECT = `(() => {
  const out = [];
  const seen = new Set();
  for (const el of document.querySelectorAll('*')) {
    /* Only elements with their own text, so a wrapper is not credited with its
       children's glyphs and then measured over the wrong box. */
    let text = '';
    for (const node of el.childNodes) if (node.nodeType === 3) text += node.nodeValue;

    /* Form controls paint text that is in no child text node of theirs: a
       closed <select> reports its option through .selectedOptions, and a
       placeholder is a pseudo-element with no node at all. Both are primary UI
       text, measured over the control's own box, which is where the glyphs
       are. */
    let pseudo = null;
    if (el.tagName === 'SELECT') {
      text = (el.selectedOptions[0] || {}).textContent || '';
    } else if (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA') {
      if (el.value) text = el.value;
      else if (el.placeholder) { text = el.placeholder; pseudo = '::placeholder'; }
    }

    text = text.replace(/\\s+/g, ' ').trim();
    if (!text) continue;

    const cs = getComputedStyle(el);
    /* ::placeholder carries its own colour, which is the whole reason it needs
       its own reading: the control's computed colour is a different value. */
    const inkStyle = pseudo ? getComputedStyle(el, pseudo) : cs;
    if (cs.visibility === 'hidden' || cs.display === 'none' || Number(cs.opacity) === 0) continue;
    const rect = el.getBoundingClientRect();
    /* A box smaller than a glyph is how this page spells "not shown" — .sr
       clips its text to 1x1 and paints nothing. display: contents produces
       the SAME zero rect and means the opposite: no box of its own while its
       text paints in full. Told apart by name, not merged — the run rects
       hand back .sr at its full text width, so gating on them instead would
       walk the clipped text straight into the sweep.

       Only display: contents is named here. Other ways to have no box while
       text paints (a zero-sized block with overflow: visible, for one) are
       still dropped in silence; see NOT COVERED. */
    const boxless = (rect.width < 2 || rect.height < 2) && cs.display === 'contents'
      ? 'display: contents — no box of its own, and its text paints in full'
      : null;
    if (!boxless && (rect.width < 2 || rect.height < 2)) continue;
    /* offsetParent is an HTMLElement member and is undefined — not null — on
       every SVGElement, so gating SVG on it drops every chart label. For SVG
       the display, visibility, opacity and rect gates above cover the same
       ground. */
    const isSvg = el.namespaceURI === 'http://www.w3.org/2000/svg';
    if (!boxless && !isSvg && !el.offsetParent && cs.position !== 'fixed') continue;

    /* Parked off the canvas — a skip link at left:-9999px until it takes
       focus. It paints nowhere the screenshot covers, so there is no backdrop
       to sample and a refusal here would be noise about a box that is not on
       the page. Its focused state is NOT measured; see NOT COVERED. */
    const ax = rect.x + window.scrollX, ay = rect.y + window.scrollY;
    const docW = document.documentElement.scrollWidth;
    const docH = document.documentElement.scrollHeight;
    if (!boxless && (ax + rect.width <= 0 || ay + rect.height <= 0 || ax >= docW || ay >= docH)) continue;

    const key = el.tagName + (pseudo || '') + ':' + rect.x + ':' + rect.y + ':' + text;
    if (seen.has(key)) continue;
    seen.add(key);

    /* WCAG 1.4.3 exempts text that is part of an inactive component. Counted
       rather than dropped, so nothing escapes the sweep by being marked
       disabled without anyone noticing.

       :disabled alone is NOT enough, and round 7 of this PR's review proved
       it: <fieldset disabled> is both an element HTML lets be disabled and a
       container, so closest(':disabled') reaches every descendant and one
       attribute took 56 status badges out of the sweep, the issue's own
       headline 3.03:1 defect among them. Those badges are neither inactive
       nor controls. So the nearest :disabled ancestor-or-self must ALSO be a
       control that paints its own text. fieldset and form are deliberately
       absent from that list; they are containers, and WCAG 1.4.3 exempts a
       component, not everything inside a box. aria-disabled is absent too: it
       describes a component that is still operable and still meant to be
       read. */
    const CONTROL = ['button', 'input', 'select', 'textarea', 'option', 'optgroup'];
    const disabledHost = el.closest(':disabled');
    const inactive = !!disabledHost &&
      CONTROL.includes(disabledHost.tagName.toLowerCase());

    /* String comparisons rather than a regex: this probe is a template literal,
       so a backslash here is read twice and a regex written the obvious way
       silently matches something else. */
    const paintsOwn = (st) => st.backgroundImage !== 'none' ||
      (st.backgroundColor !== 'rgba(0, 0, 0, 0)' && st.backgroundColor !== 'transparent');
    const nameOf = (n) => n.tagName.toLowerCase() +
      ((n.getAttribute('class') || '') ? '.' + n.getAttribute('class').trim().split(' ')[0] : '');

    /* Properties other than colour and opacity that decide the pixel a glyph
       paints. This tool models exactly two channels, so each of these is
       REFUSED by name rather than approximated: under any of them the ink
       still computes to the designed colour while the page paints something
       else, and reporting the designed colour is the flattering direction for
       an ink. Refusals fail the run, with no exception: WCAG 1.4.3's
       inactive-component exemption is now applied AFTER the refusal check, so
       a disabled control whose text is painted by something unmodelled is
       reported, not waved through.

       Not a list of everything CSS can do to a glyph — a list of what this
       tool will not stand behind, and it does not close. mask-image and
       clip-path are two more ways to spell a fade and are NOT here: they are
       neither modelled nor refused, and text under one is measured as though
       it were painted in full. Named in NOT COVERED rather than added, because
       enumerating CSS is the losing half of this trade. backdrop-filter is a
       deliberate omission of a different kind: it alters the backdrop, which
       the screenshot samples correctly. */
    const unmodelled = (st, n) => {
      if (st.filter && st.filter !== 'none') {
        return 'filter "' + st.filter + '" on ' + nameOf(n);
      }
      if (st.mixBlendMode && st.mixBlendMode !== 'normal') {
        return 'mix-blend-mode "' + st.mixBlendMode + '" on ' + nameOf(n);
      }
      const sw = parseFloat(st.webkitTextStrokeWidth);
      if (Number.isFinite(sw) && sw > 0) {
        return '-webkit-text-stroke ' + st.webkitTextStrokeWidth + ' on ' + nameOf(n);
      }
      /* SVG paint is fill THEN stroke, and stroke is the SVG spelling of the
         property above. This one completes the model the tool already
         declares for SVG — ink from fill, alpha from fill-opacity — rather
         than reaching outside it. Only on the text element: stroke inherits,
         so an ancestor that sets it is already visible here. */
      if (n.namespaceURI === 'http://www.w3.org/2000/svg' &&
          st.stroke && st.stroke !== 'none' &&
          st.stroke !== 'rgba(0, 0, 0, 0)' && st.stroke !== 'transparent' &&
          parseFloat(st.strokeWidth) > 0) {
        return 'SVG stroke ' + st.stroke + ' at ' + st.strokeWidth + ' on ' + nameOf(n);
      }
      /* ::first-line and ::first-letter repaint an element's OWN text — no
         new text node, no new box, no change to the site count, and the
         plate lifts them correctly because its transparent fill inherits in.
         So nothing else here can see them: the ink read asks the element,
         which still says the designed colour, while the page paints the
         pseudo-element's. Compared as VALUES rather than scanned for as
         rules, and checked on every ancestor too, because first-line styles
         propagate into inline descendants and getComputedStyle reports them
         only on the block that owns the rule.

         Measured, not assumed: -webkit-text-fill-color does NOT apply through
         either pseudo-element in Chromium (glyphs stay the element's colour),
         so color is the whole channel here — and reading
         webkitTextFillColor || color on BOTH sides keeps an element-level
         fill colour, which does win, from reading as a difference. */
      if (n.namespaceURI !== 'http://www.w3.org/2000/svg') {
        const own = st.webkitTextFillColor || st.color;
        for (const pe of ['::first-line', '::first-letter']) {
          const ps = getComputedStyle(n, pe);
          const pink = ps.webkitTextFillColor || ps.color;
          if (pink && own && pink !== own) {
            return pe + ' repaints this text ' + pink + ' where ' + nameOf(n) +
              ' asks for ' + own;
          }
        }
      }
      return null;
    };

    let alphaChain;
    /* The ink is read from the pseudo-element, and so are the things that can
       make that reading a lie. opacity, filter, mix-blend-mode and
       -webkit-text-stroke all apply to ::placeholder in Chromium and all leave
       the ELEMENT reporting the defaults, so neither unmodelled(cs, el) nor
       the alpha chain below — both of which walk the element and its
       ancestors — can see any of them. Refused rather than modelled, the
       disposition every other unmodelled painter gets. Round 11 of this PR's
       review demonstrated the first two: opacity: .28 on the shell's one
       ::placeholder rule takes the glyphs from 5.86:1 to 1.50:1 and the sweep
       exited 0 at its full 1632. */
    let pseudoPaint = null;
    if (pseudo) {
      const po = Number(inkStyle.opacity);
      const psw = parseFloat(inkStyle.webkitTextStrokeWidth);
      if (Number.isFinite(po) && po !== 1) pseudoPaint = 'opacity ' + inkStyle.opacity;
      else if (inkStyle.filter && inkStyle.filter !== 'none') pseudoPaint = 'filter "' + inkStyle.filter + '"';
      else if (inkStyle.mixBlendMode && inkStyle.mixBlendMode !== 'normal') pseudoPaint = 'mix-blend-mode "' + inkStyle.mixBlendMode + '"';
      else if (Number.isFinite(psw) && psw > 0) pseudoPaint = '-webkit-text-stroke ' + inkStyle.webkitTextStrokeWidth;
      if (pseudoPaint) pseudoPaint += ' on ' + nameOf(el) + pseudo;
    }
    let unmodelledPaint = pseudoPaint || unmodelled(cs, el);
    {
      let alpha = Number(cs.opacity);
      if (isSvg) {
        const fo = Number(inkStyle.fillOpacity);
        if (Number.isFinite(fo)) alpha *= fo;
      }
      let surface = null;
      /* The innermost thing at or below the current ancestor that paints a
         surface the glyphs sit on. Group opacity composites a subtree as a
         unit: the glyphs blend with that surface FIRST and the pair is faded
         together, so the product below is the true glyph alpha only while no
         painter sits inside a fade. The painter need not be the faded element
         and need not be faded itself. */
      let painterInside = paintsOwn(cs) ? nameOf(el) : null;
      for (let a = el.parentElement; a; a = a.parentElement) {
        const acs = getComputedStyle(a);
        if (!unmodelledPaint) unmodelledPaint = unmodelled(acs, a);
        const paints = paintsOwn(acs);
        const ao = Number(acs.opacity);
        if (ao < 1) {
          alpha *= ao;
          const inside = painterInside || (paints ? nameOf(a) : null);
          if (inside && !surface) surface = inside + ' inside the fade on ' + nameOf(a);
        }
        if (paints && !painterInside) painterInside = nameOf(a);
      }
      alphaChain = { alpha: alpha, surface: surface };
    }

    const runs = [];
    if (!pseudo) {
      for (const node of el.childNodes) {
        if (node.nodeType !== 3 || !node.textContent.trim()) continue;
        const range = document.createRange();
        range.selectNodeContents(node);
        for (const rr of range.getClientRects()) {
          if (rr.width >= 1 && rr.height >= 1) {
            runs.push({
              x: rr.x + window.scrollX, y: rr.y + window.scrollY,
              width: rr.width, height: rr.height
            });
          }
        }
      }
    }

    out.push({
      tag: el.tagName.toLowerCase() + (pseudo || ''),
      /* SVG text is painted by fill, not by color. Reading color there reports
         the INHERITED ink while the glyphs paint something else — a wrong
         answer, not a missing one. And class on an SVGElement is an
         SVGAnimatedString, so it has to be read as an attribute or every SVG
         row prints a blank selector. */
      cls: (isSvg ? el.getAttribute('class')
        : (typeof el.className === 'string' ? el.className : '')) || '',
      text: text.length > 42 ? text.slice(0, 42) + '\\u2026' : text,
      /* -webkit-text-fill-color, not color: it beats color for the glyph
         interior and its initial value resolves to the same colour, so
         reading it is correct whether or not the page sets it. */
      color: isSvg ? inkStyle.fill : (inkStyle.webkitTextFillColor || inkStyle.color),
      /* The alpha the glyphs are actually composited at, not this element's
         own opacity. opacity does not inherit, so a fade on an ANCESTOR
         leaves cs.opacity at 1 here while the glyphs are painted through it —
         and reading an ink as solid is the flattering direction, which is the
         one that hides a defect. fill-opacity is the same channel for SVG
         text and is likewise not covered by opacity.

         Group opacity composites a subtree as a unit, so the product is exact
         only while nothing inside a fade paints a surface under the text.
         fadedSurface says whether something does; measureSites refuses those
         rather than reporting a number it cannot stand behind. */
      opacity: alphaChain.alpha,
      fadedSurface: alphaChain.surface,
      /* Set when this element or an ancestor uses a property that decides the
         painted glyph and that this tool does not model. Named, not guessed
         at: measureSites turns it into a refusal, and refusals fail the run. */
      unmodelledPaint: unmodelledPaint,
      /* Set when the element has no box to sample or gate on while its text
         is painted. measureSites refuses it; it is never dropped. */
      boxless: boxless,
      inactive: inactive,
      fontSize: parseFloat(inkStyle.fontSize) || parseFloat(cs.fontSize),
      rect: {
        x: rect.x + window.scrollX, y: rect.y + window.scrollY,
        width: rect.width, height: rect.height
      },
      /* One rect per line of this element's OWN text, from a Range over its
         direct text nodes — children's boxes excluded, wrapped lines kept
         apart. Empty for a ::placeholder, whose glyphs have no node to range
         over; the control's own box is the fallback there, and that is where
         a placeholder paints. ::before and ::after are not collected at all —
         GENERATED_TEXT fails the run on them instead. */
      rects: runs.length ? runs : [{
        x: rect.x + window.scrollX, y: rect.y + window.scrollY,
        width: rect.width, height: rect.height
      }]
    });
  }
  return JSON.stringify(out);
})()`;

/* Text this tool cannot reach: generated content.

   A ::before or ::after carrying words has no text node to range over and no
   box of its own that getBoundingClientRect will hand back, so the collector
   never sees it and the sweep would be silently short by one site. Rather
   than measure it badly, the run FAILS if the page paints any — an unreadable
   pseudo-element would otherwise ship with the sweep reporting the same
   "every site meets AA" it reports when there is none.

   ::marker is the third pseudo-element that paints text and it is censused
   too, by a different signal: its content computes to "normal" whatever the
   page says, and the words come from list-style-type. So the test is
   display: list-item with a list-style-type other than none.

   Three pseudo-elements CENSUSED — not a claim about how many can paint
   text. This tool meets three more elsewhere: ::placeholder is collected and
   READ from its own style (see inkStyle in COLLECT), and ::first-line and
   ::first-letter repaint the element's own text and are REFUSED by name in
   unmodelled(). Six handled, by three different mechanisms, and the list is
   not closed — ::selection, ::target-text and the highlight pseudos repaint
   text too and are neither censused, read nor refused. See NOT COVERED.

   `content: ''` — the decorative case this page actually uses for rings and
   glows — carries no text and is not flagged. */
const GENERATED_TEXT = `(() => {
  const found = [];
  const nameOf = (el) => el.tagName.toLowerCase() +
    ((el.getAttribute('class') || '') ? '.' + el.getAttribute('class').trim().split(' ').filter(Boolean).join('.') : '');
  for (const el of document.querySelectorAll('*')) {
    /* display is "list-item", or a two-value form like "inline list-item".
       Split on a literal space rather than a regex: this probe is a template
       literal, so a backslash class here would be read twice. */
    const own = getComputedStyle(el);
    if (own.display.split(' ').includes('list-item') &&
        own.listStyleType !== 'none' &&
        own.visibility !== 'hidden' && Number(own.opacity) !== 0) {
      found.push(nameOf(el) + '::marker paints ' + own.listStyleType);
    }
    for (const where of ['::before', '::after']) {
      const cs = getComputedStyle(el, where);
      const content = cs.content;
      if (!content || content === 'none' || content === 'normal') continue;
      if (cs.visibility === 'hidden' || cs.display === 'none' || Number(cs.opacity) === 0) continue;
      const quoted = [...content.matchAll(/"((?:[^"\\\\]|\\\\.)*)"/g)].map((m) => m[1]).join('');
      const computed = /counter\\(|counters\\(|attr\\(|open-quote|close-quote/.test(content);
      if (!quoted.trim() && !computed) continue;
      found.push(el.tagName.toLowerCase() +
        ((el.getAttribute('class') || '') ? '.' + el.getAttribute('class').trim().split(/\\s+/).join('.') : '') +
        where + ' paints ' + content);
    }
  }
  return JSON.stringify({ found: found.slice(0, 8), count: found.length });
})()`;

/* Hide every glyph so a screenshot shows the paint at each text run without
   the text itself -- what is behind the glyphs, plus anything painted over
   them, which this cannot tell apart. See NOT COVERED in ops/README.md.
   Colour and visibility do not affect layout, so the plate lines up with the
   real page pixel for pixel. */
const PLATE_CSS = `
  *, *::before, *::after {
    color: transparent !important;
    /* -webkit-text-fill-color beats color for the glyph INTERIOR, so a plate
       that clears only color leaves the glyphs painted wherever this is set —
       and PLATE_HOLDS, reading color, would report the plate held. */
    -webkit-text-fill-color: transparent !important;
    text-shadow: none !important;
    -webkit-text-stroke-color: transparent !important;
    caret-color: transparent !important;
  }
  /* ::placeholder is matched by none of the selectors above, and its own
     colour declaration beats the originating element's inherited transparent.
     Where a page sets that colour, placeholder glyphs paint ON the plate
     without this line -- the contamination the plate exists to prevent.
     PROVEN ON THE FIXTURE ONLY: self-test part C sets the colour explicitly,
     and deleting this line leaves the real shell's plate band byte-identical.
     Not because the shell sets no ::placeholder colour -- it does, at
     aria.css .field input::placeholder -- but because the * rule's inherited
     transparent text-fill beats that colour and already lifts those glyphs.
     A page that spells its placeholder ink as -webkit-text-fill-color on the
     pseudo-element instead would NOT be lifted by this line; that case is not
     covered. Fail-closed only for the colour spelling. PLATE_HOLDS cannot speak for it either: it iterates
     elements with their own text nodes, and a placeholder has none. */
  ::placeholder { color: transparent !important; }
  /* An SVG that contains text is a SURFACE that text sits on — its bars and
     areas are the backdrop for those labels — so hiding it wholesale would
     sample the card behind the chart instead of the mark the label sits on.
     Neutralise SVG text, which is painted by fill and untouched by the color
     rule above, keep chart geometry, and hide only text-free SVGs, which are
     decorative icons and pure foreground. */
  /* SVG paints fill THEN stroke, so clearing fill alone leaves a stroked
     label painting on the plate — glyph pixels in the very sample the plate
     exists to keep clean. A 2px stroke on a 10px label measured 71% of the
     sampled backdrop. */
  svg text { fill: transparent !important; stroke: none !important; }
  svg:not(:has(text)), img, canvas { visibility: hidden !important; }
`;

/* The page sets `style-src 'self'`, which blocks an injected <style> element
   outright. A constructable stylesheet is CSSOM rather than markup, so it
   applies where a <style> would be dropped — and if it is ever dropped too,
   the check below is what says so, rather than a plate with glyphs on it
   passing for a backdrop. */
const APPLY_PLATE = `(() => {
  const sheet = new CSSStyleSheet();
  sheet.replaceSync(${JSON.stringify(PLATE_CSS)});
  window.__contrastPlate = sheet;
  document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet];
  return JSON.stringify({ sheets: document.adoptedStyleSheets.length });
})()`;

const REMOVE_PLATE = `(() => {
  document.adoptedStyleSheets = document.adoptedStyleSheets
    .filter((s) => s !== window.__contrastPlate);
  delete window.__contrastPlate;
  return JSON.stringify({ sheets: document.adoptedStyleSheets.length });
})()`;

/* Did the plate actually take? A plate that silently failed to apply leaves
   glyphs in the screenshot, and glyph pixels in a backdrop sample move the
   ratio in whichever direction the ink happens to lie — it can hide a failure
   as easily as invent one. So every element the sweep is about to judge is
   asked, on the plated page, what colour it is painting its text in. */
const PLATE_HOLDS = `(() => {
  const lit = [];
  for (const el of document.querySelectorAll('*')) {
    let text = '';
    for (const node of el.childNodes) if (node.nodeType === 3) text += node.nodeValue;
    if (!text.trim()) continue;
    const cs = getComputedStyle(el);
    if (cs.visibility === 'hidden' || cs.display === 'none' || Number(cs.opacity) === 0) continue;
    const isSvg = el.namespaceURI === 'http://www.w3.org/2000/svg';
    /* Read the same channel the glyph interior is painted from, or this
       assertion answers about a property the page is not using. */
    const ink = isSvg ? cs.fill : (cs.webkitTextFillColor || cs.color);
    const transparent = (v) => v === 'rgba(0, 0, 0, 0)' || v === 'transparent' ||
      /^color\\(srgb [^)]*\\/ 0\\)$/.test(v);
    /* SVG text paints fill AND stroke. Asking only about fill answers about
       one of the two channels and reports the plate held while the other one
       is still painting glyphs into the backdrop sample. */
    const strokeLit = isSvg && cs.stroke && cs.stroke !== 'none' &&
      !transparent(cs.stroke) && parseFloat(cs.strokeWidth) > 0;
    const name = el.tagName.toLowerCase() +
      ((el.getAttribute('class') || '') ? '.' + el.getAttribute('class').trim().split(/\\s+/).join('.') : '');
    if (!transparent(ink)) lit.push(name + ' paints ' + ink);
    if (strokeLit) lit.push(name + ' strokes ' + cs.stroke + ' at ' + cs.strokeWidth);
  }
  return JSON.stringify({ lit: lit.slice(0, 8), count: lit.length });
})()`;

/* ------------------------------------------------------------------ run */

const args = process.argv.slice(2);
const verbose = args.includes('--verbose');
const selfTestOnly = args.includes('--self-test');
const failures = [];
const note = (m) => console.log('ok  ' + m);

await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
const origin = `http://127.0.0.1:${server.address().port}`;

const tempRoot = process.env.RUNNER_TEMP || process.env.TEMP || '/tmp';
const profile = fs.mkdtempSync(path.join(tempRoot, 'ops-contrast-'));

const browser = spawn(chromePath(), [
  '--headless=new', '--remote-debugging-port=0', `--user-data-dir=${profile}`,
  '--no-first-run', '--no-default-browser-check', '--no-sandbox',
  '--disable-gpu', '--disable-extensions', '--hide-scrollbars',
  '--force-device-scale-factor=1', '--force-prefers-reduced-motion', 'about:blank'
], { stdio: 'ignore' });

let cdp;
let initScript = null;

async function setTheme(theme) {
  if (initScript) {
    await cdp.send('Page.removeScriptToEvaluateOnNewDocument', { identifier: initScript });
  }
  const res = await cdp.send('Page.addScriptToEvaluateOnNewDocument', {
    source: `try { localStorage.setItem('ops-theme', ${JSON.stringify(theme)}); } catch (e) {}`
  });
  initScript = res.identifier;
  /* Emulated to the OPPOSITE of the stored theme: theme.js falls back to
     prefers-color-scheme when nothing is stored, so matching them would make a
     failed storage write look like a success. The theme that actually painted
     is asserted after every load. */
  await cdp.send('Emulation.setEmulatedMedia', {
    features: [{ name: 'prefers-color-scheme', value: theme === 'dark' ? 'light' : 'dark' }]
  });
}

let waitForPage;
async function load(url, { settle } = {}) {
  cdp.reset();
  await cdp.send('Page.navigate', { url });
  await cdp.once('Page.loadEventFired');
  if (settle !== undefined) await new Promise((r) => setTimeout(r, settle));
  else await waitForPage();
}

/* Every walk in this file — COLLECT, GENERATED_TEXT, PLATE_HOLDS — is a
   `document.querySelectorAll('*')`, and none of them enters a shadow root.
   Round 8 of this PR's review put a declarative shadow root on the pill row:
   eight sites left the sweep with no site row, no refusal and no census
   entry, the headline 3.03:1 defect among them, and the run still printed
   that every rendered text site met AA.

   Censused over CDP rather than in the page, because `el.shadowRoot` is null
   for a CLOSED root: measured here with a closed declarative root on this
   host, the in-page read reports nothing while DOM.getDocument with
   pierce: true reports `shadowRootType: "closed"`. An in-page census would
   cover half the class and read as though it covered all of it.

   This refuses; it does not measure. Piercing the sweep into shadow trees
   means ranges, plate rules and the `*` selector all crossing the boundary,
   which is analysis added mid-review. The shell carries no AUTHOR shadow root
   in any of the eight passes, so refusing them costs 0 sites.

   USER-AGENT roots are not refused here. Every one of the shipped page's four
   — one <select>, its two <option>s and one <input> — paints text COLLECT has
   a source for, so refusing them would be red on code that is measured. The
   ones that paint text COLLECT has NO source for are refused separately, by
   uaTextNoSource() below; read that function for what this one leaves alone
   and why. */
async function shadowHosts() {
  const { root } = await cdp.send('DOM.getDocument', { depth: -1, pierce: true });
  const found = [];
  const walk = (n) => {
    for (const r of n.shadowRoots || []) {
      if (r.shadowRootType !== 'user-agent') {
        found.push(String(n.nodeName || '?').toLowerCase() + ' (' + r.shadowRootType + ')');
      }
      walk(r);
    }
    for (const c of n.children || []) walk(c);
  };
  walk(root);
  return found;
}

/* A USER-AGENT shadow root can paint text into the page that COLLECT has no
   way to read. COLLECT sources a control's words from its own text nodes, from
   .selectedOptions, from .value and from .placeholder; when the browser paints
   words that are in none of those, the element leaves the sweep with no site,
   no refusal and no census entry, and the judged count does not move — so
   nothing about the run looks different.

   Round 10 of this PR's review demonstrated four of them, each reachable from
   shell-v2.html with no change to this tool and each painting at 1.13:1 in
   light: <input type="file"> ("Choose File / No file chosen"), <input
   type="date"> with no value ("mm/dd/yyyy"), <input type="submit"> with no
   value ("Submit"), and <img alt> on a broken src. All four exited 0 at 1632
   while the run printed that every text site it reaches meets AA. The control
   is what makes it a defect rather than a limit: the same element at the same
   anchor with the same ink, <input type="date" value="2026-09-20">, routes its
   identical glyphs through .value and exits 1 at 1.08:1.

   Refused, not measured — the words are in a tree the ranges, the plate and
   the `*` walk do not enter, so there is no box this tool can honestly sample
   for them.

   The test is behavioural, not a tag list: DOM.getDocument with pierce: true
   returns the user-agent root's own text nodes, so "this root paints words" is
   answered by the browser rather than enumerated here. A host is refused only
   when all of these hold, which is why the shipped page refuses none:

     - its user-agent root's subtree carries non-whitespace text, so something
       is painted. A working <img>, <input type="range">, <input type="color">,
       <progress> and <meter> all report an empty root and are never censused;
     - COLLECT's own rule, run on the host, produces a DIFFERENT string
       from the one the root paints, or none at all. A match is the only
       thing that shows the glyphs in this root are the glyphs the sweep
       judged, and it is what exonerates the shipped <select> (.selectedOptions
       gives "Last 7 days", the root paints "Last 7 days"), its <input>
       (.placeholder) and both <option>s (own text node). Round 11 replaced an
       existence test here: .placeholder = " " is truthy while COLLECT's trim
       drops the site, and .placeholder = "never painted" on a submit button
       sources words its root never paints;
     - the host is visible and has a box of at least 2x2, the same gates
       COLLECT applies, so a control the page has hidden is not reported.

   A consequence worth stating because it is a cost, not a win: <video controls>
   and <audio controls> are refused whatever they contain. Their root paints a
   running time and a row of labels this tool cannot reach, and their fallback
   content — which Chromium never renders — does not match it. The shell
   carries neither.

   What this still does not reach is text a user-agent root paints OUTSIDE the
   page — the <option> list of an open <select>, which the browser draws in a
   platform popup that is not in the screenshot. Nothing in the page's own
   styling decides its contrast. */
async function uaTextNoSource() {
  const { root } = await cdp.send('DOM.getDocument', { depth: -1, pierce: true });
  const textOf = (n) => {
    let t = n.nodeType === 3 ? String(n.nodeValue || '') : '';
    for (const c of n.children || []) t += textOf(c);
    for (const r of n.shadowRoots || []) t += textOf(r);
    return t;
  };
  const hosts = [];
  const walk = (n) => {
    for (const r of n.shadowRoots || []) {
      if (r.shadowRootType === 'user-agent') {
        const text = textOf(r).replace(/\s+/g, ' ').trim();
        if (text) hosts.push({ id: n.backendNodeId, name: String(n.nodeName || '?').toLowerCase(), text });
      }
      walk(r);
    }
    for (const c of n.children || []) walk(c);
  };
  walk(root);

  /* COLLECT's own rule, returning the STRING it would measure so it can be
     COMPARED with the words the root actually paints — which this function is
     already holding. Asking whether a source EXISTS is a different question,
     and round 11 of this PR's review showed what the difference costs:
     placeholder=" " makes .placeholder truthy while COLLECT's own trim drops
     the site, so a date input painting mm/dd/yyyy at 1.13:1 left the sweep at
     exactly 1632; placeholder="never painted" on a submit button sources words
     the root never paints, and the Submit it does paint went unmeasured.
     A match is the only thing that shows the glyphs in this root are the
     glyphs the sweep judged. */
  const SOURCED = `function () {
    let text = '';
    for (const node of this.childNodes) if (node.nodeType === 3) text += node.nodeValue;
    if (this.tagName === 'SELECT') text = (this.selectedOptions[0] || {}).textContent || '';
    else if (this.tagName === 'INPUT' || this.tagName === 'TEXTAREA') {
      if (this.value) text = this.value;
      else if (this.placeholder) text = this.placeholder;
    }
    return text.replace(/\\s+/g, ' ').trim();
  }`;
  const PAINTS = `function () {
    const cs = getComputedStyle(this);
    if (cs.visibility === 'hidden' || cs.display === 'none' || Number(cs.opacity) === 0) return false;
    const r = this.getBoundingClientRect();
    return r.width >= 2 && r.height >= 2;
  }`;

  const found = [];
  for (const host of hosts) {
    const { object } = await cdp.send('DOM.resolveNode', { backendNodeId: host.id });
    const ask = async (fn) => {
      const res = await cdp.send('Runtime.callFunctionOn',
        { objectId: object.objectId, functionDeclaration: fn, returnByValue: true });
      if (res.exceptionDetails) throw new Error(res.exceptionDetails.text);
      return res.result.value;
    };
    const sourced = await ask(SOURCED);
    const explained = sourced !== '' && sourced === host.text;
    const paints = explained ? false : await ask(PAINTS);
    await cdp.send('Runtime.releaseObject', { objectId: object.objectId });
    if (paints) found.push(`${host.name} "${host.text.slice(0, 60)}"`);
  }
  return found;
}

/* A NESTED BROWSING CONTEXT is the other boundary these walks cannot cross,
   and it is worse than a shadow root: a frame is a separate document, so the
   shell's querySelectorAll('*') does not reach it, the plate stylesheet is
   not installed in it and no Range can be taken over its text — while it
   paints into the same screenshot, at full size, on top of the page.

   Round 9 of this PR's review replaced the pill span with an <iframe srcdoc>
   rendering the same pill from the same stylesheet and swapped .pill.acc to
   the wrong token: the sweep dropped from 1632 sites to 1624, exited 0, and
   still printed that every text site it reaches meets AA — while the pill in
   the frame painted at 2.89:1, worse than the 3.03:1 this guard exists for.
   CSP does not prevent this: shell-v2.html is default-src 'none' with no
   frame-src, and about:srcdoc is exempt from CSP by spec.

   Censused over CDP for the same reason as shadow roots, and a stronger one:
   <embed> reports contentDocument === null to script in the page even for
   HTML it is hosting, so an in-page census reads it as empty. Page.getFrameTree
   reports the CONTEXT rather than the element that spells it, so this is not a
   tag-name list and does not walk through a different spelling — which is
   asserted, not asserted-in-a-comment: self-test part G carries six spellings
   on one page and requires six.

   This refuses; it does not measure. The shell carries no nested browsing
   context in any of the eight passes, so refusing costs 0 sites — which is
   also why part G exists: on a page with no frame, a census that always
   returns nothing is indistinguishable from a working one. */
async function nestedFrames() {
  const { frameTree } = await cdp.send('Page.getFrameTree');
  const found = [];
  const walk = (node) => {
    for (const child of node.childFrames || []) {
      found.push(child.frame.url || '(no url)');
      walk(child);
    }
  };
  walk(frameTree);
  return found;
}

async function evaluate(expression) {
  const res = await cdp.send('Runtime.evaluate', { expression, returnByValue: true });
  if (res.exceptionDetails) {
    throw new Error(res.exceptionDetails.exception?.description || 'probe threw');
  }
  return JSON.parse(res.result.value);
}

/* One screenshot of the page with the plate on, decoded, plus the scale it was
   captured at. Full page, not viewport: the shell is taller than 1000px and a
   viewport-clipped plate would sample nothing for everything below the fold. */
async function plateShot() {
  const page = await evaluate(`(() => JSON.stringify({
    width: document.documentElement.scrollWidth,
    height: document.documentElement.scrollHeight
  }))()`);
  const shot = await cdp.send('Page.captureScreenshot', {
    format: 'png',
    captureBeyondViewport: true,
    clip: { x: 0, y: 0, width: page.width, height: page.height, scale: 1 }
  });
  const plate = decodePNG(Buffer.from(shot.data, 'base64'));
  return { plate, scale: plate.width / page.width, page };
}

/* Judge every collected site on the page as it currently stands: plate it,
   sample each box, route each ink. Split out from the navigation around it so
   the self-test drives the real pipeline rather than a re-implementation of
   it — a test that calls the classifier directly stays green when this stops
   consulting it. */
async function measureSites(targets, where) {
  await evaluate(APPLY_PLATE);
  const held = await evaluate(PLATE_HOLDS);
  if (held.count) {
    await evaluate(REMOVE_PLATE);
    throw new Error(`the plate did not take on ${where}: ${held.count} element(s) still ` +
      `paint their text — ${held.lit.join('; ')}. Every backdrop sampled through it would ` +
      'carry glyph pixels, which moves a ratio in either direction.');
  }
  const { plate, scale } = await plateShot();
  await evaluate(REMOVE_PLATE);

  const results = [];
  for (const t of targets) {
    /* No box means nothing to sample, and this tool's backdrop comes from a
       rect. Refused by name rather than dropped: a site that leaves the sweep
       without saying so is the shape lesson 3 above was ported to stop — the
       run would print the same "every site meets AA" with the site gone. */
    if (t.boxless) {
      results.push({
        ...t, unjudgeable: 'text with no box to sample',
        ink: String(t.color), detail: t.boxless
      });
      continue;
    }
    /* Sample where the GLYPHS are, not the element box. An element box holds
       its children's surfaces too — a row that contains a cyan chip is 12%
       cyan, and the row's own words sit on none of it — so a box sample asks
       about pixels no reader ever sees behind this text. The collector hands
       back one rect per text run for exactly this reason, and the box is the
       fallback only where there is no text node to range over.

       A horizontal band across the middle of each run: at mid-height a rounded
       rect spans its full width, so a pill is sampled on pill and never on the
       card showing through its corners, and the band keeps borders and inset
       rings out. */
    const bg = sampleBackdrops(plate, t.rects.map((r) => ({
      x: r.x, y: r.y + r.height * 0.25, width: r.width, height: r.height * 0.5
    })), scale);

    if (!bg || !bg.all.length) {
      results.push({ ...t, unjudgeable: 'no backdrop sampled', ink: String(t.color) });
      continue;
    }
    /* A backdrop role -- strictly, the topmost paint at the run with the
       glyphs lifted, which is the backdrop only while nothing paints above
       them. The conservative direction for a backdrop is NOT "assume opaque":
       a see-through surface means the real backdrop is whatever is behind the
       page, which this tool cannot see. */
    /* UNEXERCISED on this page: the screenshot decodes as PNG colour type 2,
       which carries no alpha, so translucent is structurally 0 and no
       mutation in this PR's battery drives this branch. Kept as a fail-closed
       guard if that decode path ever changes; claimed as nothing. */
    if (bg.translucent > 0) {
      results.push({
        ...t, unjudgeable: 'backdrop not opaque',
        ink: String(t.color), detail: `${(bg.translucent * 100).toFixed(0)}% of the band`
      });
      continue;
    }

    /* An ink role, refused in the conservative direction for an ink: assuming
       opaque here is what hides a defect, because a faded ink read as solid
       clears AA. */
    const ink = String(t.color);
    const reason = unjudgeableReason(ink);
    if (reason) {
      results.push({ ...t, unjudgeable: reason, ink });
      continue;
    }
    /* colour × opacity is the whole of this tool's ink model. filter, blending
       and a text stroke each decide the painted pixel outside that model, and
       under every one of them the ink still computes to the designed colour —
       so measuring would report the value the stylesheet asked for while the
       page paints something a reader cannot see, which is precisely the false
       green this guard exists to stop. Refused by name instead. The shell has
       one filter today, a :hover brightness the sweep never enters, so this
       costs no coverage. */
    if (t.unmodelledPaint) {
      results.push({
        ...t, unjudgeable: 'paint this tool does not model', ink: String(t.color),
        detail: t.unmodelledPaint
      });
      continue;
    }

    /* A fade with a painted surface inside it composites its subtree as a
       group: the glyphs blend with THAT surface first and the result blends
       with what is behind. Compositing the ink straight onto the sampled
       backdrop is then an approximation whose error runs in either direction,
       so it is refused by name instead. Nothing on the shell does this today,
       which is why this costs no coverage. */
    if (t.fadedSurface) {
      results.push({
        ...t, unjudgeable: 'a painted surface sits inside a fade', ink: String(t.color),
        detail: `${t.fadedSurface} composites these glyphs with a surface this tool ` +
          'samples separately'
      });
      continue;
    }
    const parsed = parseColor(ink);
    /* Ink alpha, element opacity, ancestor opacity and fill-opacity all
       multiply into the alpha the glyphs are composited at. */
    const alpha = (parsed.a === undefined ? 1 : parsed.a) *
      (Number.isFinite(t.opacity) ? t.opacity : 1);
    const need = AA_RATIO;

    /* Judge against the WORST sampled surface, not against the
       average of them and not against the widest.

       Averaging a two-tone backdrop invents a colour painted nowhere, and
       judging the widest lets a minority surface hide a failure: the hatch
       behind .fore is 16% amber every 6px, and a letter crossing a stripe is
       read at the stripe's ratio whatever the rest of the run does. This is
       the ink-role direction of the per-role rule — for an INK the unsafe
       assumption is the flattering one, so the worst surface decides.

       Every surface counts, however little of the run it covers. The cost is
       a false positive where a glyph run genuinely overlaps something its
       text does not sit on. That is why the collector ranges over text nodes:
       a row that contains a cyan chip no longer contributes the chip's
       pixels, because the chip is not inside the run. */
    let worstAt = null, bestAt = null;
    for (const c of bg.all) {
      const fg = over({ ...parsed, a: alpha }, c);
      const r = contrast(fg, c);
      if (!worstAt || r < worstAt.ratio) worstAt = { ratio: r, bg: c, fg };
      if (!bestAt || r > bestAt.ratio) bestAt = { ratio: r, bg: c, fg };
    }
    results.push({
      ...t,
      fg: hex(worstAt.fg), bg: hex(worstAt.bg), bgShare: worstAt.bg.share,
      surfaces: bg.all.length,
      best: bestAt.ratio, bestBg: hex(bestAt.bg),
      ratio: worstAt.ratio, need
    });
  }
  return results;
}

/* ------------------------------------------- the focus sweep's measurement */

/* One clipped photograph, decoded. Same capture path as plateShot, clipped
   rather than whole-page, because photographs of the same rect subtract
   and whole-shell photographs of every control in every theme and state, now
   three apiece, do not fit in memory. (The count is deliberately not typed
   here; it is FOCUS cases × themes × states × 3 and it moved once already
   when the third photograph was added — Stadiora/Aria#10365.) */
async function focusShot(box) {
  const shot = await cdp.send('Page.captureScreenshot', {
    format: 'png',
    captureBeyondViewport: true,
    clip: { x: box.x, y: box.y, width: box.width, height: box.height, scale: 1 }
  });
  return decodePNG(Buffer.from(shot.data, 'base64'));
}

/* Where a keyboard actually goes, in order, by dispatching real Tab presses.

   Two jobs, and the second is the one that is easy to miss. The obvious job
   is the census: the set this returns is the set a keyboard user can reach,
   which is the set SC 1.4.11 is about. The other is MODALITY —
   `:focus-visible` is a heuristic about how focus arrived, and in a headless
   run that has never seen a key, `el.focus()` from script matches `:focus`
   and NOT `:focus-visible` on every element on this page (measured: 0 of 26).
   A sweep built on scripted focus alone would photograph 26 elements that
   paint no ring, find no changed pixels, and either report 26 missing
   indicators or — far worse — be "fixed" by relaxing the selector until it
   measured something. One real Tab flips the document into keyboard modality
   and scripted focus matches `:focus-visible` from then on (26 of 26).

   Presses are bounded at twice the candidate count plus a margin, and the
   walk stops when it returns to a stop it has already made. */
async function tabWalk(candidates) {
  const key = (type) => cdp.send('Input.dispatchKeyEvent', {
    type, key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9, nativeVirtualKeyCode: 9
  });
  const order = [];
  const seen = new Set();
  const budget = candidates.length * 2 + 8;
  let offPage = 0;
  for (let n = 0; n < budget; n++) {
    await key('rawKeyDown');
    await key('keyUp');
    const at = await evaluate(`(() => {
      const el = document.activeElement;
      return JSON.stringify({
        site: el && el.getAttribute ? el.getAttribute('data-focus-site') : null,
        body: el === document.body || el === document.documentElement || !el
      });
    })()`);
    if (at.body) { offPage++; continue; }
    if (at.site === null) { order.push(null); continue; }
    const i = Number(at.site);
    if (seen.has(i)) break;
    seen.add(i);
    order.push(i);
  }
  return { order, offPage };
}

/* Judge every focus indicator on the page as it currently stands.

   Per element: photograph the clip unfocused, focus it, photograph the SAME
   clip, subtract. `changed` is where the indicator is. Then:

     - the clip must contain the change. A changed pixel on the clip's own
       edge means the indicator continues outside the photograph, so the pad
       escalates and the pair is retaken. Measuring a truncated ring would
       miss whichever surface it runs onto next, which is exactly the surface
       a positive outline-offset puts it on.

     - the RING CORE is the changed pixels painted EXACTLY the resolved
       outline colour. Exactly, byte for byte: a pixel that is nearly the
       outline colour is a blend of the ring and something else, and the
       something else is the surface this is trying to measure. The core is
       the large majority of the change (measured: 959 of 1104 on a nav item),
       so this is not a thin slice of a ring, it is the ring.

     - the ADJACENT SURFACES are the UNCHANGED pixels within one pixel of a
       core pixel, bucketed, worst bucket deciding. Anchoring this on the core
       rather than on the whole changed region is load-bearing and was got
       wrong first: the skip link's own box moves when it is focused, so
       anchoring on `changed` sampled the link against ITSELF and reported
       1.07:1 against a colour no ring touches.

   Everything this cannot resolve is refused BY NAME and the run fails on it,
   the same as the text sweep: a focus site that leaves the sweep quietly
   would keep the closing count looking identical. */
async function measureFocusIndicators(where) {
  await evaluate(NO_MOTION);
  const candidates = await evaluate(FOCUS_CANDIDATES);
  if (!candidates.length) {
    return { rows: [], census: { candidates: 0, reached: 0, order: [], offPage: 0 } };
  }

  await evaluate(`(() => {
    if (document.activeElement && document.activeElement.blur) document.activeElement.blur();
    window.scrollTo(0, 0);
    return JSON.stringify({ ok: 1 });
  })()`);
  const walk = await tabWalk(candidates);
  await evaluate(`(() => {
    if (document.activeElement && document.activeElement.blur) document.activeElement.blur();
    window.scrollTo(0, 0);
    return JSON.stringify({ ok: 1 });
  })()`);

  const rows = [];
  for (const c of candidates) {
    const row = { ...c, where };
    let measured = null;
    let refusal = null;
    let nNoiseAt = null;

    for (const pad of FOCUS_PADS) {
      const geom = await evaluate(`(() => {
        const el = document.querySelector('[data-focus-site="${c.i}"]');
        if (!el) return JSON.stringify({ gone: true });
        const r = el.getBoundingClientRect();
        return JSON.stringify({
          x: r.x + scrollX, y: r.y + scrollY, w: r.width, h: r.height,
          docW: document.documentElement.scrollWidth,
          docH: document.documentElement.scrollHeight,
          sx: scrollX, sy: scrollY
        });
      })()`);
      if (geom.gone) { refusal = 'the element left the document between census and measurement'; break; }

      const box = pad === Infinity
        ? { x: 0, y: 0, width: geom.docW, height: geom.docH }
        : (() => {
            const x = Math.max(0, Math.floor(geom.x - pad));
            const y = Math.max(0, Math.floor(geom.y - pad));
            return {
              x, y,
              width: Math.min(geom.docW - x, Math.ceil(geom.x + geom.w + pad) - x),
              height: Math.min(geom.docH - y, Math.ceil(geom.y + geom.h + pad) - y)
            };
          })();
      if (box.width < 1 || box.height < 1) { refusal = 'the element has no photographable box'; break; }

      /* THE ZEROTH PHOTOGRAPH, and it is of nothing happening.
         Two captures of the same unmoving page are not identical
         (Stadiora/Aria#10778). captureBeyondViewport resizes the viewport per
         capture and text is re-rasterised, so glyph edges land a byte
         differently. How much is never typed here: the summary prints how
         many rows carried noise and the worst row's count, so the size of it
         in the log is the size this run measured, not a figure someone wrote
         down once and stopped checking.
         WHY A MASK AND NOT A TOLERANCE. A constant allowance on the change
         count is blind to a genuinely small indicator, which is the defect
         this tool exists to catch — it would trade a flake for a hole. This
         asks the instrument instead: photograph the SAME state twice and let
         the pixels that disagree name themselves. The floor comes from the
         run, so it needs no literal to drift from a comment, and it is
         reported per row rather than silently allowed.
         WHICH DIRECTION THE FLAKE RAN, which is why it is worth the capture:
         .h3 declares `outline: none` and paints nothing on focus, and its
         honest reading is `changes no pixel` — a FINDING, a control that
         shows a keyboard user nothing. A few noise pixels lifted nChanged
         off zero and the row came back `its focus indicator is not an
         outline` instead: a limitation, not a finding. Noise was converting
         a defect into an excuse at roughly 1 run in 18.
         WHAT BINDS THIS, AND WHAT DOES NOT — measured, not assumed. No
         fixture assertion binds this mask, because the fixture page has no
         noise to mask: instrumented, 17 fixture rows photographed per run
         carried 0 noise pixels in 5 consecutive runs, and 120 alternating
         --self-test runs (60 with this mask, 60 with the second capture
         replaced by a copy of the first) produced 0 reds on either arm. The
         fixture page is pixel-deterministic, so the two mutations that
         remove this mask SURVIVE the fast path, and they are published as
         surviving. What binds it is the shell, where the same instrument
         reports a non-zero count every run, and it binds only stochastically
         — at the rate above. A fixture that flaked on purpose would bind it
         deterministically only if the mask built from one capture pair
         generalised to another, which a phase-dependent animation defeats:
         such a fixture reds the intact tool, not the mutants. That is why
         there is none, and it is in NOT COVERED rather than implied away. */
      /* SETTLE BEFORE MASKING. The mask above answers renderer noise -- a
         pixel or two of re-rasterised text. It is the wrong instrument for a
         page that has simply not finished painting, and on the runner those
         are two populations, not one distribution with a tail: every quiet
         row differs by at most 17 pixels, and the one row that is still
         arriving differs by 29,719 to 32,817. Masking the second is not
         noise rejection, it is deleting a fifth of the photograph -- and
         because the mask is subtracted from the RING as well, that row was
         judged over 76% of its own indicator and printed `ok`.
         So the pair is taken again, up to FOCUS_SETTLE_TRIES times, until it
         holds still. The floor sits between the two populations by a wide
         margin in both directions, and a row that never settles is refused
         below rather than measured through a hole. */
      let before0, before, settleTries = 0, settleDiff = -1;
      for (;;) {
        before0 = await focusShot(box);
        before = await focusShot(box);
        settleTries++;
        settleDiff = shotDiffPx(before0, before);
        if (settleDiff >= 0 && settleDiff <= FOCUS_SETTLE_FLOOR) break;
        if (settleTries >= FOCUS_SETTLE_TRIES) break;
      }
      /* Fail closed. A row that is STILL moving after three pairs would be
         measured through a mask big enough to delete part of its own ring,
         and a worst-of over what is left prints exactly like a healthy one.
         Refusing says so; the counters printed at the end of the run say how
         close any row came. `settleDiff` is -1 only when the two shots came
         back different sizes, which has its own refusal below. */
      if (settleDiff > FOCUS_SETTLE_FLOOR) {
        refusal = `it was still painting after ${settleTries} capture pairs — two identical ` +
          `photographs of it differed by ${settleDiff} pixels, past the ${FOCUS_SETTLE_FLOOR} ` +
          'this tool will treat as renderer noise, and a mask that large is subtracted from ' +
          'the ring as well as from the surface beside it';
        break;
      }
      const focused = await evaluate(`(() => {
        const el = document.querySelector('[data-focus-site="${c.i}"]');
        /* Read immediately before focusing, not before the first screenshot:
           focusShot captures beyond the viewport, which resizes it, and a
           layout shift caused by the CAPTURE would otherwise be attributed
           to focus by the box-moved refusal below. */
        const r1 = el.getBoundingClientRect();
        const was = { x: r1.x + scrollX, y: r1.y + scrollY, w: r1.width, h: r1.height };
        el.focus({ preventScroll: true });
        const chain = [];
        let ringIndex = -1;
        for (let n = el; n; n = n.parentElement) {
          const cs = getComputedStyle(n);
          /* The ring-bearing node is chosen HERE and tagged, so the third
             photograph below suppresses the outline on the same node this
             measurement calls the ring. Two copies of this predicate — one
             in page, one in Node — is one copy too many: they would be free
             to drift apart, and the tool would then be measuring one ring
             and suppressing another. */
          if (ringIndex < 0 && cs.outlineStyle !== 'none' && (parseFloat(cs.outlineWidth) || 0) > 0) {
            ringIndex = chain.length;
            n.setAttribute('data-ring-node', '1');
          }
          chain.push({
            name: n.tagName.toLowerCase() +
              (n.getAttribute('class') ? '.' + n.getAttribute('class').trim().split(/\\s+/)[0] : ''),
            style: cs.outlineStyle, width: parseFloat(cs.outlineWidth) || 0,
            color: cs.outlineColor, offset: cs.outlineOffset
          });
          if (n === document.documentElement) break;
        }
        const r2 = el.getBoundingClientRect();
        return JSON.stringify({
          took: document.activeElement === el,
          focusVisible: el.matches(':focus-visible'),
          was, ringIndex,
          x: r2.x + scrollX, y: r2.y + scrollY, w: r2.width, h: r2.height,
          sx: scrollX, sy: scrollY, chain
        });
      })()`);
      const after = await focusShot(box);

      /* THE THIRD PHOTOGRAPH. Same clip, still focused, ring suppressed.
         WHY IT EXISTS. Two photographs can locate a ring but cannot name the
         surface under it. Unfocused-versus-focused answers "what did focusing
         change", and the old adjacency read the surface off the pixels that
         answer left over — which is the surface only while focusing changed
         NOTHING BUT the ring. ops/assets/aria.css's `.btn-primary:focus-
         visible { box-shadow: none }` breaks exactly that: the halo stands
         down as the ring goes up, every neighbour of the ring is repainted,
         and the leftover sample is empty (Stadiora/Aria#10700).
         Suppressing the outline while the element stays focused asks the
         question directly instead: this is the page AS THE RING SEES IT, so
         the surface beside the ring is simply read off it. The precondition
         drops from "focusing repaints nothing but the ring" to "turning the
         outline off changes nothing but the ring", which is a property of
         one declaration rather than of the whole page — and unlike the old
         one, every part of it is checked below rather than assumed. */
      const bare = await evaluate(`(() => {
        const node = document.querySelector('[data-ring-node]');
        const el = document.querySelector('[data-focus-site="${c.i}"]');
        if (!node || !el) return JSON.stringify({ absent: true });
        const s = new CSSStyleSheet();
        s.replaceSync('[data-ring-node] { outline: none !important; }');
        window.__ringSheet = s;
        document.adoptedStyleSheets = [...document.adoptedStyleSheets, s];
        const cs = getComputedStyle(node);
        const r = el.getBoundingClientRect();
        return JSON.stringify({
          /* Did the suppression actually win? A page may out-specify it, and
             an outline that is still painted makes the third photograph a
             duplicate of the second rather than a picture of the surface. */
          off: cs.outlineStyle === 'none' || (parseFloat(cs.outlineWidth) || 0) === 0,
          stillFocused: document.activeElement === el,
          x: r.x + scrollX, y: r.y + scrollY, w: r.width, h: r.height,
          sx: scrollX, sy: scrollY
        });
      })()`);
      const bareShot = bare.absent ? null : await focusShot(box);
      /* The suppression comes off BEFORE the ownership sample below, because
         that sample reads outline-width off the live node to find the band,
         and the sheet would have reported it as zero. */
      await evaluate(`(() => {
        if (window.__ringSheet) {
          document.adoptedStyleSheets =
            document.adoptedStyleSheets.filter((s) => s !== window.__ringSheet);
          window.__ringSheet = null;
        }
        return JSON.stringify({ ok: 1 });
      })()`);

      /* WHOSE SURFACE IS BESIDE THE RING. Asked of the document, not of the
         pixels, because pixels cannot tell a surface from the content drawn
         on it. Sampled at 2px steps along both edges of the ring band: a
         point is OWNED when the topmost element painted there is the ring's
         node, an ancestor, or a descendant of it. Anything else is another
         control's content that this one is floating over.
         Runs HERE, after every photograph, for two reasons. The sheet above
         has to be off. And hit-testing is viewport-bound, so the node has to
         be scrolled to — which no photograph can now be spoiled by, and the
         cleanup below puts the scroll back for the next pad.
         WHAT IT COSTS TO GET WRONG, in both directions:
         - A point that could not be sampled is counted, not dropped. An
           unanswered question that silently shrinks the sample is the whole
           defect class this file exists to avoid, and here it is sharp: the
           refusal below fires on "every sampled point is foreign", which a
           small enough sample makes true by accident. Before the scroll was
           added, 88 of 216 rendered shell rows sampled ZERO points and the
           refusal could not fire for any of them.
         - So the refusal is gated on unsampled === 0. A band that runs off
           the canvas gets no ownership verdict rather than a cheap one, and
           the count of such rows is printed in the census.
         elementsFromPoint hit-tests rather than paints, so a box-shadow is
         invisible to it. That is the behaviour this wants: ownership is a
         question about layout context, and a neighbour's shadow falling
         across the band does not make the band someone else's. */
      const own = await evaluate(`(() => {
        const el = document.querySelector('[data-focus-site="${c.i}"]');
        const rn = document.querySelector('[data-ring-node]') || el;
        if (!rn) return JSON.stringify({ tested: 0, foreign: 0, unsampled: 0, on: '' });
        rn.scrollIntoView({ block: 'center', inline: 'center', behavior: 'instant' });
        const cs = getComputedStyle(rn);
        const off = parseFloat(cs.outlineOffset) || 0, wid = parseFloat(cs.outlineWidth) || 0;
        const r = rn.getBoundingClientRect();
        const owned = (e) => !e || e === rn || rn.contains(e) || e.contains(rn);
        const out = { l: r.left - off - wid, t: r.top - off - wid,
          rr: r.right + off + wid, b: r.bottom + off + wid };
        const inn = { l: r.left - off, t: r.top - off, rr: r.right + off, b: r.bottom + off };
        const pts = [];
        for (let x = out.l; x <= out.rr; x += 2) { pts.push([x, out.t - 1], [x, out.b + 1]); }
        for (let y = out.t; y <= out.b; y += 2) { pts.push([out.l - 1, y], [out.rr + 1, y]); }
        for (let x = inn.l; x <= inn.rr; x += 2) { pts.push([x, inn.t + 1], [x, inn.b - 1]); }
        for (let y = inn.t; y <= inn.b; y += 2) { pts.push([inn.l + 1, y], [inn.rr - 1, y]); }
        let tested = 0, foreign = 0, unsampled = 0; const names = {};
        for (const pt of pts) {
          const px = pt[0], py = pt[1];
          if (px < 0 || py < 0 || px >= innerWidth || py >= innerHeight) { unsampled++; continue; }
          const stack = document.elementsFromPoint(px, py)
            .filter((e) => e !== document.body && e !== document.documentElement);
          tested++;
          const top = stack[0];
          if (owned(top)) continue;
          foreign++;
          const k = top ? (top.tagName.toLowerCase() +
            (typeof top.className === 'string' && top.className.trim()
              ? '.' + top.className.trim().split(/\s+/)[0] : '')) : 'nothing';
          names[k] = (names[k] || 0) + 1;
        }
        const on = Object.keys(names).sort((a, b) => names[b] - names[a]).slice(0, 3).join(', ');
        return JSON.stringify({ tested, foreign, unsampled, on });
      })()`);

      /* THE STATIC-PAGE PRECONDITION, asked of the page rather than inferred
         from pixels. The three-photograph method compares captures of a
         state it believes is not changing. An element animating on an
         infinite loop inside the clip breaks that, and it breaks it
         INTERMITTENTLY -- whether two captures land on different frames is
         luck, so a pixel test for it is a coin toss that reports a
         limitation two runs in three and a clean measurement the third.
         document.getAnimations() answers it deterministically: the animation
         is running whether or not this pair of captures caught it.
         Diagnostic here, and only diagnostic -- what it costs in refusals is
         measured before it is allowed to refuse anything. */
      const motion = await evaluate(`(() => {
        const clip = { l: ${box.x}, t: ${box.y}, r: ${box.x + box.width}, b: ${box.y + box.height} };
        const seen = {};
        let n = 0;
        for (const a of document.getAnimations()) {
          if (a.playState !== 'running') continue;
          const t = a.effect && a.effect.target;
          if (!t || !t.getBoundingClientRect) continue;
          const tim = a.effect.getComputedTiming ? a.effect.getComputedTiming() : {};
          const forever = tim.iterations === Infinity || tim.iterations === null;
          const r = t.getBoundingClientRect();
          const el = { l: r.left + scrollX, t: r.top + scrollY, r: r.right + scrollX, b: r.bottom + scrollY };
          if (el.r <= clip.l || el.l >= clip.r || el.b <= clip.t || el.t >= clip.b) continue;
          n++;
          const k = (a.animationName || (a.effect.getKeyframes ? 'keyframes' : 'anim')) +
            (forever ? ' (infinite)' : ' (finite)');
          seen[k] = (seen[k] || 0) + 1;
        }
        return JSON.stringify({ n, names: Object.keys(seen).sort().join(', ') });
      })()`);
      row.motionN = motion.n;
      row.motionNames = motion.names;

      await evaluate(`(() => {
        for (const n of document.querySelectorAll('[data-ring-node]')) n.removeAttribute('data-ring-node');
        const el = document.querySelector('[data-focus-site="${c.i}"]');
        if (el) el.blur();
        window.scrollTo(0, 0);
        return JSON.stringify({ ok: 1 });
      })()`);

      /* Recorded before any refusal can break out of this loop, because
         whether :focus-visible matched is a fact about the Tab walk and not
         about whether the ring turned out to be measurable. A refused row
         that reported no modality would make the census below read as a
         broken Tab walk. */
      row.focusVisible = focused.focusVisible;
      /* Recorded, not judged. The move used to be a refusal and is now a
         fact about the row, so a fixture can assert that a control which
         moved was measured ANYWAY rather than that it was declined. */
      row.movedPx = Math.round(Math.max(
        Math.abs(focused.x - focused.was.x), Math.abs(focused.y - focused.was.y),
        Math.abs(focused.w - focused.was.w), Math.abs(focused.h - focused.was.h)));
      row.foreignPts = own.foreign;
      row.ownPts = own.tested;
      row.unsampledPts = own.unsampled;

      /* The rail is position:sticky, so a scroll between the two shots moves
         it and every pixel under it reads as changed. preventScroll should
         stop that; this says so rather than assuming it. */
      if (focused.sx !== geom.sx || focused.sy !== geom.sy) {
        refusal = `focusing it scrolled the page from ${geom.sx},${geom.sy} to ` +
          `${focused.sx},${focused.sy}, so the first two photographs are not of the same pixels`;
        break;
      }
      if (!focused.took) { refusal = 'the element refused focus, so nothing could be photographed'; break; }
      /* MOVING IS NO LONGER A DISQUALIFICATION. It used to be: adjacency was
         taken over pixels focusing did not change, so an element arriving
         somewhere new left nothing unchanged beside its ring. The third
         photograph answered that — photographs 2 and 3 are both taken with
         the element focused and already arrived, so the translation is
         common-mode and subtracts out (Stadiora/Aria#10700). `.hmove` slides
         40px into place and is measured, which is what proves it.

         WHAT DISQUALIFIES ops/assets/aria.css's `.skip` IS NOT THE MOVE.
         Lifting the move refusal shows the core comes back clean — 587 ring
         pixels, a 131x46 stroke exactly where the outline is — and 547
         pixels of adjacency. The adjacency is the problem, and the move was
         never the reason: the link is `position: absolute; z-index: 40` and
         is painted OVER the rail, so its ring lands on another control's
         content whether it slid there or was parked there all along.
         Measured rather than argued, sampling the ring band against the
         document: every one of its 348 sample points is over foreign
         content, 348 of 348, on both themes and all four states. No other
         control on this shell reaches 41%. That is what the two methods were
         disagreeing about — the old one read 18 stale background pixels the
         drop shadow's blur had missed, the new one reads 547 pixels of rail,
         and NEITHER is the surface the ring lands on, because there is not
         one. The same ring reads 10.84:1 against the page behind it and
         1.05:1 against a single antialiased glyph edge of the brand mark it
         floats over; a worst-of cannot choose between those and should not
         pretend to (Stadiora/Aria#10686).
         The test is `foreign === tested`, not a proportion. A threshold here
         would be arbitrary and this is not: it says there is NOWHERE beside
         this ring that belongs to the control's own layout context, which is
         exactly the precondition the phrase "the surface it lands on"
         carries. A control at 347 of 348 is measured, and if its worst pixel
         is foreign it reads low and fails — the wrong side to err on is the
         other one. */
      if (own.unsampled === 0 && own.tested > 0 && own.foreign === own.tested) {
        refusal = `all ${own.tested} sample point(s) beside its ring are over content it does ` +
          `not own (${own.on}), so it has no surface of its own for the ring to land on and ` +
          'the worst pixel beside it is another control\'s, not a surface (Stadiora/Aria#10686)';
        break;
      }
      if (before.width !== after.width || before.height !== after.height) {
        refusal = 'the first two photographs came back different sizes';
        break;
      }
      if (before0.width !== before.width || before0.height !== before.height) {
        refusal = 'the two photographs of the unfocused page came back different sizes, so the ' +
          'noise this tool subtracts from the comparison could not be measured';
        break;
      }

      /* PRECONDITIONS OF THE THIRD PHOTOGRAPH, checked rather than assumed.
         Each one, violated, turns the surface reading into a confident wrong
         answer instead of a missing one, which is the worse of the two. A
         row with no ring at all is not handled here — it has nothing to
         suppress, and the "not an outline" refusal below is its name. */
      if (focused.ringIndex >= 0) {
        if (bare.absent) {
          refusal = 'the node carrying its ring could not be found again to photograph the ' +
            'surface underneath it'; break;
        }
        if (!bare.off) {
          refusal = 'its outline survived being switched off — the page out-specifies the ' +
            'suppression this tool uses to photograph the surface under a ring, so the ' +
            'surface it would measure against is the ring itself'; break;
        }
        if (!bare.stillFocused) {
          refusal = 'it lost focus while the surface under its ring was being photographed, so ' +
            'that photograph is of the unfocused control'; break;
        }
        if (bare.sx !== geom.sx || bare.sy !== geom.sy) {
          refusal = `suppressing its ring scrolled the page from ${geom.sx},${geom.sy} to ` +
            `${bare.sx},${bare.sy}, so the third photograph is not of the same pixels`; break;
        }
        /* `outline` does not participate in layout, so switching it off must
           not move anything. If it did, something other than the outline
           changed and the difference between the two shots is no longer the
           ring. Whole pixels, for the same reason as the move refusal. */
        if (Math.abs(bare.x - focused.x) >= 1 || Math.abs(bare.y - focused.y) >= 1 ||
            Math.abs(bare.w - focused.w) >= 1 || Math.abs(bare.h - focused.h) >= 1) {
          refusal = 'switching its outline off moved its box, so the third photograph differs ' +
            'from the second by more than the ring and cannot be read as the surface under it';
          break;
        }
        if (!bareShot || bareShot.width !== after.width || bareShot.height !== after.height) {
          refusal = 'the photograph of the surface under its ring came back a different size';
          break;
        }
      }

      const W = before.width, H = before.height;
      /* The noise floor, measured on this clip in this run: pixels where two
         photographs of the same unfocused page disagree. Nothing this set
         contains can be read as something focus did, in either direction. */
      const noise = new Uint8Array(W * H);
      let nNoise = 0;
      for (let p = 0; p < W * H; p++) {
        const q = p * 4;
        if (before0.data[q] !== before.data[q] || before0.data[q + 1] !== before.data[q + 1] ||
            before0.data[q + 2] !== before.data[q + 2]) { noise[p] = 1; nNoise++; }
      }
      nNoiseAt = { nNoise, clipPx: W * H };
      const changed = new Uint8Array(W * H);
      let nChanged = 0;
      for (let p = 0; p < W * H; p++) {
        if (noise[p]) continue;
        const q = p * 4;
        if (before.data[q] !== after.data[q] || before.data[q + 1] !== after.data[q + 1] ||
            before.data[q + 2] !== after.data[q + 2]) { changed[p] = 1; nChanged++; }
      }

      /* THE TRUNCATION GATE, asked of the ring this tool now measures.
         It used to ask only `changed` — photograph 1 against 2 — and that
         was sound while the core opened with `if (!changed[p]) continue;`,
         because the core was then a SUBSET of changed and testing the
         superset on the border could not miss. Stadiora/Aria#10700 redefined
         the core as photograph 2 against 3 and deleted that line, so the
         containment is gone and the .hhalo fixture is the counterexample: a
         halo painted the ring's own colour leaves `before === after` across
         the whole core, so the core sits entirely OUTSIDE changed. Asking
         only `changed` would then miss a ring that reached the border and
         measure it truncated (Stadiora/Aria#10792).
         Both questions are asked, because they catch different clips: the
         ring may reach the border where nothing else changed, and something
         focus moved may reach it where the ring did not. */
      const ringEdge = (p) => {
        if (!bareShot || noise[p]) return false;
        const q = p * 4;
        return after.data[q] !== bareShot.data[q] || after.data[q + 1] !== bareShot.data[q + 1] ||
          after.data[q + 2] !== bareShot.data[q + 2];
      };
      let onEdge = false;
      for (let x = 0; x < W && !onEdge; x++) {
        const top = x, bot = (H - 1) * W + x;
        if (changed[top] || changed[bot] || ringEdge(top) || ringEdge(bot)) onEdge = true;
      }
      for (let y = 0; y < H && !onEdge; y++) {
        const left = y * W, right = y * W + W - 1;
        if (changed[left] || changed[right] || ringEdge(left) || ringEdge(right)) onEdge = true;
      }
      /* Widen for BOTH shapes of "this clip is too small", not just the
         obvious one. A ring that touches the edge is truncated; a clip that
         sees NO change at all may simply be smaller than the offset — at
         outline-offset: 60px the whole ring lands outside a 28px pad, and
         stopping here would report a control that has a perfectly good focus
         ring as having none. Both are the same question, so both escalate,
         and only the whole-document clip is allowed to answer it. */
      const last = FOCUS_PADS[FOCUS_PADS.length - 1];
      if ((onEdge || !nChanged) && pad !== last) continue;

      measured = { box, pad, nChanged, changed, after, bareShot, before, W, H, focused, onEdge, noise, nNoise, settleTries, settleDiff };
      break;
    }

    if (refusal) { rows.push({ ...row, refused: refusal }); continue; }
    if (!measured) { rows.push({ ...row, refused: 'no photograph could be taken' }); continue; }

    const { nChanged, changed, after, bareShot, before, W, H, focused, noise, nNoise } = measured;
    row.settleTries = measured.settleTries;
    row.settleDiff = measured.settleDiff;
    row.noisePx = nNoise;
    row.clipPx = nNoiseAt ? nNoiseAt.clipPx : 0;
    row.focusVisible = focused.focusVisible;
    row.pad = measured.pad === Infinity ? 'whole document' : `${measured.pad}px`;
    row.changedPx = nChanged;

    /* No moving pixel is not a measurement problem. It is the finding: this
       control shows a keyboard user nothing when it is focused. */
    if (!nChanged) {
      rows.push({ ...row, refused: 'focusing it changes no pixel, so it has no visible focus indicator' });
      continue;
    }
    /* There is deliberately no "the ring touched the edge of the photograph"
       refusal here. A clip SMALLER than the document can truncate a ring, and
       the escalation above is what handles that: widen and look again. By the
       time a row gets here the clip is either large enough that nothing
       reached its border, or it is the whole document — the clip taken at
       documentElement's full scroll extent, which is the furthest this tool
       can widen to. Note what that is and is not. At the LEFT and TOP borders
       it is x=0 and y=0, and a negative offset really can push a ring out of
       the document there: nothing out there is reachable by scrolling, so
       nothing out there is painted for a keyboard user either. At the RIGHT
       and BOTTOM the border is wherever scroll extent ends, and scroll extent
       does not count every painted pixel — a box-shadow spreading rightwards
       does not lengthen scrollWidth any more than one spreading leftwards
       does. So the claim here is the operational one and not the tempting
       one: escalation is exhausted, not that there is provably nothing out
       there.

       Refusing at the whole-document clip asserted something this tool cannot
       know, and it was not theoretical: ops/assets/aria.css's .skip carries
       `box-shadow: ..., var(--shadow-2)` and moves to top: 12px when focused,
       so its shadow reaches y=0 on Linux and does not on macOS. Four
       dark-theme measurements were refused on one platform and taken on the
       other, over a ring nowhere near the edge of anything.

       What protects the measurement at this clip is what protects it at every
       other: no changed pixel is a refusal, no core pixel is a refusal, and
       fewer than FOCUS_MIN_ADJACENT neighbours is a refusal. */

    /* Innermost ancestor-or-self carrying an outline. Ancestor-or-self
       because `:focus-within` on a wrapper is a legitimate way to indicate
       focus and the ring is then not on the focused element at all. */
    const ring = focused.ringIndex >= 0 ? focused.chain[focused.ringIndex] : null;
    if (!ring) {
      rows.push({ ...row, refused: 'its focus indicator is not an outline — this tool measures ' +
        'outlines, and an indicator drawn some other way (box-shadow, a border swap, a ' +
        'background change) is not something it can name the edges of' });
      continue;
    }
    row.ring = `${ring.name} outline ${ring.width}px ${ring.style} ${ring.color} offset ${ring.offset}`;
    row.ringOn = ring.name;
    row.offset = ring.offset;
    if (ring.style !== 'solid') {
      rows.push({ ...row, refused: `its outline-style is ${ring.style}; this tool reads the ring ` +
        'from pixels painted exactly the outline colour, which a gapped or doubled stroke ' +
        'does not produce evenly' });
      continue;
    }

    /* INK ROLE: refuse rather than assume. An outline at alpha 0.6 paints a
       blend of itself and whatever is behind it, and "assume opaque" here
       reports the ring as more contrasty than the pixels are. */
    const ringColor = parseColor(ring.color);
    if (!ringColor) {
      rows.push({ ...row, refused: `its outline-color reads "${ring.color}", which this tool cannot resolve` });
      continue;
    }
    if (ringColor.a !== 1) {
      rows.push({ ...row, refused: `its outline-color is translucent (alpha ${ringColor.a}), so the ring ` +
        'is a blend of itself and whatever it is over, and this tool would be assuming the ' +
        'flattering half of that blend' });
      continue;
    }
    const ringRGB = { r: Math.round(ringColor.r), g: Math.round(ringColor.g), b: Math.round(ringColor.b) };
    row.ringHex = hex(ringRGB);

    /* THE RING is what disappears when the outline is switched off, and is
       painted exactly the outline colour. Both halves are load-bearing.
       Without the first, a surface that happens to hold the ring's colour
       joins the core; without the second, everything the suppression
       disturbed joins it, antialiasing included. Note which photographs this
       reads: the second against the THIRD, never the first. That is what
       makes the ring separable from the rest of what focusing did — and it
       fails closed, because a suppression that silently did nothing leaves
       the two identical, so the core is empty and the row is refused below
       rather than measured against itself. */
    const core = new Uint8Array(W * H);
    let nCore = 0, coreLostToNoise = 0;
    for (let p = 0; p < W * H; p++) {
      const q = p * 4;
      if (after.data[q] === bareShot.data[q] && after.data[q + 1] === bareShot.data[q + 1] &&
          after.data[q + 2] === bareShot.data[q + 2]) continue;
      if (after.data[q] !== ringRGB.r || after.data[q + 1] !== ringRGB.g ||
          after.data[q + 2] !== ringRGB.b) continue;
      /* Counted rather than skipped in silence. A noise pixel that would
         otherwise have been RING is the mask eating the indicator, which is
         the one thing a noise floor must never be allowed to do quietly. */
      if (noise[p]) { coreLostToNoise++; continue; }
      core[p] = 1; nCore++;
    }
    row.corePx = nCore;
    row.coreLostToNoise = coreLostToNoise;
    if (!nCore) {
      rows.push({ ...row, refused: `its computed outline is ${row.ringHex} but no pixel that the ` +
        'ring itself paints is that colour, so the ring this tool would measure is not the ring ' +
        'on the screen' });
      continue;
    }

    const D = FOCUS_ADJACENT_RADIUS;
    const adjacent = [];
    let unchangedNear = 0, driftPx = 0, adjLostToNoise = 0;
    for (let y = 0; y < H; y++) {
      for (let x = 0; x < W; x++) {
        const p = y * W + x;
        if (core[p]) continue;
        let near = false;
        for (let dy = -D; dy <= D && !near; dy++) {
          for (let dx = -D; dx <= D && !near; dx++) {
            const yy = y + dy, xx = x + dx;
            if (yy < 0 || yy >= H || xx < 0 || xx >= W) continue;
            if (core[yy * W + xx]) near = true;
          }
        }
        if (!near) continue;
        const q = p * 4;
        /* A pixel the ring TOUCHES without owning is a blend of ring and
           surface, and is neither. Excluded from both sides, exactly as
           before — what changed is the photograph the test is made against.
           It used to ask "did focusing change this pixel", which excludes
           blends only incidentally, and excludes a repainted SURFACE by the
           same stroke. It now asks "does the ring change this pixel", which
           is the question that was always meant. */
        if (after.data[q] !== bareShot.data[q] || after.data[q + 1] !== bareShot.data[q + 1] ||
            after.data[q + 2] !== bareShot.data[q + 2]) continue;
        /* Same exclusion as before, moved DOWN TO HERE purely so it can be
           counted honestly. A worst-of over a shrunken sample prints
           identically to a healthy one, so the pixels the mask removed have
           to leave the loop with the sample — but only the ones that would
           otherwise have BEEN surface. Counted any earlier and the census
           folds in ring blends, which are excluded either way, and reports a
           loss the sample never suffered. */
        if (noise[p]) { adjLostToNoise++; continue; }
        adjacent.push([bareShot.data[q], bareShot.data[q + 1], bareShot.data[q + 2],
          bareShot.data[q + 3]]);
        /* Two counts kept for the record, both derived here and neither used
           to decide anything: how many of these the OLD adjacency would have
           sampled, and how many sit on a surface focusing repainted. The
           first is what makes Stadiora/Aria#10700 visible in a self-test
           rather than argued about; the second is the old method's
           precondition, reported per run instead of assumed. */
        if (!changed[p]) unchangedNear++;
        if (before.data[q] !== bareShot.data[q] || before.data[q + 1] !== bareShot.data[q + 1] ||
            before.data[q + 2] !== bareShot.data[q + 2]) driftPx++;
      }
    }
    row.adjacentPx = adjacent.length;
    row.adjLostToNoise = adjLostToNoise;
    row.unchangedPx = unchangedNear;
    row.driftPx = driftPx;
    /* Zero is not "a thin sample". It is a different finding, and conflating
       the two sends the reader looking for a starved 1px ring when the ring
       is 2px and perfectly healthy. Every pixel beside the core is one the
       ring itself paints, which means there is no surface in this clip that
       the indicator does not own. Note what this no longer is: before the
       third photograph it also caught a control whose SURROUND repaints on
       focus, which is a measurable ring and was being declined — that was
       Stadiora/Aria#10700, and it is the case this refusal no longer has. */
    if (!adjacent.length) {
      rows.push({ ...row, refused: 'every pixel beside its ring is painted by the ring itself, so ' +
        'there is no surface in this photograph to measure the ring against' });
      continue;
    }
    if (adjacent.length < FOCUS_MIN_ADJACENT) {
      rows.push({ ...row, refused: `only ${adjacent.length} pixel(s) of surface sit beside its ring, ` +
        `which is under the ${FOCUS_MIN_ADJACENT} this tool will take a worst-of over` });
      continue;
    }
    /* Fail-closed and currently unexercised: Page.captureScreenshot decodes
       as PNG colour type 2 here, which has no alpha channel at all, so this
       cannot fire today. It is here because a decoder change that started
       handing back type 6 would otherwise let a translucent surface through
       as though it were the colour it is composited over. Counted over the
       adjacency set, not over the clip, so if it ever does fire the number in
       the message is the number of pixels the message is about. */
    const translucent = adjacent.filter((px) => px[3] !== 255).length;
    if (translucent) {
      rows.push({ ...row, refused: `${translucent} pixel(s) beside its ring are translucent, so their ` +
        'colour depends on something this photograph does not contain' });
      continue;
    }

    /* FILL ROLE: every surface beside the ring counts and the worst decides. */
    const buckets = bucketPixels(adjacent);
    let worstAt = null, bestAt = null;
    for (const s of buckets) {
      const r = contrast(ringRGB, s);
      if (!worstAt || r < worstAt.ratio) worstAt = { ratio: r, surface: s };
      if (!bestAt || r > bestAt.ratio) bestAt = { ratio: r, surface: s };
    }
    rows.push({
      ...row,
      surfaces: buckets.length,
      ratio: worstAt.ratio, need: FOCUS_RATIO,
      bg: hex(worstAt.surface), bgPx: worstAt.surface.n,
      best: bestAt.ratio, bestBg: hex(bestAt.surface)
    });
  }

  return {
    rows,
    census: {
      candidates: candidates.length,
      reached: walk.order.filter((v) => v !== null).length,
      unknownStops: walk.order.filter((v) => v === null).length,
      order: walk.order,
      offPage: walk.offPage
    }
  };
}

/* ------------------------------------------------------------- self-test */

/* Proves the tool before it judges anything, in nine parts that do not share a
   mechanism. Asserting "this pair measures 3.95:1" against a number this same
   file computed would be circular — the expectation would move with the bug —
   so each part binds something a different way:
 *
 *   A. THE FORMULA against published constants only. WebAIM's checker is the
 *      reference; #767676 and #777777 on white are its canonical pair either
 *      side of 4.5, and black on white is 21:1 by definition. None of those
 *      numbers came from this file.
 *   B. THE PIXEL PIPELINE without the formula at all: render a known backdrop,
 *      sample it through the decoder, the plate, the scale and the bucketing,
 *      and require the bytes that come back to be the bytes that went in.
 *   C. THE PLATE pixel by pixel, because B survives a broken one: glyphs are a
 *      small fraction of a padded box, so the modal bucket still lands on the
 *      backdrop. C asserts exact uniformity, which a residual glyph of ANY
 *      colour breaks.
 *   D. THE INK SOURCE, because A, B and C never read a collected element's
 *      colour and so cannot tell a collector that reads `fill` from one that
 *      reads `color`. Its fixture <text> is filled magenta and given an inline
 *      cyan `color`, because with the two agreeing either read looks right.
 *   E. AN UNRESOLVABLE INK must be refused rather than guessed, driven through
 *      measureSites — the production per-site pipeline — rather than by calling
 *      the classifier, which would stay green if the pipeline stopped calling
 *      it. The fixture is a real paint server, whose trailing fallback parses
 *      cleanly and never paints.
 *   F. color(srgb ...) must be READ, not refused, and read as 0..1 floats.
 *      This is the #10255 shape: the monorepo's rgb()-only parser dropped 40
 *      sites and 10 real failures in silence. The expectation is stated from
 *      CSS Color 4 (a 50% mix of #FF0000 and #0000FF in sRGB is
 *      `color(srgb 0.5 0 0.5)`, which is rgb(127.5, 0, 127.5)), not computed
 *      here.
 *  F2. THE GAMUT WINDOW around F, both ends pinned by a browser serialisation
 *      this file did not compute. Chromium overshoots 1 for colours that are
 *      plainly in gamut, so a 0..1 gate refuses white; it also serialises a
 *      wide-gamut mix far outside 0..1, and scaling THAT by 255 invents a
 *      colour and a confident ratio to go with it. The fixture carries one of
 *      each and asserts the two shapes still exist before asserting how they
 *      are routed. It then WORKS OUT where each edge of the window is, from
 *      those same serialisations, and brackets every computed edge by calling
 *      the gate a hair either side of it — so the part reports how far the
 *      constant may move instead of a sentence saying so (Stadiora/Aria#10365).
 *   G. THE THREE BOUNDARY CENSUSES, which decide whether a site is SEEN at
 *      all and so sit upstream of everything A-F2 measures. A page carrying
 *      six spellings of a nested browsing context must report six, which is
 *      what distinguishes a census of CONTEXTS from a tag-name list; a page
 *      carrying an open author root, a closed author root and a user-agent
 *      root must report exactly the first two; and a page carrying five
 *      user-agent roots, four of them either sourced by COLLECT or painting
 *      nothing, must refuse exactly the fifth. All three are counted on a
 *      fixture because the shipped shell refuses nothing, so nothing on it
 *      can tell a working census from one that always returns nothing.
 *   H. THE FOCUS SWEEP, driven through measureFocusIndicators rather than
 *      re-implemented, on a fixture built so that one ring declaration has to
 *      produce two different answers. The same #CCCCCC outline on the same
 *      black button reads 1.61:1 against the white card at outline-offset:
 *      8px and 13.08:1 against the button itself at -8px, so a tool that
 *      reads a colour off the focused element or off the page fails one of
 *      them. Beside that: a published ratio to pin the pipeline, one fixture
 *      per indicator this tool declines to model — the run prints how many
 *      distinct refusals they drive, so the number lives there rather than
 *      in this sentence — two rings far enough out that
 *      the clip must widen — one that misses the first photograph entirely
 *      and one that straddles its edge, which are the two halves of the same
 *      condition — a case that repaints a near-ring-coloured strip on focus,
 *      to prove the adjacency is anchored on the ring and on the ring
 *      exactly, a button straddling a colour seam, whose one ring lands on
 *      two surfaces at 2.83:1 and 4.54:1, to prove the worse of them decides,
 *      a ring three seconds into a colour transition, to prove the
 *      photographs are all of the same page, a button flush against x=0
 *      whose ring runs off the document, to prove the document's own edge is
 *      not a truncation (Stadiora/Aria#10634), a control whose glow stands
 *      down as its ring goes up, whose correct answer is WebAIM's published
 *      #767676-on-#FFFFFF and which the two-photograph method could only
 *      refuse, and one that defeats the ring suppression on specificity, to
 *      drive that refusal live rather than leave it fail-closed
 *      (Stadiora/Aria#10700).
 *
 * NOT COVERED, on purpose — this is the list of exclusions decided, not an
 * inventory of every blind spot, because one nobody has thought of is by
 * definition missing from it. Excluded: that a rendered swatch measures a
 * particular ratio (circular); that the collector finds every element worth
 * judging on the real shell (a fixture cannot prove a sweep is complete —
 * that is what the per-pass counts and the mutation battery in the PR are
 * for); the background-sampling METHOD, i.e. that the modal bucket is the
 * colour under the glyphs rather than merely the commonest colour in the box
 * (B and C prove only that the sampler returns what was painted); the
 * accounting in the run loop below, which no part reaches; and, for the focus
 * sweep specifically, that a ring is judged against a surface it only touches
 * round a CURVED corner — every fixture ring here is square, the adjacency
 * radius is one pixel, and a surface reachable only across a corner blend
 * could go unsampled. What the sweep does instead of claiming headroom it
 * would have to type out: it refuses anything under FOCUS_MIN_ADJACENT and
 * PRINTS the thinnest sample it actually took, every run, so a sample getting
 * thinner is visible in the log before it becomes a refusal. A starved sample
 * is named rather than judged, but "named" is the whole of the claim.
 *
 * Also NOT COVERED, and this one has a name: an indicator that repaints the
 * surface it would be measured against so THOROUGHLY that no pixel beside
 * the ring is anything but ring. The third photograph handles ordinary
 * repaint — focus is applied, the ring alone is switched off, and the
 * surround is read from that, glow stood down and all — so a halo going out
 * as the ring comes up is now MEASURED rather than refused (that was
 * Stadiora/Aria#10700, and button.btn.btn-primary is the control it
 * unblocked). What remains excluded is narrower and in THREE parts, counted
 * here rather than asserted as a total, because a claim that says "two" while
 * listing a third is the defect Stadiora/Aria#10793 was filed for.
 *
 * ONE: an element with NOWHERE BESIDE ITS RING THAT IT OWNS. Refused by name
 * before a pixel is weighed, on a hit-test of the ring band against the
 * document rather than on anything photographic: every sampled point beside
 * the ring resolves to an element outside the ring node's own subtree. a.skip
 * is the live case at 348 of 348, where no other control on this shell passes
 * 41%, because it is positioned over the rail. Such a ring has no surface to
 * be measured against — the same ring reads 10.84:1 against the page behind
 * it and 1.05:1 against one antialiased glyph edge of the brand mark, and a
 * worst-of cannot choose between those (Stadiora/Aria#10686; .hfloat is the
 * fixture). Note what this is NOT: it is no longer "an element that moved".
 * Moving was the old reason and it was the wrong one — photographs two and
 * three are both taken with the element already arrived, so a translation is
 * common-mode and subtracts out. .hmove now moves 40px and is MEASURED.
 *
 * TWO: a ring that genuinely paints every pixel within FOCUS_ADJACENT_RADIUS
 * of itself, which is refused for having no surface, and is a real geometry
 * rather than a failure of method.
 *
 * THREE: FOCUS-PAINTED DECORATION THAT IS NOT THE SUPPRESSED OUTLINE. The
 * third photograph switches off `outline` on one node; a companion
 * box-shadow that goes UP with the ring, a :focus-within wrapper background,
 * or a second outline on an ancestor are all still standing in it, so their
 * colour is admitted as the surface. .hdeco is the fixture and it is pinned
 * at the decoration's #EEEEEE rather than the card's #FFFFFF one pixel
 * further out.
 * This is named rather than fixed, and the reason is that both candidate
 * fixes are worse — checked, not assumed:
 *   - Reading the surface off the UNFOCUSED photograph instead would take
 *     the resting appearance as the surface. That re-breaks #10700 head-on:
 *     .btn-primary's resting halo IS its unfocused neighbour, its ring
 *     against it is the 2.65:1 that #10650 stood the halo down to escape,
 *     and the sweep would report 2.65:1 for something a keyboard user sees
 *     at 7.06:1. A false alarm on a fixed defect.
 *   - Refusing whenever drifted pixels decide the verdict re-refuses
 *     .btn-primary for the same reason, since its genuine surface is
 *     drifted and IS its deciding bucket. Drift therefore stays record-only.
 * What is left is a compound indicator — ring plus halo — which WCAG SC
 * 1.4.11 would have measured as a whole against the page. Modelling that is
 * a different oracle from this one, and inventing it to close a case no live
 * rule exhibits would be guard code written ahead of its evidence. Measured
 * on this shell: ops/assets/aria.css has exactly one :focus-visible
 * box-shadow rule and it sets `none`, the opposite case.
 *
 * The direction the OLD method was wrong in is worth recording, because it
 * is the reason this was not left alone: its adjacency took only pixels
 * focusing had not changed, so a PARTIAL repaint silently dropped candidate
 * buckets from a worst-of. Dropping candidates from a worst-of raises it.
 * That is the optimistic direction — the dangerous one — and it was
 * invisible, because a shrunken sample and a healthy one print the same way.
 * The empty-sample case was merely its fully degenerate end, and the only
 * end anyone noticed.
 *
 * Also NOT COVERED, and named because KNOWN_BELOW_FOCUS is empty: the RING
 * reconciler — the loop over KNOWN_BELOW_FOCUS, distinct from the REFUSAL
 * reconciler over KNOWN_UNMEASURABLE_FOCUS, which does have live entries and
 * whose reason-matching is proven both directions. Deleting the ring loop
 * outright changes no answer today, because it iterates an empty table. So
 * EVERY branch in it is fail-closed and unexercised by the page — not some
 * of them, and the count is deliberately not written here, because that is
 * the number Stadiora/Aria#10365 is about and a branch could be added
 * tomorrow.
 *
 * One of those branches is nevertheless proven, off an entry a mutation
 * supplies rather than one the page has: F11 inserts a stale entry and the
 * run fails, which is what makes the empty table an assertion rather than an
 * absence. The rest need an entry that still REPRODUCES — a ring genuinely
 * under 3:1, matching exactly once, so control reaches past the count check —
 * and there is no such ring on this shell any more. Named individually, so
 * that adding a branch without a proof is visible rather than absorbed into a
 * number: RATIO DRIFT (frozen at one ratio, measuring another), SURFACE DRIFT
 * (same ratio, landing on a different adjacent colour), and RING-COLOUR DRIFT
 * (same ratio and surface, the outline itself repainted). All three are
 * fail-closed and unproven, not proven.
 *
 * Raising FOCUS_RATIO to manufacture an entry would fail the run for a
 * different reason and prove nothing, so it was not done — but that reason
 * considers only one of the two places a frozen entry could live. The
 * reconcile step is inline in the run loop; lifted out the way focusFindings
 * was lifted, part H could freeze .h9 at 2.83 / #CCCCCC and drive all three
 * off a fixture that stays under 3:1 by construction, with no shell and no
 * threshold involved. That is the right shape and it is deliberately not done
 * here: guard code written mid-review is itself unproven code, and this file
 * would rather carry a named gap than an unproven closure of one. Whoever
 * next needs those branches proven — that is the seam, and it is already cut
 * next door.
 *
 * Also NOT COVERED: five of the six preconditions on the third photograph.
 * Switching the ring off is only trustworthy if nothing ELSE moved when it
 * was switched off, so the sweep checks six things and refuses on each by
 * name. Exactly one is exercised by a fixture: THE OUTLINE SURVIVED BEING
 * SWITCHED OFF, which .hstub drives live by out-specifying the suppression
 * rule, so that branch is proven rather than merely written. The other five
 * — the tagged node went missing, focus was lost, the page scrolled, the box
 * moved, the third photograph came back a different size — are fail-closed
 * and unexercised, and they are unexercised for TWO different reasons rather
 * than the one this paragraph used to offer (Stadiora/Aria#10793). Three of
 * them — the page scrolled, the box moved, the photograph changed size — are
 * unexercised because `outline` does not participate in layout, so removing
 * it cannot move anything. That reason says nothing at all about the other
 * two: the tagged node went missing and focus was lost are unexercised
 * because this file sets and removes the tag itself between two adjacent
 * statements, and nothing on this page or the shell blurs on a stylesheet
 * change. One reason for five branches was one reason too few.
 * One of the five is additionally DEMONSTRATED, though not covered: this
 * PR's battery deletes the `data-ring-node` tag and the missing-node refusal
 * fires by name. That is worth knowing and it does not move the branch off
 * this list, because a mutation run once at review time is not a standing
 * assertion — only something the suite runs every time is. The distinction
 * is the whole difference between "this branch can fire" and "this branch is
 * watched". All five are latent guards against a future stylesheet where
 * removing an outline DOES move something, or against a page that reacts to
 * it, and they are listed individually rather than counted, so adding a
 * sixth without a proof is visible rather than absorbed. One thing they do
 * NOT need to catch: a suppression that silently fails to take. That one
 * cannot produce a wrong
 * number, because the core is defined as the pixels where the focused and
 * ring-off photographs DIFFER, so a suppression that did nothing yields an
 * empty core and the existing no-ring refusal fires on its own.
 *
 * Also NOT COVERED: the scroll refusal. preventScroll is asked for and the
 * two scroll positions are compared, but nothing on this page or the shell
 * scrolls on focus, so deleting that comparison changes no answer. It is
 * fail-closed against a future :focus rule that scrolls, and unexercised —
 * as is the translucent-neighbour refusal, which cannot fire while Chromium
 * hands back PNG colour type 2.
 *
 * The focus fixtures bound both directions requested in Stadiora/Aria#10763:
 * .hstarved is refused on a nonempty but thin surround (CT-floor), and
 * .hnearby measures the immediate white surround rather than the darker
 * surface just beyond it (CT-radius). NOT COVERED: the fixtures establish
 * those boundaries, not the exact value of every possible floor or radius.
 *
 * Also NOT COVERED, and this one is a gap I measured rather than inferred:
 * the noise mask of Stadiora/Aria#10778 has NO fixture assertion behind it.
 * Instrumented, the fixture page photographs 17 focus rows per run and every
 * one of them came back with 0 noise pixels, five runs running; 120
 * alternating --self-test runs, 60 with the mask and 60 with the second
 * capture replaced by a copy of the first, produced 0 reds on either arm.
 * The page is pixel-deterministic, so there is nothing here for the mask to
 * remove and the two mutations that delete it survive. They are published as
 * surviving. The mask is exercised on the shell instead, where this run
 * prints a non-zero count, and it is bound there only stochastically, at the
 * flake rate it was built to remove. A fixture that flickered on purpose
 * would not close this: the mask is built from one capture pair and asked
 * about another, so a phase-dependent difference reds the INTACT tool rather
 * than the mutants, and a fixture that flakes at the defect's own rate
 * reintroduces the defect in CI. Left open deliberately, for the reason two
 * paragraphs up.
 *
 * SETTLING, the same gap and a narrower claim. The pair is re-taken until it
 * holds still because masking is the wrong instrument for a page that has
 * not finished painting: on the runner the search input in the empty state
 * differed by 29,719 to 32,817 pixels between two identical captures, and
 * masking that removed 517 of 2,151 pixels OF THE RING, which the sweep then
 * judged over what was left and called ok. What IS bound by fixture: the
 * pixel counter itself (F3, six cases including alpha-only and both size
 * mismatches) and the floor's calibration (F3 recomputes its margins and
 * fails if the floor leaves the band). What is NOT: the loop and the
 * never-settles refusal. The reason is structural rather than an oversight,
 * and it is NOT restated here, because a claim written twice drifts once:
 * section H prints it, interpolating WHOLE_DOC_FIXTURE into the sentence and
 * asserting in the same breath that that fixture measures at pad `whole
 * document`. They are exercised on the shell every run instead, where the
 * empty-state rows take a second pair and settle to 0, and both figures are
 * printed.
 */
const FIXTURE_CASES = [
  { bg: '#ffffff', expect: [255, 255, 255] },
  { bg: '#000000', expect: [0, 0, 0] },
  { bg: '#0e1218', expect: [14, 18, 24] },
  { bg: '#f4f7fb', expect: [244, 247, 251] },
  { bg: '#7c8ca1', expect: [124, 140, 161] },
  { bg: 'linear-gradient(90deg,#0e1218,#0e1218)', expect: [14, 18, 24] },
  { bg: '#ffffff', expect: [255, 255, 255], placeholder: true },
  { bg: '#ffffff', expect: [255, 255, 255], svgText: true },
  { bg: '#ffffff', expect: [255, 255, 255], psText: true },
  { bg: '#ffffff', expect: [255, 255, 255], mixText: true }
];

function fixture() {
  return '<!doctype html><meta charset="utf-8"><title>contrast self-test</title><style>' +
    'body { margin: 0; font: 16px/1.4 sans-serif; }' +
    'div.sw { padding: 24px; font-size: 14px; color: #ff00ff; }' +
    'div.sw input { display: block; margin-top: 8px; width: 90%; background: transparent;' +
    ' border: 0; outline: 0; font-size: 14px; }' +
    'div.sw input::placeholder { color: #ff00ff; opacity: 1; }' +
    'span.mix { color: color-mix(in srgb, #ff0000 50%, #0000ff); }' +
    /* The two ends of the GAMUT_SLACK window, as literals. `.over` is white
       reached through oklch, which Chromium serialises a hair ABOVE 1 and
       which must still be READ; `.wide` carries a display-p3 term, which
       lands far outside and must be REFUSED. A gate with no slack fails the
       first; no gate at all invents a colour for the second. */
    'span.over { color: color-mix(in srgb, oklch(1 0 0) 50%, white); }' +
    'span.wide { color: color-mix(in srgb, color(display-p3 1 0 0) 90%, white); }' +
    /* Part F4's run: one ink over two hard-edged surfaces, AA on the white
       half and far below it on the grey. Nothing on the shipped page is
       frozen any more, so this is what binds the worst-surface rule. */
    'div.split { padding: 24px; background: #ffffff; }' +
    'span.split { font-size: 14px; color: #595959;' +
    ' background: linear-gradient(90deg, #ffffff 0 50%, #777777 50% 100%); }' +
    '</style>' +
    FIXTURE_CASES.map((c, i) =>
      `<div class="sw" id="c${i}" style="background:${c.bg}">swatch ${i} measured here` +
      (c.placeholder ? '<input placeholder="placeholder glyphs must not survive the plate">' : '') +
      (c.svgText ? '<svg width="260" height="20" style="display:block"><text class="axis" x="0" y="14" fill="#ff00ff" style="color:#00ffff">svg text must not survive</text></svg>' : '') +
      (c.psText ? '<svg width="320" height="20" style="display:block"><defs><linearGradient id="psSelfTest"><stop offset="0" stop-color="#000000"/><stop offset="1" stop-color="#000000"/></linearGradient></defs><text class="axis" x="0" y="14" fill="url(#psSelfTest) #eef2f7">paint-server text must not be judged</text></svg>' : '') +
      (c.mixText ? '<div><span class="mix">a color-mix ink must be read, not refused</span></div>' +
        '<div><span class="over">an in-gamut overshoot must be read</span></div>' +
        '<div><span class="wide">a wide-gamut mix must be refused</span></div>' : '') +
      '</div>'
    ).join('') +
    '<div class="split"><span class="split">a run over two surfaces is judged at the worse one</span></div>';
}

async function selfTest() {
  let bad = 0;
  console.log('self-test');

  /* A — published reference values, not computed here.
     Source: WebAIM contrast checker (webaim.org/resources/contrastchecker). */
  const formulaCases = [
    { fg: { r: 0, g: 0, b: 0 }, bg: { r: 255, g: 255, b: 255 }, want: 21.0, note: 'black on white, 21:1 by definition' },
    { fg: { r: 255, g: 255, b: 255 }, bg: { r: 0, g: 0, b: 0 }, want: 21.0, note: 'symmetric, order must not matter' },
    { fg: { r: 255, g: 255, b: 255 }, bg: { r: 255, g: 255, b: 255 }, want: 1.0, note: 'identical colours, 1:1' },
    { fg: { r: 119, g: 119, b: 119 }, bg: { r: 255, g: 255, b: 255 }, want: 4.48, note: '#777 on white, just under AA' },
    { fg: { r: 118, g: 118, b: 118 }, bg: { r: 255, g: 255, b: 255 }, want: 4.54, note: '#767676 on white, just over AA' }
  ];
  console.log('\n  A. contrast formula vs published reference values');
  for (const c of formulaCases) {
    const got = contrast(c.fg, c.bg);
    const ok = Math.abs(got - c.want) <= 0.01;
    if (!ok) bad++;
    console.log(`     ${ok ? 'ok  ' : 'FAIL'} ${got.toFixed(2)} vs ${c.want.toFixed(2)}  — ${c.note}`);
  }

  fixtureHtml = fixture();
  await setTheme('dark');
  await load(origin + '/__contrast-self-test.html', { settle: 200 });
  const targets = await evaluate(COLLECT);
  await evaluate(APPLY_PLATE);
  const { plate, scale } = await plateShot();
  await evaluate(REMOVE_PLATE);

  console.log('\n  B. pixel pipeline — decoder, plate, scale, surface sampling');
  for (let i = 0; i < FIXTURE_CASES.length; i++) {
    const c = FIXTURE_CASES[i];
    const t = targets.find((t) => t.text.startsWith(`swatch ${i} `));
    if (!t) { console.log(`     FAIL case ${i}: element was not collected`); bad++; continue; }
    const bg = sampleBackdrops(plate, [t.rect], scale);
    if (!bg || !bg.all.length) {
      console.log(`     FAIL case ${i}: nothing sampled`); bad++; continue;
    }
    const got = [bg.all[0].r, bg.all[0].g, bg.all[0].b].map(Math.round);
    /* Exact, not approximate. The magenta text is the tell: a plate that
       failed to lift the glyphs pulls the mean off the declared value. And
       one surface, not several: a solid box that arrives as two surfaces
       means the significance filter is shredding what it samples, which would
       turn every judged site into a straddle. */
    const ok = got.every((v, k) => v === c.expect[k]) && bg.all.length === 1;
    if (!ok) bad++;
    console.log(`     ${ok ? 'ok  ' : 'FAIL'} ${c.bg.padEnd(34)} sampled rgb(${got.join(',')})` +
      ` expected rgb(${c.expect.join(',')}) in ${bg.all.length} surface(s)`);
  }

  console.log('\n  C. plate integrity — every pixel in a solid box must be the box\'s colour');
  for (let i = 0; i < FIXTURE_CASES.length; i++) {
    const c = FIXTURE_CASES[i];
    const t = targets.find((t) => t.text.startsWith(`swatch ${i} `));
    /* Not a silent skip: part B does the identical lookup and has already
       failed loudly for this case if the swatch was not collected. */
    if (!t) continue;
    const inset = 3;
    const x0 = Math.max(0, Math.round((t.rect.x + inset) * scale));
    const y0 = Math.max(0, Math.round((t.rect.y + inset) * scale));
    const x1 = Math.min(plate.width, Math.round((t.rect.x + t.rect.width - inset) * scale));
    const y1 = Math.min(plate.height, Math.round((t.rect.y + t.rect.height - inset) * scale));
    let off = 0, total = 0;
    for (let y = y0; y < y1; y++) {
      for (let x = x0; x < x1; x++) {
        const p = (y * plate.width + x) * 4;
        total++;
        if (plate.data[p] !== c.expect[0] || plate.data[p + 1] !== c.expect[1] ||
            plate.data[p + 2] !== c.expect[2]) off++;
      }
    }
    const ok = off === 0 && total > 0;
    if (!ok) bad++;
    console.log(`     ${ok ? 'ok  ' : 'FAIL'} ${c.bg.padEnd(34)} ${off} of ${total} pixels` +
      ` differ from rgb(${c.expect.join(',')})`);
  }

  console.log('\n  D. ink source — SVG text ink must come from fill, not from color');
  {
    const svgInk = targets.find((t) => t.tag === 'text' && t.text.startsWith('svg text must'));
    /* Chromium's own serialisation, not a value this file computed, and
       compared before parseColor so a broken parser cannot mask a broken
       read. */
    const got = svgInk ? String(svgInk.color) : '(the <text> was not collected at all)';
    const ok = got.replace(/\s+/g, '') === 'rgb(255,0,255)';
    if (!ok) bad++;
    console.log(`     ${ok ? 'ok  ' : 'FAIL'} <text fill="#ff00ff" style="color:#00ffff"> ` +
      `collected ink ${got}\n          its computed color is rgb(0, 255, 255) and must not be what is read`);
  }

  const judged = await measureSites(targets, 'the self-test fixture');

  console.log('\n  E. unresolvable inks — a fill this tool cannot resolve must be refused');
  {
    const row = judged.find((r) => r.text.startsWith('paint-server text must'));
    const ink = row ? String(row.ink ?? row.color) : '(the <text> was not collected at all)';
    /* The second half of the assertion is that the trap is real. These glyphs
       paint BLACK; an UNANCHORED rgb() regex — what this parser was ported
       from — matches the trailing fallback instead and reads them as
       near-white, which turns a ~1:1 site into a ~21:1 one. So part E requires
       both that the pipeline refused the site AND that a loose parse of the
       same string would have produced a plausible wrong colour. */
    const loose = String(ink).match(/rgba?\([^)]+\)/);
    const wrong = loose ? parseColor(loose[0]) : null;
    const ok = !!row && row.unjudgeable === 'paint-server fill' && row.ratio === undefined && !!wrong;
    if (!ok) bad++;
    console.log(`     ${ok ? 'ok  ' : 'FAIL'} <text fill="url(#psSelfTest) #eef2f7"> collected ink ${ink}` +
      `\n          measureSites routed it as ${row ? (row.unjudgeable || `JUDGED at ${row.ratio?.toFixed(2)}:1`) : 'nothing'}` +
      `; an unanchored rgb() parse of it ${wrong ? `reads ${hex(wrong)}, which never paints` : 'finds nothing'}`);
  }

  console.log('\n  F. color(srgb ...) — a color-mix ink must be read, and read as floats');
  {
    const row = judged.find((r) => r.text.startsWith('a color-mix ink'));
    const ink = row ? String(row.ink ?? row.color) : '(the span was not collected at all)';
    const parsed = parseColor(ink);
    /* CSS Color 4: mixing #FF0000 and #0000FF half and half in sRGB gives
       color(srgb 0.5 0 0.5), and an srgb component is 0..1. Reading those as
       bytes would give rgb(0.5, 0, 0.5) — near-black, and a confident wrong
       ratio rather than a missing one. The expectation is the spec's, not
       this file's. */
    const wanted = { r: 127.5, g: 0, b: 127.5 };
    const near = parsed && ['r', 'g', 'b'].every((k) => Math.abs(parsed[k] - wanted[k]) <= 1.5);
    const ok = !!row && !row.unjudgeable && near && typeof row.ratio === 'number';
    if (!ok) bad++;
    console.log(`     ${ok ? 'ok  ' : 'FAIL'} <span style="color: color-mix(in srgb, #ff0000 50%, #0000ff)">` +
      ` collected ink ${ink}\n          parsed ${parsed ? `rgb(${[parsed.r, parsed.g, parsed.b].map((v) => v.toFixed(1)).join(', ')})` : 'nothing'}` +
      `, expected rgb(127.5, 0.0, 127.5) from CSS Color 4; routed as ` +
      `${row ? (row.unjudgeable || `judged at ${row.ratio?.toFixed(2)}:1`) : 'nothing'}`);
  }

  console.log('\n  F4. two surfaces under one run — the ink is judged against the worse one');
  {
    /* The expectation is the pair the fixture paints, computed from its
       literals, not from anything measureSites returned. Judging the best or
       the widest surface would read ~7.0:1 here and pass a run whose right
       half is ~1.6:1. */
    const row = judged.find((r) => r.text.startsWith('a run over two surfaces'));
    const ink = { r: 0x59, g: 0x59, b: 0x59 };
    const worst = contrast(ink, { r: 0x77, g: 0x77, b: 0x77 });
    const best = contrast(ink, { r: 255, g: 255, b: 255 });
    const ok = !!row && typeof row.ratio === 'number' && row.surfaces >= 2 &&
      Math.abs(row.ratio - worst) <= 0.05 && Math.abs(row.best - best) <= 0.05;
    if (!ok) bad++;
    console.log(`     ${ok ? 'ok  ' : 'FAIL'} #595959 over #ffffff | #777777 judged at ` +
      `${row && typeof row.ratio === 'number' ? row.ratio.toFixed(2) : '(nothing)'}:1 across ` +
      `${row ? row.surfaces : 0} surface(s), expected ${worst.toFixed(2)}:1 (the grey half; ` +
      `the white half is ${best.toFixed(2)}:1)`);
  }

  console.log('\n  F2. the gamut window — an in-gamut overshoot is read, a wide-gamut mix is refused');
  {
    /* Both ends are asserted on the SERIALISED string first, so a parser that
       stopped refusing cannot be mistaken for a browser that stopped
       overshooting. The strings are Chromium's own output: white through
       oklch overshoots 1 by less than the slack, and a display-p3 red mixed
       90% with white lands outside it on two channels at once. How far
       outside is not stated here — it is computed at the end of this part
       from the serialisations themselves. */
    const over = judged.find((r) => r.text.startsWith('an in-gamut overshoot'));
    const wide = judged.find((r) => r.text.startsWith('a wide-gamut mix'));
    const overInk = over ? String(over.ink ?? over.color) : '(not collected)';
    const wideInk = wide ? String(wide.ink ?? wide.color) : '(not collected)';
    const comps = (s) => {
      const m = String(s).match(/^color\(\s*srgb\s+([^)]+)\)$/i);
      return m ? m[1].split(/[\s/]+/).filter(Boolean).slice(0, 3).map(Number) : null;
    };
    const overC = comps(overInk);
    const wideC = comps(wideInk);
    /* The fixture only proves something if the browser still produces the two
       shapes it was built from: one outside 0..1 but inside the slack, one
       outside the slack. If Chromium ever stops overshooting, this says so
       rather than passing on a case that no longer exists. */
    const overIsOvershoot = !!overC && overC.some((v) => v > 1) &&
      overC.every((v) => v >= -GAMUT_SLACK && v <= 1 + GAMUT_SLACK);
    const wideIsOutside = !!wideC && wideC.some((v) => v < -GAMUT_SLACK || v > 1 + GAMUT_SLACK);
    /* Both guards above are written in terms of GAMUT_SLACK, so they move
       with it: they bracket the constant rather than pin it. WHERE each one
       bites is not stated here. It is computed below from the same
       serialisations these guards read, and each computed edge is then
       BRACKETED — parseColor is called at the edge and a hair either side of
       it, so a wrongly derived edge reds instead of printing.

       Stadiora/Aria#10365 is why. The sentence this replaces said the upper
       shape guard bit at 0.084 — the red channel's 1.08372 falling back
       inside the window. It does not: the green channel is -0.104021, and a
       component below -slack is outside the window too, so `wideIsOutside`
       survives to 0.104021. One channel was read, three exist, and nothing in
       the file could contradict the sentence, so it did not have to be right.
       Note that even the CORRECTED figure is not where this constant is
       bound — the one-byte ceiling below is an order of magnitude stricter
       and binds first — which is the deeper reason no comment beside a
       literal can hold this: WHICH edge binds is a fact about four edges at
       once. Nothing here is typed, so nothing here can drift.

       The BOUND is a different thing from the brackets and is still written
       down: ONE byte, not the half-byte the constant is set at, because
       asserting the literal value of GAMUT_SLACK would be the constant checking
       itself. A byte is the independent contract — a slack this small can
       only be a rounding allowance on a value that should have landed in
       gamut, where one at 0.05 is a gamut policy wearing a rounding
       allowance's name. */
    const slackIsAtMostAByte = GAMUT_SLACK <= 1 / 255;
    const overRead = !!over && !over.unjudgeable && typeof over.ratio === 'number' &&
      !!parseColor(overInk);
    /* Clamped, so the byte a 1.00003 component becomes is 255 and not 255.008. */
    const overParsed = parseColor(overInk);
    const clamped = !!overParsed &&
      ['r', 'g', 'b'].every((k) => overParsed[k] >= 0 && overParsed[k] <= 255);
    /* The clamp has two halves and the `over` fixture exercises one: every
       component of it is near 1, so a vanished `Math.max(0, ...)` goes unseen
       there. (The `wide` fixture IS negative, but it is refused before the
       clamp ever runs, which is the point of it.) The lower half is pinned
       against arithmetic instead of against a rendered colour: -0.0019 is in
       gamut by less than the parser's slack, so it must parse, and -0.0019 x 255 is -0.4845,
       which must come back as the byte 0. That is a statement about Math.max,
       not about this file's model of colour, so a literal is not circular
       here the way it would be for the gate.

       It is coupled to GAMUT_SLACK — narrow the slack far enough and the
       literal is refused before the clamp runs, so this line reds for a
       reason that is not the clamp. How far is one of the edges computed
       below, and the message at the end of this part distinguishes a refused
       literal from an unclamped one so that a reader is not sent after the
       wrong bound. */
    const LOW_CLAMP_INK = 'color(srgb -0.0019 0.5 0.5)';
    const lowParsed = parseColor(LOW_CLAMP_INK);
    const lowClamped = !!lowParsed && lowParsed.r === 0 &&
      Math.abs(lowParsed.g - 127.5) < 1e-9;
    const wideRefused = !!wide && wide.unjudgeable === 'unreadable ink syntax' &&
      wide.ratio === undefined && parseColor(wideInk) === null;

    /* ---- where the window's edges actually are, worked out rather than typed

       One function, because there is only one question. A component above 1
       needs `v - 1` of slack to fit, one below 0 needs `-v`, one already
       inside needs nothing, and a colour fits when its WORST component does —
       so `admits(c)` is the smallest slack at which parseColor reads c. Read
       every channel. Reading one is the whole of #10365.

       The same number is a floor or a ceiling depending on what the colour is
       there to prove:

         a colour that must be READ  — floor. Refused strictly below it.
         a colour that must be REFUSED — ceiling. Read at it and above, so the
                                         slack has to stay strictly under.

       Floors: the browser's in-gamut overshoot (which the shape guard
       `overIsOvershoot` needs to fit) and the literal pinning the clamp's
       lower half. Ceilings: the wide-gamut mix, plus the one-byte contract
       above. The band runs from the highest floor to the lowest ceiling, and
       the shipped constant has to be inside it.

       Which bound is binding is asserted rather than narrated. If Chromium's
       serialisations ever moved far enough for a shape guard to become the
       binding edge, this constant would be held in place by a fact about a
       browser instead of by a contract, and that is worth a red run. It also
       keeps the ceiling's exclusivity from mattering: the byte contract is
       inclusive and binds, the wide mix is exclusive and does not. */
    const excess = (v) => (v > 1 ? v - 1 : v < 0 ? -v : 0);
    const admits = (c) => Math.max(...c.map(excess));
    const lowC = comps(LOW_CLAMP_INK);
    const edges = overC && wideC && lowC ? {
      overshootFloor: admits(overC),
      lowLiteralFloor: admits(lowC),
      wideCeiling: admits(wideC),
      byteCeiling: 1 / 255
    } : null;
    /* A hair, in the units of the edge itself, and far above the double
       precision of numbers this size — so "just below" and "just above" are
       real evaluations of the gate and not the same evaluation twice. */
    const hair = (x) => Math.max(Math.abs(x) * 1e-9, Number.MIN_VALUE);
    /* Each computed edge, checked by CALLING THE GATE either side of it: at
       the edge and a hair below. A wrongly derived edge reds here instead of
       printing a wrong number — which is not hypothetical, it is how the
       first draft of `admits` was caught taking a min over the channels that
       were outside rather than a max over all of them. */
    const bracketed = !!edges &&
      parseColor(overInk, edges.overshootFloor) !== null &&
      parseColor(overInk, edges.overshootFloor - hair(edges.overshootFloor)) === null &&
      parseColor(LOW_CLAMP_INK, edges.lowLiteralFloor) !== null &&
      parseColor(LOW_CLAMP_INK, edges.lowLiteralFloor - hair(edges.lowLiteralFloor)) === null &&
      parseColor(wideInk, edges.wideCeiling) !== null &&
      parseColor(wideInk, edges.wideCeiling - hair(edges.wideCeiling)) === null;
    const band = edges
      ? { lo: Math.max(edges.overshootFloor, edges.lowLiteralFloor),
          hi: Math.min(edges.wideCeiling, edges.byteCeiling) }
      : null;
    const inBand = !!band && GAMUT_SLACK >= band.lo && GAMUT_SLACK <= band.hi;
    /* The contracts bind, not the browser — and the binding ceiling being the
       inclusive one is what lets the band above be written closed. */
    const contractsBind = !!edges && band.lo === edges.lowLiteralFloor &&
      band.hi === edges.byteCeiling && edges.byteCeiling < edges.wideCeiling;
    const mult = (v) => (v / GAMUT_SLACK).toFixed(3) + 'x';

    const ok = overIsOvershoot && wideIsOutside && slackIsAtMostAByte && overRead &&
      clamped && lowClamped && wideRefused && bracketed && inBand && contractsBind;
    if (!ok) bad++;
    console.log(`     ${ok ? 'ok  ' : 'FAIL'} <span style="color: color-mix(in srgb, oklch(1 0 0) 50%, white)">` +
      ` ${overInk}\n          ${overIsOvershoot ? 'overshoots 1 and sits inside the slack' : 'is NOT the overshoot this case needs'}` +
      `; routed as ${over ? (over.unjudgeable || `judged at ${over.ratio?.toFixed(2)}:1`) : 'nothing'}` +
      `; parsed ${overParsed ? `rgb(${[overParsed.r, overParsed.g, overParsed.b].map((v) => v.toFixed(3)).join(', ')})` : 'nothing'}` +
      `${overParsed && !clamped ? ' — NOT CLAMPED' : ''}` +
      `\n          <span style="color: color-mix(in srgb, color(display-p3 1 0 0) 90%, white)"> ${wideInk}` +
      `\n          ${wideIsOutside ? 'sits outside the slack' : 'is NOT outside the slack'}` +
      `; routed as ${wide ? (wide.unjudgeable || `JUDGED at ${wide.ratio?.toFixed(2)}:1`) : 'nothing'}` +
      `\n          GAMUT_SLACK is ${GAMUT_SLACK} — ${slackIsAtMostAByte ? 'at most a byte, so it is a rounding allowance' : 'WIDER THAN A BYTE, so the window is a gamut policy and not a rounding allowance'}` +
      `; ${LOW_CLAMP_INK} parses to ` +
      `${lowParsed ? `rgb(${[lowParsed.r, lowParsed.g, lowParsed.b].map((v) => v.toFixed(3)).join(', ')})` : 'nothing'}` +
      `${lowParsed ? (lowClamped ? '' : ' — the LOWER clamp is not holding') : ' — refused, so the slack is under this part\'s low-literal floor and this says nothing about the clamp'}` +
      (edges
        ? `\n          edges — 2 read off the serialisations above, 2 typed in this file; 3 of the 4 bracketed by calling the gate either side:` +
          `\n            floor   ${edges.overshootFloor} (${mult(edges.overshootFloor)})  the overshoot stops fitting the window below this — read off the serialisation` +
          `\n            floor   ${edges.lowLiteralFloor} (${mult(edges.lowLiteralFloor)})  the clamp literal is refused below this — LOW_CLAMP_INK is typed here, the floor is measured off it` +
          `\n            ceiling ${edges.wideCeiling} (${mult(edges.wideCeiling)})  the wide-gamut mix starts being read at this, so the slack must stay under it — read off the serialisation` +
          `\n            ceiling ${edges.byteCeiling} (${mult(edges.byteCeiling)})  one byte, the contract — typed, not measured, and not bracketed` +
          `\n          so this part is green for GAMUT_SLACK in [${band.lo}, ${band.hi}] = [${mult(band.lo)}, ${mult(band.hi)}]` +
      `\n          — and NEITHER end of that band comes from a browser serialisation, which is what` +
      `\n          contractsBind asserts: a rounding allowance is bounded by this file, and the two` +
      `\n          edges read off Chromium are the slack ones. If a serialisation ever moved inside` +
      `\n          a contract, contractsBind would fail rather than the band quietly narrowing.` +
          `${bracketed ? '' : ' — AN EDGE IS NOT WHERE IT WAS COMPUTED TO BE'}` +
          `${inBand ? '' : ' — AND THE SHIPPED CONSTANT IS OUTSIDE IT'}` +
          `${contractsBind ? '' : ' — BOUND BY A BROWSER SERIALISATION RATHER THAN BY A CONTRACT'}`
        : '\n          the edges could not be computed: a fixture ink did not serialise as color(srgb ...)'));
  }

  console.log('\n  F3. the settle floor — a pixel counter, and a floor that must stay between ' +
    'two measured populations');
  {
    const shot = (w, h, fill) => ({ width: w, height: h, data: (() => {
      const d = new Uint8ClampedArray(w * h * 4);
      for (let i = 0; i < w * h; i++) {
        d[i * 4] = fill[0]; d[i * 4 + 1] = fill[1]; d[i * 4 + 2] = fill[2]; d[i * 4 + 3] = 255;
      }
      return d;
    })() });
    const a = shot(4, 4, [10, 20, 30]);
    const b = shot(4, 4, [10, 20, 30]);
    b.data[0] = 11;              // one pixel, red channel
    b.data[5 * 4 + 2] = 31;      // a second pixel, blue channel
    const alphaOnly = shot(4, 4, [10, 20, 30]);
    alphaOnly.data[3] = 7;       // alpha alone must not count
    const cases = [
      ['two identical shots', shotDiffPx(a, shot(4, 4, [10, 20, 30])), 0],
      ['two pixels differing in one channel each', shotDiffPx(a, b), 2],
      ['a difference in alpha alone', shotDiffPx(a, alphaOnly), 0],
      ['shots of different widths', shotDiffPx(a, shot(5, 4, [10, 20, 30])), -1],
      ['shots of different heights', shotDiffPx(a, shot(4, 5, [10, 20, 30])), -1],
      ['a missing shot', shotDiffPx(a, null), -1]
    ];
    for (const [what, got, want] of cases) {
      const ok = got === want;
      if (!ok) bad++;
      console.log(`     ${ok ? 'ok  ' : 'FAIL'} ${what.padEnd(46)} ${got}, expected ${want}`);
    }
    /* THE FLOOR'S CALIBRATION, asserted rather than described. The two
       populations are what the runner measured; the multiples below are
       computed from them here and nowhere written down, so the floor cannot
       drift away from its own justification the way a literal drifts away
       from the comment beside it. */
    const above = FOCUS_SETTLE_FLOOR / SETTLE_QUIET_CEILING;
    const below = SETTLE_DEFECT_FLOOR / FOCUS_SETTLE_FLOOR;
    const inBand = SETTLE_QUIET_CEILING < FOCUS_SETTLE_FLOOR &&
      FOCUS_SETTLE_FLOOR < SETTLE_DEFECT_FLOOR;
    const roomy = above >= 10 && below >= 10;
    if (!inBand || !roomy) bad++;
    console.log(`     ${inBand && roomy ? 'ok  ' : 'FAIL'} ` +
      `floor ${FOCUS_SETTLE_FLOOR} sits ${above.toFixed(1)}x above the worst quiet row ` +
      `(${SETTLE_QUIET_CEILING}px) and ${below.toFixed(1)}x below the smallest instance of ` +
      `the defect (${SETTLE_DEFECT_FLOOR}px)`);
    console.log('           both measured on the runner: the quiet ceiling over ~1000 row-' +
      'observations, the defect on the search input in the empty state, which masked 517 of ' +
      '2151 ring pixels');
    console.log(`     ${FOCUS_SETTLE_TRIES >= 2 ? 'ok  ' : 'FAIL'} and the pair is taken up to ` +
      `${FOCUS_SETTLE_TRIES} times — one attempt is no retry at all`);
    if (FOCUS_SETTLE_TRIES < 2) bad++;
  }

  console.log('\n  G. boundary censuses — a frame, an author shadow root and unsourced user-agent text');
  {
    await load(origin + '/__contrast-boundary-test.html', { settle: 300 });
    const frames = await nestedFrames();
    const shadow = await shadowHosts();
    const uaText = await uaTextNoSource();
    /* Six spellings on one page. Page.getFrameTree reports the CONTEXT and
       not the element that spells it, which is what stops this from being a
       tag-name list; six is the count that says so. A tag-name census would
       also miss two of these outright: embed.contentDocument reads null to
       script in the page even for HTML it is hosting. */
    const okFrames = frames.length === 6;
    if (!okFrames) bad++;
    console.log(`     ${okFrames ? 'ok  ' : 'FAIL'} 6 spellings of a nested browsing context ` +
      `→ ${frames.length} censused\n          ` +
      'iframe srcdoc, iframe src, object text/html, embed text/html, object svg, embed svg');
    /* Both author roots, and NOT the <select>'s user-agent root, which is on
       the same page precisely so that the exclusion is exercised rather than
       asserted in prose. el.shadowRoot is null for the closed one, so an
       in-page census would report 1 here and read as though it reported all. */
    const kinds = shadow.map((s) => s.replace(/^.*\(|\)$/g, '')).sort();
    const okShadow = shadow.length === 2 && kinds.join(',') === 'closed,open';
    if (!okShadow) bad++;
    console.log(`     ${okShadow ? 'ok  ' : 'FAIL'} 1 open + 1 closed author root, 1 user-agent ` +
      `root → ${shadow.length} censused: ${shadow.join('; ') || 'nothing'}\n          ` +
      'the user-agent root must not be among them');
    /* Seven user-agent roots carry text on this page and exactly one of them
       is refused, named in full rather than by prefix: two hosts that produce
       the SAME census string cannot tell the assertion which one was caught,
       which is how round 11 inverted both PAINTS gates with part G still
       green. The exonerations are one per reason: the <select> matches
       through .selectedOptions, its <option> through its own text node, the
       <input type="search"> through .placeholder, the file input's own inner
       UA button through .value, the working <img>'s root carries no text at
       all, the display: none reset paints nothing and the zero-box submit has
       no box. Four exonerations of a source, two of a gate, one catch. */
    const okUa = uaText.length === 1 && uaText[0] === 'input "Choose FileNo file chosen"';
    if (!okUa) bad++;
    console.log(`     ${okUa ? 'ok  ' : 'FAIL'} 7 user-agent roots with text, 1 painting words ` +
      `with no source → ${uaText.length} refused: ${uaText.join('; ') || 'nothing'}\n          ` +
      'the sourced select, option, placeholder and file button, the hidden reset ' +
      'and the zero-box submit must not be among them');
  }

  console.log('\n  H. focus indicators — the same ring, judged against two different surfaces');
  {
    await load(origin + '/__contrast-focus-test.html', { settle: 200 });
    const { rows, census } = await measureFocusIndicators('the focus fixture');
    const at = (cls) => rows.find((r) => r.cls === cls);

    /* Every expectation on this page is stated from the WCAG formula and the
       fixture's own declared hexes, not from anything this file measured:
         #767676 on #FFFFFF  4.54:1   (WebAIM's published figure)
         #767676 on #CCCCCC  2.83:1   (L 0.18116, 0.60383)
         #CCCCCC on #FFFFFF  1.61:1   (L 0.60383, 1.00000)
         #CCCCCC on #000000 13.08:1   (L 0.60383, 0.00000)
         #999999 on #000000  7.37:1   (L 0.31855, 0.00000)
         #999999 on #B0B0B0  1.31:1   (L 0.31855, 0.43415) — the WRONG answer
                                       for h7, and what it measures if the
                                       adjacency is anchored on the changed
                                       region, or if the ring core is matched
                                       by nearness instead of by equality. */
    const near = (r, want) => !!r && !r.refused && Math.abs(r.ratio - want) < 0.02;
    const shows = (cls, want, note) => {
      const r = at(cls);
      const ok = near(r, want);
      if (!ok) bad++;
      console.log(`     ${ok ? 'ok  ' : 'FAIL'} .${cls} ${note}\n          measured ` +
        `${r ? (r.refused ? `REFUSED: ${r.refused}` : `${r.ratio.toFixed(2)}:1 against ` +
          `${r.bg} (${r.bgPx}px, ${r.surfaces} surface(s) beside the ring, pad ${r.pad})`) : 'nothing at all'}` +
        `, expected ${want.toFixed(2)}:1`);
      return r;
    };
    const refuses = (cls, fragment, note) => {
      const r = at(cls);
      const ok = !!r && typeof r.refused === 'string' && r.refused.includes(fragment);
      if (!ok) bad++;
      console.log(`     ${ok ? 'ok  ' : 'FAIL'} .${cls} ${note}\n          ` +
        `${r ? (r.refused ? `refused: ${r.refused}` : `JUDGED at ${r.ratio.toFixed(2)}:1 — it should not have been`) : 'was not censused at all'}`);
      return r;
    };

    /* H1 — a published number, so the pipeline is pinned to something outside
       this file before any of the harder cases are believed. */
    shows('h1', 4.5426, 'a #767676 ring 6px outside a white button on a white card → WebAIM\'s 4.54:1');

    /* H2 — THE case. One declaration, one ring colour, opposite offsets. The
       black button is identical in both; only the sign changes, and the
       answer moves by a factor of eight. Nothing that reads a colour off the
       focused element, or off the page, can produce both of these. */
    const out = shows('h2out', 1.6060,
      'the SAME #CCCCCC ring 8px OUTSIDE a black button → it lands on the white card');
    const inn = shows('h2in', 13.0766,
      'the SAME #CCCCCC ring 8px INSIDE that black button → it lands on the button itself');
    const opposite = !!out && !!inn && !out.refused && !inn.refused &&
      out.bg === '#FFFFFF' && inn.bg === '#000000';
    if (!opposite) bad++;
    console.log(`     ${opposite ? 'ok  ' : 'FAIL'} and it NAMED the two surfaces differently: ` +
      `${out && !out.refused ? out.bg : '?'} outside, ${inn && !inn.refused ? inn.bg : '?'} inside` +
      '\n          (a tool that reports the same surface for both has not measured offset at all)');

    /* H3-H5 — the ways this tool declines, each by name. An indicator it
       cannot model must never be silently absent from the count. */
    refuses('h3', 'no visible focus indicator', 'has outline:none and changes nothing on focus');
    refuses('h4', 'is not an outline', 'indicates focus with a box-shadow');
    refuses('h5', 'translucent', 'has a 50% alpha outline-color');
    refuses('hdash', 'outline-style is dashed', 'draws a dashed outline, whose gaps are not ring');

    // CT-floor: a different refusal, including a completely empty sample, is not acceptable.
    refuses('hstarved', 'pixel(s) of surface sit beside its ring',
      'refuses a nonempty surround starved by clipping at the left document edge');
    // CT-radius: widening the neighbourhood selects #CCCCCC (2.83:1), not white.
    shows('hnearby', 4.5426, 'uses the immediate white surround, not the nearby grey surface');
    /* H12 — STADIORA/ARIA#10686, and it is an assertion that something is
       MEASURED rather than declined. .hmove arrives somewhere new on focus,
       which used to be refused before a pixel was counted. Photographs 2 and
       3 are both taken with it already arrived, so the translation is
       common-mode and cancels.
       The expectation is not derived from the measurement: #CCCCCC on
       #000000 is the pair H2in already pins from the other direction, and
       both hexes are declared in this fixture. The move itself is asserted
       too — a fixture that silently stopped moving would pass this on the
       easy path and prove nothing. */
    const mv = shows('hmove', 13.0766,
      'slides 40px into place when focused and is measured anyway, against the flat #000000 ' +
      'its own 24px shadow lays beside the ring');
    const moveProves = !!mv && !mv.refused && mv.bg === '#000000' && mv.movedPx >= 40;
    if (!moveProves) bad++;
    console.log(`     ${moveProves ? 'ok  ' : 'FAIL'} and the thing it measured had MOVED: ` +
      `${mv && !mv.refused ? mv.movedPx : '?'}px, expected at least 40 ` +
      '\n          (this row was refused outright until the third photograph made the move ' +
      'common-mode — Stadiora/Aria#10686)');

    /* H13 — and the refusal that replaced it, which is about a different
       thing entirely. .hfloat does not move; it is painted over a sibling it
       does not own, so there is nowhere beside its ring that belongs to its
       own layout context. That is what disqualifies ops/assets/aria.css's
       .skip, and the move never was.
       Asserted on the ownership sample itself as well as on the words, so a
       refusal that fired for some other reason cannot pass this. */
    const fl = refuses('hfloat', 'content it does not own',
      'is painted over a sibling, so every point beside its ring is another element\'s');
    const floatProves = !!fl && fl.ownPts > 0 && fl.foreignPts === fl.ownPts;
    if (!floatProves) bad++;
    console.log(`     ${floatProves ? 'ok  ' : 'FAIL'} and it sampled the ring band against the ` +
      `document to say so: ${fl ? fl.foreignPts : '?'} of ${fl ? fl.ownPts : '?'} points foreign, ` +
      'expected every one of them\n          (a proportion would be arbitrary; "all of them" is ' +
      'the claim that there is no surface of its own at all)');

    /* H14 — STADIORA/ARIA#10793, and it pins a GAP rather than a guarantee.
       .hdeco is H10 run backwards: a halo that goes UP with the ring. The
       third photograph suppresses outline and nothing else, so the halo is
       standing in it, and the colour reported as the surface this ring lands
       on is the halo's #EEEEEE rather than the card's #FFFFFF behind it.
       Asserted because the alternative is that the third part of the NOT
       COVERED claim below is a sentence nobody can check. Both readings
       clear 3:1 on purpose — the fixture decides WHICH surface is chosen,
       and a fixture that also failed would confuse the two questions.
       Neither expectation is derived from the measurement: both are the
       fixture's own declared hexes against its own declared ring colour,
       and 4.5426 is the constant H1 and H10 already pin. If a future change
       makes this ring read 4.5426, this assertion fails and sends whoever
       made it to the NOT COVERED claim to delete a part — which is the
       point of pinning a gap rather than describing one. */
    const deco = shows('hdeco', 3.9149,
      'raises a 12px halo WITH its ring, and is measured against that halo rather than the card');
    const decoProves = !!deco && !deco.refused && deco.bg === '#EEEEEE' &&
      deco.driftPx === deco.adjacentPx;
    if (!decoProves) bad++;
    console.log(`     ${decoProves ? 'ok  ' : 'FAIL'} and the surface it chose is the ` +
      `decoration: ${deco && !deco.refused ? deco.bg : '?'}, expected #EEEEEE and NOT the ` +
      `#FFFFFF card (which would read 4.5426); all ${deco && !deco.refused ? deco.driftPx : '?'} ` +
      `of ${deco && !deco.refused ? deco.adjacentPx : '?'} adjacent pixel(s) were painted by ` +
      'focusing\n          (the gap is named in NOT COVERED, part three — this is the fixture ' +
      'that makes the naming checkable)');

    /* H15 — STADIORA/ARIA#10792. The truncation gate used to ask only the
       change mask whether the ring reached a clip border, and after #10700
       the ring is no longer defined by the change mask. .hclip is a ring the
       change mask cannot see at all: its halo is the ring's own colour, so
       focusing swaps like for like and nothing changes where the ring lands.
       The gate has to widen the clip on the strength of the THIRD photograph
       or not at all.
       The kill is a number, not a refusal, and that is the point: truncating
       this ring does not fail, it drops the worse of its two surfaces and
       reports the better one. 3.9149 is #767676 on .hclipouter's #EEEEEE;
       4.5426 — the value a truncated clip returns — is the same ring on
       .hclipmid's #FFFFFF, and is the constant H1 and H10 already pin. Both
       are the fixture's own declared hexes; neither is read back from the
       measurement. */
    const clip = shows('hclip', 3.9149,
      'hides its whole ring from the change mask by wearing a halo the ring\'s own colour');
    const clipProves = !!clip && !clip.refused && clip.bg === '#EEEEEE' && clip.unchangedPx === 0;
    if (!clipProves) bad++;
    console.log(`     ${clipProves ? 'ok  ' : 'FAIL'} and it reached the OUTER surface past the ` +
      `first clip pad: ${clip && !clip.refused ? clip.bg : '?'}, expected #EEEEEE and not the ` +
      `#FFFFFF one pixel inside the ring (4.5426)\n          (unchangedPx ` +
      `${clip && !clip.refused ? clip.unchangedPx : '?'}, expected 0 — the change mask sees ` +
      'nothing here, so a gate asking only the change mask never widens the clip)');

    /* H10 — STADIORA/ARIA#10700, the case the third photograph exists for.
       .hhalo's 20px halo stands down at the moment its ring goes up, so
       BOTH of the ring's immediate neighbours are repainted by focusing and
       an adjacency taken over unchanged pixels has nothing in it. The ring
       is measurable all the same: the surface it lands on is the card's
       #FFFFFF, and the answer is the published 4.54:1 that .h1 already pins
       against a ring no halo ever covered.
       The expectation is NOT derived from the measurement. #767676 on
       #FFFFFF is WebAIM's figure, the same constant H1 uses, and it is the
       fixture's own two declared hexes. */
    const halo = shows('hhalo', 4.5426,
      'stands a 20px halo DOWN as its ring goes up, repainting every neighbour the ring has');
    /* And the half that makes it a proof rather than a pass: this row is
       measured over a sample the old adjacency could not have taken. If
       unchangedPx is anything but zero, the halo is not covering the ring's
       neighbours and .hhalo has stopped being the case it was built for —
       so this fails rather than quietly testing nothing. */
    const haloProves = !!halo && !halo.refused && halo.unchangedPx === 0 &&
      halo.adjacentPx >= FOCUS_MIN_ADJACENT && halo.driftPx === halo.adjacentPx;
    if (!haloProves) bad++;
    console.log(`     ${haloProves ? 'ok  ' : 'FAIL'} and it measured that ring over ` +
      `${halo && !halo.refused ? halo.adjacentPx : '?'} pixel(s) of surface, of which ` +
      `${halo && !halo.refused ? halo.unchangedPx : '?'} were unchanged by focusing — expected ` +
      'a sample above the floor and NOT ONE unchanged pixel in it\n          (the adjacency this ' +
      'replaced sampled only unchanged pixels, so on this control it sampled nothing at all and ' +
      'the row was refused — Stadiora/Aria#10700)');

    /* H11 — and the precondition of that third photograph, which is a real
       precondition and therefore checked. .hstub out-specifies the
       suppression with an !important of its own, so the third photograph
       comes back with the ring still in it. A tool that did not look would
       compare a picture to itself, find no ring, and report an empty core;
       what it must do is say why it cannot answer. */
    refuses('hstub', 'outline survived being switched off',
      'out-specifies the ring suppression, so the surface under its ring cannot be photographed');

    /* H6 — the clip escalates rather than measuring a truncated ring. At the
       first pad this ring is entirely outside the photograph's edge. */
    const six = shows('h6', 4.5426, 'puts the same ring 60px out, past the first clip');
    const escalated = !!six && !six.refused && six.pad === '120px';
    if (!escalated) bad++;
    console.log(`     ${escalated ? 'ok  ' : 'FAIL'} and it escalated the clip to see it: pad ` +
      `${six ? six.pad : '?'}, expected 120px (the ring lands 64px out, past the 28px first try)`);

    /* H7 — the adjacency is anchored on the RING, and on the ring EXACTLY.
       Focusing .h7 also repaints a strip below it to #A5A5A5, a colour 12
       levels off the #999999 ring, on its own #B0B0B0 surround. Two separate
       mistakes both drag the answer to 1.31:1 against a colour no ring
       touches: anchoring on everything that changed, and matching the ring
       core by nearness instead of equality — 12 levels is inside any
       tolerance loose enough to swallow an antialiased edge. */
    const seven = shows('h7', 7.3713,
      'draws its ring inside a black button while ALSO repainting a near-ring-coloured strip below it');
    const notDragged = !!seven && !seven.refused && seven.bg === '#000000';
    if (!notDragged) bad++;
    console.log(`     ${notDragged ? 'ok  ' : 'FAIL'} and the surface it named is ` +
      `${seven && !seven.refused ? seven.bg : '?'}, expected #000000 — not the #B0B0B0 beside ` +
      'the strip, which is what both of those mistakes report (1.31:1)');

    /* H8 — the OTHER reason a clip is too small, and it needs its own case.
       H6's ring misses the first photograph entirely, so it escalates on
       "nothing changed"; H8's ring at 26px is PARTLY inside a 28px pad and
       runs off the edge, so it escalates on "the change touches the border".
       Delete either half of that condition and exactly one of these two goes
       red, which is the only way to tell them apart. */
    const eight = shows('h8', 4.5426,
      'puts the same ring 26px out, straddling the first clip\'s edge');
    const straddle = !!eight && !eight.refused && eight.pad === '120px';
    if (!straddle) bad++;
    console.log(`     ${straddle ? 'ok  ' : 'FAIL'} and it widened rather than measuring a ` +
      `truncated ring: pad ${eight ? eight.pad : '?'}, expected 120px`);

    /* H9 — the fill role's direction, which needs TWO surfaces beside one
       ring to have a direction at all. Every other case on this page has one,
       so the worst-of and the best-of agree and the choice is invisible. This
       button straddles a white/#CCCCCC seam, so its ring lands on both:
       2.83:1 one side, 4.54:1 the other. Take the best and a ring that fails
       WCAG down one edge reports as passing. */
    const nine = shows('h9', 2.8285,
      'straddles a white/#CCCCCC seam, so one ring lands on two surfaces at once');
    const worstOf = !!nine && !nine.refused && nine.bg === '#CCCCCC' && nine.surfaces >= 2;
    if (!worstOf) bad++;
    console.log(`     ${worstOf ? 'ok  ' : 'FAIL'} and it named the WORSE of the ` +
      `${nine && !nine.refused ? nine.surfaces : '?'} surfaces beside it: ` +
      `${nine && !nine.refused ? nine.bg : '?'}, expected #CCCCCC — ` +
      'the white side of the same ring measures 4.54:1 and clears AA on its own');

    /* HMOT — the ring has to be the colour the stylesheet says, not a
       colour it is passing through. This ring takes three seconds to travel
       from white to #767676, so with the transition suppressed it is #767676
       in both the photograph and the computed style; left running it is some
       near-white grey that differs between the two reads, and the tool finds
       no pixel painted its ring colour at all. */
    const mot = shows('hmot', 4.5426,
      'spends three seconds travelling from a white ring to a #767676 one');
    const stilled = !!mot && !mot.refused && mot.bg === '#FFFFFF';
    if (!stilled) bad++;
    console.log(`     ${stilled ? 'ok  ' : 'FAIL'} and it measured the ring at the END of that ` +
      `transition against ${mot && !mot.refused ? mot.bg : '?'}, expected #FFFFFF — measured ` +
      'live, the ring is a near-white grey the stylesheet never names');

    /* HEDGE — the document's own edge is not a truncation. This button sits
       flush against x=0, so its ring is painted from x=-10 and the left
       quarter of it is outside the document entirely. Every clip this tool
       can take, including the whole-document one, has changed pixels on its
       border. There is nothing beyond that border to widen into, and nothing
       out there is painted for a keyboard user either, so the three sides
       that exist are the measurement. Refusing here cost four real dark-theme
       measurements of ops/assets/aria.css's .skip on Linux and none on macOS,
       because a box-shadow — not the ring — reached y=0 on one renderer. */
    const edge = shows(WHOLE_DOC_FIXTURE, 1.6060,
      'sits flush against x=0, so a quarter of its ring is off the document');
    const measuredAnyway = !!edge && !edge.refused && edge.pad === 'whole document';
    if (!measuredAnyway) bad++;
    console.log(`     ${measuredAnyway ? 'ok  ' : 'FAIL'} and it ran the clip out to the whole ` +
      `document and then measured: pad ${edge ? edge.pad : '?'}, expected whole document ` +
      '(every narrower clip has the ring on its border, and so does this one)');
    /* AND THE NOT COVERED CLAIM THAT ARGUES FROM IT, printed here with the
       fixture name interpolated rather than typed into a comment somewhere
       else. This is the whole reason the constant exists: the paragraph used
       to name a fixture that has never existed, and nothing could tell,
       because prose is not checked and a name in a comment resolves to
       nothing. Stated beside the assertion that the fixture really does need
       the whole document, the claim and its premise fail together. */
    console.log(`     ${measuredAnyway ? 'ok  ' : 'FAIL'} so the settle loop and the never-` +
      `settles refusal are NOT fixture-bound: a region that never holds still would sit ` +
      `inside .${WHOLE_DOC_FIXTURE}'s whole-document clip and refuse it too`);

    /* The branch that turns a measured ring into a FINDING, run over this
       fixture's rows through the very function the shell's run loop calls.

       The shell cannot exercise it any more: every ring it carries clears
       3:1, which is the point of the work and also means a disabled
       focusFindings would be invisible there. Here it can never go quiet —
       .h2out and .hedge are #CCCCCC on white by construction and .h9 lands on
       #CCCCCC, so three rings are under 3:1 no matter what the stylesheet
       does. Named by class rather than counted, and the expectation is the
       three classes rather than "however many focusFindings returns". */
    const findings = focusFindings(rows).map((r) => r.cls).sort();
    const okFindings = findings.join(',') === 'h2out,h9,hedge';
    if (!okFindings) bad++;
    console.log(`     ${okFindings ? 'ok  ' : 'FAIL'} the rings under ${FOCUS_RATIO}:1 that this ` +
      `fixture builds on purpose are exactly the ones reported as findings: ${findings.join(', ') || '(none)'}` +
      `, expected h2out, h9, hedge — 1.61:1, 2.83:1 and 1.61:1, the other ` +
      `${rows.filter((r) => !r.refused).length - findings.length} measured rings clear it`);

    /* The census itself: every button on the page reached by Tab, and every
       one of them carrying a row. A focus sweep that quietly measured six of
       them would print six ok lines and nothing else.
       COUNTED OFF THE FIXTURE, never typed. This number moves the moment a
       case is added — it has already moved twice — and a count of the markup
       written beside the markup is Stadiora/Aria#10365's exact shape. Read
       from the same string the browser is served, so the only way to be
       wrong about it is to serve a different page. */
    const CASES = (FOCUS_HTML.match(/<button /g) || []).length;
    const okCensus = census.candidates === CASES && census.reached === CASES && rows.length === CASES;
    if (!okCensus) bad++;
    console.log(`     ${okCensus ? 'ok  ' : 'FAIL'} ${CASES} focusable buttons → ${census.candidates} ` +
      `censused, ${census.reached} reached by real Tab presses, ${rows.length} judged or refused`);
    /* And that the Tab presses did their other job. Without keyboard modality
       every :focus-visible rule on this page is dead and the lot look like
       h3 — every indicator missing and no ring measured anywhere. */
    const modality = rows.filter((r) => r.focusVisible).length;
    const okModality = modality === CASES;
    if (!okModality) bad++;
    console.log(`     ${okModality ? 'ok  ' : 'FAIL'} :focus-visible matched on ${modality} of ${CASES} ` +
      'after the Tab walk (scripted focus alone matches 0, and every ring here is behind it)');
    /* Derived rather than typed. How many of the sweep's refusals this fixture
       actually drives is a number that moves whenever a case is added, and a
       moving number in a comment is Stadiora/Aria#10365 again.

       Every run of digits folds, not just the ones named in the first draft
       of this regex. Two elements refused for the same reason quote their own
       coordinates, ratios or alphas, and counting those as two distinct
       refusals would inflate exactly the number this line exists to keep
       honest. */
    const exercised = [...new Set(rows.filter((r) => r.refused)
      .map((r) => r.refused
        .replace(/reads "[^"]*"/g, 'reads …')
        .replace(/\bis \w+;/g, 'is …;')
        .replace(/[\d.]*\d/g, '…')))];
    console.log(`     ---- ${exercised.length} distinct refusal(s) exercised by this fixture:`);
    for (const e of exercised) console.log(`            ${e.slice(0, 96)}`);
  }

  console.log(bad === 0
    ? '\n  self-test passed — the formula matches published values, pixels survive\n' +
      '  the pipeline, the plate lifts every glyph, inks are read from what paints,\n' +
      '  an ink that cannot be resolved is refused, color(srgb) is read to the\n' +
      '  edge of gamut and refused past it, the three boundaries this tool\n' +
      '  refuses are all censused, one focus ring is judged against two\n' +
      '  different surfaces according to which side of the box it lands on,\n' +
      '  and where one ring lands on two surfaces at once the worse decides.\n'
    : `\n  self-test FAILED on ${bad} case(s); do not trust this tool's numbers.\n`);
  return bad === 0;
}

/* ---------------------------------------------------------- frozen sites */

/* The one key a below-AA site is recognised by. Per SITE — theme, state,
   selector and the words themselves — because a ratchet keyed any coarser
   absorbs new instances of a frozen defect: one entry for `div.fore` would
   silently cover a second `div.fore` that appears next week, or a third, and
   the list would read the same either way. */
function siteKey(r) {
  return `${r.theme}/${r.state} ${r.tag}${r.cls ? '.' + r.cls.split(/\s+/).join('.') : ''}` +
    ` "${r.text}"`;
}

/* How far a frozen ratio may drift before the entry is treated as stale.
   Not zero: the sampled colour of a hatched surface is a mean over real
   pixels, and a renderer that anti-aliases the 135° edge differently moves it
   by a fraction of a level. Measured identical across repeated local runs;
   this is headroom for a different Chrome build, not for a different value. */
const FREEZE_TOLERANCE = 0.15;

/* Sites that are below AA on the page as it stands, frozen one at a time so
   this guard can land on a page that is not yet clean.

   A frozen entry is an exemption, so it is written to expire: the reconciler
   below fails if one stops reproducing, if it matches more than one site, or
   if the number moves. Each entry carries the issue that tracks the fix.

   This list is not a place to put a site you have not looked at. */
const KNOWN_BELOW_AA = [];

/* ------------------------------------------------------------------ main */

/* The one key a focus site is recognised by. Same per-site shape as siteKey
   and for the same reason, with the tab index deliberately left OUT: a
   control that moves earlier in the tab order is the same control, and
   keying on its position would retire the entry every time a button is added
   above it. */
function focusKey(r) {
  return `${r.theme}/${r.state} ${r.tag}${r.cls ? '.' + r.cls.split(/\s+/).join('.') : ''}` +
    ` "${r.text}"`;
}

/* The one place a measured focus ring becomes a finding, extracted so it has
   a caller that is not the shell.

   KNOWN_BELOW_FOCUS is empty and every ring the shipped page carries now
   clears 3:1, which is the good outcome and also a hole: with no failing ring
   to produce, the branch that TURNS a failing ring into a failure has nothing
   exercising it, and could be disabled without any run going red. The
   mutation battery caught exactly that — two payloads that used to be killed
   by 32 frozen rings stopped being killed the moment those rings were fixed
   upstream.

   So the predicate lives here and part H calls it too, over fixture rings
   that are genuinely under 3:1 by construction (1.61:1 twice, 2.83:1 once)
   and always will be. The shell can go as clean as it likes; this branch
   stays proven. */
function focusFindings(rows) {
  return rows.filter((r) => !r.refused && r.ratio + 0.005 < r.need);
}

/* Two frozen surface hexes are the same surface if no channel differs by more
   than a byte. Not an equality test, because a bucket's mean is taken over
   real pixels and a renderer that antialiases a rounded corner differently
   moves it a fraction of a level.

   What this does NOT do is tell two surfaces a byte apart from each other. At
   the time of writing KNOWN_BELOW_FOCUS is empty, so there is no pair to name
   here — and naming one would be a sentence that goes stale the next time the
   table does, which is Stadiora/Aria#10365's whole shape. The safety does not
   come from the table's contents anyway: a measured ring is matched to its
   entry by focusKey FIRST, and assertFrozenFocusKeysUnique enforces that no
   two entries share a focusKey, so an entry is only ever asked about the one
   site it names. Two near-identical surfaces are that site in two different
   preview states, never two candidates for one measurement. */
function sameSurface(a, b) {
  const rgb = (s) => [1, 3, 5].map((i) => parseInt(s.slice(i, i + 2), 16));
  const [x, y] = [rgb(a), rgb(b)];
  return x.every((v, i) => Math.abs(v - y[i]) <= 1);
}

/* Focus rings that are below 3:1 on the page as it stands, and focus
   indicators this tool cannot measure at all, frozen one at a time so this
   sweep can land on a page that is not yet clean.

   KNOWN_BELOW_FOCUS is EMPTY. It was not always: this guard opened against a
   shell carrying 32 rings under 3:1 across four issues, and PR #85 landed the
   stylesheet fixes for all of them (Stadiora/Aria#10649, #10650, #10651)
   while this branch was in review. The table is kept rather than deleted
   because the reconciler under it is what makes an empty table mean
   something: with nothing frozen, EVERY ring the sweep can measure has to
   clear 3:1 or the run fails. An entry added here that stops reproducing
   fails too, in the other direction.

   Every entry in either table is in ops/assets/aria.css, which is shared by
   four pane agents and is not this PR's to edit — so each is filed as its own
   issue and enumerated here, never skipped silently. The reconciler fails in
   both directions exactly as KNOWN_BELOW_AA's does: an entry that stops
   reproducing, an entry matching anything other than one site, or a ratio
   that drifts past FREEZE_TOLERANCE. */
const KNOWN_BELOW_FOCUS = [
];

/* Focus indicators this tool refuses to measure, enumerated for the same
   reason: a refusal that is not named is a site that left the sweep. Each
   entry carries the REASON as well as the control, so an exemption written
   for one thing this tool declines cannot go on covering the same control
   once its indicator changes to something else it declines. */
const KNOWN_UNMEASURABLE_FOCUS = [
  {
    theme: 'dark',
    states: ['live', 'loading', 'empty', 'degraded'],
    selector: 'a.skip',
    text: 'Skip to content',
    because: 'content it does not own',
    issue: 'https://github.com/Stadiora/Aria/issues/10686',
    why: 'ops/assets/aria.css paints the skip link `position: absolute; z-index: 40` over the ' +
      'rail. Its ring therefore lands on another control\'s content, and the ownership sample ' +
      'says so without ambiguity: 348 of 348 points beside the ring are foreign, where no other ' +
      'control on this shell passes 41%. The move it also makes is NOT the reason — with the ' +
      'move no longer disqualifying, the core comes back clean at 587 ring pixels and the ' +
      'adjacency at 547, and it is the adjacency that is unusable. The same ring reads 10.84:1 ' +
      'against the page behind it and 1.05:1 against one antialiased glyph edge of the brand ' +
      'mark; a worst-of over content cannot choose between those. Judging this ring needs a rule ' +
      'for indicators over arbitrary content, which is what the issue is for.'
  },
  {
    theme: 'light',
    states: ['live', 'loading', 'empty', 'degraded'],
    selector: 'a.skip',
    text: 'Skip to content',
    because: 'content it does not own',
    issue: 'https://github.com/Stadiora/Aria/issues/10686',
    why: 'The light-theme half of the same link, refused on the same 348-of-348 ownership ' +
      'sample. Its numbers are 6.99:1 against the page and 1.35:1 against a nav glyph.'
  }
];

/* sameSurface's ±1 byte cannot distinguish two surfaces a byte apart. How
   many such pairs the tables above hold is not written down here — that count
   is Stadiora/Aria#10365's exact shape, and it was already wrong once in this
   comment. What matters is that the tolerance is only safe while an entry is
   asked about one site and one site only, so this asserts that rather than
   trusting the tables to stay that way: every frozen focus entry expands to
   one row per state, and no two rows may share a focusKey.
   A duplicate key would let a measurement reconcile against the wrong entry's
   surface and ratio — which is the one way a ±1 tolerance could hide a real
   move. Thrown before anything is measured, because a freeze table that
   cannot be trusted is not a thing to start a sweep with — but from INSIDE
   the try/finally that kills Chrome, not at module scope, so the failure
   path does not orphan a browser and leak its profile directory. */
function assertFrozenFocusKeysUnique() {
  const seen = new Map();
  for (const list of [KNOWN_BELOW_FOCUS, KNOWN_UNMEASURABLE_FOCUS]) {
    for (const e of list) {
      for (const state of e.states) {
        const key = `${e.theme}/${state} ${e.selector} "${e.text}"`;
        if (seen.has(key)) {
          throw new Error(`two frozen focus entries claim the same site: ${key}. ` +
            'Surfaces a byte apart are only safe because each entry answers for one site; ' +
            'a duplicate key breaks that.');
        }
        seen.set(key, e);
      }
    }
  }
}

/* How many measured sites were below AA and exempted by KNOWN_BELOW_AA. Held
   out of the passing count and named in the closing line, so a page carrying
   known failures never reports itself clean. */
let frozenCount = 0;
/* Same, for focus rings below 3:1. */
let frozenFocusCount = 0;

/* The focus sweep's floor, and it is a floor on how many controls were LOOKED
   at rather than on how many were judged: a change that turned every ring on
   the page into a refusal would leave "judged" at zero while the run still
   failed for the right reason, and a floor on judged sites alone would fire
   twice for the same event. Set well under whatever the page carries rather
   than at it — the exact census is a fact about today's shell and the run
   prints it every pass, so writing it here would only be one more number to
   drift — because a floor set far below what the page carries is a floor
   that never fires.

   What this floor catches is a COLLAPSE, not one quiet pass. With eight
   passes, losing one still clears 180 by a couple of sites; losing two does
   not. One quiet pass IS caught today, but by KNOWN_UNMEASURABLE_FOCUS
   happening to enumerate every theme/state combination, so the reconciler
   fails on the entries frozen for that pass when they stop reproducing —
   however many that is, which is a fact about the table and not written down
   here. That cover retires when Stadiora/Aria#10686 and #10700 are fixed and
   those entries go. The failure message below says collapse rather than
   pointing the reader at a pass this assertion cannot see. */
const FOCUS_SITE_FLOOR = 180;

try {
  assertFrozenFocusKeysUnique();
  const cdpPort = await devtoolsPort(profile);
  const target = await devtools(cdpPort, '/json/new?about:blank', 'PUT');
  cdp = connect(target.webSocketDebuggerUrl);
  await cdp.ready;

  await cdp.send('Page.enable');
  await cdp.send('Runtime.enable');
  waitForPage = await pageReadiness(cdp);
  await cdp.send('Emulation.setDeviceMetricsOverride', {
    width: VIEWPORT.width, height: VIEWPORT.height, deviceScaleFactor: 1, mobile: false
  });

  /* The tool proves itself before it judges anything. */
  const proved = await selfTest();
  if (!proved) {
    failures.push('the self-test failed, so nothing below was measured');
  }

  if (proved && !selfTestOnly) {
    let checked = 0;
    let exempt = 0;
    const unjudged = new Map();
    const worst = new Map();
    const belowAA = [];
    let focusChecked = 0;
    let focusThinnest = null;
    /* How many measured rings are judged on pixels that focusing repaints.
       That was the old method's silent precondition: it read the ring
       against pixels it assumed focus had not touched, and dropped the rest.
       Counted over the pixels that actually reached the adjacency, so a
       drift confined to ring-edge blends — which BOTH methods exclude —
       does not inflate it. 0 would mean the old method happened to be safe
       on today's page; above 0 means it was taking a worst-of over a
       shrunken sample and saying nothing about it. */
    let focusDrifted = 0;
    let focusNoisy = 0, focusNoiseMax = 0, focusUnsampled = 0;
    const focusNoiseRows = [];
    const focusMotionRows = [];
    const focusEatenRows = [];
    const focusSettleRows = [];
    const focusWorst = new Map();
    const focusBelow = [];
    const focusRefused = [];

    for (const theme of THEMES) {
      await setTheme(theme);
      for (const state of STATES) {
        await load(origin + SHELL);
        const applied = await evaluate(`(() => {
          window.Aria.applyState(${JSON.stringify(state)});
          return JSON.stringify({
            theme: document.documentElement.getAttribute('data-theme'),
            state: [...document.querySelectorAll('#stateSeg button[aria-pressed="true"]')]
              .map((b) => b.getAttribute('data-value'))[0] || null,
            stateBlocks: document.querySelectorAll('[data-state]').length
          });
        })()`);

        /* A pass that measured the wrong page is a failure, not a skip: the
           sweep's own count would otherwise look the same either way. */
        if (applied.theme !== theme) {
          failures.push(`${SHELL}: asked for the ${theme} theme, the page rendered ${applied.theme}`);
          continue;
        }
        if (applied.state !== state) {
          failures.push(`${SHELL} (${theme}): asked for state ${state}, the page reports ` +
            `${applied.state}. The state walk would measure one state four times.`);
          continue;
        }
        if (!applied.stateBlocks) {
          failures.push(`${SHELL} (${theme}): no [data-state] blocks on the page, so the ` +
            'state walk is measuring the same pixels four times.');
          continue;
        }

        const shadow = await shadowHosts();
        if (shadow.length) {
          failures.push(`${SHELL} (${theme}/${state}): ${shadow.length} author shadow root(s) ` +
            'on the page. Nothing in this tool enters one, so their text leaves the sweep with ' +
            'no site, no refusal and no census entry, and the count below would be short by ' +
            `exactly that much in silence: ${shadow.join('; ')}`);
          continue;
        }

        const frames = await nestedFrames();
        if (frames.length) {
          failures.push(`${SHELL} (${theme}/${state}): ${frames.length} nested browsing ` +
            'context(s) on the page. Nothing in this tool enters one — a frame is a separate ' +
            'document, so the * walks miss its text, the plate stylesheet is not installed in ' +
            'it and no range can be taken over it — while it paints into the same screenshot, ' +
            `so the count below would be short by whatever it renders: ${frames.join('; ')}`);
          continue;
        }

        const uaText = await uaTextNoSource();
        if (uaText.length) {
          failures.push(`${SHELL} (${theme}/${state}): ${uaText.length} element(s) whose ` +
            'user-agent shadow root paints words this tool has no source for — not an own text ' +
            'node, not .selectedOptions, not .value, not .placeholder — so they leave the sweep ' +
            'with no site, no refusal and no census entry, and the count below does not move: ' +
            `${uaText.join('; ')}`);
          continue;
        }

        const generated = await evaluate(GENERATED_TEXT);
        if (generated.count) {
          failures.push(`${SHELL} (${theme}/${state}): ${generated.count} element(s) paint ` +
            'generated text, which this tool cannot measure — it has no text node to range ' +
            'over and no box of its own. Put the words in the document, or this sweep is ' +
            `short by ${generated.count} site(s) and says nothing about them: ` +
            generated.found.join('; '));
        }

        const targets = await evaluate(COLLECT);
        const results = await measureSites(targets, `${SHELL} (${theme}/${state})`);
        for (const r of results) {
          /* The refusal is checked FIRST. Until round 7 the exemption ran
             ahead of it, so marking a subtree inactive turned 56 refusals
             into 56 exemptions and the run went green on paint the tool had
             already declined to model. A site this tool cannot speak for is
             reported whatever its control state. */
          if (r.unjudgeable) {
            const key = `${r.unjudgeable}|${r.cls || r.tag}|${r.ink}`;
            const prev = unjudged.get(key);
            if (prev) prev.n++;
            else unjudged.set(key, { ...r, theme, state, n: 1 });
            continue;
          }
          if (r.inactive) { exempt++; continue; }
          checked++;
          const key = `${r.cls || r.tag}|${theme}`;
          const prev = worst.get(key);
          if (!prev || r.ratio < prev.ratio) worst.set(key, { ...r, theme, state });
          /* Half a hundredth of slack, which is the rounding of the printed
             number: a site that reports "4.50:1 needs 4.5:1" must not fail on
             a difference no reader of this output can see. The page's own
             worst site sits 0.0085 under its requirement and is caught. */
          if (r.ratio + 0.005 < r.need) belowAA.push({ ...r, theme, state });
        }
        if (verbose) {
          console.log(`  walked ${SHELL} [${theme}/${state}] — ${results.length} text sites`);
        }

        /* The focus sweep runs after the text sweep on the same loaded page,
           and never before it: the Tab walk leaves focus somewhere, and a
           focused control paints differently. */
        const focus = await measureFocusIndicators(`${SHELL} (${theme}/${state})`);
        /* Everything Tab can reach must be something this sweep judged.
           tabindex="-1" is the one legitimate way to be focusable and not
           tab-reachable, so it is subtracted rather than ignored — and a
           stop Tab makes on something the census never tagged is a site with
           no row at all, which is the shape this whole file exists to stop. */
        const reachable = focus.census.candidates -
          (await evaluate(`(() => JSON.stringify({
            n: [...document.querySelectorAll('[data-focus-site][tabindex="-1"]')].length
          }))()`)).n;
        if (focus.census.reached !== reachable) {
          failures.push(`${SHELL} (${theme}/${state}): Tab reaches ${focus.census.reached} ` +
            `control(s) but ${reachable} of the ${focus.census.candidates} censused are ` +
            'tab-reachable. A control the census misses is measured by nothing here, and a ' +
            'control Tab cannot reach has no focus ring to measure.');
        }
        if (focus.census.unknownStops) {
          failures.push(`${SHELL} (${theme}/${state}): Tab stopped ${focus.census.unknownStops} ` +
            'time(s) on something the focus census never tagged, so that control is reachable ' +
            'by keyboard and judged by nothing.');
        }
        for (const r of focus.rows) {
          if (r.refused) { focusRefused.push({ ...r, theme, state }); continue; }
          focusChecked++;
          if (r.driftPx > 0) focusDrifted++;
          if (r.noisePx > 0) {
            focusNoisy++; focusNoiseMax = Math.max(focusNoiseMax, r.noisePx);
            focusNoiseRows.push({ ...r, theme, state });
          }
          if (r.motionN > 0) focusMotionRows.push({ ...r, theme, state });
          if (r.adjLostToNoise > 0 || r.coreLostToNoise > 0) focusEatenRows.push({ ...r, theme, state });
          if (r.settleTries > 1) focusSettleRows.push({ ...r, theme, state });
          /* Ownership is answered for the whole ring band or not at all, and
             the count of rows where it could not be is printed rather than
             left to be inferred from a refusal that quietly did not fire.
             This number was 88 of 216 before the sample was moved after the
             photographs and given a scroll (Stadiora/Aria#10686), and every
             one of those rows was one the all-foreign refusal could not
             reach. A silent subset is what makes "every sampled point is
             foreign" cheap to satisfy. */
          if (r.unsampledPts > 0) focusUnsampled++;
          /* An accounting invariant, not a measurement: the drifted pixels
             are a SUBSET of the ones the adjacency sampled, counted in the
             same pass over the same gate, so the count can never exceed it.
             It is asserted because that subset relation is the whole content
             of "measured against pixels focusing repainted" — count a pixel
             the adjacency threw away and the census becomes a number about a
             different set than the sentence printing it claims. Stated
             independently of how either is computed, so it does not move
             with a mutation to either. Proven on the SHELL, not by a fixture:
             every fixture ring here is an axis-aligned rectangle on integer
             pixel boundaries and has no antialiased edge at all (measured: 0
             blend pixels across all 10 fixture rows), so no fixture can tell
             a drift count that respects the blend gate from one that does
             not. button.btn.btn-primary can, because its corners are
             rounded: 145 of the pixels beside its ring are ring/surface
             blends and every one of them drifted. */
          if (r.driftPx > r.adjacentPx) {
            failures.push(`${SHELL} (${theme}/${state}): ${r.tag}` +
              `${r.cls ? '.' + r.cls.split(/\s+/).join('.') : ''} "${r.text}" reports ` +
              `${r.driftPx} drifted pixel(s) out of an adjacency of ${r.adjacentPx}. Drift is ` +
              'counted over the pixels the adjacency kept, so it cannot exceed it; a count ' +
              'that does is being taken over some other set of pixels than the one the ' +
              'census sentence names.');
          }
          if (!focusThinnest || r.adjacentPx < focusThinnest.adjacentPx) {
            focusThinnest = { ...r, theme, state };
          }
          const key = `${r.cls || r.tag}|${theme}`;
          const prev = focusWorst.get(key);
          if (!prev || r.ratio < prev.ratio) focusWorst.set(key, { ...r, theme, state });
        }
        for (const r of focusFindings(focus.rows)) focusBelow.push({ ...r, theme, state });
        if (verbose) {
          console.log(`  focused ${SHELL} [${theme}/${state}] — ${focus.rows.length} controls, ` +
            `${focus.census.reached} reached by Tab`);
        }
      }
    }

    /* A sweep that measured almost nothing reports the same "all good" as one
       that measured everything, so the floor is an assertion rather than a
       note. Set just under the real count — 1636 across the eight passes, 203
       to 206 in each — because a floor set far below what the page carries is
       a floor that never fires. */
    if (checked < 1400) {
      failures.push(`${SHELL}: only ${checked} text sites were judged across ` +
        `${THEMES.length} themes × ${STATES.length} states, so the sweep measured almost ` +
        'nothing. The shell carries 203 to 206 a pass, 1636 in total.');
    }

    /* Refused sites are failures, not footnotes. A guard that prints a skip
       and exits 0 reports a coverage it does not have — the #10255 shape,
       where 40 dropped sites hid 10 real failures. */
    const unjudgedRows = [...unjudged.values()].sort((a, b) => b.n - a.n);
    const unjudgedTotal = unjudgedRows.reduce((n, u) => n + u.n, 0);
    if (unjudgedTotal) {
      failures.push(`${SHELL}: ${unjudgedTotal} text site(s) could not be judged at all — ` +
        unjudgedRows.map((u) => `${u.unjudgeable}: ${u.tag}` +
          `${u.cls ? '.' + u.cls.split(/\s+/).join('.') : ''} ink "${u.ink}"` +
          `${u.detail ? ` (${u.detail})` : ''} ×${u.n}`).join('; ') +
        '. Nothing here speaks for them: teach the tool the case or fix the site.');
    }

    /* Reconcile what failed against what is frozen. Both directions: a site
       below AA that is not frozen is a new defect, and a frozen entry that no
       longer reproduces is a hole in the sweep — an exemption still standing
       over a site that was fixed, moved or deleted. A freeze list only
       asserted in one direction rots in the other. */
    const frozen = new Map();
    for (const e of KNOWN_BELOW_AA) {
      for (const st of e.states) frozen.set(`${e.theme}/${st} ${e.selector} "${e.text}"`, e);
    }
    const matched = new Map();
    for (const r of belowAA.sort((a, b) => a.ratio - b.ratio)) {
      const key = siteKey(r);
      if (frozen.has(key)) {
        if (!matched.has(key)) matched.set(key, []);
        matched.get(key).push(r);
        continue;
      }
      failures.push(`${SHELL} (${r.theme}/${r.state}): ${r.ratio.toFixed(2)}:1 needs ` +
        `${r.need.toFixed(1)}:1 — ${r.fg} on ${r.bg}` +
        `${r.surfaces > 1 ? ` (worst of ${r.surfaces} surfaces at the glyphs; ` +
          `best ${r.best.toFixed(2)}:1 on ${r.bestBg})` : ''}` +
        `, ${r.fontSize}px ${r.tag}${r.cls ? '.' + r.cls.split(/\s+/).join('.') : ''} "${r.text}"`);
    }
    for (const [key, e] of frozen) {
      const rows = matched.get(key) || [];
      if (rows.length !== 1) {
        failures.push(`${SHELL}: the frozen below-AA site ${key} matched ${rows.length} ` +
          'measured site(s), not 1. That entry exempts a site from this sweep, so it may ' +
          'not outlive what it exempts: delete it if the site was fixed or removed, or ' +
          'correct it if the site moved. (' + e.issue + ')');
        continue;
      }
      const got = rows[0];
      if (Math.abs(got.ratio - e.ratio) > FREEZE_TOLERANCE) {
        failures.push(`${SHELL}: the frozen below-AA site ${key} measures ` +
          `${got.ratio.toFixed(2)}:1, not the ${e.ratio.toFixed(2)}:1 it was frozen at. ` +
          `${got.ratio < e.ratio ? 'It got worse' : 'It improved'} — re-measure it, and ` +
          'either move the number or drop the entry. (' + e.issue + ')');
      } else if (got.need !== e.need) {
        failures.push(`${SHELL}: the frozen below-AA site ${key} now needs ` +
          `${got.need.toFixed(1)}:1, not the ${e.need.toFixed(1)}:1 it was frozen at. Every ` +
          'site needs AA_RATIO, so this fires only if that constant moved under the entry. ' +
          'Re-measure it. (' + e.issue + ')');
      }
    }
    frozenCount = [...matched.values()].reduce((n, r) => n + r.length, 0);
    if (frozenCount) {
      note(`${frozenCount} site(s) are below AA and frozen — this sweep does not fail on ` +
        'them, they are NOT part of the passing count below, and each is listed in ' +
        'KNOWN_BELOW_AA with the issue that tracks it');
    }

    /* ------------------------------------------- the focus sweep's accounts

       Same shape as the text sweep's, because the failure modes are the same
       ones: a sweep that measured almost nothing prints the same closing line
       as one that measured everything, a refusal that is not named is a site
       that left, and a freeze list asserted in one direction rots in the
       other. */
    if (focusChecked + focusRefused.length < FOCUS_SITE_FLOOR) {
      failures.push(`${SHELL}: only ${focusChecked + focusRefused.length} focus indicator(s) ` +
        `were looked at across ${THEMES.length} themes × ${STATES.length} states, so the ` +
        `focus sweep has collapsed — the floor is ${FOCUS_SITE_FLOOR}, and it is set to catch ` +
        'most of the sweep going missing rather than one pass going quiet. Every pass above ' +
        'prints how many controls Tab reached.');
    }

    const frozenRefusals = new Map();
    for (const e of KNOWN_UNMEASURABLE_FOCUS) {
      for (const st of e.states) {
        frozenRefusals.set(`${e.theme}/${st} ${e.selector} "${e.text}"`, e);
      }
    }
    const matchedRefusals = new Map();
    for (const r of focusRefused) {
      const key = focusKey(r);
      const e = frozenRefusals.get(key);
      /* The REASON is part of the entry. An exemption written for a
         box-shadow indicator must not go on covering the same control when
         its indicator changes to something else this tool declines for a
         different reason — that is a new fact about the page, not the one
         that was signed off.

         A substring test, and nothing here constrains `because` to be
         distinctive. Correct for every live entry — each is asked about one
         control and one refusal reason — and mutation-proven against a WRONG
         reason (F14, F27); NOT proven against an AMBIGUOUS one. The count of
         live entries is deliberately not written here: it was "four" until
         this PR deleted two of them, which is Stadiora/Aria#10365's shape
         again and is why the sentence no longer carries a number.
         "beside its ring" is a substring of three different refusal
         messages, so a `because` shortened to that would silently cover a
         refusal nobody signed off. Named rather than closed, for the reason
         in NOT COVERED: an assertion added here mid-review is guard code
         with no mutation behind it. */
      if (e && r.refused.includes(e.because)) {
        if (!matchedRefusals.has(key)) matchedRefusals.set(key, []);
        matchedRefusals.get(key).push(r);
        continue;
      }
      failures.push(`${SHELL} (${r.theme}/${r.state}): the focus indicator on ` +
        `${r.tag}${r.cls ? '.' + r.cls.split(/\s+/).join('.') : ''} "${r.text}" could not be ` +
        `judged — ${r.refused}` +
        `${e ? `. There IS a frozen entry for this control, but it was frozen for "${e.because}"` +
          ` and this is a different reason (${e.issue})` : ''}` +
        '. Nothing here speaks for it: teach the tool the case or fix the indicator.');
    }
    for (const [key, e] of frozenRefusals) {
      const rows = matchedRefusals.get(key) || [];
      if (rows.length !== 1) {
        failures.push(`${SHELL}: the frozen unmeasurable focus indicator ${key} matched ` +
          `${rows.length} refused site(s), not 1. That entry exempts a control from this ` +
          'sweep, so it may not outlive what it exempts: delete it if the indicator was ' +
          'fixed or the control removed, or correct it if it moved. (' + e.issue + ')');
      }
    }

    const frozenFocus = new Map();
    for (const e of KNOWN_BELOW_FOCUS) {
      for (const st of e.states) frozenFocus.set(`${e.theme}/${st} ${e.selector} "${e.text}"`, e);
    }
    const matchedFocus = new Map();
    for (const r of focusBelow.sort((a, b) => a.ratio - b.ratio)) {
      const key = focusKey(r);
      if (frozenFocus.has(key)) {
        if (!matchedFocus.has(key)) matchedFocus.set(key, []);
        matchedFocus.get(key).push(r);
        continue;
      }
      failures.push(`${SHELL} (${r.theme}/${r.state}): focus ring ${r.ratio.toFixed(2)}:1 needs ` +
        `${r.need.toFixed(1)}:1 — ${r.ringHex} against ${r.bg}` +
        `${r.surfaces > 1 ? ` (worst of ${r.surfaces} surfaces beside the ring; ` +
          `best ${r.best.toFixed(2)}:1 on ${r.bestBg})` : ''}` +
        `, ${r.ring} on ${r.tag}${r.cls ? '.' + r.cls.split(/\s+/).join('.') : ''} "${r.text}"`);
    }
    for (const [key, e] of frozenFocus) {
      const rows = matchedFocus.get(key) || [];
      if (rows.length !== 1) {
        failures.push(`${SHELL}: the frozen below-3:1 focus ring ${key} matched ${rows.length} ` +
          'measured ring(s), not 1. That entry exempts a ring from this sweep, so it may not ' +
          'outlive what it exempts: delete it if the ring was fixed or removed, or correct ' +
          'it if it moved. (' + e.issue + ')');
        continue;
      }
      const got = rows[0];
      if (Math.abs(got.ratio - e.ratio) > FREEZE_TOLERANCE) {
        failures.push(`${SHELL}: the frozen below-3:1 focus ring ${key} measures ` +
          `${got.ratio.toFixed(2)}:1, not the ${e.ratio.toFixed(2)}:1 it was frozen at. ` +
          `${got.ratio < e.ratio ? 'It got worse' : 'It improved'} — re-measure it, and ` +
          'either move the number or drop the entry. (' + e.issue + ')');
      } else if (!sameSurface(got.bg, e.against)) {
        /* The adjacent surface is half the measurement, so a ring that is
           still 2.73:1 against a DIFFERENT colour is a different fact and the
           entry no longer describes it. One byte per channel of slack, which
           is renderer noise in the mean over a bucket. Nothing reaches this
           line, or the ring-colour line under it, while KNOWN_BELOW_FOCUS is
           empty: control gets here only past the count check above, which
           needs an entry that still reproduces. See NOT COVERED. */
        failures.push(`${SHELL}: the frozen below-3:1 focus ring ${key} now lands on ` +
          `${got.bg}, not the ${e.against} it was frozen against. The ratio is unchanged, so ` +
          'this is the ring moving to another surface rather than the surface changing ' +
          'colour. Re-measure it. (' + e.issue + ')');
      } else if (got.ringHex !== e.ring) {
        failures.push(`${SHELL}: the frozen below-3:1 focus ring ${key} is now painted ` +
          `${got.ringHex}, not the ${e.ring} it was frozen at. (` + e.issue + ')');
      }
    }
    frozenFocusCount = [...matchedFocus.values()].reduce((n, r) => n + r.length, 0);
    const frozenRefusalCount = [...matchedRefusals.values()].reduce((n, r) => n + r.length, 0);
    if (frozenFocusCount || frozenRefusalCount) {
      note(`${frozenFocusCount} focus ring(s) are below ${FOCUS_RATIO.toFixed(1)}:1 and ` +
        `${frozenRefusalCount} focus indicator(s) cannot be measured at all — frozen, NOT part ` +
        'of the passing count below, each listed in KNOWN_BELOW_FOCUS or ' +
        'KNOWN_UNMEASURABLE_FOCUS with the issue that tracks it');
    }

    if (!failures.length && !unjudgedTotal) {
      note(`${checked - frozenCount} rendered text sites across ${THEMES.length} themes × ` +
        `${STATES.length} states meet WCAG AA, ${exempt} exempt as inactive controls`);
      const floor = [...worst.values()].sort((a, b) => a.ratio - b.ratio).slice(0, 5);
      console.log('    closest five to their threshold:');
      for (const r of floor) {
        console.log(`      ${r.ratio.toFixed(2)}:1 (needs ${r.need.toFixed(1)})  ${r.theme.padEnd(5)}` +
          ` ${r.fg} on ${r.bg}  ${r.tag}${r.cls ? '.' + r.cls.split(/\s+/).join('.') : ''}  "${r.text}"` +
          `${frozen.has(siteKey(r)) ? '   [frozen, below AA]' : ''}`);
      }
      note(`${focusChecked - frozenFocusCount} rendered focus indicators across ` +
        `${THEMES.length} themes × ${STATES.length} states meet WCAG ` +
        `${FOCUS_RATIO.toFixed(1)}:1 against the surfaces they land on`);
      const focusFloor = [...focusWorst.values()].sort((a, b) => a.ratio - b.ratio).slice(0, 5);
      console.log('    closest five focus rings to their threshold:');
      for (const r of focusFloor) {
        console.log(`      ${r.ratio.toFixed(2)}:1 (needs ${r.need.toFixed(1)})  ${r.theme.padEnd(5)}` +
          ` ${r.ringHex} beside ${r.bg}  ${r.tag}${r.cls ? '.' + r.cls.split(/\s+/).join('.') : ''}` +
          `  "${r.text}"  offset ${r.offset}` +
          `${frozenFocus.has(focusKey(r)) ? '   [frozen, below 3:1]' : ''}`);
      }
      /* Derived, never typed. How much room the shell has over
         FOCUS_MIN_ADJACENT is a fact about today's page, and a fact about
         today's page written into a comment is what Stadiora/Aria#10365 was.
         This prints it from the run instead, so it cannot drift: it is either
         right or absent. */
      if (focusThinnest) {
        console.log(`    thinnest sample any of those worst-ofs was taken over: ` +
          `${focusThinnest.adjacentPx} pixel(s) of surface beside ` +
          `${focusThinnest.tag}${focusThinnest.cls ? '.' + focusThinnest.cls.split(/\s+/).join('.') : ''}` +
          ` "${focusThinnest.text}" (${focusThinnest.theme}/${focusThinnest.state}), ` +
          `against a floor of ${FOCUS_MIN_ADJACENT}`);
      }
      /* Also derived. Prints the answer to "was the old two-photograph
         precondition true?" for today's page, every run. Every ring's
         surface is read from the third photograph; this is how many of them
         would have got a DIFFERENT sample from the second. */
      console.log(`    ${focusDrifted} of those ${focusChecked} ring(s) are measured against ` +
        'pixels that focusing repainted, which the two-photograph method this replaced would ' +
        'have dropped from the worst-of rather than reported');
      /* THE NOISE FLOOR, MEASURED RATHER THAN CHOSEN (Stadiora/Aria#10778).
         Two captures of the same unfocused page, back to back, nothing
         touched in between. Every pixel that disagrees is a pixel this
         renderer will not hold still, and it is excluded from the change
         mask by name rather than tolerated by size.
         Print it because a mask whose floor comes from the run is only
         honest if the run says what the floor was. A number here that
         approaches a ring's own pixel count is the mask starting to eat
         indicators, and that is visible in this line long before it is
         visible in a verdict. */
      console.log(`    ${focusNoisy} of them sat on pixels this renderer would not hold still ` +
        `between two identical captures (worst row: ${focusNoiseMax} pixel(s)), excluded by ` +
        'identity rather than by a tolerance, so an indicator smaller than the noise is still ' +
        'seen');
      /* Name the noisiest rows, because the summary max above is a number
         with nowhere to go. A run on ubuntu-latest reported a worst row of
         32817 pixels where the run before it reported 6, and the line as it
         stood could say which renderer but not which control, which clip, or
         what fraction of it -- so it could not tell a glyph edge from a
         region in motion. That distinction is the whole safety argument for
         a mask, so it is printed. */
      for (const r of focusNoiseRows.sort((a, b) => b.noisePx - a.noisePx).slice(0, 5)) {
        const frac = r.clipPx ? (100 * r.noisePx / r.clipPx) : 0;
        console.log(`      ${String(r.noisePx).padStart(7)} px  ${frac.toFixed(3).padStart(7)}% of a ` +
          `${r.clipPx}px clip  ${r.theme}/${r.state}  ${r.tag}${r.cls ? '.' + r.cls.split(/\s+/).join('.') : ''}` +
          `  "${r.text}"`);
      }
      console.log(`    ${focusUnsampled} of them could not have their ring band fully ` +
        'hit-tested, so the all-foreign refusal was not offered a partial sample to agree with');
      /* DIAGNOSTIC, not yet a refusal. How many judged rows had something
         animating inside the clip while they were photographed, asked of
         document.getAnimations() rather than guessed from pixel counts. */
      const motionNames = {};
      for (const r of focusMotionRows) {
        for (const k of String(r.motionNames || '').split(', ').filter(Boolean)) {
          motionNames[k] = (motionNames[k] || 0) + 1;
        }
      }
      console.log(`    ${focusMotionRows.length} of them were photographed with something still ` +
        `animating inside the clip: ${Object.keys(motionNames).sort().map((k) => `${k} x${motionNames[k]}`).join(', ') || 'nothing'}`);
      /* THE NUMBER THAT MATTERS, and the one the summary could not say. Not
         how much the mask removed from the CLIP -- most of a clip is
         background nobody measures -- but how much it removed from the two
         things a verdict is made of: the ring, and the surface beside it. */
      console.log(`    ${focusSettleRows.length} of them were still painting when first ` +
        `photographed and were re-photographed until they held still (floor ${FOCUS_SETTLE_FLOOR} ` +
        `pixel(s), at most ${FOCUS_SETTLE_TRIES} attempts)`);
      for (const r of focusSettleRows.sort((a, b) => b.settleDiff - a.settleDiff).slice(0, 5)) {
        console.log(`      settled to ${r.settleDiff} pixel(s) after ${r.settleTries} attempt(s)` +
          `  ${r.theme}/${r.state}  ${r.tag}${r.cls ? '.' + r.cls.split(/\s+/).join('.') : ''}` +
          `  "${r.text}"`);
      }
      console.log(`    ${focusEatenRows.length} of them had the noise mask remove a pixel that ` +
        'would otherwise have been ring or surface beside the ring');
      for (const r of focusEatenRows.sort((a, b) =>
        (b.adjLostToNoise + b.coreLostToNoise) - (a.adjLostToNoise + a.coreLostToNoise)).slice(0, 5)) {
        const share = r.adjacentPx + r.adjLostToNoise
          ? (100 * r.adjLostToNoise / (r.adjacentPx + r.adjLostToNoise)) : 0;
        console.log(`      surface ${r.adjLostToNoise}/${r.adjacentPx + r.adjLostToNoise} ` +
          `(${share.toFixed(1)}%)  ring ${r.coreLostToNoise}/${r.corePx + r.coreLostToNoise}` +
          `  ${r.theme}/${r.state}  ${r.tag}${r.cls ? '.' + r.cls.split(/\s+/).join('.') : ''}  "${r.text}"`);
      }
      for (const r of focusMotionRows.slice(0, 5)) {
        console.log(`      ${r.theme}/${r.state}  ${r.tag}${r.cls ? '.' + r.cls.split(/\s+/).join('.') : ''}` +
          `  "${r.text}"  noise ${r.noisePx}px  animations ${r.motionN} (${r.motionNames})`);
      }
    }
  }
} finally {
  cdp?.close();
  browser.kill();
  server.close();
  /* Best effort: Chrome can still be flushing its profile as this runs, and a
     failed cleanup must not turn a passing sweep into a crash. */
  try {
    fs.rmSync(profile, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
  } catch { /* the run is over; a leftover profile directory is not a finding */ }
}

if (failures.length) {
  console.error('\nFAIL\n' + failures.map((f) => '  - ' + f).join('\n') + '\n');
  process.exit(1);
}
console.log(selfTestOnly
  ? '\nSelf-test only: the tool proved itself and measured no page.\n'
  : '\nEvery text site this tool reaches on the v2 shell meets WCAG AA, and every focus ring ' +
    'it can measure meets SC 1.4.11, in both themes and ' +
    `all four states${frozenCount ? `, except the ${frozenCount} frozen in KNOWN_BELOW_AA` : ''}` +
    `${frozenFocusCount ? ` and the ${frozenFocusCount} in KNOWN_BELOW_FOCUS` : ''}. ` +
    'What it does not reach is in NOT COVERED in ops/README.md, and the sweep fails rather ' +
    'than shrinks when it meets something new.\n');
