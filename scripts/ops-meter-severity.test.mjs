/* Meter severity, measured as painted pixels rather than declared colours.
 *
 * Stadiora/Aria#10825: `.meter.ok/.warn/.bad/.vio` differed in exactly one
 * declaration, `--c`, so severity was carried by hue and nothing else. A
 * reader who cannot separate those hues -- and roughly one man in twelve
 * cannot separate the amber from the emerald -- receives a bar that means
 * "in trouble" and a bar that means "fine" as the same bar. WCAG 2.2 SC 1.4.1.
 *
 * WHAT THE FIX IS
 *
 * Severity is now also a NOTCH COUNT: ok runs clean, warn carries one notch,
 * bad two, vio three. Notches are grooves cut into the fill's trailing end in
 * the page background colour, drawn as pseudo-element BORDERS because a
 * border is geometry -- `forced-colors` recolours it instead of discarding it.
 *
 * WHAT THIS FILE MEASURES, AND WHY IT IS PIXELS
 *
 * Asserting that aria.css contains a `border-right-width` pins a string, not a
 * notch. Three separate defects found while building this fix were invisible
 * to any source assertion and visible in a screenshot:
 *
 *   1. A notch flush with the fill's trailing edge is not a notch. It just
 *      makes the bar 2px shorter, so `warn` rendered identically to `ok`.
 *   2. The reset in aria.css is `*`, which does not match a pseudo-element,
 *      so these ran as content-box and every offset was 4px out -- landing
 *      `vio`'s third groove exactly on top of its second and rendering `vio`
 *      as `bad`. No pane draws a `vio` meter today, so only a synthetic tone
 *      in a real document can catch that one, and claim 4 is that arm.
 *   3. The first groove colour, `color-mix(var(--c) 30%, var(--bg))`,
 *      measured 2.67:1 against a light-theme `bad` fill. Below 1.4.11, and
 *      no source assertion would ever have said so.
 *
 * So every number here comes from `Page.captureScreenshot` of the meter's own
 * box, decoded, and read along the row through the middle of the bar.
 *
 * STADIORA/ARIA#10848, THE SECOND DEFECT THIS FILE FOUND
 *
 * The value ratchet added above caught its own subject: in light theme the
 * filled part measured 2.27:1 against the UNFILLED part, and the boundary
 * between them is what carries the value, so it is a graphical object owing
 * 3:1 under SC 1.4.11. The track is `color-mix(var(--ink) 10%, transparent)`
 * -- ONE declaration resolving to opposite things, a pale grey over a
 * near-white card and a dark wash over a near-black one -- so only light
 * theme failed.
 *
 * The fix repoints each tone's `--c` at the `-ink` grade of the same hue,
 * and the untoned fallback with it. That token family is defined per theme as
 * "the legible grade of this hue", and in the DARK block each `-ink` is an
 * alias of the base token, so dark theme is byte-identical by construction
 * and measured so. Light theme moves to 3.64:1 worst. Two side effects, both
 * measured and both good: the notches are cut in `--bg` so a darker fill
 * IMPROVES them (4.28:1 -> 6.36:1 worst), and fill-against-card rose from
 * 2.87:1 to 4.78:1 -- which means `origin/main` was under 3:1 on the CARD
 * relationship too, and this change repairs a SECOND SC 1.4.11 failure that
 * neither #10848 nor the first draft of this file knew about.
 *
 * One side effect is a real cost. Every `-ink` grade is darker, and darker
 * colours sit closer together, so light-theme hue separation compresses by
 * 33% at the closest pair -- `none` vs `ok`, 59.2 -> 39.9 RGB distance. That
 * is acceptable ONLY because #10825 moved severity off hue and onto notch
 * count, which claim 4 binds without reference to colour. Claim 9 stops the
 * compression before the tones become one colour.
 *
 * A groove is found, never assumed to be at a known offset: the row's MEDIAN
 * luminance is the fill level (grooves are at most 6px of a 120px bar, so the
 * median cannot be one), and a groove is a run of pixels standing clear of
 * that level. The separation is wide and was measured, not picked: the
 * smoothest ungrooved fill varies by 1.10:1 end to end, the weakest real
 * groove clears 4.5:1, and the detection threshold sits at 1.8:1 between them.
 *
 * THE BOX IS THE CLIPPED BOX
 *
 * `.meter` is `overflow: hidden` and `getBoundingClientRect` is blind to
 * clipping -- the lesson of Stadiora/Aria#10706, which cost a wrong reading
 * again while this file was being written. Every box below is the
 * INTERSECTION of the fill's rect and the track's, so a fill reported as
 * 120px wide inside a 20px track is measured as 20px.
 *
 * NOT COVERED
 *
 * - Severity on any pane's own meter. Only Usage draws one, a SERIES bar per
 *   feature row coloured by its app (`.meter.tone-cyan`, `.tone-violet`), and
 *   it carries no severity, so what the sweep judges there is the bar -- value
 *   against track, fill against the card it sits on, forced-colors -- plus
 *   that the two apps' hues stay apart. The panes' bars read the stub's `ready`
 *   usage population, because Usage draws no feature row on a window too thin
 *   to report. Reaching them first failed claim 7, 2.44:1 to 2.50:1 fill
 *   against track in light theme, because `.tone-cyan` and `.tone-violet` set
 *   `--c` to the bright token and not the `-ink` one the severity tones use;
 *   `.meter.tone-*` in `aria.css` now takes the `-ink` grade, and removing it
 *   fails claim 7 again.
 * - No greyscale arm. It would not be independent evidence: relative
 *   luminance already discards hue, so a greyscale pass measures the same
 *   numbers a second time. The hue-free claim IS claim 5.
 * - Real forced-colors, as opposed to `Emulation.setEmulatedMedia`. Chromium
 *   maps the emulated palette to one fixed high-contrast scheme; a Windows
 *   user's own palette is not driven here.
 * - `.meter-fill`, the v1 spelling, which takes tone classes of its own. It
 *   is styled only in `ops.css`, which no pane loads -- `login.html` and
 *   `setup.html` are its only two pages and neither draws a meter.
 * - Whether three notches remain countable to a reader at arm's length. The
 *   claims here are that they are painted, counted and contrast; legibility
 *   at a distance is a judgement no oracle makes.
 * - Whether a capture that came back uniform is uniform because the bar is
 *   blank or because the capture failed. The sweep no longer has to tell
 *   those apart: it stopped creating the second case by scrolling each meter
 *   on screen before reading it (Stadiora/Aria#10871), rather than by
 *   detecting a bad capture and retrying, which could swallow a genuinely
 *   blank bar. A blank bar is what the two forced-colors claims exist to
 *   catch, so a retry there would have been a guard eating its own evidence.
 * - The UNFILLED track's own visibility against the card behind it. Measured
 *   by this sweep's instrument on the surfaces that actually surround a meter
 *   -- 1.21:1 to 1.34:1 in dark and 1.24:1 to 1.33:1 in light, n=46 per theme
 *   -- and NOT claimed; `METER_SUMMARY=1` prints it under `[not claimed]`.
 *   The track is a deliberate 10% ink wash, both themes read about the same,
 *   and #10848's fix does not move it: it is the fill that changed. Whether a
 *   bar whose maximum is invisible reports its value is a separate question
 *   from whether the filled part is visible, and widening this file to answer
 *   it would repaint the base appearance of a component on every pane. Raised
 *   as Stadiora/Aria#10891 rather than folded in here.
 * - A meter that inherits a `--c` from a `.tone-*` ancestor without carrying
 *   a tone class of its own. Custom properties inherit, and `--c` is set by
 *   `.dot.*`, the six `.tone-*` classes and four pane sheets this file does
 *   not own. Such a bar would paint the inherited hue's BASE grade rather
 *   than its ink grade, which is the 2.27:1 defect again for that one bar.
 *   Claim 7 measures every meter it finds and would red on it -- but only
 *   once one exists, and today ZERO of 96 meters inherit a `--c`, so nothing
 *   currently exercises that path. An earlier draft asserted this directly;
 *   the assertion could not distinguish the case it was named for from an
 *   ordinary untoned bar, so it is recorded here instead of claimed.
 * - Whether the two card strips ever disagree. `CARD_AGREE` has rejected 0 of
 *   100 instrumented readings, worst ratio 1.000000. The gate is retained for
 *   a future layout that puts content between 18px and 26px above a track;
 *   as of this head it decides nothing, and no mutation in the battery kills
 *   it.
 * - Whether two tones are PERCEPTUALLY distinct. Claim 9 uses euclidean RGB
 *   distance, which is not a perceptual metric; a fixed distance means
 *   different things in different parts of the space. It binds collapse --
 *   two tones resolving to one colour -- and nothing finer. A real answer
 *   wants CIEDE2000 and a stated observer, which is a judgement, not a pixel.
 * - Claim 8 as an INDEPENDENT claim. It is nearly subsumed by claim 7. The
 *   track is `color-mix(var(--ink) 10%, transparent)` -- a translucent wash OF
 *   the card -- so card and track move together, and in light theme the card
 *   is lighter than the track, which makes fill-vs-card ALWAYS the easier of
 *   the two ratios. Any realistic payload that reds claim 8 reds claim 7
 *   first; T15, the verbatim `origin/main` revert, reds both. Reaching claim 8
 *   while claim 7 stays green takes T17's contrivance -- an opaque dark track
 *   with fills lightened to sit between it and the card. Claim 8 is kept
 *   because it names the trade #10848 makes explicitly, not because it is
 *   independently reachable.
 * - The surface BELOW a meter. Claim 8 reads two strips above the track's top
 *   edge, because that is where every meter on this board has clear card. A
 *   bar sitting on a boundary -- card above, table row tint below -- would be
 *   judged against the better of its two surfaces and pass on the easier one.
 * - A groove displaced onto UNFILLED track. This was claimed and then
 *   withdrawn, because it was measured and the instrument cannot see it.
 *   Pushing the first groove 6px past the fill's trailing edge moves the
 *   bare-track region by 1.21-1.27:1 on the 18 of 96 readings it reaches --
 *   per-reading figures, from comparing a mutated run against a clean one,
 *   not from anything printed below. What IS printed, by `METER_SUMMARY=1`,
 *   is the sweep-wide widest deviation from track level: 1.29:1, and it does
 *   not move when the payload is applied. That single number settles the
 *   withdrawal on its own and settles it harder than the per-reading pair
 *   does: the track's own noise floor, 1.29:1, is ALREADY ABOVE the 1.27:1
 *   the defect produces, so the signal is not merely under this scan's 1.8:1
 *   detect threshold, it is inside the noise. Lowering the threshold to reach
 *   it would key the instrument to the payload. The GEOMETRY regression that
 *   produces a stray groove is bound -- that exact payload is battery row T8,
 *   killed by three notch-count claims -- so what is not covered is the stray
 *   mark itself, not the fault that makes one.
 * - That `idx` numbers the DOCUMENT and not the filtered array READ_METERS
 *   returns. The invariant is right, since `focusMeter` addresses
 *   `querySelectorAll('.meter')`, but nothing can falsify it today. Measured in
 *   antonyrugama/aria-website#185 at 1118c7f: the zero-area filter drops
 *   meters only on spend's loading and empty states, and there it drops all
 *   five, so no kept meter ever follows a dropped one and the two numberings
 *   coincide on every board this sweep reads. Renumbering from the filtered
 *   array would go unnoticed until some board keeps a meter after a
 *   zero-width one.
 */

