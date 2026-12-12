/* Unit tests for ops/assets/pane-commissions.js, the Coach commissions pane.

   What a screenshot cannot show, and a headless-Chrome overflow check cannot
   see, is what the pane SENDS and what it refuses to claim:

     - a decision names each accrual and the version the operator was looking
       at, goes out as one request, and is never drawn before the server
       answers;
     - a reject needs a reason and a note of at least 20 characters before
       anything is sent;
     - a refused or conflicting decision says nothing was changed and does not
       send again;
     - only the owner is offered publish, and only an owner or operator is
       offered a decision;
     - the draft-terms read paints the LAST answer asked for, not the last one
       to arrive;
     - amounts in two currencies are never added together;
     - a coach's email is not masked on the audit trail;
     - a decided group calls decidedBy the "last decision", never the group's
       state, and says nothing when the server did not send either; a group
       that only carries a refund is a netting line, not a cancelled group;
     - the Owner can add an agreement once the list has rows, an operator never;
     - Reject N selected, its dialog and its request describe one group's
       accruals, and the group bar adds the accruals Approve sends;
     - after a conflict whose reload fails the list is stale and locked, and a
       month answer that lands after a newer one was asked for is dropped, and
       a late agreements answer starts no read of a month already left;
     - after a conflict the open Reject dialog stays off until the list is read
       again, then closes so a new one carries the reloaded versions, and
       stays off for good if that read fails;
     - the row Reject and the drill-down Reject N selected are disabled
       while decisions are locked;
     - the Who filter gains the people the audit read returns;
     - the drill-down has a Coach column when any accrual names a coach, and
       none when no accrual does;
     - the draft-terms preview puts the new amount in the hero as text, with
       the accrued amount quiet beneath it, not as pills.

   Each test has a published mutation in the pull request: the exact line
   changed, and the assertion that fails.

   NOT covered: layout, overflow, focus order and what a screen reader says.
   Nothing here measures or announces anything; the headless-Chrome checks and
   a person do. */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';

import { makeDom, allText, findAll } from './ops-dom-harness.mjs';
import {
  AUDIT, COSTA_ACCRUALS, EARLIER, PERIOD, PERIOD_VIEW, PREVIEW, REVERSALS, commissionsStub,
} from './ops-commissions-fixture.mjs';

const OPS = new URL('../ops/', import.meta.url);
const read = (rel) => readFileSync(new URL(rel, OPS), 'utf8');

const REGISTRY_SRC = read('assets/pane-registry.js');
const ARIA_SRC = read('assets/aria.js');
const SHELL_SRC = read('assets/shell-pane-v2.js');
const JOBS_SRC = read('assets/job-actions-v2.js');
const PANE_SRC = read('assets/pane-commissions.js');
const SESSION_SRC = read('assets/session.js');

const TOKENS = {
  '--cyan': '#22D3EE', '--violet': '#A78BFA', '--emerald': '#34D399',
  '--amber': '#FBBF24', '--rose': '#FB7185', '--blue': '#60A5FA',
  '--line-2': '#1F2A36', '--ink': '#E6EDF3',
};

const plain = (v) => JSON.parse(JSON.stringify(v));
const hasClass = (n, cls) => (n.getAttribute('class') || '').split(/\s+/).includes(cls);

function apiError(status, code) {
  return Object.assign(new Error(code), { name: 'OpsApiError', status, code });
}

function buildPage(dom, body) {
  const el = (parent, tag, attrs = {}) => {
    const node = dom.element(tag);
    for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, v);
    parent.appendChild(node);
    return node;
  };
  body.setAttribute('data-pane', 'commissions');
  body.className = 'is-booting';
  const boot = el(body, 'main', { class: 'gate gate-boot gate-center' });
  el(boot, 'h1', { class: 'sr' }).textContent = 'Aria Operations';
  el(body, 'main', { class: 'gate gate-failed gate-center', id: 'gateFailed', tabindex: '-1' });
  const appGate = el(body, 'div', { class: 'gate gate-app' });
  el(appGate, 'div', { id: 'app' });
}

const settle = async () => { for (let i = 0; i < 10; i += 1) await new Promise((r) => setImmediate(r)); };

/* Loads the page the way ops/commissions.html loads it. `answer(endpoint, opts)`
   returns what the route would, or throws what api.js would; returning
   undefined falls through to the fixture. */
