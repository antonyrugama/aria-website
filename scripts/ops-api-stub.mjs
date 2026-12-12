/* The operations API, answered from a fixture, for the browser guards.

   Two checks lay the real pane pages out in headless Chrome and read
   something back off them: scripts/check-ops-narrow-overflow.mjs measures the
   document width at phone widths, and scripts/check-ops-theme-redraw.mjs
   presses the theme button and measures the paint. Neither can talk to the
   real operations API, and neither can measure a pane that answered an empty
   read with a failure card: a failure card is a few short lines that fit any
   viewport and repaint from the stylesheet for free, so it passes both checks
   while proving nothing about the pane it stands in for.

   So the fixture is the substrate both checks stand on, and it lives here
   rather than inside either of them. The bodies below came out of
   check-ops-narrow-overflow.mjs, which is still carrying its own copy at the
   time of writing — this module is imported by check-ops-theme-redraw.mjs
   only. Pointing the narrow-overflow check at it is a one-line change and is
   deliberately not made here: that file belongs to another change in flight.

   Every address is .invalid and every network address is from RFC 5737's
   documentation range. This directory is world-readable.

   Public surface: named exports — stub(pathname) answers an /api/ops/* path,
   PROOF names what each pane's drawn state puts on the page, and the fixture
   bodies themselves are exported for the checks that assert against a value
   they send.
*/
/* The real clock. Every age on these panes — "open for 50 days", "read 2
   minutes ago", "last ran 3 hours ago" — is computed against Date.now() by
   the pane itself, so a fixture pinned to a fixed instant writes a different
   sentence every day it is run and a longer one every year. */
const NOW = Date.now();
import fsJobs from 'node:fs';
import pathJobs from 'node:path';
import { fileURLToPath as fileURLToPathJobs } from 'node:url';

import { payload as costsPayload } from './ops-spend-fixture.mjs';
import { commissionsStub, COMMISSIONS_PROOF } from './ops-commissions-fixture.mjs';

/* One reading of the live queue, for Happening now. Stadiora/Aria#5562 moved
   that pane off the alerting record and onto GET /api/ops/jobs, so its markers
   below come off this reading rather than off the rules. It is the route's own
   recorded output -- scripts/fixtures/ops-jobs-live-view.json is a literal
   buildOpsJobsView result -- so this stub and the pane's suite read the same
   shape the server sends, rather than a hand-written object that can drift. */
const JOBS = JSON.parse(fsJobs.readFileSync(
  pathJobs.join(pathJobs.dirname(fileURLToPathJobs(import.meta.url)),
    'fixtures/ops-jobs-live-view.json'),
  'utf8'
));

/* One reading of the wearable sync ledger, for Wearable sync. Like JOBS above,
   scripts/fixtures/ops-wearable-sync-view.json is a literal
   buildWearableSyncPane result from Stadiora/Aria#12694, so the stub and the
   pane's suite read the shape the server sends. It was recorded at a fixed
   instant, so every timestamp and UTC date in it is moved forward to the real
   clock here: the pane dates its freshness window from generatedAt, and ages
   against Date.now(). */
const WEARABLE_SYNC_RECORDED = JSON.parse(fsJobs.readFileSync(
  pathJobs.join(pathJobs.dirname(fileURLToPathJobs(import.meta.url)),
    'fixtures/ops-wearable-sync-view.json'),
  'utf8'
));

function shiftWearableSync(body, now) {
  const recordedAt = Date.parse(body.generatedAt);
  const offsetMs = now - recordedAt;
  const dayOffset = Math.round((Date.UTC(new Date(now).getUTCFullYear(), new Date(now).getUTCMonth(),
    new Date(now).getUTCDate()) - Date.UTC(new Date(recordedAt).getUTCFullYear(),
    new Date(recordedAt).getUTCMonth(), new Date(recordedAt).getUTCDate())) / 86400000);
  const moveDate = (d) => new Date(Date.parse(`${d}T00:00:00.000Z`) + dayOffset * 86400000)
    .toISOString().slice(0, 10);
  const walk = (value, key) => {
    if (Array.isArray(value)) return value.map((item) => walk(item, key));
    if (value && typeof value === 'object') {
      const out = {};
      for (const [k, v] of Object.entries(value)) out[k] = walk(v, k);
      return out;
    }
    if (typeof value !== 'string') return value;
    if (/^\d{4}-\d{2}-\d{2}$/.test(value)) return moveDate(value);
    if (key === 'computedAt') {
      return `${moveDate(value.slice(0, 10))}${value.slice(10)}`;
    }
    if (/^\d{4}-\d{2}-\d{2}T/.test(value) && Number.isFinite(Date.parse(value))) {
      return new Date(Date.parse(value) + offsetMs).toISOString();
    }
    return value;
  };
  return walk(body, null);
}

const WEARABLE_SYNC = shiftWearableSync(WEARABLE_SYNC_RECORDED, NOW);

/* Action rows in the shape Stadiora/Aria#11610 publishes: one row can be
   cancelled, one row explains why it cannot be changed, and one row carries
   the viewer denial. The fixture this starts from predates job actions, so the
   action fields are layered here for the hosted browser checks. */
if (JOBS.workingSet && Array.isArray(JOBS.workingSet.jobs)) {
  const rows = JOBS.workingSet.jobs;
  if (rows[0]) Object.assign(rows[0], {
    id: '9f1c2d00-1111-4111-8111-111111111111',
    reference: 'job_9f1c2d',
    actions: {
      canCancel: true,
      cancelReason: null,
      canRetry: false,
      retryReason: 'Only failed jobs can be retried.',
    },
  });
  if (rows[1]) Object.assign(rows[1], {
    id: 'aa2c2d00-1111-4111-8111-111111111111',
    actions: {
      canCancel: false,
      cancelReason: "This job type can't be stopped once it has started.",
      canRetry: false,
      retryReason: 'Only failed jobs can be retried.',
    },
  });
  if (rows[2]) Object.assign(rows[2], {
    id: 'bb3c2d00-1111-4111-8111-111111111111',
    actions: {
      canCancel: false,
      cancelReason: 'Your role can view jobs but cannot change them.',
      canRetry: false,
      retryReason: 'Your role can view jobs but cannot change them.',
    },
  });
}

const ago = (ms) => new Date(NOW - ms).toISOString();
const ahead = (ms) => new Date(NOW + ms).toISOString();
const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
const utcDay = (ms) => new Date(NOW - ms).toISOString().slice(0, 10);
const HOUR_FLOOR = Math.floor(NOW / HOUR) * HOUR;
const utcHourKey = (ms) => new Date(ms).toISOString();
const utcHourLabel = (ms) => String(new Date(ms).getUTCHours()).padStart(2, '0') + ':00';

const ADMIN = { id: 'adm_1', email: 'owner@example.invalid', name: 'Owner', role: 'owner' };
const SESSION = { id: 'ses_1', createdAt: ago(10 * MINUTE), lastSeenAt: ago(1000), userAgent: 'check' };

/* The longest badge the Problems pane can draw: EVALUATION_LABEL.insufficient_data,
   the longest of the five labels, followed by INSUFFICIENT_REASON.no_baseline,
   the longest of the four reasons — 'there is no history to compare against'
   at 38 characters against below_minimum_samples' 27. Both lists are in
   assets/alerts-model.js:50-68, and assets/pane-alerts.js:1406-1408 composes
   the pill by joining them with ', '. That row is the one
   scripts/check-ops-narrow-overflow.mjs was written for, and NARROW_BADGE
   below is the string that check asserts reached the DOM.

   no_baseline is sent for cost_anomaly, whose scope is "Against the last 7
   days": a rule with a window is exactly the kind that has no history to
   compare against, so this is a combination the real API produces and not a
   shape invented to be long. */
const NARROW_BADGE = 'Not enough data to judge, there is no history to compare against';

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

/* Overview, App releases and Settings each read something of their own, and
   each of them draws a failure card instead of a pane when that read comes
   back empty. A failure card is three short lines in one column and it fits
   any viewport, so a sweep that accepted one would be reporting on a pane it
   never laid out. The shapes below are the ones those panes' own node:test
   fixtures send — scripts/ops-overview-v2.test.mjs, ops-releases-v2.test.mjs
   and ops-settings-v2.test.mjs — trimmed to what has to be present for the
   pane to reach its ready state, and moved onto the real clock. */

const SUMMARY_HOUR_START_MS = HOUR_FLOOR - 24 * HOUR;
const SUMMARY_HOUR_END_MS = HOUR_FLOOR;
const SUMMARY_HOURS = Array.from({ length: 24 }, (_, n) => utcHourLabel(SUMMARY_HOUR_START_MS + n * HOUR));
const SUMMARY_HOUR_START = utcHourKey(SUMMARY_HOUR_START_MS);
const SUMMARY_HOUR_END = utcHourKey(SUMMARY_HOUR_END_MS);