import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { inflateSync } from 'node:zlib';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const { stub } = await import(path.join(ROOT, 'scripts/ops-api-stub.mjs'));

const MIME = {
  '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8', '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2'
};

/* -------------------------------------------------------------------- CDP */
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
  for (let i = 0; i < 300; i++) {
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
  ws.onmessage = (e) => {
    const m = JSON.parse(e.data);
    if (m.id !== undefined) {
      const p = pending.get(m.id);
      pending.delete(m.id);
      if (m.error) p.reject(new Error(JSON.stringify(m.error)));
      else p.resolve(m.result);
      return;
    }
    seen.add(m.method);
    for (const w of waiters.splice(0)) w(m.method);
  };
  return {
    ready: new Promise((resolve, reject) => { ws.onopen = resolve; ws.onerror = reject; }),
    close: () => ws.close(),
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

/* Minimal decoder for the 8-bit images Chromium's screenshots produce.
   Dependency-free on purpose: this repository has no package manager. */
function decodePNG(buf) {
  if (buf.readUInt32BE(0) !== 0x89504e47) throw new Error('not a PNG');
  let pos = 8;
  let width = 0, height = 0, depth = 0, colorType = 0, interlace = 0;
  const idat = [];
  let palette = null;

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

  const data = new Uint8Array(width * height * 3);
  for (let i = 0, n = width * height; i < n; i++) {
    let r, g, b;
    if (colorType === 0) { r = g = b = out[i]; }
    else if (colorType === 2) { r = out[i * 3]; g = out[i * 3 + 1]; b = out[i * 3 + 2]; }
    else if (colorType === 3) {
      const idx = out[i];
      r = palette[idx * 3]; g = palette[idx * 3 + 1]; b = palette[idx * 3 + 2];
    } else if (colorType === 4) { r = g = b = out[i * 2]; }
    else { r = out[i * 4]; g = out[i * 4 + 1]; b = out[i * 4 + 2]; }
    data[i * 3] = r; data[i * 3 + 1] = g; data[i * 3 + 2] = b;
  }
  /* A screenshot composited onto the page is opaque; an alpha channel that is
     not 255 would mean the sample is not the painted colour. Chromium returns
     colour type 2 here, so this is a guard on a decode path that could change
     rather than a mechanism this page exercises. */
  if (colorType === 4 || colorType === 6) {
    for (let i = 0, n = width * height; i < n; i++) {
      const a = colorType === 4 ? out[i * 2 + 1] : out[i * 4 + 3];
      if (a !== 255) throw new Error('screenshot pixel is not opaque, so it is not a painted colour');
    }
  }
  return { width, height, data };
}

function relativeLuminance([r, g, b]) {
  const f = (c) => {
    const v = c / 255;
    return v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
  };
  return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
}

function contrast(a, b) {
  const la = relativeLuminance(a), lb = relativeLuminance(b);
  const hi = Math.max(la, lb), lo = Math.min(la, lb);
  return (hi + 0.05) / (lo + 0.05);
}

function hex([r, g, b]) {
  return '#' + [r, g, b].map((c) => Math.round(c).toString(16).padStart(2, '0').toUpperCase()).join('');
}

/* ------------------------------------------------------------------ claims */

/* Rank is the contract: how many notches each tone owes. A meter with no tone
   owes none, which is why `ok` and an untoned bar are allowed to look alike --
   neither is reporting a problem. */
const RANK = { ok: 0, warn: 1, bad: 2, vio: 3 };
const TONES = Object.keys(RANK);

/* The other vocabulary a `.meter` takes: `.meter.tone-<hue>`, a SERIES colour.
   Usage draws one meter per feature row, coloured by the app the row belongs
   to, and that hue says which app, not how bad anything is -- so it owes no
   notch, is not a severity tone, and is not held to the severity claims about
   hue. It is held to everything a bar is held to (value, card, track) and to
   one claim of its own: two series on the same board must not read as one
   colour, because colour is the only thing that tells the apps apart. */
const SERIES = ['tone-amber', 'tone-blue', 'tone-cyan', 'tone-emerald', 'tone-rose', 'tone-violet'];

/* Between 1.10:1, the widest end-to-end variation an ungrooved gradient fill
   showed, and 4.54:1, the weakest groove any theme produced. Both measured. */
const GROOVE_DETECT = 1.8;

/* WCAG 2.2 SC 1.4.11. The groove is the severity channel, so it is a part of
   a graphic required to understand the content, and it is held to the same
   3:1 an interface component is. */
const GROOVE_CONTRAST = 3;

/* Same threshold, different subject: the filled part of the bar against the
   unfilled part. This is the VALUE, not the severity, and before this fix it
   measured 1:1 under forced-colors because the fill painted nothing at all. */
const VALUE_CONTRAST = 3;

/* In NORMAL rendering the light theme did not reach that, and never had: the
   track is `color-mix(var(--ink) 10%, transparent)` over a near-white card,
   and the fills measured 2.27:1 to 3.08:1 against it -- a real SC 1.4.11
   shortfall, filed as Stadiora/Aria#10848 and DISCHARGED here.

   The fix routes the fill through the `-ink` grade of its own tone
   (`aria.css:756-765`), which the light block defines as genuinely darker and
   the DARK block defines as an alias of the base token -- so dark theme is
   byte-identical and only the failing theme moved. Measured after: light
   3.64:1 to 4.59:1, dark unchanged at 4.54:1 to 6.80:1.

   This was a ratchet at 2.2 while the shortfall stood, with an inverted
   assertion that reds the moment the worst reading cleared 3:1 so the ratchet
   could not outlive the issue in silence. It fired, which is how #10848 came
   to be fixed here, and both halves are now gone: ONE threshold, the SC
   1.4.11 one, applied to every bar in both themes. */

/* Trimmed from each end of a sampled row. A bar has an antialiased boundary
   against whatever is behind it, and a ramp pixel is neither fill nor groove.
   The nearest groove sits 4px in, so nothing real is inside this trim. */
const EDGE_TRIM = 2;

/* Literal floors, stated here rather than counted from the run. A floor
   derived from the thing under test cannot fail: a board that rendered no
   meters at all would satisfy "every meter rendered is correct" in silence.
   Measured today: 28 meters, 14 in each theme -- the synthetic arm's 4 tones
   plus the 10 that Usage draws (5 feature rows, in its `live` and `degraded`
   states). Only Usage draws a meter, so only those 10 are the panes' and they
   are all untoned series bars; every toned meter is the synthetic arm's.

   These were 40, 24 and 8 when Aria AI's scoring drawing painted 76 of the
   board's 96 meters and Money's rows the rest. Both are gone (R54: the first
   was invented figures, the second was rebuilt in #203). The floors sit on
   what the board measures today, so a pane that stops drawing its bars drops
   under them; `REAL_METERS` is what says how many of those are the panes'. */
const METER_FLOOR = 28;
const TONED_FLOOR = 8;
const VALUE_FLOOR = 14;

/* How many meters the panes draw in this sweep, declared, and the files that
   draw one. `pane-usage.js` draws one per feature row, which the stub reaches
   in its `ready` population (the sweep asks for it): 5 rows in each of the
   `live` and `degraded` states, in each theme. `pane-data.js` `meterRow` has
   no caller. Both are named so that a drawer nobody listed, or a stub that
   stops reaching one, fails the inventory test instead of changing what the
   board means. */
const REAL_METERS = 20;
const METER_DRAWERS = ['pane-data.js', 'pane-usage.js'];

/* #10848's fix darkens the light-theme fill to clear 3:1 against the TRACK,
   and the obvious way to cheat that is to darken it against everything -- the
   card included. These bind the other side of the trade. Distances are in px
   above the track's top edge. They are NOT clearing the bar's glow: `.meter`
   sets `overflow: hidden`, which clips the child's outer `box-shadow`
   entirely, so no halo is painted above the track at any distance. 18 and 26
   were picked to clear the track's own top rows -- a 3px strip nearer than
   about 6px straddles them and the uniformity gate rejects it -- and to sit
   below the card's own padded content. */
const CARD_NEAR = 18;
const CARD_FAR = 26;
const CARD_CONTRAST = 3;
/* Both literal. A strip spanning more than CARD_UNIFORM top-to-bottom is not
   one surface; two strips further apart than CARD_AGREE are not the same
   surface. HONEST RECORD of what the second strip has done so far: across
   100 instrumented readings the two returned EXACTLY equal luminance, worst
   ratio 1.000000, so `CARD_AGREE` has rejected nothing and the `readCard`
   role-conservative pick has always chosen between two identical numbers.
   Kept, not deleted, for a narrow and stated reason: the region between 18
   and 26 is not guaranteed empty forever -- instrumented readings at other
   distances differ by up to 7.22x where real card content intervenes -- so a
   layout change that puts a border or a label between the two strips is the
   case this gate exists to catch. It has caught none to date. */
const CARD_UNIFORM = 1.1;
const CARD_AGREE = 1.03;
/* And a population floor, because a claim that judges nothing passes: if the
   uniformity gate ever rejected every strip, "every bar clears 3:1 against
   its card" would be vacuously true. Applied PER THEME -- a pooled floor is
   satisfied by either theme alone, so a change that makes light-theme cards
   non-uniform empties light's population while dark's readings keep the
   count healthy and the claim silently judges one theme. T19 in the battery
   is that payload. Counted today: 14 per theme, the synthetic arm's 4 plus
   the 10 that Usage's feature rows draw, each read off its real `.card`. */
const CARD_FLOOR = 14;

/* The severity hues are closer together after #10848 than before it --
   measured, light theme, closest pair `none` vs `ok` at 59.2 -> 39.9 RGB
   distance, a 33% compression. That is acceptable ONLY because #10825 moved
   severity off hue and onto notch count, which the separability claim below
   binds independently. This floor stops the compression continuing until the
   tones are one colour; it is literal, and sits under the measured minimum
   rather than on it. */
const TONE_SEPARATION = 30;

/* How many series pairs the board must offer per theme. Usage draws two apps'
   feature rows, so one pair is the honest floor; zero would mean the series
   claim had nothing to compare. */
const SERIES_PAIRS_FLOOR = 1;

/* Which severities must be caught drawing, per theme, declared rather than
   counted. The totals above cannot do this job: `RANK.ok` is 0, so a board of
   nothing but `ok` meters clears them with no notch on screen, and a payload
   that deletes every `bad` reading leaves them green while the notch claims
   judge nothing. No pane draws a toned meter today, so the synthetic arm is
   what supplies them; it builds all four, `vio` included, which is the only
   thing that caught `vio` rendering identically to `bad`. */
const REQUIRED_REAL = ['warn', 'bad'];

const THEMES = ['dark', 'light'];
const PANES = ['alerts', 'problems', 'usage', 'evaluations', 'jobs-live', 'releases',
  'run-history', 'settings', 'spend', 'users'];
const STATES = ['live', 'loading', 'empty', 'degraded'];
const VIEWPORT = { width: 1440, height: 1000 };


/* ------------------------------------------------------------------ server */

const server = http.createServer((req, res) => {
  const url = new URL(req.url, 'http://127.0.0.1');
  if (url.pathname.startsWith('/api/')) {
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify(stub(url.pathname, url.search, { usage: 'ready' })));
    return;
  }
  const file = path.join(ROOT, url.pathname.replace(/^\/+/, ''));
  if (!file.startsWith(ROOT) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) {
    res.writeHead(404);
    res.end('not found');
    return;
  }
  res.writeHead(200, { 'content-type': MIME[path.extname(file)] || 'application/octet-stream' });
  res.end(fs.readFileSync(file));
});

await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
const origin = `http://127.0.0.1:${server.address().port}`;

/* Outside the checkout on Actions, inside it on a laptop, same as the other
   browser suites here. A profile written into the checkout is one `git add -A`
   away from being committed by whoever works in the tree next. */
const profile = fs.mkdtempSync(path.join(process.env.RUNNER_TEMP || ROOT, '.ops-meter-'));
const browser = spawn(chromePath(), ['--headless=new', '--remote-debugging-port=0',
  `--user-data-dir=${profile}`, '--no-first-run', '--no-default-browser-check',
  '--disable-gpu', '--force-device-scale-factor=1', '--hide-scrollbars',
  `--window-size=${VIEWPORT.width},${VIEWPORT.height}`, 'about:blank'], { stdio: 'ignore' });

const page = await devtools(await devtoolsPort(profile), '/json/new?about:blank', 'PUT');
const cdp = connect(page.webSocketDebuggerUrl);
await cdp.ready;
await cdp.send('Page.enable');
await cdp.send('Runtime.enable');
await cdp.send('Emulation.setDeviceMetricsOverride',
  { ...VIEWPORT, deviceScaleFactor: 1, mobile: false });

after(async () => {
  try { cdp.close(); } catch {}
  try { browser.kill('SIGKILL'); } catch {}
  try { server.close(); } catch {}
  try { fs.rmSync(profile, { recursive: true, force: true }); } catch {}
});

async function evaluate(expression) {
  const r = await cdp.send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
  if (r.exceptionDetails) {
    throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text || 'evaluate failed');
  }
  return r.result.value;
}