async function boot({ search = '', role = 'owner', answer, runTimers } = {}) {
  const calls = [];
  const dom = makeDom({
    tokens: TOKENS,
    href: 'https://ops.example.invalid/ops/commissions.html' + search,
    runTimers,
  });
  const body = dom.element('body');
  dom.root.appendChild(body);
  dom.doc.body = body;
  buildPage(dom, body);

  dom.window.OpsTheme = { current: () => 'dark', toggle() {} };
  dom.window.OpsSession = {
    state: { admin: { displayName: 'Rhea Okafor', email: 'rhea.okafor@example.invalid', role } },
    boot: () => Promise.resolve({ admin: dom.window.OpsSession.state.admin }),
    call: (endpoint, opts) => {
      const o = opts || {};
      calls.push({ endpoint, method: o.method || 'GET', body: o.body, query: o.query, type: o.responseType });
      try {
        const out = answer ? answer(endpoint, o, calls) : undefined;
        if (out !== undefined) return out instanceof Promise ? out : Promise.resolve(out);
        const stub = commissionsStub(endpoint, '', {});
        if (stub && stub.__status) return Promise.reject(apiError(stub.__status, stub.body.error.code));
        return Promise.resolve(stub);
      } catch (err) { return Promise.reject(err); }
    },
    signOut: () => Promise.resolve(),
    role: () => role,
    hasRole: (roles) => !roles || roles.includes(role),
    daysLeft: () => 12,
  };

  vm.createContext(dom.window);
  vm.runInContext(REGISTRY_SRC, dom.window, { filename: 'pane-registry.js' });
  vm.runInContext(ARIA_SRC, dom.window, { filename: 'aria.js' });
  vm.runInContext(SHELL_SRC, dom.window, { filename: 'shell-pane-v2.js' });
  vm.runInContext(JOBS_SRC, dom.window, { filename: 'job-actions-v2.js' });
  vm.runInContext(PANE_SRC, dom.window, { filename: 'pane-commissions.js' });
  await settle();
  return { ...dom, body, calls, content: dom.doc.getElementById('content') };
}

const buttons = (root) => findAll(root, (n) => n.tagName.toLowerCase() === 'button');
const buttonNamed = (root, text) => buttons(root).find((b) => allText(b) === text);
const buttonLabelled = (root, label) => buttons(root).find((b) => b.getAttribute('aria-label') === label);
const dialogOf = (view) => view.body.children.find((c) => c.getAttribute('role') === 'dialog');
const writes = (view) => view.calls.filter((c) => c.method !== 'GET');
const COSTA = 'Costa Sprint Collective';
const PENDING = COSTA_ACCRUALS.filter((a) => a.state === 'accrued');

/* ------------------------------------------------------------- deciding */

test('Approve sends every pending accrual of the group with the version on screen, as one request, and nothing else', async () => {
  const view = await boot({
    answer: (endpoint, o) => (o.method === 'POST' ? { decided: PENDING.length } : undefined),
  });
  buttonLabelled(view.content, 'Approve ' + COSTA).dispatch('click');
  await settle();

  const sent = writes(view);
  assert.equal(sent.length, 1, 'a decision must be one request');
  assert.equal(sent[0].endpoint, `/api/ops/commissions/periods/${PERIOD}/decisions`);
  assert.deepEqual(plain(sent[0].body), {
    verdict: 'approve',
    accruals: PENDING.map((a) => ({ id: a.id, expectedVersion: a.version })),
  });
  assert.match(allText(view.content), /approved/i);
});

test('A decision is not drawn until the server has answered it', async () => {
  let answer;
  const held = new Promise((resolve) => { answer = resolve; });
  const view = await boot({ answer: (endpoint, o) => (o.method === 'POST' ? held : undefined) });
  buttonLabelled(view.content, 'Approve ' + COSTA).dispatch('click');
  await settle();
  const text = allText(view.content);
  assert.match(text, /Approving/);
  assert.doesNotMatch(text, /1 group approved|group approved/, 'the result was shown before the server answered');
  assert.equal(buttonLabelled(view.content, 'Approve ' + COSTA).disabled, true, 'the row can be approved twice while busy');
  buttonLabelled(view.content, 'Approve ' + COSTA).dispatch('click');
  assert.equal(writes(view).length, 1, 'a second click sent a second decision');
  answer({ decided: PENDING.length });
  await settle();
});

test('A conflict says nothing was approved, reloads the month and does not send again', async () => {
  const view = await boot({
    answer: (endpoint, o) => { if (o.method === 'POST') throw apiError(409, 'accrual_version_conflict'); return undefined; },
  });
  const before = view.calls.length;
  buttonLabelled(view.content, 'Approve ' + COSTA).dispatch('click');
  await settle();
  assert.equal(writes(view).length, 1, 'the decision was sent again behind the operator');
  assert.match(allText(view.content), /Nothing was approved/);
  assert.ok(view.calls.slice(before).some((c) => c.endpoint === `/api/ops/commissions/periods/${PERIOD}` && c.method === 'GET'), 'the month was not read again');
});

test('A reject sends nothing until there is a reason and a note of at least 20 characters, then sends the trimmed note', async () => {
  const view = await boot({ answer: (endpoint, o) => (o.method === 'POST' ? { decided: PENDING.length } : undefined) });
  buttonLabelled(view.content, 'Reject ' + COSTA).dispatch('click');
  const box = dialogOf(view);
  assert.ok(box, 'the reject dialog did not open');
  const go = buttons(box).find((b) => /^Reject \d+ accruals$/.test(allText(b)));
  const note = view.doc.getElementById('commissionsRejectNote');

  note.value = 'too short';
  go.dispatch('click');
  assert.deepEqual(writes(view), [], 'a reject went out with a short note');
  assert.equal(note.getAttribute('aria-invalid'), 'true');

  note.value = '   Counted again under the March plan.  ';
  go.dispatch('click');
  await settle();
  const sent = writes(view);
  assert.equal(sent.length, 1);
  assert.deepEqual(plain(sent[0].body), {
    verdict: 'reject',
    accruals: PENDING.map((a) => ({ id: a.id, expectedVersion: a.version })),
    reasonCategory: 'not_eligible_at_start',
    note: 'Counted again under the March plan.',
  });
  assert.equal(dialogOf(view), undefined, 'the dialog stayed open after the write landed');
});