/* The last seven whole UTC days, and the seven before them, as the summary
   route sends them: a start, an exclusive end and a day count. */
const dayStartIso = (ms) => utcDay(ms) + 'T00:00:00.000Z';
const WEEK_WINDOW = {
  start: dayStartIso(7 * DAY), endExclusive: dayStartIso(0),
  days: 7, grain: 'day', timezone: 'UTC'
};
const PREVIOUS_WEEK = { start: dayStartIso(14 * DAY), endExclusive: dayStartIso(7 * DAY), days: 7 };

const SUMMARY = {
  generatedAt: ago(5 * MINUTE),
  consent: { basis: 'operational' },
  people: {
    availability: { state: 'ready' },
    /* The platform's own distinct count. It is smaller than the two apps
       added together, because one person can use both. */
    platform: { active: 44, previousActive: 32 },
    apps: [
      { app: 'mobile', label: 'Mobile', tone: 'mobile', color: 's1', active: 39, previousActive: 28 },
      { app: 'coaches', label: 'Coaches Web', tone: 'coaches', color: 's2', active: 9, previousActive: 7 }
    ],
    window: WEEK_WINDOW,
    comparison: PREVIOUS_WEEK,
    reportingFloor: 50,
    environment: 'production'
  },
  aiRuns: {
    availability: { state: 'ready' },
    runs: 128, previous: { runs: 103, daysReported: 7 },
    daysMissing: [], daysReported: 7, window: WEEK_WINDOW, comparison: PREVIOUS_WEEK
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
    labels: SUMMARY_HOURS,
    series: [
      { key: 'mobile', label: 'Mobile', color: 's1',
        values: [91, 94, 100, 98, 104, 108, 110, 107, 105, 101, 99, 96,
          93, 90, 88, 84, 80, 76, 72, 70, 68, 67, 66, 65] },
      { key: 'coaches', label: 'Coaches Web', color: 's2',
        values: [38, 40, 39, 41, 42, 40, 41, 43, 44, 42, 40, 39,
          37, 36, 34, 33, 31, 30, 29, 28, 27, 26, 25, 24] }
    ],
    reportingStart: SUMMARY_HOUR_START,
    hoursMissingRollups: [],
    window: {
      start: SUMMARY_HOUR_START,
      endExclusive: SUMMARY_HOUR_END,
      hours: 24,
      grain: 'hour',
      timezone: 'UTC'
    }
  },
  omissions: [
    { key: 'budget', title: 'No budget bar', detail: 'Nothing here records a cloud budget.' }
  ]
};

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

/* Every address here is .invalid and every network address is from RFC 5737's
   documentation range, on the same terms as the pane's own fixtures: this
   directory is world-readable. */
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
    expiresAt: ahead(30 * DAY - 30 * HOUR), revokedAt: null },
  { id: 'ses_expired_9', adminId: 'adm_view', current: false,
    createdAt: ago(40 * DAY), lastUsedAt: ago(35 * DAY),
    expiresAt: ago(10 * DAY), revokedAt: null }
];

const AUDIT = [
  { id: 'aud_1', occurredAt: ago(5 * MINUTE), actorEmail: 'owner@ops.invalid',
    actorRole: 'owner', action: 'admin.session_revoke', outcome: 'success',
    targetType: 'ops_admin_session', targetId: 'ses_retired_4',
    reason: 'Laptop reported lost', ipAddress: '198.51.100.7' },
  { id: 'aud_2', occurredAt: ago(40 * MINUTE), actorEmail: 'operator@ops.invalid',
    actorRole: 'operator', action: 'admin.login', outcome: 'success',
    targetType: null, targetId: null, reason: null, ipAddress: '198.51.100.9' },
  { id: 'aud_3', occurredAt: ago(3 * HOUR), actorEmail: 'nobody@ops.invalid',
    actorRole: null, action: 'admin.login_failed', outcome: 'refused',
    targetType: null, targetId: null, reason: null, ipAddress: '203.0.113.4' }
];

/* One invented account, drawn the way the real payload draws it: a masked
   address and name the owner may reveal, plain facts about the sign-in, a Pro
   subscription on the App Store, one phone, two recent events and two entries
   in the access record. A plain field carries no `reveal`, exactly as
   plainField() in the API's opsUsersView does not write one. */
const USER_REF = 'usr-2048';
const USER_EMAIL = 'maya.lindqvist@example.invalid';
const USER_NAME = 'Maya Lindqvist';

const USER_STATE = { key: 'active', label: 'Active', tone: 'ok' };
const USER_TIER = { key: 'pro', label: 'Pro', brand: true };

const plain = (key, label, value) => ({ key, label, masked: false, value });

const USER_ACCOUNT_FIELDS = [
  { key: 'email', label: 'Email', masked: true, maskedValue: 'm••••••@e••••••.invalid', reveal: 'allowed' },
  { key: 'displayName', label: 'Name', masked: true, maskedValue: 'M••••••', reveal: 'allowed' },
  plain('authProvider', 'Sign-in method', 'apple'),
  plain('emailVerified', 'Email verified', 'Verified'),
  plain('lastSignInAt', 'Last sign-in', ago(75 * MINUTE)),
  plain('usageAnalytics', 'Usage analytics', 'Opted in'),
  plain('accountKind', 'Account type', 'Athlete'),
  plain('minor', 'Minor account', 'No')
];

const USER_LOOKUP = {
  recorded: {
    at: ago(2 * MINUTE),
    actor: ADMIN.email,
    fields: 'identifier',
    reason: 'Support ticket 1042'
  },
  matchCount: 1,
  matches: [
    {
      reference: USER_REF,
      maskedEmail: 'm••••••@e••••••.invalid',
      state: USER_STATE,
      tier: USER_TIER,
      platforms: ['iOS'],
      lastActiveAt: ago(75 * MINUTE),
      flags: []
    }
  ]
};

const USER_LOOKUP_MANY = {
  ...USER_LOOKUP,
  matchCount: 3,
  matches: [
    USER_LOOKUP.matches[0],
    {
      reference: 'usr-2049',
      maskedEmail: 'm••••••@e••••••.invalid',
      state: { key: 'payment_failed', label: 'Payment failed', tone: 'warn' },
      tier: USER_TIER,
      platforms: ['Android'],
      lastActiveAt: ago(3 * DAY),
      flags: [{ key: 'email_unverified', label: 'Email not verified', tone: 'warn' }]
    },
    {
      reference: 'usr-2077',
      maskedEmail: 'm••••••@e••••••.invalid',
      state: USER_STATE,
      tier: { key: 'free', label: 'Free', brand: false },
      platforms: ['iOS'],
      lastActiveAt: null,
      flags: []
    }
  ]
};

const USER_LOOKUP_NONE = { ...USER_LOOKUP, matchCount: 0, matches: [] };

const USER_DETAIL = {
  reference: USER_REF,
  kind: 'athlete',
  state: USER_STATE,
  tier: USER_TIER,
  memberSince: ago(21 * DAY),
  recorded: {
    at: ago(MINUTE),
    actor: ADMIN.email,
    fields: 'summary',
    reason: 'Support ticket 1042'
  },
  summary: { fields: USER_ACCOUNT_FIELDS },
  record: { fields: USER_ACCOUNT_FIELDS },
  activity: {
    windowDays: 30,
    events: [
      { label: 'Training plan opened', occurredAt: ago(74 * MINUTE), tone: 'ok' },
      { label: 'Workout logging opened', occurredAt: ago(31 * HOUR), tone: 'ok' }
    ]
  },
  devices: [
    { label: 'iPhone', os: 'iOS 26', lastSeenAt: ago(75 * MINUTE), appVersion: null }
  ],
  billing: {
    fields: [
      plain('tier', 'Tier', 'pro'),
      plain('billingStatus', 'Subscription status', 'active'),
      plain('billingPlatform', 'Store', 'apple'),
      plain('billingCycle', 'Billing cycle', 'monthly'),
      plain('currentPeriodStart', 'Period start', ago(21 * DAY)),
      plain('currentPeriodEnd', 'Period end', ahead(9 * DAY))
    ]
  },
  access: {
    windowDays: 90,
    entries: [
      { occurredAt: ago(2 * HOUR), actor: 'ian@example.invalid', fields: 'Summary only',
        reason: 'Support ticket 1042', revealed: false },
      { occurredAt: ago(2 * DAY), actor: 'anthony@example.invalid', fields: 'Email',
        reason: 'Support ticket 1038', revealed: true }
    ]
  },
  supportActions: { available: [] }
};

/* An account the API knows little about: no subscription, no phone, no
   activity shared, no access record sent and no confirmation that this open
   was recorded. Every card has to say which of those it is. */