await cdp.send('Page.addScriptToEvaluateOnNewDocument', {
  source:
    `localStorage.setItem('ops-api-base', ${JSON.stringify(origin)});` +
    "sessionStorage.setItem('ops-refresh', JSON.stringify({ t: 'stub', s: 'adm_1' }));" +
    'window.__opsReady = false;' +
    "addEventListener('ops:ready', function () { window.__opsReady = true; });"
});

/* A readiness signal, not a sleep. Stadiora/Aria#10775 was filed against this
   author's own earlier sweep for pacing with fixed timeouts, which red
   spuriously when the runner is busy -- and a guard that reds under contention
   fires on somebody else's pull request, about nothing. */
async function navigate(url) {
  await evaluate('window.__opsReady = false').catch(() => {});
  await cdp.send('Page.navigate', { url });
  for (let i = 0; i < 900; i++) {
    if (await evaluate('window.__opsReady === true').catch(() => false)) return;
    await new Promise((r) => setTimeout(r, 40));
  }
  throw new Error(`pane never signalled ops:ready: ${url}`);
}

/* The geometry this file measures is the geometry it waits on: poll the meter
   boxes until the same answer comes back three times running. A bar whose
   width is still animating cannot pass this, and no wall-clock guess is made
   about how long that takes. */
async function settleMeters() {
  let last = null, stable = 0;
  for (let i = 0; i < 900; i++) {
    const now = await evaluate(FINGERPRINT);
    if (now === last) { if (++stable >= 3) return now; } else { stable = 0; last = now; }
    await new Promise((r) => setTimeout(r, 40));
  }
  throw new Error('meter geometry never settled');
}