test('A viewer sees every group and no control that decides one; an operator decides but cannot publish', async () => {
  const viewer = await boot({ role: 'viewer' });
  assert.match(allText(viewer.content), new RegExp(COSTA));
  assert.equal(buttonLabelled(viewer.content, 'Approve ' + COSTA), undefined, 'a viewer was offered Approve');
  assert.equal(buttonLabelled(viewer.content, 'Reject ' + COSTA), undefined, 'a viewer was offered Reject');

  const operator = await boot({ role: 'operator' });
  assert.ok(buttonLabelled(operator.content, 'Approve ' + COSTA), 'an operator was not offered Approve');

  const noAgreements = (endpoint) => (endpoint === '/api/ops/commissions/agreements' ? { agreements: [], mode: 'pilot', pilot: null } : undefined);
  const ownerEmpty = await boot({ role: 'owner', search: '?view=agreements', answer: noAgreements });
  assert.ok(buttonNamed(ownerEmpty.content, 'New agreement'), 'the Owner was not offered New agreement');
  const operatorEmpty = await boot({ role: 'operator', search: '?view=agreements', answer: noAgreements });
  assert.equal(buttonNamed(operatorEmpty.content, 'New agreement'), undefined, 'an operator was offered New agreement');

  // With agreements already listed the Owner can still add one; an operator gets no button at all.
  const ownerList = await boot({ role: 'owner', search: '?view=agreements' });
  assert.ok(buttonNamed(ownerList.content, 'New agreement'), 'the Owner had no way to add an agreement once the list had rows');
  const operatorList = await boot({ role: 'operator', search: '?view=agreements' });
  assert.equal(buttonNamed(operatorList.content, 'New agreement'), undefined, 'an operator was offered New agreement on a populated list');

  // Typing into a read-only field must still never put Publish in front of an operator.
  const agreement = await boot({ role: 'operator', search: '?view=agreements&agreement=311' });
  typeRate(agreement, '18');
  assert.equal(findAll(agreement.content, (n) => /^Publish v/.test(allText(n))).length, 0, 'an operator was offered Publish');
  assert.match(allText(agreement.content), /Read-only\. Only the Owner publishes a version\./);
});

/* A second pending group, so a selection can span two of them. */
const secondPending = () => {
  const groups = plain(PERIOD_VIEW.groups);
  const other = plain(groups[0]);
  other.payee = { type: 'user', id: 9, displayName: 'Echo Sprint Lab' };
  other.agreement = { ...other.agreement, id: 314 };
  other.accruals = other.accruals.filter((a) => a.state === 'accrued').map((a) => ({ ...a, id: a.id + 500 }));
  other.count = other.accruals.length;
  other.states = { accrued: other.count };
  groups.splice(1, 0, other);
  return groups;
};
const periodWith = (groups) => (endpoint) => (endpoint === `/api/ops/commissions/periods/${PERIOD}` ? { ...plain(PERIOD_VIEW), groups } : undefined);

test('Reject N selected counts, names and sends the same accruals even when rows were ticked in two groups', async () => {
  const view = await boot({
    answer: (endpoint, o) => (o.method === 'POST' ? { decided: 1 } : periodWith(secondPending())(endpoint)),
  });
  buttonLabelled(view.content, 'Show accruals for ' + COSTA).dispatch('click');
  buttonLabelled(view.content, 'Show accruals for Echo Sprint Lab').dispatch('click');
  buttonLabelled(view.content, 'Select ath_4101, accrual 101').dispatch('click');
  buttonLabelled(view.content, 'Select ath_4101, accrual 601').dispatch('click');

  const bar = findAll(view.body, (n) => n.getAttribute('aria-label') === 'Selection')[0];
  assert.match(allText(bar), /^1 accrual selected \u00b7 Echo Sprint Lab/, 'the bar counted rows the request will not carry');
  buttons(bar).find((b) => /^Reject 1 selected/.test(allText(b))).dispatch('click');
  const box = dialogOf(view);
  assert.match(allText(box), /Reject 1 of Echo Sprint Lab/);
  view.doc.getElementById('commissionsRejectNote').value = 'Counted again under the March plan.';
  buttons(box).find((b) => /^Reject 1 accrual$/.test(allText(b))).dispatch('click');
  await settle();
  assert.deepEqual(plain(writes(view)[0].body.accruals), [{ id: 601, expectedVersion: 1 }]);
});

test('The group bar adds only the accruals Approve sends, not the group total that also holds approved and netted rows', async () => {
  const groups = plain(PERIOD_VIEW.groups);
  groups[0].accruals.push({ ...plain(COSTA_ACCRUALS[0]), id: 108, state: 'approved', amountMinor: 180 });
  groups[0].states = { ...groups[0].states, approved: 1 };
  groups[0].totals = [{ amountMinor: 1035, currency: 'USD' }];
  const view = await boot({ answer: (endpoint, o) => (o.method === 'POST' ? { decided: 5 } : periodWith(groups)(endpoint)) });
  buttonLabelled(view.content, 'Select ' + COSTA).dispatch('click');
  const bar = allText(findAll(view.body, (n) => n.getAttribute('aria-label') === 'Selection')[0]);
  assert.match(bar, /USD\s8\.55/);
  assert.doesNotMatch(bar, /10\.35/, 'the bar showed the group total, not what Approve sends');
  buttons(view.body).find((b) => /^Approve 1 group$/.test(allText(b))).dispatch('click');
  await settle();
  assert.deepEqual(plain(writes(view)[0].body.accruals).map((a) => a.id), PENDING.map((a) => a.id));
});

