/* Coach commissions: the month's accruals to decide, the reversals that landed,
   the audit trail, and the agreements the commissions are paid under.

   One pane, four views, told apart by the querystring so every one of them is
   an address a person can send to a colleague:

     commissions.html                          Pending, the latest closed month
     commissions.html?period=2026-10           Pending, another month
     commissions.html?view=reversals           Reversals that landed in that month
     commissions.html?view=audit&verb=&actor=&q=   the audit trail, filtered
     commissions.html?view=agreements          every agreement
     commissions.html?view=agreements&agreement=12   one agreement, and its editor

   WHAT THIS PANE READS AND WRITES

   The routes are app-backend's /api/ops/commissions router (ADR 0060). They
   answer the bare payload with no { data } wrapper, and every payload says
   mode: 'shadow': nothing here credits a bill.

     GET  agreements                          every agreement, its versions, the pilot
     GET  agreements/:id/preview?kind&rateBps&amountMinor&currency
                                              what draft terms would have accrued
     POST agreements/:id/versions             publish a version (Owner)
     POST agreements                          create an agreement (Owner)
     GET  periods/:period                     one month's close, grouped by payee
     GET  periods/:period/export.csv          that month, as a file
     POST periods/:period/decisions           approve or reject accruals, atomically
     GET  reversals?period                    reversals that landed in the month
     GET  reversals.csv?period                the same, as a file
     GET  audit?verb&actor&q                  the newest 500 decisions
     GET  audit.csv?verb&actor&q              the same, as a file

   OPTIONAL FIELDS THE SERVER MAY NOT SEND YET

   A period group may carry decidedBy (the ops actor's address) and decidedAt
   (ISO, UTC), and an accrual may carry coachRef ('coach_<id>', null when a
   promo code decided the attribution). All three are read as optional: a
   decided row without them shows no approver line, and the drill-down has no
   Coach column until one row has a coachRef.

   MONEY IS READ, NEVER WORKED OUT

   Every amount, the suppression-free ineligible counts and whether a group can
   still be decided arrive from the server. This pane formats them and puts them
   in front of a person; it never converts or compares money, and a currency is
   never summed with another one: each is its own line. The one sum it writes is
   the accruals a click is about to send (the Approve and Reject bars), added per
   currency so the figure on screen is the figure in the request.

   A group's decidedBy and decidedAt are its latest individual decision, an
   approval or a rejection, and the payload does not say which. The pane calls
   it a "last decision" and does not borrow the group's overall state to name it.

   A DECISION IS NEVER OPTIMISTIC

   Approve and Reject are one atomic request that carries each accrual's id and
   the version the operator was looking at. Nothing on screen changes until the
   server has answered; a failure says that nothing changed. A 409 means someone
   else decided one of them first, so the page is read again.

   THE ERRORS CARRY NO WORDS

   The router answers { error: { code } } and nothing more. Every sentence on
   screen for a refusal is written here, keyed on the status or the code. */