const FINGERPRINT = `Array.prototype.map.call(document.querySelectorAll('.meter i'), function (i) {
  var r = i.getBoundingClientRect();
  return Math.round(r.x) + ':' + Math.round(r.width);
}).join('|') + '#' + document.fonts.status`;

/* Every box is the intersection of the fill's rect with the track's, because
   the track is overflow:hidden and a rect does not know that. `idx` is the
   position in `querySelectorAll('.meter')` and not in the array this returns,
   because the array is filtered below and `focusMeter` addresses the document.
   The geometry here is read before any scrolling and is used for identity and
   for the width floors; what the capture is aimed at comes from `focusMeter`,
   re-read after the scroll that put the meter on screen. */
const READ_METERS = `Array.prototype.map.call(document.querySelectorAll('.meter'), function (m, n) {
  var i = m.querySelector('i');
  if (!i) return null;
  var t = m.getBoundingClientRect(), f = i.getBoundingClientRect();
  var left = Math.max(t.left, f.left), right = Math.min(t.right, f.right);
  var tones = ['ok', 'warn', 'bad', 'vio'].filter(function (c) { return m.classList.contains(c); });
  var series = Array.prototype.filter.call(m.classList, function (c) { return /^tone-/.test(c); })[0] || null;
  var cs = getComputedStyle(m);
  return {
    idx: n,
    tones: tones,
    series: series,
    synthetic: m.classList.contains('severity-probe'),
    /* Read as COMPUTED values so inheritance is included. \`--c\` is set by the
       \`.tone-*\` vocabulary too (aria.css:962-967, and \`.tone-muted\` /
       \`.tone-older\` in three pane sheets), and custom properties inherit, so
       a meter nested in a toned ancestor picks one up without carrying a tone
       class of its own. Claim 10 is what makes that safe to rely on. */
    trackWidth: t.width,
    fillWidth: f.width,
    visibleFill: Math.max(0, right - left),
    box: { x: t.left, y: t.top, width: t.width, height: t.height }
  };
}).filter(function (m) { return m && m.box.width > 0 && m.box.height > 0; })`;

/* Four tones built in the real document so they take the real cascade, inside
   a real `.card` so the surface above each bar is the card's own `--surface`
   and not a page background written for the purpose, with 32px between bars so
   the strips at 18 and 26px above one land on card and not on the bar before
   it. They exist because no pane draws a meter at all now, `vio` has a token
   and a rule and no site, and that is precisely where a defect hides until a
   pane starts using it. */
const BUILD_SYNTHETIC = `(function () {
  var old = document.getElementById('severity-probe-host');
  if (old) old.remove();
  var host = document.createElement('div');
  host.id = 'severity-probe-host';
  host.style.position = 'absolute';
  host.style.left = '8px';
  host.style.top = '8px';
  host.style.width = '240px';
  host.style.zIndex = '99999';
  host.className = 'card';
  host.style.padding = '36px 16px 16px';
  ['ok', 'warn', 'bad', 'vio'].forEach(function (tone) {
    var m = document.createElement('div');
    m.className = 'meter ' + tone + ' severity-probe';
    m.setAttribute('aria-hidden', 'true');
    m.style.marginBottom = '32px';
    var i = document.createElement('i');
    i.style.width = '160px';
    m.appendChild(i);
    host.appendChild(m);
  });
  document.body.appendChild(host);
  return ['ok', 'warn', 'bad', 'vio'].length;
})()`;

async function shoot(box) {
  const clip = {
    x: Math.round(box.x), y: Math.round(box.y),
    width: Math.round(box.width), height: Math.round(box.height), scale: 1
  };
  const shot = await cdp.send('Page.captureScreenshot',
    { format: 'png', captureBeyondViewport: false, clip });
  return decodePNG(Buffer.from(shot.data, 'base64'));
}

/* The surface the bar SITS ON, read from pixels rather than looked up from a
   token, because the adjacent surface is whatever actually surrounds the
   meter -- `--surface` inside a card on the real panes, `--bg` on the
   synthetic host -- and #10848's whole lesson is that one declaration can
   resolve to opposite things.

   Two strips are taken at different distances and must AGREE. NOT because of
   the bar's `box-shadow: 0 0 12px -1px var(--c)` -- that halo is never
   painted, because `.meter` sets `overflow: hidden` and an outer shadow on
   the child is clipped by it. Verified with controls: with `overflow` forced
   back to `visible` a strip 1px above the track reads 1.37 against a strip at
   30px, and with a deliberately huge `0 0 40px 6px red` glow it reads 1.52;
   restore `overflow: hidden` with that same huge glow in place and every
   distance from 1px to 30px reads flat 1.0000. So the contaminant the two
   strips can actually catch is CARD CONTENT between them -- a cell border, a
   label above the bar -- and such a reading is DROPPED rather than guessed
   at. `CARD_FLOOR` below then refuses to let the claim judge too few of them
   to mean anything. */
async function readCard(box, fillL) {
  const strips = [];
  for (const d of [CARD_NEAR, CARD_FAR]) {
    const y = Math.round(box.y) - d;
    if (y < 0) return null;
    const img = await shoot({ x: box.x, y, width: box.width, height: 3 });
    const px = rowOf(img, EDGE_TRIM, img.width - EDGE_TRIM);
    if (px.length < 6) return null;
    const lums = px.map(relativeLuminance);
    /* A strip crossing text or a border is not one surface, so it is not a
       reading of one. Judged within the strip before the two are compared. */
    if (ratioL(Math.max(...lums), Math.min(...lums)) > CARD_UNIFORM) return null;
    strips.push(median(lums));
  }
  if (ratioL(strips[0], strips[1]) > CARD_AGREE) return null;
  /* Conservative PER ROLE, not once for the analysis: the card is a backdrop
     for a fill whose luminance is already measured, so the conservative strip
     is whichever reads LOWER against THIS fill. In light theme that is the
     darker strip and in dark theme the lighter one; picking either globally
     would over-report in one of them. */
  return ratioL(strips[0], fillL) <= ratioL(strips[1], fillL) ? strips[0] : strips[1];
}