/* A decision whose month cannot be read again leaves the list unknown. */
test('After a conflict whose reload fails the pane says so, never claims the list is current, and sends no further decision', async () => {
  let failReads = false;
  const view = await boot({
    answer: (endpoint, o) => {
      if (o.method === 'POST') { failReads = true; throw apiError(409, 'accrual_version_conflict'); }
      if (failReads && endpoint === `/api/ops/commissions/periods/${PERIOD}`) throw apiError(500, 'boom');
      return undefined;
    },
  });
  buttonLabelled(view.content, 'Approve ' + COSTA).dispatch('click');
  await settle();
  const text = allText(view.body);
  assert.match(text, /Nothing was approved/);
  assert.doesNotMatch(text, /up to date/, 'the list was called current after its reload failed');
  assert.equal(buttonLabelled(view.content, 'Approve ' + COSTA).disabled, true, 'a decision was offered on a list known to be old');
  assert.equal(buttonLabelled(view.content, 'Reject ' + COSTA).disabled, true);
  buttonLabelled(view.content, 'Approve ' + COSTA).dispatch('click');
  assert.equal(writes(view).length, 1, 'a decision went out on a stale list');
});

test('A month answer that arrives after a newer month was asked for does not overwrite it', async () => {
  const held = [];
  let armed = false;
  const view = await boot({
    answer: (endpoint, o) => {
      if (o.method === 'POST') return { decided: 5 };
      if (armed && !held.length && endpoint === `/api/ops/commissions/periods/${PERIOD}`) return new Promise((resolve) => held.push(resolve));
      return undefined;
    },
  });
  armed = true;
  buttonLabelled(view.content, 'Approve ' + COSTA).dispatch('click');
  await settle();
  const select = view.doc.getElementById('commissionsPeriod');
  select.value = EARLIER;
  select.dispatch('change');
  await settle();
  held[0]({ ...plain(PERIOD_VIEW), groups: [] });
  await settle();
  assert.match(allText(view.content), new RegExp(monthOf(EARLIER) + ' \\d{4} close'), 'an older month overwrote the one on screen');
  assert.match(allText(view.content), new RegExp(COSTA));
});
const monthOf = (key) => ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'][Number(key.slice(5)) - 1];
const monthBefore = (key) => {
  const [y, m] = key.split('-').map(Number);
  return new Date(Date.UTC(y, m - 2, 1)).toISOString().slice(0, 7);
};
const periodGets = (view, month) => view.calls.filter((c) => c.method === 'GET' && c.endpoint === `/api/ops/commissions/periods/${month}`);

test('A late agreements answer does not start a read of a month the operator already left, and a superseded reload is not called current', async () => {
  const OLDEST = monthBefore(EARLIER);
  const agreementsHeld = [];
  let holdAgreements = false;
  const view = await boot({
    answer: (endpoint) => {
      if (holdAgreements && endpoint === '/api/ops/commissions/agreements' && !agreementsHeld.length) return new Promise((resolve) => agreementsHeld.push(resolve));
      return undefined;
    },
  });
  const pickPeriod = async (month) => {
    const select = view.doc.getElementById('commissionsPeriod');
    select.value = month;
    select.dispatch('change');
    await settle();
  };
  holdAgreements = true;
  await pickPeriod(EARLIER);
  await pickPeriod(OLDEST);
  assert.equal(periodGets(view, OLDEST).length, 1, 'the month on screen was not read');
  agreementsHeld[0]({ agreements: [], mode: 'pilot', pilot: null });
  await settle();
  assert.equal(periodGets(view, EARLIER).length, 0, 'a late agreements answer read a month the operator had left');
  assert.match(allText(view.content), new RegExp(monthOf(OLDEST) + ' \\d{4} close'));

  // A reload that a newer month read has overtaken must not report the list as current.
  const reads = [];
  let armed = false;
  const conflict = await boot({
    answer: (endpoint, o) => {
      if (o.method === 'POST') throw apiError(409, 'accrual_version_conflict');
      if (armed && endpoint === `/api/ops/commissions/periods/${PERIOD}`) return new Promise((resolve) => reads.push(resolve));
      return undefined;
    },
  });
  armed = true;
  buttonLabelled(conflict.content, 'Approve ' + COSTA).dispatch('click');
  await settle();
  assert.equal(reads.length, 1, 'the conflict did not read the month again');
  const select = conflict.doc.getElementById('commissionsPeriod');
  select.value = EARLIER;
  select.dispatch('change');
  await settle();
  reads[0](plain(PERIOD_VIEW));
  await settle();
  assert.doesNotMatch(allText(conflict.body), /up to date/, 'an overtaken reload was called current');
});

