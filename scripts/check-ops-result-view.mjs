/* Drives every pane of the operations dashboard to a RESULT view and judges
   what is painted there.

   Four rendered guards already run against this dashboard — contrast, narrow
   viewport, theme redraw, shell v2 — and every one of them judges a pane in
   its landing state. None of them drives a pane far enough to render a result:
   a populated table, a picked row, a submitted operation's answer. The cost of
   that hole is measured rather than theoretical.

   Stadiora/Aria#10456 shipped through it. assets/pane-users.js wrote
   `is-selected` onto the match row an operator had just picked, and no
   stylesheet ops/users.html loads had a single rule for it. The selection
   existed in the DOM and was invisible on screen, on the one control that
   decides which account the rest of the pane is describing. Every guard stayed
   green for the whole life of the defect. It was found by hand.

   The class of defect this file exists to catch is therefore: A STATE THE JS
   CAN ENTER THAT NO LOADED STYLESHEET CAN PAINT. It is judged two ways, both
   in real Chrome, both after the pane has been driven past its landing state:

     1. Every class the pane writes into its result view must be REACHED by at
        least one rule, from a sheet the page actually loads, at one of the
        places the pane put that class, as the page stands. A class no rule
        mentions is #10456 verbatim. A class whose only rules are `:hover` is
        the same defect with the pointer moved away. On the original #188
        head, changing users' only `.match-row.is-selected` rule to
        `:hover`-only reported `is-selected` as unpainted in both themes
        (RV-hover); the sweep never moves the pointer over the page.

     2. Every state the pane declares to assistive technology must also be
        painted. An element carrying `aria-current`, `aria-selected`,
        `aria-pressed`, `aria-checked` or `aria-expanded` in its positive value
        is compared, painted property by painted property, against the same
        shape drawn without the state: a sibling of the same tag if there is
        one, otherwise an element of the same tag under a parent of the same
        tag and classes whose own classes are the marked one's minus what the
        state added. That second rule is what reaches #10456's own affordance —
        the picked match's BUTTON is the only child of its cell, so a
        sibling-only rule would report it unjudgeable while the other row's
        identical button sits six nodes away. If the two are painted
        identically and the marked one adds no ink of its own, the state is
        announced and invisible — which is what #10456 was.

   Neither judgement can be made without a browser. A stylesheet compiles to
   nothing that can be asserted about, and a class is only orphaned relative to
   the sheets a particular page loads: `is-selected` HAS a rule in ops.css, and
   ops.css is deliberately absent from every v2 pane page. Node's DOM harness
   at scripts/ops-dom-harness.mjs has no layout engine and no CSSOM, and says
   so in its own NOT COVERED section.

   The pane list is read out of assets/pane-registry.js, the table both shells
   boot from, so a pane cannot join the app without joining this sweep, and the
   number of panes judged is asserted against the number the registry declares.
   All ten are on the v2 bootstrap — #65 moved Cloud costs, the last one — and
   every one of them is judged through the same door.

   HOW A RESULT VIEW IS REACHED. Eight panes reach one from their own boot
   read, answered here by a stub that sends populated figures rather than the
   empty envelopes the other sweeps send. Two need an operator: Look up a user
   is driven through a lookup and then a pick, and Aria quality through a
   dataset validation. Every pane is then required to prove it got there: the
   RESULT_PROOF table names strings that only that pane's result view draws,
   they are checked BEFORE the pane is counted as judged, and the count is
   asserted at the end. A pane that draws a failure card is a named failure,
   never a silent pass.

   KNOWN FAILURES ARE ENUMERATED, NEVER SKIPPED. The first run of this check
   found unpaintable classes on five panes, and one announced-but-unpainted
   state, that the pull request adding the check (antonyrugama/aria-website#78)
   could not fix. Each of those defects was listed in KNOWN_UNPAINTED or
   KNOWN_UNPAINTED_STATE with the issue tracking it, beside three class
   entries that were never defects: query hooks, listed with no issue. Every
   defect entry has since been deleted, so what is left is hooks; how many is
   not written here, because the run prints it in its counts block. Each entry
   must still reproduce: a class that starts painting, or
   stops being drawn, or an exception nobody can produce any more, fails this
   check just as loudly as a new orphan. A guard that narrows its own scope to
   stay green is the defect class this file is named for — and so is a guard
   whose exception list outlives the defect, so the pull request that fixes
   one of these deletes its lines here in the same change. Look up a user's
   four lines, Stadiora/Aria#10643 and #10648, came out that way.

   WHAT THIS DOES NOT COVER, in the words of what is actually measured:

   - **One width, 1280px.** Narrow layout is scripts/check-ops-narrow-overflow.mjs's
     sweep. A class painted ONLY by a rule inside a media query is treated here
     as painted whatever the viewport, because the condition is ignored when a
     rule is read: a class styled only under `@media print` would pass. What is
     NOT ignored is the selector, so `:hover`-only paint fails.
   - **Contrast.** Judgement 2 fails only when two states are painted
     IDENTICALLY. Two states that differ by an imperceptible amount — a 1%
     tint, a colour pair below 3:1 — both pass here. Contrast is
     scripts/check-ops-contrast.mjs's sweep, and it judges the landing states.
   - **The accessibility tree.** Judgement 2 reads the state off the markup the
     pane wrote, not out of Chrome's accessibility tree, so it holds the pane
     to painting what it declares rather than to declaring it correctly. The
     inverse — an affordance painted for sighted operators that reaches no
     reader — is not judged here at all. #71's review measured that by hand and
     recorded that CDP does not enumerate `aria-current` on any node.
   - **A result view nobody drives.** Each pane is taken to ONE result view.
     Look up a user is measured with a match picked; a reveal, a support action
     and the danger zone are not opened. Aria quality is measured with a
     dataset declaration validated; evidence quarantine and the approval
     workflow are submitted by nobody. Every other pane is measured in the one
     state its stubbed read produces.
   - **A class judged per page, not per site.** A class is reached, or not,
     across all of its sites together: one site a rule can reach is enough for
     the class, so a conditional variant painted on some of its sites and not
     others is not an orphan. #10456 is the case where NO site is reached.
     Hidden sites count towards being reached — a rule that sets display:none
     is a rule doing something. An unpainted class is reported if a site has a
     box or is explicitly hidden by its own `hidden` attribute or inline
     `display: none` (RV-hidden, RV-inline). A zero-area empty slot or a site
     hidden only by a stylesheet still cannot make an orphan reportable
     (RV-empty, RV-sheet).
   - **A result the scroll box still reaches.** The gate that decides whether a
     pane reached a result view asks whether the marker's carrier has a box
     inside documentElement's scroll box — its viewport rect plus the current
     scroll offset, since the two are measured in different coordinate systems
     — or, when something up its chain is position:fixed, so scrolling cannot
     bring it anywhere, inside the viewport. Content moved left of the document, translated away, fixed past
     the viewport in either direction, or scrolled-to-nowhere all fail it.
     Content moved far
     to the RIGHT does not: a box at left:99999px extends scrollWidth, the
     reachable area grows to contain it, and the run stays green — measured,
     not reasoned. Reachability rather than the viewport is deliberate, since
     this sweep never scrolls and every pane is taller than the window; the
     cost is that a result parked somewhere no reader would go, but could
     scroll to, reads as on the page. The fixed clause has a cost of its own
     in the other direction: a fixed box whose containing block is a
     transformed ancestor does scroll with the page, and below the fold it
     would read as unreachable. Nothing on this dashboard is in that shape —
     every marker carrier on all ten panes computes static or absolute — and
     a false red there is loud rather than silent.
   - **A result on screen but painted with nothing.** Box reachability is
     not a pixel test. On the original #188 head, `font-size: 0` with padding
     on the Usage KPI alone passed because the comparison copy still drew
     the same numbers (RV-zero-font). On both copies it failed the
     character-reach assertion for `1,061` and `8,430` in both themes
     (RV-zero-all). `clip-path: inset(100%)` on both copies and
     `height: 0; overflow: hidden` on their ancestors each passed
     (RV-inset-all, RV-ancestor-all). Opacity is not asked about, since a pane
     mid-transition would read as hidden.
     The 1x1 `.sr` carrier census (RV-sr) found the same results in dark and
     light: Problems' `AO-118` had three `SPAN.sr` carriers out of five and
     `AO-119` had two out of four; the Wearables failed-run key had only one
     carrier, a `SPAN.sr`; Releases' `1.1.2` had a `CAPTION.sr` among its ten
     carriers. A marker with only a screen-reader carrier can satisfy this
     gate, as the Wearables reading did.
   - **Character reach does not measure spacing between painted runs.** Walk
     the carrier's subtree, mark
     every character under a display:none, content-visibility:hidden, skipped
     content-visibility:auto or visibility hidden/collapse element as not
     drawn, and mark every other character by the rect of that character: a
     non-empty box inside the reachable area, or, under a position:fixed
     ancestor, inside the viewport. A marker counts when one occurrence of it
     is drawn, character for character. Nothing about an ELEMENT decides it,
     and nothing about a NODE does: four consecutive rounds found a state where the
     box that proved reachability and the text that proved presence came from
     different places — different nodes, then different line boxes of one node
     — so the evidence is the rect of the character it is offered for. Text
     that is not drawn is left out of this walk, and no separator is added
     between painted runs. But the earlier presence assertion also requires
     the marker in `#content.textContent`. In the Releases `2.9.1` fixture,
     replacing it with `<span>2.</span><span hidden>x</span><span>9.1</span>`
     failed as a missing `2.9.1` in both themes (RV-split): the DOM text
     contains `2.x9.1`, so the character-reach verdict is not used.
   - **Any painted occurrence answers for all of them.** A marker that a pane
     renders twice passes when either occurrence is painted and reachable, so
     a result view that loses the copy a reader is meant to read while an
     incidental second copy survives still counts as reached. Each occurrence
     is judged on its own — round 12 found the version where one occurrence's
     geometry was combined with another's text — but the question asked over
     them is "any", not "the one the pane means".
   - **A sibling combinator's reach.** A clause like `.a ~ .b` paints an
     element that is neither the class's carrier nor inside it, so for those
     clauses the question falls back to "does this match anything on the page".
     A `~` or `+` rule that matches somewhere else entirely would read as
     paint here.
   - **Paint that is not a class.** An id selector, an attribute selector, an
     inline change through CSSOM, or a state expressed only through an
     attribute the sheet keys on, are all outside judgement 1. Judgement 2 sees
     them when they land on an ARIA-marked element, and nowhere else.
   - **A rule that reaches a class but changes nothing there.** Judgement 1
     asks whether a rule with at least one declaration REACHES a class's
     site, never whether it changes anything at that site. A class whose only
     rule is a no-op where the pane puts it — `color` on an element with no
     text, a `border-color` with no `border-style`, a `background` under an
     opaque child — counts as painted. Judgement 2 has the same blind spot:
     it compares computed values, and a no-op declaration still changes the
     computed value, so an `[aria-pressed="true"]` rule whose only declaration
     is `outline-color` on a control with `outline-style: none` reads as the
     state being painted. So "no rule reaches it" is the whole of what an
     orphan failure establishes, and a state pair that differs is the whole of
     what judgement 2 establishes; either can still paint nothing.
   - **Panes with no state pair.** Seven of the ten panes declare no ARIA state
     in their result view, so judgement 2 has nothing to compare on them and
     they are carried by judgement 1 alone. The per-pane minimum in
     EXPECTED_PAIRS is asserted so a pane that stops drawing the pairs it has
     today is a failure rather than a quiet zero.
   - **A state with no unmarked twin on the page.** Judgement 2 needs something
     to compare against. A pane that draws exactly one row and marks it, or one
     tab and selects it, has no unmarked shape anywhere, and that is reported
     as unjudgeable rather than passed — but it is reported, not measured. The
     users fixture draws two match rows for exactly that reason: one would
     leave the picked row with nothing to compare against. Cloud costs fails
     earlier and louder — below two groupings its switch does not render at
     all, so the state is absent rather than unjudgeable and EXPECTED_PAIRS
     catches it.

   Usage:  node scripts/check-ops-result-view.mjs
   Chrome: CHROME_PATH, or the usual install locations on Linux and Windows.
*/
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import vm from 'node:vm';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { pageReadiness } from './ops-page-ready.mjs';
import { fileURLToPath } from 'node:url';
/* The wearable sync reading, which the pane's own suite and the shared stub
   already share: a literal buildWearableSyncPane result, shifted onto today's
   UTC dates so its thirty freshness columns land where the pane draws them. */
import { WEARABLE_SYNC, SCHOOL_ROWS, SCHOOLS_LIST, GUARDIAN_LINKS } from './ops-api-stub.mjs';
import { commissionsStub, COMMISSIONS_PROOF } from './ops-commissions-fixture.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const REGISTRY = 'ops/assets/pane-registry.js';
const WIDTH = 1280;
const HEIGHT = 900;
const THEMES = ['dark', 'light'];

/* How long a pane is given to finish its boot read and lay itself out, and
   how long a driven step is given to answer. Every read here is one hop to a
   stub on loopback. */
const STEP_MS = 900;

/* A floor, and only a floor: it says the pane put something on the page. The
   RESULT_PROOF markers below are what say the pane put its RESULT on the
   page. The run prints each pane's element count on its `ok` line; on main
   at fcd47e3 the thinnest result view was Cloud costs, at 181 elements. */
const MIN_CONTENT_ELEMENTS = 20;

/* What a shell puts on screen INSTEAD of a pane. Measuring one of these
   proves nothing about the pane it stands in for. */
const REFUSALS = ['Not built yet', 'You do not have access to this pane', 'Owner access only'];

const MIME = {
  '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8', '.json': 'application/json',
  '.png': 'image/png', '.svg': 'image/svg+xml', '.ico': 'image/x-icon'
};

/* ------------------------------------------------------------- the panes */

/* Out of the registry rather than out of a second copy of it here: a pane
   cannot join the app without joining this sweep, and the sweep's own size is
   asserted at the bottom against what the registry declares. */
function readRegistry() {
  const src = fs.readFileSync(path.join(ROOT, REGISTRY), 'utf8');
  const sandbox = { window: {} };
  vm.createContext(sandbox);
  vm.runInContext(src, sandbox, { filename: REGISTRY });
  const registry = sandbox.window.OpsPaneRegistry;
  if (!registry || !registry.PANES) {
    throw new Error(`${REGISTRY} defined no window.OpsPaneRegistry.PANES`);
  }
  return registry.PANES;
}

const DECLARED = readRegistry();

/* Today, Health and Money do not carry their registry question under the
   title. They carry the date and when their figures were read, which are the
   figures' own stamp: Today's summary read, Health's job-queue read
   (generatedAt on each), Money's cost answer (asOf). The sub is still asserted
   to the character, off that same fixture, so a pane whose sub stopped saying
   when it was read would fail here exactly as a pane with the wrong question
   does. */
const datedSub = (iso) => {
  const t = new Date(iso);
  const two = (n) => String(n).padStart(2, '0');
  const day = t.toLocaleDateString('en-US', {
    weekday: 'short', month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC'
  });
  return `${day}Updated ${two(t.getUTCHours())}:${two(t.getUTCMinutes())} UTC`;
};
/* Money's line comes off the cost answer's own `asOf`: the time the server
   collected the bill, not the time the page was opened. Delivery carries the
   same dated head as Today, off the same summary read. */