const USER_DETAIL_PARTIAL = {
  reference: USER_REF,
  kind: 'athlete',
  state: USER_STATE,
  tier: { key: 'free', label: 'Free', brand: false },
  memberSince: null,
  summary: { fields: [USER_ACCOUNT_FIELDS[0], plain('authProvider', 'Sign-in method', 'email')] },
  record: { fields: [USER_ACCOUNT_FIELDS[0], plain('authProvider', 'Sign-in method', 'email')] },
  devices: [],
  billing: { fields: [] },
  supportActions: { available: [] }
};

const USER_REVEAL = {
  email: USER_EMAIL,
  displayName: USER_NAME
};

/* The scenes the users pane can be driven into by scripts/shot-style callers.
   Anything else answers the one account above. */
const GUARDIAN_LINKS = {
  links: [
    { relationshipId: 301, relationship: 'mother', organizations: [{ id: 11, name: 'Northside Athletics' }, { id: 12, name: 'Harbor Swim Club' }], status: 'active', createdAt: ago(40 * DAY), endedAt: null },
    { relationshipId: 302, relationship: 'legal_guardian', organizations: [{ id: 11, name: 'Northside Athletics' }], status: 'pending', createdAt: ago(3 * DAY), endedAt: null },
    { relationshipId: 303, relationship: 'father', organizations: [], status: 'ended', createdAt: ago(200 * DAY), endedAt: ago(30 * DAY) }
  ],
  nextOffset: null
};

const USER_SCENES = {
  many: { lookup: USER_LOOKUP_MANY },
  none: { lookup: USER_LOOKUP_NONE },
  partial: { detail: USER_DETAIL_PARTIAL },
  error: { lookup: { __status: 503, body: { error: { code: 'ops_unavailable', message: 'The lookup service did not answer.' } } } }
};

const INTEGRATIONS = {
  generatedAt: ago(MINUTE),
  integrations: [
    {
      pollerKey: 'azure_cost',
      label: 'Azure Cost Management',
      usedFor: 'Cloud spend and invoice-backed cost panes.',
      scopeKey: 'sub-example',
      status: 'ok',
      failureReason: null,
      consecutiveFailures: 0,
      lastAttemptAt: ago(10 * MINUTE),
      lastSuccessAt: ago(10 * MINUTE),
      connectionState: 'connected',
      freshnessThreshold: { seconds: 86400,
        source: 'server/notification-jobs.ts cron 20 */8 * * *; shared/operations-cost.ts OPS_BUDGET_STALE_AFTER_MS' }
    },
    {
      pollerKey: 'app_store_connect',
      label: 'App Store Connect',
      usedFor: 'TestFlight and App Store release track state.',
      scopeKey: 'com.example.ios',
      status: 'failed',
      failureReason: 'auth',
      consecutiveFailures: 2,
      lastAttemptAt: ago(5 * MINUTE),
      lastSuccessAt: ago(25 * HOUR),
      connectionState: 'stale',
      freshnessThreshold: { seconds: 900,
        source: 'server/notification-jobs.ts cron */15 * * * *; shared/operations-cost.ts OPS_RELEASE_POLL_SECONDS' }
    },
    {
      pollerKey: 'google_play',
      label: 'Google Play',
      usedFor: 'Play internal, closed, open and production track state.',
      scopeKey: 'com.example.android',
      status: 'failed',
      failureReason: 'transport',
      consecutiveFailures: 3,
      lastAttemptAt: ago(3 * MINUTE),
      lastSuccessAt: null,
      connectionState: 'failed',
      freshnessThreshold: { seconds: 900,
        source: 'server/notification-jobs.ts cron */15 * * * *; shared/operations-cost.ts OPS_RELEASE_POLL_SECONDS' }
    },
    {
      pollerKey: 'azure_budget',
      label: 'Azure budgets',
      usedFor: 'Budget targets for the cloud spend overview.',
      scopeKey: '(none)',
      status: 'disabled',
      failureReason: null,
      consecutiveFailures: 0,
      lastAttemptAt: ago(2 * HOUR),
      lastSuccessAt: null,
      connectionState: 'disabled',
      freshnessThreshold: { seconds: 86400,
        source: 'server/notification-jobs.ts cron 20 */8 * * *; shared/operations-cost.ts OPS_BUDGET_STALE_AFTER_MS' }
    },
    {
      pollerKey: 'ai_cost_reconciliation',
      label: 'AI cost reconciliation',
      usedFor: 'Nightly comparison between modelled AI usage and the Azure bill.',
      scopeKey: null,
      status: null,
      failureReason: null,
      consecutiveFailures: null,
      lastAttemptAt: null,
      lastSuccessAt: null,
      connectionState: 'not_reporting',
      freshnessThreshold: { seconds: 86400, source: 'server/notification-jobs.ts cron 20 5 * * *' }
    }
  ]
};

const SESSION_SETTINGS = {
  effective: { sessionMaxDays: 14, reauthWindowSeconds: 300 },
  source: 'setting',
  defaults: { sessionMaxDays: 30, reauthWindowSeconds: 300 },
  bounds: {
    sessionMaxDays: { min: 1, max: 30 },
    reauthWindowSeconds: { min: 60, max: 900 }
  },
  setting: {
    id: 1,
    sessionMaxDays: 14,
    reauthWindowSeconds: 300,
    createdAt: ago(2 * DAY),
    updatedAt: ago(12 * HOUR)
  }
};


const RETENTION = {
  shorteningConfirmation: 'delete rows on the next nightly pass',
  windows: [
    {
      key: 'raw_telemetry',
      label: 'Activity history',
      description: 'Raw telemetry events used for usage rollups.',
      effectiveDays: 180,
      minimumDays: 30,
      source: 'setting',
      configurable: true,
      fixedReason: null,
      environmentVariable: 'OPS_TELEMETRY_RETENTION_DAYS',
      sweepKey: 'telemetry_events',
      bounds: { minDays: 30, maxDays: 730 },
      setting: {
        id: 11,
        retentionDays: 180,
        createdAt: ago(2 * DAY),
        updatedAt: ago(12 * HOUR)
      }
    },
    {
      key: 'job_lifecycle_history',
      label: 'Job and run history',
      description: 'Job lifecycle events behind the operations run history.',
      effectiveDays: 90,
      minimumDays: 30,
      source: 'environment_default',
      configurable: true,
      fixedReason: null,
      environmentVariable: 'OPS_JOB_LIFECYCLE_RETENTION_DAYS',
      sweepKey: 'job_lifecycle_events',
      bounds: { minDays: 30, maxDays: 730 },
      setting: null
    },
    {
      key: 'prompt_output',
      label: 'Prompt and output content',
      description: 'Generation input and output payloads.',
      effectiveDays: null,
      minimumDays: null,
      source: 'policy',
      configurable: false,
      fixedReason: 'not yet swept',
      environmentVariable: null,
      sweepKey: null,
      bounds: { minDays: null, maxDays: null },
      setting: null
    },
    {
      key: 'access_record',
      label: 'Access record',
      description: 'Who looked at privileged operations data.',
      effectiveDays: null,
      minimumDays: 90,
      source: 'policy',
      configurable: false,
      fixedReason: '90-day floor enforced by the server.',
      environmentVariable: null,
      sweepKey: null,
      bounds: { minDays: null, maxDays: null },
      setting: null
    },
    {
      key: 'audit_log',
      label: 'Audit log',
      description: 'Append-only owner and operator actions.',
      effectiveDays: null,
      minimumDays: 2555,
      source: 'policy',
      configurable: false,
      fixedReason: 'Append-only audit policy keeps these records for seven years.',
      environmentVariable: null,
      sweepKey: null,
      bounds: { minDays: null, maxDays: null },
      setting: null
    },
    {
      key: 'reveal_records',
      label: 'Reveal records',
      description: 'Athlete-visible records of personal-field reveals.',
      effectiveDays: null,
      minimumDays: null,
      source: 'policy',
      configurable: false,
      fixedReason: 'Kept for the life of the account.',
      environmentVariable: null,
      sweepKey: null,
      bounds: { minDays: null, maxDays: null },
      setting: null
    }
  ]
};