test('After a conflict the open Reject dialog cannot send again until the list is read again, and not at all if that read fails', async () => {
  const run = async (reloadFails) => {
    const reload = [];
    let armed = false;
    const view = await boot({
      answer: (endpoint, o) => {
        if (o.method === 'POST') throw apiError(409, 'accrual_version_conflict');
        if (armed && endpoint === `/api/ops/commissions/periods/${PERIOD}`) return new Promise((resolve, reject) => reload.push({ resolve, reject }));
        return undefined;
      },
    });
    buttonLabelled(view.content, 'Reject ' + COSTA).dispatch('click');
    const box = dialogOf(view);
    const go = buttons(box).find((b) => /^Reject \d+ accruals$/.test(allText(b)));
    view.doc.getElementById('commissionsRejectNote').value = 'Counted again under the March plan.';
    armed = true;
    go.dispatch('click');
    await settle();
    assert.equal(writes(view).length, 1);
    assert.equal(reload.length, 1, 'the conflict did not read the month again');
    assert.equal(go.disabled, true, 'Reject was offered again while the list was being read');
    assert.equal(buttons(box).find((b) => allText(b) === 'Cancel').disabled, false, 'the dialog could not be closed');
    go.dispatch('click');
    assert.equal(writes(view).length, 1, 'a second reject went out with the old versions');

    if (reloadFails) reload[0].reject(apiError(500, 'boom'));
    else reload[0].resolve(plain(PERIOD_VIEW));
    await settle();
    if (reloadFails) {
      assert.match(allText(box), /Couldn.t refresh the list/, 'the dialog did not show the failed reload');
      assert.equal(go.disabled, true, 'Reject was offered on a list known to be old');
      // Even if the button were switched back on, the stale list still refuses the write.
      go.disabled = false;
      go.dispatch('click');
      assert.equal(writes(view).length, 1, 'a second reject went out on a stale list');
    } else {
      assert.equal(dialogOf(view), undefined, 'the dialog holding the old versions stayed open after the list was read again');
    }
  };
  await run(false);
  await run(true);
});

test('After a conflict and a good reload a new Reject carries the versions of the reloaded list, never the old ones', async () => {
  let reloaded = false;
  const view = await boot({
    answer: (endpoint, o) => {
      if (o.method === 'POST') {
        if (!reloaded) { reloaded = true; throw apiError(409, 'accrual_version_conflict'); }
        return { decided: 5 };
      }
      if (endpoint === `/api/ops/commissions/periods/${PERIOD}` && reloaded) {
        const groups = plain(PERIOD_VIEW.groups);
        groups[0].accruals = groups[0].accruals.map((a) => (a.state === 'accrued' ? { ...a, version: 7 } : a));
        return { ...plain(PERIOD_VIEW), groups };
      }
      return undefined;
    },
  });
  const staleTrigger = buttonLabelled(view.content, 'Reject ' + COSTA);
  staleTrigger.focus();
  staleTrigger.dispatch('click');
  // The list is rebuilt before the dialog closes. A browser cannot focus a detached node; the harness can, which would hide the loss.
  staleTrigger.focus = () => {};
  view.doc.getElementById('commissionsRejectNote').value = 'Counted again under the March plan.';
  buttons(dialogOf(view)).find((b) => /^Reject \d+ accruals/.test(allText(b))).dispatch('click');
  await settle();
  assert.equal(writes(view).length, 1);
  assert.deepEqual(plain(writes(view)[0].body.accruals.map((a) => a.expectedVersion)), [1, 1, 1, 1, 1]);
  const freshTrigger = buttonLabelled(view.content, 'Reject ' + COSTA);
  assert.notEqual(freshTrigger, staleTrigger, 'the list was not rebuilt');
  assert.equal(view.doc.activeElement, freshTrigger, 'focus did not return to the refreshed group\u2019s Reject trigger');

  const again = dialogOf(view);
  if (again) {
    // A dialog still open after the reload must hold the reloaded versions.
    view.doc.getElementById('commissionsRejectNote').value = 'Counted again under the March plan.';
    buttons(again).find((b) => /^Reject \d+ accruals/.test(allText(b))).dispatch('click');
  } else {
    buttonLabelled(view.content, 'Reject ' + COSTA).dispatch('click');
    view.doc.getElementById('commissionsRejectNote').value = 'Counted again under the March plan.';
    buttons(dialogOf(view)).find((b) => /^Reject \d+ accruals/.test(allText(b))).dispatch('click');
  }
  await settle();
  assert.equal(writes(view).length, 2, 'no second reject went out');
  assert.deepEqual(plain(writes(view)[1].body.accruals.map((a) => a.expectedVersion)), [7, 7, 7, 7, 7], 'the re-submit carried stale versions');
});

test('After a conflict and a good reload that no longer lists the group, focus lands on the error bar, not on the page', async () => {
  let reloaded = false;
  const view = await boot({
    answer: (endpoint, o) => {
      if (o.method === 'POST') { reloaded = true; throw apiError(409, 'accrual_version_conflict'); }
      if (endpoint === `/api/ops/commissions/periods/${PERIOD}` && reloaded) return { ...plain(PERIOD_VIEW), groups: plain(PERIOD_VIEW.groups).slice(1) };
      return undefined;
    },
  });
  // A <div> takes focus in a browser only with a tabindex; the stub would otherwise focus it anyway.
  view.doc.realFocus = true;
  const trigger = buttonLabelled(view.content, 'Reject ' + COSTA);
  trigger.focus();
  trigger.dispatch('click');
  trigger.focus = () => {};
  view.doc.getElementById('commissionsRejectNote').value = 'Counted again under the March plan.';
  buttons(dialogOf(view)).find((b) => /^Reject \d+ accruals/.test(allText(b))).dispatch('click');
  await settle();
  assert.equal(dialogOf(view), undefined, 'the dialog stayed open');
  const active = view.doc.activeElement;
  assert.ok(active && hasClass(active, 'cm-receipt'), 'focus did not land on the error bar');
  assert.match(allText(active), /Someone decided some of these first/);
});