const LIVE_SUB = {
  overview: () => datedSub(SUMMARY.generatedAt),
  alerts: () => datedSub(JOBS.generatedAt),
  delivery: () => datedSub(SUMMARY.generatedAt),
  spend: () => datedSub(COSTS.asOf),
  /* Growth carries the date and which seven days it is about, off the seven
     day answer's own window. */
  analytics: () => {
    const t = new Date(SUMMARY.generatedAt);
    const day = t.toLocaleDateString('en-US', {
      weekday: 'short', month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC'
    });
    const month = (d) => d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });
    const first = new Date(USAGE_WEEK.window.start);
    const last = new Date(Date.parse(USAGE_WEEK.window.endExclusive) - DAY);
    const span = first.getUTCMonth() === last.getUTCMonth()
      ? `${month(first)}\u2013${last.getUTCDate()}`
      : `${month(first)}\u2013${month(last)}`;
    return `${day}${span} \u00b7 UTC`;
  },
  /* Look up a user carries the UTC date of the day and nothing else: there is
     no figure on it that has a read time. The date is the page's own clock, so
     it is computed here the same way, on the same clock. */
  users: () => new Date().toLocaleDateString('en-US', {
    weekday: 'short', month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC'
  })
};
const PAGES = Object.keys(DECLARED).map((key) => ({
  key,
  file: DECLARED[key].file,
  url: '/ops/' + DECLARED[key].file,
  /* The title the top bar draws: the registry's heading where a pane has one. */
  label: DECLARED[key].heading || DECLARED[key].label,
  /* A pane with `plainHead` draws no line under its title, so the line it is
     held to is no line at all, not its registry question. */
  question: DECLARED[key].plainHead ? '' : DECLARED[key].question
}));

if (PAGES.length === 0) {
  console.error(`\n${REGISTRY} declares no panes, so there is nothing to sweep.\n`);
  process.exit(1);
}
for (const page of PAGES) {
  if (!page.file || !fs.existsSync(path.join(ROOT, 'ops', page.file))) {
    console.error(`\n${REGISTRY} declares pane "${page.key}" as ops/${page.file}, ` +
      'which is not a file in this repository.\n');
    process.exit(1);
  }
}

/* ------------------------------------------------------------- fixtures */

/* The real clock, because every age on these panes is computed against
   Date.now(): a fixture pinned to a fixed instant writes a different sentence
   every day it is run.

   Every identity below is coded and every address is .invalid, on the same
   terms as the panes' own fixtures. This pane set carries explicit privacy
   guarantees — personal fields hidden until a reveal is recorded, reveals
   recorded by field name and never by value — and a fixture carrying a
   realistic personal value would be the first place those guarantees leaked. */
const NOW = Date.now();
const ago = (ms) => new Date(NOW - ms).toISOString();
const ahead = (ms) => new Date(NOW + ms).toISOString();
const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
const utcDay = (ms) => new Date(NOW - ms).toISOString().slice(0, 10);

const ADMIN = { id: 'adm_1', email: 'owner@ops.invalid', name: 'Owner', role: 'owner' };
const SESSION = { id: 'ses_1', createdAt: ago(10 * MINUTE), lastSeenAt: ago(1000), userAgent: 'check' };

const SUMMARY_DAYS = [6, 5, 4, 3, 2, 1, 0].map((n) => utcDay(n * DAY));

const SUMMARY = {
  generatedAt: ago(5 * MINUTE),
  consent: { basis: 'operational' },
  people: {
    availability: { state: 'ready' },
    platform: { active: 1102, previousActive: 980 },
    apps: [
      { key: 'aria', label: 'Aria', active: 870, tone: 's1' },
      { key: 'ariaxii', label: 'Aria XII', active: 412, tone: 's2' }
    ],
    window: { days: 7 },
    comparison: { days: 7, label: 'the 7 days before' },
    reportingFloor: 50,
    environment: 'production'
  },
  aiRuns: {
    availability: { state: 'ready' },
    runs: 4820, previous: { runs: 4410 },
    daysMissing: [], daysReported: 7, window: { days: 7 }
  },
  cost: {
    availability: { state: 'ready' },
    micros: 412_000_000, currency: 'USD',
    comparison: { changeBasisPoints: 640, label: 'the same days last month' },
    window: { dayOfPeriod: 12, daysInPeriod: 31 },
    basis: 'spend',
    asOf: ago(DAY)
  },
  release: {
    availability: { state: 'ready' },
    platforms: [
      { label: 'iOS', versionName: '2.9.1', versionCode: 291, fetchedAt: ago(3 * HOUR) },
      { label: 'Android', versionName: '2.9.0', versionCode: 290, fetchedAt: ago(3 * HOUR) }
    ]
  },
  activity: {
    availability: { state: 'ready' },
    labels: SUMMARY_DAYS,
    series: [
      { key: 'aria', label: 'Aria', color: 's1', values: [910, 940, 1001, 980, 1040, 1077, 1102] },
      { key: 'ariaxii', label: 'Aria XII', color: 's2', values: [380, 402, 396, 410, 421, 404, 412] }
    ],
    daysMissingRollups: [],
    window: { days: 7 }
  },
  omissions: [
    { key: 'budget', title: 'No budget bar', detail: 'Nothing here records a cloud budget.' }
  ]
};

const RULES = [
  { ruleKey: 'ai_success_rate', title: 'AI success rate', scopeDescription: 'Per request type',
    thresholdLabel: 'below 95% for 10m', channels: ['teams', 'email'], enabled: true,
    lastEvaluationStatus: 'ok' },
  { ruleKey: 'cost_anomaly', title: 'Unusual cost for a service',
    scopeDescription: 'Against the last 7 days', thresholdLabel: 'over 25%',
    channels: ['email'], enabled: true,
    lastEvaluationStatus: 'insufficient_data', lastInsufficientReason: 'no_baseline' },
  { ruleKey: 'no_telemetry', title: 'No data coming in',
    scopeDescription: 'An app stops sending anything', thresholdLabel: 'over 15m',
    channels: ['teams', 'email'], enabled: true, lastEvaluationStatus: 'error' }
];

/* One reading of the live queue, for Happening now. Rather than a hand-written
   object this is the route's own recorded output: scripts/fixtures/
   ops-jobs-live-view.json is a literal buildOpsJobsView result, committed with
   Stadiora/Aria#5562 so the pane's suite and this sweep read the same shape the
   server actually sends. A fixture invented here could drift from the route and
   still pass, which is the defect the file exists to prevent. */
const JOBS = JSON.parse(fs.readFileSync(
  path.join(path.dirname(fileURLToPath(import.meta.url)), 'fixtures/ops-jobs-live-view.json'),
  'utf8'
));

/* Three problems rather than one, in three different statuses, because the
   result views on Problems, What happened and Overview are lists: a single
   row cannot show a list drawing its rows differently from one another. */
const PROBLEMS = [
  { id: 'prb_1', reference: 'AO-118', severity: 'critical', status: 'open',
    category: 'ai_reliability', title: 'Nutrition plans are failing to generate',
    description: 'Worker memory pressure is killing the generation process.',
    ruleKey: 'ai_success_rate', ruleTitle: 'AI success rate',
    workPane: 'jobs-live', workPaneLabel: 'Happening now',
    detectedAt: ago(15 * MINUTE), firedAt: ago(13 * MINUTE),
    acknowledgedAt: null, acknowledgedBy: null,
    closedAt: null, closeReason: null, closedBy: null,
    notificationsFailed: 0, events: [] },
  { id: 'prb_2', reference: 'AO-119', severity: 'warning', status: 'acknowledged',
    category: 'cost', title: 'Storage cost climbed against the last 7 days',
    description: 'Video retention is holding more than the window expects.',
    ruleKey: 'cost_anomaly', ruleTitle: 'Unusual cost for a service',
    workPane: 'spend', workPaneLabel: 'Cloud costs',
    detectedAt: ago(4 * HOUR), firedAt: ago(4 * HOUR),
    acknowledgedAt: ago(2 * HOUR), acknowledgedBy: 'ops_owner_1',
    closedAt: null, closeReason: null, closedBy: null,
    notificationsFailed: 0, events: [] },
  { id: 'prb_3', reference: 'AO-120', severity: 'warning', status: 'closed',
    category: 'ingest', title: 'Watch uploads stopped for one app',
    description: 'No telemetry arrived from the watch companion for 20 minutes.',
    ruleKey: 'no_telemetry', ruleTitle: 'No data coming in',
    workPane: 'jobs-live', workPaneLabel: 'Happening now',
    detectedAt: ago(2 * DAY), firedAt: ago(2 * DAY),
    acknowledgedAt: ago(2 * DAY - HOUR), acknowledgedBy: 'ops_owner_1',
    closedAt: ago(DAY), closeReason: 'resolved', closedBy: 'ops_owner_1',
    notificationsFailed: 1, events: [] }
];

const RELEASE_TRACKS = (state) => [
  { track: 'internal', versionName: '1.1.3', versionCode: '4412', state: 'processing',
    testerCount: 12, fetchedAt: ago(90_000) },
  { track: 'external', versionName: '1.1.3', versionCode: '4412', state: 'in_review',
    testerCount: 240, fetchedAt: ago(90_000) },
  { track: 'production', versionName: '1.1.2', versionCode: '4398', state: state,
    rolloutBasisPoints: state === 'live' ? 10_000 : 2000,
    rolloutObservedSince: ago(6 * DAY), releasedAt: ago(9 * DAY), fetchedAt: ago(90_000) }
];

const RELEASES = {
  generatedAt: ago(90_000),
  platforms: [
    { platform: 'ios', label: 'iOS', appIdentifier: 'com.example.invalid',
      sourceKey: 'app_store_connect', tracks: RELEASE_TRACKS('live'), unknownTracks: [] },
    { platform: 'android', label: 'Android', appIdentifier: 'com.example.invalid',
      sourceKey: 'google_play', tracks: RELEASE_TRACKS('rolling_out'), unknownTracks: [] }
  ],
  sources: [
    { key: 'app_store_connect', label: 'App Store Connect', status: 'ok',
      lastSuccessAt: ago(90_000), lastAttemptAt: ago(90_000), pollSeconds: 900, mode: 'poll' },
    { key: 'google_play', label: 'Google Play', status: 'ok',
      lastSuccessAt: ago(150_000), lastAttemptAt: ago(150_000), pollSeconds: 900, mode: 'poll' }
  ],
  production: { versionName: '1.1.2', builds: [
    { platform: 'ios', versionCode: '4398' }, { platform: 'android', versionCode: '4398' }] },
  adoption: {
    latestVersion: '1.1.2', sampleSessions: 18_422,
    buckets: [
      { key: 'latest', label: '1.1.2', basisPoints: 6120 },
      { key: 'previous', label: '1.1.1', basisPoints: 2740 },
      { key: 'older', label: 'Older', basisPoints: 1140 }
    ]
  },
  crashFree: { basisPoints: 9962, floorBasisPoints: 9950, windowHours: 24 },
  health: {
    platform: 'android', current: '1.1.2', previous: '1.1.1',
    signals: [
      { key: 'crash_rate', label: 'Crash rate', unit: 'rate_bp', previous: 52, current: 38,
        verdict: 'better' },
      { key: 'cold_start', label: 'Cold start', unit: 'millis', previous: 1840, current: 2130,
        verdict: 'slightly_worse' },
      { key: 'anr', label: 'App not responding', unit: 'per_1k', previous: 1.4, current: 1.4,
        verdict: 'no_change' }
    ]
  }
};

const ADMINS = [
  { id: 'adm_owner', email: 'owner@ops.invalid', displayName: 'Owner', role: 'owner',
    status: 'active', mustChangePassword: false,
    lastLoginAt: ago(2 * HOUR), activeSessionExpiresAt: ahead(30 * DAY - 2 * HOUR) },
  { id: 'adm_op', email: 'operator@ops.invalid', displayName: 'Operator', role: 'operator',
    status: 'active', mustChangePassword: false,
    lastLoginAt: ago(30 * HOUR), activeSessionExpiresAt: ahead(30 * DAY - 30 * HOUR) },
  { id: 'adm_view', email: 'viewer@ops.invalid', displayName: 'Viewer', role: 'viewer',
    status: 'disabled', mustChangePassword: false,
    lastLoginAt: null, activeSessionExpiresAt: null }
];

const SESSIONS = [
  { id: 'ses_owner_current', adminId: 'adm_owner', current: true,
    createdAt: ago(2 * HOUR), lastUsedAt: ago(5 * MINUTE),
    expiresAt: ahead(30 * DAY - 2 * HOUR), revokedAt: null },
  { id: 'ses_operator_1', adminId: 'adm_op', current: false,
    createdAt: ago(30 * HOUR), lastUsedAt: ago(3 * HOUR),
    expiresAt: ahead(30 * DAY - 30 * HOUR), revokedAt: null }
];

const AUDIT = [
  { id: 'aud_1', occurredAt: ago(5 * MINUTE), actorEmail: 'owner@ops.invalid',
    actorRole: 'owner', action: 'admin.session_revoke', outcome: 'success',
    targetType: 'ops_admin_session', targetId: 'ses_retired_4',
    reason: 'Laptop reported lost', ipAddress: '198.51.100.7' },
  { id: 'aud_2', occurredAt: ago(40 * MINUTE), actorEmail: 'operator@ops.invalid',
    actorRole: 'operator', action: 'admin.login', outcome: 'success',
    targetType: null, targetId: null, reason: null, ipAddress: '198.51.100.9' }
];

const INTEGRATIONS = {
  generatedAt: ago(MINUTE),
  integrations: [
    { pollerKey: 'azure_cost', label: 'Azure Cost Management',
      usedFor: 'Cloud spend and invoice-backed cost panes.', scopeKey: 'sub-example',
      status: 'ok', failureReason: null, consecutiveFailures: 0,
      lastAttemptAt: ago(10 * MINUTE), lastSuccessAt: ago(10 * MINUTE),
      connectionState: 'connected',
      freshnessThreshold: { seconds: 86400,
        source: 'server/notification-jobs.ts cron 20 */8 * * *; shared/operations-cost.ts OPS_BUDGET_STALE_AFTER_MS' } },
    { pollerKey: 'google_play', label: 'Google Play',
      usedFor: 'Play internal, closed, open and production track state.',
      scopeKey: 'com.example.android', status: 'failed', failureReason: 'transport',
      consecutiveFailures: 3, lastAttemptAt: ago(3 * MINUTE), lastSuccessAt: null,
      connectionState: 'failed',
      freshnessThreshold: { seconds: 900,
        source: 'server/notification-jobs.ts cron */15 * * * *; shared/operations-cost.ts OPS_RELEASE_POLL_SECONDS' } }
  ]
};

const TREND = (scale) => Array.from({ length: 30 }, (_, i) =>
  Math.round((900 + Math.sin(i / 3) * 90 + i * 4) * scale));

/* People and usage, with figures in it. The other rendered sweeps answer
   /api/ops/usage with an empty envelope and measure the no-data card; this
   one is the populated view that card stands in for. */
const USAGE = {
  asOf: ago(HOUR),
  window: {
    range: '30d',
    start: utcDay(30 * DAY) + 'T00:00:00.000Z',
    endExclusive: utcDay(0) + 'T00:00:00.000Z',
    days: 30, grain: 'day', timezone: 'UTC',
    rollupsComputedAt: ago(5 * HOUR),
    reportingStart: utcDay(30 * DAY),
    daysCovered: 30,
    daysMissingRollups: []
  },
  filters: { app: 'all', env: 'production' },
  reportingFloor: 50,
  consent: { enforcedAt: 'ingest',
    detail: 'Only accounts that turned usage analytics on are counted.' },
  availability: { state: 'ready', detail: '' },
  apps: [
    { app: 'mobile', label: 'Mobile', tone: 'mobile', subtitle: 'Athlete app',
      coverageBasisPoints: 9200,
      metrics: [
        { label: 'Active people', kind: 'count', value: 1061 },
        { label: 'Sessions', kind: 'count', value: 8430 },
        { label: 'Sessions per person', kind: 'decimal', digits: 1, value: 7.9,
          numerator: 8430, denominator: 1061 },
        { label: 'Opened a feature', kind: 'rate', value: 6400, numerator: 679, denominator: 1061 }
      ],
      trend: { label: 'Active people per day, Mobile', color: 's1', values: TREND(1) } },
    { app: 'coaches', label: 'Coaches Web', tone: 'coaches', subtitle: 'Coach workspace',
      coverageBasisPoints: 10000,
      metrics: [
        { label: 'Active people', kind: 'count', value: 308 },
        { label: 'Sessions', kind: 'count', value: 1204 },
        { label: 'Sessions per person', kind: 'decimal', digits: 1, value: 3.9,
          numerator: 1204, denominator: 308 },
        { label: 'Opened a feature', kind: 'rate', value: 8084, numerator: 249, denominator: 308 }
      ],
      trend: { label: 'Active people per day, Coaches Web', color: 's2', values: TREND(0.29) } }
  ],
  cohorts: [
    { app: 'mobile', label: 'Mobile', offsets: ['W1', 'W2'],
      rows: [
        { label: '24 Aug', size: 214,
          cells: [{ basisPoints: 7103, returned: 152 }, { basisPoints: 5234, returned: 112 }] },
        { label: '31 Aug', size: 131,
          cells: [{ basisPoints: 6600, returned: 86 }, { state: 'not_aged' }] }
      ] },
    { app: 'coaches', label: 'Coaches Web', offsets: ['W1', 'W2'],
      rows: [
        { label: '24 Aug', size: 64,
          cells: [{ basisPoints: 8100, returned: 52 }, { basisPoints: 7000, returned: 45 }] },
        { label: '31 Aug', size: 51,
          cells: [{ basisPoints: 7500, returned: 38 }, { state: 'not_aged' }] }
      ] }
  ]
};