/* Puts one meter on screen and re-reads it there. Three things make this the
   fix for #10871 rather than a tidy-up:

   - The clip is in DOCUMENT coordinates in both capture modes. Measured, not
     assumed: a clip of `rect + scroll offset` taken with
     `captureBeyondViewport: false` after scrolling came back byte-identical
     -- 1.0000 pixel agreement, three meters -- to the unscrolled
     `captureBeyondViewport: true` capture this file used to take. So the
     numbers do not move; only where they are read from does.
   - A capture came back UNIFORM once in fourteen runs, with a second sweep
     running on the same machine. A uniform strip measures exactly 1.00:1,
     which reds the value ratchet on a bar that is fine. That reading is
     OBSERVED; its cause is INFERRED. The inference is that
     `captureBeyondViewport` rasterises a region that was never on screen and
     can return before it has. No later run we know of reproduced it: the
     round-1 review of antonyrugama/aria-website#131 took 600 captures on the
     old path, idle, under a 40x CPU throttle and across three concurrent
     sweeps, and got no uniform one. The fix stands either way, because it
     removes the dependency rather than the one explanation offered for it.
     Of the panes this sweep drives, with the stub's data, the only one that
     draws a toned meter is ops/evaluations.html (the unswept
     ops/shell-v2.html draws one too, and pane-analytics.js has a toned path
     the stub never reaches). Its 12 meters sit with their tops between
     y=4188.1 and y=5328.8 (centres 4191.1 to 5331.8) in all four states and
     both themes, at the 1440x1000 viewport, so every capture of a toned
     meter a PANE draws took that path. The four synthetic toned meters the
     sweep builds itself did not: their host is absolute at top:8px, and
     they sit at y=8, 24, 40 and 56, inside the first viewport. Measured in
     antonyrugama/aria-website#185 at 1118c7f. Spend's five untoned meters
     sit at y=621.2 to 839.2 in its live and degraded states, which is also
     on screen.
   - The invariant that actually removes the dependency is `the pixels about
     to be read are on screen`, and ONE thing asserts it: the `covered` probe
     below, which reports a point outside the viewport and a point behind the
     sticky topbar in the same breath because both mean the same thing --
     what gets captured there is not the bar. A separate precondition in
     `shoot` was written first and deleted: the probe reaches it first in
     every case, so no mutation could kill it, and an assertion nothing can
     kill is dead code wearing a guard's clothes.
   - `captureBeyondViewport: false` is belt and braces, not the fix. T13 in
     the battery puts `true` back with the scroll left in and stays GREEN on
     purpose: with the region on screen, both modes return identical pixels.

   A retry on a uniform capture would also have worked and is the worse trade,
   because it could swallow a genuinely blank bar -- which is exactly what the
   forced-colors claims exist to catch. */
function focusMeter(idx) {
  return `(function () {
  var el = document.querySelectorAll('.meter')[${idx}];
  if (!el) return { error: 'meter ${idx} is no longer in the document' };
  var i = el.querySelector('i');
  if (!i) return { error: 'meter ${idx} lost its fill between the read and the scroll' };
  el.scrollIntoView({ block: 'center', inline: 'nearest' });
  var t = el.getBoundingClientRect(), f = i.getBoundingClientRect();
  var left = Math.max(t.left, f.left), right = Math.min(t.right, f.right);
  var cy = t.top + t.height / 2;
  var covered = [];
  [t.left + 1, t.left + t.width / 2, t.right - 1].forEach(function (x) {
    var at = Math.round(x) + 'x' + Math.round(cy);
    if (x < 0 || cy < 0 || x > window.innerWidth || cy > window.innerHeight) {
      covered.push(at + ':off screen');
      return;
    }
    var hit = document.elementFromPoint(x, cy);
    if (hit && (hit === el || el.contains(hit))) return;
    covered.push(at + ':' + (hit ? hit.tagName.toLowerCase() + (hit.id ? '#' + hit.id : '') : 'nothing'));
  });
  return {
    tones: ['ok', 'warn', 'bad', 'vio'].filter(function (c) { return el.classList.contains(c); }),
    box: { x: t.left + window.scrollX, y: t.top + window.scrollY, width: t.width, height: t.height },
    trackWidth: t.width,
    visibleFill: Math.max(0, right - left),
    covered: covered
  };
})()`;
}

const ratioL = (a, b) => (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
const median = (xs) => [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)];

function rowOf(img, from, to) {
  const y = Math.floor(img.height / 2);
  const px = [];
  for (let x = Math.max(0, from); x < Math.min(img.width, to); x++) {
    const i = (y * img.width + x) * 3;
    px.push([img.data[i], img.data[i + 1], img.data[i + 2]]);
  }
  return px;
}

/* Grooves are located, not looked up. The median of the row is the fill level
   because a groove can never be more than 6px of it; a groove is then a run
   standing clear of that level, and its contrast is judged between the run's
   most extreme pixel -- the groove proper, not the ramp into it -- and the
   fill immediately beside it, taking whichever side reads LOWER. */
function analyseFill(img, visibleFill) {
  return scanRuns(rowOf(img, EDGE_TRIM, visibleFill - EDGE_TRIM), 12);
}

/* The same detector pointed at the UNFILLED part of the track. NOTHING
   ASSERTS ON THIS -- it feeds one `METER_SUMMARY` line and nothing else. It
   was written to bind a claim that a groove never paints past the fill, and
   that claim was withdrawn when the payload proving it measured under this
   detector's own floor. See NOT COVERED in the header. What survives is the
   published sensitivity, which is what makes the withdrawal checkable. */
function analyseStray(img, visibleFill, trackWidth) {
  return scanRuns(rowOf(img, visibleFill + EDGE_TRIM, trackWidth - EDGE_TRIM), 10);
}

function scanRuns(px, floor) {
  if (px.length < floor) return { grooves: [], fillLevel: null, samples: px.length };
  const lums = px.map(relativeLuminance);
  const fillLevel = median(lums);
  const flagged = lums.map((L) => ratioL(L, fillLevel) >= GROOVE_DETECT);

  const grooves = [];
  for (let i = 0; i < flagged.length; i++) {
    if (!flagged[i]) continue;
    let j = i;
    while (j + 1 < flagged.length && flagged[j + 1]) j++;

    let peak = i;
    for (let k = i; k <= j; k++) {
      if (Math.abs(lums[k] - fillLevel) > Math.abs(lums[peak] - fillLevel)) peak = k;
    }
    const near = (from, to) => {
      const vals = [];
      for (let k = from; k <= to; k++) if (k >= 0 && k < lums.length && !flagged[k]) vals.push(lums[k]);
      return vals.length ? median(vals) : null;
    };
    const sides = [near(i - 3, i - 1), near(j + 1, j + 3)].filter((v) => v !== null);
    const ratio = sides.length
      ? Math.min(...sides.map((s) => ratioL(lums[peak], s)))
      : ratioL(lums[peak], fillLevel);

    grooves.push({ start: i + EDGE_TRIM, end: j + EDGE_TRIM, width: j - i + 1, contrast: ratio });
    i = j;
  }
  const peak = lums.length ? Math.max(...lums.map((L) => ratioL(L, fillLevel))) : 1;
  return { grooves, fillLevel, peak, samples: px.length };
}

/* The bar's VALUE: filled part against unfilled part. Separate subject from
   the severity channel, and the one that measured 1:1 under forced-colors
   before this fix, because a gradient and a box-shadow are both discarded
   there and the fill had no background COLOUR underneath them. */
