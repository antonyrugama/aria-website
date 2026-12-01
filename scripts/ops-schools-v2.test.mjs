/* Unit tests for ops/assets/pane-schools.js — the Schools pane.

   What is worth pinning here is a set of things a screenshot cannot show and a
   headless-Chrome overflow check cannot see: what the pane SENDS, and what it
   refuses to claim.

     - publishing is gated by a tick, and the write carries the version the
       operator was looking at;
     - administrator changes carry the chosen account and version, and detail
       writes wait for the refreshed version;
     - a school is created unpublished, and an uncertain create replays the
       original body and key even after a later refusal;
     - a refusal is worded by the pane from the code, and a write that may have
       happened is never reported as one that did not;
     - a viewer is shown no write control;
     - a crest only ever reaches the page as a data: URL of a raster type, and
       a school without one keeps its initials;
     - the transport keeps the colour failures a 422 carries;
     - an id typed into the address bar never reaches a request path.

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
import { SCHOOL_ROWS, schoolDetail } from './ops-api-stub.mjs';

const OPS = new URL('../ops/', import.meta.url);
const read = (rel) => readFileSync(new URL(rel, OPS), 'utf8');

const REGISTRY_SRC = read('assets/pane-registry.js');
const ARIA_SRC = read('assets/aria.js');
const SHELL_SRC = read('assets/shell-pane-v2.js');
const JOBS_SRC = read('assets/job-actions-v2.js');
const PANE_SRC = read('assets/pane-schools.js');
const API_SRC = read('assets/api.js');

const TOKENS = {
  '--cyan': '#22D3EE', '--violet': '#A78BFA', '--emerald': '#34D399',
  '--amber': '#FBBF24', '--rose': '#FB7185', '--blue': '#60A5FA',
  '--line-2': '#1F2A36', '--ink': '#E6EDF3',
};

/* Values built inside the vm carry that realm's prototypes. */
const plain = (v) => JSON.parse(JSON.stringify(v));

/* A failure the way api.js hands one over. */
function apiError(status, code, extra) {
  return Object.assign(new Error(code), { name: 'OpsApiError', status, code, ...extra });
}

function buildPage(dom, body) {
  const el = (parent, tag, attrs = {}) => {
    const node = dom.element(tag);
    for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, v);
    parent.appendChild(node);
    return node;
  };
  body.setAttribute('data-pane', 'schools');
  body.className = 'is-booting';
  const boot = el(body, 'main', { class: 'gate gate-boot gate-center' });
  el(boot, 'h1', { class: 'sr' }).textContent = 'Aria Operations';
  el(body, 'main', { class: 'gate gate-failed gate-center', id: 'gateFailed', tabindex: '-1' });
  const appGate = el(body, 'div', { class: 'gate gate-app' });
  el(appGate, 'div', { id: 'app' });
}

const settle = async () => { for (let i = 0; i < 10; i += 1) await new Promise((r) => setImmediate(r)); };

/* Loads the page the way ops/schools.html loads it. `answer(endpoint, opts)`
   returns what the route would, or throws what api.js would. */
