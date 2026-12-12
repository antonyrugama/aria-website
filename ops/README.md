# Aria Operations dashboard

The private operations dashboard, served from this repository at `/ops/`. Plain static HTML,
CSS, and vanilla JavaScript, matching the rest of the site: no build step, no package manager,
no CDN, nothing fetched from a third party at runtime.

This directory is self-contained. Nothing outside `ops/` is read, written, or referenced by
anything in here, and nothing in here is referenced by any other page on the site.

> This file is served publicly along with everything else in this directory, so it stays at the
> level of what a reader could work out from the JavaScript beside it: what these pages do, and
> why they are built the way they are. Release sequencing, infrastructure, the server's internals,
> and the reasoning behind the identity boundary live in the backend repository and in the pull
> request that added this directory, none of which is served from here.

## What is public and what is not

Every byte in this directory is world readable, by design rather than by oversight:

- **The dashboard holds no credential of its own.** No API key, no service token, no connection
  string, no list of who is allowed to sign in. Anyone can read this JavaScript and learn the
  shape of the API, which is expected: the API is built to be safe against a knowledgeable
  stranger.
- **Everything shown comes from an authenticated API.** These pages contain no operational data,
  so there is nothing here to leak; they are scaffolding that stays hidden until the API
  confirms a session.
- **An unauthenticated visitor gets the sign-in screen.**

Administrator accounts are separate principals from athlete and coach accounts, with no join
between them, so signing in to the mobile app grants exactly zero dashboard access.

## Community safety queue

Owners and operators see the private moderation queue at the top of **Problems**
(`problems.html`, the pane id `problems`). It is independent of the Problems filters and lists pending reports oldest first,
with a 24-hour action deadline and separate Teams/email delivery states. Missing,
failed or unconfigured delivery is visible, not treated as success. Queue labels
can be switched between Spanish, English and Portuguese.

**Health** (`alerts.html`) carries one compact row about this queue, for owners and
operators only: "3 safety reports to review", with the time the oldest is due and a
**Review** link to the queue on Problems. It is amber while every deadline is ahead and
red once one has passed or a report has no deadline. It appears only while a report is
pending, and a role that cannot see the queue is never sent the read. When the queue
cannot be read the row says "Couldn't load safety reports" and offers Try again. The
full queue, with its language switch, is on Problems only.

Remove content, remove access and dismiss each require an explicit confirmation
and a reason of 3 to 500 characters. Profiles offer remove access or dismiss,
never content removal. A row leaves the queue only after the API confirms the
audited disposition. The existing session layer performs fresh-auth recovery;
failed actions remain retryable without claiming success. Successful decisions
return keyboard focus to the re-enabled Refresh button unless the operator has
already moved focus elsewhere.

Report notes, content previews and evidence snapshots are rendered as literal
text, never HTML. The Chromium regression (`scripts/ops-ugc-browser.test.mjs`)
uses the shared keyboard audit's populated queue to check hostile text, all three
`chat_message` translations, the backend's preserved `contextSnapshot.messages`
(without a direct chat body preview), and keyboard confirmation through an audited result.
Preserved evidence is a named, keyboard-focusable scroll region so long conversation
snapshots remain readable without a mouse.
The post-decision walk must reach every remaining control through the final one.
Its metric counts those real controls, not Chrome's timing-dependent document
boundary or automatically focusable evidence scroll boxes whose overflow depends
on the host's fallback font; the raw stops remain in `KBD_JSON` evidence.
Regenerate that audit with `node scripts/ops-keyboard-walk.mjs`, as CI does.

Browser sweeps share `scripts/ops-page-ready.mjs`: after the new document loads,
wait for reads to finish, fonts to load and the DOM to stay unchanged for 200 ms
(30-second failure ceiling), rather than sleeping at every pane. Existing pane,
state, population and result assertions still decide whether the right content
was measured. This does not wait for work scheduled after that quiet window.
Focus-paint sampling, tour-step paint delays and the pre-script shell experiments
keep their existing timing. The painter cleanup test shortens only its synthetic
silent-browser startup poll count; real Chrome still gets 30 seconds to start.
The unit job uses four file workers within its existing runner, rather than a
host-dependent default. It runs the same complete `scripts/*.test.mjs` glob.

Private evidence downloads use `OpsSession.call(path, { responseType: 'blob' })`
and a short-lived object URL. Successful binary responses bypass string masking;
errors still follow the normal authentication and error path. Evidence is not
embedded, stored locally, or linked publicly.

## Session transport

The session transport is a bearer token in the `Authorization` header, never a cookie, because
this origin also serves the marketing site and a parent-domain cookie would be an ambient
credential for every page that origin will ever serve. Every request sends
`credentials: 'omit'` and no CSRF token, the latter because the API route family never reads a
cookie in the first place.

### What the client promises

**Ordinary races converge. A superseded copy of a credential signs that tab out locally. The
server adjudicates.**

That is deliberately weaker than the absolute "at most once, ever" an earlier draft of this
directory claimed, and the weaker promise is the honest one.

The refresh token rotates on every use. When two tabs reach the endpoint at the same moment, one
of them presents a token that was current when it read it and is not current by the time it
arrives; presented within a few seconds of its rotation, that is answered with a **fresh access
token and `refreshTokenRotated: false`**, and no refresh token. The client's side of that
contract is to leave the current credential alone: whichever tab won the rotation has already
written it, and writing anything else would clobber it. Two tabs refreshing at the same moment
therefore converge instead of one of them destroying the session.

The same generation presented long after its rotation is treated as theft and ends the session
everywhere. A generation older than that is refused, quietly and without consequence, because
there is nothing left for it to match. Neither call is one this client makes or second-guesses.

Given that grace, the client does not have to be the thing that makes races safe, and what
remains here is sized to that:

1. **The access token is cached per tab**, in `sessionStorage`, so ordinary navigation around
   this multi-page shell performs no refresh at all. This is the piece that still earns its
   keep: rotation happens roughly once per fifteen minutes per tab rather than once per page
   view, which is the difference between constant races and rare ones.
2. **Web Locks** (`navigator.locks`) serialise the exchange across same-origin contexts, with
   the token re-read *after* the lock is held. This is now an efficiency measure rather than a
   correctness one, so its absence is fine and the fallback is a per-document queue.
3. **A ledger of already-presented token hashes** in `localStorage`, each with the moment it was
   presented and which page presented it, consulted before an exchange. This is a local courtesy,
   not a guarantee, and the difference is worth being exact about. It targets the one case the
   grace cannot cover: a refresh whose response was lost, presented again long afterwards. When it
   hits, the operator gets a clean sign-in on this device instead of a refusal that ends the
   session everywhere.
   **When it misses, and it will,** the request reaches the server and the server decides, which
   is the correct outcome arrived at by a worse route.

   Which page presented it matters for the same reason the timestamp does. A request that never
   reached the server releases its own entry, so that a passing outage does not turn the retry
   button into the thing that signs an operator out. It releases only its own: two tabs sharing
   one credential legitimately present the same token, and a release that went by the hash alone
   would erase the record of the other tab's *successful* presentation, leaving that tab's next
   attempt to replay a token the server has already rotated.

   The timestamp is the point of the entry rather than bookkeeping around it. A hash on its own
   cannot tell a replay from the other tab in an ordinary race, and refusing that race locally is
   how a client talks itself out of the very grace that exists to absorb it, signing an operator
   out without a single request leaving the browser. So a recent entry is presented anyway and
   the server answers it; only an old one is refused here.

   It misses whenever storage is full, SubtleCrypto is absent, or the entry has been evicted.
   Eviction is the honest limit: the list is capped at 1000 entries, roughly ten days of one-tab
   use and proportionally less with more tabs open, so the further into the past a lost response
   was, the less likely it is still here. Sizing it to cover the whole 30-day session ceiling
   would mean unbounded storage to buy a nicer sign-out message. Nothing here is load bearing,
   which is exactly why every path fails open.

With **Remember this device** off the credential lives in `sessionStorage`, which a tab opened
from a link inherits a copy of. Both copies work, and the first rotation makes one of them the
current one. The tab left holding the other is told so by the API, drops it there and then rather
than replaying it later, and asks for a fresh sign-in when its own access token runs out. It says
so plainly when it does, because "your session carried on in another tab" and "your session
ended" are different facts. That is the cost of a credential deliberately confined to one tab,
and it is still the setting worth choosing on a shared computer.

The client never silently changes administrator. Stored credentials carry the subject they belong
to, and a credential belonging to somebody else is refused **before** it is presented rather than
after it has been adopted: presenting it would rotate a credential this tab has no business
rotating and leave its owner holding a token the server has already retired. The tab clears its
own state and returns to the sign-in screen with an explanation.

**It clears only its own state, and it never writes over or deletes anybody else's.** Two
administrators can be signed in on one browser, one remembered and one not, and neither tab's
rotation, sign-out, or terminal error can end the other's session: writes go to the store the
credential in hand came from, and a stored record naming a different administrator is left
exactly where it is. A tab that has been idle long enough to go stale must never be able to sign
the current administrator out of every other tab on the machine. Signing in is the one deliberate
exception, because replacing the session on this browser is precisely what it is for. For the
same reason as the rest of this, an expired cache entry counts as no identity at all rather than
as evidence of a previous one.

### Storage

| Token | Lifetime | Where |
|---|---|---|
| Access token | 15 minutes | `sessionStorage`, with the administrator it belongs to |
| Refresh token | up to the configured session ceiling, 30 days maximum | `localStorage` when "Remember this device" is on, `sessionStorage` when off, with the administrator it belongs to |
| Presented-token ledger | last 1000 exchanges | `localStorage`, SHA-256 hashes, timestamps and the page that presented each, never tokens |

The access token is cached rather than held in memory only. Memory only forces an exchange on
every page load of a multi-page shell, which makes rotation as frequent as navigation and is what
turned an ordinary race into a common one. `sessionStorage` keeps the property that matters, that
a browser restart cannot resume a session without the refresh exchange. The trade is worth
stating rather than glossing: a cached access token is an immediately usable bearer for as long
as it lives.

None of the three writes is assumed to succeed. A browser that refuses to store the refresh token
is a browser that cannot hold a session, so the sign-in fails and says so, rather than opening a
dashboard that ends without warning fifteen minutes later.

## Content-Security-Policy

GitHub Pages cannot send response headers, so the policy is a `<meta>` tag on every page, and
every page carries the same one. The directives are read out of the tag rather than printed from
memory, because a policy that quietly grows an `'unsafe-inline'` and a README that still shows
the strict one is the worst version of this file:

```claims id=csp-policy
default-src = 'none'
script-src = 'self'
style-src = 'self'
img-src = 'self' data:
font-src = 'self'
connect-src = 'self' https://api.runwitharia.com
base-uri = 'none'
form-action = 'none'
pages carrying this exact policy = 20
```

What follows from wanting it this strict:

- **No inline script.** The theme must be applied before first paint or navigating between panes
  flashes the wrong colours, so `assets/theme.js` is a blocking classic script in `<head>`
  rather than an inline snippet, and there is no hash to keep in sync across every page in the
  dashboard. How many that is, and whether the two things the policy forbids are actually absent
  from the markup, is counted rather than remembered:

  ```claims id=csp-pages
  pages in ops/ = 20
  pages declaring the policy in a <meta> = 20
  pages loading assets/theme.js = 20
  pages with an inline <script> = 0
  pages with a style attribute in markup = 0
  ```

- **No inline `style` attributes.** Everything that can be a class is a class. The handful of
  lengths and colours that are genuinely data-driven, a bar segment's width, a skeleton block's
  height, a legend swatch, App releases' rollout meter and its adoption bar, are set through
  CSSOM on the element's `style` property by the pane's own script. That is a declaration made
  from script rather than a `style` attribute in markup, so `style-src 'self'` allows it without
  `'unsafe-inline'`, and every value set that way is a number this code computed or a fixed
  internal token, never a string from the API. It is worth stating precisely so nobody
  "simplifies" it into a break: the write does serialize into a `style` attribute in the DOM, and
  `setAttribute('style', ...)` for the same value would be blocked.
- **No `innerHTML` anywhere.** The shell is built as DOM with `textContent`, so nothing from the
  API, the querystring, or storage can become markup.
- `connect-src 'self'` is present because this origin serves static files only; it allows no
  capability the pages do not already have.
- `form-action 'none'` matters more than it looks. Every form on these pages is submitted by
  script with `preventDefault`. If that script ever failed to load, a browser would otherwise
  navigate the form and put a password in the address bar.

`frame-ancestors` is deliberately absent: it is ignored in a `<meta>` tag.

`setup.html` carries one thing the other pages do not: `<meta name="referrer" content="no-referrer">`,
declared above every subresource in the file. That page is opened from a link whose query string
holds a one-time credential, and a referrer policy only governs the requests made after the
browser has parsed it, so anything loaded before that declaration would put the whole URL in a
`Referer` header before a line of script had run.

## First-time setup

An administrator account can exist with no password at all, and the only way to claim one is to
prove control of the address it is named after. Two pages carry that:

- The sign-in page offers **First time here?**, which asks the API for a setup link. That
  endpoint answers one fixed sentence for every address it is ever given, and the panel repeats
  that sentence unchanged. Anything the client added to it would turn an endpoint designed to
  reveal nothing into a way of asking whether an address is an administrator.
- `setup.html` is where the emailed link lands. It reads the token out of the query string into
  a variable, strips it from the address bar with `replaceState` before anything else happens,
  and never writes it into the DOM, a link, a form action, or a log. Opened without a link the
  page has no form on it at all, so there is nothing there to submit.

Setting the password does not sign anybody in, because the API deliberately issues no session
here: the owner signs in immediately afterwards with what they just chose, which proves the
credential works while they are still in front of the form that made it. `setup.js` loads the
transport and nothing else, so this page has no function on it capable of adopting a session
even if one were handed to it.

Whether a link is still good is not a question this page answers. The API returns one generic
rejection for a link that is unknown, expired, already used, or replaced by a newer one, so the
page names those possibilities rather than choosing between them, and offers a way to ask for a
new link. The token's shape is not checked here either: a second opinion on validity can only
ever disagree with the first one.

## Layout

```
ops/
  login.html            sign in, the choose-your-own-password step, and the setup-link request
  setup.html            first-time setup: spend the emailed link, choose the first password
  index.html            Today
  jobs-live.html        Happening now
  run-history.html      What happened
  alerts.html           Health
  problems.html         Problems
  wearables.html        Wearable sync
  analytics.html        Growth
  usage.html            Usage detail
  spend.html            Money
  evaluations.html      Aria AI, More: scenarios, dataset declarations, quarantine, approval and admission
  review.html           Aria AI, Human review: rate an answer or settle a disagreement
  delivery.html         Aria AI, Delivery: what the AI worked, and what is waiting for review
  releases.html         App releases
  schools.html          Schools: list, one school, create a school
  commissions.html      Coach commissions: decide a month, reversals, audit trail, agreement terms
  users.html            Look up a user
  settings.html         Settings (owner only)
  assets/
    ops.css             design system, ported from the approved mocks
    auth-fonts.css      Geist and Geist Mono for sign-in and setup, which load ops.css
    theme.js            pre-paint theme, loaded first on every page
    icons.js            inline SVG icon set
    api.js              transport: one request function, one error shape
    session.js          session policy: tokens, refresh, recovery, re-auth
    pane-registry.js    what every pane is called, asks, filters on and allows —
                        the one table both shells read
    shell.js            v1 rail, top bar, filter bar, boot gate — no page loads
                        it; the tests that do are in assets-only-in-tests
    login.js            the sign-in page controller
    setup.js            the first-time setup page controller
    operate.js          v1 pane furniture: charts, drawer, confirm, states — no
                        page loads it; likewise
    alerts-model.js     the problems API in plain words; which pages load it is
                        assets-by-page, and no count is kept here
    pane-overview.js    Today
    pane-status.js      the status line, retry and problem rows Today and Health share
    pane-health.js      Health
    pane-alerts.js      Problems
    pane-data.js        v1 plumbing for the understand panes: source, formatting,
                        states, charts — no page loads it; likewise
    pane-analytics.js   Growth
    pane-usage.js       Usage detail
    pane-spend.js       Money
    pane-evaluations.js scenarios, dataset validation, private quarantine import, approval handoffs and admission
    pane-releases.js    App releases
    pane-schools.js     Schools
    pane-commissions.js Coach commissions
    pane-users.js       Look up a user
    settings.js         Settings
  shell-v2.html         the v2 design system, rendered — reference page, not a pane
  assets/
    aria.css            v2 design system: tokens, rail, bottom bar, top bar, components
    aria.js             v2 runtime: navigation, icons, charts, preview states
    shell-v2.js         the controller for shell-v2.html
    shell-pane-v2.js    the v2 pane bootstrap: session gate, navigation, top bar,
                        filter bar, roles, definePane, the four states
    shell-pane-v2.css   what a v2 pane page needs and aria.css does not carry:
                        the three gates, the sub-navigation, the toast
    pane-status-v2.css    the shapes Today and Health share: status line, bare tile, problem rows
    pane-overview-v2.css  Today's own shapes
    pane-health-v2.css    Health's own shapes, and the safety-report row's
    pane-releases-v2.css  App releases' own shapes
    pane-alerts-v2.css    Problems' own shapes, and the Community safety queue's
    pane-settings-v2.css  Settings' own shapes
    pane-users-v2.css     Look up a user's own shapes
    pane-schools-v2.css   Schools' own shapes
    pane-commissions-v2.css  Coach commissions' own shapes
    pane-run-history-v2.js   What happened
    pane-run-history-v2.css  What happened's own shapes
    pane-jobs-live-v2.js     Happening now
    pane-jobs-live-v2.css    Happening now's own shapes
    job-actions-v2.js        Shared cancel and retry confirmations
    pane-evaluations-v2.css  Aria AI More's own shapes
    pane-delivery.js         Aria AI Delivery
    pane-delivery-v2.css     Aria AI Delivery's own shapes
    pane-analytics-v2.css  Growth's own shapes
    pane-usage-v2.css     Usage detail's own shapes
    pane-spend-v2.css     Money's own shapes
    pane-wearables-v2.js     Wearable sync
    pane-wearables-v2.css    Wearable sync's own shapes
    tour.js               the guided tour: "About this page" and "Take the
                          tour", built from the registry and the page on screen
    tour-v2.css           the tour's own shapes
```

The tree above says what each file is **for**. What each file is **loaded by** is not written
here in prose, because prose is what went wrong: eight issues were filed against this README in
one day, every one of them a sentence describing the code more broadly or more narrowly than the
code behaves. The block below is read out of the `<link>` and `<script>` tags in `ops/*.html` by
`scripts/ops-readme-claims.test.mjs` and compared line for line, so a page that stops loading
something, or a file that is deleted, is a red test rather than a stale sentence.

```claims id=assets-by-page
alerts-model.js = alerts.html, index.html, problems.html
api.js = alerts.html, analytics.html, commissions.html, delivery.html, evaluations.html, index.html, jobs-live.html, login.html, problems.html, releases.html, review.html, run-history.html, schools.html, settings.html, setup.html, spend.html, usage.html, users.html, wearables.html
aria.css = alerts.html, analytics.html, commissions.html, delivery.html, evaluations.html, index.html, jobs-live.html, problems.html, releases.html, review.html, run-history.html, schools.html, settings.html, shell-v2.html, spend.html, usage.html, users.html, wearables.html
aria.js = alerts.html, analytics.html, commissions.html, delivery.html, evaluations.html, index.html, jobs-live.html, problems.html, releases.html, review.html, run-history.html, schools.html, settings.html, shell-v2.html, spend.html, usage.html, users.html, wearables.html
auth-fonts.css = login.html, setup.html
icons.js = login.html, setup.html
job-actions-v2.js = commissions.html, jobs-live.html, run-history.html, schools.html
login.js = login.html
operate.js = (no page)
ops.css = login.html, setup.html
pane-alerts-v2.css = problems.html
pane-alerts.js = problems.html
pane-analytics-v2.css = analytics.html
pane-analytics.js = analytics.html
pane-commissions-v2.css = commissions.html
pane-commissions.js = commissions.html
pane-data.js = (no page)
pane-delivery-v2.css = delivery.html
pane-delivery.js = delivery.html
pane-evaluations-v2.css = evaluations.html
pane-evaluations.js = evaluations.html
pane-health-v2.css = alerts.html
pane-health.js = alerts.html
pane-jobs-live-v2.css = jobs-live.html
pane-jobs-live-v2.js = jobs-live.html
pane-overview-v2.css = index.html
pane-overview.js = index.html
pane-registry.js = alerts.html, analytics.html, commissions.html, delivery.html, evaluations.html, index.html, jobs-live.html, login.html, problems.html, releases.html, review.html, run-history.html, schools.html, settings.html, setup.html, spend.html, usage.html, users.html, wearables.html
pane-releases-v2.css = releases.html
pane-releases.js = releases.html
pane-review-admin.css = review.html
pane-review-admin.js = review.html
pane-run-history-v2.css = run-history.html
pane-run-history-v2.js = run-history.html
pane-schools-v2.css = schools.html
pane-schools.js = schools.html
pane-settings-v2.css = settings.html
pane-spend-v2.css = spend.html
pane-spend.js = spend.html
pane-status-v2.css = alerts.html, index.html
pane-status.js = alerts.html, index.html
pane-ugc.js = problems.html
pane-usage-v2.css = usage.html
pane-usage.js = usage.html
pane-users-v2.css = users.html
pane-users.js = users.html
pane-wearables-v2.css = wearables.html
pane-wearables-v2.js = wearables.html
session.js = alerts.html, analytics.html, commissions.html, delivery.html, evaluations.html, index.html, jobs-live.html, login.html, problems.html, releases.html, review.html, run-history.html, schools.html, settings.html, spend.html, usage.html, users.html, wearables.html
settings.js = settings.html
setup.js = setup.html
shell-pane-v2.css = alerts.html, analytics.html, commissions.html, delivery.html, evaluations.html, index.html, jobs-live.html, problems.html, releases.html, review.html, run-history.html, schools.html, settings.html, spend.html, usage.html, users.html, wearables.html
shell-pane-v2.js = alerts.html, analytics.html, commissions.html, delivery.html, evaluations.html, index.html, jobs-live.html, problems.html, releases.html, review.html, run-history.html, schools.html, settings.html, spend.html, usage.html, users.html, wearables.html
shell-v2.js = shell-v2.html
shell.js = (no page)
theme.js = alerts.html, analytics.html, commissions.html, delivery.html, evaluations.html, index.html, jobs-live.html, login.html, problems.html, releases.html, review.html, run-history.html, schools.html, settings.html, setup.html, shell-v2.html, spend.html, usage.html, users.html, wearables.html
tour-v2.css = alerts.html, analytics.html, commissions.html, delivery.html, evaluations.html, index.html, jobs-live.html, problems.html, releases.html, review.html, run-history.html, schools.html, settings.html, spend.html, usage.html, users.html, wearables.html
tour.js = alerts.html, analytics.html, commissions.html, delivery.html, evaluations.html, index.html, jobs-live.html, problems.html, releases.html, review.html, run-history.html, schools.html, settings.html, spend.html, usage.html, users.html, wearables.html
```

A file no page loads is not automatically dead: some are kept alive by the tests, which load
them from disk on purpose. The block below is the list of those, with the test files that read
each one, derived the same way.

```claims id=assets-only-in-tests
operate.js = ops-alerts-v2.test.mjs, ops-shell-pane-v2.test.mjs
pane-data.js = ops-shell-pane-v2.test.mjs
shell.js = ops-alerts-v2.test.mjs, ops-shell-pane-v2.test.mjs
```

Those three are the answer to "what dies when the last pane moves across": **not yet**, and not
because of the pages. Test files execute `shell.js` and `operate.js` on purpose — the reason is
recorded in `ops/assets/shell-pane-v2.js` — and read `pane-data.js`, so deleting any of them
takes those tests with it. Which tests, and how many, is the block above rather than this
sentence. `ops.css` and `icons.js` are not page-less at all:
`login.html` and `setup.html` still load both, and those two pages have no v2 remodel.