function analyseValue(img, visibleFill, trackWidth) {
  const fill = rowOf(img, EDGE_TRIM, visibleFill - EDGE_TRIM);
  const empty = rowOf(img, visibleFill + EDGE_TRIM, trackWidth - EDGE_TRIM);
  if (fill.length < 6 || empty.length < 6) return null;
  return {
    contrast: ratioL(median(fill.map(relativeLuminance)), median(empty.map(relativeLuminance))),
    emptyL: median(empty.map(relativeLuminance)),
    emptyWidth: empty.length
  };
}

async function setTheme(theme) {
  await navigate(`${origin}/ops/index.html`);
  await evaluate(`localStorage.setItem('ops-theme', ${JSON.stringify(theme)})`);
}

async function forcedColors(active) {
  await cdp.send('Emulation.setEmulatedMedia',
    { features: [{ name: 'forced-colors', value: active ? 'active' : 'none' }] });
}

async function measurePane(pane, state, theme, { synthetic = false } = {}) {
  const applied = await evaluate(
    `(function () { try { window.Aria.applyState(${JSON.stringify(state)}); return true; }` +
    ' catch (e) { return String(e); } })()');
  assert.equal(applied, true, `${pane}/${state} would not enter the state: ${applied}`);
  if (synthetic) assert.equal(await evaluate(BUILD_SYNTHETIC), 4, 'synthetic tones were not built');
  await settleMeters();

  const meters = await evaluate(READ_METERS);
  const out = [];
  for (const m of meters) {
    /* Only a fill with no width at all is dropped. An 8px bound was here
       first and it skipped exactly the meters the width floor exists to
       catch: a `.meter.bad` drawn at 4% is 6.7px, too narrow for its two
       notches, and being dropped before the floor judged it made a total
       under-count invisible while the same defect 3px wider was caught.
       Nothing on the board is dropped at 1px, so the floor now judges every
       meter that paints. */
    if (m.visibleFill < 1) continue;
    const at = await evaluate(focusMeter(m.idx));
    const where = `${theme}/${pane}/${state} meter ${m.idx}`;
    assert.ok(!at.error, `${where}: ${at.error}`);
    /* Scrolling is new reach for this file, so it says what it reached. This
       is the only thing asserting the pixels are on screen, and it reports
       off-screen and occluded identically because they mean the same thing:
       T11 kills it with `off screen`, T14 with `header#topbar`, the sticky
       bar at aria.css:382 that `block: 'start'` would park every meter
       under. */
    assert.deepEqual(at.covered, [],
      `${where} cannot be measured where it sits: ${at.covered.join(', ')}`);
    assert.deepEqual(at.tones, m.tones, `${where} changed tone between the read and the scroll`);
    assert.equal(Math.round(at.trackWidth), Math.round(m.trackWidth),
      `${where} changed track width when it was scrolled into view`);
    assert.equal(Math.round(at.visibleFill), Math.round(m.visibleFill),
      `${where} changed fill width when it was scrolled into view`);
    const img = await shoot(at.box);
    const tone = m.tones[0] || null;
    const value = analyseValue(img, Math.round(m.visibleFill), Math.round(m.trackWidth));
    const fillPx = rowOf(img, EDGE_TRIM, Math.round(m.visibleFill) - EDGE_TRIM);
    const fillL = fillPx.length >= 6 ? median(fillPx.map(relativeLuminance)) : null;
    out.push({
      pane, state, theme, tone, tones: m.tones, series: m.series, synthetic: m.synthetic,
      trackWidth: m.trackWidth, fillWidth: m.fillWidth, visibleFill: m.visibleFill,
      fillL,
      fillRGB: fillPx.length >= 6 ? [0, 1, 2].map((k) => median(fillPx.map((p) => p[k]))) : null,
      cardL: fillL === null ? null : await readCard(at.box, fillL),
      ...analyseFill(img, Math.round(m.visibleFill)),
      strayScan: analyseStray(img, Math.round(m.visibleFill), Math.round(m.trackWidth)),
      value
    });
  }
  return out;
}

/* ------------------------------------------------------------------- sweep */

const readings = [];
const synthetic = [];
const forced = [];

for (const theme of THEMES) {
  await setTheme(theme);
  for (const pane of PANES) {
    await navigate(`${origin}/ops/${pane}.html`);
    for (const state of STATES) readings.push(...await measurePane(pane, state, theme));
  }

  await navigate(`${origin}/ops/evaluations.html`);
  synthetic.push(...(await measurePane('evaluations', 'live', theme, { synthetic: true }))
    .filter((r) => r.synthetic));

  await forcedColors(true);
  await navigate(`${origin}/ops/evaluations.html`);
  forced.push(...await measurePane('evaluations', 'live', theme, { synthetic: true }));
  await forcedColors(false);
}

const board = [...readings, ...synthetic];
const toned = board.filter((r) => r.tone);

/* ------------------------------------------------------------------- tests */

/* The vocabulary is read out of the sheets rather than trusted from this file.
   If somebody adds `.meter.crit` and gives it a hue, this reds rather than
   quietly declining to measure it -- the shape of defect where a guard stays
   green because it never looked. EVERY sheet under `ops/assets`, not just
   `aria.css`: a tone defined one file over is a tone with no rank just the
   same, and reading a single file would be that defect wearing a guard. */
test('the tone vocabulary this sweep declares is the tone vocabulary the sheets define', () => {
  const sheets = fs.readdirSync(path.join(ROOT, 'ops/assets')).filter((f) => f.endsWith('.css'));
  assert.ok(sheets.length >= 10, `only ${sheets.length} stylesheets were read`);
  const found = new Map();
  for (const f of sheets) {
    const css = fs.readFileSync(path.join(ROOT, 'ops/assets', f), 'utf8');
    for (const m of css.matchAll(/\.meter\.([a-z][a-z0-9-]*)/g)) {
      if (!found.has(m[1])) found.set(m[1], f);
    }
  }
  const severity = [...found.keys()].filter((t) => !t.startsWith('tone-')).sort();
  const series = [...found.keys()].filter((t) => t.startsWith('tone-')).sort();
  const where = (list) => list.map((t) => `${t} (${found.get(t)})`).join(', ');
  assert.deepEqual(severity, [...TONES].sort(),
    `the sheets style meter tones ${where(severity)} but this sweep ranks ` +
    `${[...TONES].sort().join(', ')}; a tone with no rank is a tone nothing here measures`);
  assert.deepEqual(series, [...SERIES].sort(),
    `the sheets style meter series ${where(series)} but this sweep declares ` +
    `${[...SERIES].sort().join(', ')}; a series nothing here declares is one the series claim ` +
    'cannot tell from another');
});

test('the sweep judged a real board of meters, not an empty one', () => {
  assert.ok(board.length >= METER_FLOOR,
    `judged ${board.length} meters, below the declared floor of ${METER_FLOOR}; ` +
    'a board that rendered nothing would satisfy every other claim in this file');
  /* PER THEME, not pooled. A pooled floor lets one theme contribute zero while
     the other carries the count, and every claim downstream then reports a
     healthy population for a sweep that judged one theme. */
  for (const theme of THEMES) {
    const here = board.filter((r) => r.theme === theme);
    assert.ok(here.length >= Math.floor(METER_FLOOR / THEMES.length),
      `judged ${here.length} meters in ${theme}, below its share of the floor; ` +
      'a pooled count hides a theme that rendered nothing');
  }
  assert.ok(toned.length >= TONED_FLOOR,
    `judged ${toned.length} severity-bearing meters, below the declared floor of ${TONED_FLOOR}`);
  /* See REQUIRED_REAL: a total cannot tell a board of `ok` meters from a
     board carrying severity, and a payload that deleted every `bad` reading
     left both totals above green while the notch claims judged nothing. */
  for (const theme of THEMES) {
    for (const tone of REQUIRED_REAL) {
      assert.ok(toned.some((r) => r.theme === theme && r.tone === tone),
        `no .meter.${tone} was judged in the ${theme} theme, so every claim ` +
        `about ${RANK[tone]}-notch severity has nothing to judge`);
    }
  }
});

