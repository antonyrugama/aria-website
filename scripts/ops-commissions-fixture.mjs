/* One reading of the coach-commissions routes, in the shape app-backend's
   /api/ops/commissions router sends, for the Coach commissions pane's suite and
   for the browser guards that lay the pane out.

   The router answers the bare payload with no { data } wrapper. Every name,
   address and number here is fictional; every address is .invalid. The months
   follow the real clock, because the pane opens on the previous UTC month and a
   fixture pinned to one month would open on an empty page a month later. */

const pad = (n) => String(n).padStart(2, '0');
const key = (date) => `${date.getUTCFullYear()}-${pad(date.getUTCMonth() + 1)}`;
const addMonths = (k, n) => {
  const [y, m] = k.split('-').map(Number);
  return key(new Date(Date.UTC(y, m - 1 + n, 1)));
};

export const THIS_MONTH = key(new Date());
export const PERIOD = addMonths(THIS_MONTH, -1);
export const EARLIER = addMonths(THIS_MONTH, -2);
const day = (k, d, h = 9) => `${k}-${pad(d)}T${pad(h)}:00:00.000Z`;

const usd = (amountMinor) => ({ amountMinor, currency: 'USD' });
const eur = (amountMinor) => ({ amountMinor, currency: 'EUR' });

const accrual = (id, athlete, state, amountMinor, extra = {}) => ({
  id, version: 1, athleteRef: `user:${athlete}`, source: 'ios', attribution: 'active_link',
  periodStart: day(PERIOD, 1, 0), netMinor: Math.round(amountMinor / 0.15), amountMinor, currency: 'USD',
  state, rejection: null, reversal: null, coachRef: 'coach_501', ...extra,
});

/* Costa Sprint Collective (club, 15% of net): five to decide, one the operator
   already rejected, one cancelled by a store refund. Pacific Relay Club
   (club, fixed per athlete): decided and approved. Delta Sprint Lab (coach):
   decided and rejected. A decided group carries who decided it and when
   (decidedBy, decidedAt); an accrual carries the coach it was counted for
   (coachRef), null when a promo code decided the attribution. */
export const COSTA_ACCRUALS = [
  accrual(101, 4101, 'accrued', 180),
  accrual(102, 4102, 'accrued', 180),
  accrual(103, 4103, 'accrued', 135, { source: 'android' }),
  accrual(104, 4104, 'accrued', 180, { attribution: 'promo_redemption', coachRef: null }),
  accrual(105, 4105, 'accrued', 180),
  accrual(106, 4106, 'rejected', 180, {
    rejection: { reasonCategory: 'duplicate', note: 'Counted again under the March plan.', at: day(PERIOD, 12) },
  }),
  accrual(107, 4107, 'cancelled', 180, {
    version: 2,
    reversal: { at: day(PERIOD, 9), effect: 'cancelled', netsIn: null, storeEvent: { type: 'refund', at: day(PERIOD, 9) } },
  }),
];

export const GROUPS = [
  {
    payee: { type: 'organization', id: 12, displayName: 'Costa Sprint Collective' },
    agreement: { id: 311, version: 2, kind: 'percent_of_net', rateBps: 1500, amountMinor: null },
    count: 7, totals: [usd(855)], netted: [],
    decidedBy: null, decidedAt: null,
    states: { accrued: 5, rejected: 1, cancelled: 1 },
    ineligible: { under_18: 2, unknown_dob: 1 },
    accruals: COSTA_ACCRUALS,
  },
  {
    payee: { type: 'organization', id: 14, displayName: 'Pacific Relay Club' },
    agreement: { id: 312, version: 1, kind: 'fixed_per_eligible_period', rateBps: null, amountMinor: 200 },
    count: 2, totals: [usd(400)], netted: [],
    decidedBy: 'sam.whitlock@example.invalid', decidedAt: day(PERIOD, 11, 10),
    states: { approved: 2 },
    ineligible: {},
    accruals: [accrual(201, 4201, 'approved', 200), accrual(202, 4202, 'approved', 200)],
  },
  {
    payee: { type: 'user', id: 5, displayName: 'Delta Sprint Lab' },
    agreement: { id: 313, version: 1, kind: 'percent_of_net', rateBps: 2000, amountMinor: null },
    count: 1, totals: [usd(240)], netted: [],
    decidedBy: 'rhea.okafor@example.invalid', decidedAt: day(PERIOD, 14, 16),
    states: { rejected: 1 },
    ineligible: {},
    accruals: [accrual(301, 4301, 'rejected', 240, {
      rejection: { reasonCategory: 'attribution', note: 'Another coach held the link on the first.', at: day(PERIOD, 14) },
    })],
  },
];