const COST_CATEGORIES = {
  categories: [
    { key: 'ci_and_build', label: 'CI and build' },
    { key: 'ai_and_models', label: 'AI and models' },
    { key: 'data', label: 'Data' },
    { key: 'application_compute', label: 'Application compute' },
    { key: 'platform_and_observability', label: 'Platform and observability' }
  ],
  lines: [
    {
      serviceName: 'Brand New Azure Thing',
      serviceKey: 'brand new azure thing',
      resourceGroup: 'rg-aria-prod',
      resourceGroupKey: 'rg-aria-prod',
      seedCategory: null,
      effectiveCategory: 'ungrouped',
      source: 'ungrouped',
      override: null
    },
    {
      serviceName: 'Storage',
      serviceKey: 'storage',
      resourceGroup: 'rg-aria-prod',
      resourceGroupKey: 'rg-aria-prod',
      seedCategory: 'data',
      effectiveCategory: 'data',
      source: 'seed',
      override: null
    },
    {
      serviceName: 'Virtual Machines',
      serviceKey: 'virtual machines',
      resourceGroup: 'rg-aria-dev',
      resourceGroupKey: 'rg-aria-dev',
      seedCategory: 'ci_and_build',
      effectiveCategory: 'application_compute',
      source: 'resource_group_override',
      override: {
        id: 17,
        scope: 'resource_group_service',
        serviceKey: 'virtual machines',
        serviceName: 'Virtual Machines',
        resourceGroupKey: 'rg-aria-dev',
        resourceGroup: 'rg-aria-dev',
        category: 'application_compute',
        createdAt: '2026-09-24T17:45:00.000Z',
        updatedAt: '2026-09-24T18:00:00.000Z'
      }
    }
  ],
  overrides: [
    {
      id: 17,
      scope: 'resource_group_service',
      serviceKey: 'virtual machines',
      serviceName: 'Virtual Machines',
      resourceGroupKey: 'rg-aria-dev',
      resourceGroup: 'rg-aria-dev',
      category: 'application_compute',
      createdAt: '2026-09-24T17:45:00.000Z',
      updatedAt: '2026-09-24T18:00:00.000Z'
    }
  ]
};

/* Cloud costs, as the route answers a month that has billed.

   Built by payload() in scripts/ops-spend-fixture.mjs, the same builder the
   pane's own suite asserts against, so the stub cannot send a shape the route
   cannot produce. Until Stadiora/Aria#10821 this was `not_published`, and
   every sweep that drew Cloud costs through the stub laid out only the empty
   card. The default payload() instant is fixed, not Date.now(): a builder run
   on the first of a month would bill no day and fall back to `not_published`.

   The period that has not published yet is still reachable, but only by
   calling stub('/api/ops/costs', '?stub=not_published') directly: every
   server in scripts/ passes stub(url.pathname) alone, so a page that requests
   that URL is still served the billed month. Both generations of
   the pane print `availability.detail` verbatim into the card they draw for
   it, so that detail is a fixture value on the page, not pane prose.

   The days do not bill alike: against a flat month the daily line the Today
   tile draws is a straight rule, which would look right whether or not it
   plotted its values. */
const COSTS = costsPayload({
  dayScale: (day) => 0.8 + day * 0.02 + (day % 3) * 0.06,
});

const COSTS_NOT_PUBLISHED = {
  availability: {
    state: 'not_published',
    detail: 'Billing for this period has not published yet, so there is no ' +
      'figure to read here until the export lands.'
  }
};

const PROBLEM = {
  id: 'prb_1', reference: 'AO-118', severity: 'critical', status: 'open',
  category: 'ai_reliability', title: 'Nutrition plans are failing to generate',
  description: 'Worker memory pressure is killing the generation process.',
  ruleKey: 'ai_success_rate', ruleTitle: 'AI success rate',
  /* workPane, not pane: assets/pane-alerts.js:928-931,
     assets/pane-overview.js:539-544 and assets/pane-jobs-live-v2.js:921-924
     all read problem.workPane / problem.workPaneLabel, and so does the panes'
     own fixture at scripts/ops-alerts-v2.test.mjs:124. Spelled `pane` this
     stub drew an action row with the drill-down link missing, so the widest
     row the narrow-viewport sweep laid out was one button narrower than the
     real one
     (Stadiora/Aria#10461). */
  workPane: 'jobs-live', workPaneLabel: 'Happening now',
  detectedAt: ago(15 * MINUTE), firedAt: ago(13 * MINUTE),
  acknowledgedAt: null, acknowledgedBy: null, acknowledgedByEmail: null,
  closedAt: null, closeReason: null, closedBy: null,
  notificationsFailed: 0, events: []
};

/* The calm day, for the Today page: nothing critical, one cost problem that
   somebody has already picked up. Served with options.scene = 'calm'. */
const PROBLEM_CALM = Object.assign({}, PROBLEM, {
  id: 'prb_2', reference: 'AO-131', severity: 'warning', status: 'acknowledged',
  category: 'cost', title: 'Cloud costs up',
  description: 'Spend over the last day is above its usual range.',
  ruleKey: 'cost_anomaly', ruleTitle: 'Unusual cost for a service',
  workPane: 'spend', workPaneLabel: 'Cloud spend',
  detectedAt: ago(2 * DAY), firedAt: ago(2 * DAY),
  acknowledgedAt: ago(DAY), acknowledgedBy: 'adm_op',
  acknowledgedByEmail: 'anthony@ops.invalid'
});

/* Thirty days of people per day, newest last. Mobile's newest day is its best
   in the window and Coaches Web's is not, so both answers to the "best day"
   rule are on the page. */
const MOBILE_DAILY = [12, 15, 14, 17, 16, 19, 18, 17, 20, 22, 19, 21, 23, 20, 22,
  25, 24, 22, 26, 27, 25, 24, 28, 30, 26, 29, 31, 28, 33, 37];
const COACHES_DAILY = [4, 5, 4, 6, 5, 7, 6, 5, 7, 8, 6, 7, 8, 6, 7,
  9, 8, 7, 8, 9, 7, 6, 8, 9, 7, 8, 9, 8, 7, 9];

/* Growth reads the last seven of these, so the two ends are the same figures
   the page prints: Mobile climbs to a week high on the newest day, Coaches Web
   stays low and flat. */
const MOBILE_WEEK = [17, 19, 16, 22, 24, 27, 31];
const COACHES_WEEK = [4, 5, 5, 6, 5, 7, 8];

/* The Mondays a window holds whole weeks of, as the route labels them
   ("5 Oct"): a signup week counts only when all seven of its days are inside
   the window. The window is thirty days ending yesterday, so the first of
   these is the first Monday on or after its start and the last is the last
   one that ends before it does. */
const cohortWeeks = () => {
  const start = Date.parse(dayStartIso(30 * DAY));
  const end = Date.parse(dayStartIso(0));
  const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const weeks = [];
  for (let t = start; t + 7 * DAY <= end; t += DAY) {
    const d = new Date(t);
    if (d.getUTCDay() === 1) weeks.push(`${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]}`);
  }
  return weeks.slice(0, 3);
};
const COHORT_ROWS = (weeks) => {
  const cells = [
    { size: 10, cells: [{ basisPoints: 6000, returned: 6 }, { basisPoints: 5000, returned: 5 }] },
    { size: 12, cells: [{ basisPoints: 5833, returned: 7 }, { state: 'not_aged' }] },
    { size: 6, cells: [{ state: 'not_aged' }, { state: 'not_aged' }] }
  ];
  return weeks.map((label, i) => Object.assign({ label }, cells[i]));
};

/* `big` is the same two apps over a population that clears the reporting
   floor, which Aria does not have today. Every count moves with it, so a
   rate, its numerator and its denominator still agree. */
const APP_MOBILE = (week, big) => ({
  app: 'mobile', label: 'Mobile', tone: 'mobile', subtitle: 'Athlete app',
  coverageBasisPoints: week ? 9400 : 9200,
  metrics: [
    { label: 'Active people', kind: 'count', value: big ? 120 : 39 },
    { label: 'Sessions', kind: 'count', value: big ? (week ? 260 : 940) : (week ? 86 : 308) },
    { label: 'Sessions per person', kind: 'decimal', digits: 1,
      value: big ? (week ? 2.2 : 7.8) : (week ? 2.2 : 7.9),
      numerator: big ? (week ? 260 : 940) : (week ? 86 : 308), denominator: big ? 120 : 39 },
    { label: 'Opened a feature', kind: 'rate', value: big ? 6500 : 6410,
      numerator: big ? 78 : 25, denominator: big ? 120 : 39 }
  ],
  trend: { label: 'Active people per day, Mobile', color: 's1',
    values: week ? MOBILE_WEEK : MOBILE_DAILY }
});
const APP_COACHES = (week, big) => ({
  app: 'coaches', label: 'Coaches Web', tone: 'coaches', subtitle: 'Coach workspace',
  coverageBasisPoints: 10000,
  metrics: [
    { label: 'Active people', kind: 'count', value: big ? 64 : 9 },
    { label: 'Sessions', kind: 'count', value: big ? (week ? 150 : 410) : (week ? 21 : 36) },
    { label: 'Sessions per person', kind: 'decimal', digits: 1,
      value: big ? (week ? 2.3 : 6.4) : (week ? 2.3 : 4),
      numerator: big ? (week ? 150 : 410) : (week ? 21 : 36), denominator: big ? 64 : 9 },
    { label: 'Opened a feature', kind: 'rate', value: big ? 6875 : 7778,
      numerator: big ? 44 : 7, denominator: big ? 64 : 9 }
  ],
  trend: { label: 'Active people per day, Coaches Web', color: 's2',
    values: week ? COACHES_WEEK : COACHES_DAILY }
});

