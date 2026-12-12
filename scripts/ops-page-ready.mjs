/* The webfont sweep's readiness model, shared by the browser jobs: wait for
   complete reads, loaded fonts and a stable DOM rather than sleeping on every
   pane. Call once before navigating; call the returned waiter after load.
   The caller still proves the pane/state it expected and judges its result. */
export async function pageReadiness(cdp) {
  const pending = new Set();
  let activity = 0;
  cdp.on(({ method, params }) => {
    if (method === 'Network.requestWillBeSent') {
      pending.add(params.requestId);
      activity++;
    } else if (method === 'Network.loadingFinished' || method === 'Network.loadingFailed') {
      pending.delete(params.requestId);
      activity++;
    } else if (method === 'Page.frameNavigated' && !params.frame.parentId) {
      pending.clear();
      activity++;
    }
  });
  await cdp.send('Network.enable');
  return async function waitForPage({ timeoutMs = 30000 } = {}) {
    const deadline = Date.now() + timeoutMs;
    let previous = null;
    let since = 0;
    while (Date.now() < deadline) {
      const read = await cdp.send('Runtime.evaluate', {
        expression: `(() => {
          if (document.readyState !== 'complete' || !document.body
              || document.fonts.status !== 'loaded') return null;
          return document.body.innerHTML + '/' + document.fonts.size;
        })()`,
        returnByValue: true,
      });
      if (read.exceptionDetails) {
        throw new Error(read.exceptionDetails.exception?.description || read.exceptionDetails.text);
      }
      const fingerprint = read.result.value === null || pending.size
        ? null : activity + '/' + read.result.value;
      if (fingerprint === null || fingerprint !== previous) since = Date.now();
      else if (Date.now() - since >= 200) return;
      previous = fingerprint;
      await new Promise((resolve) => setTimeout(resolve, 50));
    }
    throw new Error(`The page did not settle within ${timeoutMs}ms (${pending.size} reads in flight)`);
  };
}