export const PERIOD_VIEW = {
  mode: 'shadow',
  close: {
    period: PERIOD, accruedAt: day(addMonths(PERIOD, 1), 1), approvedAt: null, decideBy: day(addMonths(PERIOD, 1), 11),
    pendingCount: 5, totals: { pending: [usd(855)], approved: [usd(400)], netted: [] },
  },
  groups: GROUPS,
  skips: [],
};

export const AGREEMENTS = {
  mode: 'shadow',
  pilot: { creditFrom: null },
  agreements: [
    {
      id: 311, payee: { type: 'organization', id: 12, displayName: 'Costa Sprint Collective' },
      versions: [
        {
          v: 1, state: 'superseded', kind: 'percent_of_net', rateBps: 1200, amountMinor: null, currency: null, split: null,
          termsVersion: '2026-01', documentUrl: null, contentHash: 'a'.repeat(64), effectiveFrom: day(EARLIER, 1, 0),
          effectiveTo: null, publishedAt: day(EARLIER, 2), acceptance: { by: 'Marta Costa', at: day(EARLIER, 3), version: 1, firstPeriod: EARLIER },
        },
        {
          v: 2, state: 'active', kind: 'percent_of_net', rateBps: 1500, amountMinor: null, currency: null, split: null,
          termsVersion: '2026-01', documentUrl: null, contentHash: 'b'.repeat(64), effectiveFrom: day(PERIOD, 1, 0),
          effectiveTo: null, publishedAt: day(PERIOD, 2), acceptance: { by: 'Marta Costa', at: day(PERIOD, 4), version: 2, firstPeriod: PERIOD },
        },
      ],
    },
    {
      id: 312, payee: { type: 'organization', id: 14, displayName: 'Pacific Relay Club' },
      versions: [
        {
          v: 1, state: 'active', kind: 'fixed_per_eligible_period', rateBps: null, amountMinor: 200, currency: 'USD', split: null,
          termsVersion: '2026-01', documentUrl: null, contentHash: 'c'.repeat(64), effectiveFrom: day(PERIOD, 1, 0),
          effectiveTo: null, publishedAt: day(PERIOD, 2), acceptance: { by: 'Pia Reyes', at: day(PERIOD, 3), version: 1, firstPeriod: PERIOD },
        },
      ],
    },
    {
      id: 313, payee: { type: 'user', id: 5, displayName: 'Delta Sprint Lab' },
      versions: [
        {
          v: 1, state: 'offered', kind: 'percent_of_net', rateBps: 2000, amountMinor: null, currency: null, split: null,
          termsVersion: '2026-02', documentUrl: null, contentHash: 'd'.repeat(64), effectiveFrom: day(THIS_MONTH, 1, 0),
          effectiveTo: null, publishedAt: day(THIS_MONTH, 2), acceptance: null,
        },
      ],
    },
  ].map((a) => {
    const active = a.versions.find((v) => v.state === 'active') || null;
    const offer = a.versions.find((v) => v.state === 'offered') || null;
    return { ...a, agreement: active, offer, inForce: active, waiting: offer };
  }),
};

export const REVERSALS = {
  mode: 'shadow',
  reversals: [
    {
      accrualId: 107, athleteRef: 'user:4107', payee: GROUPS[0].payee, agreement: { id: 311, version: 2 },
      fromPeriod: PERIOD, at: day(PERIOD, 9), landedAt: day(PERIOD, 9, 11), stateWhenLanded: 'accrued',
      amountMinor: 180, currency: 'USD', effect: 'cancelled', netsIn: null, storeEvent: { type: 'refund', at: day(PERIOD, 9) },
    },
    {
      accrualId: 88, athleteRef: 'user:4088', payee: GROUPS[1].payee, agreement: { id: 312, version: 1 },
      fromPeriod: EARLIER, at: day(PERIOD, 6), landedAt: day(PERIOD, 6, 15), stateWhenLanded: 'settled',
      amountMinor: -200, currency: 'USD', effect: 'nets', netsIn: PERIOD, storeEvent: { type: 'revocation', at: day(PERIOD, 6) },
    },
  ],
  summary: { count: 2, cancelled: [usd(180)], nets: [usd(-200)] },
};