/* Each count is of that app's own people: 39 on Mobile and 9 on Coaches Web,
   both under the reporting floor, so the page draws the counts and withholds
   the shares. FEATURES_READY is the same rows over 120 and 64 people, which is
   what draws a meter. */
const FEATURES = {
  hint: 'Only people who opened a feature are counted.',
  rows: [
    { label: 'Training plan', app: 'Mobile', color: 's1', basisPoints: 5385, users: 21, denominator: 39 },
    { label: 'Aria chat', app: 'Mobile', color: 's1', basisPoints: 4103, users: 16, denominator: 39 },
    { label: 'Workout logging', app: 'Mobile', color: 's1', basisPoints: 3333, users: 13, denominator: 39 },
    { label: 'Program builder', app: 'Coaches Web', color: 's2', basisPoints: 7778, users: 7, denominator: 9 },
    { label: 'Athlete roster', app: 'Coaches Web', color: 's2', basisPoints: 6667, users: 6, denominator: 9 }
  ],
  note: 'People who opened each feature in the window.'
};
const FEATURES_READY = Object.assign({}, FEATURES, {
  rows: [
    { label: 'Training plan', app: 'Mobile', color: 's1', basisPoints: 5500, users: 66, denominator: 120 },
    { label: 'Aria chat', app: 'Mobile', color: 's1', basisPoints: 4083, users: 49, denominator: 120 },
    { label: 'Workout logging', app: 'Mobile', color: 's1', basisPoints: 3333, users: 40, denominator: 120 },
    { label: 'Program builder', app: 'Coaches Web', color: 's2', basisPoints: 6875, users: 44, denominator: 64 },
    { label: 'Athlete roster', app: 'Coaches Web', color: 's2', basisPoints: 5938, users: 38, denominator: 64 }
  ]
});

const usageWindow = (range, days) => ({
  range, start: dayStartIso(days * DAY), endExclusive: dayStartIso(0),
  days, grain: 'day', timezone: 'UTC',
  rollupsComputedAt: ago(5 * HOUR), reportingStart: utcDay(days * DAY),
  daysCovered: days, daysMissingRollups: []
});

/* The real small-population shape. The route answers `insufficient` under
   fifty active people, the sentence is the route's own, and every count still
   arrives beside it: the floor is about rates, not counts. Aria has fewer than
   fifty active people, so this is the state every pane meets in practice. */
const USAGE_FLOOR = 50;
const insufficientAnswer = (people, days) => ({
  state: 'insufficient',
  detail: `${people} people were active in the last ${days} days, which is under the ${USAGE_FLOOR} we report rates from.`
});

const USAGE_BASE = {
  asOf: ago(HOUR),
  filters: { app: 'all', env: 'production' },
  reportingFloor: USAGE_FLOOR,
  consent: { enforcedAt: 'ingest',
    detail: 'Only accounts that turned usage analytics on are counted.' },
  availability: insufficientAnswer(44, 7),
  notReporting: []
};

/* The thirty day answer: the signup weeks and who came back to them, and the
   features opened. Usage detail reads this one by default. */
const USAGE = Object.assign({}, USAGE_BASE, {
  availability: insufficientAnswer(47, 30),
  window: usageWindow('30d', 30),
  apps: [APP_MOBILE(false), APP_COACHES(false)],
  features: FEATURES,
  cohorts: [
    { app: 'mobile', label: 'Mobile', offsets: ['W1', 'W2'], rows: COHORT_ROWS(cohortWeeks()) },
    { app: 'coaches', label: 'Coaches Web', offsets: ['W1', 'W2'], rows: [] }
  ]
});

/* The seven day answer: the daily lines, the people and sessions in the week,
   and the features opened. Served when the range asked for is 7d. */
const USAGE_WEEK = Object.assign({}, USAGE_BASE, {
  features: FEATURES,
  window: usageWindow('7d', 7),
  apps: [APP_MOBILE(true), APP_COACHES(true)],
  cohorts: []
});

/* The same two answers over a population that clears the reporting floor,
   which Aria does not have today. Under the floor Usage detail draws every
   count and withholds every share, so no feature meter is drawn; a sweep that
   has to lay out the shares and the meters asks for these with
   options.usage = 'ready'. Growth draws counts, so it draws the same page from
   either, and scripts/ops-growth-v2.test.mjs holds that at 49 against 50
   people. */
const ready = (answer, week) => Object.assign({}, answer, {
  availability: { state: 'ready', detail: '' },
  apps: [APP_MOBILE(week, true), APP_COACHES(week, true)],
  features: FEATURES_READY
});
const USAGE_READY = ready(USAGE, false);
const USAGE_WEEK_READY = ready(USAGE_WEEK, true);

/* GET /api/ops/growth as the backend sends it (Stadiora/Aria#16456, with the
   `daily` list from #16497): eight oldest-first weekly windows of new
   accounts, the paying count now and the weekly and daily snapshots behind it.
   The window ends at today's 00:00 UTC, so the last daily day is today.

   New accounts are 9 against 6 the week before and paying subscribers 37
   against 33, so Growth reads "+3" and "+4". Thirty-seven is above all 56
   earlier daily counts, which is what Today needs to call it the most in 8
   weeks. */
const PAYING_DAILY = Array.from({ length: 57 }, (_, i) => (i < 49
  ? 22 + Math.floor((i * 10) / 48)
  : [33, 33, 34, 34, 35, 36, 36, 37][i - 49]));
const payingDay = (i, count) => {
  const day = utcDay((56 - i) * DAY);
  return { day, count, capturedAt: `${day}T00:05:00.000Z` };
};
const ACCOUNT_WEEKS = [4, 5, 3, 6, 5, 7, 6, 9].map((count, k) => ({
  start: utcDay((56 - 7 * k) * DAY), endExclusive: utcDay((49 - 7 * k) * DAY), count
}));
const GROWTH = {
  asOf: ago(HOUR), timezone: 'UTC',
  newAccounts: {
    current: ACCOUNT_WEEKS[7], previous: ACCOUNT_WEEKS[6], weeks: ACCOUNT_WEEKS,
    source: 'users.createdAt', coverage: 'surviving_accounts'
  },
  payingSubscribers: {
    current: { count: 37, asOf: ago(HOUR) },
    previous: payingDay(49, PAYING_DAILY[49]),
    weeks: Array.from({ length: 8 }, (_, k) => payingDay(7 * k, PAYING_DAILY[7 * k])),
    daily: PAYING_DAILY.map((count, i) => payingDay(i, count)),
    historyBeginsAt: `${utcDay(56 * DAY)}T00:05:00.000Z`,
    source: 'subscriptions', historySource: 'telemetry_metric_rollups.paying_subscribers'
  }
};

/* The answers a backend that is not yet this one gives, for the pages that
   have to leave a tile out rather than invent it. `gap` is a day nobody
   counted among the 56 before today, `older` is a backend that predates
   `daily`, and `no-history` is a week with nothing captured to compare to. */
const growthAnswer = (kind) => {
  const answer = JSON.parse(JSON.stringify(GROWTH));
  if (kind === 'gap') answer.payingSubscribers.daily[30] = { ...payingDay(30, null), capturedAt: null };
  if (kind === 'older') delete answer.payingSubscribers.daily;
  if (kind === 'no-history') {
    answer.payingSubscribers.previous = { ...answer.payingSubscribers.previous, count: null, capturedAt: null };
    answer.newAccounts.previous = { ...answer.newAccounts.previous, count: null };
  }
  return answer;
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
      finishedAt: ago(2 * HOUR), reference: 'job_111111',
      actions: { canCancel: false, cancelReason: 'Only queued or running jobs can be cancelled.',
        canRetry: true, retryReason: null } },
    { jobId: '22222222-2222-4222-8222-222222222222',
      type: { value: 'video_analysis', label: 'Sprint video analysis', labelled: true },
      outcome: 'completed', outcomeLabel: 'Worked', failureCode: null, retryable: null,
      modelUsed: 'gpt-5-mini', queuedMs: 700, durationMs: 8400, finishedAt: ago(5 * HOUR),
      actions: { canCancel: false, cancelReason: 'Only queued or running jobs can be cancelled.',
        canRetry: false, retryReason: 'Only failed jobs can be retried.' } }
  ],
  truncated: false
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