/* Growth asks for the same route twice, over the last seven whole days and over
   thirty, and draws the lines, the app rows and feature use from the first and
   the signup weeks from the second. The default 30 day answer above is the one
   Usage detail reads; this is the seven day one, so the top bar's range, the
   daily lines and the feature rows are drawn from a window that has seven days
   in it. */
const USAGE_WEEK = {
  ...USAGE,
  window: {
    ...USAGE.window,
    range: '7d',
    start: utcDay(7 * DAY) + 'T00:00:00.000Z',
    days: 7,
    daysCovered: 7,
    reportingStart: utcDay(7 * DAY)
  },
  apps: USAGE.apps.map((a) => ({
    ...a, trend: { ...a.trend, values: a.trend.values.slice(-7) }
  })),
  features: {
    hint: 'People who opened each feature.',
    note: 'People who opened each feature in the window.',
    rows: [
      { label: 'Training plan', app: 'Mobile', color: 's1', users: 410, denominator: 1061 },
      { label: 'Program builder', app: 'Coaches Web', color: 's2', users: 140, denominator: 308 }
    ]
  }
};

/* Cloud costs, billed and published. The rows add up to the total exactly, so
   the pane draws the reconciled sentence rather than the gap one.

   `views` keyed by category / resourceGroup / service, each `{ label, hint,
   rows }`, is the shape the route sends. `category` and `resourceGroup` have
   to be here, and the note on `resourceGroup` below says why. `service` is
   here because the route sends it, and the pane offers it as the third cut
   under its switch. No assertion needs it: deleting it leaves this check
   green, with `spend: 1` still. The markers this check pins for the pane are
   row labels, which the pane prints verbatim. */
const COST_ROWS = [
  { key: 'openai', label: 'Azure OpenAI', micros: 240_000_000, color: 's1' },
  { key: 'postgres', label: 'Postgres', micros: 92_000_000, color: 's2' },
  { key: 'storage', label: 'Blob storage', micros: 80_000_000, color: 's3' }
];

const COSTS = {
  availability: { state: 'ready' },
  currency: 'USD',
  range: 'month',
  window: { range: 'month', start: utcDay(12 * DAY), endExclusive: utcDay(0),
    label: 'This month', dayOfPeriod: 12, daysInPeriod: 31 },
  total: { micros: 412_000_000, comparisonLabel: 'against the same days last month',
    changeBasisPoints: 618 },
  views: {
    category: { label: 'Category', hint: '3 categories', rows: COST_ROWS },
    /* `resourceGroup` rather than `service` alone, because the pane on the
       page reads `VIEW_ORDER` (ops/assets/pane-spend.js, `views()`)
       and draws its Group-the-bill-by switch only when two of the views it
       reads have rows. A fixture sending `service` gave the v2 pane ONE view,
       no switch, and therefore none of the `aria-pressed` pair EXPECTED_PAIRS
       says this result view declares. All three keys are shapes the route
       sends: `'category' | 'resourceGroup' | 'service'`
       (app-backend/server/ops/opsPanesRouter.ts:162 in the monorepo, at its main
       on 2026-09-28). */
    resourceGroup: { label: 'Resource group', hint: '3 groups', rows: COST_ROWS },
    service: { label: 'Service', hint: '3 services', rows: COST_ROWS }
  },
  daily: {
    label: 'Daily spend for this period against the previous one',
    labels: [11, 8, 5, 2].map((n) => utcDay(n * DAY)),
    series: [
      { key: 'current', label: 'This period', color: 's1',
        values: [32, 34, 31, 36, 33, 35, 34, 36, 35, 37, 36, 33] },
      { key: 'previous', label: 'Previous period', color: 'muted', dashed: true,
        values: [30, 31, 30, 33, 31, 32, 33, 32, 34, 33, 32, 31] }
    ]
  },
  asOf: ago(2 * HOUR)
};

/* Two matches of the same shape, differing only in the coded reference and
   the masked address. Judgement 2 compares the picked row against the other
   one property by property, so a fixture whose rows differ in structure — one
   flag more, a different tier shape — would hand that comparison a difference
   that has nothing to do with being picked, which is a false green in the one
   place this check most needs not to have one. */
const LOOKUP = {
  recorded: { at: ago(1000), actor: 'ops_owner_1', fields: 'summary', reason: 'SUP-4471' },
  matchCount: 2,
  matches: [
    { reference: 'ath_2277', maskedEmail: 'a•••@example.invalid',
      state: { key: 'active', label: 'Active', tone: 'ok' },
      tier: { key: 'pro', label: 'Athlete Pro', brand: true },
      platforms: [{ key: 'mobile', label: 'Mobile' }],
      lastActiveAt: ago(3 * HOUR), flags: [] },
    { reference: 'ath_2419', maskedEmail: 'b•••@example.invalid',
      state: { key: 'active', label: 'Active', tone: 'ok' },
      tier: { key: 'pro', label: 'Athlete Pro', brand: true },
      platforms: [{ key: 'mobile', label: 'Mobile' }],
      lastActiveAt: ago(30 * HOUR), flags: [] }
  ]
};

const DETAIL = {
  reference: 'ath_2277',
  kind: 'athlete',
  state: { key: 'active', label: 'Active', tone: 'ok' },
  tier: { key: 'pro', label: 'Athlete Pro', brand: true },
  memberSince: ago(400 * DAY),
  recorded: { at: ago(500), actor: 'ops_owner_1', fields: 'summary', reason: 'SUP-4471' },
  summary: { fields: [
    { key: 'email', label: 'Email', masked: true, maskedValue: 'a•••@example.invalid',
      reveal: 'allowed' },
    { key: 'displayName', label: 'Name', masked: true, maskedValue: 'A••• R•••',
      reveal: 'allowed' },
    { key: 'weight', label: 'Weight', masked: true, reveal: 'never' },
    { key: 'locale', label: 'Locale', masked: false, value: 'es-ES' }
  ] },
  activity: { windowDays: 7, events: [
    { occurredAt: ago(3 * HOUR), label: 'Chat reply', tone: 'ok', reference: 'run_88214',
      href: '/ops/run-history.html' },
    { occurredAt: ago(9 * HOUR), label: 'Nutrition plan', tone: 'warn', reference: 'run_87744' }
  ] },
  devices: [{ label: 'iPhone', appVersion: '1.1.2', os: 'iOS 18.2', lastSeenAt: ago(2 * HOUR) }],
  billing: { fields: [
    { key: 'tier', label: 'Tier', masked: false, value: 'Athlete Pro' },
    { key: 'renewsAt', label: 'Renews', masked: false, value: '14 Aug 2026' }
  ] },
  access: { windowDays: 90, entries: [
    { occurredAt: ago(2 * DAY), actor: 'ops_owner_1', fields: 'email', reason: 'SUP-4471',
      revealed: true },
    { occurredAt: ago(5 * DAY), actor: 'ops_operator_2', fields: 'summary', reason: 'SUP-4390',
      revealed: false }
  ] },
  supportActions: { available: [] }
};

/* One window of run history, for What happened. Stadiora/Aria#5563 moved that
   pane off the alerting routes and onto GET /api/ops/runs, so its markers
   below come off this object rather than off the rules and the problem. */
const RUNS = {
  window: { range: '7d', startAt: ago(7 * DAY), endExclusiveAt: ago(0) },
  selection: { type: null, outcome: null, limit: 50 },
  coverage: {
    state: 'ready', recordingSince: ago(30 * DAY), lastRecordedAt: ago(4 * MINUTE),
    coversWindow: true
  },
  summary: {
    runs: 214, completed: 198, failed: 13, canceled: 3, failureReasons: 2, unfinished: 1,
    duration: { p50Ms: 8400, measured: 211, total: 214 },
    queued: { p50Ms: 900, measured: 214, total: 214 }
  },
  facets: {
    types: [
      { value: 'nutrition_plan', label: 'Nutrition plan', labelled: true, runs: 140 },
      { value: 'video_analysis', label: 'Sprint video analysis', labelled: true, runs: 74 }
    ],
    outcomes: [
      { value: 'completed', label: 'Worked', runs: 198 },
      { value: 'failed', label: 'Failed', runs: 13 },
      { value: 'canceled', label: 'Cancelled', runs: 3 }
    ]
  },
  failures: [
    { failureCode: 'model_timeout', runs: 9, retryable: true,
      firstSeenAt: ago(3 * DAY), lastSeenAt: ago(2 * HOUR),
      byType: [{ type: { value: 'nutrition_plan', label: 'Nutrition plan', labelled: true },
        runs: 9 }] },
    { failureCode: 'upstream_rejected', runs: 4, retryable: false,
      firstSeenAt: ago(2 * DAY), lastSeenAt: ago(5 * HOUR),
      byType: [{ type: { value: 'video_analysis', label: 'Sprint video analysis',
        labelled: true }, runs: 4 }] }
  ],
  runs: [
    { jobId: '11111111-1111-4111-8111-111111111111',
      type: { value: 'nutrition_plan', label: 'Nutrition plan', labelled: true },
      outcome: 'failed', outcomeLabel: 'Failed', failureCode: 'model_timeout',
      retryable: true, modelUsed: 'gpt-5-mini', queuedMs: 1400, durationMs: 60000,
      finishedAt: ago(2 * HOUR) },
    { jobId: '22222222-2222-4222-8222-222222222222',
      type: { value: 'video_analysis', label: 'Sprint video analysis', labelled: true },
      outcome: 'completed', outcomeLabel: 'Worked', failureCode: null, retryable: null,
      modelUsed: 'gpt-5-mini', queuedMs: 700, durationMs: 8400, finishedAt: ago(5 * HOUR) }
  ],
  truncated: false
};

/* The same two runs as the last 24 hours, for Delivery, which asks the route
   for that window and draws its chart and table only from a complete list. */
const RUNS_DAY = {
  ...RUNS,
  window: { range: '24h', startAt: ago(DAY), endExclusiveAt: ago(0) },
  summary: {
    runs: 2, completed: 1, failed: 1, canceled: 0, failureReasons: 1, unfinished: 0,
    duration: { p50Ms: 8400, measured: 2, total: 2 },
    queued: { p50Ms: 900, measured: 2, total: 2 }
  }
};

const REVIEW_ITEM = {
  reviewItemId: 'review-item.browser-training',
  outcomeDigest: 'a'.repeat(64),
  criterionDigest: 'b'.repeat(64),
  resultDigest: 'c'.repeat(64),
  status: 'open',
  rubric: {
    statement: 'Judge the rubric only.',
    grading: { method: 'qualified_human' },
    authority: { domain: 'training' }
  },
  evidence: {
    outcomePreview: 'sha256:' + 'a'.repeat(64),
    evidenceRefs: ['synthetic.browser.review'],
    comments: ['Synthetic browser review fixture.']
  },
  redactions: ['candidateIdentity', 'baselineIdentity', 'modelFamily', 'modelConfig'],
  labelCounts: { submitted: 0, disputes: 0, adjudications: 0 }
};

function stub(pathname, body, query) {
  if (pathname.startsWith('/api/ops/auth/refresh') || pathname.startsWith('/api/ops/auth/login')) {
    return { data: {
      accessToken: 'stub-access', expiresIn: 900, refreshToken: 'stub-refresh-2',
      refreshTokenRotated: true, authTime: Math.floor(NOW / 1000), reauthWindowSeconds: 900,
      admin: ADMIN, session: SESSION
    } };
  }
  if (pathname.startsWith('/api/ops/auth/session')) {
    return { data: {
      admin: ADMIN, session: SESSION,
      authTime: Math.floor(NOW / 1000), reauthWindowSeconds: 900
    } };
  }
  if (pathname.startsWith('/api/ops/alerts/rules')) {
    return { data: {
      rules: RULES.map((r) => Object.assign({
        severity: 'warning', category: 'ai_reliability',
        lastInsufficientReason: null, lastEvaluatedAt: ago(2 * MINUTE), lastFiredAt: null
      }, r)),
      channels: [
        { channel: 'teams', status: 'ok', target: 'Aria operations',
          lastDeliveredAt: ago(5 * MINUTE), failureReason: null },
        { channel: 'email', status: 'failed', target: 'ops@example.invalid',
          lastDeliveredAt: ago(2 * HOUR), failureReason: 'auth' }
      ]
    } };
  }
  if (pathname === '/api/ops/moderation/reports') {
    // Readable and empty: Health's safety row stays out of the way, and no report card is drawn, because the queue's own `ugc-delivery` class has no rule on main either (Stadiora/Aria#10456) and is not this pane's to fix.
    return { data: { items: [], nextCursor: null } };
  }
  if (pathname.startsWith('/api/ops/alerts/problems')) return { data: { problems: PROBLEMS } };
  if (pathname.startsWith('/api/ops/jobs')) return { data: JOBS };
  if (pathname === '/api/ops/wearable-sync') return { data: WEARABLE_SYNC };
  if (pathname === '/api/ops/runs') {
    return { data: query && query.get('range') === '24h' ? RUNS_DAY : RUNS };
  }
  if (pathname.startsWith('/api/ops/costs')) return { data: COSTS };
  if (pathname.startsWith('/api/ops/summary')) return { data: SUMMARY };
  if (pathname.startsWith('/api/ops/usage')) {
    return { data: query && query.get('range') === '7d' ? USAGE_WEEK : USAGE };
  }
  if (pathname.startsWith('/api/ops/releases')) return { data: RELEASES };
  /* The schools router answers the bare payload, with no { data } wrapper. */
  if (pathname === '/api/ops/schools') return SCHOOLS_LIST;
  /* The commissions router answers the bare payload too. */
  const commissions = commissionsStub(pathname, '', {});
  if (commissions) return commissions;
  if (pathname.startsWith('/api/ops/seval/admin/reviews/items/')) {
    return { data: {
      ...REVIEW_ITEM,
      reviewerState: { submittedOwnLabel: false, otherLabelsVisible: false },
      correction: { activeReviewId: null },
      adjudication: { visible: false, eligible: false, reason: 'not_disputed' },
      labels: [],
      adjudications: []
    } };
  }
  if (pathname.startsWith('/api/ops/seval/admin/reviews/queue')) {
    return { data: { items: [REVIEW_ITEM], partial: false, omissions: [] } };
  }
  if (pathname.startsWith('/api/ops/admins')) return { data: ADMINS };
  if (pathname.startsWith('/api/ops/sessions')) return { data: SESSIONS };
  if (pathname.startsWith('/api/ops/audit')) return { data: AUDIT };
  if (pathname.startsWith('/api/ops/integrations')) return { data: INTEGRATIONS };
  if (pathname.startsWith('/api/ops/users/lookup')) return { data: LOOKUP };
  if (/^\/api\/ops\/users\/[^/]+\/guardian-links$/.test(pathname)) return { data: GUARDIAN_LINKS };
  if (/^\/api\/ops\/users\/[^/]+$/.test(pathname)) {
    return { data: Object.assign({}, DETAIL,
      { reference: decodeURIComponent(pathname.split('/').pop()) }) };
  }
  /* The operations transport echoes the request it is answering: the pane
     refuses a response whose requestId or operationId is not the one it
     asked about, which is the check that stops a stale answer painting over
     a newer question. */
  if (pathname.startsWith('/api/ops/seval/operations')) {
    const req = body || {};
    return {
      schemaVersion: 'seval.operation.response.v1',
      requestId: req.requestId,
      operationId: req.operationId,
      status: 'success',
      exitCode: 0,
      resource: {
        type: 'seval.dataset-validation',
        id: req.requestId,
        revision: 1,
        value: {
          valid: true, issues: [],
          digests: [{ datasetId: 'dataset.example', revision: 1, sha256: 'b'.repeat(64) }]
        }
      }
    };
  }
  return { data: {} };
}