/* What the sweep says about the panes, declared. `REAL_METERS` is how many
   meters a pane drew in it, and `METER_DRAWERS` the files that can draw one.
   A new drawer, or a stub that reaches an existing one, changes what the
   board means, so it fails here and whoever did it sets both and decides what
   `CARD_FLOOR` and the floors above should now be -- including deleting the
   admission that the panes' own cards go unjudged. */
test('the sweep says which panes\' meters it reached and which drawers it did not', () => {
  const assets = path.join(ROOT, 'ops/assets');
  const drawers = fs.readdirSync(assets).filter((f) => f.endsWith('.js') &&
    /className:\s*'meter[ ']/.test(fs.readFileSync(path.join(assets, f), 'utf8'))).sort();
  assert.deepEqual(drawers, [...METER_DRAWERS].sort(),
    'the files that draw a .meter changed; decide whether the sweep reaches them and update ' +
    'METER_DRAWERS and REAL_METERS');
  assert.equal(readings.length, REAL_METERS,
    `the panes drew ${readings.length} meters in the sweep, declared ${REAL_METERS}; they are ` +
    'judged by every claim below now, so raise REAL_METERS and restore real-card floors');
});

test('every meter a pane renders carries exactly the notches its tone declares', () => {
  const wrong = board
    .map((r) => ({ r, want: r.tone ? RANK[r.tone] : 0 }))
    .filter(({ r, want }) => r.grooves.length !== want);
  assert.deepEqual(wrong.map(({ r, want }) =>
    `${r.theme}/${r.pane}/${r.state} .meter${r.tone ? '.' + r.tone : ''} ` +
    `painted ${r.grooves.length} notches, expected ${want}`), [],
  'severity is carried by hue alone wherever the notch count is wrong');
});

/* The arm that caught the box-sizing collision. `vio` has a token, a rule and
   no site in any pane, so without a synthetic tone in a real document it
   shipped rendering identically to `bad`. */
test('all four tones are separable by notch count alone', () => {
  for (const theme of THEMES) {
    const here = synthetic.filter((r) => r.theme === theme);
    assert.equal(here.length, TONES.length,
      `built ${here.length} synthetic tones in the ${theme} theme, expected ${TONES.length}`);
    const counts = new Map();
    for (const r of here) {
      assert.equal(r.grooves.length, RANK[r.tone],
        `${theme} synthetic .meter.${r.tone} painted ${r.grooves.length} notches, ` +
        `expected ${RANK[r.tone]}`);
      counts.set(r.grooves.length, (counts.get(r.grooves.length) || 0) + 1);
    }
    assert.equal(counts.size, TONES.length,
      `${theme}: the four tones produced only ${counts.size} distinct notch counts, so at ` +
      'least two severities are indistinguishable with hue removed');
  }
});

test('every notch clears 3:1 against the fill it is cut into', () => {
  const all = [...readings, ...synthetic].flatMap((r) =>
    r.grooves.map((g) => ({ r, g })));
  assert.ok(all.length > 0, 'no notch was measured at all, so this claim judged nothing');
  const weak = all.filter(({ g }) => g.contrast < GROOVE_CONTRAST);
  assert.deepEqual(weak.map(({ r, g }) =>
    `${r.theme}/${r.pane} .meter.${r.tone} notch at +${g.start}px measured ` +
    `${g.contrast.toFixed(2)}:1 against its fill`), [],
  `a notch below ${GROOVE_CONTRAST}:1 is a severity channel a reader cannot see (SC 1.4.11)`);
});

/* `overflow: hidden` on the track clips a notch off a short fill rather than
   letting it paint on bare track. That is the conservative direction -- an
   under-count never claims a problem that is not there -- but an under-count
   still misreports, so a severity fill too narrow to hold its own notches is
   a failure here rather than a silent downgrade. */
test('every severity-bearing fill is wide enough for its own notches', () => {
  const needed = (rank) => (rank === 0 ? 0 : 4 * rank + 2 + EDGE_TRIM * 2);
  const cramped = toned.filter((r) => r.visibleFill < needed(RANK[r.tone]));
  assert.deepEqual(cramped.map((r) =>
    `${r.theme}/${r.pane}/${r.state} .meter.${r.tone} has ${r.visibleFill.toFixed(1)}px of ` +
    `visible fill but ${needed(RANK[r.tone])}px are needed for ${RANK[r.tone]} notches`), [],
  'a clipped notch reports a lower severity than the meter was given');
});

test('the bar reports its value, filled against unfilled, in both themes', () => {
  const judged = board.filter((r) => r.value && r.value.emptyWidth >= 4);
  for (const theme of THEMES) {
    const here = judged.filter((r) => r.theme === theme);
    assert.ok(here.length >= VALUE_FLOOR,
      `only ${here.length} ${theme} meters had enough unfilled track to judge the value ` +
      `against, below the declared floor of ${VALUE_FLOOR} -- and a pooled floor would ` +
      'have passed on the other theme\'s population');
  }
  const weak = judged.filter((r) => r.value.contrast < VALUE_CONTRAST);
  assert.deepEqual(weak.map((r) =>
    `${r.theme}/${r.pane}/${r.state} .meter${r.tone ? '.' + r.tone : ''} fill vs track ` +
    `measured ${r.value.contrast.toFixed(2)}:1`), [],
  `the boundary between filled and unfilled IS the value, so it is a graphical ` +
  `object under SC 1.4.11 and owes ${VALUE_CONTRAST}:1 (Stadiora/Aria#10848)`);

  const worst = Math.min(...judged.map((r) => r.value.contrast));
  assert.ok(worst >= VALUE_CONTRAST, `worst value contrast ${worst.toFixed(2)}:1`);
  if (process.env.METER_SUMMARY) {
    for (const theme of THEMES) {
      const here = judged.filter((r) => r.theme === theme).map((r) => r.value.contrast);
      console.log(`value contrast ${theme}: worst ${Math.min(...here).toFixed(2)}:1, ` +
        `best ${Math.max(...here).toFixed(2)}:1, n=${here.length}`);
    }
    const gs = [...readings, ...synthetic].flatMap((r) => r.grooves.map((g) => g.contrast));
    console.log(`notch contrast: worst ${Math.min(...gs).toFixed(2)}:1, ` +
      `best ${Math.max(...gs).toFixed(2)}:1, n=${gs.length}`);
    const sp = [...readings, ...synthetic].filter((r) => r.strayScan && r.strayScan.peak)
      .map((r) => r.strayScan.peak);
    console.log(`bare-track scan: widest deviation from track level ` +
      `${Math.max(...sp).toFixed(2)}:1 against a ${GROOVE_DETECT}:1 detect ` +
      `threshold, n=${sp.length}`);
    const fv = forced.filter((r) => r.value && r.value.emptyWidth >= 4).map((r) => r.value.contrast);
    console.log(`forced-colors value contrast: worst ${Math.min(...fv).toFixed(2)}:1, n=${fv.length}`);
    const cc = [...readings, ...synthetic].filter((r) => r.cardL !== null && r.fillL !== null);
    for (const theme of THEMES) {
      const here = cc.filter((r) => r.theme === theme).map((r) => ratioL(r.fillL, r.cardL));
      if (here.length) {
        console.log(`fill vs card ${theme}: worst ${Math.min(...here).toFixed(2)}:1, ` +
          `best ${Math.max(...here).toFixed(2)}:1, n=${here.length}`);
      }
    }
    for (const theme of THEMES) {
      const pairs = tonePairs(theme);
      if (pairs.length) {
        const closest = pairs.reduce((a, b) => (a.d <= b.d ? a : b));
        console.log(`tone separation ${theme}: closest ${closest.a} vs ${closest.b} at ` +
          `${closest.d.toFixed(1)} RGB distance, n=${pairs.length} pairs`);
      }
    }
    /* Reported, never claimed -- the NOT COVERED line at the top of this file
       owes a number measured by THIS instrument on the surfaces that actually
       surround a meter, not one borrowed from a synthetic host. */
    for (const theme of THEMES) {
      const here = [...readings, ...synthetic]
        .filter((r) => r.theme === theme && r.cardL !== null && r.value && r.value.emptyWidth >= 4)
        .map((r) => ratioL(r.value.emptyL, r.cardL));
      if (here.length) {
        console.log(`[not claimed] unfilled track vs card ${theme}: worst ` +
          `${Math.min(...here).toFixed(2)}:1, best ${Math.max(...here).toFixed(2)}:1, ` +
          `n=${here.length}`);
      }
    }
  }
});