/* The last day, listed in full: 25 finished runs, none cancelled, one failed.
   Aria AI draws its chart and its per-job table from the list itself, and only
   when the list adds up to the summary, so a summary over a two-run list would
   leave both undrawn. The finish times sit in twelve two-hour bins of the
   window (0 1 1 2 1 3 2 2 3 4 3 3), which is the chart the pane shows. */
const DAY_BINS = [0, 1, 1, 2, 1, 3, 2, 2, 3, 4, 3, 3];
const DAY_MIX = [
  { value: 'training_program', label: 'Training program', runs: 12 },
  { value: 'nutrition_plan', label: 'Nutrition plan', runs: 7 },
  { value: 'meal_photo', label: 'Meal photo', runs: 6 }
];
const DAY_KINDS = [];
for (let round = 0; DAY_KINDS.length < 25; round++) {
  for (const kind of DAY_MIX) if (round < kind.runs) DAY_KINDS.push(kind);
}
const DAY_FAILED_AT = DAY_KINDS.map((kind) => kind.value).lastIndexOf('meal_photo');
const DAY_RUNS = (() => {
  const runs = [];
  DAY_BINS.forEach((count, bin) => {
    for (let k = 0; k < count; k++) {
      const n = runs.length;
      const kind = DAY_KINDS[n];
      const failed = n === DAY_FAILED_AT;
      runs.push({
        jobId: `00000000-0000-4000-8000-${String(n + 1).padStart(12, '0')}`,
        type: { value: kind.value, label: kind.label, labelled: true },
        outcome: failed ? 'failed' : 'completed',
        outcomeLabel: failed ? 'Failed' : 'Worked',
        failureCode: failed ? 'model_timeout' : null,
        retryable: failed ? true : null,
        modelUsed: 'gpt-5-mini', queuedMs: 700, durationMs: 18_000,
        finishedAt: new Date(NOW - DAY + bin * 2 * HOUR + 10 * MINUTE + k * 20 * MINUTE).toISOString(),
        actions: { canCancel: false, cancelReason: 'Only queued or running jobs can be cancelled.',
          canRetry: failed, retryReason: failed ? null : 'Only failed jobs can be retried.' }
      });
    }
  });
  return runs;
})();
const RUNS_DAY = Object.assign({}, RUNS, {
  window: { range: '24h', startAt: ago(DAY), endExclusiveAt: ago(0) },
  summary: {
    runs: 25, completed: 24, failed: 1, canceled: 0, failureReasons: 1, unfinished: 0,
    duration: { p50Ms: 18_000, measured: 25, total: 25 },
    queued: { p50Ms: 700, measured: 25, total: 25 }
  },
  facets: {
    types: DAY_MIX.map((kind) => ({ value: kind.value, label: kind.label, labelled: true, runs: kind.runs })),
    outcomes: [
      { value: 'completed', label: 'Worked', runs: 24 },
      { value: 'failed', label: 'Failed', runs: 1 }
    ]
  },
  failures: [
    { failureCode: 'model_timeout', runs: 1, retryable: true,
      firstSeenAt: DAY_RUNS[DAY_FAILED_AT].finishedAt, lastSeenAt: DAY_RUNS[DAY_FAILED_AT].finishedAt,
      byType: [{ type: { value: 'meal_photo', label: 'Meal photo', labelled: true }, runs: 1 }] }
  ],
  runs: DAY_RUNS,
  truncated: false
});

/* The Health page's own day, served with options.scene = 'health': nine checks
   of which seven are reporting and two have no samples yet, two jobs running
   and one waiting, twenty-four of twenty-five runs worked in the last day, and
   the one acknowledged cost problem 'calm' serves. Every figure is the one the
   Health mock draws. */
const RULES_HEALTH = Array.from({ length: 9 }, (_, n) => ({
  ruleKey: 'check_' + (n + 1), title: 'Check ' + (n + 1), scopeDescription: 'Per request type',
  thresholdLabel: 'below 95% for 10m', channels: ['teams'], enabled: true,
  lastEvaluationStatus: n < 7 ? 'ok' : 'insufficient_data',
  lastInsufficientReason: n < 7 ? null : 'below_minimum_samples',
  lastEvaluatedAt: ago(5 * MINUTE)
}));

const JOBS_HEALTH = {
  generatedAt: ago(0),
  recording: { state: 'recording', lastRecordedAt: ago(2 * MINUTE) },
  queue: {
    open: 3,
    byState: [{ state: 'queued', jobs: 1 }, { state: 'running', jobs: 2 }, { state: 'canceling', jobs: 0 }],
    lanes: []
  },
  workingSet: {
    limit: 50, returned: 3, truncated: false,
    jobs: [
      { id: 'job_h1', jobType: 'training_plan', lane: 'background', state: 'running', progress: 42,
        progressGrade: 'healthy', ageMs: 12000, queuedMs: 1000, runningMs: 11000 },
      { id: 'job_h2', jobType: 'nutrition_plan', lane: 'background', state: 'running', progress: 71,
        progressGrade: 'healthy', ageMs: 9000, queuedMs: 1000, runningMs: 8000 },
      { id: 'job_h3', jobType: 'meal_photo', lane: 'gpu', state: 'queued', progress: 0,
        progressGrade: null, ageMs: 4000, queuedMs: 4000, runningMs: null }
    ]
  },
  attention: { completeness: 'whole_queue', stuck: [], abandoned: [] },
  throughput: null, baseline: null, capacity: { slots: null, reason: 'Nothing records worker capacity.' }
};

const RUNS_HEALTH = Object.assign({}, RUNS_DAY, {
  summary: {
    runs: 25, completed: 24, failed: 1, canceled: 0, failureReasons: 1, unfinished: 0,
    duration: { p50Ms: 18000, measured: 25, total: 25 },
    queued: { p50Ms: 900, measured: 25, total: 25 }
  },
  runs: [
    { jobId: '11111111-1111-4111-8111-aaaaaaaaaaaa',
      type: { value: 'training_plan', label: 'Training plan', labelled: true },
      outcome: 'completed', outcomeLabel: 'Worked', failureCode: null, retryable: null,
      modelUsed: 'gpt-5-mini', queuedMs: 700, durationMs: 18000, finishedAt: ago(2 * MINUTE),
      actions: { canCancel: false, cancelReason: null, canRetry: false, retryReason: null } },
    { jobId: '22222222-2222-4222-8222-bbbbbbbbbbbb',
      type: { value: 'nutrition_plan', label: 'Nutrition plan', labelled: true },
      outcome: 'completed', outcomeLabel: 'Worked', failureCode: null, retryable: null,
      modelUsed: 'gpt-5-mini', queuedMs: 700, durationMs: 14000, finishedAt: ago(6 * MINUTE),
      actions: { canCancel: false, cancelReason: null, canRetry: false, retryReason: null } },
    { jobId: '33333333-3333-4333-8333-cccccccccccc',
      type: { value: 'meal_photo', label: 'Meal photo', labelled: true },
      outcome: 'failed', outcomeLabel: 'Failed', failureCode: 'model_timeout', retryable: true,
      modelUsed: 'gpt-5-mini', queuedMs: 1400, durationMs: 6000, finishedAt: ago(23 * MINUTE),
      actions: { canCancel: false, cancelReason: null, canRetry: true, retryReason: null } }
  ]
});

/* What is waiting for a person to rate it: three open items, the first being
   the one the review pane's own markers are taken from. */
const REVIEW_QUEUE = [
  REVIEW_ITEM,
  { ...REVIEW_ITEM, reviewItemId: 'review-item.browser-nutrition',
    rubric: { ...REVIEW_ITEM.rubric, statement: 'Judge whether the meal swap keeps the protein target.',
      authority: { domain: 'nutrition' } } },
  { ...REVIEW_ITEM, reviewItemId: 'review-item.browser-photo',
    rubric: { ...REVIEW_ITEM.rubric, statement: 'Judge whether the portion estimate matches the photo.',
      authority: { domain: 'nutrition' } } }
];

const RUN_REVEAL = {
  jobId: '22222222-2222-4222-8222-222222222222',
  jobType: 'video_analysis',
  sections: [
    {
      key: 'input',
      label: 'Stored input',
      source: 'generation_jobs.input_payload',
      owner: 'app-backend',
      status: 'retained',
      contentType: 'application/json',
      value: JSON.stringify({
        clip: 'athlete-videos/user-[redacted id]/stride.mp4',
        note: 'Review start mechanics for [redacted email]',
      }),
      characterCount: 114,
      notRetainedReason: null,
    },
    {
      key: 'output',
      label: 'Stored output',
      source: 'generation_jobs.result_payload',
      owner: 'app-backend',
      status: 'not_retained',
      contentType: 'application/json',
      value: null,
      characterCount: null,
      notRetainedReason: 'The result payload was swept after retention expired.',
    },
  ],
  recorded: {
    at: ago(30_000),
    actor: 'owner@example.invalid',
    reason: 'Investigating athlete-visible failure',
  },
};