/* ------------------------------------------------- driving to the result */

/* What a pane needs an operator to do before it has a result to judge.

   Eight panes need nothing: their boot read answers with figures and the
   result view is what lands. The two below are forms, and their landing state
   — which is all any other rendered guard has ever measured — is a pane with
   no result in it at all.

   Each returns a short sentence about what it did, which is printed with the
   pane's line so a run says how it got where it got. A step that cannot find
   what it needs says so and the pane then fails its markers rather than being
   measured in the state the drive failed to leave. */
const DRIVE = {
  users: `(async () => {
    const id = document.getElementById('lookupIdentifier');
    const reason = document.getElementById('lookupReason');
    if (!id || !reason) return 'no lookup form on the page';
    id.value = 'ath_2277';
    reason.value = 'SUP-4471';
    id.closest('form').dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    /* Wait for the rows rather than sleeping once and hoping. The lookup is a
       real fetch to the fixture server on loopback, and that race was lost
       once in ~140 local runs on a loaded machine: no rows at ${STEP_MS}ms, the
       pane judged with no result in it, a named failure that was not a defect
       in anything. The happy path is unchanged — the rows are there within a
       frame and the same settle follows — so this only adds patience when the
       machine is slow. What it waits FOR is the drive's own precondition, the
       rows it has to click, and never anything the judgement reads, so a pane
       that draws rows nobody can see still fails. The cap keeps a step that
       never lands loud rather than hanging. */
    const deadline = Date.now() + ${STEP_MS} * 8;
    while (!document.querySelectorAll('.match-row-btn').length && Date.now() < deadline) {
      await new Promise((r) => setTimeout(r, 50));
    }
    await new Promise((r) => setTimeout(r, ${STEP_MS}));
    const picks = document.querySelectorAll('.match-row-btn');
    if (!picks.length) return 'the lookup drew no match rows';
    /* .click() rather than a dispatched mouse event, deliberately: a real
       pointer would leave the row hovered, and a hover state is exactly what
       judgement 2 must not be confounded by. #71's review demonstrated that
       rewriting the selection rules to :hover-only leaves a picked row
       pixel-identical to an unpicked one with the pointer away, which is
       #10456 again. */
    picks[0].click();
    await new Promise((r) => setTimeout(r, ${STEP_MS}));
    return 'looked up ath_2277 and picked the first of ' + picks.length + ' matches';
  })()`,
  evals: `(async () => {
    const input = document.getElementById('dataset-input');
    if (!input) return 'no dataset form on the page';
    input.value = JSON.stringify({
      schemaVersion: 'seval.dataset.v1',
      datasets: [{ datasetId: 'dataset.example', revision: 1, cases: [] }],
      fixtureDigests: []
    });
    input.dispatchEvent(new Event('input', { bubbles: true }));
    input.closest('form').dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    await new Promise((r) => setTimeout(r, ${STEP_MS}));
    return 'validated a dataset declaration';
  })()`,
  review: `(async () => {
    const deadline = Date.now() + ${STEP_MS} * 8;
    while (!Array.from(document.querySelectorAll('button')).some((button) => /^Review$/.test(button.textContent || '')) && Date.now() < deadline) {
      await new Promise((r) => setTimeout(r, 50));
    }
    const button = Array.from(document.querySelectorAll('button')).find((candidate) => /^Review$/.test(candidate.textContent || ''));
    if (!button) return 'the review queue drew no review button';
    button.click();
    await new Promise((r) => setTimeout(r, ${STEP_MS}));
    return 'opened a review item';
  })()`
};

/* --------------------------------------------------- proof of the result */

/* One or more strings that only a pane's RESULT view draws.

   This is the gate the other sweeps' equivalent could not be: theirs proves a
   pane drew ITSELF rather than a failure card, and for two of the panes it
   pins static prose from a form with no result in it. Where a pane prints a
   fixture value verbatim, the strings are taken off the fixtures above, so
   they are absent from the landing state, absent from an empty state, and
   absent from a failure card by construction. Three are the pane's own words
   instead — 'Declarations valid' on Aria quality, and 'Access record' and
   'Selected' on Look up a user — so their absence before a result is a
   property of those panes, stated in the notes beside them, and not
   something the fixture guarantees.

   Checked BEFORE the pane is counted as judged. A guard that judges zero
   pages passes, and a guard that counts a landing state as a result view is
   the same failure wearing a better number. */
const RESULT_PROOF = {
  /* Today draws the people count, the AI run count and the title of the worst
     open problem. None is on its landing state, its empty state or its failure
     card. The reference (AO-118) and the release version are no longer drawn
     here: an identifier is not primary text on Today, and the release moved to
     its own pane. */
  overview: ['1,102', '4,820', PROBLEMS[0].title],
  /* Happening now moved off the alerting record onto GET /api/ops/jobs
     (Stadiora/Aria#5562), so its markers come off that reading: the id of the
     first job in the working set, which only the job table prints, and the
     worker-load sentence, which the route sends as prose and the pane prints
     verbatim. Both are absent until a reading has been drawn. */
  jobs: [JOBS.workingSet.jobs[0].id, JOBS.capacity.reason],
  /* RUNS.failures[0].failureCode and the model its first run used. Neither
     is on this pane's landing state, either empty state, or failure card. */
  history: [RUNS.failures[0].failureCode, RUNS.runs[0].modelUsed],
  /* The worst problem's title and the count of checks reporting. Health draws
     both only once the problems and the rules have been read, and neither is on
     its loading state or a failure line. */
  alerts: [PROBLEMS[0].title, 'checks reporting'],
  problems: [PROBLEMS[0].reference, PROBLEMS[1].reference, PROBLEMS[0].workPaneLabel],
  analytics: ['1,061', '8,430', USAGE.apps[1].label],
  usage: ['1,061', '8,430', USAGE.apps[1].label],
  spend: [COST_ROWS[0].label, COST_ROWS[2].label],
  /* Only the answered validation draws these: the digest the stub sent back
     and the sentence the pane writes for a valid declaration. */
  evals: ['Declarations valid', 'b'.repeat(64)],
  /* The day's runs, which only the by-job table prints, and the title of the
     review item the queue holds, which only the review list prints. */
  delivery: [RUNS.runs[1].type.label, REVIEW_ITEM.rubric.statement],
  review: [REVIEW_ITEM.evidence.evidenceRefs[0], REVIEW_ITEM.evidence.outcomePreview],
  releases: [RELEASES.sources[0].label, RELEASES.adoption.buckets[0].label],
  /* Nothing here is on the page until a lookup has answered AND a match has
     been picked: the masked address comes off the account record the pick
     requested, and "Access history" is the card the account column ends with. */
  /* The pane has no result view of its own: the list is what it draws. Its
     count line and first school's name are absent from every other state. */
  /* The first failed run's key, which only the failed-runs table prints, and
     the verdict the fixture's Polar rate-limiting draws. The pane has no form,
     so its loaded state is its result; neither string is on an empty state or
     the failure card. */
  wearables: [WEARABLE_SYNC.failedRuns[0].runKey, 'Polar is rate-limited.'],
  schools: [`Showing ${SCHOOL_ROWS.length} schools`, SCHOOL_ROWS[0].school.name],
  /* The pane has no result view of its own: the month it draws is the result.
     The payee names and agreement codes are absent from every other state. */
  commissions: COMMISSIONS_PROOF,
  users: ['Access history', 'Selected', DETAIL.summary.fields[1].maskedValue],
  settings: [ADMINS[0].email, AUDIT[0].reason, INTEGRATIONS.integrations[0].label]
};

for (const page of PAGES) {
  const proof = RESULT_PROOF[page.key];
  if (!Array.isArray(proof) || proof.length === 0 || proof.some((s) => !s)) {
    console.error(`\n${REGISTRY} declares pane "${page.key}" and RESULT_PROOF in ` +
      'scripts/check-ops-result-view.mjs names nothing that only its result view draws, ' +
      'so its landing state would be judged as a result view.\n');
    process.exit(1);
  }
}

/* ------------------------------------------------------ known failures */

/* Classes a pane writes into its result view today that no sheet the page
   loads can paint. The list the pull request that added this check
   (antonyrugama/aria-website#78) opened with held two kinds of entry: defects
   of #10456's shape, in files that pull request did not own, each filed with
   its issue; and three query hooks with `issue: null`, which were never
   defects. Every defect entry has since been deleted.

   They are enumerated rather than skipped, and each entry must still
   reproduce: a class that starts painting, or stops being drawn, fails this
   check with a message telling you to delete the line. An exception nobody
   can produce is an exception nobody is reading.

   `why` is the fact, not an excuse. The list is empty: the two query hooks it
   last held, `match-row` and `sel-mark` on Look up a user, are painted by the
   rebuilt pane-users-v2.css, so neither reproduces as unpainted any more.

   Stadiora/Aria#10644 left this list when Rules and notifications stopped
   writing `rule-row`: the class was styled only in the deleted v1 sheet, and
   the approved mock gives the rows no layout of their own, so the table lays
   them out without it. Their only classes now are the mock's severity tints,
   `hot` and `warm`, which pane-alerts-v2.css paints (Stadiora/Aria#12565).

   Stadiora/Aria#10643 was fixed in the pull request that deleted its two
   lines from this list, and `match-row-btn` left with it: assets/pane-users.js
   still queries the control by that class, but the class is now reached by
   `.match-row-btn[aria-pressed="true"]` in assets/pane-users-v2.css, so it no
   longer reproduces as unpainted and carrying it would be carrying an
   exception nobody can produce. */
const KNOWN_UNPAINTED = [];

/* The same enumeration for judgement 2: a state a pane declares to assistive
   technology whose control is painted exactly like its unmarked peer today.
   Keyed by the attribute and the element's tag and classes, so a fix that
   paints the control breaks the key and tells you to delete the line.

   Empty, and that is the point: the one entry this list was opened with —
   Look up a user's pick control announcing aria-pressed while drawn
   pixel-for-pixel like the button beside it, Stadiora/Aria#10648 — was fixed
   by `.match-row-btn[aria-pressed="true"]` in assets/pane-users-v2.css, and
   the line came out in the same pull request. An empty list is not a weaker
   check: judgement 2 still compares every state pair it finds, and an
   unpainted state that appears from here on is a plain failure with nobody to
   claim it. */
const KNOWN_UNPAINTED_STATE = [];

/* The states each pane declares to assistive technology in its result view,
   and therefore the comparisons judgement 2 makes there. A minimum rather
   than a count: a new state pair is judged the moment it appears without
   anybody editing this table, and a pane that stops drawing the pairs it has
   today fails rather than passing on zero comparisons.

   Twelve panes are zero because their result views declare no ARIA state at
   all. That is stated here rather than left to be inferred from a sweep that
   silently compared nothing. Twelve, not thirteen: releases draws state too, and
   this table said 0 for it until round 15 read the number the sweep prints
   against the number this table demands. Wearable sync's App and Window
   switches carry aria-pressed, but they sit in the filter bar, outside
   #content, which is all the census reads. */
const EXPECTED_PAIRS = {
  overview: 0, jobs: 0, history: 0, alerts: 0, problems: 0, wearables: 0, analytics: 0, usage: 0, delivery: 0,
  /* One pair: the Group-the-bill-by switch's buttons, one `aria-pressed`
     group over the cuts the answer carries (ops/assets/pane-spend.js,
     `viewSwitch()`). The switch is drawn only when two or more cuts have rows,
     so deleting `resourceGroup` and `service` from the fixture takes this to
     0 and fails the run; deleting `service` alone leaves it at 1. */
  spend: 1,
  evals: 0,
  /* Two pairs, one per platform the fixture sends: the rollout rail's current
     stage carries aria-current="step" (ops/assets/pane-releases.js:563) and
     the stages either side of it do not. Both iOS and Android draw a rail, so
     both draw a pair. */
  releases: 2,
  /* The picked row's aria-current against the unpicked row, and the pick
     control's aria-pressed against the other row's control. */
  users: 2,
  review: 0,
  /* The list draws no pair of states that differ in one attribute: a row is a
     link, and the page has no selected row or toggle. */
  schools: 0,
  /* Each group row is a row of buttons, not a pair of states that differ in
     one attribute; the drill-down's aria-expanded is the only toggle and it
     is closed on arrival. */
  commissions: 0,
  settings: 0
};

for (const page of PAGES) {
  if (typeof EXPECTED_PAIRS[page.key] !== 'number') {
    console.error(`\n${REGISTRY} declares pane "${page.key}" and EXPECTED_PAIRS in ` +
      'scripts/check-ops-result-view.mjs does not say how many state comparisons its ' +
      'result view is due, so zero of them would read as a pass.\n');
    process.exit(1);
  }
}

/* A sentence appended to a missed floor. Each names the mechanism that draws
   the state and the two NUMBERS a reader can put side by side — never what
   those numbers mean about a cause.

   Three review rounds of the pull request that wrote this text
   (antonyrugama/aria-website#93) each caught a version of this text
   asserting a cause anyway, and the third one is the instructive one: which of
   the fixture and the pane produced a short count is not decidable from the
   count. Round 1 blamed the pane where the fixture was intact. Round 2 cleared
   the fixture where the fixture was the cause. Round 3 read a census of rows
   the pane DREW as a count of rows the fixture SENT, and proved it by making
   the pane render one of two rows it had been handed: byte-identical output to
   the run where the fixture sent one. The suggested repair — "the same number
   means the fixture narrowed" — is itself false in the other proven direction,
   where the pane writes aria-pressed on both rows and the count matches the
   fixture exactly.
   So these sentences state only what was observed and where the number to
   compare it against lives — and where the comparison is between two counts,
   BOTH are printed, derived from the fixture rather than typed, so the reader
   is not asked to take either on faith. Round 4 added the other half of the
   same discipline: what is counted here is ATTRIBUTES, so no sentence may
   conclude anything about CONTROLS. Removing both ARIA writes from
   applySelection leaves two rows and two pick controls on the page, measured
   and clickable, and an empty census. The reader does the deducing; this file
   has been wrong at it three times. Enumerated rather than generated: a hint
   that guesses is worse than none. */
const FLOOR_HINTS = {
  spend: 'The pair comes from the Group-the-bill-by switch, which whereCard draws only ' +
    'when two or more of the groupings in VIEW_ORDER (declared in ops/assets/pane-spend.js) ' +
    'arrive with rows. PREFLIGHT in this file tested the COSTS fixture against VIEW_ORDER ' +
    'AS DECLARED before Chrome started and it passed, since a failure there exits before ' +
    'this point. That is how far it is checked and no further: PREFLIGHT reads the ' +
    'declaration rather than running the module, and refuses only when the file holds a ' +
    'text it reads as a write to the name, from the enumerated list of mutators beside it. ' +
    'A mutation route outside that list would have been read past, so treat the rule as ' +
    'checked against the declaration, not against the array the pane ran with.',
  users: 'The pairs come from picking a row in Look up a user: aria-current on the row ' +
    'and aria-pressed on its control. A one-match result view draws no picker, so none of ' +
    'them exist there; the picker draws only for several matches. The census above counts ' +
    'every aria-pressed attribute under #content, whatever wrote it, and applySelection in ' +
    'ops/assets/pane-users.js writes one on the pick control of every rendered match row. ' +
    `The LOOKUP fixture in this file sent ${LOOKUP.matches.length} ` +
    `${LOOKUP.matches.length === 1 ? 'row' : 'rows'}. Those are the two ` +
    'numbers to hold against each other; what else on the page may carry the attribute is ' +
    'not measured here, and a row that never rendered, a control the pane stopped writing ' +
    'the attribute on, and a second control that started writing it all move the census ' +
    'without moving the fixture.'
};

