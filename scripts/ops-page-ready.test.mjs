import assert from 'node:assert/strict';
import test from 'node:test';
import vm from 'node:vm';
import { pageReadiness } from './ops-page-ready.mjs';

function connection() {
  const listeners = [];
  const document = {
    readyState: 'complete',
    fonts: { status: 'loaded', size: 2 },
    body: { innerHTML: '<main>settled</main>' },
  };
  const cdp = {
    document,
    emit(method, params) { for (const listener of listeners) listener({ method, params }); },
    on(listener) { listeners.push(listener); },
    async send(method, params) {
      if (method === 'Network.enable') return {};
      assert.equal(method, 'Runtime.evaluate');
      try {
        return { result: { value: vm.runInNewContext(params.expression, { document }) } };
      } catch (error) {
        return { exceptionDetails: { text: error.message } };
      }
    },
  };
  return cdp;
}

test('readiness waits for response bodies, fonts and a stable rendered document', async () => {
  const cdp = connection();
  const ready = await pageReadiness(cdp);
  cdp.document.readyState = 'loading';
  let finished = false;
  const waiting = ready({ timeoutMs: 5000 }).then(() => { finished = true; });
  await new Promise((resolve) => setTimeout(resolve, 300));
  assert.equal(finished, false, 'a loading document cannot be measured');
  cdp.emit('Network.requestWillBeSent', { requestId: 'data' });
  cdp.document.readyState = 'complete';
  await new Promise((resolve) => setTimeout(resolve, 300));
  assert.equal(finished, false, 'a response body still in flight cannot be measured');
  cdp.document.fonts.status = 'loading';
  cdp.emit('Network.loadingFinished', { requestId: 'data' });
  await new Promise((resolve) => setTimeout(resolve, 300));
  assert.equal(finished, false, 'font loading cannot be measured as settled');
  cdp.document.fonts.status = 'loaded';
  for (let i = 0; i < 4; i++) {
    cdp.document.body.innerHTML = `<main>draw ${i}</main>`;
    await new Promise((resolve) => setTimeout(resolve, 60));
    assert.equal(finished, false, 'a changing document cannot be measured as settled');
  }
  await waiting;
  assert.equal(finished, true);
  finished = false;
  const quiet = ready().then(() => { finished = true; });
  await new Promise((resolve) => setTimeout(resolve, 130));
  cdp.emit('Network.requestWillBeSent', { requestId: 'quick' });
  cdp.emit('Network.loadingFinished', { requestId: 'quick' });
  await new Promise((resolve) => setTimeout(resolve, 130));
  assert.equal(finished, false, 'a read between DOM samples restarts the quiet window');
  await quiet;
});

test('readiness fails closed on a hung read and resets requests across documents', async () => {
  const cdp = connection();
  const ready = await pageReadiness(cdp);
  cdp.emit('Network.requestWillBeSent', { requestId: 'old' });
  await assert.rejects(ready({ timeoutMs: 300 }), /did not settle/);
  cdp.emit('Page.frameNavigated', { frame: { parentId: 'parent' } });
  await assert.rejects(ready({ timeoutMs: 300 }), /did not settle/, 'a subframe cannot reset the document');
  cdp.emit('Page.frameNavigated', { frame: {} });
  await ready({ timeoutMs: 1000 });
  cdp.emit('Network.requestWillBeSent', { requestId: 'failed' });
  cdp.emit('Network.loadingFailed', { requestId: 'failed' });
  await ready({ timeoutMs: 1000 });
});

test('readiness propagates a failed page probe instead of declaring it ready', async () => {
  const cdp = connection();
  const ready = await pageReadiness(cdp);
  Object.defineProperty(cdp.document, 'body', { get() { throw new Error('probe failed'); } });
  await assert.rejects(ready(), /probe failed/);
});