/* The schools router answers the bare payload, with no { data } wrapper, so
   the two shapes below are returned as they are. Every name is invented. */
const SCHOOL_CAPABILITIES = [
  'viewInstitution', 'manageInstitution', 'manageInstitutionOrganizations',
  'manageInstitutionLocations', 'viewInstitutionReports', 'messageInstitution',
  'approveEducation'
];
const schoolRow = (id, name, displayName, city, primary, secondary, version, published) => ({
  school: {
    id, name, displayName, city, crestUrl: null, logoPalette: null,
    colors: { primary, secondary },
    welcome: { en: `Welcome to ${displayName} Athletics`, es: '', pt: '' },
    version
  },
  published
});
const SCHOOL_ROWS = [
  schoolRow(42, 'Colegio Monteverde', 'Monteverde', 'San José', '#2F6AD0', '#D7263D', 7, true),
  schoolRow(43, 'Escuela Bilingüe Arenal', 'Arenal Bilingüe', 'La Fortuna', '#1F7A4D', '#D7263D', 3, false),
  schoolRow(44, 'Liceo del Valle', 'Liceo del Valle', 'Cartago', '#8E1F3A', '#2F6AD0', 12, true),
  schoolRow(45, 'Northfield Academy', 'Northfield', 'Austin', '#1E3A8A', '#D7263D', 1, false),
  schoolRow(46, 'Preparatoria Sierra Alta', 'Sierra Alta', 'Monterrey', '#0F766E', '#D7263D', 5, false)
];
const SCHOOLS_LIST = { schools: SCHOOL_ROWS, nextOffset: null };
const schoolDetail = (id) => {
  const row = SCHOOL_ROWS.find((r) => r.school.id === id);
  if (!row) return null;
  return {
    school: row.school,
    contract: { contracted: row.published, contractedStudentCount: null, activeCoveredStudents: null },
    published: row.published,
    administrators: [{ userId: 2291, capabilities: SCHOOL_CAPABILITIES }]
  };
};

/* ------------------------------------------------- proof the pane drew itself */

/* One thing per pane that only that pane's LOADED state puts on the page.

   An element-count floor says a pane drew something. It does not say the pane
   drew its DATA, and several panes here answer an empty read with a failure
   card of their own: Overview, App releases and Settings each do. Such a card
   is served from the right file, sets the right pane attribute, reaches the
   shell's ready gate, carries a correct top bar — both shells write the top
   bar out of the registry entry they booted from, not out of the read — and is
   not one of the shell's own refusals, so every other gate a check can apply
   passes on it.

   That matters differently to each caller and matters to both.
   scripts/check-ops-narrow-overflow.mjs measures the document width, and a
   failure card fits any viewport; scripts/check-ops-theme-redraw.mjs compares
   a page against a fresh load of itself, and a failure card repaints from the
   stylesheet perfectly. Either one would report on a pane it never drew.

   Each string here is therefore chosen to be absent from that pane's failure
   or empty state and present in its drawn one, and is taken off the fixture
   above wherever the pane prints a fixture value verbatim.

   What these do NOT prove: Aria quality and Look up a user read nothing until
   something is submitted, so their markers pin the pane's own static prose and
   nothing more. People and usage is answered above with an empty envelope, so
   its marker pins that card rather than a populated one.

   A pane that changes these words turns both checks red. That is the
   mechanism, not a side effect: the markers are kept in step by hand, on the
   same terms as the fixtures they are taken from, and a pane remodel that
   moves one is meant to come past this file. */
const PROOF = {
  /* The platform's distinct count and its change on the week before, both of
     which the failure card replaces with words. */
  overview: ['44', '+12 vs last week'],
  /* What worked in the last day over what finished, and the week's change in
     AI runs. Both come off the runs and the summary above and both are replaced
     by words when the pane cannot read them, which is what its failure and
     empty states print. */
  delivery: ['24 / 25', '+25 vs last week'],
  /* The id of the first job in the working set, which only the job table
     prints, and the worker-load sentence, which the route sends as prose and
     the pane prints verbatim. Both are absent until a reading is drawn. */
  jobs: [JOBS.workingSet.jobs[0].id, JOBS.capacity.reason],
  /* RUNS.failures[0].failureCode and the model its first run used, both
     printed verbatim. Absent from every empty state this pane has and from
     its failure card, none of which names a failure code or a model. */
  history: [RUNS.failures[0].failureCode, RUNS.runs[0].modelUsed],
  /* Health: the worst problem's title and the count of checks reporting, both
     drawn only once the problems and the rules have been read. Problems: the
     drill-down link the workPane rename restored, and the problem's own
     reference, both in the action row the narrow-viewport sweep measures. */
  alerts: [PROBLEM.title, 'checks reporting'],
  problems: [PROBLEM.workPaneLabel, PROBLEM.reference],
  /* Mobile's sessions over the week and the second app's name, neither of
     which is on the empty state or the failure card. Read off the ready
     answer, because the sweeps that take these markers ask for that one. */
  analytics: [String(USAGE_WEEK_READY.apps[0].metrics[1].value), USAGE_WEEK_READY.apps[1].label],
  /* Mobile's sessions over the thirty days and the second app's name, which
     only the usage rows print. */
  usage: [String(USAGE_READY.apps[0].metrics[1].value), USAGE_READY.apps[1].label],
  /* Two rows of the category cut, which neither the pane's empty cards nor its
     failure card name. The pane prints the five known categories under the
     short names the approved layout uses (AI and models is "AI & models",
     Application compute is "Compute"), so the markers are those names: the
     largest row and the smallest of the stub's five. */
  spend: ['AI & models', 'Compute'],
  evals: ['Check a dataset declaration', 'Quarantine evidence'],
  review: [REVIEW_ITEM.rubric.statement],
  releases: [RELEASES.sources[0].label, RELEASES.sources[1].label],
  users: ['Nothing looked up yet'],
  /* The list's own count line and the first school's name, neither of which
     the empty, no-match or read-failed card prints. */
  /* The first failed run's key, which only the failed-runs table prints, and
     the hero's named provider sentence. Neither is in the loading, empty or
     failure states. */
  wearables: [WEARABLE_SYNC.failedRuns[0].runKey, 'Polar is rate-limited.'],
  schools: [`Showing ${SCHOOL_ROWS.length} schools`, SCHOOL_ROWS[0].school.name],
  /* The names and agreement codes only the drawn month prints. */
  commissions: COMMISSIONS_PROOF,
  settings: [
    ADMINS[0].email,
    AUDIT[0].reason,
    'Sessions last up to 14 days',
    RETENTION.windows[0].label,
    INTEGRATIONS.integrations[0].label,
    COST_CATEGORIES.lines[2].serviceName
  ]
};


const HOSTILE_MODERATION_TEXT = '<img src=x onerror=alert(1)> </script><svg onload=alert(2)> &lt;img src=x onerror=alert(3)&gt; &#60;script&#62; " autofocus onfocus=alert(4)';
const MODERATION_REPORTS = [
  { id: 1, targetType: 'post', target: { caption: HOSTILE_MODERATION_TEXT,
    evidence: { snapshot: { caption: HOSTILE_MODERATION_TEXT }, media: [] } } },
  { id: 2, targetType: 'chat_message', target: { kind: 'chat_message',
    evidence: {
      id: 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee', reportId: 2,
      originalMessageId: '11111111-2222-3333-4444-555555555555',
      originalConversationId: '66666666-7777-8888-9999-aaaaaaaaaaaa',
      reportedSenderUserId: 102, messageKind: 'text',
      contextSnapshot: { version: 1, messages: [
        { originalMessageId: 'bbbbbbbb-cccc-dddd-eeee-ffffffffffff',
          speakerRole: 'reporter', kind: 'text', body: 'Synthetic reporter conversation context',
          payloadType: null, payloadSnapshot: null, createdAt: '2026-10-30T12:00:00Z',
          editedAt: null, deletedAt: null, attachments: [] },
        { originalMessageId: '11111111-2222-3333-4444-555555555555',
          speakerRole: 'reported_sender', kind: 'text', body: HOSTILE_MODERATION_TEXT,
          payloadType: null, payloadSnapshot: null, createdAt: '2026-10-30T12:01:00Z',
          editedAt: null, deletedAt: null, attachments: [] }
      ] },
      capturedAt: '2026-10-30T12:02:00Z', retentionExpiresAt: '2028-10-30T12:02:00Z',
      media: []
    } } },
  { id: 3, targetType: 'profile', target: { displayName: HOSTILE_MODERATION_TEXT } }
].map((item) => ({
  ...item, status: 'open', category: 'safety', note: HOSTILE_MODERATION_TEXT,
  actionDueAt: ahead(2 * HOUR),
  notifications: [
    { channel: 'teams', status: 'delivered' },
    { channel: 'email', status: 'failed', failureReason: 'unconfigured' }
  ]
}));