export const AUDIT = {
  events: [
    { id: 9, at: day(PERIOD, 14, 16), actor: 'rhea.okafor@example.invalid', actorRole: 'operator', verb: 'rejected',
      subject: { accrualId: 301, accrualVersion: 2, period: PERIOD }, reasonCategory: 'attribution', note: 'Another coach held the link on the first.' },
    { id: 8, at: day(PERIOD, 12, 10), actor: 'rhea.okafor@example.invalid', actorRole: 'operator', verb: 'rejected',
      subject: { accrualId: 106, accrualVersion: 2, period: PERIOD }, reasonCategory: 'duplicate', note: 'Counted again under the March plan.' },
    { id: 7, at: day(PERIOD, 11, 10), actor: 'sam.whitlock@example.invalid', actorRole: 'owner', verb: 'approved',
      subject: { accrualId: 201, accrualVersion: 2, period: PERIOD }, reasonCategory: null, note: null },
    { id: 6, at: day(PERIOD, 9, 11), actor: null, actorRole: 'system', verb: 'reversed',
      subject: { accrualId: 107, accrualVersion: 2, period: PERIOD }, reasonCategory: null, note: null },
    { id: 5, at: day(addMonths(PERIOD, 1), 1, 2), actor: null, actorRole: 'system', verb: 'accrued',
      subject: { accrualId: 101, accrualVersion: 1, period: PERIOD }, reasonCategory: null, note: null },
  ],
};

export const PREVIEW = {
  mode: 'shadow', period: PERIOD, athletes: 5, draft: [usd(1080)], accrued: [usd(855)], accruedVersion: 2, skipped: 0,
};

/* The router's own answer to a path, or undefined for a path it does not own.
   `options.scene` picks a state: 'empty' (nothing accrued), 'off' (flag off). */
export function commissionsStub(pathname, search = '', options = {}) {
  if (!pathname.startsWith('/api/ops/commissions')) return undefined;
  const scene = options.scene || '';
  if (scene === 'off') return { __status: 404, body: { error: { code: 'NOT_FOUND' } } };
  const rest = pathname.slice('/api/ops/commissions'.length);
  const query = new URLSearchParams(search || '');
  if (rest === '/agreements') return scene === 'empty' ? { ...AGREEMENTS, agreements: [] } : AGREEMENTS;
  if (/^\/agreements\/\d+\/preview$/.test(rest)) return PREVIEW;
  const periodMatch = /^\/periods\/(\d{4}-\d{2})$/.exec(rest);
  if (periodMatch) {
    if (scene === 'empty') return { ...PERIOD_VIEW, close: { ...PERIOD_VIEW.close, pendingCount: 0, totals: { pending: [], approved: [], netted: [] } }, groups: [] };
    return { ...PERIOD_VIEW, close: { ...PERIOD_VIEW.close, period: periodMatch[1] } };
  }
  if (rest === '/reversals') return scene === 'empty' ? { mode: 'shadow', reversals: [], summary: { count: 0, cancelled: [], nets: [] } } : REVERSALS;
  if (rest === '/audit') {
    const verb = query.get('verb');
    const q = (query.get('q') || '').toLowerCase();
    return { events: scene === 'empty' ? [] : AUDIT.events.filter((e) => (!verb || e.verb === verb) && (!q || (e.note || '').toLowerCase().includes(q))) };
  }
  return { __status: 404, body: { error: { code: 'NOT_FOUND' } } };
}

/* What the drawn pane prints that its loading, empty and failure cards do not. */
export const COMMISSIONS_PROOF = ['Costa Sprint Collective', 'AGR-0311-v2', 'Pacific Relay Club'];