/* The other side of #10848's trade. Darkening the light-theme fill to clear
   3:1 against the TRACK moves it against the CARD too, and the cheap way to
   satisfy the claim above is to keep going until the bar is a dark smear on a
   white card -- legible against its track, and against nothing else.
   Measured on `origin/main`: 2.87:1 worst in light. After: 4.78:1. Note the
   before figure is UNDER 3:1, so this claim is not only guarding a trade --
   it is repairing a second SC 1.4.11 failure that #10848 does not mention and
   that nothing measured until this file existed. */
test('the bar is visible against the card it sits on, not just against its own track', () => {
  const judged = [...readings, ...synthetic].filter((r) => r.cardL !== null && r.fillL !== null);
  for (const theme of THEMES) {
    const here = judged.filter((r) => r.theme === theme);
    assert.ok(here.length >= CARD_FLOOR,
      `only ${here.length} ${theme} meters had a readable surface above them, below the ` +
      `declared floor of ${CARD_FLOOR} -- a claim with nothing to judge passes in silence, ` +
      'and a floor pooled across themes lets one theme empty out unnoticed');
  }
  const lost = judged.filter((r) => ratioL(r.fillL, r.cardL) < CARD_CONTRAST);
  assert.deepEqual(lost.map((r) =>
    `${r.theme}/${r.pane}/${r.state} .meter${r.tone ? '.' + r.tone : ''} fill vs card ` +
    `measured ${ratioL(r.fillL, r.cardL).toFixed(2)}:1`), [],
  `a fill that clears its track but not its card is legible only where it is already obvious`);
});

/* #10848 compresses the light-theme hues by 33% at the closest pair, because
   every `-ink` grade is darker and darker colours sit closer together. That
   is a real cost and it is acceptable only while notch COUNT carries severity
   -- which the separability claim binds independently of this one. This stops
   the compression before the tones become one colour, and it is deliberately
   a floor on the measured distance rather than an equality, so a future
   repaint may move the hues but may not collapse them. */
/* Order-independent and conservative: every reading of tone A is compared
   against every reading of tone B and the CLOSEST pair is the one judged.
   Taking one representative per tone would have been unstable -- the fill is a
   gradient from 65% to 100% of its colour, so a narrow bar's median sits at a
   paler point of it than a wide bar's, and "the first reading" would have
   silently depended on pane iteration order. Two meters of different widths
   sitting in the same table is exactly where two tones come closest, so the
   minimum over all cross pairs is both the safe direction and the real one.

   Severity tones and series colours are separate vocabularies and are judged
   apart. A series meter has no tone class and the same `--c` as a severity
   hue by design (`.meter.tone-violet` and `.meter.vio` both read
   `--violet-ink`), so pooling them under `none` measured a legitimate series
   against `vio` at 3.0 RGB and reported two things that never report the same
   thing as one. */
function pairsBy(theme, keyOf) {
  const byKey = new Map();
  for (const r of [...readings, ...synthetic]) {
    if (r.theme !== theme || !r.fillRGB) continue;
    const key = keyOf(r);
    if (!key) continue;
    if (!byKey.has(key)) byKey.set(key, []);
    byKey.get(key).push(r.fillRGB);
  }
  const tones = [...byKey.keys()].sort();
  const pairs = [];
  for (let a = 0; a < tones.length; a++) {
    for (let b = a + 1; b < tones.length; b++) {
      let d = Infinity;
      for (const p of byKey.get(tones[a])) {
        for (const q of byKey.get(tones[b])) {
          d = Math.min(d, Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]));
        }
      }
      pairs.push({ a: tones[a], b: tones[b], d });
    }
  }
  return pairs;
}
const tonePairs = (theme) => pairsBy(theme, (r) => (r.series ? null : r.tone || 'none'));
const seriesPairs = (theme) => pairsBy(theme, (r) => r.series);

test('no two severity tones collapse into the same fill colour', () => {
  for (const theme of THEMES) {
    const pairs = tonePairs(theme);
    assert.ok(pairs.length >= 6,
      `${theme}: only ${pairs.length} tone pairs were measurable, too few to bind anything`);
    const merged = pairs.filter((p) => p.d < TONE_SEPARATION);
    assert.deepEqual(merged.map((p) =>
      `${theme} .meter.${p.a} and .meter.${p.b} fills are ${p.d.toFixed(1)} apart in RGB`), [],
    `hue is a reinforcing channel after #10825, not the severity channel, but two tones ` +
    `that read as one colour still misreport at a glance`);
  }
});

/* The same floor for the series a pane draws, because for a series colour is
   the whole identifier: the feature rows of two apps in one card are told
   apart by hue alone, and two hues that read as one are two apps merged. A
   pane that draws a single series has no pair to judge, so the claim needs at
   least two drawn per theme (Usage draws Mobile and Coaches) and fails
   rather than pass over a board it could not compare. */
test('no two series colours on the board collapse into the same fill colour', () => {
  for (const theme of THEMES) {
    const pairs = seriesPairs(theme);
    assert.ok(pairs.length >= SERIES_PAIRS_FLOOR,
      `${theme}: only ${pairs.length} series pairs were measurable, below the declared floor ` +
      `of ${SERIES_PAIRS_FLOOR}; with one series on the board there is nothing to tell apart ` +
      'and the claim would pass in silence');
    const merged = pairs.filter((p) => p.d < TONE_SEPARATION);
    assert.deepEqual(merged.map((p) =>
      `${theme} .meter.${p.a} and .meter.${p.b} fills are ${p.d.toFixed(1)} apart in RGB`), [],
    'a series told apart by colour alone must not read as one colour');
  }
});


/* Measured before the fix, on evaluations.html: under forced-colors the fill's
   `background-image` resolves to `none` and its `box-shadow` to `none`, and
   its background-color was already `rgba(0,0,0,0)`. Those were its entire
   appearance, so the bar painted NOTHING -- it lost the value, not just the
   band. This is the claim that binds that. */

test('under forced-colors the bar still paints its value', () => {
  const judged = forced.filter((r) => r.value && r.value.emptyWidth >= 4);
  assert.ok(judged.length > 0, 'no forced-colors meter had unfilled track to judge against');
  const blank = judged.filter((r) => r.value.contrast < VALUE_CONTRAST);
  assert.deepEqual(blank.map((r) =>
    `${r.theme} forced-colors .meter${r.tone ? '.' + r.tone : ''} fill vs track measured ` +
    `${r.value.contrast.toFixed(2)}:1`), [],
  'a fill that paints nothing under forced-colors has lost the value as well as the band');
});

test('under forced-colors the notch count survives', () => {
  const synth = forced.filter((r) => r.synthetic);
  assert.equal(synth.length, TONES.length * THEMES.length,
    `judged ${synth.length} synthetic tones under forced-colors, ` +
    `expected ${TONES.length * THEMES.length}`);
  const wrong = synth.filter((r) => r.grooves.length !== RANK[r.tone]);
  assert.deepEqual(wrong.map((r) =>
    `${r.theme} forced-colors .meter.${r.tone} painted ${r.grooves.length} notches, ` +
    `expected ${RANK[r.tone]}`), [],
  'a severity channel that a high-contrast palette discards is a severity channel ' +
  'exactly where it is needed most');
});