test('After a conflict on a row Reject and a good reload, focus returns to that row\u2019s refreshed Reject inside the open drill-down', async () => {
  let reloaded = false;
  const view = await boot({
    answer: (endpoint, o) => {
      if (o.method === 'POST') { reloaded = true; throw apiError(409, 'accrual_version_conflict'); }
      if (endpoint === `/api/ops/commissions/periods/${PERIOD}` && reloaded) return plain(PERIOD_VIEW);
      return undefined;
    },
  });
  view.doc.realFocus = true;
  buttonLabelled(view.content, 'Show accruals for ' + COSTA).dispatch('click');
  const staleRow = buttonLabelled(view.content, 'Reject ath_4101, accrual 101');
  staleRow.focus();
  staleRow.dispatch('click');
  staleRow.focus = () => {};
  view.doc.getElementById('commissionsRejectNote').value = 'Counted again under the March plan.';
  buttons(dialogOf(view)).find((b) => /^Reject \d+ accrual/.test(allText(b))).dispatch('click');
  await settle();
  assert.equal(writes(view).length, 1);
  assert.equal(dialogOf(view), undefined, 'the dialog stayed open');
  const freshRow = buttonLabelled(view.content, 'Reject ath_4101, accrual 101');
  assert.notEqual(freshRow, staleRow, 'the list was not rebuilt');
  assert.ok(view.doc.activeElement === freshRow, 'focus did not return to the refreshed row Reject');
});

test('While decisions are locked the row Reject and the drill-down Reject N selected are disabled', async () => {
  const view = await boot();
  buttonLabelled(view.content, 'Show accruals for ' + COSTA).dispatch('click');
  buttonLabelled(view.content, 'Select ath_4101, accrual 101').dispatch('click');
  const rowReject = () => buttonLabelled(view.content, 'Reject ath_4102, accrual 102');
  const foot = () => findAll(view.content, (n) => hasClass(n, 'cm-drill-foot'))[0];
  const footReject = () => buttons(foot()).find((b) => /^Reject 1 selected/.test(allText(b)));
  assert.equal(rowReject().disabled, false, 'the row Reject was off before anything locked');
  assert.equal(footReject().disabled, false, 'the drill-down Reject was off before anything locked');

  view.window.OpsSession.call = (endpoint, opts) => {
    if (opts && opts.method === 'POST') return Promise.reject(apiError(409, 'accrual_version_conflict'));
    return Promise.reject(apiError(500, 'boom'));
  };
  buttonLabelled(view.content, 'Approve ' + COSTA).dispatch('click');
  await settle();
  assert.match(allText(view.content), /Couldn.t refresh the list/, 'the pane did not lock');
  assert.equal(rowReject().disabled, true, 'the row Reject looked enabled while locked');
  assert.equal(footReject().disabled, true, 'Reject N selected in the drill-down looked enabled while locked');
});

/* ---------------------------------------------------------------- money */

test('Amounts in two currencies are written on separate lines and never added', async () => {
  const groups = plain(PERIOD_VIEW.groups);
  groups[0].totals = [{ amountMinor: 340, currency: 'EUR' }, { amountMinor: 170, currency: 'USD' }];
  const view = await boot({
    answer: (endpoint) => (endpoint === `/api/ops/commissions/periods/${PERIOD}`
      ? { ...plain(PERIOD_VIEW), groups } : undefined),
  });
  const text = allText(view.content);
  assert.match(text, /EUR\s3\.40/);
  assert.match(text, /USD\s1\.70/);
  assert.doesNotMatch(text, /5\.10/, 'the two currencies were added together');
});

/* --------------------------------------------------------- agreements */

const typeRate = (view, value) => {
  const input = view.doc.getElementById('commissionsRate');
  input.value = value;
  input.dispatch('input');
  return input;
};

test('Publish carries the typed terms to the agreement, and only after the dialog is confirmed', async () => {
  const view = await boot({
    search: '?view=agreements&agreement=311',
    answer: (endpoint, o) => (o.method === 'POST' ? { agreement: {} } : undefined),
  });
  typeRate(view, '18');
  const publish = buttons(view.content).find((b) => /^Publish v3/.test(allText(b)));
  assert.ok(publish, 'no Publish button for the changed terms');
  assert.deepEqual(writes(view), []);
  publish.dispatch('click');
  assert.deepEqual(writes(view), [], 'publishing happened before the confirmation');
  const box = dialogOf(view);
  buttons(box).find((b) => /^Publish v3/.test(allText(b))).dispatch('click');
  await settle();
  const sent = writes(view);
  assert.equal(sent.length, 1);
  assert.equal(sent[0].endpoint, '/api/ops/commissions/agreements/311/versions');
  assert.equal(sent[0].body.kind, 'percent_of_net');
  assert.equal(sent[0].body.rateBps, 1800);
});