async function boot({ search = '', role = 'owner', answer, setup } = {}) {
  const calls = [];
  const dom = makeDom({
    tokens: TOKENS,
    href: 'https://ops.example.invalid/ops/schools.html' + search,
  });
  /* The pane draws a crest into a node only while the node is still on the
     page, and the stub does not carry isConnected. */
  const create = dom.doc.createElement;
  dom.doc.createElement = (tag) => {
    const el = create(tag);
    Object.defineProperty(el, 'isConnected', {
      get() { let n = el; while (n.parentNode) n = n.parentNode; return n === dom.root; },
    });
    return el;
  };
  const body = dom.element('body');
  dom.root.appendChild(body);
  dom.doc.body = body;
  buildPage(dom, body);

  const fallback = (endpoint) => {
    if (endpoint === '/api/ops/schools') return { schools: SCHOOL_ROWS, nextOffset: null };
    const m = /^\/api\/ops\/schools\/(\d+)$/.exec(endpoint);
    if (m) return schoolDetail(Number(m[1]));
    throw apiError(404, 'SCHOOL_NOT_FOUND');
  };

  dom.window.OpsTheme = { current: () => 'dark', toggle() {} };
  dom.window.OpsSession = {
    state: { admin: { displayName: 'Owner', email: 'owner@example.invalid', role } },
    boot: () => Promise.resolve({ admin: dom.window.OpsSession.state.admin }),
    call: (endpoint, opts) => {
      const o = opts || {};
      calls.push({ endpoint, method: o.method || 'GET', body: o.body, query: o.query, type: o.responseType });
      try {
        const out = answer ? answer(endpoint, o, calls) : undefined;
        if (out !== undefined) return out instanceof Promise ? out : Promise.resolve(out);
        return Promise.resolve(fallback(endpoint));
      } catch (err) { return Promise.reject(err); }
    },
    signOut: () => Promise.resolve(),
    role: () => role,
    hasRole: (roles) => !roles || roles.includes(role),
    daysLeft: () => 12,
  };

  vm.createContext(dom.window);
  if (setup) setup(dom.window);
  vm.runInContext(REGISTRY_SRC, dom.window, { filename: 'pane-registry.js' });
  vm.runInContext(ARIA_SRC, dom.window, { filename: 'aria.js' });
  vm.runInContext(SHELL_SRC, dom.window, { filename: 'shell-pane-v2.js' });
  vm.runInContext(JOBS_SRC, dom.window, { filename: 'job-actions-v2.js' });
  vm.runInContext(PANE_SRC, dom.window, { filename: 'pane-schools.js' });
  await settle();
  return { ...dom, body, calls, content: dom.doc.getElementById('content') };
}

const buttons = (root) => findAll(root, (n) => n.tagName.toLowerCase() === 'button');
const buttonNamed = (root, text) => buttons(root).find((b) => allText(b) === text);
const dialogOf = (view) => view.body.children.find((c) => c.getAttribute('role') === 'dialog');
const writes = (view) => view.calls.filter((c) => c.method !== 'GET' && c.endpoint !== '/api/ops/users/lookup');

/* A school that is not published, at version 3. */
const DRAFT = SCHOOL_ROWS.find((r) => !r.published).school;
const LIVE = SCHOOL_ROWS.find((r) => r.published).school;
const SEARCH_DRAFT = '?school=' + DRAFT.id;
const SEARCH_LIVE = '?school=' + LIVE.id;

/* ------------------------------------------------------------- publishing */

test('Publish stays disabled until the confirmation is ticked, and then sends the version that was on screen', async () => {
  const school = { ...DRAFT };
  const view = await boot({
    search: SEARCH_DRAFT,
    answer: (endpoint, o) => (o.method === 'PATCH'
      ? { school: { ...DRAFT, version: DRAFT.version + 1 }, contract: { contracted: true } }
      : endpoint === `/api/ops/schools/${DRAFT.id}` ? { ...schoolDetail(DRAFT.id), school } : undefined),
  });
  buttonNamed(view.content, 'Confirm contract and publish').dispatch('click');
  const box = dialogOf(view);
  assert.ok(box, 'the publish dialog did not open');
  const go = buttonNamed(box, 'Publish');
  const tick = findAll(box, (n) => n.getAttribute('type') === 'checkbox')[0];
  assert.equal(go.disabled, true, 'Publish is live before the contract is confirmed');
  go.dispatch('click');
  assert.deepEqual(writes(view), [], 'a write went out without the confirmation');

  assert.match(allText(box), new RegExp(`Publishing version v${school.version}\\b`));
  // Change the model independently of the refresh guard to test the dialog's snapshot.
  school.version += 1;
  tick.checked = true;
  tick.dispatch('change');
  assert.equal(go.disabled, false, 'ticking the box did not enable Publish');
  go.dispatch('click');
  await settle();

  const sent = writes(view);
  assert.equal(sent.length, 1);
  assert.equal(sent[0].method, 'PATCH');
  assert.equal(sent[0].endpoint, `/api/ops/schools/${DRAFT.id}/publication`);
  assert.deepEqual(plain(sent[0].body), { expectedVersion: DRAFT.version, published: true });
});

/* ----------------------------------------------------------------- refusals */