/* Fixture pre-flight.
 *
 * Stadiora/Aria#10631's guard merged green and went red on `main` seven minutes
 * later, because its branch was cut from a `main` older than the Cloud costs v2
 * remodel: the floor was calibrated against a pane that no longer existed. The
 * general shape recurs whenever a guard pins a floor while panes are being
 * remodelled concurrently, and re-reading the branch base by hand is not a fix.
 *
 * So each check below reads the PRODUCT source for the rule that decides
 * whether the state can be drawn at all, and tests this file's fixture against
 * it before the browser starts. A fixture that cannot produce the state its
 * floor demands is a fixture bug, and it is named as one here rather than
 * surfacing 300 lines later as a bare count of 0.
 *
 * Enumerated, not generic: only panes whose state depends on fixture SHAPE
 * rather than mere presence need an entry, and each says how it derives its
 * rule so a remodel moves the check rather than silently passing it.
 *
 * Its limit, stated because round 8 proved it twice: reading a declaration
 * out of source text is NOT executing the module. `VIEW_ORDER = []` followed
 * by `VIEW_ORDER.push('category', 'resourceGroup')` initialises to nothing and
 * runs with two, and no amount of grammar on the initialiser closes that. So
 * the check below refuses every file it cannot read as ONE declaration that
 * nothing later writes to, and the sentences it does print say what the TEXT
 * says and stop there. */