test('The draft-terms read paints the last answer asked for, not the last to arrive', async () => {
  const pending = [];
  const view = await boot({
    search: '?view=agreements&agreement=311',
    answer: (endpoint, o) => {
      if (/\/preview$/.test(endpoint)) return new Promise((resolve) => pending.push({ resolve, query: o.query }));
      return undefined;
    },
  });
  typeRate(view, '18');
  typeRate(view, '19');
  assert.equal(pending.length, 2);
  assert.equal(pending[0].query.rateBps, 1800);
  assert.equal(pending[1].query.rateBps, 1900);
  pending[1].resolve({ ...PREVIEW, draft: [{ amountMinor: 999, currency: 'USD' }] });
  await settle();
  pending[0].resolve({ ...PREVIEW, draft: [{ amountMinor: 111, currency: 'USD' }] });
  await settle();
  const text = allText(view.content);
  assert.match(text, /USD\s9\.99/, 'the newest answer was not drawn');
  assert.doesNotMatch(text, /USD\s1\.11/, 'a stale answer overwrote the newest one');
});

test('An answer for older terms that lands while newer terms wait out the debounce is not painted under them', async () => {
  const pending = [];
  const view = await boot({
    search: '?view=agreements&agreement=311',
    answer: (endpoint, o) => (/\/preview$/.test(endpoint) ? new Promise((resolve) => pending.push({ resolve, query: o.query })) : undefined),
  });
  const queued = [];
  view.window.setTimeout = (fn) => { queued.push(fn); return queued.length; };
  typeRate(view, '18');
  queued.shift()();
  typeRate(view, '19');
  pending[0].resolve({ ...PREVIEW, draft: [{ amountMinor: 111, currency: 'USD' }] });
  await settle();
  assert.doesNotMatch(allText(view.content), /USD\s1\.11/, 'the answer for 18% was painted under 19%');
  queued.shift()();
  pending[1].resolve({ ...PREVIEW, draft: [{ amountMinor: 999, currency: 'USD' }] });
  await settle();
  assert.match(allText(view.content), /USD\s9\.99/);
});

test('The draft-terms preview is a label, the new amount large and the accrued amount quiet, not pills', async () => {
  const view = await boot({ search: '?view=agreements&agreement=311' });
  typeRate(view, '18');
  await settle();
  const one = (cls) => findAll(view.content, (n) => hasClass(n, cls));
  assert.equal(one('cm-at').length, 1);
  assert.match(allText(one('cm-at')[0]), /^On [A-Z][a-z]+ \d{4}\u2019s 5 counted athletes/);
  assert.equal(allText(one('cm-at-v')[0]), 'USD 10.80');
  assert.equal(allText(one('cm-at-sub')[0]), 'v2 accrued USD 8.55');
  assert.equal(allText(one('cm-diff-note')[0]), 'Applies from the first month after the club accepts');
  const pills = findAll(view.content, (n) => hasClass(n, 'pill') && /USD|counted athlete|Applies from/.test(allText(n)));
  assert.deepEqual(pills.map((n) => allText(n)), [], 'money or a sentence was drawn as a pill');
});

test('A decided group says who decided it and when, and nothing when the server sent neither', async () => {
  const view = await boot();
  const decided = findAll(view.content, (n) => n.getAttribute('id') === 'commissionsDecided')[0];
  const text = allText(decided);
  assert.match(text, /Last decision by sam\.whitlock@example\.invalid \u00b7 [A-Z][a-z]{2} 11/);
  assert.match(text, /Last decision by rhea\.okafor@example\.invalid \u00b7 [A-Z][a-z]{2} 14/);
  assert.equal(text.match(/[A-Z][a-z]{2} 14/g).length, 1, 'the date of the rejection was written twice');

  const bare = plain(PERIOD_VIEW.groups).map((g) => { delete g.decidedBy; delete g.decidedAt; return g; });
  const old = await boot({
    answer: (endpoint) => (endpoint === `/api/ops/commissions/periods/${PERIOD}` ? { ...plain(PERIOD_VIEW), groups: bare } : undefined),
  });
  const oldText = allText(findAll(old.content, (n) => n.getAttribute('id') === 'commissionsDecided')[0]);
  assert.doesNotMatch(oldText, /Last decision|undefined|null/);
});

test('A group with an approval and a rejection is never labelled with the group\u2019s state: decidedBy is only the latest decision', async () => {
  const groups = plain(PERIOD_VIEW.groups);
  Object.assign(groups[1], { states: { approved: 1, rejected: 1 }, decidedBy: 'rhea.okafor@example.invalid' });
  const view = await boot({
    answer: (endpoint) => (endpoint === `/api/ops/commissions/periods/${PERIOD}` ? { ...plain(PERIOD_VIEW), groups } : undefined),
  });
  const text = allText(findAll(view.content, (n) => n.getAttribute('id') === 'commissionsDecided')[0]);
  assert.match(text, /Last decision by rhea\.okafor@example\.invalid/);
  assert.doesNotMatch(text, /Approved by|Rejected by/, 'a decision was named after the group\u2019s overall state');
});