(function (global) {
  'use strict';

  var S = global.OpsPaneShell;
  var session = global.OpsSession;
  var Jobs = global.OpsJobActions;
  var h = S.h;
  var icon = S.icon;

  var ROOT = '/api/ops/commissions';
  var AGREEMENTS = ROOT + '/agreements';
  var PERIODS = ROOT + '/periods';
  var REVERSALS = ROOT + '/reversals';
  var AUDIT = ROOT + '/audit';

  var VIEWS = ['pending', 'reversals', 'audit', 'agreements'];
  var MAX_BATCH = 500;
  var NOTE_MIN = 20;
  var NOTE_MAX = 2000;
  var SEARCH_DEBOUNCE_MS = 200;
  var PREVIEW_DEBOUNCE_MS = 250;
  var RECEIPT_MS = 4000;
  var RECEIPT_MS_CALM = 6000;
  var PERIOD_CHOICES = 12;
  var PREVIEW_ROWS = 5;

  var REASONS = [
    { id: 'not_eligible_at_start', ops: 'Athlete not eligible on period start', coach: 'Not eligible on the 1st' },
    { id: 'duplicate', ops: 'Duplicate accrual', coach: 'Counted twice' },
    { id: 'attribution', ops: 'Attribution wrong (another coach had the link)', coach: 'Another coach had the link' },
    { id: 'refund_pending', ops: 'Store refund pending', coach: 'Store refund pending' },
    { id: 'no_agreement', ops: 'Agreement not accepted for this period', coach: 'No accepted agreement for this month' },
    { id: 'other', ops: 'Other', coach: 'Not counted by Aria' }
  ];
  var INELIGIBLE = {
    athlete_unresolved: 'Athlete not resolved',
    sandbox: 'Sandbox purchase',
    unpaid_period: 'Free trial',
    offer_unknown: 'Offer type unknown',
    under_18: 'Under 18',
    unknown_dob: 'Age not confirmed',
    org_premium_covered: 'Covered by an organization plan',
    no_active_link: 'No coach link on the 1st'
  };
  var ATTRIBUTION = {
    active_link: 'Active coach link',
    promo_redemption: 'Promo code redeemed',
    oldest_active_link: 'Oldest active link',
    none: 'No coach link'
  };
  var SOURCES = { ios: 'App Store', android: 'Google Play' };
  var STORE_EVENTS = { refund: 'Store refund', revocation: 'Access revoked' };
  var LANDED = { accrued: 'Pending', approved: 'Approved', rejected: 'Rejected', settled: 'Settled', cancelled: 'Cancelled' };
  var VERBS = [['accrued', 'Accrued'], ['approved', 'Approved'], ['rejected', 'Rejected'], ['reversed', 'Reversed'], ['settled', 'Settled']];
  var VERB_TONE = { approved: 'up', rejected: 'down', reversed: 'warn', accrued: 'ghost', settled: 'info' };
  var VERSION_STATES = { offered: ['Offered', 'acc'], active: ['Active', 'up'], superseded: ['Superseded', 'ghost'], ended: ['Ended', 'ghost'] };
  var TABS = { pending: 'Pending', reversals: 'Reversals', audit: 'Audit trail', agreements: 'Agreements' };

  /* ------------------------------------------------------------------ helpers */

  function clear(node) { while (node.firstChild) node.removeChild(node.firstChild); }

  /* A table wide enough to need its own scroll, not the page's, and reachable
     from a keyboard so the columns past the edge are not a pointer's alone. */
  function scrollBox(label, table) {
    return h('div', { className: 'cm-scroll', tabindex: '0', role: 'region', 'aria-label': label }, [table]);
  }
  function text(tag, className, value) { return h(tag, { className: className, text: value }); }

  function plural(n, one, many) { return n + ' ' + (n === 1 ? one : many); }

  var exponents = {};
  function exponent(currency) {
    if (exponents[currency] !== undefined) return exponents[currency];
    var digits = 2;
    try {
      digits = new Intl.NumberFormat('en-US', { style: 'currency', currency: currency }).resolvedOptions().maximumFractionDigits;
    } catch (e) { digits = 2; }
    exponents[currency] = digits;
    return digits;
  }

  /* An amount in a currency's smallest unit, written the way the rest of the
     dashboard writes it: the code, then the number. The currency is always on
     screen, so two amounts in two currencies cannot be mistaken for one. */
  function amountOf(minor, currency) {
    var digits = exponent(currency);
    return new Intl.NumberFormat('en-US', { minimumFractionDigits: digits, maximumFractionDigits: digits })
      .format(Math.abs(minor) / Math.pow(10, digits));
  }
  function money(minor, currency) {
    return (minor < 0 ? '\u2212' : '') + currency + '\u00a0' + amountOf(minor, currency);
  }
  function moneyLine(totals) {
    return totals && totals.length ? totals.map(function (t) { return money(t.amountMinor, t.currency); }).join(' \u00b7 ') : 'None';
  }

  function percent(bps) { return (Math.round(bps) / 100) + '%'; }

  function pad(n, width) { var s = String(n); while (s.length < width) s = '0' + s; return s; }
  function agreementCode(id) { return 'AGR-' + pad(id, 4); }
  function agreementRef(id, version) { return agreementCode(id) + '-v' + version; }
  function payeeRef(payee) { return (payee.type === 'organization' ? 'org' : 'user') + '_' + payee.id; }
  function payeeName(payee) { return payee.displayName || (payee.type === 'organization' ? 'Club ' : 'Coach ') + payee.id; }
  function athleteName(ref) {
    var m = /^user:(\d+)$/.exec(ref || '');
    return m ? 'ath_' + m[1] : 'Unresolved';
  }

  function periodOf(date) { return date.getUTCFullYear() + '-' + pad(date.getUTCMonth() + 1, 2); }
  function periodAdd(key, months) {
    var parts = key.split('-');
    return periodOf(new Date(Date.UTC(Number(parts[0]), Number(parts[1]) - 1 + months, 1)));
  }
  function validPeriod(key) { return /^\d{4}-(0[1-9]|1[0-2])$/.test(key || ''); }
  var MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  function monthName(key) {
    if (!validPeriod(key)) return key || '';
    var parts = key.split('-');
    return MONTHS[Number(parts[1]) - 1] + ' ' + parts[0];
  }
  function monthOnly(key) { return validPeriod(key) ? MONTHS[Number(key.split('-')[1]) - 1] : key; }
  function monthOfIso(iso) { return iso ? monthName(String(iso).slice(0, 7)) : ''; }

  function shortDate(iso) {
    if (!iso) return '';
    var d = new Date(iso);
    if (isNaN(d.getTime())) return '';
    return new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' }).format(d);
  }
  /* UTC on purpose and always said so: an audit entry that moves with the
     reader's time zone is not a record. */
  function stamp(iso) {
    var d = new Date(iso);
    if (isNaN(d.getTime())) return '';
    return d.getUTCFullYear() + '-' + pad(d.getUTCMonth() + 1, 2) + '-' + pad(d.getUTCDate(), 2) + ' ' +
      pad(d.getUTCHours(), 2) + ':' + pad(d.getUTCMinutes(), 2) + ' UTC';
  }

  function codeOf(err) { return err && err.code ? String(err.code) : ''; }
  function statusOf(err) { return err && typeof err.status === 'number' ? err.status : 0; }

  function adminName() {
    var admin = session.state && session.state.admin;
    return admin ? (admin.displayName || admin.email || 'You') : 'You';
  }
  function adminLine() {
    var role = session.role();
    return adminName() + (role ? ' \u00b7 ' + role.charAt(0).toUpperCase() + role.slice(1) : '');
  }
  function canDecide() { return session.hasRole(['owner', 'operator']); }
  function canPublish() { return session.hasRole(['owner']); }

  function reducedMotion() {
    return !!(global.matchMedia && global.matchMedia('(prefers-reduced-motion: reduce)').matches);
  }

  function button(label, className, onClick, attrs) {
    var attributes = { className: 'btn ' + (className || ''), type: 'button' };
    Object.keys(attrs || {}).forEach(function (k) { attributes[k] = attrs[k]; });
    var node = h('button', attributes);
    if (label) node.appendChild(document.createTextNode(label));
    if (onClick) node.addEventListener('click', onClick);
    return node;
  }
  function iconButton(name, label, className, onClick) {
    var node = h('button', { className: 'btn ' + className, type: 'button', 'aria-label': label });
    node.appendChild(icon(name));
    if (onClick) node.addEventListener('click', onClick);
    return node;
  }
  function withIcon(node, name) { node.insertBefore(icon(name), node.firstChild); return node; }

  /* ---------------------------------------------------------------- dialogs */

  /* The shell's own panel and focus trap, so a dialog here behaves exactly like
     the job-action dialogs: the page behind it is inert, Escape closes it, Tab
     stays inside it, focus goes back to what opened it. */
  var dialogSeq = 0;
  function openDialog(spec) {
    if (!Jobs || !Jobs.openModal) throw new Error('pane-commissions.js needs OpsJobActions');
    var titleId = 'commissionsDialogTitle' + (++dialogSeq);
    var card = h('div', { className: 'modal-card cm-dialog' });
    card.appendChild(h('div', { className: 'card-head' }, [h('h2', { className: 'card-title', id: titleId, text: spec.title })]));
    var body = h('div', { className: 'cm-dialog-body' });
    spec.body.forEach(function (n) { body.appendChild(n); });
    var alert = h('p', { className: 'form-alert cm-dialog-alert', role: 'alert' });
    body.appendChild(alert);
    card.appendChild(body);
    var cancel = button(spec.cancelLabel || 'Cancel', '', null);
    var go = button(spec.goLabel, spec.danger ? 'btn-danger' : 'btn-primary', null);
    card.appendChild(h('div', { className: 'cm-dialog-acts' }, [cancel, go]));
    var node = h('div', { className: 'modal', role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': titleId, tabindex: '-1' }, [card]);

    var busy = false;
    var modal = Jobs.openModal(node, function () { return spec.focus ? spec.focus() : cancel; }, function () { return !busy; });
    cancel.addEventListener('click', function () { if (!busy) { modal.close(); if (spec.onCancel) spec.onCancel(); } });

    var api = {
      modal: modal, go: go, cancel: cancel,
      alert: function (message) {
        clear(alert);
        if (message) { alert.appendChild(icon('warn')); alert.appendChild(h('span', { text: message })); }
      },
      busy: function (on, label) {
        busy = on;
        cancel.disabled = on;
        go.disabled = on;
        go.textContent = on ? label : spec.goLabel;
        go.classList.toggle('cm-busy', on);
      }
    };
    go.addEventListener('click', function () { if (!go.disabled) spec.onGo(api); });
    return api;
  }

  /* Cached so a redraw does not rebuild a node a person is typing into. */
  function labelled(label, control, id) {
    control.setAttribute('id', id);
    return h('div', { className: 'cm-fld' }, [h('label', { for: id, text: label }), control]);
  }
  function selectOf(items, value, id) {
    var sel = h('select', { id: id });
    items.forEach(function (item) {
      var option = h('option', { value: item[0], text: item[1] });
      if (item[0] === value) option.selected = true;
      sel.appendChild(option);
    });
    sel.value = value;
    return h('span', { className: 'sel' }, [sel, icon('chev')]);
  }

  /* ------------------------------------------------------------------ state */

  var st = {
    view: 'pending',
    period: null,
    agreementId: null,
    verb: '',
    actor: '',
    q: '',
    periodData: null,
    periodKey: null,
    reversals: null,
    reversalsFailed: false,
    audit: null,
    actors: {},
    agreements: null,
    pilot: null,
    selected: {},
    open: {},
    showAll: {},
    accSel: {},
    focusRow: null,
    busy: null,
    notice: null,
    receipt: null,
    dirty: false,
    stale: false,
    periodReq: 0,
    seq: 0
  };

  function defaultPeriod() { return periodAdd(periodOf(new Date()), -1); }

  function periodChoices() {
    var newest = defaultPeriod();
    var out = [];
    for (var i = 0; i < PERIOD_CHOICES; i++) out.push(periodAdd(newest, -i));
    if (st.period && out.indexOf(st.period) === -1) out.push(st.period);
    return out;
  }

  function readUrl() {
    var q = new URLSearchParams(global.location.search);
    var view = q.get('view');
    st.view = VIEWS.indexOf(view) === -1 ? 'pending' : view;
    st.period = validPeriod(q.get('period')) ? q.get('period') : defaultPeriod();
    var agreement = q.get('agreement');
    st.agreementId = st.view === 'agreements' && /^[1-9]\d*$/.test(agreement || '') ? Number(agreement) : null;
    var verb = q.get('verb');
    st.verb = VERBS.some(function (v) { return v[0] === verb; }) ? verb : '';
    st.actor = (q.get('actor') || '').slice(0, 320);
    st.q = (q.get('q') || '').slice(0, 200);
  }

  function writeUrl(replace) {
    var q = new URLSearchParams(global.location.search);
    ['view', 'period', 'agreement', 'verb', 'actor', 'q'].forEach(function (k) { q.delete(k); });
    if (st.view !== 'pending') q.set('view', st.view);
    if ((st.view === 'pending' || st.view === 'reversals') && st.period !== defaultPeriod()) q.set('period', st.period);
    if (st.view === 'agreements' && st.agreementId) q.set('agreement', String(st.agreementId));
    if (st.view === 'audit') {
      if (st.verb) q.set('verb', st.verb);
      if (st.actor) q.set('actor', st.actor);
      if (st.q) q.set('q', st.q);
    }
    var search = q.toString();
    var url = global.location.pathname + (search ? '?' + search : '');
    global.history[replace ? 'replaceState' : 'pushState'](null, '', url);
  }

  /* ----------------------------------------------------------- the pane body */

  S.definePane('commissions', function (content, pane) {
    var region = S.region(content);
    var view = null;
    var bulkHost = h('div', { className: 'cm-bulk-host' });
    content.appendChild(bulkHost);
    var receiptTimer = null;
    var receiptPaused = false;
    var searchTimer = null;
    var previewTimer = null;
    var editor = null;

    /* -------------------------------------------------------------- data */

    function groupKey(g) { return g.agreement.id + ':' + g.agreement.version; }
    function pendingOf(g) { return g.accruals.filter(function (a) { return a.state === 'accrued'; }); }
    function liveCount(g) { return g.count - (g.states.rejected || 0) - (g.states.cancelled || 0); }
    function isPending(g) { return (g.states.accrued || 0) > 0; }
    function decidedKind(g) {
      if ((g.states.settled || 0) > 0) return 'settled';
      if ((g.states.approved || 0) > 0) return 'approved';
      if ((g.states.rejected || 0) > 0) return 'rejected';
      return 'cancelled';
    }
    /* A group the server made only to carry a refund against an earlier month:
       no accruals of its own, nothing to approve, reject or cancel. */
    function isNetting(g) { return !g.count && !g.accruals.length && g.netted.length > 0; }
    function sumOf(values) { return values.reduce(function (a, b) { return a + b; }, 0); }
    function notCounted(g) { return sumOf(Object.keys(g.ineligible || {}).map(function (k) { return g.ineligible[k]; })); }

    function versionOf(agreementId, version) {
      var all = st.agreements || [];
      for (var i = 0; i < all.length; i++) {
        if (all[i].id !== agreementId) continue;
        for (var j = 0; j < all[i].versions.length; j++) if (all[i].versions[j].v === version) return all[i].versions[j];
      }
      return null;
    }

    function termsText(kind, rateBps, amountMinor, currency) {
      if (kind === 'percent_of_net') return percent(rateBps) + ' of net';
      return money(amountMinor, currency || 'USD') + ' per eligible athlete';
    }
    function groupTerms(g) {
      var v = versionOf(g.agreement.id, g.agreement.version);
      var currency = (v && v.currency) || (g.totals[0] && g.totals[0].currency) || 'USD';
      return termsText(g.agreement.kind, g.agreement.rateBps, g.agreement.amountMinor, currency);
    }

    function loadAgreements() {
      return session.call(AGREEMENTS).then(function (payload) {
        st.agreements = payload.agreements || [];
        st.pilot = payload.pilot || null;
        return st.agreements;
      });
    }

    /* Reads one month. Only the newest read started may write the shared month
       state: an older answer arriving late resolves false and touches nothing,
       so a stale month can never sit under the period control. */
    function loadPeriod(period) {
      var token = ++st.periodReq;
      return Promise.all([
        session.call(PERIODS + '/' + period),
        session.call(REVERSALS, { query: { period: period } }).then(function (r) { return { ok: r }; }, function () { return { ok: null }; })
      ]).then(function (pair) {
        if (token !== st.periodReq) return false;
        st.periodData = pair[0] || {};
        if (!Array.isArray(st.periodData.groups)) st.periodData.groups = [];
        if (!Array.isArray(st.periodData.skips)) st.periodData.skips = [];
        if (!st.periodData.close) st.periodData.close = { period: period, accruedAt: null, approvedAt: null, decideBy: null, pendingCount: 0, totals: { pending: [], approved: [], netted: [] } };
        st.periodKey = period;
        st.reversals = pair[1].ok;
        if (st.reversals) {
          if (!Array.isArray(st.reversals.reversals)) st.reversals.reversals = [];
          if (!st.reversals.summary) st.reversals.summary = { count: 0, cancelled: 0, nets: [] };
        }
        st.reversalsFailed = pair[1].ok === null;
        st.stale = false;
        syncBadge();
        return true;
      });
    }

    function loadAudit() {
      return session.call(AUDIT, { query: { verb: st.verb, actor: st.actor, q: st.q } }).then(function (payload) {
        st.audit = payload.events || [];
        st.audit.forEach(function (e) { if (e.actor) st.actors[String(e.actor).toLowerCase()] = e.actor; });
      });
    }

    function pendingGroups() { return st.periodData ? st.periodData.groups.filter(isPending) : []; }

    function syncBadge() {
      var n = st.periodData && st.periodKey === defaultPeriod() ? pendingGroups().length : 0;
      S.setBadge('commissions', n ? { label: String(n), tone: 'warn', description: plural(n, 'group', 'groups') + ' to decide' } : null);
    }

    /* ------------------------------------------------------- navigation */

    function leave(next) {
      if (!st.dirty) { next(); return; }
      var dialog = openDialog({
        title: 'Leave without publishing?',
        body: [h('p', { className: 'cm-lede', text: 'Your changes to these terms are not published. If you leave, they are lost.' })],
        cancelLabel: 'Stay',
        goLabel: 'Leave',
        onGo: function () { st.dirty = false; dialog.modal.close(); next(); }
      });
    }

    function go(patch, replace) {
      leave(function () {
        Object.keys(patch).forEach(function (k) { st[k] = patch[k]; });
        if (patch.view && patch.view !== 'agreements') st.agreementId = null;
        st.selected = {}; st.accSel = {}; st.open = {}; st.showAll = {}; st.notice = null;
        writeUrl(replace);
        show();
      });
    }

    function resetSelection() { st.selected = {}; st.accSel = {}; st.open = {}; st.showAll = {}; st.notice = null; }

    /* Back and forward while the editor holds unpublished terms: put the
       editor's address back, ask, and only follow the person if they leave. */
    global.addEventListener('popstate', function () {
      var target = global.location.pathname + global.location.search;
      if (st.dirty) {
        writeUrl(true);
        leave(function () { global.history.replaceState(null, '', target); readUrl(); resetSelection(); show(); });
        return;
      }
      readUrl();
      resetSelection();
      show();
    });
    global.addEventListener('beforeunload', function (event) {
      if (!st.dirty) return;
      event.preventDefault();
      event.returnValue = '';
    });

    /* ------------------------------------------------------------ filters */

    function tabs() {
      var counts = {};
      if (st.periodData) counts.pending = pendingGroups().length;
      if (st.reversals) counts.reversals = st.reversals.summary.count;
      var list = h('div', { className: 'seg cm-tabs', role: 'tablist', 'aria-label': 'Commissions' });
      VIEWS.forEach(function (v) {
        var on = v === st.view;
        var tab = h('button', { type: 'button', role: 'tab', 'aria-selected': on ? 'true' : 'false', id: 'commissionsTab-' + v, 'data-fk': 'tab-' + v });
        if (on) tab.className = 'on';
        tab.appendChild(document.createTextNode(TABS[v]));
        if (counts[v] !== undefined) tab.appendChild(h('span', { className: 'n', text: String(counts[v]) }));
        tab.addEventListener('click', function () { if (v !== st.view || st.agreementId) go({ view: v, agreementId: null }); });
        tab.addEventListener('keydown', function (e) {
          var i = VIEWS.indexOf(v);
          var to = e.key === 'ArrowRight' ? VIEWS[(i + 1) % VIEWS.length] : e.key === 'ArrowLeft' ? VIEWS[(i + VIEWS.length - 1) % VIEWS.length] : null;
          if (!to) return;
          e.preventDefault();
          go({ view: to, agreementId: null });
          var next = document.getElementById('commissionsTab-' + to);
          if (next) next.focus();
        });
        list.appendChild(tab);
      });
      return list;
    }

    function actorItems() {
      var actors = Object.keys(st.actors).map(function (k) { return [st.actors[k], st.actors[k]]; });
      if (st.actor && !actors.some(function (a) { return a[0].toLowerCase() === st.actor.toLowerCase(); })) actors.push([st.actor, st.actor]);
      return [['', 'Anyone']].concat(actors);
    }

    /* The people in the Who list are learned from the audit read, which lands
       after the filters were drawn. Update the options in place: rebuilding the
       filter bar would replace the search box under someone who is typing. */
    function syncActorOptions() {
      var select = global.document.getElementById('commissionsActor');
      if (!select) return;
      clear(select);
      actorItems().forEach(function (item) { select.appendChild(h('option', { value: item[0], text: item[1] })); });
      select.value = st.actor;
    }

    function drawFilters() {
      var nodes = [];
      if (st.view === 'pending' || st.view === 'reversals') {
        var sel = selectOf(periodChoices().map(function (p) { return [p, monthName(p)]; }), st.period, 'commissionsPeriod');
        sel.querySelector('select').setAttribute('aria-label', 'Period');
        sel.querySelector('select').addEventListener('change', function (e) { go({ period: e.target.value }); });
        nodes.push(text('span', 'filter-label', 'Period'), sel,
          text('span', 'muted cm-fl-note', 'Pilot: approving records a decision. Nothing is credited yet.'));
      } else if (st.view === 'audit') {
        var input = h('input', { type: 'search', placeholder: 'Note, who or accrual id', 'aria-label': 'Search the audit trail', value: st.q, maxlength: '200' });
        input.addEventListener('input', function () {
          global.clearTimeout(searchTimer);
          searchTimer = global.setTimeout(function () { st.q = input.value.trim(); writeUrl(true); loadAuditView(); }, SEARCH_DEBOUNCE_MS);
        });
        nodes.push(h('span', { className: 'cm-search' }, [icon('search'), input]));
        var verbSel = selectOf([['', 'All actions']].concat(VERBS), st.verb, 'commissionsVerb');
        verbSel.querySelector('select').setAttribute('aria-label', 'Action');
        verbSel.querySelector('select').addEventListener('change', function (e) { st.verb = e.target.value; writeUrl(true); loadAuditView(); });
        var whoSel = selectOf(actorItems(), st.actor, 'commissionsActor');
        whoSel.querySelector('select').setAttribute('aria-label', 'Who');
        whoSel.querySelector('select').addEventListener('change', function (e) { st.actor = e.target.value; writeUrl(true); loadAuditView(); });
        nodes.push(verbSel, whoSel);
      } else {
        nodes.push(text('span', 'muted cm-fl-note', 'Operators can read agreements. Only the Owner publishes a version.'));
      }
      nodes.push(h('span', { className: 'cm-fl-end' }, [tabs()]));
      S.paneFilters(nodes);
    }

    /* ------------------------------------------------------------ download */

    /* `read` starts the file's request: each CSV names its own route where it is
       asked for, so the route check can see every path this pane reads. */
    function download(read, filename, done) {
      read().then(function (blob) {
        var url = global.URL.createObjectURL(blob);
        var link = h('a', { href: url, download: filename });
        document.body.appendChild(link);
        link.click();
        link.remove();
        global.setTimeout(function () { global.URL.revokeObjectURL(url); }, 1000);
        done(null);
      }, function () { done(true); });
    }

    function csvButton(label, read, filename) {
      var node = withIcon(button(label, '', null), 'dl');
      var note = h('span', { className: 'cm-csv-note', role: 'status' });
      node.addEventListener('click', function () {
        node.disabled = true;
        note.textContent = '';
        download(read, filename, function (failed) {
          node.disabled = false;
          note.textContent = failed ? 'Couldn\u2019t download. Try again.' : '';
        });
      });
      return h('span', { className: 'cm-csv' }, [node, note]);
    }

    /* ----------------------------------------------------- the decide calls */

    function showError(message) {
      st.receipt = { error: message };
      renderBulk();
    }

    /* One atomic request. Success reads the month again and says what was
       logged; failure changes nothing and says so. */
    function decide(verdict, accruals, extra) {
      var body = { verdict: verdict, accruals: accruals.map(function (a) { return { id: a.id, expectedVersion: a.version }; }) };
      if (extra) { body.reasonCategory = extra.reasonCategory; body.note = extra.note; }
      return session.call(PERIODS + '/' + st.period + '/decisions', { method: 'POST', body: body });
    }

    /* Decisions are locked while a month is being read again and after a read
       failed, so a list that is known to be old can never feed a new decision. */
    function actionsLocked() { return !!st.busy || st.stale; }

    function redrawPending() { if (st.view === 'pending' && st.periodData) drawPending(); }

    /* Reads the month again, holding every decision button until it answers.
       A failed read leaves the pane stale with a way to retry; it never claims
       the list is current. Resolves true when the list is current. */
    function refreshList() {
      st.busy = { kind: 'refresh' };
      st.notice = null;
      redrawPending();
      return loadPeriod(st.period).then(function (applied) {
        if (applied === false) return false;
        st.notice = null;
        return true;
      }, function () {
        st.stale = true;
        st.notice = { text: 'Couldn\u2019t refresh the list. Decisions are paused until it loads.', retry: function () { refreshList().then(redrawPending); } };
        return false;
      }).then(function (ok) {
        st.busy = null;
        return ok;
      });
    }

    function afterDecision(summary) {
      st.selected = {}; st.accSel = {};
      if (!st.busy) st.busy = { kind: 'refresh' };
      return refreshList().then(function (ok) {
        st.receipt = { title: summary, line: ok ? 'Logged as ' + adminName() + ' \u00b7 ' + stamp(new Date().toISOString()) : 'Logged as ' + adminName() + '. Reload to see the latest.' };
        redrawPending();
        startReceiptTimer();
      });
    }

    /* Resolves to the sentence for the receipt bar. A conflict reads the month
       again first and only says "up to date" when that read succeeded. */
    function failedDecision(err, verbed) {
      var s = statusOf(err);
      var c = codeOf(err);
      if (s === 409 || c === 'accrual_not_found') {
        return refreshList().then(function (ok) {
          return 'Someone decided some of these first. Nothing was ' + verbed + '. ' + (ok ? 'The list is up to date. Try again.' : 'Couldn\u2019t refresh the list. Reload it first.');
        });
      }
      st.busy = null;
      if (s === 403) return Promise.resolve('Your role can\u2019t decide commissions. Nothing was ' + verbed + '.');
      if (c === 'reject_reason_required') return Promise.resolve('Give a reason and a note of at least ' + NOTE_MIN + ' characters.');
      return Promise.resolve('Couldn\u2019t ' + (verbed === 'approved' ? 'approve' : 'reject') + '. Nothing was ' + verbed + '. Try again.');
    }

    function approveGroups(groups, label) {
      var accruals = [];
      groups.forEach(function (g) { accruals = accruals.concat(pendingOf(g)); });
      if (!accruals.length || actionsLocked()) return;
      if (accruals.length > MAX_BATCH) {
        showError('That is ' + accruals.length + ' accruals and one decision takes ' + MAX_BATCH + '. Approve fewer groups at once.');
        return;
      }
      st.busy = { kind: 'approve', keys: groups.map(groupKey) };
      st.receipt = null;
      drawPending();
      decide('approve', accruals).then(function () {
        return afterDecision(label || plural(groups.length, 'group', 'groups') + ' approved \u00b7 awaiting settlement');
      }, function (err) {
        failedDecision(err, 'approved').then(function (message) {
          showError(message);
          redrawPending();
        });
      });
    }

    /* ------------------------------------------------------- reject dialog */

    /* The list was rebuilt, so the opener the modal saved is detached. Put focus on the fresh Reject trigger of the same group, or on the error bar when that group is gone or locked. */
    function focusAfterConflict(key) {
      var node = key && content.querySelector('[data-fk="' + key + '"]');
      if (!node || node.disabled) node = bulkHost.querySelector('.cm-receipt');
      if (node && node.focus) node.focus();
    }

    function openReject(spec) {
      /* spec: { payee, agreement, accruals: [{id,version,amountMinor,currency}], ofTotal, focusKey } */
      if (actionsLocked()) return;
      var first = REASONS[0];
      var reasonSel = selectOf(REASONS.map(function (r) { return [r.id, r.ops]; }), first.id, 'commissionsRejectReason');
      var sees = h('div', { className: 'cm-sees' }, [icon('eye'), h('span')]);
      function drawSees() {
        var id = reasonSel.querySelector('select').value;
        var reason = REASONS.filter(function (r) { return r.id === id; })[0];
        var span = sees.querySelector('span');
        clear(span);
        span.appendChild(document.createTextNode('The payee sees '));
        span.appendChild(h('b', { text: '\u201c' + reason.coach + '\u201d' }));
        span.appendChild(document.createTextNode('. Never your note.'));
      }
      reasonSel.querySelector('select').addEventListener('change', drawSees);
      drawSees();
      var note = h('textarea', { className: 'cm-ta', id: 'commissionsRejectNote', maxlength: String(NOTE_MAX), rows: '4', 'aria-describedby': 'commissionsRejectHint' });
      var hint = h('div', { className: 'cm-count', id: 'commissionsRejectHint' }, [h('span', { text: 'At least ' + NOTE_MIN + ' characters' }), h('b', { text: '0' })]);
      note.addEventListener('input', function () {
        var n = note.value.trim().length;
        hint.querySelector('b').textContent = n >= NOTE_MIN ? n + ' \u2713' : String(n);
        hint.classList.toggle('ok', n >= NOTE_MIN);
      });
      var n = spec.accruals.length;
      var sums = {};
      spec.accruals.forEach(function (a) { sums[a.currency] = (sums[a.currency] || 0) + a.amountMinor; });
      var amount = Object.keys(sums).map(function (c) { return money(sums[c], c); }).join(' \u00b7 ');
      var partial = spec.ofTotal > n;
      var title = partial ? 'Reject ' + n + ' of ' + spec.payee + '\u2019s accruals?' : 'Reject ' + spec.payee + '\u2019s ' + plural(n, 'accrual', 'accruals') + '?';
      var lede = (partial ? n + ' of ' + spec.ofTotal + ' selected \u00b7 ' : '') + amount + ' \u00b7 ' + spec.agreement + ' \u00b7 ' + monthName(st.period) + '.' +
        (partial ? ' The other ' + (spec.ofTotal - n) + ' stay pending.' : '');
      var body = [
        h('p', { className: 'cm-lede', text: lede }),
        h('div', { className: 'cm-fld' }, [h('label', { for: 'commissionsRejectReason', text: 'Reason' }), reasonSel, sees]),
        h('div', { className: 'cm-fld' }, [h('label', { for: 'commissionsRejectNote', text: 'What you found' }), note, hint]),
        h('div', { className: 'cm-recap' }, [
          h('div', {}, [text('span', '', 'Logged as'), text('b', '', adminLine())]),
          h('div', {}, [text('span', '', 'Can it change?'), text('b', '', 'No. A later correction is a new entry.')])
        ])
      ];
      var dialog = openDialog({
        title: title, body: body, cancelLabel: 'Cancel',
        goLabel: 'Reject ' + plural(n, 'accrual', 'accruals'), danger: true,
        focus: function () { return reasonSel.querySelector('select'); },
        onGo: function (api) {
          if (actionsLocked()) return;
          var trimmed = note.value.trim();
          if (trimmed.length < NOTE_MIN) {
            api.alert('Write at least ' + NOTE_MIN + ' characters about what you found.');
            note.setAttribute('aria-invalid', 'true');
            note.focus();
            return;
          }
          note.removeAttribute('aria-invalid');
          api.alert('');
          api.busy(true, 'Rejecting\u2026');
          decide('reject', spec.accruals, { reasonCategory: reasonSel.querySelector('select').value, note: trimmed }).then(function () {
            dialog.modal.close();
            afterDecision(plural(n, 'accrual', 'accruals') + ' rejected');
          }, function (err) {
            api.busy(false);
            var s = statusOf(err);
            /* A conflict means the accrual versions this dialog holds are old: Reject stays off, and once the list is read again the dialog closes so a new one is built from the fresh versions. */
            if (s === 409) api.go.disabled = true;
            api.alert(s === 409 ? 'Someone decided some of these first. Nothing changed. Close this and try again.'
              : s === 403 ? 'Your role can\u2019t decide commissions. Nothing changed.' : 'Couldn\u2019t reject. Nothing changed.');
            if (s === 409) {
              refreshList().then(function (ok) {
                if (ok) {
                  dialog.modal.close();
                  showError('Someone decided some of these first. Nothing was rejected. The list is up to date. Open Reject again from it.');
                }
                redrawPending();
                if (ok) focusAfterConflict(spec.focusKey);
                if (!ok) api.alert('Someone decided some of these first. Couldn\u2019t refresh the list. Close this and reload it.');
              });
            }
          });
        }
      });
    }

    function rejectGroup(g) {
      var pend = pendingOf(g);
      openReject({ payee: payeeName(g.payee), agreement: agreementRef(g.agreement.id, g.agreement.version), accruals: pend, ofTotal: pend.length, focusKey: 'reject-' + groupKey(g) });
    }

    function rejectSelected() {
      var keys = Object.keys(st.accSel).filter(function (k) { return Object.keys(st.accSel[k]).length; });
      if (!keys.length) return;
      var g = st.periodData.groups.filter(function (x) { return groupKey(x) === keys[0]; })[0];
      if (!g) return;
      var picked = pendingOf(g).filter(function (a) { return st.accSel[keys[0]][a.id]; });
      if (!picked.length) return;
      openReject({
        payee: payeeName(g.payee), agreement: agreementRef(g.agreement.id, g.agreement.version),
        accruals: picked, ofTotal: pendingOf(g).length, focusKey: 'reject-' + keys[0]
      });
    }

    /* ------------------------------------------------------- pending view */

    function checkbox(on, label, fk, onToggle, mixed) {
      var node = h('button', {
        type: 'button', role: 'checkbox', className: 'cm-box' + (on ? ' on' : '') + (mixed ? ' part' : ''),
        'aria-checked': mixed ? 'mixed' : on ? 'true' : 'false', 'aria-label': label, 'data-fk': fk
      });
      if (mixed) node.appendChild(h('b'));
      else if (on) node.appendChild(icon('check'));
      node.addEventListener('click', function (e) { e.stopPropagation(); onToggle(); });
      return node;
    }

    function amountLines(totals) {
      return h('div', { className: 'cm-amts' }, totals.map(function (t) { return h('div', { text: money(t.amountMinor, t.currency) }); }));
    }

    function selectedGroups() {
      return pendingGroups().filter(function (g) { return st.selected[groupKey(g)]; });
    }
    function accSelCount() {
      var n = 0;
      Object.keys(st.accSel).forEach(function (k) { n += Object.keys(st.accSel[k]).length; });
      return n;
    }

    /* What an Approve click will send: the accrued rows of each group, summed
       per currency. A group's server totals also carry approved rows and
       refund netting, so they are not what the request approves. */
    function pendingTotals(groups) {
      var m = {}; var order = [];
      groups.forEach(function (g) {
        pendingOf(g).forEach(function (a) {
          if (m[a.currency] === undefined) { m[a.currency] = 0; order.push(a.currency); }
          m[a.currency] += a.amountMinor;
        });
      });
      return order.map(function (c) { return { amountMinor: m[c], currency: c }; });
    }

    function drawHero(data) {
      var close = data.close;
      var groups = data.groups.filter(function (g) { return !isNetting(g); });
      var pend = pendingGroups();
      var sel = selectedGroups();
      var selKeys = {};
      sel.forEach(function (g) { selKeys[groupKey(g)] = true; });
      var decided = groups.filter(function (g) { return !isPending(g); });
      var approved = decided.filter(function (g) { var k = decidedKind(g); return k === 'approved' || k === 'settled'; }).length;
      var rejected = decided.filter(function (g) { return decidedKind(g) === 'rejected'; }).length;
      var toDecide = pend.length - sel.length;
      var accruals = sumOf(groups.map(function (g) { return g.count; }));

      var title = monthName(close.period) + ' close: ' + (pend.length ? plural(pend.length, 'group', 'groups') + ' to decide' : 'every group decided');
      var subParts = [];
      subParts.push(close.accruedAt ? 'Accrued ' + shortDate(close.accruedAt) : 'Not accrued yet');
      subParts.push(plural(accruals, 'accrual', 'accruals') + ' across ' + plural(groups.length, 'group', 'groups'));
      if (close.decideBy) subParts.push('Decide by ' + shortDate(close.decideBy));

      var sums = h('div', { className: 'cm-sums' }, (close.totals.pending || []).map(function (t) {
        return h('div', { className: 'cm-sum' }, [
          text('div', 'k', 'Pending ' + t.currency),
          h('div', { className: 'v' }, [text('small', '', t.currency), h('span', { text: amountOf(t.amountMinor, t.currency) })])
        ]);
      }));

      var ordered = pend.concat(decided);
      var track = h('div', { className: 'cm-track', role: 'img', 'aria-label': decided.length + ' of ' + groups.length + ' groups decided' },
        ordered.map(function (g) {
          var k = isPending(g) ? (selKeys[groupKey(g)] ? 'sel' : '') : decidedKind(g) === 'rejected' ? 'no' : decidedKind(g) === 'cancelled' ? '' : 'ok';
          var seg = h('i', { className: k, 'data-ref': groupKey(g), title: payeeName(g.payee) + ' \u00b7 ' + g.count });
          seg.style.flex = String(Math.max(1, g.count));
          return seg;
        }));

      function legend(cls, label, n) {
        return h('span', {}, [h('i', { className: 'cm-sw ' + cls }), document.createTextNode(label + ' '), text('b', '', String(n))]);
      }
      var legendNodes = [legend('ok', 'Approved', approved), legend('no', 'Rejected', rejected)];
      if (sel.length) legendNodes.push(legend('sel', 'Selected', sel.length));
      legendNodes.push(legend('', 'To decide', toDecide));
      var of = h('span', { className: 'cm-of' }, [text('b', '', String(decided.length)), document.createTextNode('\u00a0of ' + groups.length + ' decided')]);
      legendNodes.push(of);

      return h('section', { className: 'hero cm-close', 'aria-label': monthOnly(close.period) + ' close' }, [
        h('div', {}, [text('h2', 'cm-close-title', title), text('div', 'cm-close-sub', subParts.join(' \u00b7 '))]),
        sums,
        h('div', { className: 'cm-cbar' }, [track, h('div', { className: 'cm-legend' }, legendNodes)])
      ]);
    }

    function groupRow(g, tbody) {
      var key = groupKey(g);
      var pend = isPending(g);
      var open = !!st.open[key];
      var decider = canDecide();
      var busyThis = st.busy && st.busy.kind === 'approve' && st.busy.keys.indexOf(key) !== -1;
      var rejectedN = g.states.rejected || 0;
      var sub = [rejectedN ? rejectedN + ' rejected' : '', notCounted(g) + ' not counted'].filter(Boolean).join(' \u00b7 ');
      var tr = h('tr', { className: (st.selected[key] ? 'cm-selected ' : '') + (open ? 'cm-open-row' : ''), 'data-key': key, tabindex: '-1' });
      var ck = h('td', { className: 'cm-ck' });
      if (pend && decider) {
        ck.appendChild(checkbox(!!st.selected[key], 'Select ' + payeeName(g.payee), 'sel-' + key, function () {
          if (st.selected[key]) delete st.selected[key]; else st.selected[key] = true;
          drawPending();
        }));
      }
      tr.appendChild(ck);

      var chev = h('button', { type: 'button', className: 'cm-chev', 'aria-expanded': open ? 'true' : 'false', 'aria-label': (open ? 'Hide' : 'Show') + ' accruals for ' + payeeName(g.payee), 'data-fk': 'open-' + key }, [icon('chev')]);
      chev.addEventListener('click', function () { toggleOpen(key); });
      var ids = h('div', { className: 'cm-ids' }, [
        document.createTextNode(payeeRef(g.payee) + ' \u00b7 '),
        h('a', { href: 'commissions.html?view=agreements&agreement=' + g.agreement.id, className: 'cm-agr', text: agreementRef(g.agreement.id, g.agreement.version) })
      ]);
      tr.appendChild(h('td', {}, [h('div', { className: 'cm-payee' }, [text('span', '', payeeName(g.payee)), chev]), ids]));
      tr.appendChild(h('td', { text: groupTerms(g) }));
      tr.appendChild(h('td', { className: 'r' }, [text('div', 'cm-cnt', String(liveCount(g))), text('div', 't-sub', sub)]));

      var credit = h('td', { className: 'r' }, [amountLines(g.totals)]);
      if (g.netted.length) {
        var nets = {}; var order = [];
        g.netted.forEach(function (n) { if (nets[n.currency] === undefined) { nets[n.currency] = 0; order.push(n.currency); } nets[n.currency] += n.amountMinor; });
        credit.appendChild(text('div', 't-sub', 'after ' + order.map(function (c) { return money(Math.abs(nets[c]), c); }).join(' \u00b7 ') + ' refund'));
      }
      tr.appendChild(credit);

      var acts = h('div', { className: 'cm-acts' });
      if (pend && decider) {
        var over = pendingOf(g).length > MAX_BATCH;
        var approve = withIcon(button(busyThis ? 'Approving\u2026' : 'Approve', 'btn-sm cm-ok' + (busyThis ? ' cm-busy' : ''), function () { approveGroups([g]); },
          { 'data-fk': 'approve-' + key, 'aria-label': 'Approve ' + payeeName(g.payee) }), 'check');
        if (over || actionsLocked()) approve.disabled = true;
        if (over) approve.setAttribute('title', 'More than ' + MAX_BATCH + ' accruals. Decide them in the drill-down, up to ' + MAX_BATCH + ' at a time.');
        var reject = button('Reject\u2026', 'btn-sm cm-no', function () { rejectGroup(g); }, { 'data-fk': 'reject-' + key, 'aria-label': 'Reject ' + payeeName(g.payee) });
        if (actionsLocked()) reject.disabled = true;
        acts.appendChild(approve);
        acts.appendChild(reject);
      }
      tr.appendChild(h('td', {}, [acts]));
      tr.addEventListener('focus', function () { st.focusRow = key; });
      tbody.appendChild(tr);
      if (open) tbody.appendChild(drillRow(g));
    }

    function toggleOpen(key) {
      if (st.open[key]) delete st.open[key]; else st.open[key] = true;
      drawPending();
    }

    /* The selection lives in one group at a time. The bar, the reject dialog and
       the request are all per group, so ticking in another group starts a new
       selection rather than leaving rows the bar would not count. */
    function accSelFor(key) {
      Object.keys(st.accSel).forEach(function (k) { if (k !== key) delete st.accSel[k]; });
      st.accSel[key] = st.accSel[key] || {};
      return st.accSel[key];
    }

    function accrualRow(g, a, coachCol) {
      var key = groupKey(g);
      var cls = a.state === 'rejected' || a.state === 'cancelled' ? 'cm-dim-row' : '';
      var tr = h('tr', { className: cls });
      var ck = h('td', { className: 'cm-ck' });
      var pend = a.state === 'accrued' && canDecide();
      var on = !!(st.accSel[key] && st.accSel[key][a.id]);
      if (pend) {
        ck.appendChild(checkbox(on, 'Select ' + athleteName(a.athleteRef) + ', accrual ' + a.id, 'acc-' + a.id, function () {
          var set = accSelFor(key);
          if (on) delete set[a.id]; else set[a.id] = true;
          drawPending();
        }));
      }
      tr.appendChild(ck);
      tr.appendChild(h('td', { className: 'mono', text: athleteName(a.athleteRef) }));
      tr.appendChild(h('td', { text: SOURCES[a.source] || a.source }));

      var because = h('td');
      if (a.state === 'rejected') {
        var reason = REASONS.filter(function (r) { return r.id === (a.rejection && a.rejection.reasonCategory); })[0];
        because.appendChild(text('span', 'pill down', 'Rejected'));
        because.appendChild(text('span', 'cm-why', ' ' + (reason ? reason.ops : '') + (a.rejection && a.rejection.at ? ' \u00b7 ' + shortDate(a.rejection.at) : '')));
      } else if (a.state === 'cancelled') {
        because.appendChild(text('span', 'pill warn', 'Cancelled'));
        because.appendChild(text('span', 'cm-why', ' ' + (a.reversal && a.reversal.storeEvent ? (STORE_EVENTS[a.reversal.storeEvent.type] || 'Store event') + ' \u00b7 ' + shortDate(a.reversal.storeEvent.at) : 'Reversed')));
      } else if (a.state === 'approved' || a.state === 'settled') {
        because.appendChild(text('span', 'pill up', a.state === 'approved' ? 'Approved' : 'Settled'));
        because.appendChild(text('span', 'cm-why', ' ' + (ATTRIBUTION[a.attribution] || '')));
      } else {
        because.appendChild(document.createTextNode(ATTRIBUTION[a.attribution] || 'Counted'));
      }
      tr.appendChild(because);
      if (coachCol) tr.appendChild(h('td', { className: 'mono', text: a.coachRef || '\u2014' }));
      tr.appendChild(h('td', { className: 'r mono', text: money(a.netMinor, a.currency) }));
      tr.appendChild(h('td', { className: 'r mono' + (a.state === 'rejected' || a.state === 'cancelled' ? ' cm-struck' : ''), text: money(a.amountMinor, a.currency) }));
      var end = h('td', { className: 'r' });
      if (pend) {
        var rowReject = button('Reject\u2026', 'cm-linkbtn quiet', function () {
          openReject({ payee: payeeName(g.payee), agreement: agreementRef(g.agreement.id, g.agreement.version), accruals: [a], ofTotal: pendingOf(g).length, focusKey: 'reject-row-' + key + ':' + a.id });
        }, { 'aria-label': 'Reject ' + athleteName(a.athleteRef) + ', accrual ' + a.id, 'data-fk': 'reject-row-' + key + ':' + a.id });
        if (actionsLocked()) rowReject.disabled = true;
        end.appendChild(rowReject);
      }
      tr.appendChild(end);
      return tr;
    }

    function drillRow(g) {
      var key = groupKey(g);
      var tr = h('tr', { className: 'cm-drill', 'data-drill': key });
      var cell = h('td', { colspan: '6' });
      var inner = h('div', { className: 'cm-drill-in' });
      var order = { rejected: 0, accrued: 1, approved: 2, settled: 3, cancelled: 4 };
      var rows = g.accruals.slice().sort(function (a, b) { return order[a.state] - order[b.state] || a.id - b.id; });
      var all = !!st.showAll[key];
      var shown = all ? rows : rows.filter(function (a) { return a.state === 'rejected'; }).concat(rows.filter(function (a) { return a.state !== 'rejected'; }).slice(0, PREVIEW_ROWS));

      var pend = pendingOf(g);
      var picked = pend.filter(function (a) { return st.accSel[key] && st.accSel[key][a.id]; });
      var head = h('th', { className: 'cm-ck' });
      if (pend.length && canDecide()) {
        head.appendChild(checkbox(picked.length === pend.length, 'Select all ' + pend.length + ' pending accruals', 'accall-' + key, function () {
          var set = accSelFor(key);
          Object.keys(set).forEach(function (id) { delete set[id]; });
          if (picked.length !== pend.length) pend.forEach(function (a) { set[a.id] = true; });
          drawPending();
        }, picked.length > 0 && picked.length < pend.length));
      }
      var coachCol = rows.some(function (a) { return !!a.coachRef; });
      var heads = [head, text('th', '', 'Athlete'), text('th', '', 'Store'), text('th', '', 'Counted because')];
      if (coachCol) heads.push(text('th', '', 'Coach'));
      heads.push(text('th', 'r', 'Net'), text('th', 'r', 'Accrual'), h('th'));
      var thead = h('thead', {}, [h('tr', {}, heads)]);
      var tbody = h('tbody');
      shown.forEach(function (a) { tbody.appendChild(accrualRow(g, a, coachCol)); });
      g.netted.forEach(function (n) {
        tbody.appendChild(h('tr', { className: 'cm-net' }, [
          h('td', { className: 'cm-ck' }),
          h('td', { className: 'mono', text: 'accrual ' + n.accrualId }),
          h('td', { text: n.storeEvent ? STORE_EVENTS[n.storeEvent.type] || 'Store event' : 'Store event' }),
          h('td', { text: 'Refund on a settled ' + monthOnly(n.fromPeriod) + ' accrual \u00b7 nets here' }),
          coachCol ? h('td') : null,
          h('td'),
          h('td', { className: 'r mono', text: money(n.amountMinor, n.currency) }),
          h('td')
        ]));
      });
      inner.appendChild(scrollBox('Accruals in this group', h('table', { className: 'tbl' }, [thead, tbody])));

      var foot = h('div', { className: 'cm-drill-foot' });
      if (picked.length) {
        var footReject = button('Reject ' + picked.length + ' selected\u2026', 'btn-sm cm-no', rejectSelected);
        if (actionsLocked()) footReject.disabled = true;
        foot.appendChild(footReject);
        foot.appendChild(button('Clear', 'cm-linkbtn', function () { st.accSel[key] = {}; drawPending(); }));
      }
      if (rows.length > shown.length || all && rows.length > PREVIEW_ROWS) {
        foot.appendChild(button(all ? 'Show fewer' : 'Show all ' + rows.length, 'cm-linkbtn', function () {
          st.showAll[key] = !all; drawPending();
        }, { 'data-fk': 'showall-' + key }));
      }
      var reasons = Object.keys(g.ineligible || {}).filter(function (k) { return g.ineligible[k]; });
      if (reasons.length) {
        foot.appendChild(text('span', 'cm-why-r', notCounted(g) + ' not counted: ' + reasons.map(function (k) { return (INELIGIBLE[k] || k) + ': ' + g.ineligible[k]; }).join(' \u00b7 ') + '. Counts only, no names.'));
      }
      inner.appendChild(foot);
      cell.appendChild(inner);
      tr.appendChild(cell);
      return tr;
    }

    function queueCard(data) {
      var pend = pendingGroups();
      var table = h('table', { className: 'tbl cm-q' });
      var selectable = canDecide() && pend.length > 0;
      var all = selectable && pend.every(function (g) { return st.selected[groupKey(g)]; });
      var some = selectable && !all && pend.some(function (g) { return st.selected[groupKey(g)]; });
      var head = h('th', { className: 'cm-ck' });
      if (selectable) {
        head.appendChild(checkbox(all, 'Select all ' + pend.length + ' groups', 'selall', function () {
          if (all) st.selected = {}; else pend.forEach(function (g) { st.selected[groupKey(g)] = true; });
          drawPending();
        }, some));
      }
      table.appendChild(h('thead', {}, [h('tr', {}, [head, text('th', '', 'Payee \u00b7 agreement'), text('th', '', 'Terms'), text('th', 'r', 'Counted'), text('th', 'r', 'To credit'), h('th')])]));
      var tbody = h('tbody');
      pend.forEach(function (g) { groupRow(g, tbody); });
      table.appendChild(tbody);
      return h('div', { className: 'card' }, [h('div', { className: 'card-body cm-tight' }, [scrollBox('Groups waiting for a decision', table)])]);
    }

    function decidedCard(data) {
      var rows = data.groups.filter(function (g) { return !isPending(g); });
      var card = h('div', { className: 'card', id: 'commissionsDecided' });
      if (!rows.length) {
        card.appendChild(h('div', { className: 'card-body' }, [text('p', 'muted', 'Nothing decided yet this month.')]));
        return card;
      }
      rows.forEach(function (g) {
        if (isNetting(g)) {
          var months = [];
          g.netted.forEach(function (n) { var m = monthOnly(n.fromPeriod); if (months.indexOf(m) === -1) months.push(m); });
          card.appendChild(h('div', { className: 'cm-dec' }, [
            h('div', {}, [text('div', 'cm-payee sm', payeeName(g.payee)), text('div', 'cm-ids', agreementRef(g.agreement.id, g.agreement.version))]),
            h('div', { className: 'mono' }, [amountLines(g.totals)]),
            h('div', { className: 'cm-dec-st' }, [text('span', 'pill acc', 'Refund nets here'), text('div', 'cm-why-r2', 'Refund on ' + months.join(', ') + ' ' + (months.length > 1 ? 'accruals' : 'accrual'))])
          ]));
          return;
        }
        var kind = decidedKind(g);
        var pill = kind === 'rejected' ? text('span', 'pill down', 'Rejected')
          : kind === 'cancelled' ? text('span', 'pill warn', 'Cancelled')
          : text('span', 'pill up', kind === 'settled' ? 'Settled' : 'Approved \u00b7 awaiting settlement');
        var why = [];
        if (kind === 'rejected') {
          var r = g.accruals.filter(function (a) { return a.rejection; })[0];
          var reason = r && REASONS.filter(function (x) { return x.id === r.rejection.reasonCategory; })[0];
          if (reason) why.push(reason.ops);
          if (r && r.rejection.at && !g.decidedAt) why.push(shortDate(r.rejection.at));
        }
        if (kind === 'approved' && (g.states.rejected || 0)) why.push((g.states.rejected) + ' rejected');
        if (g.decidedBy) why.push('Last decision by ' + g.decidedBy);
        if (g.decidedAt && shortDate(g.decidedAt)) why.push(shortDate(g.decidedAt));
        card.appendChild(h('div', { className: 'cm-dec' }, [
          h('div', {}, [text('div', 'cm-payee sm', payeeName(g.payee)), text('div', 'cm-ids', agreementRef(g.agreement.id, g.agreement.version))]),
          h('div', { className: 'mono' }, [amountLines(g.totals)]),
          h('div', { className: 'cm-dec-st' }, [pill, why.length ? text('div', 'cm-why-r2', why.join(' \u00b7 ')) : null])
        ]));
      });
      return card;
    }

    function afterCard() {
      var body = h('div', { className: 'card-body cm-prose' }, [
        h('p', {}, [document.createTextNode('Aria billing credits approved groups to the payee\u2019s Aria plan bill. This page stops at '), text('b', '', 'approved, awaiting settlement'), document.createTextNode('.')]),
        text('p', 'muted', 'During the pilot nothing is credited. Payees hear from Aria before credits start.')
      ]);
      return h('div', { className: 'card' }, [body, h('div', { className: 'card-foot' }, [icon('lock'), document.createTextNode('Approvals and rejections are logged with your name.')])]);
    }

    function pendingView(data) {
      var wrap = h('div', { className: 'stack' });
      if (st.notice) wrap.appendChild(noticeNode());
      if (!data.groups.length) {
        wrap.appendChild(h('div', { className: 'card' }, [S.stateBlock('coin', 'Nothing accrued for ' + monthName(data.close.period), [
          'Accruals appear here once the month has closed and its paid periods have been counted.'
        ])]));
        return wrap;
      }
      wrap.appendChild(drawHero(data));
      var toDecide = S.band('To decide', 'Each group is one payee on one agreement version.', [
        csvButton('Download ' + monthOnly(data.close.period) + ' CSV', function () {
          return session.call(PERIODS + '/' + st.period + '/export.csv', { responseType: 'blob' });
        }, 'commission-accruals-' + st.period + '.csv')
      ]);
      if (pendingGroups().length) toDecide.appendChild(queueCard(data));
      else toDecide.appendChild(h('div', { className: 'card' }, [S.stateBlock('check', 'Nothing left to decide', ['Every group for ' + monthName(data.close.period) + ' has a decision.'])]));
      wrap.appendChild(toDecide);

      var decidedBand = S.band('Decided', 'Decisions are final. A correction is a new entry.');
      decidedBand.appendChild(decidedCard(data));
      var afterBand = S.band('After approval');
      afterBand.appendChild(afterCard());
      wrap.appendChild(h('section', { className: 'grid g-main' }, [decidedBand, afterBand]));
      return wrap;
    }

    function noticeNode() {
      var n = st.notice;
      var node = h('div', { className: 'note cm-notice', role: 'alert' }, [icon('warn'), h('span', { text: n.text })]);
      if (n.retry) node.appendChild(button('Try again', 'btn-sm', n.retry));
      return node;
    }

    /* ------------------------------------------------------- bulk / receipt */

    function startReceiptTimer() {
      global.clearTimeout(receiptTimer);
      if (!st.receipt || st.receipt.error) return;
      receiptTimer = global.setTimeout(function () {
        if (receiptPaused) return;
        st.receipt = null;
        renderBulk();
      }, reducedMotion() ? RECEIPT_MS_CALM : RECEIPT_MS);
    }

    function renderBulk() {
      clear(bulkHost);
      bulkHost.classList.remove('cm-up');
      if (st.view !== 'pending' || !st.periodData) return;
      var r = st.receipt;
      if (r) {
        var bar = h('div', { className: 'cm-bulk cm-receipt', role: r.error ? 'alert' : 'status' });
        if (r.error) bar.setAttribute('tabindex', '-1');
        if (r.error) {
          bar.appendChild(h('div', {}, [text('div', 't', r.error)]));
          bar.appendChild(h('div', { className: 'cm-bulk-acts' }, [iconButton('x', 'Dismiss', 'btn-ghost btn-icon cm-rc-x', function () { st.receipt = null; renderBulk(); })]));
        } else {
          bar.appendChild(h('div', {}, [text('div', 't', r.title), text('div', 's', r.line)]));
          bar.appendChild(h('div', { className: 'cm-bulk-acts' }, [
            text('span', 'muted cm-bulk-note', 'A correction is a new entry in the audit trail.'),
            iconButton('x', 'Dismiss', 'btn-ghost btn-icon cm-rc-x', function () { st.receipt = null; renderBulk(); })
          ]));
          bar.addEventListener('mouseenter', function () { receiptPaused = true; });
          bar.addEventListener('mouseleave', function () { receiptPaused = false; startReceiptTimer(); });
          bar.addEventListener('focusin', function () { receiptPaused = true; });
          bar.addEventListener('focusout', function () { receiptPaused = false; startReceiptTimer(); });
        }
        bulkHost.appendChild(bar);
        return;
      }
      var gKey = Object.keys(st.accSel).filter(function (k) { return Object.keys(st.accSel[k]).length; })[0];
      var g = gKey && st.periodData.groups.filter(function (x) { return groupKey(x) === gKey; })[0];
      var rows = g ? pendingOf(g).filter(function (a) { return st.accSel[gKey][a.id]; }) : [];
      var accN = rows.length;
      if (accN) {
        var sums = {};
        rows.forEach(function (a) { sums[a.currency] = (sums[a.currency] || 0) + a.amountMinor; });
        bulkHost.appendChild(h('div', { className: 'cm-bulk', role: 'region', 'aria-label': 'Selection' }, [
          h('div', {}, [text('div', 't', plural(accN, 'accrual', 'accruals') + ' selected \u00b7 ' + payeeName(g.payee)),
            text('div', 's', Object.keys(sums).map(function (c) { return money(sums[c], c); }).join(' \u00b7 '))]),
          h('div', { className: 'cm-bulk-acts' }, [
            button('Clear', 'btn-ghost', function () { st.accSel = {}; drawPending(); }),
            button('Reject ' + accN + ' selected\u2026', 'cm-no cm-big', rejectSelected, actionsLocked() ? { 'data-fk': 'bulk-reject', disabled: 'disabled' } : { 'data-fk': 'bulk-reject' })
          ])
        ]));
        return;
      }
      var sel = selectedGroups();
      if (!sel.length) return;
      var count = sumOf(sel.map(function (x) { return pendingOf(x).length; }));
      var busy = st.busy && st.busy.kind === 'approve';
      var over = count > MAX_BATCH;
      var approve = withIcon(button(busy ? 'Approving\u2026' : 'Approve ' + plural(sel.length, 'group', 'groups'), 'btn-primary cm-big' + (busy ? ' cm-busy' : ''), function () { approveGroups(sel); }, { 'data-fk': 'bulk-approve' }), 'check');
      if (busy || over || actionsLocked()) approve.disabled = true;
      bulkHost.appendChild(h('div', { className: 'cm-bulk', role: 'region', 'aria-label': 'Selection' }, [
        h('div', {}, [text('div', 't', plural(sel.length, 'group', 'groups') + ' selected \u00b7 ' + plural(count, 'accrual', 'accruals')),
          text('div', 's', moneyLine(pendingTotals(sel)))]),
        over ? text('span', 'muted cm-bulk-note', 'One decision takes ' + MAX_BATCH + ' accruals. Clear a group.') : null,
        h('div', { className: 'cm-bulk-acts' }, [
          button('Clear', 'btn-ghost', function () { st.selected = {}; drawPending(); }, busy ? { disabled: 'disabled' } : {}),
          approve
        ])
      ]));
    }

    /* ----------------------------------------------------------- draw/show */

    var lastFocus = null;
    function rememberFocus() {
      var a = document.activeElement;
      lastFocus = a && a.getAttribute ? (a.getAttribute('data-fk') || (a.getAttribute('data-key') ? 'row:' + a.getAttribute('data-key') : null)) : null;
    }
    function restoreFocus() {
      if (!lastFocus) return;
      var node = lastFocus.indexOf('row:') === 0
        ? content.querySelector('[data-key="' + lastFocus.slice(4) + '"]')
        : content.querySelector('[data-fk="' + lastFocus + '"]');
      lastFocus = null;
      if (node && !node.disabled) node.focus();
    }

    function drawPending() {
      rememberFocus();
      view = pendingView(st.periodData);
      region.show(view);
      drawFilters();
      renderBulk();
      restoreFocus();
    }

    function setLoading() {
      if (view) view.classList.add('cm-loading');
      else region.loading([{ type: 'block', height: 120 }, { type: 'block', height: 280 }]);
    }

    function sectionFailed(label, retry) {
      view = null;
      var box = h('div', { className: 'card' }, [S.stateBlock('warn', label, ['Nothing here is a zero. The figures are unread, not absent.'])]);
      box.querySelector('.state-block').appendChild(h('div', { className: 'row mt-sm' }, [button('Try again', 'btn-primary', retry)]));
      region.degraded(box);
    }

    function showPending() {
      var period = st.period;
      if (st.periodData && st.periodKey === period && !st.stale) { drawPending(); return; }
      var seq = ++st.seq;
      var stale = st.periodData;
      setLoading();
      loadAgreements().catch(function () { return null; }).then(function () { return seq === st.seq ? loadPeriod(period) : false; }).then(function (applied) {
        if (seq !== st.seq || applied === false) return;
        st.notice = null;
        drawPending();
      }, function (err) {
        if (seq !== st.seq) return;
        if (stale) {
          st.period = st.periodKey;
          writeUrl(true);
          st.notice = { text: 'Couldn\u2019t load ' + monthOnly(period) + '. Try again.', retry: function () { st.notice = null; st.period = period; writeUrl(true); showPending(); } };
          drawPending();
          return;
        }
        if (statusOf(err) === 404 && codeOf(err) === 'NOT_FOUND') {
          region.empty(h('div', { className: 'card' }, [S.stateBlock('lock', 'Coach commissions isn\u2019t switched on', ['Nothing is accruing in this environment yet.'])]));
          return;
        }
        drawFilters();
        sectionFailed('Couldn\u2019t load ' + monthOnly(period) + '.', showPending);
      });
    }

    /* -------------------------------------------------------- reversals view */

    function showReversals() {
      var period = st.period;
      if (st.periodData && st.periodKey === period && st.reversals) { drawReversals(); return; }
      var seq = ++st.seq;
      setLoading();
      loadPeriod(period).then(function (applied) {
        if (seq !== st.seq || applied === false) return;
        if (st.reversalsFailed) { drawFilters(); sectionFailed('Couldn\u2019t load reversals.', showReversals); return; }
        drawReversals();
      }, function () {
        if (seq !== st.seq) return;
        drawFilters();
        sectionFailed('Couldn\u2019t load reversals.', showReversals);
      });
    }

    function drawReversals() {
      var data = st.reversals;
      var wrap = h('div', { className: 'stack' });
      var csv = csvButton('Download reversals CSV', function () {
        return session.call(REVERSALS + '.csv', { query: { period: st.period }, responseType: 'blob' });
      }, 'commission-reversals-' + st.period + '.csv');
      var bandNode = S.band('Reversals', 'Store refunds and chargebacks on accruals from earlier periods', [csv]);
      if (!data.reversals.length) {
        bandNode.appendChild(h('div', { className: 'card' }, [S.stateBlock('check', 'No reversals landed in ' + monthName(st.period), ['Nothing to review here.'])]));
        wrap.appendChild(bandNode);
      } else {
        function strip(label, totals) {
          return h('div', {}, [text('div', 'k', label), h('div', { className: 'v' }, totals.length ? totals.map(function (t) { return text('span', '', money(t.amountMinor, t.currency)); }) : [text('span', 'muted', 'None')])]);
        }
        bandNode.appendChild(h('div', { className: 'cm-strip' }, [strip('Nets against ' + monthOnly(st.period), data.summary.nets), strip('Cancelled before approval', data.summary.cancelled)]));
        var tbody = h('tbody');
        data.reversals.forEach(function (r) {
          tbody.appendChild(h('tr', {}, [
            h('td', { className: 'mono', text: athleteName(r.athleteRef) }),
            h('td', {}, [text('div', 't-main', payeeName(r.payee)), text('div', 'cm-ids', agreementRef(r.agreement.id, r.agreement.version))]),
            h('td', { text: monthName(r.fromPeriod) }),
            h('td', { text: r.storeEvent ? (STORE_EVENTS[r.storeEvent.type] || 'Store event') + ' \u00b7 ' + shortDate(r.storeEvent.at) : 'Store event' }),
            h('td', { text: LANDED[r.stateWhenLanded] || r.stateWhenLanded }),
            h('td', { className: 'r mono', text: money(r.amountMinor, r.currency) }),
            h('td', {}, [r.effect === 'cancelled' ? text('span', 'muted', 'Accrual cancelled') : document.createTextNode('Nets against ' + monthName(r.netsIn || st.period))])
          ]));
        });
        var table = h('table', { className: 'tbl' }, [
          h('thead', {}, [h('tr', {}, [text('th', '', 'Athlete'), text('th', '', 'Payee \u00b7 agreement'), text('th', '', 'Period'), text('th', '', 'Store event'), text('th', '', 'State when it landed'), text('th', 'r', 'Amount'), text('th', '', 'Effect')])]),
          tbody
        ]);
        bandNode.appendChild(h('div', { className: 'card' }, [
          h('div', { className: 'card-body cm-tight' }, [scrollBox('Reversals', table)]),
          h('div', { className: 'card-foot' }, [icon('info'), document.createTextNode('A refund before settlement cancels the accrual. After settlement it nets against the payee\u2019s next period, in the same currency. Nothing to approve here.')])
        ]));
        wrap.appendChild(bandNode);
      }
      view = wrap;
      region.show(view);
      drawFilters();
      renderBulk();
    }

    /* ------------------------------------------------------------ audit view */

    function showAudit() {
      drawFilters();
      loadAuditView(true);
    }

    function loadAuditView(first) {
      var seq = ++st.seq;
      if (first || !view) setLoading(); else view.classList.add('cm-loading');
      loadAudit().then(function () {
        if (seq !== st.seq) return;
        syncActorOptions();
        drawAudit();
      }, function () {
        if (seq !== st.seq) return;
        sectionFailed('Couldn\u2019t load the audit trail.', function () { loadAuditView(true); });
      });
    }

    function drawAudit() {
      var events = st.audit;
      var filtered = !!(st.verb || st.actor || st.q);
      var csv = csvButton('Download audit CSV', function () {
        return session.call(AUDIT + '.csv', { query: { verb: st.verb, actor: st.actor, q: st.q }, responseType: 'blob' });
      }, 'commission-audit.csv');
      var lock = h('span', { className: 'cm-lock' }, [icon('lock'), document.createTextNode('Entries can\u2019t be edited or deleted')]);
      var bandNode = S.band('Audit trail', 'Every period, newest first \u00b7 append-only', [lock, csv]);
      var card = h('div', { className: 'card cm-audit' });
      if (!events.length) {
        var empty = S.stateBlock('search', filtered ? 'No entries match.' : 'Nothing logged yet.', filtered ? [] : ['Decisions and accruals appear here as they happen.']);
        if (filtered) {
          empty.appendChild(h('div', { className: 'row mt-sm' }, [button('Clear filters', '', function () { st.verb = ''; st.actor = ''; st.q = ''; writeUrl(true); showAudit(); })]));
        }
        card.appendChild(empty);
      } else {
        events.forEach(function (e) {
          var who = e.actor ? e.actor : 'System';
          var role = e.actor ? (e.actorRole ? e.actorRole.charAt(0).toUpperCase() + e.actorRole.slice(1) : '') : 'Automatic';
          var what = 'accrual ' + e.subject.accrualId + ' \u00b7 v' + e.subject.accrualVersion + ' \u00b7 ' + monthName(e.subject.period);
          var reason = REASONS.filter(function (r) { return r.id === e.reasonCategory; })[0];
          var why = [];
          if (reason) why.push(reason.ops + (e.note ? ': \u201c' + e.note + '\u201d' : ''));
          else if (e.note) why.push('\u201c' + e.note + '\u201d');
          card.appendChild(h('div', { className: 'cm-ent' }, [
            text('div', 'cm-ts', stamp(e.at)),
            h('div', { className: 'cm-who' }, [text('b', '', who), text('span', '', role)]),
            h('div', {}, [text('span', 'pill ' + (VERB_TONE[e.verb] || 'ghost'), e.verb.charAt(0).toUpperCase() + e.verb.slice(1))]),
            h('div', {}, [text('div', 'cm-what', what), why.length ? text('div', 'cm-rsn', why[0]) : null])
          ]));
        });
        if (events.length >= 500) card.appendChild(h('div', { className: 'card-foot' }, [icon('info'), document.createTextNode('Showing the newest 500. Narrow the filters to see older entries.')]));
      }
      bandNode.appendChild(card);
      view = h('div', { className: 'stack' }, [bandNode]);
      region.show(view);
      renderBulk();
    }

    /* ------------------------------------------------------- agreements view */

    function showAgreements() {
      drawFilters();
      var seq = ++st.seq;
      setLoading();
      loadAgreements().then(function () {
        if (seq !== st.seq) return;
        if (st.agreementId) {
          var found = st.agreements.filter(function (a) { return a.id === st.agreementId; })[0];
          if (found) { drawEditor(found); return; }
        }
        drawAgreements();
      }, function () {
        if (seq !== st.seq) return;
        sectionFailed('Couldn\u2019t load agreements.', showAgreements);
      });
    }

    function newestVersion(a) {
      return a.versions.slice().sort(function (x, y) { return y.v - x.v; })[0] || null;
    }
    function baseVersion(a) { return a.inForce || newestVersion(a); }
    function versionTerms(v) { return v ? termsText(v.kind, v.rateBps, v.amountMinor, v.currency) : 'None'; }

    function drawAgreements() {
      var list = st.agreements;
      /* The Owner's way to add a payee once the list has rows; an Operator gets
         no button at all. The empty list carries its own button below. */
      var newButton = list.length && canPublish() ? [button('New agreement', 'btn-primary btn-sm', openNewAgreement, { 'data-fk': 'new-agreement' })] : undefined;
      var bandNode = S.band('Agreements', plural(list.length, 'payee', 'payees') + ' \u00b7 the version in force and anything waiting', newButton);
      if (!list.length) {
        var empty = S.stateBlock('coin', 'No agreements yet.', ['Publish an agreement to start accruing commissions for a payee.']);
        if (canPublish()) empty.appendChild(h('div', { className: 'row mt-sm' }, [button('New agreement', 'btn-primary', openNewAgreement)]));
        bandNode.appendChild(h('div', { className: 'card' }, [empty]));
      } else {
        var tbody = h('tbody');
        list.forEach(function (a) {
          var inForce = a.inForce;
          var waiting = a.waiting;
          var link = h('a', { href: 'commissions.html?view=agreements&agreement=' + a.id, className: 'cm-agr-link', text: payeeName(a.payee) });
          link.addEventListener('click', function (e) {
            if (e.metaKey || e.ctrlKey || e.shiftKey || e.button) return;
            e.preventDefault();
            go({ view: 'agreements', agreementId: a.id });
          });
          var waitingNode = waiting ? text('span', 'pill acc', 'v' + waiting.v + ' offered \u00b7 waiting for acceptance')
            : inForce && a.versions.some(function (v) { return v.v > inForce.v; }) ? text('span', 'pill warn', 'Newer version not accepted') : text('span', 'muted', '\u2014');
          var tr = h('tr', { className: 'cm-link-row' }, [
            h('td', {}, [text('div', 'cm-payee sm', ''), text('div', 'cm-ids', payeeRef(a.payee) + ' \u00b7 ' + agreementCode(a.id))]),
            h('td', { text: inForce ? versionTerms(inForce) : 'None accepted' }),
            h('td', { text: inForce ? 'v' + inForce.v + ' \u00b7 active' : '\u2014' }),
            h('td', {}, [waitingNode]),
            h('td', { className: 'r' }, [icon('chev', 'cm-chev-go')])
          ]);
          tr.firstChild.firstChild.appendChild(link);
          tr.addEventListener('click', function (e) { if (e.target !== link) link.click(); });
          tbody.appendChild(tr);
        });
        bandNode.appendChild(h('div', { className: 'card' }, [h('div', { className: 'card-body cm-tight' }, [
          scrollBox('Agreements', h('table', { className: 'tbl' }, [
            h('thead', {}, [h('tr', {}, [text('th', '', 'Payee'), text('th', '', 'Terms in force'), text('th', '', 'Version'), text('th', '', 'Waiting'), h('th')])]),
            tbody
          ]))
        ])]));
      }
      view = h('div', { className: 'stack' }, [bandNode]);
      region.show(view);
      renderBulk();
    }

    /* ------------------------------------------------------- new agreement */

    function openNewAgreement() {
      var kind = selectOf([['organization', 'Club'], ['user', 'Coach']], 'organization', 'commissionsNewKind');
      var id = h('input', { type: 'text', inputmode: 'numeric', autocomplete: 'off', className: 'cm-input mono' });
      var basis = selectOf([['percent_of_net', '% of net'], ['fixed_per_eligible_period', 'Fixed per athlete']], 'percent_of_net', 'commissionsNewBasis');
      var amount = h('input', { type: 'text', inputmode: 'decimal', autocomplete: 'off', className: 'cm-input mono', placeholder: '15' });
      var currency = h('input', { type: 'text', maxlength: '3', autocomplete: 'off', className: 'cm-input mono', value: 'USD', 'aria-label': 'Currency' });
      var docVersion = h('input', { type: 'text', maxlength: '40', autocomplete: 'off', className: 'cm-input', placeholder: 'e.g. 2026-11' });
      var docUrl = h('input', { type: 'url', autocomplete: 'off', className: 'cm-input', placeholder: 'https://' });
      var amountLabel = h('label', { for: 'commissionsNewAmount', text: 'Share of net (%)' });
      amount.setAttribute('id', 'commissionsNewAmount');
      var currencyWrap = h('div', { className: 'cm-fld cm-hidden' }, [h('label', { for: 'commissionsNewCurrency', text: 'Currency' }), currency]);
      currency.setAttribute('id', 'commissionsNewCurrency');
      basis.querySelector('select').addEventListener('change', function (e) {
        var pct = e.target.value === 'percent_of_net';
        amountLabel.textContent = pct ? 'Share of net (%)' : 'Amount per athlete';
        currencyWrap.classList.toggle('cm-hidden', pct);
      });
      var body = [
        h('p', { className: 'cm-lede', text: 'The payee has to accept it before it applies. Nothing accrues on an offer.' }),
        h('div', { className: 'cm-fld' }, [h('label', { for: 'commissionsNewKind', text: 'Payee type' }), kind]),
        labelled('Payee id', id, 'commissionsNewId'),
        h('div', { className: 'cm-fld' }, [h('label', { for: 'commissionsNewBasis', text: 'Basis' }), basis]),
        h('div', { className: 'cm-fld' }, [amountLabel, amount]),
        currencyWrap,
        labelled('Terms document version', docVersion, 'commissionsNewDoc'),
        labelled('Terms document link (optional)', docUrl, 'commissionsNewUrl')
      ];
      var dialog = openDialog({
        title: 'New agreement', body: body, goLabel: 'Publish v1', focus: function () { return id; },
        onGo: function (api) {
          var payeeId = Number(id.value.trim());
          if (!/^[1-9]\d*$/.test(id.value.trim())) { api.alert('Enter the payee id as a whole number.'); id.focus(); return; }
          var pct = basis.querySelector('select').value === 'percent_of_net';
          var terms = { kind: basis.querySelector('select').value, termsVersion: docVersion.value.trim() };
          if (!terms.termsVersion) { api.alert('Give the version of the terms document.'); docVersion.focus(); return; }
          if (pct) {
            var rate = parseRate(amount.value);
            if (rate === null) { api.alert('Enter a share above 0 and up to 100.'); amount.focus(); return; }
            terms.rateBps = rate;
          } else {
            var cur = currency.value.trim().toUpperCase();
            var minor = parseAmount(amount.value, cur);
            if (!/^[A-Z]{3}$/.test(cur) || minor === null) { api.alert('Enter an amount above 0 and a 3-letter currency.'); amount.focus(); return; }
            terms.amountMinor = minor; terms.currency = cur;
          }
          if (docUrl.value.trim()) terms.documentUrl = docUrl.value.trim();
          var kindValue = kind.querySelector('select').value;
          var payload = { payee: kindValue === 'user' ? { kind: 'user', userId: payeeId } : { kind: 'organization', organizationId: payeeId }, terms: terms };
          api.alert('');
          api.busy(true, 'Publishing\u2026');
          session.call(AGREEMENTS, { method: 'POST', body: payload }).then(function () {
            dialog.modal.close();
            S.toast('check', 'Agreement published');
            showAgreements();
          }, function (err) {
            api.busy(false);
            api.alert(statusOf(err) === 403 ? 'Only an Owner can publish.' : 'Couldn\u2019t publish. Nothing changed.');
          });
        }
      });
    }

    /* ---------------------------------------------------- the agreement editor */

    function parseRate(value) {
      var v = String(value).trim();
      if (!/^\d{1,3}(\.\d{1,2})?$/.test(v)) return null;
      var n = Number(v);
      return n > 0 && n <= 100 ? Math.round(n * 100) : null;
    }
    function parseAmount(value, currency) {
      var v = String(value).trim();
      var digits = exponent(currency);
      if (!new RegExp('^\\d{1,9}(\\.\\d{1,' + Math.max(digits, 1) + '})?$').test(v) || (digits === 0 && v.indexOf('.') !== -1)) return null;
      var n = Math.round(Number(v) * Math.pow(10, digits));
      return n > 0 && isFinite(n) ? n : null;
    }

    function drawEditor(agreement) {
      var base = baseVersion(agreement);
      var nextVersion = Math.max.apply(null, [0].concat(agreement.versions.map(function (v) { return v.v; }))) + 1;
      var owner = canPublish();
      var club = agreement.payee.type === 'organization';
      var who = club ? 'club' : 'coach';
      var currency0 = (base && base.currency) || 'USD';
      var initial = {
        kind: base ? base.kind : 'percent_of_net',
        rate: base && base.rateBps ? String(base.rateBps / 100) : '',
        amount: base && base.amountMinor ? String(base.amountMinor / Math.pow(10, exponent(currency0))) : '',
        currency: currency0
      };
      var cur = { kind: initial.kind, rate: initial.rate, amount: initial.amount, currency: initial.currency };
      st.dirty = false;
      var mine = editor = { agreement: agreement, seq: 0 };

      var crumb = h('nav', { className: 'cm-crumb', 'aria-label': 'Breadcrumb' }, []);
      var back = h('a', { href: 'commissions.html?view=agreements', text: 'Agreements' });
      back.addEventListener('click', function (e) { e.preventDefault(); go({ view: 'agreements', agreementId: null }); });
      crumb.appendChild(back);
      crumb.appendChild(icon('chev', 'cm-sep'));
      crumb.appendChild(text('b', '', payeeName(agreement.payee)));
      crumb.appendChild(text('span', 'mono', agreementCode(agreement.id)));

      /* the diff hero */
      var diffK = text('div', 'cm-diff-k', '');
      var oldV = text('span', 'old', '');
      var newV = text('span', 'new', '');
      var atK = text('div', 'cm-diff-k', '');
      var atV = text('div', 'cm-at-v mono', '');
      var atSub = text('div', 'cm-at-sub', '');
      var atNote = h('div', { className: 'cm-at-note' });
      var diff = h('section', { className: 'hero cm-diff', 'aria-label': 'What this changes' }, [
        h('div', {}, [diffK, h('div', { className: 'cm-diff-v' }, [oldV, icon('chev', 'cm-arr'), newV]),
          text('p', 'cm-diff-note', 'Applies from the first month after the ' + who + ' accepts')]),
        h('div', { className: 'cm-at' }, [atK, atV, atSub, atNote])
      ]);

      /* the form */
      var basisBtns = h('div', { className: 'seg', role: 'group', 'aria-label': 'Basis' });
      [['percent_of_net', '% of net'], ['fixed_per_eligible_period', 'Fixed per athlete']].forEach(function (b) {
        var btn = h('button', { type: 'button', 'aria-pressed': cur.kind === b[0] ? 'true' : 'false', text: b[1] });
        if (cur.kind === b[0]) btn.className = 'on';
        if (!owner) btn.disabled = true;
        btn.addEventListener('click', function () { cur.kind = b[0]; syncBasis(); update(); });
        basisBtns.appendChild(btn);
      });
      var rateIn = h('input', { type: 'text', inputmode: 'decimal', autocomplete: 'off', id: 'commissionsRate', 'aria-describedby': 'commissionsRateErr', value: cur.rate });
      var rateErr = h('p', { className: 'cm-field-err', id: 'commissionsRateErr', role: 'alert' });
      var amtIn = h('input', { type: 'text', inputmode: 'decimal', autocomplete: 'off', id: 'commissionsAmount', 'aria-describedby': 'commissionsAmountErr', value: cur.amount });
      var curIn = h('input', { type: 'text', maxlength: '3', autocomplete: 'off', id: 'commissionsCurrency', 'aria-label': 'Currency', className: 'cm-cur', value: cur.currency });
      var amtErr = h('p', { className: 'cm-field-err', id: 'commissionsAmountErr', role: 'alert' });
      if (!owner) { rateIn.readOnly = true; amtIn.readOnly = true; curIn.readOnly = true; }
      var rateRow = h('div', { className: 'cm-frow' }, [
        h('label', { for: 'commissionsRate', text: 'Share of net' }),
        h('div', {}, [h('div', { className: 'cm-inl' }, [h('span', { className: 'cm-money-in' }, [rateIn, text('span', 'cm-unit', '%')])]), rateErr,
          text('div', 'cm-hint', 'Percent of net proceeds, after the store\u2019s fee. Rounds half up per accrual in the store currency of that period. Aria billing converts later.')])
      ]);
      var amtRow = h('div', { className: 'cm-frow' }, [
        h('label', { for: 'commissionsAmount', text: 'Amount per athlete' }),
        h('div', {}, [h('div', { className: 'cm-inl' }, [h('span', { className: 'cm-money-in' }, [curIn, amtIn])]), amtErr,
          text('div', 'cm-hint', 'A fixed amount for each eligible athlete, each month.')])
      ]);
      function syncBasis() {
        var pct = cur.kind === 'percent_of_net';
        rateRow.classList.toggle('cm-hidden', !pct);
        amtRow.classList.toggle('cm-hidden', pct);
        Array.prototype.forEach.call(basisBtns.children, function (btn, i) {
          var on = (i === 0) === pct;
          btn.className = on ? 'on' : '';
          btn.setAttribute('aria-pressed', on ? 'true' : 'false');
        });
      }
      syncBasis();

      var form = h('div', { className: 'card cm-form' }, [
        h('div', { className: 'card-head' }, [h('div', {}, [text('h3', 'card-title', owner ? 'Terms for v' + nextVersion : 'Terms in force'),
          text('div', 'card-note', owner ? 'Change the terms below. Nothing is published until you confirm.' : 'Read-only. Only the Owner publishes a version.')])]),
        h('div', { className: 'cm-frow' }, [text('label', '', 'Basis'), h('div', {}, [basisBtns])]),
        rateRow, amtRow,
        h('div', { className: 'cm-frow' }, [text('label', '', 'Payee'), text('div', 'cm-ro', payeeName(agreement.payee) + ' \u00b7 ' + (club ? 'Club' : 'Coach') + ' \u00b7 ' + payeeRef(agreement.payee))]),
        h('div', { className: 'cm-frow' }, [text('label', '', 'Starts'), text('div', 'cm-ro', 'The first month that begins after the ' + who + ' accepts.' + (base ? ' v' + base.v + ' applies until then.' : ''))])
      ]);
      var publishSlot = h('span', { className: 'cm-publish-slot' });
      var foot = h('div', { className: 'cm-form-foot' }, [
        text('span', 'cm-tiny', owner ? 'A published version can\u2019t be edited. A correction is a new version.' : 'Operators can read agreements. Only the Owner publishes a version.'),
        publishSlot
      ]);
      form.appendChild(foot);

      /* the sidebar */
      var versions = agreement.versions.slice().sort(function (a, b) { return b.v - a.v; });
      var verList = h('div', { className: 'cm-vers' }, versions.map(function (v) {
        var pill = VERSION_STATES[v.state] || [v.state, 'ghost'];
        var detail = v.state === 'offered' ? 'Offered ' + shortDate(v.publishedAt) + ' \u00b7 waiting for the ' + who + ' to accept'
          : v.acceptance ? 'Accepted ' + shortDate(v.acceptance.at) + (v.acceptance.by ? ' by ' + v.acceptance.by : '') + ' \u00b7 applies from ' + monthName(v.acceptance.firstPeriod)
          : 'Published ' + shortDate(v.publishedAt) + ' \u00b7 never accepted';
        return h('div', { className: 'cm-ver ' + v.state }, [
          h('i', { className: 'cm-dotc', 'aria-hidden': 'true' }),
          h('div', {}, [text('div', 'cm-vt', 'v' + v.v + ' \u00b7 ' + versionTerms(v)), text('div', 'cm-vd', detail)]),
          text('span', 'pill ' + pill[1], pill[0])
        ]);
      }));
      var side = h('div', { className: 'stack' }, [
        h('div', { className: 'card' }, [h('div', { className: 'card-head' }, [h('h3', { className: 'card-title', text: 'Versions' })]), verList]),
        h('div', { className: 'card' }, [h('div', { className: 'card-head' }, [h('h3', { className: 'card-title', text: 'Payee' })]), h('div', { className: 'cm-kv' }, [
          text('span', '', 'Name'), text('div', '', payeeName(agreement.payee)),
          text('span', '', 'Type'), text('div', '', club ? 'Club' : 'Coach'),
          text('span', '', 'Reference'), text('div', 'mono', payeeRef(agreement.payee)),
          text('span', '', 'Agreement'), text('div', 'mono', agreementCode(agreement.id)),
          text('span', '', 'In force'), text('div', '', agreement.inForce ? 'v' + agreement.inForce.v : 'None accepted')
        ])])
      ]);

      /* validation and the live read */
      function parsed() {
        if (cur.kind === 'percent_of_net') {
          var rate = parseRate(cur.rate);
          return rate === null ? null : { kind: cur.kind, rateBps: rate };
        }
        var c = cur.currency.trim().toUpperCase();
        var minor = /^[A-Z]{3}$/.test(c) ? parseAmount(cur.amount, c) : null;
        return minor === null ? null : { kind: cur.kind, amountMinor: minor, currency: c };
      }
      function changed() {
        if (cur.kind !== initial.kind) return true;
        return cur.kind === 'percent_of_net' ? Number(cur.rate) !== Number(initial.rate) : (Number(cur.amount) !== Number(initial.amount) || cur.currency.toUpperCase() !== initial.currency.toUpperCase());
      }
      function shortTerms(t) {
        if (!t) return '';
        return t.kind === 'percent_of_net' ? percent(t.rateBps) + ' of net' : money(t.amountMinor, t.currency) + ' per athlete';
      }
      function setErr(node, input, message) {
        node.textContent = message;
        if (message) input.setAttribute('aria-invalid', 'true'); else input.removeAttribute('aria-invalid');
      }

      /* What the draft terms would have meant on the last accrued month. Every number
         is the server's; this only lays it out: the label, v3's amount large, the
         accrued amount quiet beneath it. Status that is not a number is a pill. */
      function paintPreview(preview, terms) {
        clearPreview();
        if (!terms || !changed()) return;
        if (!preview) { atSub.textContent = 'Reading what this changes\u2026'; return; }
        if (preview.period === null) { atSub.textContent = 'No month has accrued yet, so there is nothing to compare'; return; }
        atK.textContent = 'On ' + monthName(preview.period) + '\u2019s ' + plural(preview.athletes, 'counted athlete', 'counted athletes');
        atV.textContent = moneyLine(preview.draft);
        atSub.textContent = 'v' + preview.accruedVersion + ' accrued ' + moneyLine(preview.accrued);
        if (preview.skipped) atNote.appendChild(text('span', 'pill warn', plural(preview.skipped, 'athlete', 'athletes') + ' not counted under these terms'));
      }
      function clearPreview() {
        atK.textContent = ''; atV.textContent = ''; atSub.textContent = '';
        clear(atNote);
      }

      /* seq is taken when the terms change, not when the debounce fires, so an
         answer still in flight for older terms is dropped during the wait and
         can never be painted under newer ones. */
      function readPreview(terms, seq) {
        var query = { kind: terms.kind };
        if (terms.kind === 'percent_of_net') query.rateBps = terms.rateBps; else { query.amountMinor = terms.amountMinor; query.currency = terms.currency; }
        session.call(AGREEMENTS + '/' + agreement.id + '/preview', { query: query }).then(function (preview) {
          if (mine !== editor || seq !== mine.seq) return;
          paintPreview(preview, terms);
        }, function () {
          if (mine !== editor || seq !== mine.seq) return;
          clearPreview();
          atNote.appendChild(text('span', 'pill warn', 'Couldn\u2019t read what this would change'));
        });
      }

      function update() {
        var terms = parsed();
        var isChanged = changed();
        st.dirty = owner && isChanged;
        if (cur.kind === 'percent_of_net') {
          setErr(rateErr, rateIn, cur.rate.trim() && !terms ? 'Enter a share above 0 and up to 100, with at most two decimals.' : '');
        } else {
          var amountOk = terms || !cur.amount.trim();
          setErr(amtErr, amtIn, amountOk ? '' : 'Enter an amount above 0 and a 3-letter currency.');
        }
        diffK.textContent = cur.kind === initial.kind
          ? (cur.kind === 'percent_of_net' ? 'This changes the share of net proceeds' : 'This changes the fixed amount per athlete')
          : 'This changes the basis of the commission';
        oldV.textContent = versionTerms(base);
        newV.textContent = terms ? shortTerms(terms) : '\u2026';
        oldV.classList.toggle('cm-hidden', !base);
        global.clearTimeout(previewTimer);
        var seq = ++mine.seq;
        if (!isChanged || !terms) {
          clearPreview();
          if (!isChanged) atSub.textContent = 'No changes yet';
        } else {
          paintPreview(null, terms);
          previewTimer = global.setTimeout(function () { readPreview(terms, seq); }, PREVIEW_DEBOUNCE_MS);
        }
        clear(publishSlot);
        if (owner && terms && isChanged) {
          var label = 'Publish v' + nextVersion + ' \u00b7 ' + shortTerms(terms);
          publishSlot.appendChild(withIcon(button(label, 'btn-primary', function () { confirmPublish(terms, label); }, { 'data-fk': 'publish' }), 'lock'));
        }
      }

      function confirmPublish(terms, label) {
        var base0 = {
          kind: terms.kind, termsVersion: base ? base.termsVersion : '1'
        };
        if (terms.kind === 'percent_of_net') base0.rateBps = terms.rateBps; else { base0.amountMinor = terms.amountMinor; base0.currency = terms.currency; }
        if (base && base.documentUrl) base0.documentUrl = base.documentUrl;
        if (base && base.split) base0.clubShareBps = base.split.clubShareBps;
        var recap = h('div', { className: 'cm-recap' }, [
          h('div', {}, [text('span', '', 'Terms'), text('b', '', shortTerms(terms))]),
          h('div', {}, [text('span', '', 'Payee'), text('b', '', payeeName(agreement.payee) + ' \u00b7 ' + agreementCode(agreement.id))]),
          h('div', {}, [text('span', '', 'Starts'), text('b', '', 'The first month after the ' + who + ' accepts')]),
          h('div', {}, [text('span', '', 'Logged as'), text('b', '', adminLine())])
        ]);
        var dialog = openDialog({
          title: 'Publish v' + nextVersion + ' for ' + payeeName(agreement.payee) + '?',
          body: [h('p', { className: 'cm-lede', text: 'The ' + who + ' has to accept it before it applies. Nothing changes for the current version until then. A published version can\u2019t be edited.' }), recap],
          goLabel: label,
          onGo: function (api) {
            api.alert('');
            api.busy(true, 'Publishing\u2026');
            session.call(AGREEMENTS + '/' + agreement.id + '/versions', { method: 'POST', body: base0 }).then(function () {
              st.dirty = false;
              dialog.modal.close();
              S.toast('check', 'Published v' + nextVersion + '. Waiting for the ' + who + ' to accept.');
              showAgreements();
            }, function (err) {
              api.busy(false);
              if (statusOf(err) === 403) { dialog.modal.close(); S.announce('Only an Owner can publish.'); S.toast('warn', 'Only an Owner can publish.'); return; }
              api.alert('Couldn\u2019t publish. Nothing changed.');
            });
          }
        });
      }

      rateIn.addEventListener('input', function () { cur.rate = rateIn.value; update(); });
      amtIn.addEventListener('input', function () { cur.amount = amtIn.value; update(); });
      curIn.addEventListener('input', function () { cur.currency = curIn.value.toUpperCase(); curIn.value = cur.currency; update(); });
      update();

      view = h('div', { className: 'stack' }, [crumb, diff, h('div', { className: 'grid g-main cm-editor' }, [form, side])]);
      region.show(view);
      renderBulk();
    }

    /* ------------------------------------------------------------- keyboard */

    function rows() { return Array.prototype.slice.call(content.querySelectorAll('tr[data-key]')); }

    function inField(target) {
      return !!(target && target.closest && target.closest('input, textarea, select, [contenteditable], [role="dialog"], .modal'));
    }

    global.document.addEventListener('keydown', function (e) {
      if (st.view !== 'pending' || !st.periodData || e.defaultPrevented) return;
      if (document.querySelector('.modal')) return;
      var target = e.target;
      if (inField(target)) return;
      var meta = e.metaKey || e.ctrlKey;
      var key = e.key;
      var list = rows();
      var current = target && target.closest ? target.closest('tr[data-key]') : null;
      var focusedKey = current ? current.getAttribute('data-key') : st.focusRow;
      var focused = focusedKey ? st.periodData.groups.filter(function (g) { return groupKey(g) === focusedKey; })[0] : null;

      if ((key === 'j' || key === 'k') && !meta && !e.altKey) {
        if (!list.length) return;
        var at = focusedKey ? list.map(function (r) { return r.getAttribute('data-key'); }).indexOf(focusedKey) : -1;
        var next = key === 'j' ? Math.min(list.length - 1, at + 1) : Math.max(0, at === -1 ? 0 : at - 1);
        e.preventDefault();
        list[next].focus();
        return;
      }
      if (key === 'x' && !meta && focused && isPending(focused) && canDecide()) {
        e.preventDefault();
        var fk = groupKey(focused);
        if (st.selected[fk]) delete st.selected[fk]; else st.selected[fk] = true;
        st.focusRow = fk;
        drawPending();
        var row = content.querySelector('tr[data-key="' + fk + '"]');
        if (row) row.focus();
        return;
      }
      if (key === 'Enter' && meta && focused && isPending(focused) && canDecide() && !actionsLocked()) {
        e.preventDefault();
        approveGroups([focused]);
        return;
      }
      if (key === 'Enter' && !meta && current && target === current) {
        e.preventDefault();
        toggleOpen(focusedKey);
        var again = content.querySelector('tr[data-key="' + focusedKey + '"]');
        if (again) again.focus();
        return;
      }
      if (key === 'r' && !meta && canDecide()) {
        if (accSelCount()) { e.preventDefault(); rejectSelected(); return; }
        if (focused && isPending(focused)) { e.preventDefault(); rejectGroup(focused); }
        return;
      }
      if (key === 'Escape') {
        if (accSelCount()) { st.accSel = {}; drawPending(); return; }
        var openKeys = Object.keys(st.open);
        if (openKeys.length) { st.open = {}; drawPending(); return; }
        if (Object.keys(st.selected).length) { st.selected = {}; drawPending(); }
      }
    });

    /* --------------------------------------------------------------- start */

    function show() {
      global.clearTimeout(previewTimer);
      editor = null;
      view = null;
      clear(bulkHost);
      if (st.view !== 'agreements' || !st.agreementId) st.dirty = false;
      if (st.view === 'pending') { drawFilters(); showPending(); }
      else if (st.view === 'reversals') { drawFilters(); showReversals(); }
      else if (st.view === 'audit') showAudit();
      else showAgreements();
    }

    readUrl();
    show();
  });
})(window);