async function publishAndFail(err) {
  const view = await boot({
    search: SEARCH_DRAFT,
    answer: (endpoint, o) => { if (o.method === 'PATCH') throw err; return undefined; },
  });
  buttonNamed(view.content, 'Confirm contract and publish').dispatch('click');
  const box = dialogOf(view);
  const tick = findAll(box, (n) => n.getAttribute('type') === 'checkbox')[0];
  tick.checked = true;
  tick.dispatch('change');
  buttonNamed(box, 'Publish').dispatch('click');
  await settle();
  return view;
}

test('A 409 says the school changed, sends nothing again, and offers a reload', async () => {
  const view = await publishAndFail(apiError(409, 'SCHOOL_VERSION_CONFLICT'));
  const text = allText(view.content);
  assert.match(text, /This school changed since you opened it/);
  assert.match(text, new RegExp('version ' + DRAFT.version));
  assert.equal(writes(view).length, 1, 'the write was sent again behind the operator');
  assert.ok(buttonNamed(view.content, 'Reload school'), 'there is no way to reload');
  assert.equal(dialogOf(view), undefined, 'the dialog stayed open over a conflict');
});

test('A colour refusal names the field and the suggested colour, from the failures the server sent', async () => {
  const view = await publishAndFail(apiError(422, 'SCHOOL_CONTRAST_FAILED', {
    failures: [{ field: 'secondary', reason: 'light', suggestedColor: '#8a6d00' }],
  }));
  const text = allText(view.content);
  assert.match(text, /Second colour/);
  assert.match(text, /too light on white/);
  assert.match(text, /#8A6D00/, 'the suggested colour is missing or not normalised');
  assert.match(text, /cannot be published/);
});

test('A refusal of the session says nothing was changed and does not blame the school, whatever code it carries', async () => {
  for (const err of [apiError(403, 'SCHOOL_ACCESS_DENIED'), apiError(403, 'ops_unknown'), apiError(401, 'ops_unknown')]) {
    const view = await publishAndFail(err);
    const text = allText(view.content);
    assert.match(text, /Your session cannot change schools/, err.status + ' ' + err.code);
    assert.match(text, /Nothing was changed/, err.status + ' ' + err.code);
    assert.doesNotMatch(text, /changed since you opened it/);
  }
});

test('A write that may have gone through says it could not confirm, and never "nothing changed"', async () => {
  for (const err of [apiError(0, 'ops_unreachable'), apiError(503, 'ops_unknown')]) {
    const view = await publishAndFail(err);
    const text = allText(view.content);
    assert.match(text, /We could not confirm that/, 'status ' + err.status);
    assert.match(text, /may or may not have gone through/, 'status ' + err.status);
    assert.doesNotMatch(text, /Nothing was changed|Nothing changed/, 'status ' + err.status);
    assert.ok(buttonNamed(view.content, 'Reload school'));
  }
});

test('Unpublish sends the version on screen and says what it clears', async () => {
  const school = { ...LIVE };
  const view = await boot({
    search: SEARCH_LIVE,
    answer: (endpoint, o) => (o.method === 'PATCH'
      ? { school: { ...LIVE, version: LIVE.version + 1 }, contract: { contracted: false } }
      : endpoint === `/api/ops/schools/${LIVE.id}` ? { ...schoolDetail(LIVE.id), school } : undefined),
  });
  buttons(view.content).find((b) => /Unpublish/.test(allText(b))).dispatch('click');
  const box = dialogOf(view);
  assert.match(allText(box), /contract confirmation is cleared/i);
  assert.match(allText(box), new RegExp(`Unpublishing version v${school.version}\\b`));
  school.version += 1;
  buttonNamed(box, 'Unpublish').dispatch('click');
  await settle();
  assert.deepEqual(plain(writes(view).map((c) => c.body)), [{ expectedVersion: LIVE.version, published: false }]);
  assert.match(allText(view.content), /is not published/);
});

/* ------------------------------------------------------------------ viewers */

test('A viewer sees every school and no control that changes one', async () => {
  const list = await boot({ role: 'viewer' });
  assert.match(allText(list.content), new RegExp(SCHOOL_ROWS[0].school.name));
  assert.equal(findAll(list.content, (n) => /New school/.test(allText(n))).length, 0, 'a viewer was offered New school');

  const one = await boot({ role: 'viewer', search: SEARCH_DRAFT });
  const text = allText(one.content);
  assert.match(text, /You can see schools but not change them/);
  for (const label of ['Confirm contract and publish']) {
    assert.equal(buttonNamed(one.content, label), undefined, label + ' is drawn for a viewer');
  }
  assert.equal(buttons(one.content).filter((b) => /Add administrator|Unpublish/.test(allText(b))).length, 0);

  const form = await boot({ role: 'viewer', search: '?new=1' });
  assert.equal(findAll(form.content, (n) => n.tagName.toLowerCase() === 'form').length, 0, 'a viewer was shown the form');
});

/* ----------------------------------------------------------- administrators */

const PICKED = { reference: 'usr-2291', maskedEmail: 'c***@example.invalid', state: { key: 'active', label: 'Active' }, tier: { label: 'Free' }, lastActiveAt: null };
const OTHER = { ...PICKED, reference: 'usr-739' };
const SHARED_EMAIL = 'shared@example.invalid';

async function findAccount(view, root = view.content, identifier = 'usr-2291') {
  view.doc.getElementById('schFindAccount1').value = identifier;
  view.doc.getElementById('schFindReason1').value = 'Setting up this school';
  buttonNamed(root, 'Find account').dispatch('click');
  await settle();
}

async function chooseAdministrator(view) {
  buttonNamed(view.content, 'Add administrator').dispatch('click');
  const box = dialogOf(view);
  const go = buttonNamed(box, 'Make administrator');
  await findAccount(view, box, SHARED_EMAIL);
  assert.equal(go.disabled, true, 'multiple lookup matches must not select an account automatically');
  const radio = findAll(box, (n) => n.getAttribute('type') === 'radio' && n.getAttribute('value') === OTHER.reference)[0];
  radio.checked = true;
  radio.dispatch('change');
  assert.equal(go.disabled, false);
  go.dispatch('click');
  await settle();
}

const lookupMatches = { data: { matches: [PICKED, OTHER], recorded: true } };

for (const [school, published] of [[DRAFT, false], [LIVE, true]]) {
  const action = published ? 'Unpublish' : 'Publish';
  const label = published ? action : 'Confirm contract and publish';
  test(`Adding an administrator waits for detail refresh before ${action.toLowerCase()}`, async () => {
    const path = `/api/ops/schools/${school.id}`;
    const detail = { ...schoolDetail(school.id), school: { ...school, version: 3 } };
    const afterPut = { ...detail.school, version: 4 };
    const refreshed = { ...afterPut, version: 5, displayName: 'Updated name' };
    let loaded = false;
    let sendDetail;
    const delayed = new Promise((resolve) => { sendDetail = resolve; });
    const view = await boot({
      search: '?school=' + school.id,
      answer: (endpoint, o) => {
        if (endpoint === '/api/ops/users/lookup') return lookupMatches;
        if (o.method === 'PUT') return { school: afterPut };
        if (o.method === 'PATCH') return { school: { ...refreshed, version: 6 }, contract: { contracted: !published } };
        if (endpoint === path) {
          if (loaded) return delayed;
          loaded = true;
          return detail;
        }
        return undefined;
      },
    });

    await chooseAdministrator(view);
    const lookup = view.calls.find((c) => c.endpoint === '/api/ops/users/lookup');
    assert.deepEqual(plain({ method: lookup.method, body: lookup.body }), {
      method: 'POST', body: { identifier: SHARED_EMAIL, reason: 'Setting up this school', scope: 'all' },
    });
    assert.deepEqual(plain(writes(view)), [
      { method: 'PUT', endpoint: `${path}/administrator`, body: { expectedVersion: detail.school.version, administratorUserId: 739 } },
    ]);
    assert.equal(view.calls.filter((c) => c.endpoint === path && c.method === 'GET').length, 2, 'missing detail refresh');
    assert.equal(dialogOf(view), undefined);
    assert.match(allText(view.content), /version 3\b/);
    for (const text of [label, 'Add administrator']) {
      const control = buttonNamed(view.content, text);
      assert.equal(control.disabled, true, `${text} is enabled while the detail read is pending`);
      control.dispatch('click');
      assert.equal(dialogOf(view), undefined, `${text} opened before the detail read landed`);
    }

    sendDetail({ ...detail, school: refreshed, administrators: [{ userId: 739, capabilities: ['school:branding'] }] });
    await settle();
    assert.match(allText(view.content), /Updated name/);
    assert.match(allText(view.content), /1 of 7 school permissions/);
    assert.equal(buttonNamed(view.content, 'Add administrator').disabled, false);
    buttonNamed(view.content, label).dispatch('click');
    const box = dialogOf(view);
    assert.match(allText(box), /(?:Publ|Unpubl)ishing version v5\b/);
    if (!published) {
      const tick = findAll(box, (n) => n.getAttribute('type') === 'checkbox')[0];
      tick.checked = true;
      tick.dispatch('change');
    }
    buttonNamed(box, action).dispatch('click');
    await settle();
    assert.deepEqual(plain(writes(view)[1]), {
      method: 'PATCH', endpoint: `${path}/publication`, body: { expectedVersion: 5, published: !published },
    });
  });
}

test('A stale administrator assignment offers a reload without retrying the write', async () => {
  const path = `/api/ops/schools/${DRAFT.id}`;
  const view = await boot({
    search: SEARCH_DRAFT,
    answer: (endpoint, o, calls) => {
      if (endpoint === '/api/ops/users/lookup') return lookupMatches;
      if (o.method === 'PUT') throw apiError(409, 'SCHOOL_VERSION_CONFLICT');
      if (endpoint === path && calls.filter((c) => c.endpoint === path).length > 1) {
        return { ...schoolDetail(DRAFT.id), school: { ...DRAFT, version: 14 } };
      }
      return undefined;
    },
  });
  await chooseAdministrator(view);
  assert.match(allText(view.content), /This school changed since you opened it/);
  assert.doesNotMatch(allText(view.content), /Administrator added/);
  buttonNamed(view.content, 'Reload school').dispatch('click');
  await settle();
  assert.match(allText(view.content), /version 14\b/);
  assert.equal(writes(view).length, 1, 'reloading retried the administrator assignment');
});

test('An invalid administrator lookup shows the account guidance and leaves assignment disabled', async () => {
  const message = 'Enter a full email address, an account id, or a usr- reference.';
  const view = await boot({
    search: SEARCH_DRAFT,
    answer: (endpoint) => {
      if (endpoint === '/api/ops/users/lookup') throw apiError(400, 'ops_users_identifier_invalid', { message });
      return undefined;
    },
  });
  buttonNamed(view.content, 'Add administrator').dispatch('click');
  const box = dialogOf(view);
  await findAccount(view, box, 'not-an-identifier');
  assert.ok(allText(box).includes(message), 'the lookup lost the API identifier guidance');
  assert.equal(buttonNamed(box, 'Make administrator').disabled, true);
});

const INELIGIBLE_LINE = 'This account can\u2019t be a school administrator. Choose an active coach account for someone 18 or older.';

test('An administrator the server calls ineligible shows that line in the dialog, not the session refusal', async () => {
  const view = await boot({
    search: SEARCH_DRAFT,
    answer: (endpoint, o) => {
      if (endpoint === '/api/ops/users/lookup') return lookupMatches;
      if (o.method === 'PUT') throw apiError(403, 'SCHOOL_ADMINISTRATOR_INELIGIBLE');
      return undefined;
    },
  });
  await chooseAdministrator(view);
  const box = dialogOf(view);
  assert.ok(box, 'the dialog closed, so the operator cannot choose another account');
  assert.ok(allText(box).includes(INELIGIBLE_LINE), 'the ineligible line is missing from the dialog');
  assert.doesNotMatch(allText(view.content) + allText(box), /Your session cannot change schools/);
  assert.equal(writes(view).length, 1);
  assert.equal(buttonNamed(box, 'Make administrator').disabled, true, 'the refused account is still chosen');
});

/* ------------------------------------------------------------------- create */

async function fillAndSubmit(view) {
  const byId = (id) => view.doc.getElementById(id);
  const names = findAll(view.content, (n) => n.tagName.toLowerCase() === 'input').map((n) => n.getAttribute('id'));
  assert.ok(names.length >= 4, 'the form drew ' + names.length + ' inputs');
  const [name, display] = names;
  byId(name).value = 'Northfield Academy';
  byId(display).value = 'Northfield';
  const radio = findAll(view.content, (n) => n.getAttribute('type') === 'radio')[0];
  radio.checked = true;
  radio.dispatch('change');
  findAll(view.content, (n) => n.tagName.toLowerCase() === 'form')[0].dispatch('submit');
  await settle();
}

async function bootForm(failures, hold = {}) {
  let n = 0;
  return boot({
    search: '?new=1',
    answer: (endpoint, o) => {
      if (endpoint === '/api/ops/users/lookup') return hold.lookup || { data: { matches: [PICKED], recorded: true } };
      if (endpoint === '/api/ops/schools' && o.method === 'POST') {
        const f = failures[Math.min(n, failures.length - 1)];
        n += 1;
        if (f) throw f;
        return { school: { ...DRAFT, id: 77 }, contract: { contracted: false } };
      }
      return undefined;
    },
  });
}

test('A new school is created unpublished, with an empty welcome, and the same request id on every unsure retry', async () => {
  const view = await bootForm([apiError(201, 'ops_bad_response'), apiError(503, 'ops_unknown'), apiError(0, 'ops_unreachable'), null]);
  await findAccount(view);
  await fillAndSubmit(view);
  await fillAndSubmit(view);
  await fillAndSubmit(view);
  await fillAndSubmit(view);
  const posts = writes(view);
  assert.equal(posts.length, 4, 'the form did not send four times');
  for (const p of posts) {
    assert.equal(p.body.published, false, 'a school was created published');
    assert.deepEqual(plain(p.body.welcome), { es: '', en: '', pt: '' });
    assert.equal(p.body.administratorUserId, 2291);
  }
  assert.equal(new Set(posts.map((p) => p.body.requestId)).size, 1,
    'an unsure retry was sent as a new request, so it can create a second school');
  assert.match(posts[0].body.requestId, /^[0-9a-f-]{36}$/);
});

test('A refusal that created nothing makes the next try a new request', async () => {
  const view = await bootForm([apiError(422, 'SCHOOL_CONTRAST_FAILED', { failures: [{ field: 'primary', reason: 'dark', suggestedColor: '#3366CC' }] }), null]);
  await findAccount(view);
  await fillAndSubmit(view);
  assert.match(allText(view.content), /Use #3366CC/, 'the suggested colour is not offered');
  await fillAndSubmit(view);
  const posts = writes(view);
  assert.equal(posts.length, 2);
  assert.notEqual(posts[0].body.requestId, posts[1].body.requestId,
    'a corrected retry reused the request id the server already saw');
});

test('An ineligible administrator on create shows that line, not the session refusal, and the next try is a new request', async () => {
  const hold = {};
  const view = await bootForm([apiError(403, 'SCHOOL_ADMINISTRATOR_INELIGIBLE'), null], hold);
  await findAccount(view);
  await fillAndSubmit(view);
  const text = allText(view.content);
  assert.doesNotMatch(text, /Your session cannot change schools/);
  assert.doesNotMatch(text, /A school may already exist/);
  /* Focus lands on the account input, so the refusal has to be on screen and
     be what that input is described by: allText also counts hidden nodes. */
  const input = view.doc.activeElement;
  assert.equal(input && input.getAttribute('id'), 'schFindAccount1', 'focus did not return to the account input');
  const described = view.doc.getElementById(input.getAttribute('aria-describedby'));
  assert.ok(described, 'the account input is not described by the refusal');
  assert.equal(input.getAttribute('aria-invalid'), 'true', 'the account input is not marked invalid');
  assert.equal(allText(described), INELIGIBLE_LINE, 'the input is described by something other than the ineligible line');
  for (let n = described; n && n !== view.root; n = n.parentNode) {
    assert.ok(!n.hidden, 'the ineligible line is on the page but hidden, so staff and screen readers get no reason');
  }
  assert.ok(buttonNamed(view.content, 'Create school'), 'the form is not ready for another account');
  /* Typing a different account must clear the refusal at once, while the
     next lookup is still pending, not when that lookup comes back. */
  let release;
  hold.lookup = new Promise((resolve) => { release = resolve; });
  input.value = 'usr-739';
  input.dispatch('input');
  await settle();
  /* Typing alone clears it: checked before Find account is pressed. */
  assert.equal(input.getAttribute('aria-describedby'), null, 'the refusal still describes the input after typing, before Find account');
  assert.equal(input.getAttribute('aria-invalid'), null, 'the input is still marked invalid after typing, before Find account');
  assert.ok(described.hidden && allText(described) === '', 'the old refusal is still visible after typing, before Find account');
  view.doc.getElementById('schFindReason1').value = 'Setting up this school';
  buttonNamed(view.content, 'Find account').dispatch('click');
  await settle();
  assert.equal(view.calls.filter((c) => c.endpoint === '/api/ops/users/lookup').length, 2, 'the second lookup was not sent');
  assert.equal(input.getAttribute('aria-describedby'), null, 'the refusal still describes the input while the next lookup is pending');
  assert.equal(input.getAttribute('aria-invalid'), null, 'the input is still marked invalid while the next lookup is pending');
  assert.ok(described.hidden && allText(described) === '', 'the old refusal is still visible while the next lookup is pending');
  release({ data: { matches: [PICKED], recorded: true } });
  await settle();
  assert.equal(input.getAttribute('aria-describedby'), null, 'the refusal still describes the input after the operator moved on');
  await fillAndSubmit(view);
  const [first, second] = writes(view);
  assert.notEqual(first.body.requestId, second.body.requestId, 'a different administrator reused the refused request id');
});

const contrastRefusal = () => apiError(422, 'SCHOOL_CONTRAST_FAILED', {
  failures: [{ field: 'primary', reason: 'dark', suggestedColor: '#3366CC' }],
});

test('Editing the colour after a committed create loses its response cannot create a second school', async () => {
  const records = new Map();
  const view = await boot({
    search: '?new=1',
    answer: (endpoint, o) => {
      if (endpoint === '/api/ops/users/lookup') return { data: { matches: [PICKED], recorded: true } };
      if (endpoint !== '/api/ops/schools' || o.method !== 'POST') return undefined;
      // The API checks contrast before checking the request key.
      if (o.body.colors.primary === '#010101') throw contrastRefusal();
      const prior = records.get(o.body.requestId);
      if (prior) {
        if (JSON.stringify(prior.body) !== JSON.stringify(o.body)) throw apiError(409, 'SCHOOL_SETUP_REQUEST_CONFLICT');
        return prior.result;
      }
      const result = { school: { ...DRAFT, id: 76 + records.size } };
      records.set(o.body.requestId, { body: plain(o.body), result });
      if (records.size === 1) throw apiError(0, 'ops_unreachable');
      return result;
    },
  });
  await findAccount(view);
  await fillAndSubmit(view);
  const colour = view.doc.getElementById('schPrimary');
  const wasLocked = colour.disabled;
  colour.value = '#010101';
  colour.dispatch('input');
  await fillAndSubmit(view);
  const suggestion = buttonNamed(view.content, 'Use #3366CC');
  if (suggestion) {
    suggestion.dispatch('click');
    await fillAndSubmit(view);
  }
  assert.equal(records.size, 1, 'the corrected retry created a duplicate school after a lost response');
  assert.equal(wasLocked, true, 'the form let the operator edit a pending request');
  assert.equal(suggestion, undefined, 'the edited colour reached contrast validation');
  const [original, replay] = writes(view);
  assert.deepEqual(plain(replay.body), plain(original.body), 'retry did not replay the exact original request');
});

test('A later validation refusal does not discard an uncertain create', async () => {
  const view = await bootForm([apiError(0, 'ops_unreachable'), contrastRefusal(), null]);
  await findAccount(view);
  await fillAndSubmit(view);
  await fillAndSubmit(view);
  assert.ok(buttonNamed(view.content, 'Retry original request'));
  assert.match(allText(view.content), /A school may already exist from the first try/);
  assert.doesNotMatch(allText(view.content), /Nothing was created/);
  await fillAndSubmit(view);
  const [original, refused, replay] = writes(view);
  assert.deepEqual(plain(refused.body), plain(original.body));
  assert.deepEqual(plain(replay.body), plain(original.body), 'a later refusal changed the pending key or body');
});

/* ------------------------------------------------------------------- crests */

const logoOf = (r) => '/api/public/schools/' + r.school.id + '/logo?version=' + r.school.version;

async function bootCrests(blobFor) {
  const rows = SCHOOL_ROWS.map((r, i) => ({
    ...r, school: { ...r.school, crestUrl: i < 3 ? logoOf(r) : null },
  }));
  const view = await boot({
    setup: (window) => {
      window.FileReader = class {
        readAsDataURL(blob) {
          Promise.resolve().then(() => { this.result = 'data:' + blob.type + ';base64,AAAA'; this.onload(); });
        }
      };
    },
    answer: (endpoint, o) => {
      if (endpoint === '/api/ops/schools') return { schools: rows, nextOffset: null };
      if (o.responseType === 'blob') return blobFor(endpoint);
      return undefined;
    },
  });
  return { view, rows };
}

test('Crests request their row version and only raster data: URLs reach the page', async () => {
  const { view, rows } = await bootCrests((endpoint) => {
    if (endpoint.includes('/' + SCHOOL_ROWS[0].school.id + '/')) return { type: 'image/png', size: 1200 };
    if (endpoint.includes('/' + SCHOOL_ROWS[1].school.id + '/')) return { type: 'image/svg+xml', size: 400 };
    throw apiError(404, 'SCHOOL_LOGO_NOT_FOUND');
  });
  const imgs = findAll(view.content, (n) => n.tagName.toLowerCase() === 'img');
  assert.equal(imgs.length, 1, 'the svg, the missing logo and the schools without one drew an image');
  assert.match(imgs[0].getAttribute('src'), /^data:image\/png;base64,/);
  const crests = findAll(view.content, (n) => n.className.split(/\s+/).includes('crest'));
  assert.equal(crests.length, SCHOOL_ROWS.length);
  const bare = crests.filter((c) => !findAll(c, (n) => n.tagName.toLowerCase() === 'img').length);
  assert.ok(bare.every((c) => /^[A-Z\u00c0-\u00dc]{1,2}$/.test(allText(c))),
    'a crest without an image has no initials: ' + bare.map(allText).join('|'));
  const logoCalls = view.calls.filter((c) => c.type === 'blob');
  assert.deepEqual(plain(logoCalls.map(({ endpoint, query }) => ({ endpoint, query }))),
    rows.filter(({ school }) => school.crestUrl).map(({ school }) => ({
      endpoint: `/api/ops/schools/${school.id}/logo`, query: { version: school.version },
    })), 'each crest request must carry the version of its school row');
});

test('A logo over 2 MB is not shown', async () => {
  const { view } = await bootCrests(() => ({ type: 'image/png', size: 2 * 1024 * 1024 + 1 }));
  assert.equal(findAll(view.content, (n) => n.tagName.toLowerCase() === 'img').length, 0);
});

/* ----------------------------------------------------------------- addresses */

test('An id that is not a plain positive integer never reaches a request path', async () => {
  for (const bad of ['0', '-1', '1e3', '12abc', '../x', '99999999999', '007x', '']) {
    const view = await boot({ search: '?school=' + encodeURIComponent(bad) });
    assert.deepEqual(view.calls.filter((c) => c.endpoint.startsWith('/api/ops/schools/')), [],
      'school=' + bad + ' was sent to the server');
    assert.match(allText(view.content), /not available here/, 'school=' + bad);
  }
});

/* ------------------------------------------------------------------ transport */

test('api.js keeps the colour failures a 422 carries, and drops anything that is not an object', async () => {
  const window = {
    location: { hostname: 'runwitharia.com' },
    async fetch() {
      return {
        ok: false,
        status: 422,
        async text() {
          return JSON.stringify({ error: { code: 'SCHOOL_CONTRAST_FAILED', failures: [
            { field: 'primary', reason: 'dark', suggestedColor: '#3366CC' }, 'junk', null,
          ] } });
        },
      };
    },
  };
  vm.runInNewContext(API_SRC, { window, URLSearchParams });
  const err = await window.OpsApi.request('/api/ops/schools', { method: 'POST', body: {} }).catch((e) => e);
  assert.equal(err.code, 'SCHOOL_CONTRAST_FAILED');
  assert.deepEqual(plain(err.failures), [{ field: 'primary', reason: 'dark', suggestedColor: '#3366CC' }]);
});