/* `search` is optional. Only /api/ops/costs reads it: `?stub=not_published`
   answers with the period that has not published yet instead of the billed
   month. `options.usage = 'ready'` answers /api/ops/usage over a population
   above the reporting floor; the default is the small one Aria really has.
   `options.growth` ('gap', 'older' or 'no-history') answers /api/ops/growth
   as a backend with a hole in its history, without `daily`, or with no week
   to compare to would; the default is the full answer. */
function stub(pathname, search, options = {}) {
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
  if (pathname === '/api/ops/moderation/reports') {
    const afterId = Number(new URLSearchParams(search || '').get('afterId') || 0);
    return { data: { items: MODERATION_REPORTS.filter((item) => item.id > afterId), nextCursor: null } };
  }
  if (/^\/api\/ops\/moderation\/reports\/\d+\/actions$/.test(pathname)) {
    const action = options.body?.action;
    if (!['remove', 'eject', 'dismiss'].includes(action)) throw new Error('Moderation stub requires a decision action');
    return { data: {
      reportId: Number(pathname.split('/')[5]), action,
      status: action === 'dismiss' ? 'dismissed' : 'resolved', authorEjected: action === 'eject'
    } };
  }
  if (pathname.startsWith('/api/ops/alerts/rules')) {
    return { data: {
      rules: (options.scene === 'health' ? RULES_HEALTH : RULES).map((r) => Object.assign({
        severity: 'warning', category: 'ai_reliability',
        lastInsufficientReason: null, lastEvaluatedAt: ago(2 * MINUTE), lastFiredAt: null
      }, r)),
      /* The shape `pane-alerts.js:routingCard()` actually reads. The stub used
         to send `status`/`target`/`lastDeliveredAt`/`failureReason`, none of
         which the pane looks at, so "Where problems are sent" drew two
         nameless rows both reading "No destination has been set"
         (Stadiora/Aria#10821). A fixture describing a payload the route does
         not send is a picture of nothing.

         Teams delivering, email set up but refused, webhook set up and never
         used: all three branches `channelNote()` has for a configured
         destination. The third is the state configuring a channel produces
         before its first delivery, which is exactly what Stadiora/Aria#10811
         asks somebody to create, and the stub had no picture of it. */
      channels: [
        { channel: 'teams', label: 'Microsoft Teams', configured: true,
          lastDeliveryStatus: 'ok', lastFailureReason: null, consecutiveFailures: 0,
          lastAttemptAt: ago(5 * MINUTE), lastSuccessAt: ago(5 * MINUTE) },
        { channel: 'email', label: 'Email', configured: true,
          lastDeliveryStatus: 'failed', lastFailureReason: 'auth', consecutiveFailures: 3,
          lastAttemptAt: ago(2 * HOUR), lastSuccessAt: ago(2 * DAY) },
        { channel: 'webhook', label: 'Webhook', configured: true,
          lastDeliveryStatus: null, lastFailureReason: null, consecutiveFailures: 0,
          lastAttemptAt: null, lastSuccessAt: null }
      ]
    } };
  }
  if (pathname.startsWith('/api/ops/alerts/problems')) {
    const calm = options.scene === 'calm' || options.scene === 'health';
    return { data: { problems: [calm ? PROBLEM_CALM : PROBLEM] } };
  }
  if (/^\/api\/ops\/jobs\/[^/]+\/cancel$/.test(pathname)) {
    return { data: { jobId: pathname.split('/')[4], status: 'canceled' } };
  }
  if (/^\/api\/ops\/jobs\/[^/]+\/retry$/.test(pathname)) {
    return { data: {
      originalJobId: pathname.split('/')[4],
      jobId: '33333333-3333-4333-8333-333333333333',
      status: 'queued',
    } };
  }
  if (pathname.startsWith('/api/ops/jobs')) return { data: options.scene === 'health' ? JOBS_HEALTH : JOBS };
  if (pathname === '/api/ops/wearable-sync') return { data: WEARABLE_SYNC };
  if (/^\/api\/ops\/runs\/[^/]+\/reveal$/.test(pathname)) return { data: RUN_REVEAL };
  if (pathname === '/api/ops/runs') {
    const range = new URLSearchParams(search || '').get('range');
    if (range === '24h') return { data: options.scene === 'health' ? RUNS_HEALTH : RUNS_DAY };
    return { data: RUNS };
  }
  if (pathname.startsWith('/api/ops/usage')) {
    const range = new URLSearchParams(search || '').get('range');
    const populated = options.usage === 'ready';
    if (range === '7d') return { data: populated ? USAGE_WEEK_READY : USAGE_WEEK };
    return { data: populated ? USAGE_READY : USAGE };
  }
  if (pathname.startsWith('/api/ops/growth')) {
    return { data: options.growth ? growthAnswer(options.growth) : GROWTH };
  }
  if (pathname.startsWith('/api/ops/costs')) {
    const flag = new URLSearchParams(search || '').get('stub');
    return { data: flag === 'not_published' ? COSTS_NOT_PUBLISHED : COSTS };
  }
  if (pathname.startsWith('/api/ops/summary')) return { data: SUMMARY };
  if (pathname.startsWith('/api/ops/releases')) return { data: RELEASES };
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
    return { data: { items: REVIEW_QUEUE, partial: false, omissions: [] } };
  }
  if (pathname.startsWith('/api/ops/admins')) return { data: ADMINS };
  if (pathname === '/api/ops/settings/sessions') return { data: SESSION_SETTINGS };
  if (pathname.startsWith('/api/ops/sessions')) return { data: SESSIONS };
  if (pathname.startsWith('/api/ops/audit')) return { data: AUDIT };
  if (pathname === '/api/ops/settings/retention') return { data: RETENTION };
  if (pathname.startsWith('/api/ops/settings/cost-categories')) return { data: COST_CATEGORIES };
  if (pathname.startsWith('/api/ops/integrations')) return { data: INTEGRATIONS };
  if (pathname.startsWith('/api/ops/users/')) {
    const scene = USER_SCENES[String(options.scene || '').replace(/^users-/, '')] || {};
    if (pathname.startsWith('/api/ops/users/lookup')) return scene.lookup && scene.lookup.__status ? scene.lookup : { data: scene.lookup || USER_LOOKUP };
    if (pathname.endsWith('/reveal')) {
      const field = options.body?.field;
      return { data: { field, value: USER_REVEAL[field] ?? null, expiresAt: ahead(2 * MINUTE), recorded: true } };
    }
    if (pathname.endsWith('/guardian-links')) {
      return scene.guardianLinks && scene.guardianLinks.__status ? scene.guardianLinks : { data: scene.guardianLinks || GUARDIAN_LINKS };
    }
    return { data: scene.detail || USER_DETAIL };
  }
  /* The commissions router answers the bare payload, with no { data } wrapper. */
  const commissions = commissionsStub(pathname, search, options);
  if (commissions) return commissions;
  if (pathname === '/api/ops/schools') return SCHOOLS_LIST;
  const schoolMatch = /^\/api\/ops\/schools\/(\d+)$/.exec(pathname);
  if (schoolMatch) {
    const detail = schoolDetail(Number(schoolMatch[1]));
    return detail || { __status: 404, body: { error: { code: 'SCHOOL_NOT_FOUND' } } };
  }
  return { data: {} };
}

export {
  NOW, ago, ahead, MINUTE, HOUR, DAY, utcDay,
  ADMIN, SESSION, NARROW_BADGE, RULES, JOBS, SUMMARY, RELEASES, SCHOOL_ROWS, SCHOOLS_LIST, schoolDetail,
    ADMINS, SESSIONS, SESSION_SETTINGS, AUDIT, USER_LOOKUP, USER_DETAIL, GUARDIAN_LINKS, USER_LOOKUP_MANY, USER_LOOKUP_NONE, USER_DETAIL_PARTIAL, USER_REF, INTEGRATIONS, RETENTION, COST_CATEGORIES, COSTS, COSTS_NOT_PUBLISHED, PROBLEM, PROBLEM_CALM, RUNS, RUNS_DAY, RULES_HEALTH, JOBS_HEALTH, RUNS_HEALTH, REVIEW_QUEUE, USAGE, USAGE_WEEK, USAGE_READY, USAGE_WEEK_READY, GROWTH, growthAnswer, RUN_REVEAL, WEARABLE_SYNC, WEARABLE_SYNC_RECORDED, shiftWearableSync, REVIEW_ITEM, PROOF, MODERATION_REPORTS, HOSTILE_MODERATION_TEXT, stub
};