test('The drill-down names the coach of each accrual, a dash for a promo, and no Coach column when none is named', async () => {
  const view = await boot();
  buttonLabelled(view.content, 'Show accruals for ' + COSTA).dispatch('click');
  const drill = findAll(view.content, (n) => hasClass(n, 'cm-drill'))[0];
  const heads = findAll(drill, (n) => n.tagName.toLowerCase() === 'th').map((n) => allText(n));
  assert.ok(heads.includes('Coach'), 'no Coach column although accruals name a coach');
  const rows = findAll(drill, (n) => n.tagName.toLowerCase() === 'tr' && n.parentNode.tagName.toLowerCase() === 'tbody');
  const cells = (row) => findAll(row, (n) => n.tagName.toLowerCase() === 'td').map((n) => allText(n));
  const coachCell = (row) => cells(row)[heads.indexOf('Coach')];
  const promo = rows.find((r) => cells(r).includes('ath_4104'));
  assert.equal(coachCell(promo), '\u2014');
  assert.equal(coachCell(rows.find((r) => cells(r).includes('ath_4101'))), 'coach_501');

  const groups = plain(PERIOD_VIEW.groups);
  groups[0].accruals.forEach((a) => { delete a.coachRef; });
  const old = await boot({
    answer: (endpoint) => (endpoint === `/api/ops/commissions/periods/${PERIOD}` ? { ...plain(PERIOD_VIEW), groups } : undefined),
  });
  buttonLabelled(old.content, 'Show accruals for ' + COSTA).dispatch('click');
  const oldHeads = findAll(findAll(old.content, (n) => hasClass(n, 'cm-drill'))[0], (n) => n.tagName.toLowerCase() === 'th').map((n) => allText(n));
  assert.ok(!oldHeads.includes('Coach'), 'a Coach column was drawn with no coach to show');
});

test('The Who filter lists the people the audit read returns, after it returns', async () => {
  const view = await boot({ search: '?view=audit' });
  const options = findAll(view.doc.getElementById('commissionsActor'), (n) => n.tagName.toLowerCase() === 'option').map((n) => n.getAttribute('value'));
  assert.deepEqual(options, ['', 'rhea.okafor@example.invalid', 'sam.whitlock@example.invalid']);
});

test('A group that only carries a refund is a netting line, not a cancelled group, and is not counted as decided', async () => {
  const groups = plain(PERIOD_VIEW.groups);
  groups.push({
    payee: groups[0].payee, agreement: { id: 311, version: 1, kind: 'percent_of_net', rateBps: 1200, amountMinor: null },
    count: 0, totals: [{ amountMinor: -200, currency: 'USD' }], decidedBy: null, decidedAt: null, states: {}, ineligible: {}, accruals: [],
    netted: [{ accrualId: 88, amountMinor: -200, currency: 'USD', fromPeriod: EARLIER, storeEvent: { type: 'revocation', at: '2020-01-01T00:00:00.000Z' } }],
  });
  const view = await boot({ answer: periodWith(groups) });
  const decided = allText(findAll(view.content, (n) => n.getAttribute('id') === 'commissionsDecided')[0]);
  assert.match(decided, /Refund nets here/);
  assert.match(decided, /\u2212USD\s2\.00/);
  assert.doesNotMatch(decided, /Cancelled/, 'a refund-only group was called cancelled');
  assert.match(allText(view.content), /2\s*of 3 decided/, 'the refund line was counted as a decided group');
});

/* --------------------------------------------------------------- audit */

test('The audit trail shows the actor as the server sent it; the transport masks every other address', async () => {
  const dom = makeDom({ tokens: TOKENS, runTimers: false, href: 'https://ops.example.invalid/ops/commissions.html' });
  const body = dom.element('body');
  dom.root.appendChild(body);
  dom.doc.body = body;
  dom.window.sessionStorage.setItem('ops-access', JSON.stringify({ token: 'stub-access', expiresAt: Date.now() + 86_400_000, s: 1 }));
  const answers = {
    '/api/ops/commissions/audit': AUDIT,
    '/api/ops/commissions/reversals': { ...REVERSALS, note: 'Mail sam.whitlock@example.invalid' },
    [`/api/ops/commissions/periods/${PERIOD}`]: {
      ...PERIOD_VIEW,
      groups: PERIOD_VIEW.groups.map((g) => ({ ...g, accruals: [], note: 'Mail sam.whitlock@example.invalid' })),
    },
  };
  dom.window.OpsApi = {
    OpsApiError: function OpsApiError() {},
    request: (path) => Promise.resolve(JSON.parse(JSON.stringify(answers[path.replace(/\?.*$/, '')]))),
  };
  dom.window.OpsApi.OpsApiError.prototype = Object.create(Error.prototype);
  vm.createContext(dom.window);
  vm.runInContext(REGISTRY_SRC, dom.window, { filename: 'pane-registry.js' });
  vm.runInContext(SESSION_SRC, dom.window, { filename: 'session.js' });

  const audit = await dom.window.OpsSession.call('/api/ops/commissions/audit');
  assert.equal(audit.events[0].actor, 'rhea.okafor@example.invalid', 'the actor of a decision was masked');
  const other = await dom.window.OpsSession.call('/api/ops/commissions/reversals');
  assert.doesNotMatch(other.note, /sam\.whitlock@example\.invalid/, 'an address outside the allowed path was not masked');

  const month = await dom.window.OpsSession.call(`/api/ops/commissions/periods/${PERIOD}?x=1`);
  assert.equal(month.groups[1].decidedBy, 'sam.whitlock@example.invalid', 'the operator who decided a group was masked');
  assert.doesNotMatch(month.groups[1].note, /sam\.whitlock@example\.invalid/, 'another field on the month was not masked');
});