const PREFLIGHT = [
  {
    pane: 'spend',
    check() {
      const rel = 'ops/assets/pane-spend.js';
      const src = fs.readFileSync(path.join(ROOT, rel), 'utf8');
      /* NOT comment-stripped, and that is the fix rather than an oversight.
         Stripping block comments first removed characters from INSIDE a quoted
         grouping name: a name spelled 'category' with a block comment opened
         and closed inside the quotes was read as "category", and the run then
         said the fixture supplied one grouping and was missing "region" when
         it supplied none and adding "region" alone would not have helped. Every transformation applied
         before the read is a chance to report text the file does not contain,
         so there are none. A comment anywhere inside the literal now makes an
         item unreadable and lands on the refusal below, which is the right
         answer: this check cannot see what the comment hides.

         Two structural refusals stand in front of the grammar, because a
         well-formed initialiser establishes nothing on its own:

           var VIEW_ORDER = [];
           VIEW_ORDER.push('category', 'resourceGroup');

         passes any grammar, initialises to nothing, and runs with two — so a
         second write to the name is refused outright rather than read past.
         Likewise a second DECLARATION anywhere in the file, which is how a
         dead `if (false) { var VIEW_ORDER = []; }`, a later reassignment, and
         a string literal quoting the declaration all reached the parser with
         the real one sitting untouched below them. */
      const DECL = /(?:var|let|const)\s+VIEW_ORDER\s*=\s*([^;]*);/g;
      const decls = [...src.matchAll(DECL)];
      if (decls.length === 0) {
        return `${rel} no longer declares VIEW_ORDER as a var/let/const initialised in one ` +
          'statement, so this check cannot tell whether the COSTS fixture can draw the ' +
          'Group-the-bill-by switch. Re-derive it from whatever replaced it rather than ' +
          'deleting this check.';
      }
      if (decls.length > 1) {
        return `${rel} contains ${decls.length} texts this check would read as a VIEW_ORDER ` +
          'declaration, and it cannot tell which one the module runs — a later ' +
          'reassignment, a declaration in a branch, and a string quoting one all look ' +
          'alike here. Teach it which is authoritative; do not assume the pane lost its ' +
          'switch, and do not touch EXPECTED_PAIRS.spend on the strength of this.';
      }
      const decl = decls[0];
      /* Everything the name touches anywhere else in the file, with the
         declaration's own span excised so its `=` is not read as a write. A
         read is fine; a write is not, and the list is written out rather than
         inferred so that a mutator it does not know is a gap in this comment
         rather than a silent pass — see the limit note above the table.

         BOTH directions, because text order is not execution order. Round 17
         declared an ordinary helper ABOVE the array and called it below:

           function r17trim() { VIEW_ORDER.length = 1; }
           var VIEW_ORDER = ['category', 'resourceGroup'];
           ...
           r17trim();

         Only the tail was read, so nothing was refused, the run reached Chrome
         and failed the spend floor — and the paragraph it printed told the
         reader that PREFLIGHT had already cleared that rule and to look
         downstream of it, which is where the cause was not. Moving the same
         helper one line down refuses correctly, so a line number was the whole
         difference between a true refusal and a false instruction. */
      const rest = src.slice(0, decl.index) + src.slice(decl.index + decl[0].length);
      const WRITE = new RegExp('\\bVIEW_ORDER\\s*(?:=[^=]|\\[[^\\]]*\\]\\s*=[^=]|\\.\\s*' +
        '(?:push|pop|shift|unshift|splice|sort|reverse|fill|copyWithin|length\\s*=))');
      const write = rest.match(WRITE);
      if (write) {
        /* Phrased like the count above it, and for the same reason: nothing
           here distinguishes code from a comment or a string, so "the pane
           writes to VIEW_ORDER" was false the moment the text appeared in a
           comment — and the sentence after it, that the declaration is not the
           value the pane runs with, was false with it. */
        return `${rel} contains a text outside the declaration that this check reads as a ` +
          `write to VIEW_ORDER (${JSON.stringify(write[0].trim())}), and it does not ` +
          'distinguish code from a comment or a string, so it cannot rely on the ' +
          'declaration being the whole of the order. Teach it which texts are ' +
          'authoritative; do not assume the pane lost its switch, and do not touch ' +
          'EXPECTED_PAIRS.spend on the strength of this.';
      }
      /* Read strictly, and refuse anything this grammar does not cover.
         Everything here is a NARROWING of a looser parse that had been wrong
         four times in the same way: a declaration it read only part of,
         reported as the whole of VIEW_ORDER, over a pane drawing its switch
         from two groupings and a fixture with nothing wrong with it.

           ['category', RG]                  one quoted string out of two items
           ['category', // the pane's ...]   the apostrophe pairs with the next
                                             real quote: two strings, two
                                             comma-items, resourceGroup gone
           ['category'].concat(EXTRA)        the old [^\]]* stopped at the ]
           [['category', 'resourceGroup']]   likewise, one item deep

         The last three all AGREED with a count of comma-items, so counting
         items was not the invariant either. What is checked now is the shape
         itself: the initialiser must be a bracketed list, and every item in it
         must be a plain quoted literal with nothing else attached.

         An EMPTY array is not an unreadable shape: it is a declaration this
         check can read, saying no groupings. What that means for the running
         pane is a separate question and the message below does not answer it. */
      const init = decl[1].trim();
      const snip = (s) => JSON.stringify(s.length > 90 ? `${s.slice(0, 90)}…` : s);
      const unsupported = (what) =>
        `${rel} declares VIEW_ORDER as ${snip(init)}, and this check cannot read that as ` +
        `a plain array of quoted grouping names: ${what}. It reads a bracketed list of ` +
        'single- or double-quoted literals and nothing else, so it refuses rather than ' +
        'guess at the rest. Teach it the new shape; do not assume the pane lost its ' +
        'switch, and do not touch EXPECTED_PAIRS.spend on the strength of this.';
      const bracketed = init.match(/^\[([\s\S]*)\]$/);
      if (!bracketed) {
        return unsupported('the initialiser does not both open with "[" and end with "]"');
      }
      const body = bracketed[1].trim();
      const items = body === '' ? [] : body.split(',').map((s) => s.trim());
      /* A trailing comma is house style here and leaves one empty last item.
         An empty item anywhere else is a hole, and falls to the message. */
      if (items.length > 1 && items[items.length - 1] === '') items.pop();
      const QUOTED = /^(?:'[^'"\\\n]*'|"[^'"\\\n]*")$/;
      const badAt = items.findIndex((s) => !QUOTED.test(s));
      if (badAt !== -1) {
        return unsupported(`item ${badAt + 1} of ${items.length}, ${snip(items[badAt])}, ` +
          'is not a quoted string literal on its own');
      }
      const order = items.map((s) => s.slice(1, -1));
      if (order.length < 2) {
        /* No causal claim. The earlier wording ended "a state the pane can no
           longer draw for any fixture", which is a statement about the RUNNING
           module, and this check has read a declaration. Under the push
           payload above that sentence was false, and it named
           EXPECTED_PAIRS.spend as the thing to change. */
        return `the one VIEW_ORDER declaration this check can read in ${rel} initialises it ` +
          `to ${JSON.stringify(order)}, and viewCard draws the Group-the-bill-by switch only ` +
          'when two or more groupings arrive with rows. This check reads that declaration ' +
          'and does not execute the module, so it reports the text and stops: if that is ' +
          'the whole of the order then no fixture can produce the pair EXPECTED_PAIRS.spend ' +
          'asks for, and if something else fills it then teach this check to see that.';
      }
      const has = (k) => Array.isArray(COSTS.views[k]?.rows) && COSTS.views[k].rows.length > 0;
      const supplied = order.filter(has);
      if (supplied.length >= 2) return null;
      const missing = order.filter((k) => !has(k));
      /* The whole point of reading VIEW_ORDER at run time is that the rule can
         change, so the note about "service" has to be conditional on the rule
         just read. Printed unconditionally it contradicted the sentence above
         it the moment the pane put "service" INTO the order. The clause that
         followed — "and draws it as a table instead" — was asserted about a
         function this check never opens, and printed over a serviceCard()
         returning null. What is left is what the order above shows. */
      const serviceNote = order.includes('service') ? '' :
        ' Note that "service" does NOT count: it is absent from the order just read, ' +
        `because ${rel} excludes it from the switch on purpose.`;
      return `the COSTS fixture supplies ${supplied.length} of the groupings the pane ` +
        `switches between. ${rel} reads ${JSON.stringify(order)} and viewCard draws the ` +
        'Group-the-bill-by switch only when two or more of them arrive with rows; this ' +
        `fixture is missing ${missing.map((k) => `"${k}"`).join(', ')}. Add rows for ` +
        `${missing.map((k) => `"${k}"`).join(', ')} rather than lowering ` +
        'EXPECTED_PAIRS.spend — the pair on that switch is where this pane\'s floor in ' +
        'this file comes from, and a floor of 0 would let the switch vanish unnoticed.' +
        `${serviceNote}`;
    }
  }
];

{
  const paneKeys = new Set(PAGES.map((p) => p.key));
  /* The hints are validated here rather than at their own table because one of
     them cites PREFLIGHT by name. A hint that claims a pre-flight this file no
     longer runs would rule out a cause nobody checked — and the run that
     exposed it, a PREFLIGHT emptied to [], left the hint saying the fixture had
     been tested when the missing rows were the whole failure. This couples the
     two tables on the literal name, which is as far as a check can reach into
     prose: a hint that claimed a pre-flight in other words would still pass. */
  for (const key of Object.keys(FLOOR_HINTS)) {
    if (!EXPECTED_PAIRS[key]) {
      console.error(`\nFLOOR_HINTS explains a missed floor for "${key}" and EXPECTED_PAIRS ` +
        'does not set one, so the hint can never print. Delete it or set the floor.\n');
      process.exit(1);
    }
    if (FLOOR_HINTS[key].includes('PREFLIGHT') && !PREFLIGHT.some((e) => e.pane === key)) {
      console.error(`\nFLOOR_HINTS for "${key}" tells the reader PREFLIGHT already tested ` +
        'the fixture, and PREFLIGHT has no entry for that pane, so the hint rules out a ' +
        'cause nothing checked. Restore the pre-flight or stop citing it.\n');
      process.exit(1);
    }
  }
  const problems = [];
  for (const entry of PREFLIGHT) {
    if (!paneKeys.has(entry.pane)) {
      problems.push(`PREFLIGHT names pane "${entry.pane}", which ${REGISTRY} does not ` +
        'declare, so the check it carries runs against nothing.');
      continue;
    }
    const problem = (() => {
      try {
        return entry.check();
      } catch (err) {
        /* A pre-flight that cannot read its input has to say so in the same
           register as everything else here, rather than as a stack trace from
           a PR about failure output that diagnoses itself. */
        return `this check could not read what it needs — ${err && err.message}`;
      }
    })();
    if (problem) problems.push(`${entry.pane}: ${problem}`);
  }
  if (problems.length) {
    /* Neutral about which side is at fault: the same block reports a fixture
       that cannot produce the state AND a declaration this check cannot read,
       and the second is not a fixture problem. */
    console.error('\nA pre-flight check stopped this run before Chrome started, so the cause ' +
      'is here rather than 300 lines below as a bare count of 0:\n');
    for (const p of problems) console.error(`  - ${p}\n`);
    process.exit(1);
  }
}

/* --------------------------------------------------------------- serving */

const server = http.createServer((req, res) => {
  const url = new URL(req.url, 'http://127.0.0.1');
  if (url.pathname.startsWith('/api/')) {
    let raw = '';
    req.on('data', (chunk) => { raw += chunk; });
    req.on('end', () => {
      let body = null;
      try { body = raw ? JSON.parse(raw) : null; } catch { /* not a JSON body */ }
      res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
      res.end(JSON.stringify(stub(url.pathname, body, url.searchParams)));
    });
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
    'C:/Program Files/Google/Chrome/Application/chrome.exe',
    'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'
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

/* ------------------------------------------------------------- the probe */

/* Everything below runs inside the page, against the result view, with no
   pointer anywhere near it. */
const probeFor = (markers) => `(() => {
  const clean = (node) => (node && node.textContent || '').replace(/\\s+/g, ' ').trim();
  const content = document.getElementById('content');
  const de = document.documentElement;

  /* ---------------------------------------------- what the page loaded */

  /* Every style rule with at least one declaration, out of the sheets this
     page actually loaded. A rule with an empty block paints nothing, so it
     cannot be what makes a class load-bearing.

     Media conditions are deliberately NOT evaluated — see WHAT THIS DOES NOT
     COVER. Selectors are, which is the half that matters: a rule that only
     applies on :hover matches nothing while the pointer is elsewhere, and
     that is the mutation #71's reviewer demonstrated. */
  const rules = [];
  const walkRules = (list) => {
    for (const rule of list) {
      if (rule.type === CSSRule.STYLE_RULE) {
        if (rule.style && rule.style.length) rules.push(rule.selectorText || '');
      } else if (rule.cssRules) {
        walkRules(rule.cssRules);
      }
    }
  };
  let sheetsRead = 0;
  for (const sheet of document.styleSheets) {
    let list;
    try { list = sheet.cssRules; } catch (e) { continue; }
    sheetsRead += 1;
    walkRules(list);
  }

  /* :not(...) is removed before a selector is read for a class, because a
     class named inside it is a class the rule refuses to paint. :is(), :where()
     and :has() are left alone: a class named inside those IS painted by the
     rule. */
  const withoutNot = (sel) => {
    let out = '';
    for (let i = 0; i < sel.length; i++) {
      if (sel.startsWith(':not(', i)) {
        let depth = 0;
        let j = i + 4;
        for (; j < sel.length; j++) {
          if (sel[j] === '(') depth += 1;
          else if (sel[j] === ')') { depth -= 1; if (depth === 0) break; }
        }
        i = j;
        continue;
      }
      out += sel[i];
    }
    return out;
  };

  /* A selector list split into its clauses: on a comma only at depth zero,
     outside any (...) or string, the same depth walk as withoutNot() above.
     Brackets need no count of their own: selectorText is Chrome's
     serialisation, which quotes every attribute value, so a comma or a paren
     inside [...] is inside a string. A split on every comma cut
     body:is([data-page="releases"], [data-page="users"]) :is(.badge-crit, …)
     in ops.css into pieces Chrome refuses, and cut .a:not(.b, .c) into a
     .c) that reads as painting .c (Stadiora/Aria#10675). */
  const splitList = (list) => {
    const out = [];
    let depth = 0;
    let quote = '';
    let start = 0;
    for (let i = 0; i < list.length; i++) {
      const ch = list[i];
      if (quote) { if (ch === quote) quote = ''; continue; }
      if (ch === '"' || ch === "'") quote = ch;
      else if (ch === '(') depth += 1;
      else if (ch === ')') depth -= 1;
      else if (ch === ',' && depth === 0) { out.push(list.slice(start, i)); start = i + 1; }
    }
    out.push(list.slice(start));
    return out;
  };

  const unevaluable = [];

  /* Class tokens a clause NAMES, with the places a dot is not a class
     removed first: an attribute value can hold one ([href=".pdf"]), a string
     literal can hold one, and :not() holds classes the rule refuses to
     paint. :is(), :where() and :has() are left in, because a class named
     inside those IS painted by the rule. */
  const classTokens = (clause) => {
    const bare = withoutNot(clause)
      .replace(/\\[[^\\]]*\\]/g, '')
      .replace(/"[^"]*"|'[^']*'/g, '');
    const out = [];
    for (const [, cls] of bare.matchAll(/\\.(-?[_a-zA-Z][_a-zA-Z0-9-]*)/g)) out.push(cls);
    return out;
  };

  /* class -> the clauses from loaded sheets that name it. Built once per page
     so the judgement below can be asked per SITE without rescanning every
     selector for every element. */
  const byClass = new Map();
  for (const selectorText of rules) {
    for (const one of splitList(selectorText)) {
      for (const cls of new Set(classTokens(one))) {
        if (!byClass.has(cls)) byClass.set(cls, []);
        byClass.get(cls).push(one.trim());
      }
    }
  }

  /* Does a rule from a loaded sheet reach THIS element's class HERE?

     Asked at the class's own sites rather than at the page: a clause paints a
     class at an element when it matches that element, or matches something
     inside it — the ancestor case, where .tbl tbody tr.is-selected > th
     paints the row's cells rather than the row. A class no clause can reach
     at any of its sites is #10456.

     The one loosening: a clause with a sibling combinator paints an element
     that is neither the carrier nor inside it, so for those the question falls
     back to the page. They are named in NOT COVERED. */
  const paintsAt = (el, cls) => {
    const clauses = byClass.get(cls);
    if (!clauses) return false;
    for (const clause of clauses) {
      /* A pseudo-element is dropped for the matching question: a ::before on
         a class is paint by that class. */
      const probe = clause.replace(/::[a-zA-Z-]+(\\([^)]*\\))?/g, '').trim();
      if (!probe) continue;
      try {
        if (el.matches(probe)) return true;
        if (el.querySelector(probe)) return true;
        if (/[~+]/.test(probe) && document.querySelector(probe)) return true;
      } catch (e) {
        unevaluable.push(clause);
        return true;
      }
    }
    return false;
  };

  /* ------------------------------------------- judgement 1: class paint */

  /* Judged at the SITES a class lands on rather than against the page as a
     whole: the question is whether a rule from a loaded sheet can reach THIS
     class where the pane put it, not whether the rule matched something
     somewhere. A class counts as painted once any one of its sites is
     reached, INCLUDING a site the rule hides — a rule that sets display:none
     is a rule doing something, and the App releases legend is reached only at
     the keys whose share it takes away. What no site can reach is #10456.

     An explicitly hidden result slot is still a site for result-state
     styling. Otherwise require a box, so a stylesheet-hidden site or an
     empty error container styled :not(:empty) does not create an orphan. */
  const seenClasses = new Map();
  let classSites = 0;
  let reportableSites = 0;
  for (const el of content.querySelectorAll('*')) {
    const list = el.classList;
    if (!list || !list.length) continue;
    const box = el.getBoundingClientRect();
    const reportable = (box.width > 0 && box.height > 0)
      || el.hasAttribute('hidden') || el.style?.display === 'none';
    for (const cls of list) {
      classSites += 1;
      if (reportable) reportableSites += 1;
      let rec = seenClasses.get(cls);
      if (!rec) {
        rec = { cls, painted: false, reportable: false, where: null, text: null };
        seenClasses.set(cls, rec);
      }
      if (!rec.painted) rec.painted = paintsAt(el, cls);
      if (reportable && !rec.reportable) {
        rec.reportable = true;
        rec.where = el.tagName.toLowerCase() + (el.id ? '#' + el.id : '');
        rec.text = clean(el).slice(0, 48);
      }
    }
  }
  const unpainted = [...seenClasses.values()].filter((c) => !c.painted && c.reportable);

  /* ------------------------------------- judgement 2: state pair paint */

  const STATES = ['aria-current', 'aria-selected', 'aria-pressed', 'aria-checked', 'aria-expanded'];
  const positive = (v) => v !== null && v !== '' && v !== 'false' && v !== 'undefined';

  /* The properties a person can see. Geometry is NOT among them: two rows of
     a table hold different text, so a width or a height difference would be a
     difference this comparison must not accept as the state being painted. */
  const PAINT = [
    'background-color', 'background-image', 'background-position', 'background-size',
    'border-top-color', 'border-right-color', 'border-bottom-color', 'border-left-color',
    'border-top-style', 'border-right-style', 'border-bottom-style', 'border-left-style',
    'border-top-width', 'border-right-width', 'border-bottom-width', 'border-left-width',
    'border-top-left-radius', 'border-top-right-radius',
    'border-bottom-left-radius', 'border-bottom-right-radius',
    'box-shadow', 'outline-color', 'outline-style', 'outline-width', 'outline-offset',
    'color', 'font-weight', 'font-style', 'font-size', 'font-family',
    'text-decoration-line', 'text-decoration-color', 'text-transform',
    'opacity', 'filter', 'transform', 'visibility', 'display'
  ];
  const PSEUDO = [
    'content', 'background-color', 'background-image', 'box-shadow',
    'border-left-color', 'border-left-width', 'border-left-style',
    'width', 'height', 'color', 'opacity', 'display', 'transform'
  ];

  /* Keyed by the path from the compared root — child index and tag — rather
     than by a flat walk index, so one element appended inside a row does not
     shift every element after it and turn one real difference into fifty
     imaginary ones. */
  const fingerprint = (root) => {
    const out = new Map();
    const walk = (el, key) => {
      const cs = getComputedStyle(el);
      const box = el.getBoundingClientRect();
      const before = getComputedStyle(el, '::before');
      const after = getComputedStyle(el, '::after');
      out.set(key, {
        tag: el.tagName.toLowerCase(),
        style: PAINT.map((p) => p + ':' + cs.getPropertyValue(p)).join(';'),
        before: PSEUDO.map((p) => p + ':' + before.getPropertyValue(p)).join(';'),
        after: PSEUDO.map((p) => p + ':' + after.getPropertyValue(p)).join(';'),
        /* Whether this element puts anything on screen at all, which is what
           decides whether an element present in one state and absent from the
           other is an affordance or a hidden hook. */
        ink: box.width > 0 && box.height > 0 && cs.visibility !== 'hidden' &&
          Number(cs.opacity) > 0,
        text: clean(el).slice(0, 40)
      });
      let i = 0;
      for (const child of el.children) {
        walk(child, key + '/' + i + ':' + child.tagName.toLowerCase());
        i += 1;
      }
    };
    walk(root, ':' + root.tagName.toLowerCase());
    return out;
  };

  /* A peer is the same shape drawn WITHOUT the state, looked for in two
     places, in this order:

       1. a sibling of the same tag that does not carry the state — two rows of
          one table, two tabs of one strip;
       2. failing that, the same shape one level out: an element of the same
          tag whose parent has the same tag and the same class attribute, and
          whose own classes are a subset of the marked element's and share at
          least one of them, or where neither carries a class at all — the
          marked one carries whatever the state added and nothing else
          differs.

     Rule 2 exists because #10456's own affordance needs it. The picked match's
     BUTTON is the only child of its cell, so rule 1 finds no sibling at all and
     the pressed button would be reported unjudgeable while the other row's
     identical button sits six nodes away. The shared-class test is what keeps
     rule 2 from comparing a CLASSED pressed button against an unrelated
     button sharing a tag; a class-less one still pairs with any class-less
     button under a same-shaped parent, as the rule-2 bullet above says. A
     subset test alone did not: the empty set is a subset of
     every set, so a class-less row of another table passed as the peer of a
     selected row and compared clean (Stadiora/Aria#10675). */
  const classSet = (node) =>
    new Set((node.getAttribute('class') || '').split(/\\s+/).filter(Boolean));
  const subsetOf = (small, big) => {
    for (const c of small) if (!big.has(c)) return false;
    return true;
  };
  const shapeOf = (cand, mine) =>
    subsetOf(cand, mine) && (cand.size > 0 || mine.size === 0);

  const peerFor = (el, attr) => {
    const parent = el.parentElement;
    if (!parent) return null;
    for (const sib of parent.children) {
      if (sib === el) continue;
      if (sib.tagName !== el.tagName) continue;
      if (positive(sib.getAttribute(attr))) continue;
      return { node: sib, rule: 'a sibling' };
    }
    const mine = classSet(el);
    const parentTag = parent.tagName;
    const parentClass = parent.getAttribute('class') || '';
    for (const cand of content.querySelectorAll(el.tagName.toLowerCase())) {
      if (cand === el) continue;
      if (positive(cand.getAttribute(attr))) continue;
      const cp = cand.parentElement;
      if (!cp || cp.tagName !== parentTag) continue;
      if ((cp.getAttribute('class') || '') !== parentClass) continue;
      if (!shapeOf(classSet(cand), mine)) continue;
      return { node: cand, rule: 'the same shape in another ' + parentTag.toLowerCase() };
    }
    return null;
  };

  const pairs = [];
  /* Every state attribute the result view declares at ALL, positive or not,
     counted by value. Judgement 2 only keeps the positive ones, so a pane that
     has stopped drawing a control entirely and a pane that draws it with every
     state false both arrive at the floor check as a bare zero. This census is
     what tells those two apart in the failure message.

     Scoped to #content, which is the pane's own output. That scope is load
     bearing and rests on a mount point rather than on the pane: the shell's
     App-scope bar carries an aria-pressed on every button
     (ops/assets/shell-pane-v2.js:413-421) and stays out of these counts only
     because it is appended to main (:1114) while this walks #content. A
     remodel that moved the bar inside #content would inflate the users
     aria-pressed count that FLOOR_HINTS.users tells a reader to compare
     against LOOKUP. */
  const stateCensus = {};
  for (const el of content.querySelectorAll('*')) {
    for (const attr of STATES) {
      const value = el.getAttribute(attr);
      if (value === null) continue;
      const key = attr + '="' + value + '"';
      stateCensus[key] = (stateCensus[key] || 0) + 1;
    }
  }
  for (const el of content.querySelectorAll('*')) {
    for (const attr of STATES) {
      const value = el.getAttribute(attr);
      if (!positive(value)) continue;
      const found = peerFor(el, attr);
      const describe = (node) => node.tagName.toLowerCase() +
        (node.getAttribute('class') ? '.' + node.getAttribute('class').split(/\\s+/).join('.') : '');
      if (!found) {
        pairs.push({ attr, value, marked: describe(el), peer: null, differences: [], judged: false,
          text: clean(el).slice(0, 60) });
        continue;
      }
      const peer = found.node;
      const a = fingerprint(el);
      const b = fingerprint(peer);
      const differences = [];
      let compared = 0;
      for (const [key, rec] of a) {
        const other = b.get(key);
        if (!other || other.tag !== rec.tag) {
          if (rec.ink) differences.push('the marked one draws ' + (rec.text ? JSON.stringify(rec.text) : key) + ', which the unmarked one has no counterpart for');
          continue;
        }
        compared += 1;
        if (rec.style !== other.style) {
          const mine = rec.style.split(';');
          const theirs = other.style.split(';');
          const first = mine.find((p, i) => p !== theirs[i]);
          differences.push(key + ' ' + first + ' against ' + theirs[mine.indexOf(first)]);
        }
        if (rec.before !== other.before) differences.push(key + ' ::before differs');
        if (rec.after !== other.after) differences.push(key + ' ::after differs');
      }
      for (const [key, rec] of b) {
        if (!a.has(key) && rec.ink) {
          differences.push('the unmarked one draws ' + (rec.text ? JSON.stringify(rec.text) : key) +
            ', which the marked one has no counterpart for');
        }
      }
      pairs.push({ attr, value, marked: describe(el), peer: describe(peer), peerRule: found.rule,
        compared, differences: differences.slice(0, 6), count: differences.length, judged: true,
        text: clean(el).slice(0, 60) });
    }
  }

  const contentText = content ? clean(content) : '';

  /* A marker in the DOM is not a marker on screen.

     Setting display:none on the wrapper a pane hands to region.show() leaves
     every marker in textContent and every node in querySelectorAll('*'), so
     both result gates passed over a blank content area and the pane counted
     as judged: a result view nothing paints, which is the defect class this
     whole file exists to catch, occurring in its own entry gate. Judgement 1
     could not catch it either, since it reports a class only where the class
     lands on something with a box, and judgement 2's floor for that pane is 0.

     So a marker counts only when something that CARRIES it is on screen. The
     carrier is looked for innermost-first: #content contains the text of a
     display:none child and has a box of its own, so asking whether any
     element containing the marker is visible answers yes for every marker on
     the page. An element is a carrier when it holds the marker and no child
     of it does, which also covers a marker split across two siblings — their
     parent is then the innermost carrier.

     Innermost is not the only occurrence, which round 12 demonstrated by
     appending a hidden copy of the version number inside the span that
     renders it: the span stopped being a carrier because a child now held
     the marker too, the hidden copy was measured in its place, and a pane
     whose result was untouched on the screenshot failed. Round 12 answered
     that with "unless the element's own text holds the marker", round 14
     widened own text from one text node to a run of adjacent ones, and round
     16 broke both by splitting the version number across two ORDINARY inline
     spans beside the hidden duplicate: no run of direct text nodes held it,
     so the visible parent was discarded for the hidden copy once more.

     All three are one mistake — choosing which element to measure by reading
     text the browser may not be drawing. A child takes the carrier role from
     its parent only when the child DRAWS the marker, so that question is now
     asked with drawnText(), the same walk that decides the verdict. A hidden
     duplicate draws nothing, so it never displaces its parent, and the "own
     text" escape hatch and both of its widenings are deleted rather than
     patched a third time.

     One predicate now, asked of the carrier's own subtree: the text a reader
     could actually read out of it. Five stood here — a box, checkVisibility(),
     reachability, content-visibility:hidden by name, and painted text — and
     three consecutive rounds found a state that satisfied the first four and
     painted nothing, because all four were asked about the ELEMENT while the
     text they stood in for lives in the nodes under it. Round 14 hid both
     halves of a split version number: box fine, checkVisibility() true, on
     screen, blank card. Round 15 wrapped a half parked at left:-99999px in a
     0x0 overflow:visible span, which has no box to fail. Round 16 made the
     carrier's box reachable through an unrelated EMPTY descendant while the
     text itself sat off the document, and the card read "2." alone.

     So the element-level proxies are gone and the walk below answers all of
     it against the rects of the text itself. opacity is still NOT asked
     about, because a pane mid-transition would read as hidden and this gate
     decides whether the run happens at all. */
  const carriers = (m) => {
    const out = [];
    for (const el of content.querySelectorAll('*')) {
      if (clean(el).indexOf(m) === -1) continue;
      let deeper = false;
      for (const kid of el.children) {
        if (shows(kid, m)) { deeper = true; break; }
      }
      if (!deeper) out.push(el);
    }
    return out;
  };
  /* Size, renderedness, and PLACE. The first version of this asked the first
     two and passed a result moved to left:-99999px, to translateX(-3000px),
     or fixed at 2000px on a 1280px viewport — three boxes of the right size,
     rendered, and nowhere a person could look. scale(0) was caught, so it saw
     extent and not position, which is the narrower half of the same question.

     The reachable area, not the viewport: this sweep never scrolls, and every
     one of these panes is taller than the window, so a marker below the fold
     is on the page and failing it would be a false red. documentElement's
     scroll box is what a reader can reach by scrolling; a box that does not
     intersect it is not reachable by scrolling either.

     The two have to be in the same coordinate system to be compared, and for
     three rounds they were not. getBoundingClientRect is the VIEWPORT's, the
     scroll box is the DOCUMENT's, and the sweep never scrolling is the only
     reason that ever agreed. Round 14 scrolled one pane to its end before the
     probe ran and an ordinary link in normal flow, on screen at scroll 0,
     reported top -370 against a 1695px document and failed: the reachable
     area is exactly what a reader reaches BY scrolling, so measuring it from
     wherever the page happens to be scrolled to is the one thing it cannot
     do. A pane that restores a scroll position, focuses a result, or jumps to
     a hash gets there without the probe scrolling at all.

     So the scroll offset is added back before the comparison, at call time
     rather than captured, since anything on the page may scroll between two
     carriers. The viewport question below keeps the raw rect, because that
     one really is asked in viewport space. */
  const root = document.documentElement;
  const reachW = Math.max(root.clientWidth, root.scrollWidth);
  const reachH = Math.max(root.clientHeight, root.scrollHeight);
  const inReach = (b) => {
    const left = b.left + (window.scrollX || window.pageXOffset || 0);
    const top = b.top + (window.scrollY || window.pageYOffset || 0);
    return b.width > 0 && b.height > 0
      && left + b.width > 0 && top + b.height > 0 && left < reachW && top < reachH;
  };
  /* Scrolling is what makes the reachable area the right question, so an
     element scrolling has to be part of asking it. A fixed box does not move
     when the page scrolls, and its rect is the viewport's, so a drawer left
     closed at top:1400px on a 900px window inside a 1695px document reads as
     reachable, is never on screen at any scroll offset, and passed this gate
     until round 13 measured it. The product's own closed-panel idiom is
     exactly that shape: ops.css's .drawer, .toast-host and .scrim and
     pane-settings-v2.css's .modal are all position:fixed.

     So a carrier with a fixed ancestor is asked the viewport question and
     everything else is asked the scroll-box one. position is read off the
     chain rather than the element because the fixed thing is usually the
     panel, not the value inside it. */
  const inView = (b) => b.width > 0 && b.height > 0
    && b.right > 0 && b.bottom > 0 && b.left < root.clientWidth
    && b.top < root.clientHeight;
  const viewportAnchored = (el) => {
    for (let n = el; n && n !== root; n = n.parentElement) {
      if (getComputedStyle(n).position === 'fixed') return true;
    }
    return false;
  };
  /* WHAT A CARRIER PAINTS, asked of the text and not of the element.

     Three rounds of this were asked about the element: does it have a box, is
     it reachable, does checkVisibility() like it, and then separately, does
     its text still contain the marker. Each round found a state where those
     answers came from different nodes. Round 14 gave both halves of a split
     version number visibility:hidden — their parent is then the carrier, with
     a 39.98x20.25 box, visibility:visible, checkVisibility() true and both
     halves painted by nobody; measured, exit 0, ten panes judged, blank card.
     Round 16 left the text itself off the document and put an ordinary empty
     span inside the carrier: the carrier's box was reachable because of the
     span, and the text that made it a carrier was nowhere; measured, exit 0
     and a card reading "2." only.

     So there is one question and it is asked per CHARACTER: is this character
     being drawn, and does its own rect land somewhere a reader can reach. A
     Range gives exactly the boxes the browser laid that text out in, which is
     why the evidence can no longer come from a different place than the text
     does — round 17 showed that a text node is as many places as it has line
     boxes, and that asking the node accepted a marker on an unreachable line
     for the sake of a reachable one fifty lines above it. What a reader could
     read is what is kept; every other character is left out, exactly as text
     under a display:none element always has been.

     Joined with nothing between, because two runs separated by an inline
     boundary are one run on screen, and because this clause exists to catch
     text that is not drawn AT ALL rather than to adjudicate spacing. The cost
     is stated in the docblock: a marker split across two flex items is joined
     here and passes, and so, in the same lenient direction, does one whose
     halves are separated by text a reader cannot see. Leaving that text out
     is the same choice this file has always made about a display:none
     sibling, which occupies no space, and it is what keeps an sr-only span
     inside a value from being a false red.

     A Range is the right instrument twice over. display:contents removes the
     box and keeps the text — measured on this dashboard, a span carrying
     "2.9.1" under display:contents reports a 0x0 rect AND checkVisibility()
     false while its text is laid out at (1198, 894) 39.97x16 and is legible
     on the screenshot — and a zero-area overflow:visible wrapper, round 15's
     payload, has no box to fail either. Neither one hides its TEXT's rects.

     What still stops the walk, and why each is read where it is read:
     display:none and content-visibility:hidden are read per element and end
     the descent, because nothing under them is laid out — and a
     content-visibility:hidden subtree keeps reporting the rects it had when
     it was visible, measured, the same [1198, 894, 40, 16], so the property
     has to be asked for by name rather than measured. visibility is read per
     element and silences only that element's OWN text, because it inherits
     but any descendant may set it back to visible; round 15 found the version
     that dropped such a descendant, a false red. content-visibility:auto is
     asked through checkVisibility(), and only of an element that HAS a box,
     because checkVisibility() reports false for a display:contents element
     and round 10 shipped that false red.

     Lower-cased and whitespace-collapsed so a text-transform is not a false
     red. Memoized, because carriers() calls it once per child per candidate
     per marker. */
  const flat = (s) => String(s).replace(/\\s+/g, ' ').trim().toLowerCase();
  /* A TEXT NODE IS NOT A PLACE. It is as many places as it has line boxes,
     and round 17 is the third round in a row to find the verdict and the text
     coming from different ones. Round 16 moved the question from the element
     to the node; a node holding 400 words of filler and then a version number
     wraps into 51 lines, and asking whether ANY of those rects reaches
     accepts the node for the sake of line 1 while the marker sits on line 50
     at y=1001 in a 900px window, reachable at no scroll offset. Measured:
     exit 0, ten panes judged, the card blank on the screenshot in both
     themes. Moving the same characters into their own text node — identical
     pixels — made it exit 1, which is the whole proof that the granularity
     was the defect and nothing else was.

     So reachability is decided per CHARACTER, and a character a reader could
     not read is left out of the string — the same thing this file has always
     done with text under a display:none element, now at the granularity the
     evidence actually has. Keeping it in and matching around it was the other
     candidate and it is worse: it would make a value whose halves straddle an
     sr-only or display:none span, which the page renders as one run of text,
     a false red. Dropping is lenient in the direction this clause already
     chose — it exists to catch text drawn NOWHERE — and manufacturing a
     marker through it would need an unreachable middle between two reachable
     ends, which a contiguous scroll band cannot produce.

     Whitespace is neutral rather than judged, since a space has no glyph to
     find and a line break's rect is degenerate; a marker's own non-space
     characters decide it.

     Every node is measured this way, including one laid out on a single
     line. A shortcut that let a single-rect node answer for all of its
     characters shipped until round 18, which showed why it cannot: inReach
     and inView ask whether a rect INTERSECTS the allowed area, so a line
     that starts on screen and runs past the viewport's right edge, or starts
     left of the document, passed characters that lie wholly outside it.
     The answer is cached per text node, so the page's text is measured once
     however many carriers are asked about it. Keying
     on the node alone is safe because the predicate is a function of the
     node's PARENT — walk() derives reaches from the element it is iterating,
     never from the carrier the walk started at — so one node is never asked
     two different questions, however many carriers walk over it. */
  const charCache = new Map();
  const charReach = (n, reaches) => {
    if (charCache.has(n)) return charCache.get(n);
    const value = String(n.nodeValue);
    const range = document.createRange();
    range.selectNodeContents(n);
    const rects = [].slice.call(range.getClientRects());
    let out;
    if (!rects.length) out = null;
    else {
      out = new Array(value.length);
      for (let i = 0; i < value.length; i += 1) {
        if (/\\s/.test(value[i])) { out[i] = null; continue; }
        range.setStart(n, i);
        range.setEnd(n, i + 1);
        out[i] = [].slice.call(range.getClientRects()).some(reaches);
      }
    }
    charCache.set(n, out);
    return out;
  };
  const drawnCache = new Map();
  const drawnText = (el) => {
    if (drawnCache.has(el)) return drawnCache.get(el);
    let out = '';
    const add = (value, verdict) => {
      for (let i = 0; i < value.length; i += 1) {
        const v = Array.isArray(verdict) ? verdict[i] : verdict;
        if (v === false) continue;
        out += value[i];
      }
    };
    const walk = (node, dead) => {
      const cs = getComputedStyle(node);
      const box = node.getBoundingClientRect();
      const boxed = box.width > 0 || box.height > 0;
      const gone = dead || cs.display === 'none' || cs.contentVisibility === 'hidden'
        || (boxed && typeof node.checkVisibility === 'function'
          && !node.checkVisibility({ contentVisibilityAuto: true }));
      const draws = !gone && cs.visibility !== 'hidden' && cs.visibility !== 'collapse';
      const reaches = viewportAnchored(node) ? inView : inReach;
      for (const n of node.childNodes) {
        if (n.nodeType === 3) {
          add(String(n.nodeValue), draws ? charReach(n, reaches) : false);
          continue;
        }
        if (n.nodeType === 1) walk(n, gone);
      }
    };
    /* content-visibility:hidden ABOVE the carrier, which the walk cannot see
       from inside and a Range cannot see at all: a skipped subtree keeps
       reporting the rects it had when it was visible, so every text node in
       it measures as placed. Round 10's DCONTCV payload is exactly that —
       display:contents on the carrier, content-visibility:hidden on its row —
       and it went green under the first version of this walk, caught by this
       file's own battery rather than by a reviewer. The property does not
       inherit, so it is looked for by name up the chain; visibility does
       inherit, so the computed value read per element already carries it.
       A skipped content-visibility:auto ancestor is asked through
       checkVisibility(), of the carrier and only when the carrier has a box,
       since that call reports false for a display:contents element. */
    let dead = false;
    for (let n = el; n && n !== document.documentElement; n = n.parentElement) {
      if (getComputedStyle(n).contentVisibility === 'hidden') { dead = true; break; }
    }
    const ownBox = el.getBoundingClientRect();
    if ((ownBox.width > 0 || ownBox.height > 0) && typeof el.checkVisibility === 'function'
      && !el.checkVisibility({ contentVisibilityAuto: true })) dead = true;
    walk(el, dead);
    const text = flat(out);
    drawnCache.set(el, text);
    return text;
  };
  const shows = (el, marker) => drawnText(el).indexOf(flat(marker)) !== -1;
  const markers = ${JSON.stringify(markers)};
  const absent = markers.filter((m) => contentText.indexOf(m) === -1);
  const hiddenMarkers = markers.filter((m) => contentText.indexOf(m) !== -1
    && !carriers(m).some((el) => shows(el, m)));
  const title = document.querySelector('.page-title');
  /* Two spellings. The pane header aria.js:253 builds writes the question into
     .page-sub, which is what all ten pages render. .page-question is
     shell.js:291's spelling, and no ops page loads shell.js any more — it is
     kept in this selector so the probe does not depend on that staying true,
     at a cost of one clause. */
  const sub = document.querySelector('.page-sub, .page-question');

  return JSON.stringify({
    pane: document.body.getAttribute('data-pane') || document.body.getAttribute('data-page'),
    theme: de.getAttribute('data-theme'),
    gate: document.body.className,
    title: clean(title),
    sub: clean(sub),
    contentElements: content ? content.querySelectorAll('*').length : -1,
    contentText: contentText.slice(0, 4000),
    missing: absent,
    hiddenMarkers,
    sheetsRead,
    ruleCount: rules.length,
    classSites: reportableSites,
    sitesEvaluated: classSites,
    classesSeen: seenClasses.size,
    unpainted,
    unevaluable: [...new Set(unevaluable)],
    pairs,
    stateCensus,
    /* Nothing should be hovered: every driven step activates a control through
       .click() rather than a pointer, and a hover state left on the page would
       make a :hover-only rule look like paint. */
    hovered: document.querySelectorAll('#content :hover').length
  });
})()`;

/* ------------------------------------------------------------------- run */

const failures = [];
/* Panes the browser confirmed it had driven to a result view, by the page's
   own data-pane attribute and by the result markers, rather than by the list
   this file navigated with. */
const judged = new Set();
const exceptionsHit = new Set();
const stateExceptionsHit = new Set();
let resultViews = 0;
let pairsJudged = 0;
let classSites = 0;
const pairsByPane = {};
/* Per pane, every state attribute its result view declared and how many times,
   kept so a missed floor can say which of the two things went wrong. */
const censusByPane = {};

await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
const PORT = server.address().port;

const tempRoot = process.env.RUNNER_TEMP || process.env.TEMP || os.tmpdir();
const profile = fs.mkdtempSync(path.join(tempRoot, 'ops-result-view-'));

const browser = spawn(chromePath(), [
  '--headless=new', '--remote-debugging-port=0', `--user-data-dir=${profile}`,
  '--no-first-run', '--no-default-browser-check', '--no-sandbox',
  '--disable-gpu', '--disable-extensions', '--hide-scrollbars',
  '--force-device-scale-factor=1', '--force-prefers-reduced-motion', 'about:blank'
], { stdio: 'ignore' });

let cdp;
try {
  const cdpPort = await devtoolsPort(profile);
  const target = await devtools(cdpPort, '/json/new?about:blank', 'PUT');
  cdp = connect(target.webSocketDebuggerUrl);
  await cdp.ready;

  await cdp.send('Page.enable');
  await cdp.send('Runtime.enable');
  const waitForPage = await pageReadiness(cdp);
  await cdp.send('Emulation.setDeviceMetricsOverride', {
    width: WIDTH, height: HEIGHT, deviceScaleFactor: 1, mobile: false
  });

  const origin = `http://127.0.0.1:${PORT}`;
  await cdp.send('Page.addScriptToEvaluateOnNewDocument', {
    source:
      'try {' +
      "localStorage.setItem('ops-api-base', " + JSON.stringify(origin) + ');' +
      "sessionStorage.setItem('ops-refresh', JSON.stringify({ t: 'stub', s: 'adm_1' }));" +
      '} catch (e) {}'
  });

  for (const theme of THEMES) {
    await cdp.send('Emulation.setEmulatedMedia', {
      features: [{ name: 'prefers-color-scheme', value: theme }]
    });
    await cdp.send('Runtime.evaluate', {
      expression: "try { localStorage.setItem('ops-theme', " + JSON.stringify(theme) + '); } catch (e) {}'
    });

    for (const page of PAGES) {
      const where = `${page.key} (${page.file}), ${theme} theme`;

      cdp.reset();
      await cdp.send('Page.navigate', { url: origin + page.url });
      await cdp.once('Page.loadEventFired');
      await waitForPage();

      let drove = 'its own read';
      if (DRIVE[page.key]) {
        const ran = await cdp.send('Runtime.evaluate', {
          expression: DRIVE[page.key], awaitPromise: true, returnByValue: true
        });
        if (ran.exceptionDetails) {
          failures.push(`${where}: driving the pane to its result view threw — ` +
            JSON.stringify(ran.exceptionDetails).slice(0, 400));
          continue;
        }
        drove = String(ran.result.value);
      }

      const evaluated = await cdp.send('Runtime.evaluate', {
        expression: probeFor(RESULT_PROOF[page.key]), returnByValue: true
      });
      if (evaluated.exceptionDetails) {
        failures.push(`${where}: reading the result view threw — ` +
          JSON.stringify(evaluated.exceptionDetails).slice(0, 400));
        continue;
      }
      const seen = JSON.parse(evaluated.result.value);

      /* Everything from here to the judgements is evidence that what is about
         to be judged is this pane's result view. A landing state, a refusal
         card, a failure card and a 404 all have to end this page rather than
         pass it. */
      if (seen.theme !== theme) {
        failures.push(`${where}: the page applied the ${seen.theme} theme, so the ${theme} ` +
          'run never happened.');
        continue;
      }
      if (seen.pane !== page.key) {
        failures.push(`${where}: ${seen.pane
          ? `the page says it is pane "${seen.pane}", not "${page.key}"`
          : 'the page names no pane at all, so neither shell booted it'}.`);
        continue;
      }
      if (seen.gate !== 'is-ready') {
        failures.push(`${where}: the shell never reached its ready gate — body is ` +
          `"${seen.gate}". Nothing was drawn to judge.`);
        continue;
      }
      const expectedSub = LIVE_SUB[page.key] ? LIVE_SUB[page.key]() : page.question;
      if (seen.title !== page.label || seen.sub !== expectedSub) {
        failures.push(`${where}: the top bar reads ${JSON.stringify(seen.title)} / ` +
          `${JSON.stringify(seen.sub)}, and ${REGISTRY} declares ` +
          `${JSON.stringify(page.label)} / ${JSON.stringify(expectedSub)}.`);
        continue;
      }
      const refused = REFUSALS.find((r) => seen.contentText.includes(r));
      if (refused) {
        failures.push(`${where}: the shell drew "${refused}" instead of the pane.`);
        continue;
      }
      if (seen.contentElements < MIN_CONTENT_ELEMENTS) {
        failures.push(`${where}: #content holds ${seen.contentElements} elements, under the ` +
          `floor of ${MIN_CONTENT_ELEMENTS}. The pane did not draw.`);
        continue;
      }
      if (seen.missing.length) {
        failures.push(`${where}: the pane drew ${seen.contentElements} elements but not ` +
          `${seen.missing.map((m) => JSON.stringify(m)).join(' or ')}, which only its RESULT ` +
          `view draws. Driving it (${drove}) did not leave a result on screen — what is there ` +
          `starts ${JSON.stringify(seen.contentText.slice(0, 140))}.`);
        continue;
      }
      /* Separated from the branch above on purpose. "The pane drew N elements
         but not X" is false here: it drew X, and nothing on screen carries it.
         Saying so would be this file making the reader's diagnosis harder in
         exactly the way seven rounds of review have been about. */
      if (seen.hiddenMarkers.length) {
        failures.push(`${where}: the pane drew ` +
          `${seen.hiddenMarkers.map((m) => JSON.stringify(m)).join(' and ')} into #content ` +
          'and no occurrence of it survives character by character. Every occurrence was ' +
          'judged on its own, and every character in it by the rect of that character ' +
          'rather than of any node or element around it: to be kept, a character has to be ' +
          'laid out with a non-empty box, inside the area this page can be scrolled over ' +
          '(or, under a position:fixed ancestor, inside the viewport), and under no ' +
          'display:none, visibility:hidden or collapse, content-visibility:hidden or ' +
          'skipped content-visibility:auto element between it and the element holding the ' +
          'marker. Zero-area text, a position outside the document, a line that wraps off ' +
          'the page, and text silenced anywhere under the carrier all land here and this ' +
          'check does not tell them apart; opacity it never asked about. The ' +
          'result is in the DOM, nothing below it paints, and this run ' +
          'will not count the pane as reaching a result view.');
        continue;
      }
      if (seen.sheetsRead === 0 || seen.ruleCount === 0) {
        failures.push(`${where}: no stylesheet could be read from the page ` +
          `(${seen.sheetsRead} sheets, ${seen.ruleCount} rules), so every class on it would ` +
          'have looked painted by nothing and every class looks orphaned.');
        continue;
      }
      if (seen.hovered > 0) {
        failures.push(`${where}: ${seen.hovered} elements inside #content are hovered, so a ` +
          ':hover-only rule would read here as paint. Judgement is void.');
        continue;
      }

      judged.add(seen.pane);
      /* Counted here rather than where the probe's result is parsed, which is
         where round 13 found it: a page that never reached a result view was
         counted as a result view read, so a red run printed "over 20 result
         views" against sixteen. Every gate above ends the page, so a green run
         counts what it always counted. */
      resultViews += 1;
      classSites += seen.classSites;

      /* --------------------------------------- judgement 1: class paint */

      for (const orphan of seen.unpainted) {
        const known = KNOWN_UNPAINTED.find((k) => k.pane === page.key && k.cls === orphan.cls);
        if (known) {
          exceptionsHit.add(page.key + '.' + orphan.cls);
          continue;
        }
        failures.push(`${where}: the result view writes class "${orphan.cls}" on ` +
          `<${orphan.where}> (${JSON.stringify(orphan.text)}) and no rule in any stylesheet ` +
          'this page loads reaches it at any of the places the pane put it. That class ' +
          'paints nothing — which is Stadiora/Aria#10456 exactly.');
      }
      if (seen.unevaluable.length) {
        failures.push(`${where}: ${seen.unevaluable.length} selectors could not be evaluated ` +
          `against the page (${seen.unevaluable.slice(0, 3).map((s) => JSON.stringify(s)).join(', ')}), ` +
          'so the classes they name were counted as painted without being checked.');
      }

      /* ---------------------------------- judgement 2: state pair paint */

      const pairCount = seen.pairs.filter((p) => p.judged).length;
      /* The census must come from the pass that supplied the minimum, not from
         whichever theme ran last. They can differ: a pane that writes its
         states in one theme and not the other gives a floor of 0 from the
         silent theme and a census full of positive states from the loud one,
         and joining the two says the states were drawn and unjudgeable when
         they were judged, in the other theme. Reproduced at
         ops/assets/pane-users.js by keying the written value on
         data-theme. The theme is carried too, so the message can say which
         pass it is describing. */
      if (pairCount < (pairsByPane[page.key] ?? Infinity)) {
        pairsByPane[page.key] = pairCount;
        censusByPane[page.key] = { census: seen.stateCensus || {}, theme };
      }
      pairsJudged += pairCount;

      for (const pair of seen.pairs) {
        if (!pair.judged) {
          failures.push(`${where}: ${pair.marked} carries ${pair.attr}="${pair.value}" ` +
            `(${JSON.stringify(pair.text)}) and has no sibling of the same shape without it, ` +
            'so nothing on this page says what the unmarked state looks like and the state ' +
            'cannot be judged.');
          continue;
        }
        if (pair.count === 0) {
          const known = KNOWN_UNPAINTED_STATE.find((k) => k.pane === page.key &&
            k.attr === pair.attr && k.marked === pair.marked);
          if (known) {
            stateExceptionsHit.add(page.key + '|' + pair.attr + '|' + pair.marked);
            continue;
          }
          failures.push(`${where}: ${pair.marked} carries ${pair.attr}="${pair.value}" and is ` +
            `painted identically to ${pair.peer} across all ${pair.compared} compared nodes — ` +
            'same colours, same borders, same shadows, same weight, and no ink of its own. ' +
            'The state is announced to a screen reader and invisible on screen, which is ' +
            'Stadiora/Aria#10456.');
        }
      }

      console.log(`ok  ${page.url} (${theme}): drove ${drove}; ` +
        `${seen.contentElements} elements, ${seen.classesSeen} classes over ` +
        `${seen.classSites} sites, ${pairCount} state comparisons`);
    }
  }
} finally {
  if (cdp) cdp.close();
  browser.kill();
  server.close();
  try { fs.rmSync(profile, { recursive: true, force: true }); } catch { /* best effort */ }
}

/* ------------------------------------------------------------ the counts */

/* Every number below is derived from what ran, and every expectation is
   derived from the registry, the tables above, or both. A sweep that stopped
   visiting panes, or one whose exception list has rotted past the code it
   describes, fails here rather than printing a total nobody checked. */

for (const page of PAGES) {
  const due = EXPECTED_PAIRS[page.key];
  const had = pairsByPane[page.key];
  if (had === undefined) continue;
  if (had < due) {
    /* A bare count of 0 states the symptom and withholds everything needed to
       act on it. Three cases, not two: the pane declared no state attribute at
       all; it declared them but none was judgeable; or it judged SOME and is
       short of its floor.

       Every sentence below is about ATTRIBUTES, because attributes are what
       was counted. An absent aria-pressed does not establish an absent
       control: removing both ARIA writes from applySelection
       (applySelection in ops/assets/pane-users.js) leaves two match rows and two pick
       controls on the page, measured at 81.4 x 28.25 px, and an empty census.
       None of the three cases is attributed to a cause either — the third
       arrives from a narrowed fixture and from a pane regression alike — so
       each states what was on the page and the hint below says which number to
       compare it against. */
    const record = censusByPane[page.key] || { census: {}, theme: null };
    const census = record.census || {};
    const declared = Object.keys(census).sort();
    const inventory = declared.map((k) => `${k} ×${census[k]}`).join(', ');
    /* The count is a per-theme minimum, so the inventory has to come from the
       theme that produced it or it describes a different page. */
    const inTheme = record.theme ? ` in the ${record.theme} theme` : '';
    let saw;
    if (had > 0) {
      /* "Drawing fewer of them than it was" is not measured — nothing here
         knows what the pane was drawing before. Raising EXPECTED_PAIRS.spend
         with the pane untouched printed it over a byte-identical result view.
         So it states the two numbers and stops. Round 7 caught the sentence
         adding a third number the first two refute: "look for the ONE state"
         printed under "judged 2 here, fewer than 4". Round 8 caught what was
         left of the tail naming causes — "either the pane stopped writing one
         or the fixture stopped producing the shape it needs" — over the same
         floor-only payload, where neither had. The list of inputs is printed
         once, below, for every branch. */
      saw = `It judged ${had} here, fewer than ${due} rather than none — its result view ` +
        `declared ${inventory}${inTheme}. That is ${due - had} short.`;
    } else if (declared.length) {
      /* One sentence covering both shapes this case takes — every value
         negative, and positives nobody could pair. The earlier wording, "no
         positive one among them had an unmarked peer", is vacuously true of
         the first and reads as the second. Narrowed rather than split: the
         inventory above already shows the reader which shape this is, and a
         new branch here would be one more piece of unproven analysis written
         mid-review. */
      saw = `Its result view did declare ${inventory}${inTheme}, so the attributes are ` +
        'being written and none of them produced a pair this check could judge.';
    } else {
      /* Two payloads, neither asserted. The first wording of this sentence
         read an absent attribute as an absent control, which is false when
         applySelection stops writing its two channels and leaves both pick
         controls drawn and clickable. Its replacement, "that is the attribute
         missing, not the control", is the same error with the sign flipped,
         and is false when the control genuinely goes: returning null from
         viewSwitch (ops/assets/pane-spend.js) takes the Group-the-bill-by
         switch off the page and empties the census the same way. An empty
         census distinguishes neither, so this sentence names both. */
      saw = `Its result view declared no state attribute of any kind${inTheme}. What this ` +
        'counts is attributes, so that is the whole of what it says: a control that ' +
        'stopped being drawn, and a control still drawn with its attribute dropped, both ' +
        'empty the census.';
    }
    /* Printed in every case, because no hint names a cause any more. Gating it
       on had === 0 suppressed the users hint in exactly the case it was
       written for. */
    const hint = FLOOR_HINTS[page.key] ? ` ${FLOOR_HINTS[page.key]}` : '';
    /* Three inputs produce this number and only one of them is on the page.
       The lead used to end "so the pane has stopped drawing a state this check
       was judging", and the tail used to offer the pane and the fixture as the
       two candidates. Raising a floor with nothing else touched makes both
       false, and a mis-calibrated floor is the incident this whole pre-flight
       exists for — so the input that is most likely to be wrong was the one
       input neither sentence named. They are enumerated now, and none is
       chosen. */
    failures.push(`${page.key}: EXPECTED_PAIRS says its result view declares at least ${due} ` +
      `ARIA state${due === 1 ? '' : 's'} to compare and ${had} were found. ${saw} Three ` +
      'things decide that number and this check measured one of them: what the pane draws, ' +
      'what the fixture sends, and the floor itself — EXPECTED_PAIRS in this file, which a ' +
      `raise moves without touching the page. The census above is the measurement.${hint}`);
  }
}

const unusedExceptions = KNOWN_UNPAINTED
  .filter((k) => !exceptionsHit.has(k.pane + '.' + k.cls))
  .map((k) => `${k.pane}.${k.cls}`);
if (unusedExceptions.length) {
  failures.push('KNOWN_UNPAINTED names classes this run could not reproduce as unpainted: ' +
    `${unusedExceptions.join(', ')}. Either they paint now, or the pane stopped drawing them — ` +
    'delete the lines rather than carrying an exception nobody is reading.');
}

const unusedStateExceptions = KNOWN_UNPAINTED_STATE
  .filter((k) => !stateExceptionsHit.has(k.pane + '|' + k.attr + '|' + k.marked))
  .map((k) => `${k.pane} ${k.marked}[${k.attr}]`);
if (unusedStateExceptions.length) {
  failures.push('KNOWN_UNPAINTED_STATE names states this run could not reproduce as ' +
    `unpainted: ${unusedStateExceptions.join(', ')}. Either they are painted now, or the ` +
    'pane stopped declaring them — delete the lines rather than carrying an exception ' +
    'nobody is reading.');
}

const counts = {
  panesDeclared: PAGES.length,
  panesJudged: judged.size,
  themes: THEMES.length,
  resultViewsRead: resultViews,
  knownUnpaintedDeclared: KNOWN_UNPAINTED.length,
  knownUnpaintedReproduced: exceptionsHit.size,
  knownUnpaintedStateDeclared: KNOWN_UNPAINTED_STATE.length,
  knownUnpaintedStateReproduced: stateExceptionsHit.size
};
const expected = {
  panesDeclared: PAGES.length,
  panesJudged: PAGES.length,
  themes: THEMES.length,
  resultViewsRead: PAGES.length * THEMES.length,
  knownUnpaintedDeclared: KNOWN_UNPAINTED.length,
  knownUnpaintedReproduced: KNOWN_UNPAINTED.length,
  knownUnpaintedStateDeclared: KNOWN_UNPAINTED_STATE.length,
  knownUnpaintedStateReproduced: KNOWN_UNPAINTED_STATE.length
};

console.log('\ncounts');
console.log(JSON.stringify(counts, null, 2));
console.log(`state comparisons: ${pairsJudged} over ${resultViews} result views, ` +
  `minimum per pane ${JSON.stringify(pairsByPane)}`);
console.log(`class sites judged: ${classSites}`);

try {
  assert.deepEqual(counts, expected);
} catch (e) {
  const missing = PAGES.map((p) => p.key).filter((k) => !judged.has(k));
  failures.push('the sweep is not the size it claims: ' + JSON.stringify(counts) +
    ' against ' + JSON.stringify(expected) +
    (missing.length ? `. Never judged: ${missing.join(', ')}` : ''));
}

if (failures.length) {
  /* The heading covers everything in the list below it, and the list holds
     missed floors, unreachable result views and sweep-size mismatches as well
     as unpainted classes. Naming one of those as the finding was false on any
     run that did not contain it — a floor raised with the pane untouched
     printed it over twenty passing paint judgements. */
  console.error('\nThe result views of the operations dashboard did not come back clean:\n');
  for (const f of failures) console.error('  - ' + f);
  console.error(
    '\nA state a pane can enter has to be visible in the state the pane enters it. ' +
    'A class with no rule, and a marked row painted exactly like an unmarked one, ' +
    'are the same defect: Stadiora/Aria#10456.\n');
  process.exit(1);
}

console.log(`\nEvery one of the ${PAGES.length} panes ${REGISTRY} declares reached a result ` +
  `view in both themes, and every class and state drawn there is painted by a rule the page ` +
  `loads (${KNOWN_UNPAINTED.length} enumerated class exceptions and ` +
  `${KNOWN_UNPAINTED_STATE.length} state exception${KNOWN_UNPAINTED_STATE.length === 1 ? '' : 's'}, ` +
  'all still reproducing).');
process.exit(0);