And the files this README still talks about which are no longer in the tree. The guard checks
each one is **absent**, so a file that comes back leaves the prose around it red rather than
quietly wrong again, and it re-derives who still mentions the name. All 257 lines of
`operate.css` went in [aria-website#74](https://github.com/antonyrugama/aria-website/pull/74),
merged as `eae7de31041ffc5e4c773ff662b6821ad09ac5ec`, along with the light-theme badge block that
closed `ops.css`; the scripts still naming it are asserting a v2 page does **not** link it, which
is a live assertion about a file that is gone and stays true because it is gone.

```claims id=deleted-assets
ops/assets/operate.css = gone; loaded by no page; named in ops-alerts-v2.test.mjs, ops-dead-css.test.mjs, ops-jobs-live-v2.test.mjs, ops-shell-pane-v2.test.mjs, ops-spend-v2.test.mjs, ops-usage-v2.test.mjs, ops-users-v2.test.mjs
ops/assets/settings.css = gone; loaded by no page; named by no script
```

### The v2 layer

`aria.css` and `aria.js` are the design system from `docs/mocks/ops-dashboard-v2/` in the Aria
monorepo, ported here so the panes can be remodelled one at a time. They sit **beside** `ops.css`
and `shell.js` rather than replacing them: the two sheets declare a great many of the same class
names from different token sets, so **a page loads one or the other, never both.** How many, and
which of them carry the most selectors in `ops.css` — the widest few, ties broken on the first
letter, so the list is a sample of that width and not all of it — is counted out of the sheets.
**How many** is a floor in `pinned-blocks` below rather than a number in this sentence: the
sample was free to shrink from eight rows to three, README lines and all, until round 9. A
list typed here once said `ops.css` declares `.pill` and `.tbl`, and it declares neither, and
never did.

```claims id=v1-v2-collision
class names declared in both ops.css and aria.css = 48
.btn = 7 selectors in ops.css, 4 in aria.css
.budget = 4 selectors in ops.css, 3 in aria.css
.card-foot = 3 selectors in ops.css, 2 in aria.css
.card-head = 3 selectors in ops.css, 1 in aria.css
.legend = 4 selectors in ops.css, 3 in aria.css
.lookup-input = 4 selectors in ops.css, 3 in aria.css
.nav-item = 9 selectors in ops.css, 7 in aria.css
.seg = 5 selectors in ops.css, 5 in aria.css
```
 **Which layer a pane is on is stated by its own page**, in the stylesheets
and scripts its `<head>` loads, and nowhere else: a list written here by hand would have to be
corrected by every change that moves a pane, and the first one that moved while another was in
review left it saying something untrue. The list below is therefore read out of the pages. All
panes read the endpoints they always read — moving a pane across changes its surface, never its
reads.

Every pane has now moved, and the v1 layer did **not** all die with the last one. Which files
actually died is the `deleted-assets` block under Layout above rather than a list here — it
carries `operate.css` and `settings.css` today, and a third deletion joins it without this
sentence being touched; what survives, and why, is the two blocks beside it. `ops.css`
and `icons.js` are still loaded by `login.html` and `setup.html`, which are not panes and have no
v2 remodel; `shell.js`, `operate.js` and `pane-data.js` are loaded by no page and executed by the
tests, so they are fixtures rather than dead code. A sentence here predicting which files go on
which day is exactly the claim that rotted, so there is no longer one.

`shell-v2.html` exists so the system can be seen and checked. It makes no API call and holds no
operational data — every number on it is a literal in the page — so unlike a pane it has nothing
to gate and no session to wait for. It is the surface `scripts/check-ops-shell-v2.mjs` measures.

Three things about `aria.js` are worth knowing before using it:

- `Aria.icon(name)` returns an **SVGElement**, not a string. Nothing in this repository builds
  markup from a string, so the mock's `innerHTML` form could not come across.
- The navigation's badges and the account are **passed in** through `boot({ badges, account })`
  and render nothing when absent. The mock hard-codes both; they are operational facts, and a
  dashboard that invents a count is worse than one that shows nothing.
- `boot`, `icon`, `redraw` and `applyState` are the whole surface, plus three that the pane
  shell reaches for: `appendBadge`, which draws a count the way the navigation does, and
  `lookup` and `takeLookup`, the two ends of the header search's hand-off to Look up a user.
  There is no `Aria.icons()`.

Theme is **not** decided in `aria.js`. `theme.js` is a blocking script in every `<head>` and owns
the pre-paint decision; `aria.js` reads what it wrote. The stylesheet's `:root` default has to
agree with `theme.js`'s own fallback, because that is what paints when scripting is off — two
places that each decide a default eventually disagree, and then the page paints one theme and
visibly switches to the other.

Preview states are keyed on an attribute: `data-state` lists the states an element belongs to,
`Aria.applyState()` puts `data-shown` on the matching ones, and `aria.css` hides the rest with
`[data-state]:not([data-shown])`. Hiding rather than showing is the point — a shown element keeps
its own display type, so `data-state` works on a `<tr>`, a `.pill` and a `.card` alike. Setting
`display: block` on the shown case instead would flatten all three.

A pane page carries the shell, and where the pane has been built, its own module. Everything a
pane *is* lives in the `PANES` registry in `pane-registry.js`, so the rail cannot drift from the
pages; everything a pane *shows* is registered by that module through `definePane`, and a pane
with no module renders the not-built state. The shell waits for the document to finish parsing
before it asks for a pane's contents, so which script finishes first cannot change what renders.

Registration rather than a flag in the registry, because the thing that knows whether a pane is
built is the pane's own module being on the page; a boolean in the registry could claim "built"
on a page that loads nothing to build it.

That is why the list below is **read out of the pages** rather than written here: the page each
pane names in the registry, the shell that page loads, and the pane's own stylesheet if it has
one. A pane that moves across layers changes this block in the same change that moves it, or the
suite is red.

```claims id=panes
overview = index.html, shell-pane-v2.js, pane-status-v2.css + pane-overview-v2.css
jobs = jobs-live.html, shell-pane-v2.js, pane-jobs-live-v2.css
history = run-history.html, shell-pane-v2.js, pane-run-history-v2.css
alerts = alerts.html, shell-pane-v2.js, pane-status-v2.css + pane-health-v2.css
problems = problems.html, shell-pane-v2.js, pane-alerts-v2.css
wearables = wearables.html, shell-pane-v2.js, pane-wearables-v2.css
analytics = analytics.html, shell-pane-v2.js, pane-analytics-v2.css
spend = spend.html, shell-pane-v2.js, pane-spend-v2.css
commissions = commissions.html, shell-pane-v2.js, pane-commissions-v2.css
delivery = delivery.html, shell-pane-v2.js, pane-delivery-v2.css
review = review.html, shell-pane-v2.js, pane-review-admin.css
evals = evaluations.html, shell-pane-v2.js, pane-evaluations-v2.css
releases = releases.html, shell-pane-v2.js, pane-releases-v2.css
usage = usage.html, shell-pane-v2.js, pane-usage-v2.css
schools = schools.html, shell-pane-v2.js, pane-schools-v2.css
users = users.html, shell-pane-v2.js, pane-users-v2.css
settings = settings.html, shell-pane-v2.js, pane-settings-v2.css
```

### The shell: five places, and a way into a user

The navigation is five destinations rather than a list of panes: **Today**, **Growth**,
**Health**, **Money** and **Aria AI**. On a desktop they are a 184px rail down the left; on a phone
they are a bottom bar, and the old slide-in drawer is gone. Which pane a destination opens on, and
which other pages sit inside it, is declared once in `pane-registry.js` (`destination` on each
pane, and `DESTINATIONS`), so the rail, the bottom bar and the row of sibling pages under a title
cannot disagree. A destination with a single page shows no such row. Nothing about the navigation
varies by role: a destination the role cannot open still links to it and carries the badge that
says why.

Three things moved out of the rail. **Settings, Administrators, Sessions and Audit** are in the
avatar menu at the end of the top bar, and so are the tour's two
entries. **Look up a user** is the search at the top of every page: it carries what was typed to
the users pane through `sessionStorage` rather than the address, because the lookup is audited and
an address is logged and shared, and the users pane reads it once and removes it.

The default theme is **dark**, whatever the operating system prefers; a stored `light` choice
wins, and light stays fully supported through the same tokens. The accent is cyan `#00E5FF`;
violet `#8B5CF6` is reserved for Aria AI.

### One registry, two shells

`assets/pane-registry.js` holds `PANES`, `GROUPS`, `WAVES`, `RANGES`, `SCOPES` and `ENVS` — what
each pane is called, the question it owns, which filters its own reads can honour, which roles
may open it, and the destination it belongs to in the v2 navigation. It used to live inside `shell.js`. It was
lifted out unchanged so that a v1 page and a v2 page cannot disagree about what a pane is: the
rail on every page is drawn from this table, and a second copy of it would drift the first time
somebody renamed a pane.

It is loaded **before** whichever shell a page uses. A page that loads a shell without it throws
at boot rather than rendering a rail with no panes in it, which would look exactly like a pane
nobody has built yet. `scripts/ops-shell-pane-v2.test.mjs` checks the pairing on every page in
`ops/`, so a missing tag fails here rather than in production.

### Building a v2 pane page

A v2 pane page loads, in this order:

```html
<script src="assets/theme.js"></script>          <!-- in <head>, blocking, pre-paint -->
...
<link rel="stylesheet" href="assets/aria.css">
<link rel="stylesheet" href="assets/shell-pane-v2.css">
<link rel="stylesheet" href="assets/pane-<name>-v2.css">
<link rel="stylesheet" href="assets/tour-v2.css">
...
<body data-pane="<registry key>" class="is-booting">
<script src="assets/pane-registry.js"></script>
<script src="assets/api.js"></script>
<script src="assets/session.js"></script>
<script src="assets/aria.js"></script>
<script src="assets/shell-pane-v2.js"></script>
<script src="assets/pane-<name>.js"></script>
<script src="assets/tour.js"></script>
```

and none of `ops.css`, `shell.js` or `icons.js`. `data-pane` rather than v1's
`data-page`, so the two shells can never both claim one document.

`window.OpsPaneShell` is the whole surface, and a test holds this table to it in both directions:

| | |
|---|---|
| `definePane(id, render)` | register what a pane draws. `render(content, pane)` gets the pane's `<main>` and its registry entry, after parsing and after the session is confirmed |
| `init()` | boot this page. Automatic on a page whose `<body data-pane>` names a registered pane |
| `filters()` / `resetRange()` | the current selection; put the range back to the pane's default |
| `setScope(scope)` | for a pane that draws its own App control (`scopeInPane`): set the App, write it to the address, tell the other listeners |
| `paneFilters(nodes)` | the pane's own controls, in the shared filter bar, replacing any it put there before |
| `paneHref(paneId)` | a link to another pane, carrying only the filters that pane has |
| `setBadge(paneId, badge)` | a count beside every place the navigation names that pane, or `null` to remove it |
| `region(content)` | the four preview states, as a region the pane owns |
| `read(source)` | the pane's own read, through the local fixture hook |
| `h` / `icon` / `card` / `cardHead` / `band` / `bandHead` / `stateBlock` / `link` | DOM builders, never `innerHTML` |
| `dates` | how a day is written: `parse`, `monthDay`, `dayRange`, `headDate`, `updatedAt`, and `DAY` in milliseconds |
| `trendChart(opts)` | the line chart Today and Growth share: a lead series on a labelled scale, further series on the same scale, the week before as a dashed ghost, and a "Week high" mark only when the lead's whole week earns it |
| `delta(active, before, comparison)` | the change in people against the window before, as a difference and never a rate |
| `tip(id, text)` | an info icon that carries what a figure counts, shown on hover and focus, put away with Escape |
| `usageWindow` | what a `/api/ops/usage` window covers, for every pane that prints figures from it: `span`, `noStoredDays` (nothing aggregated, so a stored-day figure of zero is not a measured zero), `storedDayGap`, and `partial` (some of the window covered, not all of it) |
| `sections(opts)` | a page of independent reads that degrade one section at a time: per-read generations (the newest ask of a read wins), a Try again that re-reads only that read, and focus and speech for what comes back |
| `announce` / `toast` / `fmt` / `safeHref` / `isLoopback` / `failureMessage` / `panes` | the rest |

Two events fire on `window` once the shell is in the document: `ops:ready` and then `ops:filters`,
which fires again on every change. Both carry the starting selection, so a pane never reads the
querystring itself.

Navigation badges and the account are passed through `Aria.boot({ badges, account })` and render
nothing when absent. Wire them from a real read or pass nothing: a dashboard that invents a count
is worse than one that shows nothing. Today's Problems badge is the count from
`/api/ops/alerts/problems`, filed under the Health pane's id (`alerts`) and worn by the Health
destination (and by the Health link in the sub-navigation of its other pages), and it is removed
when that read comes back empty. Today, Health and Problems each set it from the same read.

## What this release does and does not do

The shell, the sign in, and the design system are built. Of the panes, **Problems** is complete:
it reads the live problems and alert rules, takes a problem on, closes it with a reason, tunes a
rule where the role allows it, and states whether the alerting is armed and where what it finds
is sent; it is `problems.html`, and Health's cards open it. **Health** answers whether anything
is wrong and whether Aria is keeping up, from `/api/ops/alerts/problems`, `/api/ops/alerts/rules`,
`/api/ops/jobs`, `/api/ops/runs?range=24h` and `/api/ops/costs?range=month`, each on its own terms:
a read that fails takes its own card and says so, with its own Try again, and the page says it
could not be read only when every core read failed. The cost feed is not core, so its failure is a
"Not read" row and no more. **Today** answers its three questions from live reads — how many people used the app this
week, is it working, and is anything wrong — and owns no detail: every figure on it is a doorway
into the page that owns the question. It makes seven reads, each on its own terms: the people
figure and the AI run count from `GET /api/ops/summary`; the daily lines from `/api/ops/usage`;
the queue from `/api/ops/alerts/problems`; whether
anything is in a position to notice from `/api/ops/alerts/rules`; what is running, queued and
stuck from `/api/ops/jobs`; how the last 24 hours went from `/api/ops/runs`; and the latest billed
day from `/api/ops/costs`. Every read is carried as a value, so a read that is down takes only its
own section off the screen and gives it a Try again that re-reads only that read. Each read has its
own generation, so overlapping retries of one section are superseded and the newest answer wins in
whichever order they come back, while another section's retry is left alone. An operator who
cannot see spend can still act on a critical problem.

Five things about that pane are rules rather than styling, and each one is a rule about not
drawing something. **Empty never means zero**: every block carries an `availability` state and its
figures are absent from the payload unless that state is `ready`, so a tile that is not ready
renders words and never a numeral. **The two apps are never added together**: the headline people
figure is the platform's own distinct count rather than the sum of the two, because somebody who
used both is one person, and the change in active people is an absolute difference rather than a
rate. **Nothing absent is filled in**: a day with no reading is a gap in the line. **"No critical
issues" is a claim**, printed only after a complete, readable problems result and only when
something was in a position to notice; a failed, capped or unreadable problems list (one with no
list in it at all is a failed read, never an empty queue), or checks that are not running, say so
instead, and the health line carries a state of its own for "no alert destination set". The claim
is about the problems and nothing else, so what it leaves out is printed beside it in the
secondary ink, at 14px, one note per kind and each a count of the checks it is true of: "N checks
not reporting" for enabled rules that have not reached a verdict, and "N checks stale" for rules
whose own last verdict is more than fifteen minutes old. A rule is in one kind only, and a current
check never vouches for a stale one, so one rule evaluated five minutes ago beside another last
evaluated in 2020 reads "No critical issues" with "1 check stale", while two current rules read it
with nothing beside it. The fifteen minutes is `STALE_AFTER_MS` in `alerts-model.js`: the rules
payload carries no interval per rule, so it is the one engine cadence (five minutes, per the
backend's alert runbook) times three cycles, the runbook's own point at which the evaluation job
is not running. A problems read that fails says "Couldn't load problems" instead of the claim.
And **a moment is earned or it is not drawn**: each tile under "This week" has one rule and
renders only when its own reads prove it, and the strip draws only the tiles that were earned, so
it can hold two, one, or none and then is not drawn at all. A read that fails removes its tile.
There are two moments, the best mobile day and more AI runs than the week before. A "most paying"
moment is not drawn at all.

The cost tile draws no budget bar and no forecast. Nothing in the platform records a cloud budget,
so there is no target to draw a track against, and only billed usage to date is stored.

**Happening now** draws the live queue from `GET /api/ops/jobs`, which app-backend serves off the
job lifecycle state recorded by Stadiora/Aria#5561. It has counts by state, and a working set of
the jobs in flight carrying the lane, the state it is in, how long each has been queued and running, and how
that running time compares against the usual duration of its own kind — which is what lets a run
read as overdue rather than merely slow. Two figures an operator will look for are not on it and
say so on the page itself: which attempt a run is, because a retry here creates a new job rather
than incrementing a counter, and how loaded the workers are, because nothing records how many
workers exist. Both are absent from the platform rather than from this page. Nothing on it is
zero-filled: a figure the route
could not read is drawn as absent and says so, because during an incident a confident zero is
worse than a blank. The pane re-reads every fifteen seconds and stops the moment the tab is
hidden or the page is left, which is the one thing that makes a self-refreshing pane safe.

Its one real question is which runs the platform has either lost or is taking far longer over
than usual, and it separates those two because they have different fixes. A run whose worker
stopped reporting in is **given up on** — the reaper will fail it on its next sweep, and nobody
is waiting on a person. A run that is still reporting in but has passed a multiple of the usual
duration for its own kind of work is **overdue**. The multiple is the one the route applied and
is printed from the reading rather than written into the sentence, because a route that changes
its threshold and a page that keeps saying "three times" is how a screen starts lying slowly.
The comparison is drawn per kind, against that kind's own recent median, so a video analysis is
never called slow for taking longer than a weekly report.

Every one of those statements carries the scope it was made over. The attention list is read
from the working set, which is capped, so "nothing flagged" means nothing flagged *in what was
read* and says so; where the route does not state the scope at all, the pane treats it as
unread rather than as complete. The same rule governs every count on the page: a figure the
route could not produce is drawn as absent with a reason, never as zero, because a tile reading
zero and a tile with no pipeline behind it look identical and that is the one thing an
operations screen must never be. Every zero it does print is one something counted: a lane pill
reading `Stopping 0` was answered with a zero, and the idle queue says so out loud — "Counted, not
assumed: every lane answered and every state was asked about." A zero is a reading here, never a
gap wearing a reading's clothes.

**What happened** draws the runs themselves. It used to answer from the alerting record because
no route listed runs; `GET /api/ops/runs` now does, over the append-only transition log
Stadiora/Aria#5561 landed, so the pane reads that and the alerting record stays on Problems,
which owns it. It counts what finished in the operator's window, groups every failure by the
label the worker recorded so a reason shows how often it happened rather than once per row,
lists the newest runs, and opens any one of them to the transitions it actually made — which is
the one place on this dashboard where a retry is visible as a retry — beside a count of how many
other runs and how many other accounts hit the same fault.

Three empties are drawn differently on purpose, because they mean different things: a table that
holds nothing at all says the pipeline may never have been connected and draws no figures under
it; a record that starts inside the window says from when, above figures that are real but
partial; and a window a readable record says was quiet is a genuine zero. A count of finished
runs is never zero-filled, and a median nobody could measure prints "Not measured" rather than a
numeral, always beside the number of runs it was taken over. No account identity is sent to the
page at all. What was asked and what Aria answered stay out of the table, and an owner can reveal
the retained content only from an opened run, with a 10-500 character reason and a fresh
authentication retry handled by the session layer. Operators see no reveal control. Revealed
sections are text-only, keyboard-focusable scroll regions; a section the server did not retain
says why, and Hide content removes the text from the DOM.

A read answers with at most 100 problems, worst first and then oldest, and there is no second
page. A full page therefore keeps the oldest problem in each severity and drops the most recent,
which is the opposite of what a window ending today needs. When a page comes back full, both
Today, Health and Problems say so and every count reads as "at least"; on Problems the whole of the
"how the watching is doing" card — the fortnight's opened and closed counts, the median time to
take one on, and the false-alarm figure — says it cannot be worked out rather than showing a
number that is quietly short.

**Growth**, **Usage detail** and **Money** are drawn in full: every state, every card, and
the whole of the copy. They read their live endpoints, `GET /api/ops/usage` and
`GET /api/ops/costs` (Growth also reads `GET /api/ops/summary` and `GET /api/ops/releases`), and
land on an honest state rather than a zero wherever an answer carries no figure.

**Settings** is built, and changes configuration rather than only reporting it — it is not the
only pane that writes, which this file used to claim; see the derived block in the Settings
section below. The section on it below is worth reading before the page is used. **Aria AI, More** lets
viewers, operators and owners validate synthetic dataset declarations. Paste an input object
containing `datasets` and `fixtureDigests`; the page supplies the operation envelope. The server
returns manifest digests or field paths and reason codes. Editing the input clears the old
result. Validation stores no dataset, inspects no referenced bytes, verifies no qualification
and grants no evidence access or release approval.

Owners and operators can also submit a local synthetic
or exactly authorised production-derived file to the shared SEVAL operation. The page sends no
credential or endpoint in request data, renders no raw evidence or storage location, and never
describes quarantine or approval as admission, evaluation consent, training consent, access,
export permission, or proof of de-identification.

The same pane provides metadata-only approval request, lookup, and decision handoffs. Approval
controls bind exact artifact, source, retained, request, purpose, policy, revision, and expiry
values. Qualification is resolved server-side from an external verified record; the dashboard
cannot provision or assert it.
Starting another lookup clears the previous result. If it fails, only the lookup error is shown;
each auto-filled decision request id or revision value from the invalidated result is cleared
unless that field was manually edited. Edited decision fields are operator-owned and are
preserved. Starting an approval request or decision also clears any older shared result;
a later successful lookup, request, or decision displays its current result.

Owners can submit the admission form for synthetic evidence only. It binds the exact artifact
revision, source and retained digests, policy, approval request, retention and minimization
metadata. A success renders receipt metadata only; a denial or stale binding keeps the backend
wording visible and returns no raw content, storage URL, evaluator access, training permission,
export grant or provider-transfer permission.

The retention field shows the browser's local timezone and submits UTC. Its default starts
30 elapsed days ahead and uses the offset at that future instant, including DST changes,
rather than writing UTC clock text into a local-time input. The control has minute precision:
seconds and milliseconds are omitted. A repeated fall-back hour cannot encode which occurrence
was intended; native JavaScript parsing selects the earlier occurrence, so this is not an exact
instant round-trip for the later occurrence. Manual edits still use the displayed local time,
and the future-date and 90-day retention bounds are unchanged.

**App releases** and **Look up a user** are built. Everything either of them shows comes from the
operations API; neither holds any data of its own, and where the API answers with nothing the
pane says which kind of nothing it is.

App releases draws each platform's tracks as a ladder in promotion order. Two rules from the
approved design are worth knowing before reading the page:

- **Store truth and field truth are never merged.** The store reports what a track is set to,
  usage data reports what people actually have, and both appear as their own figure.
- **A stale source keeps its rows and shows its last successful poll time.** Hiding figures
  because a poll failed would turn a source outage into a data outage.
- **A track outside the ladder is named, not dropped.** The ladder is a fixed set of rungs per
  platform, because its whole point is that promotion runs in one order, so a store reporting a
  track outside that set has nowhere to draw it. Those arrive separately as
  `platforms[].unknownTracks` and are listed under the ladder they are not on, and they count as
  builds in flight: a store whose only build sits on one of them must not render the empty state
  whose sentence is that both stores answered and both are empty.

Its two stores are in different states and the page says so rather than smoothing it over.
Google Play is polled. App Store Connect has no API key yet, so the iOS ladder renders as **not
connected**, which is deliberately not the same state as a poll that ran and was refused.
Starting, pausing, or resuming a rollout is not on this page at all: the operations API holds
read-only access to both stores, so a control that implied otherwise would be a lie.

Look up a user is the only surface that touches a real person's record, and it is built as a
set of constraints:

- **Exact match only.** No browse, no listing, no near-match fallback, so a wrong guess tells
  you nothing about who has an account.
- **Every lookup is recorded**, with the reason the form makes you type, and the record is
  built so it would be safe to show the athlete. It is on the page, per account, under
  **Access history**. A response that does not confirm a record says so on screen rather than
  looking identical to one that does, because a promise nobody can falsify is not a promise.
- **Masked by default, and a missing flag is masked.** Masking happens in the operations API,
  not here, and this directory never derives a mask from a real value. Only an explicit
  `masked: false` renders a field in the clear; absent, null, or a field carrying both a real
  value and a mask is read as masked.
- **A reveal is one field, with its own written reason, and it un-reveals itself** when the
  server's window expires, when the record closes, and when a new search starts. A response
  that carries no expiry does not buy an indefinite reveal: the client applies its own short
  ceiling and says on screen that it did.
- **Health data carries no reveal control at all**, not a disabled one and not a role-gated one.
  The API is expected to send those fields as never-revealable, and the client keeps its own
  list of health field keys as a floor under that, so a server that got it wrong could not make
  this page the place it went wrong.
- **Destructive account actions are absent, not permission-gated.** There is no control for
  deleting an account or wiping its data anywhere on the page. That runs through the account
  deletion workflow, which needs the athlete's own confirmation.
- **Guardian links are read for owners and operators, and ending one is the only write on the
  page.** The Guardian links card reads `GET /api/ops/users/<reference>/guardian-links` and lists
  each link's relationship, organizations, status and dates, 50 at a time, with a Load more
  control that follows `nextOffset`. A viewer gets a note instead: no read is sent and no control
  is drawn. Only an active link has an End link button: a pending link was never accepted, so the
  server always refuses to end it, and an ended one has nothing to end. The button asks for one of
  three reasons (support request, safety, account error), then asks again before it sends
  `DELETE /api/ops/guardian-links/<relationshipId>` with that reason and nothing else. The
  endpoint needs fresh authentication, so the session may prompt for the password first. The
  server answers 204, and the card reads the list again rather than trusting its own copy. If that
  read fails, the card keeps saying the link ended, draws the row as ended, and offers a Try again
  that repeats the read and never the write. Only the latest read may paint, so an older answer
  that arrives late cannot bring an ended link back to Active. A link that is already gone, a
  paused ending and a changed guardian authority each get their own message, and the confirmation
  stays open so nothing is lost. Dates outside the current year show their year. This ends a
  link, not an account.

The shared filter bar round trips through the querystring, so a pane reads a selection rather
than inventing one. A pane listens on `window` for two events, both dispatched by
`shell-pane-v2.js` once the session is confirmed and the shell is in the document, so a listener
added while the shell is still booting cannot miss them:

- `ops:ready`, carrying `{ pane, filters }`, which is the signal that `#content` exists.
- `ops:filters`, carrying the selection, fired for the starting selection as well as for every
  change to it. `OpsShell.filters()` returns the same thing on demand.

Per-pane filters are declared, not appended. The bar a pane gets is the one `pane-registry.js`
declares for it and `shell-pane-v2.js` draws, and no pane module on the v2 layer touches
`.filterbar` at all — the only code that does is in `shell.js` and `operate.js`, which no page
loads. App releases is the pane this paragraph used to describe as adding its own Platform
switch; its registry entry now declares `scope`, `range` and `env` all false and carries a
`filterNote` saying why, so the shell prints the note where controls would have been.

The scope control follows the rule the mocks encode: All, Mobile and Coaches Web appear only
where a per-app split is real. Cloud costs says so inline, because cloud spend is billed per
piece of infrastructure rather than per app and splitting a shared bill by client would be an
invented number.

That rule now binds a built pane to what its own reads can carry, through the registry's
`filterNote`. Today declares no scope, range or environment control, because everything it
draws is the state of things right now, across every app, in production, and it carries no note
either: there is no control, so there is nothing to apologise for. Problems keeps its
window, which is applied to the problems that were read and disclosed in the count line under
the list, and drops the environment control, because a problem carries no environment to filter
on. A control that moves and changes nothing is worse than no control: it leaves Staging showing
in the bar over production figures. Problems says so where the control would have been, and gets
its controls back when something can carry them.

Usage detail keeps the controls the registry gives it, and every one of them is carried into the
read: it sends `scope`, `range` and `env`. Money declares none in the shell's bar and owns its
month picker, which sends `range`. Growth has none: it asks for the last seven whole UTC days and
for thirty, and says which seven, so a bar that offered a window the page then ignored would be
the failure the registry exists to prevent. That is not automatic. Both read APIs answer a request with no
querystring rather than refusing it, so a pane that pointed at an endpoint and forgot the query
would draw confident figures for every app over thirty days on production, with the operator's
own selection sitting in the bar above them.

Two controls came off in the same commit that turned the endpoints on, for the same reason the
rule exists:

- **Cloud costs no longer offers Custom.** This bar carries a range name and no bounds, so a
  custom window reaches the cost API with no start and no end and is refused
  (`ops_cost_range_unsupported`). Left in the list it would be a selectable option whose only
  outcome is a failure card with a retry that cannot succeed. Money's own picker offers four
  named windows and no Custom for the same reason.
- **App releases no longer offers a range.** `ops_release_snapshots` is upserted per track, so it
  holds current state and no history; the route accepts a range and echoes it, and not one field
  in the response varies by it. The control is removed rather than labelled, and a `filterNote`
  says so where it was.

Two more came off later, for the same reason and after a spell of doing the other thing.
Happening now and What happened each declared an app control and an environment control, and
each then explained, in prose underneath the bar the registry had made the shell draw, that the
app control narrowed nothing and that Staging would be refused rather than answered. What
happened also offered a custom window whose one outcome was a refusal card. Each pane now gives
its own reason, because the two panes no longer read the same record: Happening now's job
lifecycle state is kept per job type and written by production workers only, so it has neither an
app nor an environment to narrow by; What happened's run record carries no client app or
environment column at all. No bar on this dashboard can supply a start and an end. All of it is
now declared `false` — or, for the
custom window, simply not listed — and one `filterNote` on each pane says why. Today needs no
note, because it has no control for one to stand in for.

What happened keeps its window, and since `GET /api/ops/runs` takes one, the window is now
*sent* rather than applied to what came back. That moves the pane from the answer-side half of
the guard below to the read-side half, where the value the operator picked is read out of the
request the pane made. It is the stronger of the two claims: a pane that narrows what it draws
can still have read everything, and a window that never leaves the page cannot make the figures
under it true.

That rule now has a guard rather than a reader.
`scripts/ops-registry-filters.test.mjs` boots every pane on the v2 bootstrap that declares a
filter, at every value
the shell will offer for it, and requires the value either to reach that pane's own read in a
field of the same name or to narrow what the page draws. It reads the call the pane recorded and
the DOM it wrote, never the pane's source text: a check that greps source pins the spelling
rather than the behaviour, and stays green the day somebody reinstates the defect in a different
one. It locks its own coverage as well, so a pane that gains a filter is red there until somebody
writes down how that filter is acted on. The converse — that a filter a pane does not declare
cannot be reached through the URL — is deliberately not asserted there: the shell pins every
undeclared filter before a pane sees one, so no mutation of a pane can turn that claim red. The
narrower shell-level claim that can fail — that a pane is offered exactly the filters it
declared and never one more — is held in `scripts/ops-shell-pane-v2.test.mjs`, and what the two
pane suites hold instead is what their own bar draws. Money is the single exclusion: its picker is the pane's own and not a
shell filter, so that file cannot bind it, and what the picker offers is proved in
`scripts/ops-spend-v2.test.mjs`, where the control is. The pane itself is on the v2 bootstrap
like every other — the `panes` block above is what says so.

Role differences surface in navigation affordances only at this stage. Settings is owner only,
so a non-owner sees it marked in the avatar menu and lands on a state that names the role it needs
rather than a destination that silently vanishes. The server enforces this independently; the
client renders a fact, it does not decide one.

## The guided tour

`assets/tour.js` explains the dashboard to the person using it. It is mounted by its own script,
after the shell says the page is up, so `assets/shell-pane-v2.js` carries no tour code:

- **About this page**, in the avatar menu, opens the steps for the pane on screen, at any time.
- **Take the tour** in the avatar menu walks every pane `assets/pane-registry.js` declares,
  in the order it declares them, and carries on to the next pane's page at the end of each.

Every pane's first step is made from its registry entry: its question, and what its filter bar
can and cannot do. The rest are one table in the file, keyed by the registry's pane keys. Each
names an anchor in the pane's own markup. When the anchor is on screen the step outlines it and
reads what it currently says; when it is not, the step says why, in the terms of the state the
pane is in. A figure's step says what it counts, its grain and window, where it comes from, and
what healthy and worrying look like. A control's step says what it does, who may use it, what
gets recorded and what cannot be undone. A role that may not use a control is told so instead of
being pointed at something that is not drawn for it, and an owner-only pane explains the
refusal card the shell draws in its place.

**The tour explains and never does.** It presses no pane control, submits no form and sends no
request; the only thing it can do is move to another pane's page.

**Where it stops is kept** in `localStorage` under `ops-tour-progress`: the pane, the step,
whether the dialog was open, and whether the tour was dismissed or finished. A reload brings an
open dialog back at the same step; a dismissed tour stays closed and the avatar menu offers to resume
it.

**Metric wording is quoted, not paraphrased**, where the metric definitions in the Aria monorepo
define the figure (`docs/ops/operations-dashboard-metric-definitions.md`). The quotes carry the
heading and the commit they were copied at, and `scripts/fixtures/ops-metric-definitions.excerpt.md`
holds the same paragraphs, verbatim, at that commit. `scripts/ops-tour-coverage.test.mjs` holds
every quote to that excerpt and requires every glossary term in it to be explained by some step.
What that cannot do is read the monorepo: a change to the definitions there is not seen here
until somebody copies it across and moves the pin. Figures that document does not define, such
as cloud spend and store tracks, say where they come from instead.

The same file holds the tour to the panes: every pane the registry declares has steps, every
step's anchor is on its pane once the pane has drawn its data, and every section a pane draws is
covered by a step, so a band added to a pane without a tour entry is a red run. What the dialog
does, from focus to what is remembered, is `scripts/ops-tour-dialog.test.mjs`.

Neither suite lays the tour out. To see it, run `.github/workflows/ops-tour-render.yml` from the
Actions tab. It runs `scripts/render-ops-tour.mjs`, which opens the tour from "About this page"
on every pane the registry declares, in both themes, at 1440x900 and 375x812, and photographs
every step of each pane's guide, plus the first dialog of "Take the tour" and the avatar menu's block that
offers it at each theme and width. The pictures and an index naming each one's pane, theme, width
and step are uploaded as the `ops-tour-render` artifact. It runs by hand, and on its own only for
a pull request that changes the workflow or its script. It is not a guard: it fails only when a
picture could not be taken, and what the pictures show is for a person to judge.

`shell-v2.html` has no tour. It is a picture of the design system with invented figures and no
registry behind it, so a tour there would describe numbers that mean nothing.

## The two understand panes

### Where their figures come from

Both panes read a live endpoint: Money reads `GET /api/ops/costs?range=`, and Usage detail
reads `GET /api/ops/usage?scope=&range=&env=`. Each builds its query from the control's
state at the moment of the call — the shell's bar for Usage detail, Money's own picker for
Money — so the request and what the operator chose cannot disagree.

The query is as load bearing as the path, and easier to leave off. Neither route refuses a
request that arrives without one: costs falls back to this month and usage to every app over
thirty days on production. A pane that set the endpoint and forgot the query would therefore
render a complete, confident answer to a question nobody asked.

A pane may still be pointed at a same-origin JSON fixture from a loopback page, which is how the
branches a live API will not produce on demand get looked at: a window billed in two currencies,
a reading stamped ahead of this clock, a covered span with holes in the middle.

The panes hold no figures of their own. Every label that names a service, a version, a group,
or a resource arrives in the response; nothing operational is a literal in these files. What is
static is the layout, the state copy, and the glossary, because a definition is not a
measurement.

### The response the panes read

Both read the transport's envelope, so the pane sees `payload.data`.

**Cloud costs** expects `range`, `asOf`, `publishLagHours`, `staleness`, `scopeNote` and
`availability` on every answer, and — only when `availability.state` is `ready` — `currency`,
`period`, `total`, a `views` object holding `category`, `resourceGroup` and `service` as
`{ label, hint, rows }`, and `daily`. `comparison` and `forecast` are each present or absent on
their own terms: a comparison only when a previous window was collected in the same currency,
and a forecast only when the period is still open, something has been billed, and the total is
above zero — so the only range that can carry one is `month`. `availability.state` is `ready`,
`unconfigured`, `disabled`, `not_published` or `mixed_currency`.

This paragraph used to name `budget`, `unitCosts`, `reconciliation` and `anomalies`, and to list
three availability states. The route sends none of those four fields and sends five states. The
v1 pane read all four and drew a budget meter, an anomaly card and a unit-cost strip from
whatever `undefined` produced, which is why they are gone from the remodel rather than
reimplemented: there was never an answer behind them. A figure this pane cannot source is an
issue to file, not a slot to fill.

`mixed_currency` has its own card rather than falling into either neighbour, because neither is
true of it. The route withholds the total when a period was billed in more than one currency, and
that is not a timing question ("normal in the first hours of a period") nor a configuration one
("cost reporting is not set up"): the spending was collected in full, in two currencies, and
cannot be added. The route names the currencies in its own `detail`, which the card renders,
because the response carries no `currency` when there is more than one.

The headline label follows the range in the answer rather than saying "Month to date" whatever
the window is. That was invisible while the pane had no endpoint and would have put those words
over a twelve month bill the day it got one.

**Usage detail** expects `asOf`, `window`, `coverage`, `apps`, `cohorts` and `features`.
`availability.state` is `ready`, `insufficient`, or `not_reporting`. `notReporting` names each
selected app that has no reading in the window, and those apps get no column. When the split
card or the empty card has an app missing for that reason, it prints the route's `detail` for
that app as sent, instead of calling it outside the selection. When the list is absent or empty,
the older copy stands. There is no `funnel`:
`OpsUsagePayload` has never carried one, and departure 9 below says why the pane stopped
drawing one.

The age on the band head is read from `window.rollupsComputedAt` and never from `asOf`. They
look interchangeable and are not: the route sets `asOf` to the window's exclusive end, which is
the last UTC midnight and is recomputed on every request, so an answer whose rollups last ran a
week ago still arrives with an `asOf` from this morning. `rollupsComputedAt` is the freshest
recompute behind the summed figures, and `null` when nothing has been computed at all — a
different statement from a timestamp that cannot be read, and the pane says each of them
differently.

`window` carries three separate facts about how much of the chosen span has figures behind it,
and the pane renders all three as statements about the *window*, never about a column, because
each is a union across the selected apps:

- `daysCovered` with `reportingStart` is the span that has ever been aggregated. A 90 day window
  opened today reaches back past the pipeline's own lifetime, and those earlier days are outside
  it rather than missing from it. Where the covered span is shorter than the window, the head of
  the first band says how much of the window that span reaches and from which day — `20 of 90
  days covered, from 31 Aug 2026` — beside the figures that are summed over it, because the range
  name alone says 90 days either way. **Covered**, never *stored*: the span is the distance from
  `reportingStart` to the end of the window, and the days inside it that carry figures are that
  distance minus `daysMissingRollups`, so on the answer above the pill says 20, the chart's name
  says `18 of 90 days with a reading` and the trend foot names the two gap days. It does not say *why* the span is short: that the rollups began on a
  particular day is a fact about the pipeline rather than about this answer, and a sentence
  explaining it is an argument, which the editorial rule keeps off the pane. Not a warning
  either — the route is explicit that partial coverage annotates the figures rather than
  replacing them.
- `daysMissingRollups` is the real gap: days at or after `reportingStart` that carry no stored
  figures. Those shorten the session and coverage figures and leave the live people figures
  alone, and the callout says so.
- `reportingStart: null` with `daysCovered: 0` arrives as `ready`, because the people figures are
  read live from accounts and can clear the reporting floor while not one day has been
  aggregated. The pane draws the live figures, and shows the figures counted from stored days as
  **not reported** rather than as zero. A zero there would say the apps ran and nobody did
  anything, which is the one reading the payload has ruled out.

Two conventions run through both, and both exist so a figure means the same thing on the pane
that it meant in the data:

- **Money is integer micro-units of the billing currency.** The pane divides once, at the
  moment of display. This is what lets Cloud costs *add up* its rows and compare the sum with
  the billed total exactly; a float sum over a few hundred daily rows does not reproduce an
  invoice, and a near miss is indistinguishable from a real gap. The comparison is therefore
  finer than the display: a gap smaller than one whole unit of the last decimal place shown is
  named in words rather than printed, because printing it would put three figures on screen that
  do not visibly differ by the amount the sentence beside them claims. The wording names no
  currency unit, since the billing currency is whatever the response says it is.
- **A rate is basis points, and it arrives with the denominator it was computed over.** No
  ratio is precomputed as a percentage, because a stored percentage is only correct for the
  exact window it was computed for.
- **A colour is a token name (`s1` to `s6`, or `muted` for a comparison line), never a colour
  value.** A raw colour from the response is the one way a figure can end up unreadable on a
  theme it was not picked against: brand cyan at full brightness measures about 1.3:1 on the
  light theme's white card. Anything outside that closed set falls back to the default series
  token, so the answer for both themes stays in the stylesheet, where it was measured.
- **A link is a relative path on this origin.** An `href` in the response is refused if it
  carries a scheme, if it is protocol-relative, if it holds a control character or whitespace
  anywhere, or if resolving it against the current page lands on another origin. The last two
  are what make the first two hold: the URL parser strips tabs and newlines before it reads a
  scheme, so `java<TAB>script:` reaches the browser as `javascript:`, and it treats a backslash
  as a path separator, so `/\evil.example/x` resolves cross-origin while looking relative. A
  refused link renders its label as plain text, so the sentence it belonged to is intact and
  only the navigation is withheld. The pages' content policy would already stop a `javascript:`
  URL from running; this keeps the guarantee next to the code that builds the link rather than
  in a meta tag somebody may loosen later.
- **A money figure is an object carrying integer `micros`, and nothing else counts as one.**
  A scalar `total: 0`, an array, or a string is read as no figure rather than as zero. On a
  pane about money a zero is a claim, and it is the one claim a missing field must not be
  turned into. Grouping rows read through the same rule, so a row whose `micros` is a string,
  `null`, `NaN` or `Infinity` makes the reconciliation *unavailable*: the pane says the rows
  cannot be checked against the bill rather than claiming they add up exactly with the
  unreadable row silently counted as zero, and rather than reporting a gap that is really a
  parse failure.
- **A timestamp is an ISO string in one of three shapes, and anything else is absent.**
  `YYYY-MM-DD`, `YYYY-MM-DD[T ]HH:MM[:SS[.digits]]` (read as the UTC the pipeline meant, with
  fractional seconds of any length), and the date-time shape carrying `Z` or a `+/-HH:MM` or
  `+/-HHMM` offset; the designator belongs to the date-time shape only. A `Date` instance is
  accepted too.
  Two normalisations run before the shape is matched, and both are narrow on purpose. A single
  space between the date and the time stands in for `T`; any later space leaves a shape none of
  the three match. And a lowercase `t` in that separator position, or a lowercase trailing `z`,
  is folded to uppercase, because the shapes the engine is required to read as UTC are the
  uppercase ones, so matching a lowercase designator and then passing it through unchanged would
  hand exactly the strings this guard exists for back to engine-decided parsing. The fold is
  anchored to those two positions only: it does not touch a lowercase letter anywhere else, so
  `2026-07-31Tz06:00` and the like still fail the shape and are absent.
  Everything else, including `null`, `0` and strings the language would happily parse such as
  `Jul 31 2026 06:00` or `12/25/2026`, renders the "the time of this reading was not reported"
  sentence. The shape is checked before `new Date` sees the string, not after: `new Date(null)`
  is the epoch rather than an invalid date and would print 1 Jan 1970 with an age of half a
  million hours, and a non-ISO string is parsed as *local* time, which formatted back out with
  `getUTC*` and labelled UTC gives every operator a different stamp for the same payload and,
  either side of the date line, a different day.

### Two rules the panes enforce rather than assume

**A rate whose denominator is under 50 is not drawn.** The floor is applied on the surface, to
every rate the panes draw *over a group of people*, whether it arrives as a numerator and a
denominator or already computed, and whether the payload labels it a rate or a decimal: what
makes a figure subject to it is the denominator travelling with it, not the label. A rate that
arrives with no denominator at all is not drawn either, because a base nobody reported cannot
be known to clear the floor. With a group smaller than 50, one person moves the figure by
several points and the reader has no way to tell that from a change. Every suppressed figure
says the size of the group it was refused for, or says plainly that the size is unknown, and
offers the raw counts, which are always safe to show.

Two figures are deliberately outside the floor, because neither is a rate over people: coverage,
which is the share of an app version's own sessions that report an event, and unit cost, which
is money. Both are labelled for what they are, and coverage that was never measured says so
rather than drawing a percentage.

**Every cost figure carries the moment it was true.** Cost data is never live; billing publishes
on a cycle. The "as of" stamp is on every state that shows a figure, including the ones that
show no total, and a reading that is behind is labelled as behind, with the reason, rather than
quietly replaced by nothing. Losing the number is worse than knowing it is a few hours old.

Two details that are easy to get wrong and are therefore fixed in code. A timestamp with no
timezone designator is read as the UTC the pipeline meant, not as the operator's local time,
because parsing it locally and then formatting it back out as UTC produces a stamp that is
wrong by the reader's own offset. And a reading stamped *ahead* of now is reported as two
clocks disagreeing rather than clamped to fresh, since a future reading is the one kind of
staleness nobody thinks to look for.

**People who have not turned on usage analytics appear in no figure here.** That is not a filter
this client applies. Their activity is never recorded in the first place, so there is nothing on
this side to leave out, and nothing to get wrong.

### Looking at the states before the data exists

Because neither read API is published, the ready, insufficient, and stale renderings would
otherwise be unreviewable until it is, which is the wrong way round: the rendering is what is
being reviewed now. So a pane can be pointed at a same-origin JSON document holding one response
envelope, by setting `ops-pane-fixture-analytics` or `ops-pane-fixture-spend` in `localStorage`
to its path. Honoured only when the page itself is served from a loopback address, exactly like
the API base-url override, so a deployment on the real origin can never read one, and only when
the stored value is a relative path, so same-origin is enforced by the code that reads it rather
than only by the page's `connect-src`.

The pane that has no data yet says so, and says it without a promise it cannot keep: the state
tells you the reporting behind it is unbuilt and that the release which builds it points the
pane at it. It does not claim figures will appear "without another release", and the reason is
not that the routes are unnamed. Every `pane-*.js` in the tree has a line here, and the line is
every `/api/…` string literal that file spells:

```claims id=pane-read-endpoints
pane-alerts.js = /api/ops/alerts/problems, /api/ops/alerts/problems/, /api/ops/alerts/rules, /api/ops/alerts/rules/
pane-analytics.js = /api/ops/growth, /api/ops/releases, /api/ops/summary, /api/ops/usage
pane-commissions.js = /api/ops/commissions
pane-data.js = (no route literal)
pane-delivery.js = /api/ops/costs, /api/ops/runs, /api/ops/seval/admin/reviews/queue, /api/ops/summary
pane-evaluations.js = /api/ops/seval/admin/datasets/, /api/ops/seval/admin/overview, /api/ops/seval/admin/scenarios/, /api/ops/seval/operations
pane-health.js = /api/ops/costs, /api/ops/moderation/reports
pane-jobs-live-v2.js = /api/ops/jobs
pane-overview.js = /api/ops/costs, /api/ops/growth, /api/ops/summary, /api/ops/usage
pane-registry.js = (no route literal)
pane-releases.js = /api/ops/releases
pane-review-admin.js = /api/ops/seval/admin/reviews/adjudications, /api/ops/seval/admin/reviews/items/, /api/ops/seval/admin/reviews/labels, /api/ops/seval/admin/reviews/queue
pane-run-history-v2.js = /api/ops/runs
pane-schools.js = /api/ops/schools, /api/ops/users/lookup, /api/public/schools/
pane-spend.js = /api/ops/costs, /api/ops/summary
pane-status.js = /api/ops/alerts/problems, /api/ops/alerts/rules, /api/ops/jobs, /api/ops/runs
pane-ugc.js = /api/ops/moderation/reports, /api/ops/moderation/reports/
pane-usage.js = /api/ops/usage
pane-users.js = /api/ops/guardian-links/, /api/ops/users/, /api/ops/users/lookup
pane-wearables-v2.js = /api/ops/wearable-sync
```

A backend publishing `/api/ops/usage` or `/api/ops/costs` changes nothing on its own, because a
fixture is read only from `localStorage` on a loopback origin and a pane pointed at one is not
pointed at the route. The README said the two fixture-capable panes' `endpoint` values were both
`null`, which was false against both files at the head that said it.

The block is a **literal scan**, not a call graph. A pane that builds a URL by concatenation
shows the prefix it spells — `/api/ops/users/` and `/api/ops/alerts/problems/` are that, not
routes of their own — and a route named only in a comment would appear here too. What the block
does guarantee is that no pane leaves the list: a file with nothing matched says
`(no route literal)` rather than dropping out, which is how the first spelling of this block hid
three panes that do name routes. Whether a named route is ever *called*, and by what, is not
decided here.

## The Settings pane

Settings is owner only. It used to say here, and in the tour above, that it is "the one pane that
can change something". That was false when it was written: Problems acknowledges and closes
problems, People reveals a masked field, and Aria quality posts an evaluation. Derived rather
than asserted, from the HTTP method each file spells:

```claims id=write-capable-assets
ops assets naming a write method = job-actions-v2.js, login.js, pane-alerts.js, pane-commissions.js, pane-evaluations.js, pane-review-admin.js, pane-run-history-v2.js, pane-schools.js, pane-ugc.js, pane-users.js, session.js, settings.js, setup.js
of those, pane scripts = pane-alerts.js, pane-commissions.js, pane-evaluations.js, pane-review-admin.js, pane-run-history-v2.js, pane-schools.js, pane-ugc.js, pane-users.js
```

`settings.js` is the v1 script, `job-actions-v2.js` is the shared cancel/retry helper, and
`session.js` is the transport every one of them calls through; `login.js` and `setup.js` are the
two pages outside the shell. The line is per file and not per call site — it reads the HTTP method
a call site spells, so a file keeps its place until its last write method goes, and says nothing
about whether any of those calls is reachable or authorised. What is true of Settings is
narrower and worth being exact about: It runs on the v2 shell: `settings.html` loads `aria.css`,
`shell-pane-v2.css` and `pane-settings-v2.css`, and registers through `definePane`. The v1
`settings.css` is gone with it.

**Seven areas, and all seven are read from the API.** Administrators, active sessions,
the access record, sign-in windows, data retention, cost categories and outside connections come
from the API. If a future card has no endpoint to read or write, the pane still has to say which is
which, and it says so three times over, never once in colour alone:

1. **The word.** Every card head carries a source chip reading either `Live` or `No API yet`.
   Both chips are the same neutral ghost pill, so the distinction survives a reader who cannot
   tell two tints apart.
2. **The surface.** A card with nothing behind it is flat, dashed and hatched, with none of the
   lit top edge that makes a live panel read as a raised object.
3. **The figures.** A card with nothing behind it prints **no numeral at all** — not a count, not
   a window length, not a date. It says which of "not built" and "not reported" applies, and what
   stays true regardless. A number nobody can check is indistinguishable from one that came from
   somewhere, so there are none.

A live card also carries `data-endpoint` naming the path it was filled from, and
`scripts/ops-settings-v2.test.mjs` holds the partition in both directions: every card marked
`data-source="live"` names an endpoint the pane actually requested on that boot, every card marked
`data-source="static"` names none and contains no digit. Moving one card across the boundary fails
the suite.

`Stadiora/Aria#11214` is the issue that moved Outside connections across that line. Until the
matching backend deploys, that card shows a degraded "could not be read" state, not a fake empty
table. `Stadiora/Aria#11601` moves Sign-in windows across it: the card reads
`GET /api/ops/settings/sessions`, writes `PUT` to the same route, and maps server errors to fixed
copy. `Stadiora/Aria#11513` moves Cost categories across the same line. It reads
`GET /api/ops/settings/cost-categories`, writes `PUT` and `DELETE` on
`/api/ops/settings/cost-categories/overrides`, and shows fixed error copy instead of backend
error text. `Stadiora/Aria#11521` moves Data retention across the same line. It reads
`GET /api/ops/settings/retention`, writes `PUT /api/ops/settings/retention/:windowKey`, and uses
fixed error copy instead of backend error text.

**What the live half does.** Each account's role, status, last sign in and current session expiry;
every live session with who holds it, when it started, when it was last used and when it ends; the
access record, newest first, with paging and an export; sign-in window settings from
`GET /api/ops/settings/sessions`, which set the session ceiling and fresh-auth window;
data-retention windows with fixed windows locked and configurable windows editable; the
cost-category mapping that Cloud costs uses; and outside connection state from
`GET /api/ops/integrations`, including the last successful run and its age. Shortening a retention
window requires the server's typed phrase and says the next nightly pass deletes older rows.
Cost-category edits choose one of the five server-reported categories and either the resource-group
service line or the service everywhere. Saving sends the row version the pane read, and a stale
answer reloads the card instead of reporting success. Revoking asks first, requires a written
reason, sends that reason, and reports what the server answered rather than what was asked for. The
record is reloaded beside the change, so the entry describing it is on screen next to the thing it
describes.

**Four facts the restyle is not allowed to lose**, because each one is the difference between a
settings change and an incident:

- The access record is **append only**. Nothing on the pane can edit or delete an entry, including
  an owner. Export is the only write path and it writes a copy.
- Sessions end at a **hard ceiling, not an idle timeout**. Revoking signs that browser out on its
  next request. The Sign-in windows card reads the owner setting and default, never the raw seconds
  behind the re-auth window. Shortening the session ceiling asks first, because sessions older
  than the new limit end on their next request. Lengthening does not extend sessions already live.
- Retention windows split into **configurable** and **fixed by policy**, and the fixed ones say
  why they are locked: they record who looked at an athlete. **Shortening a configurable window
  deletes rows on the next nightly pass** — it is not a filter on what is read back.
- **Three fixed roles**, and there is no custom permission set.

**Nothing here is a permission check.** The pane draws what the role in hand can do, and the
server re-reads the account row on every request and refuses independently. A control drawn for
somebody who may not use it is a cosmetic bug; the server's answer is the one that counts, and it
is the one shown. The pane is `roles: ['owner']` in the registry, so every other role gets the
shell's named refusal rather than a blank pane, and the pane module is never asked for a pane at
all — nothing here reads anything until `definePane`'s callback runs. The test asserts both
directions, because a gate that refuses everybody passes a test that only checks refusals.

**The export covers what is loaded**, which is what the button says. There is no server-side
export, and a button labelled "export the record" that quietly sent one page of it would be a lie
about the record people are meant to be able to check. Cells that begin with a character a
spreadsheet reads as a formula are prefixed so that opening the file cannot run anything: two
columns of that export carry text somebody else wrote, including the address submitted on a
refused sign in.

**Where the pane departs from `docs/mocks/ops-dashboard-v2/settings.html`:**

- The mock's band is called *Audit log*; here it is the **Access record**, which is what
  `pane-users.js` and the rest of this README already call the same thing. One name for one
  record.
- The mock's audit band note reads `kept 7 years`. The retention route reports that as
  `at least 2,555 days`, so the pane prints the floor rather than the mock's rounded prose.
- The mock has only a `Sessions expire in 30d` pill. Here session length and the password
  confirmation window are a live card, because the owner can change both. A fallback answer says
  defaults are in force rather than inventing a saved setting.
- The mock's Data retention card prints `7 years`, `Life of account`, an `Applied nightly at
  03:00` chip and an `Aggregated rollups` row. The live route reports no schedule and no rollup
  window, so the pane prints only the windows it received and uses `Kept permanently` for
  account-life rows.
- The mock's twelve-row role matrix is not built. It is an unverifiable claim about server
  behaviour rendered as a table that looks like data, which is the failure the source chips exist
  to prevent; the three roles it described are stated once, under the table whose Role column they
  explain.
- The mock's disabled **Invite** button is not built. There is no invitation endpoint, and a
  control that changes nothing is worse than no control. The card foot says where accounts come
  from instead.
- Sessions show **no IP address and no user agent**. The mock shows a coarse region, which nothing
  here can derive; printing the raw address instead would widen what a world-readable pane's
  screenshots can leak for no operational gain. Both fields stay in the CSV export, where the
  audience is an owner who asked for them.
- There is **no filter bar**. The registry gives Settings no scope, range or environment, and the
  shell draws a bar only for the filters a pane's own reads can honour.

## The Aria AI panes

Aria AI is three pages on the v2 shell, one h1 and a row of tabs: **Delivery**
(`delivery.html`), **Human review** (`review.html`) and **More** (`evaluations.html`). Each loads
`aria.css`, `shell-pane-v2.css` and its own sheet. The registry gives all three the same
`heading` and `headIcon`, so the top bar reads "Aria AI" with a violet sparkle on each tab, and
Delivery puts the date and its `Updated` time in the slot the other panes use for the date.

**Delivery** answers "is the AI working?" from three reads: `/api/ops/summary` (jobs worked and
failed), `/api/ops/runs` (what finished, hour by hour), `/api/ops/costs` (the AI line of the
bill) and, for owners, operators and viewers, `/api/ops/seval/admin/reviews/queue`. Nothing is
drawn from a figure the API did not give:

- **Worked** is `completed` out of `completed + failed`. A cancelled run is neither.
- The **chart** and the **By job** table are drawn only from a complete list: `truncated` is
  false, the list holds as many runs as the summary counted, the window is exactly 24 hours and
  every run has a finish time and a type. Otherwise the box says which of those is missing.
- The **change since last week** shows only when the week before was fully reported. Otherwise
  it says how many of the 7 days were.
- **Cost** is this month's AI line, or last month's when this month is not yet published. It
  names the days the bill covers from the bill's own `actualThrough` ("Oct 1–7", or the month
  once it is billed to its last day), because the page's `Updated` time is the summary's and the
  bill is a different read. When the bill's collector has failed, is switched off or its
  figures are more than twice the bill's own `publishLagHours` old, a line beside the amount
  says so, in the words the Money pane uses ("Collection failing, showing the last good
  figures", "N hours behind").
- **Human review** lists three open items at most, with "See all" for the rest, and prints a
  plus on the count when the queue was capped or only partly read.
- Each read fails on its own with its own retry, so one failure does not blank the page.

**Human review** is a list of answers waiting for a person. Each row is the question being
judged, its area and whether anyone has rated it or reviewers disagree. Review opens one answer
with its sources, what to judge it on and the ratings already given; a person rates it, or
settles a disagreement after seeing the other ratings. The queue rows stay short; the opened
answer shows the outcome digest and the criterion digest in full, because they name the exact
versions being rated and the request carries them. Every action and field there is at least 44px
tall and every line of text at least 14px, which
`scripts/ops-review-controls-rendered.test.mjs` measures in Chrome at 390px and 1536px.

**More** holds the tools an operator uses less often, under plain names: the scenario
catalogue and its runs, checking a dataset declaration, putting evidence into quarantine, the
qualified approval handoff and admitting synthetic evidence. Where each moved from: *Dataset
tools* is the dataset declaration check, *Scenario catalogue* and the run list are the
catalogue and runs, quarantine, approval and admission are unchanged. Role gates are unchanged:
reading a prompt is owner-only, quarantine needs an operator, admission needs an owner, and the
backend still decides each request.

The page used to end with a drawing of a scoring harness filled with made-up figures, stamped
"Invented figures". It, the stamps and the banner are gone with the figures. Nothing replaced
them, and `scripts/ops-pane-evaluations.test.mjs` asserts that no preview, stamp, meter or
two-decimal score has come back.

**What the working forms do.** Validation takes an input object containing `datasets` and
`fixtureDigests`; the page supplies the operation envelope. The server returns manifest digests
or field paths and reason codes. Editing the input clears the old result. Validation stores no
dataset, inspects no referenced bytes, verifies no qualification and grants no evidence access or
release approval.

Owners and operators see the quarantine form and can submit it. The pre-submit copy says the
backend decides availability, quarantine answers only when private storage and authority settings
are configured, and a refused request changes nothing except the refusal shown on the pane. The
page still never describes quarantine as admission, evaluation consent, training consent, export
permission, or proof of de-identification. A viewer is told in a named block that the import needs
operator access, rather than being shown a gap where a form was.

Approval lookup, request and decision forms also stay enabled. Their pre-submit copy names the
recorded decision: under ADR 0040, approval actions stay closed until an external qualification
issuer exists. The page cannot grant qualification; it submits and renders the backend response.

Owners also see the admission form. It submits only synthetic admission metadata and approval
identity, never raw bytes or a caller-supplied target digest. The success receipt is headed
`Admitted, no access granted`; denial and stale-binding errors keep the backend's reason visible.

The retention field shows the browser's local timezone and submits UTC. Its default starts
30 elapsed days ahead and uses the offset at that future instant, including DST changes,
rather than writing UTC clock text into a local-time input. The control has minute precision:
seconds and milliseconds are omitted. A repeated fall-back hour cannot encode which occurrence
was intended; native JavaScript parsing selects the earlier occurrence, so this is not an exact
instant round-trip for the later occurrence. Manual edits still use the displayed local time,
and the future-date and 90-day retention bounds are unchanged.

**Where the pane departs from `docs/mocks/ops-dashboard-v2/evaluations.html`:**

- **The mock's scoring harness is not built.** It was a drawing: a banner, stamped bands, a
  score table, meters and a version list, all with made-up figures. There is no scoring code,
  endpoint or stored score behind it, so the page ends with the real tools and nothing else.
- **The pane is the third tab of Aria AI**, named More, and the page title is the shared
  "Aria AI". The tools keep their forms and gates; only their titles are plainer.
- **The page draws no filter bar.** The registry gives this pane no scope, range or
  environment, and with no note to print the shell draws nothing where the bar would be.
- **An admission receipt carries no chip.** Its heading says what happened,
  `Admitted, no access granted`, and the quarantine receipt's heading says the same in its own
  words. A status chip beside a receipt repeated the heading.

## Departures from the approved mocks

`assets/ops.css` is the mock stylesheet with these changes. Read the list as the record of the
v1 stylesheet: `ops.css` is now loaded by `login.html` and `setup.html` only (the block under
Layout is where that is read off the pages), so an item below saying "every page" or naming a
pane page is describing what that rule reached while the panes were on it. The v2 sheets carry
those panes now.

1. **No Google Fonts `@import`.** The font stacks are unchanged, so anyone with Fira Sans or
   JetBrains Mono installed sees the intended faces and everyone else falls back cleanly.
   Nothing is fetched from a third party.
2. **Mock-only rules removed**: design commentary, the preview-state switcher, the notes toggle,
   and the `--note-bg` token that only they used.
3. **`--mono` gains `Consolas`** before the generic `monospace`, so Windows has a real fallback.
4. **Dark `--text-3` moved from `#667484` to `#8593A2`.** The original measured 3.35:1 on
   `--surface-3`, its worst rendered pairing at the time, and 3.93:1 on a card. It
   needs 4.5:1, because it carries metadata, table headers, filter labels and placeholder text,
   all of which are text. What the new value clears is not typed here — it is measured from the
   shipped token against the **surfaces** of that same block, named below rather than counted, so
   a surface renamed or added is a red run and not a number that still reads 5. Every other
   opaque token in the block is named on the last line for the same reason: a new one belongs to
   one list or the other, and until somebody says which, this is red. The figure that used to sit
   in this sentence disagreed with the comment on the token itself by 0.05:

   ```claims id=dark-text-3
   --text-3 in ops.css's dark :root = #8593A2
   surfaces it is measured against = --bg, --surface-1, --surface-2, --surface-3, --surface-hover
   worst pairing = --surface-hover #1E2833 at 4.76:1
   clears 4.5:1 on every one of them = true
   every other opaque token in that block = --ai, --border, --border-strong, --brand, --brand-bright, --control-border, --control-border-hover, --crit, --cta-end, --info, --ok, --s1, --s2, --s3, --s4, --s5, --s6, --text, --text-2, --text-3, --text-inverse, --warn
   tokens in that block this cannot read as a flat colour = --glow, --ink-mix, --scrim, --shadow-1, --shadow-2, --shadow-3, --tint, --tint-line, --tint-soft, --topbar-bg
   later :root rules redeclaring any of them = (none)
   ```

   Every custom property that block declares is on exactly one of those three lines, under
   whatever name CSS allows — `--panel_bg` and `--PanelBg` are legal custom properties and used
   to fall through a `[a-z0-9-]` name class into none of the lists. A colour is resolved from its
   **value** rather than matched by its spelling: `#abc`, `#AABBCC` and `rgb(170, 187, 204)` are
   one colour here, where the block once read only the six-digit hex and a surface written any
   other way was measured against nothing. A property declared twice in that rule resolves to the
   **last** declaration, as it does in a browser. The surfaces are the tokens named `--bg` and
   `--surface-*`, spelled exactly that way; anything else opaque is named on the second line, so a
   surface introduced under some other name is a red run rather than a silent omission. The fourth
   line exists because `ops.css` declares `:root` more than once and a later one wins: a token
   redeclared below this block would not be the colour measured above.

   What it does **not** answer is where the ink lands: `--topbar-bg` and `--scrim` are `rgba()`
   and composite over whatever is behind them, so no arithmetic over this block can judge the
   pairing a translucent bar produces — which is why they are named on the third line rather than
   quietly dropped. `check-ops-contrast.mjs` measures the rendered pair in a browser, and that is
   the oracle for it.
5. **A new `--cta-end` token** ends the primary-button gradient. White on the light theme's
   `#0092AE` measured 3.67:1; `#007A93` holds 4.99:1. Splitting it from `--brand` darkens the
   button without darkening every tint derived from the brand. Dark mode is unchanged, because
   dark `--cta-end` is identical to dark `--brand`.
6. **New `--control-border` and `--control-border-hover` tokens** outline interactive controls.
   WCAG 1.4.11 asks 3:1 of the visual information required to identify a user interface
   component, which is a text field's outline. The mock's `--border` gives 1.22:1 against the
   field it outlines, and its `--border-strong` hover gives only 1.58:1, so hovering a control
   erased what little boundary it had. Rest measures 3.53:1 dark and 3.40:1 light against the
   control fill; hover measures 5.33:1 and 5.03:1, so hover is now more identifiable than rest
   rather than less. `--border` itself is left exactly as the mock drew it, because a rule
   between two paragraphs is not a component.
7. **The switch grew from 34x19 to 40x24** to clear the 24x24 minimum in WCAG 2.2 SC 2.5.8, and
   became a real `<input type="checkbox" role="switch">` so that its `<label>` is clickable.
8. **Real semantics** where the mock used inert markup: headings are `h1` to `h4` in order and
   take their size from a class, tabs are a `role="tablist"` with arrow-key support, and both
   overlays trap focus, close on Escape, restore focus, and make the background inert. Overlays
   stack, and the stack has two rules that matter to a keyboard user. Only the top overlay acts
   on a key, so one Escape closes the confirmation and leaves the drawer under it. And an overlay
   asked to close while something is open above it comes down when it is the top again, rather
   than restoring the background from underneath an open dialog. A confirmation whose action is
   in flight refuses Escape and the scrim for that window, the same window in which its buttons
   are disabled, and re-arms all three together if the action fails.
9. **The per-page `<style>` blocks the mock gave the understand panes became classes**, because the
   pages allow no inline style. Two consequences worth naming:
   - Lengths that come from data (a bar's width, a cell's tint, a swatch's colour) are set
     through the CSSOM, never as a style attribute. That is not a workaround, it is the only
     path the policy leaves open: `style-src 'self'` refuses `setAttribute('style', ...)` and
     always has, while a CSSOM property assignment is not an inline style declaration at all.
     Anything passed through the shell's `h()` helper as a `style` key would be silently
     dropped, which is worth knowing before writing the next pane.
   - The mock's `.seg` view switchers became real tablists. A control that swaps the panel
     beneath it is a tab pattern rather than a toggle, so it is driven by `aria-selected` and
     inherits the shell's arrow, Home and End keys.
10. **A `[hidden] { display: none !important }` rule.** The user-agent rule for `hidden` is a
    bare attribute selector, so any class carrying `display` outranks it and the hidden thing
    stays on screen. Every collapsible block and every tab panel on these panes is switched
    with the attribute, so the rule is load bearing rather than defensive.
11. **Callout fills are mixed into `--surface-1` rather than into transparency.** This closes
    two of the contrast debts recorded below; see the note under that table.
12. **A card head wraps below 860px**, dropping its view switcher onto its own line instead of
    squeezing the title into a column a word wide.
13. **`.btn-primary:hover` restates its own background.** Without it `.btn:hover` wins on
    specificity and repaints a primary button with the plain hover fill while `.btn-primary`
    keeps the inverse text colour: white on pale grey, 1.2:1, so the label vanished under the
    pointer that was about to click it. This is not a pane-scoped fix and it is not a token
    change; the sign-in button is the one it was found on.
14. **Gone: the two ship and support panes darkened the light-theme status ink**, scoped to
    those two pages. That block was deleted from the end of `ops.css` in `aria-website#74` when
    App releases and Look up a user moved to the v2 layer and stopped loading this stylesheet;
    the arithmetic it was computed from is kept in the historical record below.
15. **A sideways-scrolling wrapper needs to be positioned.**
    `overflow-x` clips only a descendant whose containing block is the wrapper, and an absolutely
    positioned one resolves that to the nearest **positioned** ancestor. Left static, an
    `.sr-only` span inside a table wider than a phone resolves past the wrapper, escapes its
    clip, and extends the document's scroll width: the table scrolls inside its card and the
    whole page scrolls sideways with it. `position: relative` puts the containing block back
    where the clip is.

    This item used to say the declaration was "on every page". It was not, until
    Stadiora/Aria#10706 repaired the last static v2 wrappers. Where it is, derived from the
    sheets by finding each box through its own `overflow-x` rather than by class name:

    ```claims id=scroll-wrapper-position
    ops.css .table-wrap = position: relative
    pane-alerts-v2.css .scrollx = position: relative
    pane-alerts-v2.css .ugc-preview = position: relative
    pane-commissions-v2.css .cm-scroll = position: relative
    pane-jobs-live-v2.css .u-scroll = position: relative
    pane-releases-v2.css .tbl-scroll = position: relative
    pane-run-history-v2.css .rh-content-region = position: relative
    pane-run-history-v2.css .tbl-wrap = position: relative
    pane-settings-v2.css .tbl-wrap = position: relative
    pane-usage-v2.css .u-scroll = position: relative
    pane-wearables-v2.css .u-scroll = position: relative
    ```

    `.table-wrap` is the **v1** wrapper, declared in `ops.css`, which since the remodel only
    `login.html` and `setup.html` load and neither of them draws a table. The last static v2
    wrappers were repaired under Stadiora/Aria#10706, and
    `scripts/ops-scroll-wrapper-position.test.mjs` now fails on any sideways scroller a sheet
    leaves unpositioned, and on any block of CSS its parser cannot read. The block is derived from the
    sheets on every run, so read the answer off it rather than off this sentence.

    This item used to add "no pane ships such a span today". That was false, and it was false in
    the most expensive way — a reassuring sentence nobody re-derived. Panes ship them:

    ```claims id=sr-span-classes
    absolutely positioned screen-reader classes = aria.css .sr, ops.css .sr-only, pane-health-v2.css .job-head, pane-health-v2.css .run-head
    ops assets drawing one = aria.js, operate.js, pane-alerts.js, pane-analytics.js, pane-data.js, pane-delivery.js, pane-health.js, pane-releases.js, pane-spend.js, pane-status.js, pane-usage.js, pane-users.js, pane-wearables-v2.js, settings.js, shell-pane-v2.js, shell.js
    ```

    Health's job and run tables hide their header rows the same way on a phone (`.job-head`, `.run-head`),
    and neither table sits in a sideways scroller, so there is no wrapper for the row to resolve past.
    `pane-status.js` draws the `.sr` text for the problem rows that Today and Health share.
    `pane-alerts.js` puts a `caption.sr` inside `table.tbl` inside `div.scrollx`; `pane-releases.js`
    does the same inside `div.tbl-scroll`, and `pane-users.js` puts one on its access table, which
    sits in no wrapper at all. Of those wrappers, Releases' is positioned and Alerts' `.scrollx` is still static in
    the block above, so for that one the containing block of the caption is not the wrapper. Nothing is broken on screen anyway, for a reason this item had never stated: a
    1px-wide clipped caption's static position is the table's left edge, so resolving past the
    wrapper adds no scroll width to the right of anything. That is a claim about layout, not
    about text, and it is **not derived here** — `scripts/check-ops-narrow-overflow.mjs` is the
    oracle that would catch it if it stopped being true. The gap stays open because a span whose
    static position is *not* at the left edge would escape, and nothing in this tree stops one
    being added. Tracked as `Stadiora/Aria#10706`.

    **Not covered here.** The original item carried measured figures — a document scroll width
    going from 375px to 1118px on Settings and to 434px on App releases with the declaration
    deleted at run time. Those were taken against the v1 `.table-wrap` before the panes were
    remodelled, and nothing in this tree reproduces them: the sheets those panes load today
    declare no `position` to delete. They are gone rather than restated, because an unreproducible
    number in a departures record is the defect this file was just corrected for.

16. **A filter-bar note wraps.** `.badge` is `nowrap`, which is right for a chip and wrong for
    the sentence a `scopeNote` or `filterNote` puts in the bar. A flex item will not shrink
    below unbreakable content, so on a phone the note was wider than the bar and pushed the
    document sideways with it: `/ops/alerts.html` measured 385px against a 375px viewport on
    the "Problems are production only" note. `.filterbar .badge { white-space: normal; }`
    lets it take a second line. Same repair as item 12 and the same reasoning as item 15 — a
    row wraps or scrolls inside its own container, and the page never scrolls sideways.

    Worth knowing for anything measured this way: **font metrics differ per platform**. That
    375px overflow reproduces on Linux and not on Windows, where the same sentence renders
    narrow enough to fit. It was found by the check in `scripts/check-ops-narrow-overflow.mjs`
    running in CI, after a local run of the same commit had passed.

### Today on v2: where the page departs from the mock

The approved design is the Today pair in the R54 set, `T-desktop` and `T-phone`. The page follows
its structure, its order, its colours and its rule that every figure is a doorway into the page
that owns the question. The mock is a still picture with hand-written sample text and the page
writes its words from the answers, so wording, exact dates and the chart ceilings differ in more
places than are listed here. The list is the departures that carry a decision, read as "these are
on purpose and here is why", not as "everything else is identical".

1. **"Most paying in 8 weeks" is drawn only when it is earned.** The tile needs the verified
   paying count for each of the last 57 UTC days, which `GET /api/ops/growth` sends as
   `payingSubscribers.daily`. It is drawn when the last of those days is **strictly** higher than
   each of the 56 days before it, and the tile prints that day's count. The live
   `payingSubscribers.current` count is read at request time, is not one of the 57 snapshots, and
   neither decides the record nor appears on the tile. In no other case is it drawn: a tie, a
   count that was beaten once, one day
   nobody counted, today unread, fewer than 57 days, an older backend that sends no `daily`, a
   read that fails and a route that is not deployed yet all leave the tile out, and nothing takes
   its place. Nothing is approximated from the weekly samples. The tile has no line under its
   label, as in the mock. The strip draws the tiles that are earned, in the mock's order (best
   mobile day, most paying, more AI runs), so it can be three wide, two, one, or absent. The
   growth read is not one of the reads the page stands on, so its failure hides this one tile and
   says nothing.
2. **The health line has a state the mock does not.** "No alert destination set" is drawn when
   nothing is in a position to notice, before "No critical issues" can be claimed. The order is
   critical, capped, rules unread ("Checks unread"), untrusted, no destination, then none. Only
   the last of those carries the check-coverage line beside it.
3. **Health is a pulse glyph and Money is a coin**, where the mock draws a heart and a database.
   The brand mark is the existing arrow glyph rather than the mock's cyan dot.
4. **No drawer.** The phone navigation is the bottom bar. Growth, Aria AI and Health's other
   pages each carry a row of sibling pages under the title, because five destinations hold twelve
   pages. Health's own page does not: its cards link to the others.
5. **The rail foot is a plain avatar and a first name, with no caret.** The account menu is in the
   top bar, which is also where the tour's entries moved to; the account button is a rounded
   rectangle around the round avatar.
6. **The AI bar is drawn from counts and prints no percentage**, and is hidden on the phone. The
   "Happening now" notches are tally ticks, not a gauge.
7. **The people delta is an absolute difference**, not a rate, so an absent comparison is shown as
   absent rather than as a percentage of nothing.
8. **A problem row's owner is "Someone is on it"** with a generic glyph: the session layer masks
   `acknowledgedByEmail`, so a name is not available to draw.
9. **On the phone the "Last 24h" line is separate from "24 / 25 worked"**, and the Cloud spend tile
   hides the daily average and its link.
10. **The top bar's sub is the date and "Updated HH:MM UTC"**, drawn from the summary's
    `generatedAt`, not the registry's question. The question stays in the registry for the tour.
    Growth and Health do the same with a date alone (`datedHead`). **Problems and Human review**
    draw their title with no line beneath it (`plainHead`), because a question the title already
    asks is the page saying the same thing twice. A pane with neither flag keeps the registry's
    question under its title; the mock does not say otherwise for those, so they are untouched.
11. **Dark is the default whatever the operating system prefers.** A stored light choice wins.
    `--cyan` moved from `#22d3ee` to `#00e5ff`, the heaviest font weight from 650 to 640, and
    the dark `--emerald-ink` and `--rose-ink` one step lighter.
12. **The tour dropped two Overview steps**, "App version" and "Not drawn here", because the
    page no longer draws what they explained.

Everything the mock draws that nothing behind the page can answer is simply absent rather than
faked: no service-health chips per component, no uptime, no latency percentiles, no adoption or
crash-free meters, no auto-refresh. Nothing here polls.

### App releases on v2: where the pane departs from the mock

`docs/mocks/ops-dashboard-v2/releases.html` in the Aria monorepo is the approved design. The
pane follows its structure — the four-rung pipeline, the version-share band, the store card with
its age attached, the health comparison — and the rules its README calls normative.

As with Today above, this is **not a complete diff** and does not claim to be. It names the
departures that carry a decision.

The pane's one claim comes first, because most of the list follows from it. A version sitting at
20% of the field **because the Play rollout is staged at 20%** is a different fact from a version
stalled at 20% **because nobody is updating**, and the two are answered by two different figures
that are never merged: `track.rolloutBasisPoints` is what the store is releasing to, per
platform; `adoption.buckets` is what the field actually ran, across all platforms. Anything that
would blend them is not drawn.

1. **No Range, App or Environment control.** The release snapshot is upserted per track, so the
   table holds what is on that track now and no history to window. The registry gives this pane
   no control and the filter bar states the absence where one would have been.
2. **Version share is one bar, not one per platform.** The mock splits it iOS/Android. The
   reading behind it is dimensioned by app version only — `adoption.buckets` is a share of all
   sessions that reported a version — so two bars would be one number drawn twice under two
   labels it does not have. The per-platform fact the split was carrying is the store's ceiling,
   and that is on the pipeline row and in the one sentence under the bar.
3. **No adoption curve.** The mock draws "adoption since release" as an area chart over nine
   points. Nothing stores a series: the snapshot holds the current share and overwrites it. A
   curve drawn from one point is a straight line pretending to be a history.
4. **The fourth rung is "Rolled out", not "Adopted".** The pipeline is the store's ladder, and
   its last rung is the store finishing — which is exactly the fact a staged rollout has not
   reached. Calling it "Adopted" would put the field's answer on the store's ladder and merge
   the two figures rule 0 keeps apart.
5. **The health table is one comparison, not a release history.** The mock draws six rows of
   version × platform with sessions, crash free, median start and AI failure rate. `health`
   carries one platform, a current build, a previous build and a list of named signals, and
   nothing stores a per-release history to widen it to. The table drawn is the comparison the
   contract describes.
6. **No "What is in 1.1.2" band.** The release snapshots store build numbers and release
   dates, and the pane already shows them in the rollout ladder and store card. Release notes,
   languages, minimum OS, download sizes, the rollback build and the support-ticket reference are
   not recorded. The pane names the approved band in **What this pane cannot answer yet** because
   nothing records what changed in a release yet.
7. **No Export or Failed runs actions on the health band.** Nothing generates that export, and a
   button that does nothing is the filter problem in another costume.
8. **The mock's three `why` blocks are not reproduced.** "Merging these into one score would
   hide exactly the case this pane is looking at" is an argument for the design, not a fact
   about the release, and the mocks' own rule is one fact per slot. The facts those blocks
   carried are on screen: the store ceiling is named beside the share, and the age of a store
   reading is attached to the row it fed.
9. **A chip inside a version-share segment reads `57%`, not `1.1.1 · 57%`.** The mock's wide
   chip carries the version name as well as the share. A chip is sized by its segment and a
   store version name has no length limit, so the mock's shape clips whatever it puts last —
   and last is the percentage, the one number the chip exists to state. Measured, the mock's
   order loses it entirely between 561px and 650px. Putting the share first is not a fix
   either: it only moves the clip onto the version. The version is on the key beside the bar,
   so the chip states the share alone and nothing unbounded goes in it.
   See the comments in `assets/pane-releases.js` and `assets/pane-releases-v2.css` that the
   `source-anchors` block pins.

Two additions the mock does not have, both of which exist because the pane reads a live answer
where the mock reads its own sample text:

- **A failing poller ages the row it fed.** The mock's store card carries freshness; a real
  answer can carry a poller that has been refused for two days, and "6 days unchanged" read two
  days ago is a claim about last Thursday. The row says how old its figures are, once, where
  they are read. The store card then says why and exactly when.
- **The empty state is derived from the source statuses, not from the ladder.** An empty ladder
  means "there are no builds" only when both stores were asked and both answered. A store that
  was never connected, or polled and refused, makes the same empty ladder mean nothing at all,
  and the headline says which of the three it is.

`assets/pane-releases-v2.css` carries this pane's own shapes. It no longer carries its own copies
of the hero-chips row and the filter note's wrapping: `aria.css` and `shell-pane-v2.css` do that
for every pane (`Stadiora/Aria#10397`), and `scripts/ops-hero-narrow.test.mjs` measures the hero on
this page.

### Look up a user on v2: where the pane departs from the mock

The approved design is the Look up a user screen in the R54 set, `U-desktop`. The pane follows
its structure and its colours: one search strip, a result head naming the account, then flat
cards for the account, the subscription, the devices, the recent activity and the access history.
It is drawn on the same tokens as Today, with no custom property of its own. The mock is a still
picture with hand-written sample text and the pane writes its words from the answers, so wording
and exact dates differ in more places than are listed here. The list is the departures that carry
a decision.

Six promises are made to the athlete on this pane, and each is a mechanism rather than only a
sentence. They are the constraint every departure below is measured against: personal fields are
hidden for every role including the owner until a reveal is recorded; a reveal is owner only and
needs a written reason; it is recorded by field name, never by value; the athlete can see that it
happened and who did it; the record outlives the reveal and a reveal cannot erase one; and
request and reply content is not shown here at any role. The one sentence on the page,
"Owner only · Reason required · Logged", sits under the Account card, and
`scripts/ops-users-v2.test.mjs` asserts the mechanism behind each word and not the sentence.

1. **The rail highlights nothing.** The mock marks Today. Look up a user is a search, not a
   destination, so its registry entry has `destination: null` and no rail item or tab carries
   `aria-current` while it is open.
2. **The App filter is one level deeper.** The mock's shell bar carries no App control, and a
   lookup reads one account. App, State and Tier sit in a "Filters" disclosure under the search
   strip, and the link says how many are narrowed ("Filters · 2"). They are sent with the lookup
   exactly as before. Changing one clears any open reveal and asks for the search again rather
   than re-running it, because a lookup is audited. Only where the App control is DRAWN moved:
   the registry entry says `scope: true, scopeInPane: true`, so the shell still reads `?scope=`
   (`/ops/users.html?scope=coaches` searches Coaches, as it does on main), writes a pick back
   to the address through `setScope`, and carries the App on every link to this pane
   (`paneHref('users')`). The account and the reason are never put in the address.
3. **A single match opens itself.** The mock's "Matches" card is drawn only when the lookup
   returns more than one account, and nothing is selected until you pick one. The picker marks
   the choice four ways: a wash, `aria-current`, `aria-pressed` and the word "Selected". The one
   exception is a result whose `matchCount` is larger than the rows sent: that draws the card
   for a single row as well, with "1 of 9 accounts shown" and the warning, because the
   contradiction does not depend on whether there is anything to pick. The account is still
   opened. The reason typed at Search travels on the opened account's request
   (`GET /api/ops/users/{reference}?reason=`), whether the account was opened for you or picked.
4. **The avatar is one letter from the API's own mask, or a person glyph.** The mock shows two
   initials. Initials of a real name would need the real name, and this pane never derives
   anything from a value the API masked; the letter is drawn only when the Name field's own
   mask carries one, and never when it is plain, absent or not a letter.
5. **Reveal is a text link at the end of the row.** It asks for a reason in place, then shows the
   value with "Hides in 60 seconds · Logged", the time taken from the server's expiry, and says
   "(page limit)" when the API sent none and the pane applied its own ceiling. A response with no
   confirmed record says "No record confirmed" instead of "Logged". A role that cannot reveal sees
   a disabled link and "Owner action".
6. **Fields the mock does not show sit behind "More".** Account type, minor, guardian email with
   its own Reveal, and any other field the API sends are in a collapsed list on the Account card,
   under the same reveal rules.
7. **Health data and fields the API says are never shown have no row at all.** The mock has no
   such rows, and a control or a note for a value that cannot be shown tells an operator it is
   within reach.
8. **The mock's danger zone, "reveal rules" card, "on the record" banner and footers are
   dropped.** The operations API answers no account-action route, so a control would be a
   promise it cannot keep, and the Access history already shows what is on the record. A lookup
   that wrote no access record is still said, once, as a warning above the result.
9. **The Who column shows the administrator as the API sent it,** not a first name, and Recent
   activity labels link only when the API gave a reference with a same-origin address.
10. **No phone glyph in Devices, no "2 min" in the Account line,** and the date under the title is
    the real UTC date, not the mock's.
11. **The tour has no Matches or danger-zone step.** The Matches card exists only with several
    matches, and the tour's coverage rule needs every anchor drawn after one lookup.
12. **No "Recently looked up" row.** This is a privacy decision, not an editorial one. The mock
    keeps the references this browser has opened; the pane keeps none, in any store. A list of
    the accounts an administrator has recently opened is a small standing record of who was
    looked at, sitting on the device rather than in the access record where the athlete can see
    it.

Two additions the mock does not have, both because the pane reads a live answer where the mock
reads its own sample text:

- **A lookup that wrote no access record says so.** "Every lookup is recorded" is a promise, and
  a response whose `recorded` is missing has not kept it. The pane runs degraded and names it
  rather than drawing a clean page over it.
- **A `matchCount` larger than `matches[]` is reported.** A capped list beside an uncapped count
  would have the header naming accounts the operator cannot see, which is bulk listing with the
  listing removed. The pane says the two disagree rather than believing one of them.

`assets/pane-users-v2.css` carries this pane's own shapes.

One inherited leftover used to be named here rather than fixed: a light-theme badge block at the
end of `ops.css`, scoped `[data-theme="light"] body:is([data-page="releases"],
[data-page="users"])`, matching nothing once releases lost its `data-page` in #55 and this change
took the last one. **That block is gone** — deleted from `ops.css` in `aria-website` #74 — and
this paragraph described it as still filed here for as long as it took somebody to look. What is
true now is derived rather than described:

```claims id=data-page-scoping
ops.css rules scoped to a data-page attribute = (none)
pages carrying a data-page attribute = login.html, setup.html
```

The two pages still carrying the attribute are the pair that never moved to the v2 shell, and no
rule anywhere in `ops.css` selects on it, so the attribute currently styles nothing. If either
half of that changes, the block above is a red run rather than a stale sentence.

### What happened on v2: where the pane departs from the mock

`docs/mocks/ops-dashboard-v2/run-history.html` in the Aria monorepo is the approved design. The
pane follows the shape its README calls normative — the summary strip, the failure table read
worst-first, the owner reveal flow on an opened run — and departs
where nothing behind the page can answer what the mock draws. As with the sections above, this
is not a complete diff: it names the departures that carry a decision.

1. **No per-run cost.** The mock prints a dollar figure against every run. The transition log
   records no price — there is no cost at the lifecycle boundary to record — so the column is
   named in the "cannot answer yet" band instead of being drawn with an invented number in it.
   Cloud costs answers spend per model and per day, which is the real version of the question.
2. **No "Who for" column, and no account identity at all.** The mock shows a coded athlete
   against each run. The route names `user_id` only inside `COUNT(DISTINCT ...)`, so what
   crosses the wire about people is how many of them a fault reached and nothing else. This is
   deliberate rather than pending: `job_lifecycle_events` carries no consent flag, so a faceted
   search over identities would be filtered by nothing, and a filter that cannot be checked is
   one that can silently stop being true. Publishing none cannot.
3. **No "Refused" outcome.** The mock shows four — worked, failed, refused, cancelled. Storage
   has three terminal states, and a request Aria declined to answer *completed*: the refusal was
   the answer. The fourth is named in the band rather than synthesised from a guess.
4. **No app or environment control, and no custom window.** Neither the transition log nor the
   job table carries a client app or an environment, so an app control would narrow nothing; and
   no bar on this dashboard can supply a start and an end for a custom window. Offering either
   would be the disabled-button defect from Happening now rule 5 — a control that cannot succeed
   says the thing is within reach. The registry declares only the window this pane really
   applies, and one `filterNote` says why. The two narrowings that *are* real, request type and
   outcome, are on the pane itself and built from the facet counts the window came back with, so
   a control can never offer a value the window does not hold.
   `scripts/ops-registry-filters.test.mjs` holds the registry to it, keyed off the call each
   pane recorded rather than off anything a file says about itself.
5. **No trend chart.** The mock draws one. A chart needs a series and this read answers one
   window, so a line over time would have to invent the missing part of it.
6. **Retry and cancel links are row capabilities, not history writes.** The run rows and the
   open-run card can show the same cancel or retry controls as Happening now, but the POST still
   goes to `/api/ops/jobs`. The history pane refreshes after a committed action or a stale race;
   it does not mutate the historical row in place.
7. **No timer.** The mock implies a live page. This one is the past tense: it reads once per
   selection, stamps when it read, and offers "Read again". Nothing is started, so nothing has
   to be stopped when the operator leaves — which is the strongest available answer to the
   polling-leak class of defect, and the opposite of the choice Happening now correctly makes.

`assets/pane-run-history-v2.css` carries this pane's own shapes.

### Happening now on v2: where the pane departs from the mock

`docs/mocks/ops-dashboard-v2/jobs-live.html` in the Aria monorepo is the approved design. The
pane keeps what that design is for — the one-line verdict at the top, the counters beneath it,
the queue read worst-first, the callout that separates a queue which is not clearing from a busy
one — and now draws them off a real read, `GET /api/ops/jobs`, which app-backend serves from the
job lifecycle state Stadiora/Aria#5561 records. It departs where the record still cannot answer
what the mock draws. As with the sections above, this is not a complete diff: it names the
departures that carry a decision.

1. **An unread figure is drawn as absent, never as zero.** This is the rule the whole pane is
   built around. A count the route could not produce is missing from the page with a reason, not
   printed as `0`. Where a zero IS printed it is a counted one — a lane answered with none of
   that kind, or an idle queue, which draws "Counted, not assumed: every lane answered and every
   state was asked about" because that count comes from an unbounded read over all three open
   states. A bounded or unstated queue
   scope reads as unread instead. During an incident a confident zero is worse than a blank.
2. **The callout names two problems, not one, and neither of them is "stuck".** The mock's
   callout says a queue is stuck. The record cannot prove that, so the pane says what it can
   tell apart: a run whose worker stopped reporting in is **given up on**, and a run still
   reporting in but past a multiple of the usual duration for its own kind is **overdue**. The
   multiple is read off the response rather than written into the sentence, and the comparison
   is per kind against that kind's own recent median, so a video analysis is never called slow
   for taking longer than a weekly report. Every statement carries the scope it was made over:
   the attention list comes from a capped working set, so "nothing flagged" means nothing
   flagged in what was read, and a scope the route leaves unstated is treated as unread rather
   than as complete.

3. **The pane refreshes itself, and stops itself.** The mock reads as a feed, and so does the
   pane: it re-reads every fifteen seconds. The departure is in the stopping, not the starting.
   It cancels on `visibilitychange` to hidden and on `pagehide`, re-arms on return, never lets
   two reads overlap, and gives up after five consecutive failures with a way back — because a
   pane that keeps polling after the operator navigated away is Stadiora/Aria#5543, and that is
   the defect this mechanism exists to not repeat. `Pause` stops it by hand, and a paused pane
   keeps saying how stale what it is showing has become.
4. **A refresh does not move the operator.** Redrawing swaps the whole box out, so the focused
   control and the table's horizontal scroll position are carried across the swap by `data-retain`
   name and put back. Without it the pane would drop focus to the document and rewind the table
   to column one four times a minute, which on a 375px screen hides most of the table.
5. **Cancel and retry come only from the API's capability block.** Owners and operators see a
   button only when the row says the action can commit, and every false action prints the
   server's reason as quiet text. The typed confirmation uses the row's short reference and posts
   to `/api/ops/jobs/:id/cancel` or `/retry`. A stale job refreshes the list and never reports a
   success. Viewers receive reasons and no buttons.
6. **The app control and the environment control are not drawn at all.** The route keeps no
   per-app split and there is no staging record, so production figures under a staging label
   would be worse than a refusal. A filter that narrows nothing is a control that cannot succeed
   in a different widget. The registry declares neither, and a `filterNote` says why.
   `scripts/ops-registry-filters.test.mjs` holds the registry to it, keyed off the call each
   pane recorded rather than off anything a file says about itself.
7. **Five things the mock draws have no record behind them, and are named rather than drawn.**
   Worker load has no denominator, because nothing records how many workers exist. "Attempt 2 of
   3" does not exist on the platform: a retry creates a new job rather than incrementing a
   counter. A per-run progress bar would be drawing a number with no history behind it, where a
   job that has reported nothing carries the same zero as one that has done nothing. And the
   mock's third lane, Streaming, creates no job at all, so it would report zero forever — the one
   reading worse than leaving it out. Export still has no route. All five sit in a band called "What this pane cannot answer
   yet", and the worker-load sentence is printed as the route sent it rather than mapped through
   a lookup, so a live read and a deleted field cannot end up on the same fallback branch.

`assets/pane-jobs-live-v2.css` carries this pane's own shapes.
### Health on v2: where the page departs from the mock

The approved design is the Health pair in the R54 set, `H-desktop` and `H-phone`. `alerts.html` is
the destination's home and answers one question, "is anything wrong, and is Aria keeping up?",
from six reads: the problems, the alert rules, the job queue, the last 24 hours of runs, the
cloud-cost feed's age and, for owners and operators only, the Community safety queue. The depth moved out: the old Problems page is `problems.html` (the pane id
`problems`, `pane-alerts.js`), unchanged, and Happening now and What happened stay as they were.
A link from before the move, `alerts.html?range=open`, `7d` or `30d` (the window was the only thing
Problems took from its address), is handed on to `problems.html` with that window before the shell
asks for a session or Health reads anything (`legacy` in `pane-registry.js`, followed by
`shell-pane-v2.js`); a bare `alerts.html`, or one that names only what Problems never read
(`scope`, `env`, `severity`, `category`), is Health.
Each card on Health is a doorway to the page that owns the depth. The status line, the retry
control and the problem rows are not Health's: `pane-status.js` draws them for Today and Health
both, so the two cannot say different things about the same read. The list is the departures that
carry a decision, and wording and dates differ in more places than are listed.

1. **The owner of a problem is "Someone is on it" or "Nobody on it"**, with a person glyph. The
   session layer masks `acknowledgedByEmail`, so the mock's "Anthony", its avatar and its separate
   "Acknowledged" word cannot be drawn. The since-date carries the hour here and not on Today.
2. **No sub-navigation row, no footer.** Health's cards link to Happening now, What happened and
   Problems, and each of those draws the row back. The mock's footer is not drawn.
3. **The status line's right side counts the queue.** It reads "N running now" or "Nothing
   running" from the job counts rather than the mock's "Live · 09:00 UTC". "Updated HH:MM UTC" is
   beside the date in the page head, taken from the read and not from the clock.
4. **The status line says when checks are not reporting**, as Today's does, which the mock has no
   place for.
5. **The Checks card never says the system is healthy.** It says "N of M checks reporting" and
   adds a line only for checks gone stale. It does not say a second time how many are not
   reporting: the count says it, and so does the status line, in the same plain words ("2 checks
   not reporting"). Its rows are Last checked, Job
   recorder and Billing feed; a row draws a dot only for a bad or a recorded state. On a phone only
   Last checked and a row that is wrong or unread are drawn. The billing feed is behind past twice
   its own `publishLagHours` (8 hours when none is sent), and "Not read" when `/api/ops/costs`
   fails, which takes that row and nothing else with it.
6. **A count the queue did not send is a dash, never a zero**, and a stuck or abandoned count
   reads "N+" when the queue answered with only its working set. A queued job says "Queued" and
   draws no bar and no 0%. A typical time is printed only over a measured base and names the base.
   Worked over attempted leaves cancellations out and counts them beside it. A day where nothing
   worked and nothing failed says "No runs finished" and still counts its cancellations, with no bar.
   The failed count is drawn in the problem colour only when it is above zero (`.day-fig.is-failed.is-hot`
   in `pane-health-v2.css`); a zero is a number, not news.
   A day that was not
   fully recorded prints words and no numeral.
7. **Abandoned is a fourth count only when it is above zero on a phone**, and the cyan dot after
   "Happening now" is not drawn: the title carries the pulse glyph, as the Checks title carries a
   chart glyph. The Checks card on a phone is a small card with a title, not one compact row.
8. **Health has one compact safety row, and the queue stays on Problems.** The full Community
   safety queue, with its language switch and its evidence, is at the top of `problems.html`
   (`pane-ugc.js` listens for the pane id `problems`), as it was before this page was rebuilt.
   Health draws one row in the problem-row shape when reports are pending, for owners and
   operators only: "3 safety reports to review", the time the oldest is due, and Review, which
   opens the queue. It is amber while every deadline is ahead and red once one has passed or a
   report has no deadline. Nothing is drawn with no pending report, and a role that cannot see the
   queue is never sent the read. A read that failed draws "Couldn't load safety reports" and Try
   again in the same row; it is never silence. The row is English only, because the language
   switch belongs to the queue.
9. **The capabilities the old page had are on Problems:** take on, close, details, the rules
   table, the closed list, the routing card and the filters. None is dropped.

### Problems on v2: where the pane departs from the mock

`docs/mocks/ops-dashboard-v2/alerts.html` in the Aria monorepo is the approved design. The pane
follows its structure, its drill-down paths and the rules its README calls normative.

As with Today, the list below is **not a complete diff against the mock**. It names the
departures that carry a decision. Wording and ordering differ in more places than are listed,
because the mock is a static page with hand-written sample text and the pane writes its words
from the answer.

1. **No drawer and no modal.** The mock opens a problem in a side drawer and closes one in a
   dialog. The detail expands in place under the card instead, with `aria-expanded` and
   `aria-controls`, and Close is an inline form. At 375px a modal is a focus trap over a page
   the operator still needs to read, and a second thing that can overflow sideways; the v1
   drawer also lived in `operate.css`, which a v2 page could not load and which has since been
   deleted outright.
2. **No meter on a problem card.** The answer carries an observed value and a threshold and no
   scale to put them on. A bar between two numbers with no axis is a bar against a target nothing
   records, the same mistake as a budget bar on Today.
3. **No "right now" column in the rules table.** `GET /api/ops/alerts/rules` sends each rule's
   threshold and the verdict of its last evaluation, and no current reading. The table's foot
   says that rather than leaving a reader to wonder where the column went.
4. **No volume chart.** The mock draws problems per day over 30 days. The problems read is capped
   at 100 with no second page, so a chart drawn from it would be short by exactly the recent days
   it is about. The card in that slot states what the sample can and cannot answer.
5. **Six facts the mock shows are absent, for the same reason — no source.** People affected by a
   problem; snooze and mute; how many times a reminder has been sent; an "Add a rule" control;
   the share of problems found by a rule rather than by a person; and a note attached to taking a
   problem on. None is in any of the three answers, and the API is unchanged by this work.
6. **The routing card is v1's, not the mock's.** Delivery is a real operational fact — the rules
   answer carries each channel's last delivery status, its last failure reason and its
   consecutive-failure count — and a page that claims alerting is armed without saying whether
   anything can be delivered is claiming the wrong thing.
7. **The rule switch is a checkbox.** The mock draws a `<button>` with a styled child. A real
   `<input type="checkbox" role="switch">` is what a screen reader and a keyboard already know,
   so the knob is a `::after` on the input.

The close note is the one piece of the mock's sample text that is **content rather than filler**.
It is printed from the problem's own record — the `closed` event's `detail.note` in
`GET /api/ops/alerts/problems/:id` — and the closed list says where to find it rather than
dropping it.

The rules table **scrolls inside a named region with its own tab stop**. Six columns hold a
760px minimum, so on a phone the table scrolls inside its card rather than taking the document
sideways with it, and a scroll region a keyboard cannot get to fails WCAG 2.1.1. For anyone
below owner every switch in that table is disabled, so the box then contains nothing focusable
at all: Chrome grants a scrollable box a tab stop of its own, but leaves it unnamed and
roleless, and Safari grants none. So the box carries `tabindex="0"`, `role="region"` and the
table's own screen-reader `<caption>` as its accessible name, and the focus ring is pulled
inside its edge, because `aria.css` draws that ring 2px outside the element and the box is
flush with the card: with `aria.css`'s `+2px` left alone, `aria-website#72` measured 21,234
device pixels of ring painted entirely beyond the box and none of its four edges showing ring
inside it, all of that outside the card it belongs to.

Same three attributes as App releases' `.tbl-scroll` and Settings' `tableWrap()`
(`Stadiora/Aria#10459`) — but **not the same one CSS line**, and there never was one. Some of the
sideways-scrolling boxes on the v2 panes pull the ring inside with an `outline-offset` of their
own, one of those adds a `border-radius` beside it, and the rest declare nothing and take
`aria.css`'s ring wherever that sheet puts it. Which box does which is the block below, read out
of the sheets and out of `aria.css`, and deliberately **not** counted or listed in this sentence:
a sentence enumerating them is what was wrong here before, and a second one would rot the same
way.

Which boxes carry a ring of their own is read out of the v2 pane sheets — every box that
declares `overflow-x: auto`, found by that declaration and not by its class name, with whatever
its own `:focus-visible` rule sets. A box that loses its rule, or gains one, is red here.

```claims id=table-focus-rings
pane-alerts-v2.css .scrollx = outline-offset: -2px
pane-alerts-v2.css .ugc-preview = outline-offset: -2px
    pane-commissions-v2.css .cm-scroll = outline-offset: -2px
pane-jobs-live-v2.css .u-scroll = outline-offset: -2px
pane-releases-v2.css .tbl-scroll = border-radius: 0; outline-offset: -2px
pane-run-history-v2.css .rh-content-region = outline-offset: -2px
pane-run-history-v2.css .tbl-wrap = outline-offset: -2px
pane-settings-v2.css .tbl-wrap = outline-offset: -2px
pane-usage-v2.css .u-scroll = (no rule of its own; aria.css's ring, outline-offset: 2px; outline: 2px solid var(--cyan-ink))
pane-wearables-v2.css .u-scroll = outline-offset: -2px
```

### Growth on v2: where the pane departs from the mock

The approved design is `G-desktop` in the R54 set. The page follows its structure, its order and
its colours: one hero with the platform's active people and the two apps' daily lines, the app
rows beneath, and three cards for feature use, signups coming back, and the app releases. The
mock is a still picture with hand-written sample text and the page writes its words from the
answers, so wording and exact dates differ in more places than are listed. The list is the
departures that carry a decision, read as "these are on purpose and here is why".

Growth reads five things, each its own read so one being down takes only its own sections:
`GET /api/ops/summary` for the headline, `GET /api/ops/usage` for the last seven whole UTC days
(the lines, the app rows and feature use) and again for thirty (the signup weeks),
`GET /api/ops/releases` for the store state, and `GET /api/ops/growth` for Momentum. The first
four are what the page stands on; the fifth is optional, and one that is down or not deployed
yet leaves out Momentum and nothing else.

1. **Momentum (new accounts, paying) is a card the page draws when its route answers.** It sits
   beside the hero and reads two tiles from `GET /api/ops/growth`: new accounts over the last
   seven whole UTC days and the paying subscribers now, each with the change against the week
   before as an absolute difference (`+4 vs last week`). A week before the route could not count
   is "No comparison yet", never "no change" and never zero. A count the route did not send is no
   tile, and with neither tile there is no card, and the row it sat in gives its room back.
   Before the route is deployed, or if it fails, the card is absent rather than drawn empty, with
   no error and no Try again. It never reads `payingSubscribers.daily`, so an older backend that
   does not send it still draws both tiles. New accounts count the accounts that still exist, so
   one that was deleted is not counted; the card's info tip says so. The mock's deltas carry no
   arrow and these keep the shared up-arrow icon.
2. **No store logos and no "Run with Aria" line.** Neither is in the payload, and an initial in a
   tile stands where a logo would.
3. **No footers.** The mock's "Activity: Mobile + Coaches Web" and "Updated 09:00 UTC" are not
   drawn. Freshness is said where it is not fresh: the daily lines say when the nightly recount
   last ran once it is a day and a half old, and the releases card says the stores were last
   checked once the reading is over six hours old.
4. **The seven days are named beside the date**, in the top bar, rather than at the far right.
   There is **no filter bar**: the headline is the platform's own distinct count, which no app
   scope or range can move, and a bar offering a window the page then ignored is the failure the
   registry exists to prevent. The scope, range and environment controls are on **Usage detail**,
   and a link that still carries `scope`, `range` or `env` is sent there with the query intact
   and reads nothing on the way.
5. **The sub-navigation is drawn** (Growth, App releases, Usage detail), as it is for every
   destination holding more than one page.
6. **The chart's last-day marker is round, not square, and there are no vertical gridlines.** The
   change line carries the shared up-arrow icon rather than the mock's own.
7. **The change is people, not a percentage**: `+12 vs last week` is an absolute difference
   between two distinct counts, and the two apps' counts are never added to make it.
8. **A day with no reading is a gap, never a zero.** The line breaks there and the day is named
   under the chart, or counted once there are more than three. "Week high" is printed only when
   every day has a reading and one day is strictly the highest. A second line is drawn only on
   the same days as the first, and is named in the legend only when it is drawn.
9. **Feature use and Coming back print people, not percentages**, with no proportion bars. A
   signup week not yet old enough to be read is a dash with a screen-reader word, and the card's
   footer says what the dash means only when one is drawn.
10. **App releases shows the production track only**, in the store's own state as a word, and
    says "Not reported" for a state it has no word for rather than guessing.
11. **No body text under 14px and no tap target under 44px.** The shell's tip bubble and note are
    raised to 14px inside this page. The chart's tick and value labels keep the shell's size, as
    they do on Today.
12. **The first feature group's heading is the same size as the second's**; the mock sets them
    apart.
13. **Counts are drawn below the reporting floor.** The route answers `insufficient` under 50
    active people, and that floor is about rates over people. Every count still arrives with it,
    so the headline, the lines, the app rows, feature use and the signup weeks are drawn from
    `ready` and `insufficient` alike. Nothing on the page is a share of people, so nothing needs
    withholding; `not_reporting` and any state the page does not know stay words, not figures.
    Aria has fewer than 50 active people, so `insufficient` is the answer it really gets, and
    the stub's default is that shape (a floor of 50, the route's own sentence, every count
    present) rather than a `ready` answer over a lowered floor.
14. **Sessions are "not reported" for a window with no stored days, and the days are named when
    they cover only part of the week.** The people are read live and the sessions are summed from
    the nightly rollups, so a window nothing has been rolled up for has people and no sessions
    reading; the route's zero for it is not a measurement. Both reads come from the shell's
    `usageWindow`, the same one Usage detail makes of the same answer.
15. **"Coverage" is "reporting", and the opt-in caption is the info tip.** The mock's "94%
    coverage" reads "94% reporting" (the share of an app's sessions that report feature use), and
    a week too early to tell reads "too early to tell" rather than "not yet aged".

Growth reuses what Today drew for itself, which now lives in `shell-pane-v2.js` so every pane
shares one copy: the date helpers (`dates`), the trend chart (`trendChart`), the change line
(`delta`), the info tip (`tip`), the per-section retry (`sections`) and the reading of a usage
window (`usageWindow`, which Usage detail now calls too). Today's own screenshots are
byte-identical after the move.

### Schools on v2: where the pane departs from the mock

The approved design for Stadiora/Aria#19198 is the source: a list, a school's own page, and a
form that creates a school. One page, `schools.html`, serves all three
and picks by the query string: none is the list, `?school=<id>` is one school, `?new=1` is the
form. The id must be a plain positive integer that fits the column, so a typed address cannot put
anything else into a request path.

What the pane does that the mock could only draw:

- **Publishing is a person's word, and says so.** The publish dialog has a checkbox the operator
  has to tick ("I confirmed this school has a signed agreement with Stadiora") before the button
  works. The one plain line on the page says Aria does not check contract or billing terms. The
  write is a PATCH carrying the version shown in the dialog as `expectedVersion`; a `409` means
  somebody else changed the school first, and the pane tells the operator to reload it. After
  adding an administrator, detail write controls are disabled until the refreshed detail arrives.
- **A school is always created unpublished.** The create request carries `published: false` and an
  empty welcome text in all three languages; only an Ops Owner or Operator can publish it
  afterwards. If a create might have gone through, the form locks the details. While the form
  stays open, retry sends the original body with the original `requestId`, even if a later
  replay is refused. If the first attempt gets a validation refusal, the operator can correct
  the details and retry with a new key.
- **An unsure outcome says it is unsure.** A write that ends in a network failure, a `5xx` or an
  unreadable success response is reported as "we could not confirm", never as a failure or a success.
  For a detail write the pane offers a reload; for create it offers the original retry and a link
  to the list.
- **School refusals are written here.** The schools router's own refusals carry a code and no
  message, so the pane chooses the copy. A `422` colour refusal
  also carries `failures`, each with a `field`, a `reason` and a `suggestedColor`; `api.js`
  keeps that list (`OpsApiError.failures`) and the form offers the suggested colour in one press.
  A `403` with `SCHOOL_ADMINISTRATOR_INELIGIBLE` (the account is not an adult coach with working
  sign-in) is about the account, not the operator's session, so Add administrator and New school
  both read it before the generic `403` branch. Each shows "This account can't be a school
  administrator. Choose an active coach account for someone 18 or older." beside the account
  finder and clears the chosen account. On New school the line is tied to the account input
  (`aria-describedby`, `aria-invalid`) before focus returns to it, the way every other field error
  is, so a screen reader reads it on arrival; typing or choosing an account clears it. Nothing was created or granted, so a create after that is a
  new request; the uncertain-create replay rule above is unchanged.
- **Crests are fetched, not linked.** The logo route needs the staff token, so an `<img src>`
  cannot reach it. The pane reads it as a blob (png, jpeg or webp, at most 2 MB, four at a time),
  shows it from a `data:` URL, and falls back to the school's initials on a colour when there is
  no logo or the read fails. CSP allows `img-src 'self' data:`.
- **No style attributes.** A school's colour reaches the page through a CSS custom property set
  from script (`--crest-bg`, `--swatch`).
- **Viewers read only.** A viewer sees the list and each school, with an explanation in place of
  the write controls. The server still decides; hiding is a courtesy.
- **The administrator finder** uses `POST /api/ops/users/lookup`, the same reasoned lookup Look up
  a user uses, including its error guidance, and attaches the account with `PUT` on the school's
  administrator. More than one match is listed as radio options, and only the one picked is attached.
- **The link for the administrator** points at the branding page of coaches-web, on
  `https://app.stadiora.com`, with `institutionId` in the query. That origin is an assumption
  taken from the coaches-web default; nothing in this repository verifies it.

Not in the mock, added because the build needed it: the "Schools whose name contains yours" card
on the form (the server search is a substring match, not a fuzzy one, so the card does not claim
more), and the "Show more" button, which follows the server's `nextOffset`.

### Usage detail on v2: where the pane departs from the mock

`docs/mocks/ops-dashboard-v2/analytics.html` in the Aria monorepo is the approved design.
`ops/usage.html` follows its structure and the rules its README calls normative, and reads
`GET /api/ops/usage` unchanged: this is a surface remodel, and no field moved to make it.

The list below is **not a complete diff against the mock**. It names the departures that carry a
decision — something the mock draws that nothing behind the pane can answer, and a second caption
for a fact already on screen. Wording and ordering differ in more places than are listed, because
the mock is a static page with hand-written sample text and the pane writes its words from the
answer.

1. **No week-over-week pill on a tile.** The response carries one window and no previous one,
   so a delta drawn from the window the pane already has would be a number nobody measured.
   **No "New signups this month" tile** for a different reason: not absence but repetition —
   the response does carry per-app active-people counts, and a signup total on a tile would be
   the same population the band beneath it already breaks down.
2. **No "Returning after 7 days" headline.** Retention arrives as a grid of signup groups, each
   with its own denominator. Collapsing them into one figure means choosing a group and an
   offset, and the pane would then be publishing a rate the answer never sent.
3. **No "Where people are" region table.** No region or country field is in the response. The
   pane names that gap in **What this pane cannot answer yet** rather than leaving the approved
   table silent.
4. **No per-row ribbon, no `Times` column and no `Week over week` column in the feature table.**
   The response sends a share of people and the group it was measured over, not an event count
   and not a daily series per feature.
5. **The chart's scale is HTML beside the drawing rather than `<text>` inside it.** `role="img"`
   carries `children-presentational`, so text inside the picture is announced to nobody, and the
   drawing is stretched to the width of its card, which would render that text at about four
   pixels on a phone. The picture keeps an accessible name that states what the lines are of and
   the window they cover, then, for each line, how many of the window's days have a reading, its
   low and high — or that it is flat — and its last reading. A line with no reading at all says
   that instead. (`chartName` and `seriesSentence` in `ops/assets/pane-usage.js`; the
   sentences are pinned in `scripts/ops-usage-v2.test.mjs`.)
6. **No Custom range**, which is the registry's decision, recorded in the comment above the
   entry in `assets/pane-registry.js`: the bar carries a range name and no bounds, so a custom
   window reaches the usage API with no start and no end, and that route answers over the widest
   window retention allows rather than refusing it. The figures would be confident and for a
   window nobody chose. Nothing states this **on screen** — `shell-pane-v2.js` renders
   `pane.filterNote` where a missing control would have been, and the `usage` entry sets
   none, unlike `spend`, which sets `scopeNote`. The absence is a decision about the bar, and the
   bar belongs to a file this pane may not edit; adding the note is `Stadiora/Aria#10449`.
7. **The retention grid has no legend.** Every cell prints its own percentage, so a key mapping
   tint to range is the same fact again; the one symbol that is not a number, `·` for a week a
   group has not reached yet, is named once in the band note and carries its own text for a
   screen reader.
8. **The mock's explanatory captions are not reproduced, and neither are four of the route's
   own sentences nor four of its counts**, under the same rule: the mocks encode one fact per
   slot, which is what took the approved set from 7,240 words to 4,842. What was dropped, and
   why, since these are fields the answer carries. The list names **the members whose absence
   carries a decision**, and nothing here claims it is every member the pane does not read: it
   once did, and that claim was false, because `asOf` and `apps[].app` are non-optional members
   the pane does not read and neither was on it (`Stadiora/Aria#10474`). Completeness is in the
   NOT COVERED list under "What checks this" and stays there: `OpsUsagePayload` is declared in
   the Aria monorepo, at `app-backend/server/services/opsUsage/opsUsageView.ts`, so no check in
   this repository can enumerate its members to subtract the read ones from.
   - `coverage.shortfall.detail` was the versions card's footer. It is the complement of the
     coverage pill — 30.7% did not report *is* 69.3% did — and the `Reporting` column beside it
     names which versions, which is the part an operator acts on. What makes *already on screen*
     true is departure 16: the pill is drawn on every answer that carries a figure, not only on
     the ones with two columns.
   - `features.coverageNote` was the feature card's footer, twenty words carrying that same
     coverage figure a third time. The method survives as nine: *Only seen on app versions that
     report feature use.* The number does not. This one is **read**, unlike the rest of the
     list: `assets/pane-usage.js` tests the field and draws its own nine words when the route
     sent it, so what is dropped is the route's wording and its figure, not the field.
   - `features.note` and `features.hint` both say the shares are of each app's own active people.
     The card head prints `hint`, seven words; `note` is two sentences of the same thing.
   - `consent.detail` is four sentences saying the gate is at ingest. The pane prints the route's
     shorter form of the same statement, the last sentence of `cohorts[].note`, beside the groups
     it is about. Where no group is drawn the head of the first band carries
     **Consenting accounts only** instead, so the page never prints headcounts without it.
   - `metrics[].numerator`, `cohorts[].rows[].cells[].returned` and `features.rows[].users` are
     each the count a printed rate was computed over — `679 of 1,061`, drawn by the v1 pane
     beside every rate. One fact per slot: the rate is the fact, and the base it was taken over
     is not withheld, because `denominator` is read for the reporting floor and a rate is
     withheld outright when its base is under it. The counts come back in the day a cell grows a
     hover or a detail view, which is where a second figure belongs.
   - `apps[].subtitle` is `Athlete app` / `Coach workspace`. The split card already heads each
     column with the app's own name, and there are two apps; a gloss on which is which is a
     sentence restating a label.
   - `apps[].tone` drives the v1 pane's `tag-` class and has no v2 equivalent — the series token
     the pane needs is `trend.color`, which it reads. `window.grain` and `window.timezone` are
     literal constants (`'day'`, `'UTC'`); `window.range`, `window.start`, `window.endExclusive`
     and `filters` belong to the shell's bar, not to the pane.
9. **No activation funnel card.** `OpsUsagePayload` carries no `funnel` member and the route's
   own docblock says why: a funnel's second step is read against its first, so it is a rate over
   people whether or not it says so, and the only counts available for one are not consent
   gated. The v1 pane drew one anyway, from a field the server never sends — visible only when
   a local fixture supplied it, and drawn without the reporting floor this pane otherwise
   applies to every rate. The remodel drops the card rather than carrying dead code that
   contradicts the pane's own contract; the mock does not draw one either.

10. **No median-session tile.** The mock draws one, and the metric union the route can send is
    `count`, `rate` or `decimal` — there is no duration in it, and the four figures it names per
    app are active people, sessions, sessions per person and the share who opened a feature. A
    tile for a figure the endpoint cannot produce is a tile that would always read "Not
    reported", so the fourth slot carries the share who opened a feature instead.
11. **Week columns are headed `Week 1`, from offsets that arrive as `W1`.** The mock's wording,
    the route's value: `W3` set in a row of percentages reads as a figure rather than as a
    heading. The cohort card is headed with the question it answers and noted with the route's
    own definition of a group — `cohorts[].note`, which names its app inside it — never with
    `app`, which is the value the filter sends and reaches an operator as `mobile`. That note is
    the one place the pane says what the figures are *of*: `size` counts the accounts created
    that week which also opened the app that week, not the week's sign-ups, and the population is
    only people who have usage analytics on. Neither is inferable from a grid of percentages.

12. **The retention grid scrolls sideways inside its card, at every width.** `offsets` is as long
    as the widest group has aged weeks, so the 90-day range — one of the four the bar offers, and
    where the insufficient state's own button sends you — sends eleven week columns, which do not
    fit a half-width desktop card either. The alternative, a fixed table layout, does not overflow
    when it runs out of room: it *overlaps*, printing each percentage over its neighbour while a
    page-level measurement reads clean.

13. **A `Which versions report` card, which the mock does not draw.** `coverage.versions` is the
    only place an operator can see that a figure on this page is missing a slice of the estate,
    and which build to chase; the split card's coverage pill says how much is missing but not
    from where. The share column is of each app's own sessions — the route's own denominator — so
    the card head carries that sentence once rather than repeating it on every row.
14. **A second pill in the first band's head, which the mock does not draw: how much of the
    window the stored span reaches.** The mock's bar carries a range name and nothing behind it, and its
    sample answer is a window covered in full. A real one need not be: the nightly job began
    writing rollups on a particular day, so a 90 day window reaches back past the pipeline's own
    lifetime and its session total is a sum over the covered span while the range name still says
    90. The pill states that span and not the days that carry figures — those are the span minus
    `daysMissingRollups`, and the chart's name and the trend foot already say both. Drawn only
    when the covered span is shorter than the window and not empty —
    `daysCovered: 0` is a different statement, and every stored-day figure already reads
    **not reported** with its reason attached.
15. **A third pill in that head wherever no group is drawn: Consenting accounts only.** The
    consent statement is the route's, and its home is the last sentence of `cohorts[].note`,
    beside the groups it is about. `buildCohorts` skips an app whose widest admissible signup
    week has aged into nothing (`opsUsageView.ts:932`), which happens on **7d** always — the
    only admissible start is the window's own and `floor(7d / 7d) - 1` is zero aged weeks — and
    on **14d** on every weekday but the one the window ends on, because there the admissible
    interval is eight days wide and holds two signup weeks only when it ends on one. That is
    **13 of the 28 range-and-weekday combinations**, not one range: the band does not render and
    the statement leaves the page while the headcounts stay. Drawn where no group is drawn —
    gated on `cohorts.length`, which is the fact that decides it, and never on the range, which
    is not — and read from `consent.enforcedAt` rather than written here. Four words rather than
    `consent.detail`'s four sentences: the pane does not restate a paragraph it has a shorter
    true form of, and the gate itself stays at ingest.
16. **The coverage pill survives the split card refusing to draw.** `scope=mobile` and
    `scope=coaches` are two of the three values the bar offers and both send one app, so
    `appColumn` never runs and the card says *No split to draw* instead. The headline tiles carry
    no coverage figure, so before this the figure was printed **zero** times on those two
    selections — while the versions and feature cards both drop the route's sentence about it on
    the ground that it is already on screen, and the feature card still prints *Only seen on app
    versions that report feature use*, telling the operator the shares are undercounted without
    the magnitude. `coveragePill` now draws in the one-app state block as well as in a column,
    which is one printing on every answer that carries a figure. Round 8 finding.
17. **An answer under the 50-person floor is the page when it carries the apps.** The route
    answers `insufficient` for a window under 50 active people, which is Aria today, and still
    sends every count: the floor is about rates over people. The pane draws the counts (active
    people, sessions, the people who opened each feature as "N people", and the people from each
    signup group who came back in each later week, with a week the group has not reached still
    named as not reached rather than counted), withholds every share and every shade
    with the floor's own sentence beside it, and says once, under "Who is using Aria", the route's
    own words for why there are no shares ("41 people were active in the last 30 days, which is
    under the 50 we report rates from."). Only an `insufficient` answer with no apps in it is the
    card that says there is not enough to report, with its offer of the widest window, as Growth
    already draws its counts under the floor. `not_reporting` is unchanged.

Two invariants on this pane are held by its own `node:test` file and by measurement in review,
not by a repo guard. Since [Stadiora/Aria#10492](https://github.com/Stadiora/Aria/issues/10492)
`scripts/check-ops-narrow-overflow.mjs` does render `ops/usage.html`, at each width in the
`guard-constants` block below, in both themes — but with an empty `/api/ops/usage` envelope, so what it lays out is this pane's
no-data card and not a populated pane. Since
[Stadiora/Aria#10462](https://github.com/Stadiora/Aria/issues/10462)
`scripts/check-ops-theme-redraw.mjs` does render this pane's own page too, in both theme
directions — but its fixture, `scripts/ops-api-stub.mjs`, answers `/api/ops/usage` with an empty
envelope as well, and says so in its own docblock, so that sweep also toggles the no-data card
rather than a populated pane. What it holds there is that the toggled page equals a fresh load
of itself, which is not one of this pane's two invariants either.

### Where Usage detail departs from the shared page furniture

`assets/pane-usage-v2.css` carries this pane's own shapes. One rule in it resets a shared
one rather than adding to it: `.u-vers th[scope="row"]` drops the whole `.tbl th` treatment,
because a row heading here carries a value rather than a column name and `aria.css`'s 9.5px
uppercase letter-spaced `--ink-3` turns `Coaches Web version not reported` into shouted small
print. It also sets `overflow-wrap: anywhere`, which is about `app_version` being a 32 character
free-text column: `Mobile 1.4.2+0a1b2c3d4e5f6a7b8c9d0e1f` holds one break opportunity, and the
version token alone otherwise sets the column's minimum width and takes the page sideways.

### Money: where the pane departs from the mock

`ops/spend.html` is the Money destination's page, rebuilt in R54 to the approved desktop mock
(with its phone and light-theme variants). It keeps the shell and the page
furniture Today's rebuild put in place, and reads `GET /api/ops/costs` and the optional
`GET /api/ops/summary` unchanged: this is a surface remodel, and no field moved to make it. The
registry label is **Money**; the page and its pane are still called `spend` in the code, so the
URL, the module and the stylesheet keep their names.

The list below is **not a complete diff against the mock**. It names the departures that carry a
decision.

1. **The picker offers four windows, not the mock's six.** This month, last month, 3 months and
   12 months. The pane owns the picker (`select#fPeriod`, `S.paneFilters`) and declares no shell
   filter, because the shell's own range control would offer windows the route refuses. A month
   nobody has chosen opens on the newest month that has a bill: when "this month" is still
   waiting on the export, the pane falls back to last month, and a month somebody **did** choose
   is never replaced. A waiting month shows its own empty state with a "Show last month" button.
2. **The previous period is the average line, not a second dashed series.** The mock draws last
   month's line under this month's. The route's own comparison stretch is a different length
   whenever the month is open, so the pane draws the one fact that reads the same either way — the
   daily average, as a dashed line with its label — and prints the comparison as words under the
   total (`+$X vs Aug 1–19 · 12.7%`), with the dollar figure drawn only when the page can
   reproduce the route's own percentage from the two totals.
3. **The bars are exact shares of the bill.** Each is the row's `shareBasisPoints` as a width, so
   the longest bar is not stretched to fill the track. A row with no amount draws words, not a
   zero and not a bar.
4. **The budget and the forecast are stats that appear only when the server has them.** The mock
   shows a budget block and a refusal sentence for when there is none; the pane draws a figure
   when the summary route sends a target for the same month, in the target's own currency, and
   nothing otherwise. Month-end forecast appears for an open month only.
5. **The anomalies band, the statement card and the footer are not drawn.** The Problems pane
   watches unusual service spend with the live `service_cost_anomaly` rule. Nothing behind this
   route produces a statement or a footer.
6. **The service and resource-group cuts sit behind a switch in the one "Where it goes" card**,
   one level deeper than the mock's single list. The switch offers only the cuts the answer
   carries, and keeps focus where the reader left it.
7. **The chart is this pane's own.** Today's line chart is not extracted into the shell: the two
   charts differ in what they mark, and a shared one would be a second change in a page this one
   does not own. The scale is HTML beside the drawing rather than `<text>` inside it, for the
   reason Usage detail gives, and its top is always above the highest day (0 / 20 / 40 where
   the mock shows 0 / 15 / 30), so the line never touches the frame. The figure's accessible name
   carries the range, the lowest, highest and latest day and the daily average.
8. **Category keys are shown by short names** — Compute, AI & models, Data, CI & build,
   Platform — and the AI row is the only violet one. `ungrouped` is real, and drawn with its own
   words (`Unmapped: no category covers these services yet`), because it is inside the sum.
9. **The header reads "Sun, Nov 1, 2026 / Updated 09:00 UTC" from the answer's own `asOf`**, in
   UTC, not the mock's local time. It is drawn only for a bill to date or a period waiting on the
   export; a period with no single bill has no collection to report.
10. **`7d` and Custom are not offered.** The route refuses an unbounded range with
    `ops_cost_range_unsupported`, and `pane-registry.js` does not offer `7d`; the picker's four
    windows are the ones the route answers.

Every figure is drawn from the answer, never defaulted: a day or a row with no value is a gap or
the words "Not reported", and a headline that cannot be computed is words rather than `$0`.
When the rows do not add up to the total, or one has no amount, a line under them says so; when
they do, the pane says nothing.

This pane's invariants are held by `scripts/ops-spend-v2.test.mjs` and by measurement in review.
Browser guards **do** render `ops/spend.html` — `check-ops-shell-v2.mjs` names every page in
`ops/`, and the registry-driven sweeps reach every pane the registry declares, which includes
this one; the `browser-guards` block below derives that reach rather than asserting it here. The
sweeps that import `scripts/ops-api-stub.mjs` lay out a *populated* Money pane: the stub
answers `/api/ops/costs` with `payload()` from `scripts/ops-spend-fixture.mjs`, the builder this
pane's suite asserts against, and returns the unpublished period only to a caller that passes
`?stub=not_published` as `stub()`'s second argument
([Stadiora/Aria#10821](https://github.com/Stadiora/Aria/issues/10821)). No server in `scripts/`
passes the query through today, so a served page always gets the billed month.
`scripts/check-ops-narrow-overflow.mjs` and `scripts/check-ops-result-view.mjs` still carry
their own costs fixtures.

### Where Money departs from the shared page furniture

`assets/pane-spend-v2.css` carries this pane's own shapes, every colour a token. Four rules in it
reach past this pane's own `mn-` classes, each because a shared rule assumes content this pane
does not have:

- `#pageSub`, `.sub-date` and `.sub-updated`. The shell's sub-line is a single text run; here it
  is the date and the collection time, set side by side and wrapping on a phone.
- `.filters { border-bottom: 0; background: transparent; padding-bottom: 0; }` and
  `.filters-pane { flex: 1 1 auto; }`. The shell's filter bar is a toolbar over the page; for
  this pane the month is a control sitting on the page, so the bar's rule and tint come off.
- `.mn-layout` is a two-column grid whose tracks are `minmax(0, 2fr) minmax(0, 1fr)`, and one
  `minmax(0, 1fr)` column at 980px and under. A track that is not `minmax(0, …)` sizes to its
  content, so one long Azure name would take the page sideways instead of wrapping inside its own
  card; `.mn-row-name` carries `overflow-wrap: anywhere` for the same reason.
- No rule hides a figure for width. At 390px and 320px the chart keeps its scale, the stats wrap
  to a second row and the row amounts stay beside their names.

### Wearable sync on v2: where the pane departs from the mock

`docs/mocks/wearables-platform/15-ops-sync-pane.html` in the Aria monorepo is the approved
design (Stadiora/Aria#12704). The pane reads `GET /api/ops/wearable-sync?days=30`, which
app-backend serves from the sync-run ledger and the daily freshness snapshot added in
Stadiora/Aria#12290, and draws the verdict, the four tiles, the ledger by provider and app,
the 30-day freshness band, the skip reasons, and the failed runs. It departs where the route
does not carry what the mock draws, and names only the departures that carry a decision.

1. **App and Window are the pane's own controls, not shell filters.** The route answers every
   app and both windows in one read, so `App` and `Window` redraw from that answer and never
   re-read. The registry declares no scope, range or environment filter, and a `filterNote`
   says why: sync runs are production only. Server-side runs (a provider poll, a webhook) belong to
   no app, so picking an app drops them from the ledger and a line under the table says how
   many were hidden rather than letting the total silently shrink.
2. **The freshness band ignores the App control, and says so.** Snapshots are kept per
   provider, not per app, so the band prints the route's `scopeNote` above it and draws the
   same thirty columns whichever app is picked.
3. **A day with no snapshot is a labelled gap, never a short bar.** A missing day draws a
   column marked `×`. A day the route lists in `pendingDates` (today, before the 04:40 UTC
   freshness job; Stadiora/Aria#12702) is marked `…` as pending rather than missing, and a route
   that sends no `pendingDates` leaves every gap marked missing. A bar of height zero would read
   as a day on which nothing was fresh.
4. **Degraded hides what would over-count, everywhere it is drawn.** While the ledger is behind,
   "Silent 2 days or more" and "Lag p95" read `Hidden` with the reason, "Sync runs" says it is
   still climbing, and each provider row in the ledger drops its silent and lag figures for
   "silent and lag hidden while the ledger is behind" (it keeps the active-connection count and
   the recorded runs), because a partial day under-counts runs and over-counts silence. A
   provider with connections and no run reads "No runs so far" rather than a failure.
5. **No drill-down page, no Provider or Error-code filter toolbar, no Export CSV, no Copy run
   key.** The mock's section B is drawn in place instead. A provider the hero names (a failing or
   flagged one with failed runs among the newest 50) carries a "See failed runs" button on its
   ledger row. It narrows "Why they failed" and "Failed runs" to that provider, reading the
   `provider` each of the 50 rows already carries, so there is no second read and no route. A
   band above them reads what failed, since when (first and latest start, and the ledger's own
   failed count) and what to do; the causes table gains the mock's first, latest and
   other-providers columns; "Show all providers" undoes it. The App control still applies inside
   it, and "of the newest 50" stays on screen, because the route sends no more than 50. The full
   run key is text a reader can select.
6. **A provider the ledger knows nothing about reads "No connections".** The mock draws Strava
   as switched off; the route does not say whether a provider is off or simply unused, so the
   pane does not guess.
7. **Unavailable is the shell's failure card.** A 503 from the route draws the shared "This
   pane could not be read" card with the route's own sentence, and no figure at all, rather
   than the mock's bespoke outage block.
8. **An error summary is masked before it is drawn.** Provider error text can carry an email
   address or a phone number, so the failed-runs table runs every summary through
   `maskContactDetails` first.

`assets/pane-wearables-v2.css` carries this pane's own shapes. The provider header row is set
off by a rule above it rather than a background wash, because a wash on a table cell paints over
the shared row-hover tint that `scripts/ops-hover-contrast.test.mjs` measures.

### Known contrast debt, inherited — a historical record

**This section is a record of the v1 status palette, not a reading of what pages paint today**
— what it measured, the arithmetic the figures come from, and the two page-scoped fixes that
were shipped against it. Which of these classes anything still draws is the block below, and
that block is derived: a row naming a page and reading `painted where drawn` is a live pairing
rather than history. `.field-error` is one today, on the four pages that draw it, because
`login.html` and `setup.html` still load `ops.css` — its 5.321 below is the ratio those two
pages still paint. Both of those fixes have since been deleted,
and every pane is now on the v2 layer, with its own `pane-*-v2.css` and its own inks. It is kept
because the arithmetic recomputes from the shipped tokens and the palette owner acts on these
numbers, and because the first pane to draw one of these classes again inherits the debt with it.

What changed, and when:

- Every pane in the rail moved to v2. App releases and Look up a user — the two pages the second
  table below is about — moved with the rest; the epic closed when Cloud costs merged as
  `c791c8dac68f08be684902139d601be9107e27c8`. This section used to describe both as pre-remodel
  pages that load no stylesheet of their own (`Stadiora/Aria#10457`).
- `operate.css` was deleted, all 257 lines of it, in `aria-website#74`
  (`eae7de31041ffc5e4c773ff662b6821ad09ac5ec`), and the light-theme badge block at the end of
  `ops.css` went in the same change. Those were the two fixes this section describes as live
  (`Stadiora/Aria#10639`).
- `ops.css` itself is now loaded by `login.html` and `setup.html` only, so a rule in it reaches
  the sign-in and setup pages and nothing else. The block under Layout above is where that is
  read off the pages.

Which of these classes any page can still draw is therefore derived rather than remembered. A
`(no page)` means no file the scan can read assembles that token; `no sheet declares it on
<page>` means the page writes the token and loads no stylesheet that carries a rule for it.

```claims id=v1-status-classes
.badge = declared in ops.css; drawn by (no page)
.badge-ai = declared in ops.css; drawn by (no page)
.badge-brand = declared in ops.css; drawn by (no page)
.badge-crit = declared in ops.css; drawn by (no page)
.badge-info = declared in ops.css; drawn by (no page)
.badge-ok = declared in ops.css; drawn by (no page)
.badge-warn = declared in ops.css; drawn by (no page)
.tag = declared in ops.css; drawn by (no page)
.tag-backend = declared in ops.css; drawn by (no page)
.tag-coaches = declared in ops.css; drawn by (no page)
.tag-mobile = declared in ops.css; drawn by (no page)
.tag-watch = declared in ops.css; drawn by (no page)
.callout = declared in ops.css, pane-evaluations-v2.css, pane-releases-v2.css; drawn by evaluations.html, releases.html; painted where drawn
.callout-ai = declared in ops.css; drawn by (no page)
.callout-crit = declared in ops.css; drawn by (no page)
.callout-info = declared in ops.css; drawn by (no page)
.callout-warn = declared in ops.css, pane-evaluations-v2.css; drawn by evaluations.html; painted where drawn
.verdict-better = declared in ops.css; drawn by (no page)
.verdict-slightly-worse = declared in ops.css; drawn by (no page)
.verdict-worse = declared in ops.css; drawn by (no page)
.flagchip = declared in ops.css; drawn by (no page)
.build = declared in ops.css; drawn by (no page)
.masked = declared in ops.css, pane-users-v2.css; drawn by users.html; painted where drawn
.reveal-note = declared in ops.css, pane-users-v2.css; drawn by users.html; painted where drawn
.nav-count = declared in ops.css; drawn by (no page)
.btn-danger = declared in ops.css, pane-settings-v2.css, shell-pane-v2.css; drawn by commissions.html, jobs-live.html, run-history.html, schools.html, settings.html, users.html; painted where drawn
.field-error = declared in ops.css, pane-alerts-v2.css, pane-evaluations-v2.css, pane-review-admin.css, pane-users-v2.css; drawn by evaluations.html, login.html, problems.html, review.html, setup.html, users.html; painted where drawn
```

Three lines in that block are worth reading twice:

- **`.btn-danger` is drawn, and painted.** Settings writes it on the revoke controls and on the
  confirmation's submit; Happening now and What happened write it through `job-actions-v2.js`.
  `pane-settings-v2.css` and `shell-pane-v2.css` declare it for the pages that draw it. The 4.49
  and 3.79 figures below are `ops.css`'s inks over `ops.css`'s tint, which is not what paints it
  now. No figure in this file describes the v2 pairing. `check-ops-contrast.mjs` is **not** that
  oracle either: it fixes its page to `/ops/shell-v2.html` and never opens these panes, so the
  live pairing is unmeasured by anything in the tree. That is a gap, stated as one rather than
  closed with a pointer at a guard
  that does not look.
- **Two classes were written with nothing behind them, and are not any more.** `.masked` and
  `.callout-warn` were both tokens whose rule stayed in `ops.css` when their pane moved to v2,
  so the page that wrote them loaded no sheet declaring them. `aria-website#83` gave
  `pane-users-v2.css` a `.locked.masked` rule and `aria-website#84` gave `pane-evaluations-v2.css`
  a `.callout-warn` rule, and both lines now read `painted where drawn`. **Nothing in this
  section was edited to say so either time** — the block is derived, so each sibling merge moved
  its own line, and this PR found out both times by running red on a rebase.
- **`.field-error` is drawn on four pages and painted on all four.** It is the one pairing in
  this record that is still live rather than historical, which is why the 5.321 figure below is
  a measurement of the sign-in and setup pages as they stand and not of a page that is gone.

The badge, flagchip, platform-tag and verdict vocabularies are assembled by nothing the scan can
see — every one of their rows reads `(no page)` — but that too is the block's answer rather than
this sentence's, and a class that starts being drawn again moves its own line.

What the figures were. The ratios are computed rather than eyeballed, and are reproducible from
the shipped tokens. The badge tint is semi-transparent, so the background that decides is the
tint composited over whatever the badge sits on: `composited = 0.11 x status token + 0.89 x
parent surface` in sRGB, because `--tint` was 11% in the light theme, then the WCAG 2
relative-luminance ratio. The operate panes put a badge on `--surface-1` `#FFFFFF` (a card, the
alert list, the drawer), on `--surface-2` `#F6F8FB` (an alert row on hover, the runbook card) and
on `--bg` `#EEF2F7` (the filter bar). The page was the darkest of the three, so it was the one
that had to clear 4.5:1.

| Badge | Ink was | Ink now | On a card | On a hovered row | On the page |
|---|---|---|---|---|---|
| `.badge-crit` | `#C8322B` | `#AE2C25` | 4.505 to 5.580 | 4.247 to 5.260 | 4.030 to 4.991 |
| `.badge-warn` | `#9A5B06` | `#885005` | 4.665 to 5.652 | 4.399 to 5.331 | 4.176 to 5.060 |
| `.badge-ok` | `#047857` | `#046B4D` | 4.695 to 5.591 | 4.429 to 5.275 | 4.205 to 5.008 |

All three cleared 4.5:1 on every surface those panes drew them on. Before the fix, only the card
cleared it and only just. The two variants those panes drew but the fix did not touch already
passed: `.badge-info` was 5.649 on a card and 5.058 on the page, and the plain `.badge` 6.82 on
its own opaque fill. That fix lived in the three rules at the end of `operate.css`, and went with
the file.

An earlier version of this section recorded 4.15 / 4.22 / 4.27 before and 4.55 or better after.
Neither figure reproduces from the tokens, and the before figures also disagreed with W1's own
record of 4.04 / 4.21 / 4.17 for crit / ok / warn over the page background, which does match the
table above. The palette owner acts on these numbers, so they need to be recomputable.

The callout fix is the one piece of this that is still in a file a page loads. Warning and
critical callout inks measured 4.41:1 and 4.26:1 in the light theme *only when the callout sat
directly on the page background*, which is darker than a card; on a card they passed. A
translucent tint takes its final colour from whatever is behind it, so the same component had two
different ratios depending on where it was put. The fix mixes the tint into `--surface-1` instead
of into transparency, which makes the fill, and therefore the ratio, independent of the surface
underneath. They measured 4.94:1 and 4.74:1 after it. No approved hue changed, and dark was
unaffected. It is in `ops.css`, so what it reaches now is `login.html` and `setup.html`.

The second fix was the same shape, for App releases and Look up a user, and sat at the end of
`ops.css` scoped by the page rather than by the file:
`[data-theme="light"] body:is([data-page="releases"], [data-page="users"])`. Both panes have
since moved to v2 and that block has been deleted, so the table below is a record of what the v1
pages measured, not of what those pages paint. The surface that decided was the selected match
row, `--brand-dim` over a card, compositing to `#E3F3F6`; the worst pairing on either pane
composited twice, a state badge inside a `.build` chip already tinted with the same hue. Same
formula as above, with `--tint-soft` 9% for a platform tag and no tint at all where the ink went
straight onto a card.

| Pair | Ink was | Ink now | On a card | On a hovered row | On a selected row |
|---|---|---|---|---|---|
| `.badge-crit`, `.flagchip.is-crit` | `#C8322B` | `#AE2C25` | 4.494 to 5.566 | 4.241 to 5.253 | 3.976 to 4.925 |
| `.badge-warn`, `.flagchip.is-warn` | `#9A5B06` | `#885005` | 4.668 to 5.656 | 4.408 to 5.341 | 4.111 to 4.982 |
| `.badge-ok` | `#047857` | `#046B4D` | 4.688 to 5.583 | 4.428 to 5.274 | 4.139 to 4.930 |
| `.tag-mobile` | `#0E7490` | `#0D6880` | 4.716 to 5.586 | 4.457 to 5.280 | 4.196 to 4.971 |
| `.tag-coaches` | `#7C3AED` | `#7434DF` | 4.978 to 5.560 | 4.706 to 5.257 | 4.390 to 4.903 |

And the double-tinted pairing, on a card: `.badge-crit` inside `.build.is-blocked` 3.852 to
4.771, `.badge-ok` inside `.build.is-live` 4.059 to 4.834. 4.771 was the worst figure either pane
produced after the fix, and 3.852 the worst before it. Of the 36 pairings the two panes drew with
a status token as text, 17 were below 4.5:1 and none was after.

Every figure above is the arithmetic, so it recomputes from the tokens. The same pairings were
also measured against what the browser composited at the time, by walking each element's ancestor
background chain: those agreed to within 0.03 (the engine mixes at a precision the hex round trip
here does not keep), and the worst rendered pairing on either pane was 4.778. Deleting the five
rules at run time and re-measuring brought back exactly five failures, worst 3.970, which is what
made them load bearing rather than decorative. The lowest rendered figure on the v1 App releases
pane was not in the table at all: `--text-3` on the tinted `.build` chip at 4.586, recorded so
the next person to darken a chip knows how little room was left.

Three of those rows already passed and were moved anyway: `.verdict-worse` 5.321 to 6.590,
`.verdict-slightly-worse` and `.reveal-note` 5.422 to 6.570, `.verdict-better` 5.484 to 6.531.
`.verdict-worse` and `.badge-crit` were drawn in adjacent cells of the same release-health row,
and two reds a shade apart in one row read as a mistake rather than as a palette.

Deliberately untouched on those two pages, with the worst figure each reached on them:
`.badge-info` and `.flagchip.is-info` 4.837 inside a `.build` chip and 4.998 on a selected row,
`.badge-brand` 4.825, the plain `.badge` 6.821 on its own opaque fill, `.masked` 4.706 — the
figure is of `ops.css`'s rule, which is no longer what the users pane loads — `--text-3` on a
selected row 4.771, and `.field-error` 5.321. `.field-error` had a second reason: the sign-in
page draws it too, and darkening it under a page scope would have given one component two inks
across pages for no contrast gain. That is still true, and the block above is where the
pages it is drawn on are counted.

What was left unfixed. These were recorded so that the first pane to draw one did not ship it
unnoticed, and that is still what they are for; the block above is what now decides whether
anything draws them:

| Pair | Light ratio |
|---|---|
| `.nav-count.is-crit`, `.btn-danger` on their `ops.css` tint over a card | 4.49 |
| `.btn-danger:hover`, same | 3.79 |
| `.tag-backend` on its tint | 4.46 |
| `.badge-crit` / `.badge-ok` / `.badge-warn` over the page background, with neither scoped fix | 4.04 / 4.21 / 4.17 |

The `.btn-danger` rows are `ops.css`'s ink over `ops.css`'s tint. Settings draws that class from
its own sheet now, so those two figures no longer describe the only place the class is drawn —
and nothing measures what does, because `check-ops-contrast.mjs` only ever loads
`/ops/shell-v2.html`. The last row was
the badge fix's own boundary: it closes for good on the day the status tokens themselves are
darkened, which is a decision about the approved palette and belongs to whoever owns it — the
base tokens are also the dots, the chart series, the meters and the callout borders.

Dark mode passed throughout and was untouched. Both badge overrides were scoped to
`[data-theme="light"]`, so the dark inks were the ones W1 shipped: over the same three surfaces
and the same 14% tint, the lowest of the four badges was `.badge-crit` on `--surface-2` at 5.200,
and `.badge-info` the next at 5.457. Every other pairing was 5.657 or better.

What measures contrast now is `scripts/check-ops-contrast.mjs`, on the rendered page rather than
from the tokens; the section after next is about what it can and cannot see.

## After a deploy: guardian links smoke check

Run this once, after the Aria API serving the guardian-link routes (Stadiora/Aria#20038) is live
and the site with the Guardian links card is published. Use a synthetic user (a designated test
account with at least one guardian link), never a real athlete's account.

1. **Owner sees the list.** Sign in to `/ops/` as an owner, look up the synthetic user, and open
   it. The Guardian links card lists the links with relationship, organizations, status and dates.
   The network tab shows `GET /api/ops/users/<reference>/guardian-links?limit=50&offset=0`
   answering 200. A pending link has no End link button; an active one does.
2. **Viewer sees no End.** Sign in as an Ops viewer and open the same user. The card says it is
   visible to owners and operators, no End link button is drawn, and no `guardian-links` request
   is sent.
3. **No auth is refused.** `curl -i https://<ops-api-host>/api/ops/users/<reference>/guardian-links`
   with no `Authorization` header answers `401`.
4. **End works, on the synthetic account only.** Still as an owner, End one active link on the
   synthetic user: choose a reason, confirm, and enter the password if asked. The network tab
   shows `DELETE /api/ops/guardian-links/<relationshipId>` answering 204, the card says
   "Guardian link <id> ended.", and the list read again shows that link as Ended with no End link
   button. This is the one write in the check, so it needs a synthetic link you can afford to
   lose; if the account has only one active link, add another first. Never do it on a real
   athlete's account.

If step 1 shows "Could not load guardian links" with a 404, the API is not live yet: wait, do not
republish the site.

## Working on it locally

Serve the repository root and open `http://127.0.0.1:8000/ops/login.html`:

```bash
python3 -m http.server 8000
```

`assets/api.js` points at the production API and can only be redirected when the page itself is
served from a loopback address, by setting `localStorage['ops-api-base']`. A deployment on the
real origin always talks to production.

Two things constrain what that override can point at. Production CORS does not allow `localhost`,
so a loopback browser cannot call the real API at all. And the pages carry
`connect-src 'self' https://api.runwitharia.com`, where `'self'` is the loopback origin **including
its port**, so an override naming any other port is blocked by the policy before it reaches the
network. A local stub therefore has to be served from the same origin and port as the static
files: one small server that serves `/ops/` and answers `/api/ops/*`, with the override set to
that same origin. `python3 -m http.server` on its own serves the files but answers no API, so the
sign-in form is as far as it goes.

A stub therefore has to answer at least `/api/ops/auth/login`, `/api/ops/auth/session` and
`/api/ops/auth/refresh` before any pane will render, because the shell holds every pane behind a
confirmed session.

The same stub is what makes the pane fixtures usable: it has to serve the fixture document too,
because a cross-origin fetch for it would be refused by `connect-src` for the same reason a
cross-origin API call would be.

`scripts/check-ops-narrow-overflow.mjs` is one such stub, written for a narrow-viewport
regression and reusable as a starting point. It serves this repository, answers the auth calls
and the reads behind every pane except two — `/api/ops/usage` gets an empty envelope (except while it is laying Growth out, which gets seven
and thirty day answers with figures in them) and
`/api/ops/costs` a period that has not published, so Usage detail and Money are laid
out with no figures in them — lays **every
pane the registry declares** out in headless Chrome at **each width in the `guard-constants`
block below**, in both themes, and
fails if `documentElement.scrollWidth` exceeds the viewport. More than one width because an overflow that
reproduced on CI's fonts at 375px reproduced on macOS only at 360px, and a guard a reviewer
cannot make fail locally is a guard that gets argued with instead of read. Before it measures a
pane it requires that pane to have drawn a string only its loaded state draws, because the panes
that read something answer an empty read with a failure card of their own, and a failure card
fits any viewport. Run it with `node scripts/check-ops-narrow-overflow.mjs`; it also runs in CI
on any change under `ops/`.

`shell-v2.html` needs none of that. It calls no API, so `python3 -m http.server 8000` and
`http://127.0.0.1:8000/ops/shell-v2.html` is the whole setup.

Today reads `ops-pane-fixture-overview` for its summary read, on the same terms as the two understand panes: a
relative path to a same-origin JSON document holding one `{ "data": ... }` envelope, honoured only
on loopback. The other seven reads have no fixture hook. It is the only practical way to see the
states the live API will not produce on demand — a window nothing reported, a comparison the
retention horizon refused, a day with no stored reading.

### What checks this

| Check | What it can see that nothing else can |
|---|---|
| `node --test --test-concurrency=4 scripts/*.test.mjs` | The accessible name every chart derives, that preview state is applied in **both** directions, and that the theme button re-resolves each chart's colours. Runs `scripts/ops-aria-shell.test.mjs` alongside the pane tests. |
| `scripts/ops-shell-pane-v2.test.mjs` | That the rail cannot drift from the registry, that a pane is offered exactly the filters it declared and never one more, that a role without access gets a named refusal rather than a blank pane, that the three gates stay mutually exclusive, that a pane flagged `plainHead` draws its title with no line under it while still keeping its question for the tour, and that the v2 formatters still agree with the v1 ones they were ported from. |
| `scripts/ops-overview-v2.test.mjs` | That every figure's window label comes from the answer, that a block which is not `ready` prints words and never a numeral, that the two apps are never added together, that a day with no stored reading breaks the line instead of joining across it, that the omissions card is drawn from the answer, that a change pill's chevron follows the figure's own sign rather than its tone, that each app keys the same colour in the tile as in the chart legend, that "Most paying in 8 weeks" is drawn only for a count strictly above each of the 56 days before it and for no tie, gap, short or missing series, and that a growth read which fails hides that one tile and nothing else, and that every doorway points at the pane the registry says owns it. |
| `scripts/ops-registry-filters.test.mjs` | That every filter the registry declares is one the pane behind it can act on — for every pane on the v2 bootstrap, Cloud costs excepted, where only the declaration is held: the value the operator picked either reaches that pane's own read in a field of the same name, or narrows what the page draws, proved from the call the pane recorded and the DOM it wrote rather than from anything a file says about itself. It locks its own coverage as well, so a pane that gains a filter is red here until somebody writes down how that filter is acted on. |
| `scripts/ops-run-history-v2.test.mjs` | That the operator's window reaches the answer rather than the request, that a problem still open from before the window stays inside it, that a full page reads as a floor and says why, that the same rule in two request types is two reasons and in one is a count, that the bar draws a window control and nothing else and says why the other two are gone, that a custom window asked for in the URL is clamped back to the window the pane starts on, that run content is locked until an owner opens a run and gives a reason, that the reveal retry preserves that reason across fresh authentication, that not-retained sections say why and Hide content removes retained text from the DOM, that operators see no reveal control or hint, that the privacy guarantees are on screen as sentences, and that the read carries its querystring as well as its path. |
| `scripts/ops-jobs-live-v2.test.mjs` | That the pane reads `/api/ops/jobs` and nothing else, carrying no querystring because it declares no filter; that a count the route could not produce is drawn as absent rather than as zero, that an idle queue says which of the two it is, and that a queue scope the route leaves unstated reads unread rather than complete; that a run whose worker stopped reporting in reads given up on and one still reporting in but past its kind’s usual duration reads overdue, each counted and flagged in its own right so neither half of that band rests on the other being non-empty, with the multiple printed from the response rather than from the sentence; that a lane whose contents cannot be read is not drawn as an empty one; that a truncated working set says so; that a rate travels as its own numerator and denominator and a period figure publishes its window; that the refresh chain arms exactly one timer, never overlaps two reads, cancels when the tab is hidden or the page is left, arms nothing when a read lands after the operator paused as well as after they left, re-arms on return, and gives up after five failures with a way back; that a refresh keeps the operator’s focus and the table’s scroll position rather than rewinding either; that a failed refresh leaves the last reading on screen and says how stale it is, while a failed first read takes the pane; that the job table’s scroll box is named, focusable and reachable; that no class the pane draws is one only the retired v1 sheet defines — read off the DOM the pane actually builds across six states, one of them driven to a stopped chain by interaction rather than by a fixture, rather than parsed out of its source, because three successive parsers were each green over a delivery shape nobody had taught them, and a sweep of what was built has no shapes left to miss; the source parse is kept, pointed the other way, so a class literal the sweep never saw names a branch no state boots, which narrows the remaining state axis without closing it — it reaches such a branch only when no other node in the swept panel carries that class, **including nodes the shell wrote**, which is how `btn-primary` looked reached while the pane's own branch was not; and a literal DELETED from the source is outside it entirely, which is why the way back from a stopped chain asserts its own primary class; it matches selector text, so the resolved proof against the rules reaching each node stays `scripts/check-ops-result-view.mjs`; that a job id which looks like an address is masked; and that the pane loads neither the retired awaiting-data module nor the alerting model it used to fall back to. |
| `scripts/ops-alerts-v2.test.mjs` | That taking a problem on and closing it stay two different calls and that a close carries the note it was written with; that an unacknowledged problem says nobody has it; that a read which came back full reads as a floor and names the recent problems it is missing; that severity is filtered by the API and category on what came back, and a scoped figure says so; that the same problem in two answers is one problem; that an empty page proves which kind of empty it is, including over a failed **rules** read, where the pane has not got the fact that tells the two kinds apart and states neither; that a capped closed read is disclosed, never reported as a zero, and on a window hedges the queue's own count as well as the closed list, while leaving the count it cannot shorten alone; that one failed read degrades rather than blanks the pane; that no reading is printed without the unit its rule gives it; that the rail count comes from the read and goes when the read cannot see it; that a rule switch is the owner's and everybody else sees the true state; and that every severity is a word, not only a colour; that picking a severity leaves the operator standing on the same button rather than replacing it; that every control which is destroyed or disabled by being used hands focus back — the five re-reads and all four of the re-reads a write starts to the content region, the three refused writes to the control itself, the record retry to the Details button that owns its region, and the first read, which destroys nothing, to nowhere — measured from focus parked on `<body>`, which is where a browser puts it when a control is disabled or removed, and in the other direction from focus parked on a control that survives, which must not be moved; and that a refused close and an unreadable record are announced rather than written where nobody is told to look; and that a problem already closed is offered neither of the two controls the server would refuse. |
| `scripts/ops-growth-v2.test.mjs` | That Growth reads the summary, the seven day and the thirty day usage, the releases and the growth route, and nothing else; that Momentum is new accounts and paying subscribers each against the week before, that a week the route could not count is "No comparison yet" and never no change, that a count not sent is no tile and neither is no card, and that a growth read which is down, not deployed or empty leaves out Momentum and nothing else, with no Try again and no error; that a link still carrying `scope`, `range` or `env` is redirected to Usage detail with the query intact and without a read; that the headline is the platform's distinct count and the change against last week an absolute difference of two counts; that a day with no reading breaks the line and is named, or counted past three; that the second line is drawn and named only when it is the same length as the first; that every figure in the app rows, feature use and coming back is a count, never a percentage; that the counts are drawn on both sides of the 50-person floor and not at all for an answer that is not reporting; that the change against last week is drawn only from a previous count and a comparison the route sent; that sessions are "not reported", never zero, for a window with no stored days, and the days they cover are named when that is part of the week; that a week too early to tell is a dash with a word for a screen reader; that each of the four core reads degrades only its own sections and retries alone, and that all four down is one failure with one Try again however Momentum answers; and that every class the pane draws has a rule in a loaded sheet. |
| `scripts/ops-usage-v2.test.mjs` | That a rate over a group under the reporting floor is withheld with its reason and that a ratio delivered as a decimal goes through the same floor, that a window with no stored days prints its stored-day figures as not reported rather than as zero, that the two apps are never added, that a day with no reading breaks the line rather than being joined across, that the age of the answer comes from the rollup recompute rather than from the window's end — the field that makes the stale path reachable at all — and says how far behind it is once a nightly run has been missed, that an answer under the floor which carries the apps is drawn with every count and no share, including the people who came back in each week of a signup group under the floor, and the route's own sentence while one with no apps is still the too-little card, and that every picture of data is either named with its data or hidden. |
| `scripts/ops-meter-severity.test.mjs` | Measured in pixels in Chrome, not read from the sheet: that a meter's severity is carried by a notch count as well as a hue, that its value and its fill hold their contrast against the card in both themes, and, since the Usage meters are the board's own series bars (`.meter.tone-cyan`, `tone-violet` and the rest, which carry no severity), that each series colour takes the `-ink` grade and no two of them collapse into the same fill. Run locally with `CHROME_PATH` set; it is not a CI job, and `scripts/ops-meter-severity.battery.mjs` proves each claim fails when the thing it guards is removed. |
| `scripts/ops-spend-v2.test.mjs` | That the picker offers the four windows and each one reaches the read as `range`, with the newest pick winning when two reads cross; that a month nobody chose falls back to the closed month and one somebody chose never does; that the headline figures are the bill's own — the daily average over the days actually billed, the latest billed day, the forecast for an open month only — and that the dollar change beside the percentage is printed only when the page can reproduce the route's own basis points from the two totals; that a day, a row or a total with no source is a gap or words and never a zero; that the rows are re-summed on the page and the line under them appears only when they differ from the bill, a row with no amount being its own reason; that the `ungrouped` row is drawn with its own words and the AI row is the only violet one; that the chart's scale always tops the highest day, the chart is named with its data and draws no `<text>`, and switching the cut redraws from the answer already in hand and returns focus only to a button that held it; that no view is offered that the answer did not carry; that the budget is drawn only against the same month, from the route's own ratio and in its own currency, and its read failing is not the pane failing; that the age of the answer is printed once the poller is behind — against the answer's own publish lag rather than a constant in the pane — and a missing collection time is said; that the poller's own words are used and masked; that the date line under the title is the collection time in UTC and only when there is a bill to date; that each availability state gets its own title and the route's own sentence, an unknown state is not read as the nearest known one, and a failed read says so and its retry reads again; that the two columns stack on a narrow screen with `minmax(0, …)` tracks, a long name wraps inside its own card and no rule hides a figure for width; that the page loads the v2 sheet and no v1 one under a strict policy; that the sheet states no colour of its own, checked twice over — an allowlist over declaration values, which sees a named colour, an `oklch()` and a `color-mix()` carrying a raw one, beside the spelling match it once replaced, which sees a hex or an `rgb()` family wherever it stands including an all-numeric `#333`, a `var()` fallback, a `@keyframes` body and a property no list names; and that nothing in the module writes markup or a style attribute, that its ten CSSOM contacts set only `width`, `top` or `left`, and that the rendered pane carries no other inline property, each on the element it belongs to. **Not covered**: In a property whose name carries none of the colour-bearing words the value scan gates on — `text-decoration`, `text-emphasis` and `mask-image` are the three shapes — **anything the spelling clause cannot read** is seen by neither clause: a named colour, an `oklch()`, a `lab()`, a `color-mix()`. Not only the named colour `text-decoration: underline crimson` names (`Stadiora/Aria#10663`). The gate is what decides it: the same named colour in `border-bottom` is caught, and a hex or an `RGB()` in `text-decoration` is caught. Both clauses are case-blind, so no spelling here is covered in one case and uncovered in the other. Which properties are gated and which spellings are read is the `spend-colour-gate` block below, produced by running the guard's own two matchers rather than by reading them. Which exotic ways to write markup or a style attribute walk through the module guard, and whether the module writes any of them, is the `spend-write-gate` block below — run against the guard's own two patterns rather than counted in a sentence here, which is how this row came to say "none of the four" about a list of three. |
| `node scripts/check-ops-result-view.mjs` | Whether a state the JavaScript can enter is one a loaded stylesheet can **paint**. It drives every pane the registry declares past its landing state to a result view, proves it arrived by a string only that view draws, and then asks two things in real Chrome with no pointer over the page: that a class on a site with a box or its own `hidden` or inline `display: none` is reached by at least one rule from a loaded sheet, and that every positive `aria-current`/`-selected`/`-pressed`/`-checked`/`-expanded` is painted differently from the same shape without it. `Stadiora/Aria#10456` is the shape: `pane-users.js` wrote `is-selected` on the picked match, no sheet `users.html` loads had a rule for it, and every other guard stayed green for the life of the defect. Known failures are enumerated in `KNOWN_UNPAINTED` and `KNOWN_UNPAINTED_STATE`, and each entry must still reproduce. **Not covered**: what its own docblock says it cannot see, each bullet's opening heading is carried in the `guard-blind-spots` block below rather than summarised here — summarising is how this row came to list seven of that docblock's nine. The bullets themselves stay in the guard; the block binds their headings and, where a bullet hides a second blind spot behind a second bold span, the count of the spans beyond the first, summed over its bullets. |
| `node scripts/check-ops-shell-v2.mjs` | Whether the custom properties resolve at all; whether all 33 of them, plus `color-scheme`, hold the exact value the design writes, per theme; whether any chart shape **or any icon on `/ops/shell-v2.html`** reaches that page with no paint; whether a shown `<tr>` is still `table-row`; and — with `aria.js` and then all scripting blocked — what paints **before** any of this runs. All of that is measured on that one page, which is the only page in the repository that draws `aria.js`'s charts and its icon gallery. It does load every other page in `ops/` afterwards, in both themes, but only to catch a console error or a page that rendered nothing: a pane shipping an unpainted icon is **not** seen here. |
| `node scripts/check-ops-contrast.mjs` | Whether the colours a rule actually **asks for** can be read where they land: the resolved ink over the topmost paint at each run of text, as a WCAG ratio, at every rendered text site in both themes and all four states. Token pinning cannot see this — a rule asking for the wrong token leaves every token defined and correct. |
| `node scripts/check-ops-narrow-overflow.mjs` | Every pane `assets/pane-registry.js` declares, at **each width in the `guard-constants` block below** — the list is read out of the guard, because this row said "375px and 360px" through the rebase onto the commit that added a third — in both themes: that nothing is past the right edge of the document on any of them, and that each page measured was the pane the registry pointed at, had reached its ready gate, had drawn more than a handful of elements, and had drawn **a string only that pane's loaded state draws** — Overview, App releases and Settings each answer an empty read with a failure card that passes every other gate and clears the element floor, so without that last one the sweep would shrink from ten laid-out panes to seven while still reporting ten — **measured once and written down, not derived**: which panes answer an empty read with a failure card is a runtime behaviour, and the ten is the registry's, bound by the `panes` block above. The swept count is compared against the registry's own, so a pane that silently stops being measured is a failure rather than a shorter run. On the Problems pane it additionally requires the longest sentence the pane can put in a rule row to have been laid out. Its failure message skips cells inside a horizontal scroller when it names the widest offender; that affects **diagnosis only** — the pass/fail decision is `scrollWidth > viewport` on the document and no filter touches it. |
| `node scripts/check-ops-theme-redraw.mjs` | Whether pressing the theme button repaints the page. A colour resolved at **draw time** is only correct for the theme it was drawn in; this loads every pane `assets/pane-registry.js` declares plus `/ops/shell-v2.html`, clicks the real button, and requires **every node's** resolved paint to equal the paint that node carries on a **fresh load** of the same page in the theme the button switched to — sixteen paint properties per node, with a `url(#id)` gradient resolved to its stops, because the ids are minted per draw. Two assertions stand either side of that one: that the two fresh loads differ at all, so the comparison is not vacuous on a page the theme never reached, and, on the pages that draw `aria.js`'s charts, that every shape painted from a token holds the palette's pinned value — the only one of the three that would notice `aria.css` drifting away from the palette, since a page compared against itself agrees with itself. Both directions, every page. The sixteen are `PAINT_PROPS`, listed in the `guard-constants` block below. **Not covered**: what its own docblock says it cannot see, each bullet's opening heading is carried in the `guard-blind-spots` block below rather than summarised here. |
| `node scripts/check-ops-dialog-hit.mjs` | Whether a confirmation dialog that is entirely correct in the DOM is **reachable by a mouse**. `Stadiora/Aria#10688` is the shape: the Settings pane's revoke dialog sat at `z-index` 60 under its own scrim at 90, so `elementFromPoint` over the confirm button returned the scrim and a real click never landed, while every unit test — element present, role correct, focus trapped, submits from the keyboard — passed. Two assertions per dialog, because each alone has a hole: every interactive control is hit-tested at its centre **and four inset corners** and must return itself or a descendant; and the dialog is screenshotted with the scrim in the DOM and again with it removed, and almost every pixel must be unchanged — the comparison is not byte equality but **two gates in series**, both in the `guard-constants` block below: a pixel counts as changed only once it moves by more than `PAINT_PIXEL_DELTA`, and the run passes while the share of pixels that did counts under `PAINT_COVERAGE_LIMIT`. Both holes run the flattering way and both are real: a scrim that dims the whole plate by two units of 255 changes every pixel and scores a coverage of zero, and a scrim over a twentieth of the dialog passes however hard it dims that twentieth. A scrim carrying `pointer-events: none` passes the hit test while still painting a dim and a blur over the dialog. Neither assertion compares `z-index` numbers: stacking is resolved from the whole ancestor chain, so the browser's answer is the only one worth having. It also opens the same dialog on a phone held sideways, 667 by 375, where the fixed bottom bar can reach the card, and shoots the dialog with the bar and again with it hidden: the page behind an open dialog is inert, so a bar painted over the dialog lets the pointer through and only the paint comparison can see it. The drawer this check once measured (`Stadiora/Aria#12909`) had the same failure shape and is gone. It fails rather than skips when it opens no dialog. |

The `33` in that first row is not typed either. It is the size of the guard's own two pinned
tables — the per-theme palette and the tokens it holds invariant across themes — counted out of
the file:

```claims id=shell-v2-pins
palette tokens pinned for dark = 26
palette tokens pinned for light = 26
tokens pinned the same in every theme = 7
tokens pinned in total for dark = 33
tokens pinned in total for light = 33
color-scheme pinned per theme = 2
```

Which browser guard runs where is read out of the guards and the workflows, so a guard added
next week is a red run here rather than a paragraph that quietly describes all of them but the newest: the
workflow whose job line carries `node scripts/<guard>`, and the pages the guard's own source
names — `every pane the registry declares` where it boots from `OpsPaneRegistry` rather than
from a literal list. This says what each guard **loads**, which is the half that goes stale; what
it then asserts on each page is the table above.

```claims id=browser-guards
check-ops-contrast.mjs = ops-contrast.yml; /ops/shell-v2.html
check-ops-dialog-hit.mjs = ops-dialog-hit.yml; /ops/settings.html
check-ops-narrow-overflow.mjs = ops-narrow-overflow.yml; every pane the registry declares + /ops/shell-v2.html
check-ops-result-view.mjs = ops-result-view.yml; every pane the registry declares + /ops/run-history.html
check-ops-shell-v2.mjs = ops-shell-v2.yml; every page in ops/
check-ops-theme-redraw.mjs = ops-theme-redraw.yml; every pane the registry declares + /ops/shell-v2.html
```

The **numbers** in that table are not typed either. Each is the value the guard
itself holds, evaluated out of its own declaration rather than matched as text —
`const WIDTHS = [375, 360, 320]` is read here as three numbers, so a fourth
viewport is a fourth entry rather than a longer line a substring test still
passes. Every one of these was a word in a sentence until the guard moved
underneath it.

The narrow overflow sweep also lays out the design-system reference
`/ops/shell-v2.html` at every listed width in both themes. It verifies the
reference title, preview content and state picker before measuring the document.
The existing ops pane tests reject bare numbers next to named constants or
selected printed counters in guard-script and ops-workflow comments. Use the
run output for current totals; mark one-off observations as `(measured: N of M)`.

```claims id=guard-constants
check-ops-contrast.mjs STATES = live, loading, empty, degraded
check-ops-contrast.mjs STATES length = 4
check-ops-dialog-hit.mjs PAINT_PIXEL_DELTA = 2
check-ops-dialog-hit.mjs PAINT_COVERAGE_LIMIT = 0.05
check-ops-narrow-overflow.mjs WIDTHS = 375, 360, 320
check-ops-narrow-overflow.mjs WIDTHS length = 3
check-ops-result-view.mjs WIDTH = 1280
check-ops-theme-redraw.mjs PAINT_PROPS = color, backgroundColor, backgroundImage, borderTopColor, borderRightColor, borderBottomColor, borderLeftColor, outlineColor, textDecorationColor, caretColor, columnRuleColor, accentColor, fill, stroke, stopColor, boxShadow
check-ops-theme-redraw.mjs PAINT_PROPS length = 16
```

The five hit-test spots per control are **not** in that block: they live in an
array inside a template literal evaluated in the browser, not in a top-level
declaration this check can resolve, so they stay prose and stay unproven here.

What each guard says it **cannot** see is read out of the guard too — the
**leading bold run** of each bullet under its own NOT COVERED section, in its
order. A guard whose docblock has no such section says so on its line rather
than going quietly missing, and so does one that rewrites its bullets as prose.
Summarising a list like this in a sentence is how the result-view row came to
carry seven of nine.

A heading is not the bullet. A bullet that names two blind spots in two bold
spans contributes only its first, and `check-ops-narrow-overflow.mjs` has one:
**Look up a user is measured before any lookup** also covers **Aria quality
before any operation is submitted**, and only the first of those two is a line
below. Telling a second heading from ordinary body emphasis needs the English
parsed, so this does not try — each guard instead ends with an exact **count of
the bold spans beyond the first, summed over its bullets**. Summed, not counted
per bullet: a per-bullet tally is a boolean, and a third span added to a bullet
that already carried two would not move it. That number names nothing; it
refuses to hide something, and it is what makes the narrower claim in this
paragraph checkable rather than a promise. A bolded word in a body moves it too.

Bullets are read out of each guard's **leading docblock**, and two guards state
blind spots outside theirs: `check-ops-shell-v2.mjs` says what its icon
sweep does not measure — an ink too close to what is behind it, and all of
geometry but `stroke-width` — and `check-ops-contrast.mjs` carries a long
`NOT COVERED, on purpose` section. Both are in `source-anchors` above, which is
where every line number that points at code IN THIS REPOSITORY now lives — a citation into
the Aria monorepo, such as `opsUsageView.ts:932`, is outside the rule, not an exception to it
— and the one exception here is the
citation that is itself the record of a drift, published row by row in
`exempt-citations` below and counted by the run, which reports it as
`prose line citations` — the number that used to sit in this
sentence was wrong by 343 lines, and the round that removed it re-typed the other
one here, three lines up, in the same sentence that said it had not. Neither is carried below, and until the round
that found this both read `(no blind-spot section)`, which is the same sentence
a guard with nothing to declare would print. The sentinel now says which
docblock it looked in, and every guard carries a count of the lines **anywhere**
in it that open like a blind-spot heading, so a section outside the docblock
flips a line rather than arriving in silence — **provided the matcher can see
its heading at all**, which depends on the wording *and* on the comment marker
it sits behind.

That edge is not described here. It is **measured** and published at the head of
the block: one row per probed heading line, each handed to the real matcher and
reported `SEEN` or `INVISIBLE`, under a row carrying **how many** there are so
that no paragraph has to. (The paragraph below used to carry it, and when the
table grew this one was updated and that one was not.) The `INVISIBLE` rows are the
interesting half — a section headed `KNOWN GAPS:` or `What this sweep cannot
see:` is read by nothing and counted by nothing, and so is a recognised phrase
written after `//`. They are in the block precisely because they are holes, and
because a matcher that starts or stops seeing any of them flips its line either
way.

The first spelling of this paragraph claimed a three-phrase list, parsed out of
the matcher's own source, was "the net's real width". Round 3 of PR #111 showed
it was not, twice: reverting the marker half of the matcher left the published
list **identical**, and a phrase added as a second top-level branch was matched
by the matcher and **missing** from the list. Both were green. A regex parsed
for one substring of one of its two dimensions is a description of a net, not a
measurement of one, and over-firing was disclosed before under-firing — the
wrong way round in a file whose defect class is the quiet direction.

Within the phrases the census below reports as SEEN, the count is syntactic and deliberately dumb —
a line inside `check-ops-narrow-overflow.mjs` refers back to its own section and
counts as a second one — because a dumb tripwire that fires is worth more here than a
clever one that reads English.

```claims id=guard-blind-spots
(heading probes = 14)
(heading probe: "WHAT THIS DOES NOT COVER, in the words of what was measured:" = SEEN)
(heading probe: "   WHAT IT DOES NOT measure:" = SEEN)
(heading probe: "   WHAT IT DOES NOT check, in so many words:" = SEEN)
(heading probe: "   NOT COVERED, on purpose" = SEEN)
(heading probe: "   NOT COVERED at all:" = SEEN)
(heading probe: "   not covered, in lower case" = SEEN)
(heading probe: " * NOT COVERED, after a continuation marker" = SEEN)
(heading probe: "/* NOT COVERED, sharing the comment opener" = SEEN)
(heading probe: "/** NOT COVERED, sharing a doc-comment opener" = SEEN)
(heading probe: "// NOT COVERED, after a line comment" = INVISIBLE)
(heading probe: "   WHAT THIS SWEEP CANNOT SEE:" = INVISIBLE)
(heading probe: "   KNOWN GAPS:" = INVISIBLE)
(heading probe: "/* KNOWN GAPS, behind a comment opener" = INVISIBLE)
(heading probe: "   see NOT COVERED above for the two panes" = INVISIBLE)
check-ops-contrast.mjs = (no blind-spot section in the leading docblock)
check-ops-contrast.mjs = (bold spans beyond the first, summed: 0)
check-ops-contrast.mjs = (lines that open like a blind-spot heading: 1)
check-ops-dialog-hit.mjs = (no blind-spot section in the leading docblock)
check-ops-dialog-hit.mjs = (bold spans beyond the first, summed: 0)
check-ops-dialog-hit.mjs = (lines that open like a blind-spot heading: 0)
check-ops-narrow-overflow.mjs = Usage detail, and Cloud costs, are measured with no figures in them.
check-ops-narrow-overflow.mjs = Look up a user is measured before any lookup
check-ops-narrow-overflow.mjs = An overflow a container clips.
check-ops-narrow-overflow.mjs = Anything out of the document's flow, and anything past the left edge.
check-ops-narrow-overflow.mjs = Sub-pixel overflow.
check-ops-narrow-overflow.mjs = Every width that is not 375px, 360px or 320px.
check-ops-narrow-overflow.mjs = ops/login.html and ops/setup.html.
check-ops-narrow-overflow.mjs = (bold spans beyond the first, summed: 3)
check-ops-narrow-overflow.mjs = (lines that open like a blind-spot heading: 2)
check-ops-result-view.mjs = One width, 1280px.
check-ops-result-view.mjs = Contrast.
check-ops-result-view.mjs = The accessibility tree.
check-ops-result-view.mjs = A result view nobody drives.
check-ops-result-view.mjs = A class judged per page, not per site.
check-ops-result-view.mjs = A result the scroll box still reaches.
check-ops-result-view.mjs = A result on screen but painted with nothing.
check-ops-result-view.mjs = Character reach does not measure spacing between painted runs.
check-ops-result-view.mjs = Any painted occurrence answers for all of them.
check-ops-result-view.mjs = A sibling combinator's reach.
check-ops-result-view.mjs = Paint that is not a class.
check-ops-result-view.mjs = A rule that reaches a class but changes nothing there.
check-ops-result-view.mjs = Panes with no state pair.
check-ops-result-view.mjs = A state with no unmarked twin on the page.
check-ops-result-view.mjs = (bold spans beyond the first, summed: 0)
check-ops-result-view.mjs = (lines that open like a blind-spot heading: 1)
check-ops-shell-v2.mjs = (no blind-spot section in the leading docblock)
check-ops-shell-v2.mjs = (bold spans beyond the first, summed: 0)
check-ops-shell-v2.mjs = (lines that open like a blind-spot heading: 1)
check-ops-theme-redraw.mjs = Pseudo-elements.
check-ops-theme-redraw.mjs = Anything below the paint properties listed in PAINT_PROPS.
check-ops-theme-redraw.mjs = A gradient referenced by url(#id).
check-ops-theme-redraw.mjs = A page whose DOM differs between the toggled and the fresh load.
check-ops-theme-redraw.mjs = People and usage beyond the state the shared stub's reads produce.
check-ops-theme-redraw.mjs = Any theme beyond the two.
check-ops-theme-redraw.mjs = (bold spans beyond the first, summed: 0)
check-ops-theme-redraw.mjs = (lines that open like a blind-spot heading: 1)
```

The Cloud costs colour guard's own reach is not described here either. The block below is
produced by **running** that guard's two matchers — `COLOUR_SLOT` and `rawColourSpellings`,
lifted out of `scripts/ops-spend-v2.test.mjs` — over a fixed set of probes, so each line is the
guard's answer rather than a reading of it. A `does not look here` or a `cannot read it` is a
hole; they are the NOT COVERED row above, stated as values.

```claims id=spend-colour-gate
property --sp-ink = value scan looks here
property color = value scan looks here
property background-image = value scan looks here
property border-color = value scan looks here
property outline-color = value scan looks here
property fill = value scan looks here
property stroke = value scan looks here
property box-shadow = value scan looks here
property filter = value scan looks here
property text-decoration = value scan does not look here
property text-emphasis = value scan does not look here
property mask-image = value scan does not look here
property accent-color = value scan looks here
value #2b7fff = spelling clause reads it
value #333 = spelling clause reads it
value rgb(255, 0, 0) = spelling clause reads it
value hsl(0 100% 50%) = spelling clause reads it
value crimson = spelling clause cannot read it
value oklch(0.7 0.2 250) = spelling clause cannot read it
value lab(50% 40 59) = spelling clause cannot read it
value color-mix(in srgb, crimson 50%, transparent) = spelling clause cannot read it
```

The same row's other count is the three spellings the module guard is documented as **not**
matching. Whether each still walks through it, and whether the module writes it, is run against
the guard's own patterns:

```claims id=spend-write-gate
setAttributeNS(null, 'style', …) = walks through the guard; and the module does not write it
a capitalised Style: key on h() = walks through the guard; and the module does not write it
createContextualFragment() = walks through the guard; and the module does not write it
```

Charts and icons are swept for paint **separately**, with their own counts and their own
messages, and each sweep marks what it swept so that every `<svg>` on the page has to be claimed
by exactly one of them. The icon sweep exists because the chart sweep excluded icons, on the
grounds that an icon takes its colour from `currentColor` rather than from a token and so cannot
fail the way an unresolved tone fails. That was true about one cause and said nothing about
coverage: deleting `stroke` from `icon()` left sixty icons a blank box with the unit suite at
60/60 and this guard exiting 0.

What the icon sweep does **not** answer is whether an ink that resolves to a real colour can be
seen against what is painted behind it. That needs the effective background — layered gradients
and `color-mix` alpha here, not any one ancestor's `background-color` — and it belongs to a
contrast oracle rather than to a paint-presence check; `check-ops-contrast.mjs` is that oracle,
and it measures text, not icons. The icon sweep reads one geometry property, `stroke-width` on
the stroke channel, because that is the channel icons paint through; an icon hidden by
`opacity`, `visibility`, `display`, a zero size or a broken `viewBox` still passes.

### Where this README points at code

The block below points at comments and lines rather than at files; how many is its own business
rather than this sentence's. The anchor each one quotes is the subject; **the line number is
derived**, so a pointer whose code moved is a red run naming
the new line, and a pointer whose code is gone is a red run saying so. Three of the seven line
citations this file used to carry had already drifted — `pane-registry.js:103-110` was the
alerting note, not the Custom-range comment, and both `pane-users.js` citations were about 250
lines short — which is why none of them are typed any more.

```claims id=source-anchors
scripts/check-ops-contrast.mjs "NOT COVERED, on purpose — this is the list of exclusions decided, not an" = line 2598
scripts/check-ops-shell-v2.mjs "What it does NOT measure: an ink that resolves to a real colour but is too" = line 585
ops/assets/pane-usage.js "`features.coverageNote` carries two facts" = line 1044
ops/assets/pane-registry.js "Custom is deliberately not offered, for the same reason as Cloud costs" = line 277
ops/assets/pane-releases.js "The chip carries the share and nothing else" = line 179
ops/assets/pane-releases-v2.css "The chip holds the share and nothing else" = line 208
ops/assets/pane-users.js "Health data has no reveal control at all, and no row. Not a disabled" = line 21
ops/assets/shell-pane-v2.js "Ported from the v1 panes rather than reached for" = line 134
ops/assets/aria.css ".btn-primary:hover { filter: brightness(1.07);" = line 660
```

One citation is still spelled in this file, and it is the one just above: the drifted
`pane-registry.js` pointer, kept because it is the **record** of a number that was wrong rather
than a pointer anybody should follow. The guard refuses every other one, and what it exempts is
published here rather than counted in a sentence — a list of things a guard declines to judge is
its own back door, so its size is a floor and deleting a row is as red as adding one.

```claims id=exempt-citations
pane-registry.js:103-110 = exempt, the record of a citation that had already drifted
```

### What holds this README to the code

Eight issues were filed against this file in one day (`Stadiora/Aria#10457`, `#10474`, `#10510`,
`#10639`, `#10641`, `#10655`, `#10663`, `#10677`), all of them the same defect: a sentence
describing the code more broadly, or more narrowly, than the code behaves. That number and that
list are **not derived** — the issues live in another repository's tracker, so nothing here can
count them; they are in the NOT COVERED list at the head of the guard for exactly that reason,
and round 11 found this sentence saying seven and omitting the issue this PR's own table opens
with. A README that describes a guard more
broadly than it behaves is worse than no README, because the next reader stops looking.

So the numbers and lists this file is read **for** are not typed here. They are in fenced blocks
whose info string is `claims id=<id>`, and `scripts/ops-readme-claims.test.mjs` rebuilds each one
from the repository — the pages' own `<link>` and `<script>` tags, `pane-registry.js` executed in
a vm, the stylesheets parsed into rules, the guard scripts and workflows, and
`ops-spend-v2.test.mjs`'s own regexes run against probe values — then `deepStrictEqual`s the
block against it. No value is read out of the README, so breaking the code turns
the run red with this file untouched. Every id it derives must appear exactly once here and every
block here must be one it derives — and a `claims` fence it cannot parse is a failure rather than
a block quietly skipped — so a block cannot be added, renamed or dropped silently, and the run
prints what it judged, per block, in CI.

Some blocks cannot derive **which** rows they carry, only what each row says, because their
subjects are written in the guard rather than read out of the tree: `source-anchors` and
`deleted-assets` name theirs directly, and the rest take theirs from hand-written arrays — no
sheet says which of its classes carry status, no tree lists the files it has lost, and no guard
declares which of its constants are load-bearing. **Which blocks those are is the
`pinned-blocks` block below, not a list here**; the list that used to be here named seven when
there were twelve, and review round 8 then found five more blocks outside the pins entirely — so
the count in that sentence was short twice, in the same direction, and the five it missed each
time were live holes of exactly the kind the pins
exist to close. They still derive every
**value**. What that shape cannot catch by itself is a **subject deleted**, which shrinks the
expectation along with the claim, so each is pinned **row by row** in the guard — by name, not by
count, because a count is absorbed the moment the block grows — and a row can only go by deleting
it there too.

The pin list is itself hand-written, so the same question applies one level up, and the answer
there is different: **floors**, plain integers, in the `floor:` rows of the block below — how
many of them there are is those rows' business, not this sentence's, which is the same trade the
census above makes.
Round 6 of this PR's review showed that retiring a pin together with its line in `pinned-blocks`
ran **green at 28/28**, which put back a constant the round before had just protected. Pinning a
pin list with another pin list only moves the hole; a count has nothing inside it to delete, so
that is where the regress stops. A floor does not make a retirement impossible — it makes it
**loud**: going green after one needs the integer lowered in the guard *and* the row it prints
here changed, and both of those are visible in a diff. Growing an `at least` floor is free; an
`exactly` floor refuses growth as well, and the two have **different reasons**: a sample that
quietly grew would leave the sentence describing it as wrong as a sample that shrank, while an
allowlist of things a guard refuses to judge is a weakening whichever way it moves. Which floors
are which is in the rows below, not in this sentence — round 11 found this sentence counting one
`exactly` floor four lines after the paragraph that says how many there are is the rows' business
and not a paragraph's. A floor
counts **pins that name a real block** — a key naming nothing used to be inert and still counted,
which is round 7's `E1` — and it sees a **net** shrink only, so a derivation deleted and a trivial
one added in the same commit passes it. That hole is stated in the guard's NOT COVERED list in
those words; keying per block would catch it and would be another hand-written list, which is the
regress the floors exist to end.

None of that helps if the check never runs, and for seven review rounds every one of these
checks was a `test()`, which is a thing that can be **silenced in place**. `{ skip: true }` never
runs the body and leaves the source spelling untouched. `{ todo: true }` is worse: it runs the
body, **discards what it found**, and reports the file as passing — and node's suppression is
narrower than that and worse, because a *passing* todo leaves `process.exitCode` alone while a
*failing* one swallows it. The defect you want to hide is what makes the body fail, so it
supplies its own suppressor. Deleting a test outright moved nothing at all and took every pin
with it.

Round 7 answered that by moving the floors and the pins out of `test()`, and this paragraph then
said nothing load-bearing was a test any more. That was false: **twenty-seven of the twenty-eight
tests were load-bearing**, including all twenty-four block comparisons, which are the whole point
of the file. Two one-word flags reinstated this PR's founding defect — `PAINT_COVERAGE_LIMIT`
printed as `0.05` while the guard allowed `0.25` — and the run was green.

So **there are no tests here at all.** Every check is an ordinary module-scope call. A file that
registers none is still run and counted by `node --test`, exits 0 when module scope completes,
and exits 1 on an uncaught throw — all three measured. There is nothing to attach a flag to,
because there is no registration. Every check still runs after one fails, so a red run names all
the disagreeing blocks rather than the first, and a check that neither passed nor failed is a red
run of its own. What remains uncovered is the last assertion itself, in the guard's NOT COVERED
list in those words.

**How many blocks that is, and how many rows each pins, is derived** rather than counted here,
and the reason is this paragraph's own history: it said "five" correctly, and then PR #111 added
two more blocks of exactly this shape and left it saying five for four review rounds. For those
four rounds deleting a pinned-shaped row and its README line together was **green** — which
silently reinstated two defects earlier rounds of that same PR had fixed. A sentence counting
the mechanism that stops claims drifting is not exempt from drifting.

Which blocks those are is itself derived, out of the guard rather than out of a sentence here:
the enumeration that used to sit in this paragraph said nine and fell three behind, missing two
blocks added in review and one added by the commit that fixed it. Some row sets are held by a
check instead of a block rather than by a fence, and those are the `and a check,` lines — no count
of them is written here, because the count written here was wrong twice: the sweep requires every
code span that is **only** a repository file path — `node scripts/x.mjs` is a command, not a path,
and is not judged — to name something in the tree or declared in `deleted-assets`, which
is what makes a file deleted elsewhere red here rather than quietly stale — a span carrying a
directory counts whatever its extension **unless its first segment is one of the Aria monorepo
directories the sweep skips by name**, which is eleven live spans in this file and is NOT
COVERED rather than judged, and a bare `name.ext` counts when the tree uses that
extension, which is what keeps `payload.data` out of it; and the checks table
above must carry a row for every `check-ops-*.mjs` in `scripts/`, which is how the sixth browser
guard got a row the day it landed instead of the day somebody noticed; and another refuses a
**source line number** written as `file.ext:NN` inside a code span, for any file this repository
has — in words, outside a span, or into the Aria monorepo is NOT COVERED and said so there,
because five of the false claims found on
the PR that built this were a `file:line` citation that was true when written and drifted after,
one of them re-typed by the round that removed it. Prose may name a file; the line belongs in
`source-anchors`, where it is derived, or nowhere. The ratchet that holds the floors is **not**
one of those rows — it has no `and a check,` line and is bound a different way, by being named in
`report()`'s expected list, so deleting it reports itself. None of these judges the **words** in a
row — only that the row is there.

```claims id=claims-blocks
claims id=assets-by-page
claims id=assets-only-in-tests
claims id=browser-guards
claims id=claims-blocks
claims id=csp-pages
claims id=csp-policy
claims id=dark-text-3
claims id=data-page-scoping
claims id=deleted-assets
claims id=exempt-citations
claims id=guard-blind-spots
claims id=guard-constants
claims id=pane-read-endpoints
claims id=panes
claims id=pinned-blocks
claims id=scroll-wrapper-position
claims id=shell-v2-pins
claims id=source-anchors
claims id=spend-colour-gate
claims id=spend-write-gate
claims id=sr-span-classes
claims id=table-focus-rings
claims id=v1-status-classes
claims id=v1-v2-collision
claims id=write-capable-assets
and a check, every repository file ops/README.md names is in the tree or declared deleted
and a check, every browser guard in the tree has a row in the checks table
and a check, ops/README.md prose spells no source line number
```

And which of them are pinned, with how many rows each pin holds:

```claims id=pinned-blocks
claims id=claims-blocks pins 3 rows by name
claims id=csp-pages pins 5 rows by name
claims id=csp-policy pins 9 rows by name
claims id=dark-text-3 pins 7 rows by name
claims id=data-page-scoping pins 2 rows by name
claims id=deleted-assets pins 2 rows by name
claims id=guard-blind-spots pins 15 rows by name
claims id=guard-constants pins 9 rows by name
claims id=pinned-blocks pins 6 rows by name
claims id=shell-v2-pins pins 6 rows by name
claims id=source-anchors pins 9 rows by name
claims id=spend-colour-gate pins 21 rows by name
claims id=spend-write-gate pins 3 rows by name
claims id=sr-span-classes pins 2 rows by name
claims id=v1-status-classes pins 7 rows by name
claims id=v1-v2-collision pins 1 rows by name
claims id=write-capable-assets pins 2 rows by name
claims id=v1-status-classes pins the families = badge, tag, callout, verdict
floor: blocks pinned in REQUIRED_ROWS = at least 17
floor: blocks derived in this file = at least 25
floor: families pinned in REQUIRED_FAMILIES = at least 4
floor: widest shared names printed by v1-v2-collision = exactly 8
floor: citations exempt by name = exactly 1
```

**NOT COVERED**, so a green run is not read as more than it is. Prose is not judged: a sentence
restating a block in English, or claiming something no block carries, is nobody's red. Only
statically spelled `assets/…` tags are seen, so a runtime-injected asset is invisible; a tag
inside an HTML comment is cut before the count, because a page that only remembers a stylesheet
does not load it, and neither is a tag inside a `<template>`, which the browser keeps inert.
Every attribute this file reads out of a page goes through one pair of matchers: a name is never
the tail of a longer one, so `data-src` is not `src`; the `=` may be spaced; a quoted value may
hold spaces and an unquoted one may not. Markup a script writes into the page at runtime is not
read at all. A workflow **runs** a guard when one of its `run:` steps starts a shell segment with
that command, so a name in a comment or inside an `echo` is not read as running it; a step turned
off by an `if:`, or a job nothing triggers, is beyond this file. The
fixture map recognises this repository's `read('assets/NAME')` idiom and nothing else. Draw sites
are the class tokens written in a page and the scripts it loads — `class=` in either quote,
`class:`, `className`, `classList` and `setAttribute('class', …)`, each with a literal — but
**not** all held to the same name guard as the page attributes above. `class=` and `className`
refuse a preceding letter, digit, hyphen or underscore, so `data-class` is not `class`;
`classList` and `setAttribute` use a plain word boundary, which a hyphen satisfies, so
`data-classList` IS read as `classList`. Round 11 demonstrated that, and it is left rather than
tightened because the error it causes is an OVER-report, the direction this table already
declares untrustworthy. `class:` is in neither group: it requires a line start, `{`, `,` or
whitespace in front, which is STRICTER than both, so `(class: 'a')` is missed — an
UNDER-report, and the one spelling here whose error runs the other way. Round 12 found it
outside both halves of this sentence; no ops asset spells it that way today — and that error runs
**both ways**, so neither value is the safe one to trust: a name in a comment counts as a draw, and
a class assembled at run time or spelled through some other helper is invisible, so a `(no page)`
can be an under-report exactly as a named page can be an over-report. `painted where drawn` asks
only whether some rule in a stylesheet that page loads names the class, not whether it applies,
wins or paints anything. CSS is read as text with a browser's case rules — `POSITION:` is `position:`,
`Auto` is `auto`, and a custom property name keeps its case because CSS says that one is
case-sensitive — and an empty value (`--x: ;`, which is legal) stays a declaration rather than
disappearing. Route blocks list the `/api/…` literals a pane source spells, not the calls it
makes. Whether one element is drawn *inside* another is never decided here; that is what
`check-ops-narrow-overflow.mjs` measures. A guard's page
set is read from `OpsPaneRegistry` and the `/ops/*.html` literals in its source. `OpsUsagePayload`
is declared in the Aria monorepo, so nothing here can decide whether departure 8's list is a
complete sweep of it, which is why that departure no longer claims to be one. The line-number
refusal reads **code spans**, and only for files this repository has: a citation written in
words, one outside backticks, and one into the monorepo — `opsUsageView.ts:932` is the only
one of those — are outside it, stated here rather than counted as clean, and nothing here
claims that list is closed: round 13 found two more spellings of a repository file, `./x` and
`/x`, walking through it, and the resolver drops both prefixes now rather than the sentence
gaining two rows. Inside a span it takes
**every** citation, not only a span that is nothing but one. What it exempts is the
`exempt-citations` block above, row by row rather than counted in this sentence, and that
list's size is a floor: a list of things a guard refuses to judge is its own back door, so
growing it is loud. A declaration is
read the way a browser reads one — whitespace around the colon, `!important`, and a property
declared twice in a rule resolving to the last of them — but CSS is otherwise parsed by text, so
a value behind `var()`, a `calc()`, an `hsl()` or anything else this cannot resolve to a flat
colour is **named** as unresolvable rather than measured or dropped. `@media` and `@supports`
blocks are flattened — under any spelling, because an at-rule name is case-insensitive too — so a
`:root` inside one counts as a later `:root` whether or not its condition holds: that direction
over-reports rather than hides. A value declared twice in one rule resolves last-wins, with an
important declaration beating a later normal one, which is the one piece of cascade this does
model. Route blocks are a **literal scan**: every `/api/…` string a pane source spells, closed by
the quote that opened it, with a line for every `pane-*.js` so none can drop out. There is no
resolver and no unresolved branch — a URL assembled at run time is simply not there, a prefix
like `/api/ops/users/` is listed as the literal it is, and a route named in a comment counts.
Contrast ratios are
pixels, not arithmetic over the tree: `check-ops-contrast.mjs` is that oracle. And the
`deleted-assets` list is checked for absence only — the pull request each line names is not
verifiable from a shallow checkout. A guard's **constant** is read only where `GUARD_CONSTANTS`
names one, and only as a top-level `const NAME = …;`: the declaration's right-hand side is
evaluated in a fresh `vm` realm carrying **no free variables** — its intrinsics are there, which
is exactly why `Math.round` resolves — so a value built from **another binding** in its own file
throws rather than being guessed at. A value built from a **pure call on a built-in** —
`Math.round(1280.4)` — does not throw; it evaluates, and the resolved number is what is bound.
That is the honest edge: the rule is "no free variables", not "no calls". A guard added next week
carries no numbers here until somebody names one of its constants. The five hit-test spots per control are
the worked example — they live in an array inside a template literal evaluated in the browser,
so they stay prose and stay unproven. A guard's **blind spots** are the leading bold run of each
bullet under a NOT COVERED heading that opens its own line, reassembled across wrapped lines, so
**a second blind spot named in a second bold span of the same bullet is not a line here** —
`check-ops-narrow-overflow.mjs` carries such spans, and in one of them the second span is a second
blind spot, Aria quality before any operation is submitted. How many bullets carry one is not
written here: the block binds the SUM, so a span moved from one bullet to another would leave a
per-bullet count false and the bound number unchanged. What is bound instead is the exact
**count of the spans beyond the first, summed** per guard, so the second span cannot arrive or
leave unseen even though it is not named; a bolded word in a bullet's body moves that count too,
and so does a third span on a bullet that already carried two — the per-bullet tally this started
as did not, which round 1 of PR #111 demonstrated. Bullets come from the **leading docblock**
only: `check-ops-shell-v2.mjs` and `check-ops-contrast.mjs` state blind spots outside theirs
and are **not** carried here, only counted — their line numbers are in `source-anchors` above,
not spelled here, because the one that used to sit in this sentence was wrong by 343 lines — and counted only because the matcher can see
their headings. Which headings it can see is **measured, not described**: the block opens with a
row per probed heading line, handed to the real matcher and reported `SEEN` or `INVISIBLE`, under
a derived count of them. A section
headed `KNOWN GAPS:`, or headed a recognised phrase but written after `//`, is read by nothing
and counted by nothing — those rows are in the block as holes. Round 3 of PR #111 demonstrated
that the parse this replaced could publish a list the matcher did not agree with, in both
directions, while staying green. Those rows **sample** the two dimensions rather than crossing
them, and round 4 walked through two cells they had left empty: a phrase taught only behind
`/*`, and `WHAT IT DOES NOT` narrowed to `WHAT IT DOES NOT MEASURE`, which every spelling then
probed happened to still match. Both were green; both are now rows.

**Three things the census still does not bind**, and it is worth stating them as flatly as the
rows themselves. First, **a (phrase, marker) cell no row occupies** — the rows cannot cover
every pairing — the count is the first row of the block above, not a number here — and a
matcher change confined to an empty cell moves nothing. Second, **a phrase
narrowed so that it still matches every probed spelling of itself**; each phrase needs two rows
differing in what follows it, and where only one exists the narrowing walks through. Third, **a
spelling nobody thought to add at all.** Each is the ordinary limit of an explicit test table,
which is a smaller and much louder hole than the parse it replaced — but none of the three is
covered, and the fix for the first two, when someone demonstrates one, is a **row**, not a wider
analysis.

A blind spot written into a bullet's body with no bold at all is not a
line and is not counted, and a bullet with no bold opener is reported as one rather than
skipped. A section written as prose says so on its guard's line; it is not read.

The guard's own docblock carries that NOT COVERED list too, beside the code it is about —
including these three — and the list of blocks is the `claims-blocks` block above, derived from
the guard's own derivations.

### Measuring contrast where the colour lands

Pinning token values catches a palette that was derived instead of ported, and a token that
quietly changed value. It cannot catch a **usage-site swap**: a rule that asks for the *wrong*
token, where both tokens exist and both hold the value the design says. Swap `.pill.acc`'s
`color: var(--cyan-ink)` for `color: var(--cyan)` and every token still resolves, every pinned
value still matches, both suites stay green, and the pill measures 3.03:1 in light.

So `check-ops-contrast.mjs` measures pixels instead of parsing CSS. Backdrops on this page are
layered gradients under `color-mix` surfaces, and no ancestor's `background-color` is the colour
a reader sees, so the check hides every glyph with a constructable stylesheet — `<style>` is
blocked by the page's `style-src 'self'`, CSSOM is not — screenshots the full page, and samples
the **topmost paint at each run of text** with the glyphs lifted. Runs, not element boxes: a row
that contains a chip is 12% chip, and the row's own words sit on none of it. That paint is the
surface *behind* the glyphs only while nothing paints *above* them — lifting the text cannot tell
the two apart, and the error runs the flattering way, so over-paint is in NOT COVERED below.

Four things decide the answer, and each is chosen for the **role** the colour plays — an ink,
not a fill. Three of the four end in a refusal rather than a number, because a refusal fails
the run and a wrong number does not:

- **The ink decides against its worst surface**, with no minimum share. The hatch behind
  `.budget .fore` is 16% amber every 6px, so a letter crossing a stripe is read at the stripe's
  4.89:1 and not at the gap's. At 22% that stripe read 4.49:1 and failed
  ([Stadiora/Aria#10366](https://github.com/Stadiora/Aria/issues/10366)). Put a 5% floor on
  surfaces and a real 1.63:1 site sinks below it unseen. Judging the best or widest surface
  instead would be silent on the shipped page, which now has nothing frozen, so self-test part
  F4 binds the rule: one ink over a white half and a `#777777` half must be judged at the grey
  half's ratio.
- **An ink it cannot resolve is refused, never assumed.** Assuming opaque is the flattering
  direction for an ink: a faded ink read as solid clears AA. `color(srgb …)` — how Chromium
  serialises `color-mix()` — is read as the 0..1 floats CSS Color 4 says it is, because the
  parser this one was ported from understood only `rgb()` and silently dropped 40 sites with 10
  real failures among them (monorepo #10255). It is read **only within gamut, to half a byte of
  slack**, because that serialisation is not clamped at either end and both ends bite:
  `color-mix(in srgb, oklch(1 0 0) 50%, white)` is plain white and computes to
  `color(srgb 0.999935 1.00003 1.00004)`, so a gate at exactly 0..1 refuses white, while
  `color-mix(in srgb, color(display-p3 1 0 0) 90%, white)` computes to
  `color(srgb 1.08372 -0.104021 -0.0350659)`, which scaled by 255 is a colour that does not
  exist and a ratio to match. The first is read, the second is refused, and both are pinned by
  Chromium's own serialisation in **self-test part F2** rather than by this paragraph.
  Anything it cannot read fails the run. **No ink on the shell reaches this branch, as measured
  on this commit.** The parser sees inks only — backdrops come from screenshot pixels and never
  enter it — so instrumenting the branch and running a full sweep counts every string that
  arrives: **ten**, of which nine are the fixture spans in parts F and F2 and the tenth is the
  literal F2 parses directly to pin the clamp's lower half. None is a page ink. The
  `color-mix()` values the shell does carry are backgrounds, borders and shadows. So the gate
  costs no coverage here, and it is not costing none because the page's mixes happen to be in
  gamut — it is not reached. It is there for the first mix written into a `color`.

  **That is an observation, not an invariant, and nothing here enforces it.** A `color-mix()`
  written into a `color` tomorrow starts arriving at the branch with no warning, which is the
  intended outcome — the gate is what handles it — but the count above is a fact about this
  commit that a stylesheet change can move, and no assertion pins it.
- **The fade does not have to be on the text.** `opacity` does not inherit, so a faded ancestor
  leaves the text element reading `opacity: 1` while its glyphs composite at the ancestor's
  alpha. The ink's alpha is the product of every `opacity` in the chain, plus `fill-opacity` on
  SVG. That product is the true glyph alpha only while nothing **inside** a fade paints a
  surface under the text — group opacity composites a subtree as a unit, so the glyphs blend
  with that surface first and the pair is faded together. Where something does, the site is
  **refused by name** rather than guessed at; the painter does not have to be the faded element
  and does not have to be faded itself.
- **The ink is `color` — or `-webkit-text-fill-color`, which beats it for the glyph interior —
  times that alpha. Four named properties that defeat that reading are refused.** `filter`,
  `mix-blend-mode`, `-webkit-text-stroke` and, on SVG text, `stroke` each decide the pixel a
  glyph paints while the computed colour still reads exactly as the stylesheet asked for, which
  is the flattering direction for an ink: `filter: opacity(.06)` and `opacity: .06` paint
  identically and only the second is in the model; `mix-blend-mode: screen` erases black text
  that still computes to `rgb(0, 0, 0)`; SVG paints `fill` then `stroke`, so a 2px stroke in
  the surface colour erases a 10px label whose `fill` is unchanged. Set any of the four and the
  site is **refused by name** and the run fails. Read on the element and its ancestors — and,
  for a `::placeholder` site, on the pseudo-element too, together with its own `opacity`, which
  is the one place an `opacity` sits outside the chain above.

  That list is **what this tool will not stand behind, not what CSS can do to a glyph, and it
  does not close.** `mask-image` and `clip-path` are two more ways to spell the same 6% fade,
  both measured passing at the same anchor where `opacity` and `filter` are both caught; they
  are in NOT COVERED below rather than in the list, because enumerating CSS is the losing half
  of this trade. `backdrop-filter` is a deliberate omission of a different kind — it alters the
  backdrop, which the screenshot samples correctly — and that reasoning is specific to
  `backdrop-filter`, not a general property of the screenshot: `text-shadow` is painted on the
  real page and deleted on the plate, which is its own NOT COVERED entry below. The shell sets none of the four on a
  glyph today, so the refusals cost no coverage — but "the shell has one `filter`" was itself
  an overclaim. The only CSS `filter` a shell page loads is `aria.css`'s
  `.btn-primary:hover` — line number in `source-anchors`, not here — which the sweep never
  enters; `ops.css` carries three
  more that no v2 page loads; and three sites in `aria.js` each set a `filter`
  **presentation attribute** on an SVG chart stroke, which is shipped, rendered, and simply not
  a text node the sweep samples.
  `::first-line` and `::first-letter` are refused on the same terms — see the pseudo-element
  paragraph below — and likewise match nothing on the shell today.

The tool proves itself before it judges anything: `node scripts/check-ops-contrast.mjs
--self-test` runs eight parts against synthetic fixtures — the formula against published WebAIM
values, the decode/plate/sample pipeline against declared swatch colours, plate integrity pixel
by pixel, SVG ink read from `fill` rather than `color`, a paint-server fill refused rather than
read as its fallback, `color(srgb 0.5 0 0.5)` read as rgb(127.5, 0, 127.5), both ends of the
gamut window pinned against Chromium's own serialisation of an in-gamut overshoot and a
wide-gamut mix — with the slack capped at a byte, because guards written in terms of it
bracket it rather than pin it, and the clamp's lower half pinned against a literal, because the
only rendered fixture with negative components is the wide-gamut one and the gate refuses it
before the clamp runs — and the three boundary
censuses counted on a page that carries six spellings of a nested browsing context, an open
author shadow root, a closed one, and seven user-agent roots carrying text of which exactly one
paints words no source reaches — that one named in full, so a census that catches the wrong host
fails too. If any part fails, nothing is measured
and the run exits non-zero.

**Not covered.** This paragraph used to say the tool "measures text only" and put focus rings
outside it. Both halves are stale: the script grew a focus sweep, and `--verbose` reports the
indicators it measures against 1.4.11's 3:1 alongside its text results. What is still outside it
is the rest of non-text contrast — control boundaries, icon strokes, chart geometry against its
card. It is also one page: `SHELL` is `/ops/shell-v2.html` and nothing else is opened, so a class
only a standalone page paints is unmeasured however carefully the tool measures the shell. Text over a picture is likewise outside it: the plate hides `img`,
`canvas` and text-free `<svg>` outright, so a word sitting on an icon or an image would be
sampled against the surface *behind* it rather than against the picture, and `video` is not
hidden at all. The shell has no `img`, `canvas` or `video`, and its text-free SVGs paint nothing
under any text band (measured in round 4 of this PR's independent review: a plate that keeps them
visible differs from the shipped plate by **0 pixels** across the four text bands their boxes
contain), so this bites nowhere today. A skip link parked off-canvas is skipped, so its focused appearance is
unmeasured. Only `shell-v2.html` is walked, at one viewport, in the four states `applyState`
exposes.

**Text painted by `::before`, `::after` or `::marker` is not measured at all.** A
pseudo-element has no text node to range over, so there is nothing to sample the surface behind.
Rather than measure the originating element's box and call that an answer, the run **fails** if
any of the three paints text — for `::before`/`::after` a quoted string, `counter()`,
`counters()`, `attr()` or a quote keyword; for `::marker`, `display: list-item` with a
`list-style-type` other than `none`, because a marker's `content` computes to `normal` whatever
the page asks for and the words come from the type. `content: ''`, the decorative form this page
uses everywhere, is not text and is not flagged. What is claimed is that **these three cannot
pass unmeasured** — nothing more.

**Three other pseudo-elements are handled by two other mechanisms, and the list is still open.**
`::placeholder` is collected and **read** from its own computed style, because it carries its own
colour — and a `::placeholder` whose own style carries `opacity`, `filter`, `mix-blend-mode` or
`-webkit-text-stroke` is **refused by name**, because all four apply to the pseudo-element while
leaving the originating element reporting the defaults, so neither the alpha chain nor the
element-level refusal can see them. (`PLATE_CSS` also lifts it explicitly. That rule is **proven
on the self-test fixture only**: deleting it leaves the real page's plate band byte-identical,
not because the shell sets no placeholder colour — it sets one at `.field input::placeholder` —
but because the `*` rule's inherited transparent `-webkit-text-fill-color` beats that colour and
already lifts those glyphs. A page spelling its placeholder ink as `-webkit-text-fill-color` on
the pseudo-element would **not** be lifted by that rule; that case is not covered. `PLATE_HOLDS`
cannot speak for it either, because a placeholder has no text node to iterate.) `::first-line` and `::first-letter` repaint the element's **own** text — no new text node,
no new box, no change to the site count, and the plate lifts them correctly — so nothing in the
census or the plate check can see them; they are **refused by name** instead, detected by
comparing the pseudo-element's resolved ink against the element's own on the element and on every
ancestor, since first-line styles propagate into inline descendants. (`-webkit-text-fill-color`
does not apply through either one in Chromium, measured rather than assumed, so `color` is the
whole channel.) That is six pseudo-elements by three mechanisms — and **`::selection`,
`::target-text` and the highlight pseudos repaint text too and are neither censused, read nor
refused.** Six handled is not "all of them"; round 5 of this PR's review found `::first-line` by
reading past exactly this kind of sentence.

**Text painted through `filter`, `mix-blend-mode`, `-webkit-text-stroke` or an SVG `stroke` is
not measured** — it is refused, which fails the run, so it can neither pass unmeasured nor be
reported as a number the tool cannot stand behind. The same goes for a surface painted inside a
fade. These are refusals, not coverage.

**`text-shadow` is deleted on the plate, so the surface immediately around a glyph is not the
surface measured.** A shadow paints from the glyph outline even when the text itself is
transparent, so leaving it in would put glyph geometry into the very sample the plate exists to
keep clean — clearing it is right for the plate and wrong for the reader, who sees the halo. A
five-deep `text-shadow` on `.tbl th` changes 259 of 4608 pixels in the sampled band on the real
page and **0** on the plate, and the run stays green. No claim is made about which direction that
error runs: WCAG 2.x does not model a halo and this tool does not invent one.

**Paint that lands ON TOP of the glyphs is sampled as though it were behind them, and the error
runs in the flattering direction.** The plate is the whole page screenshotted with the glyphs
made transparent; lifting the text cannot distinguish paint under it from paint over it, so a
positioned sibling, child or pseudo-element covering a text run is read as that run's backdrop.
`unmodelled()` walks the element and its ancestors, and an over-painting box is neither, so there
is no property to refuse by name. A `::after` with `position: absolute; inset: -2px;
background: rgba(255,255,255,.94)` over `span.card-note` exits **0** with the site count
unmoved, and — forcing the AA threshold to 99 so every judged site prints its ratio — the number
this tool reports goes **UP**, from `5.85:1 … #55637A on #F8FBFD` to `6.08:1 … #55637A on
#FFFFFF`: it has sampled the overlay and called it the backdrop. The round-6 reviewer's
independent pixel probe puts the best contrast available anywhere in that band, on the real
page, at **1.08:1**. The same pixels spelled `opacity: .06` on the element are caught at 1.08:1.
A second shape with no pseudo-element and no `content` — an absolutely positioned child `i` over
`.legend span` — behaves identically: exit 0, with the reviewer measuring the real page at
6.95:1 to 1.09:1 while the tool moves 6.94:1 to 6.95:1.
Closing it would mean a geometric overlap analysis over positioned boxes rather than a named
refusal, so it is named here instead. The shell does not do this today: neutralising every
shipped positioned overlay that paints in the content layer changes **0 of 113,083** sampled band
pixels in dark/degraded and **0 of 114,670** in light/live.

**A paint-affecting property outside those four is neither modelled nor refused**, and text
under one is measured as though it were painted in full. `mask-image` and `clip-path` are the
demonstrated cases: a 6% `mask-image` on `.legend span` and a `clip-path: inset(100%)` that
paints no glyph at all both measure clean, at the same anchors where `opacity: .06` and
`filter: opacity(.06)` are caught. This is the honest shape of a refusal list — it holds what
has been named and nothing more — and it is why the pixel-level checks below exist alongside
it. A fifth spelling found later is a new entry, not a surprise.

**The backdrop-alpha refusal is written and unexercised.** Chromium returns this page's
screenshot as PNG colour type 2, which has no alpha channel, so the "a backdrop I cannot read
as one opaque colour is refused" half of the per-role rule is structurally unreachable on this
decode path and no mutation drives it. It is a fail-closed guard against that path changing,
claimed as nothing.

**Text on an element with no box of its own is refused, and only `display: contents` is
named.** The collector drops anything whose box is smaller than a glyph, which is how this page
spells "not shown" — `.sr` clips its text to 1×1 and paints nothing. `display: contents` gives
the same zero rect and means the opposite: no box, while the text paints in full. That case is
**refused by name**, which fails the run. Other ways to have no box while text paints — a
zero-sized block with `overflow: visible`, for one — are **still dropped in silence**, and the
gate cannot tell them apart without letting `.sr` into the sweep at its full text width. Naming
one member of a class is not covering the class.

**The WCAG 1.4.3 inactive-component exemption is bounded to form controls, and it no longer
outranks a refusal.** Round 7 of this PR's independent review broke both halves of this in one
payload: `closest(':disabled')` reaches through `<fieldset disabled>`, which is simultaneously an
element HTML lets be disabled and a container, so one attribute on `ops/shell-v2.html` took **56
status badges** out of the sweep — including the issue's own headline `.pill.acc` defect at
3.03:1 — and the run reported `1576 … 56 exempt as inactive controls` and exited 0. The same
wrapper also turned 56 *refusals* into 56 exemptions, because the exemption was tested first.
Both are closed: the nearest `:disabled` ancestor-or-self must now also be a `button`, `input`,
`select`, `textarea`, `option` or `optgroup` — `fieldset` and `form` are deliberately not on that
list — and the refusal check runs **before** the exemption, so "refusals fail the run" now has no
exception. The exempt count is printed on every run and is `0` today, and the shell carries no
`:disabled` element and no `<fieldset>` at all.

**Text over a picture is not covered.** The plate hides `img`, `canvas` and text-free `<svg>`
outright — the last is every `Aria.icon()` on the page — so text over one would be measured
against whatever is underneath rather than against the picture, and `video` is not hidden at
all. `shell-v2.html` carries no `img`, `canvas` or `video` element, so nothing here exercises
that path for those three and no mutation proves it either way — read it as not covered, not as
handled.

**WCAG's large-text allowance is not implemented: every text site needs 4.5:1.** The allowance
drops the requirement to 3.0:1 at 24px, or at 18.66px bold, and both numbers can only come from
`getComputedStyle().fontSize` — the size the stylesheet *asked for*, not the size the glyphs land
at. Round 7 of this PR's review bought the weaker threshold with `font-size: 24px;
transform: scale(.48)` on `.pill.acc`, which renders glyphs **narrower** than the untouched
11.5px pill and passed the issue's own 3.03:1 headline defect at exit 0. That was answered by
refusing `transform` and `zoom` by name, and round 8 reproduced the identical output twice more
without touching either: `scale: .48` is an independent transform property Chromium keeps out of
computed `transform`, and `font-size-adjust: .2` is not a transform at all. Refusing by name cost
one round per spelling and closed nothing, because the spelling was never the cause — with the
allowance in place, plain `font-size: 24px` and no scaling of any kind was already enough to pass
the 3.03:1 defect.

So the allowance is **deleted** rather than defended, and nothing in the tool reads the rendered
size. The cost is real and runs the safe way for an ink: text WCAG AA would genuinely permit at
3.0:1 fails this check. It costs **0** sites today — the sweep still passes at 1636 with 4.5:1
required everywhere, and the lowest ratio measured on any site is 4.89:1 — and a site
that ever earns the allowance goes in `KNOWN_BELOW_AA` with an issue, where it is reconciled in
both directions instead of granted silently. Rotation and skew are **not** refused and never
were: `rotate: 20deg` passes, and what a rotated site gets is a sample taken from its
axis-aligned bounding box, which is wider than the glyphs. Under the worst-surface rule a wider
box can only add surfaces and so can only lower the ratio, which is the conservative direction.

**Text inside a shadow root is refused, because nothing here enters one.** `COLLECT`,
`GENERATED_TEXT` and `PLATE_HOLDS` are all `document.querySelectorAll('*')` walks, and none of
them crosses a shadow boundary. Round 8 of this PR's review put a declarative shadow root on the
pill row with no JavaScript at all: eight sites left the sweep with no site row, no refusal and
no census entry — the headline 3.03:1 defect among them — and the run still reported every
rendered text site meeting AA, eight short. Author shadow roots, open **and** closed, now fail
the run. The census is taken over CDP with `DOM.getDocument({ pierce: true })` rather than in the
page, because `el.shadowRoot` is `null` for a closed root: measured here, a closed declarative
root is invisible to the in-page read and reports `shadowRootType: "closed"` to CDP, so an
in-page census would have covered half the class while reading as though it covered all of it.
It refuses rather than measures — piercing the sweep into shadow trees means ranges, plate rules
and the `*` selector all crossing the boundary — and it costs **0** sites: the shell carries no
author shadow root in any of the eight passes. That last fact is also why the census is asserted
in **self-test part G** rather than only on the shell: on a page with no shadow root, a census
that always returns nothing looks exactly like a working one. Part G's fixture carries an open
author root, a closed one and a user-agent one, and requires exactly the first two.

**A user-agent shadow root is refused when it paints words `COLLECT` has no source for, and
measured when it does not.** `COLLECT` reads a control's words from its own text nodes, from
`.selectedOptions`, from `.value` and from `.placeholder`. All four of the shipped page's
user-agent roots — one `<select>`, its two `<option>`s and one `<input>` — fall inside those
four sources and are measured, proven by mutation: colouring `#sampleRange` `#E9EDF2` fails the
run at `1.08:1` in four passes, colouring the placeholder `#EDEFF2` fails it at `1.11:1`, and the
failing select run samples a clean `#F2F6FA` backdrop with no glyph pixels in it, which is what
says the plate lifts a user-agent-painted value too. Round 8 of this PR's review wrote that the
`<select>`'s value was out of reach and filed it as an issue; round 9 disproved that from the
code and from those mutations, so
[Stadiora/Aria#10422](https://github.com/Stadiora/Aria/issues/10422) is closed as not a defect.

Round 10 then showed that round 9 had stopped one step short. A user-agent root that paints words
in **none** of those four sources used to leave the sweep with no site, no refusal and no census
entry. Four of them are reachable from this shell with no change to the tool — `<input
type="file">` ("Choose File / No file chosen"), `<input type="date">` with no value
("mm/dd/yyyy"), `<input type="submit">` with no value ("Submit"), and `<img alt>` on a broken
`src` — and each exited **0** while painting real text at about `1.13:1` in light. The control is
what makes it a defect rather than a limit: the same element at the same anchor with the same
ink, `<input type="date" value="2026-09-20">`, routes its identical glyphs through `.value`.

Those are now refused by name. The test is behavioural, not a tag list: `DOM.getDocument` with
`pierce: true` returns the user-agent root's own text nodes, so "this root paints words" is
answered by the browser. A host is refused unless `COLLECT`'s own rule, run on that host,
produces **the same string the root paints** — a match is the only thing that shows the glyphs in
the root are the glyphs the sweep judged — and unless the host is visible with a box of at least
2×2. That is why the shipped page refuses **0**: `.selectedOptions` gives the `<select>` exactly
the `Last 7 days` its root paints, `.placeholder` gives the search input exactly its own
placeholder, and each `<option>` has its own text node. Round 11 replaced an *existence* test
here, which `placeholder=" "` and `placeholder="never painted"` both walked straight through.
A working `<img>`, `<input type="range">`, `<input type="color">`, `<progress>` and `<meter>` all
report an empty root and are never censused. Two consequences worth stating because they are
costs, not wins: `<video controls>` and `<audio controls>` are refused **whatever they contain**,
since their root paints a running time and their fallback content — which Chromium never renders
— does not match it; and `<input type="date" value="…">` is refused too, because its root paints
`09/20/2026` where `.value` reads `2026-09-20`. Part G's fixture carries seven user-agent roots
with text — a sourced `<select>`, its `<option>`, a sourced `::placeholder`, the file input's own
inner UA button sourced through `.value`, a `display: none` reset and a zero-box submit — plus
one visible `<input type="file">`, and requires **exactly that one, named in full**, to be
refused: four exonerations of a source, two of a gate, one catch. A census that refused
everything, nothing, or the wrong host fails there.

What a user-agent root still keeps out of reach is the `<option>` **list** of an open `<select>`,
which the browser paints in a platform popup outside the page — there are no such glyphs in the
screenshot, and nothing in the page's own styling decides its contrast.

**Text inside a nested browsing context is refused, for the same reason and a worse one.** A
frame is a separate document: the shell's `*` walks do not reach it, the plate stylesheet is not
installed in it, and no `Range` can be taken over its text — while it paints into the same
screenshot at full size. Round 9 of this PR's review replaced the pill span with an
`<iframe srcdoc>` rendering the same pill from the same stylesheet, with the headline token swap
applied: the sweep went from `1632` sites to `1624`, **exited 0**, and still printed that every
text site it reaches meets AA, while the pill inside the frame painted at `2.89:1` — worse than
the `3.03:1` this guard exists for. CSP does not prevent it: `shell-v2.html` is
`default-src 'none'` with no `frame-src`, and `about:srcdoc` is exempt from CSP by spec. The
census is `Page.getFrameTree` over CDP, not a tag-name list, so a different spelling does not
walk through it — and that is asserted in **self-test part G**, whose fixture carries
`<iframe srcdoc>`, `<iframe src>`, `<object type=text/html>`, `<embed type=text/html>`,
`<object type=image/svg+xml>` and `<embed type=image/svg+xml>` and requires all six to be
reported. An in-page census would miss two of those outright: `embed.contentDocument` reads
`null` to script in the page even for HTML the `<embed>` is hosting. It refuses rather than
measures, and it costs **0** sites: the shell carries no nested browsing context in any of the
eight passes.

On the shipped page, CSP narrows which spellings can even create a context: `default-src 'none'`
with no `frame-src` and no `object-src` blocks `<object>` and `<embed>` entirely — they create no
context and paint nothing — and blocks `<iframe src>`, which still appears in the frame tree as a
`chrome-error://` child and is still refused. `about:srcdoc` is exempt from CSP by spec, which is
why it is the spelling that reached the sweep.

And the check answers "is the ink readable against the paint at its own run", which is "can this
be read" only while nothing paints over the glyphs — not "is this the designed colour". The token
pins in `check-ops-shell-v2.mjs` answer the second, and the three are complementary.

Sites that are below AA on the page today are frozen one at a time in `KNOWN_BELOW_AA`, keyed
per site — theme, state, selector and the words — with the issue that tracks each. The freeze is
asserted in both directions: an entry that stops reproducing, matches more than one site, or
moves by more than 0.15 fails the run, so an exemption cannot outlive what it exempts. There are
no entries today. The last one, the budget bar's forecast text at 4.49:1 on its hatch, was fixed by
lightening the stripe from 22% to 16% amber ([Stadiora/Aria#10366](https://github.com/Stadiora/Aria/issues/10366)).

The pre-paint half of the shell check is the part worth keeping. A theme default written in two
places that disagree produces a page that paints one theme and switches to the other a moment
later, and *any* assertion that runs after boot sees the corrected page and passes. The only way
to see it is to stop the script that does the correcting.
