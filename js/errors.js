/* Crash reports (Round 35). Loaded first, so it also catches errors in the files after it. A report goes to MEH's own
   server (/api/err), which passes it to Sentry: the error, where in MEH's code it happened, the page path and the
   browser. No account, name, IP address or anything you typed. At most 10 different errors per visit. */
(function () {
  'use strict';
  const sent = new Set();
  let count = 0;
  function report(type, message, stack) {
    message = String(message || '').slice(0, 500);
    const key = type + '|' + message;
    if (!message || sent.has(key) || count >= 10) return;
    // Errors from browser extensions and other sites' scripts aren't MEH's to fix.
    if (/^(chrome|moz|safari)-extension:|Script error\.?$/i.test(String(stack || '') + message)) return;
    sent.add(key); count++;
    const body = JSON.stringify({ type: String(type || 'Error').slice(0, 80), message, stack: String(stack || '').slice(0, 4000), path: location.pathname, browser: navigator.userAgent.slice(0, 200) });
    try { fetch('/api/err', { method: 'POST', headers: { 'content-type': 'application/json' }, body, keepalive: true }).catch(() => {}); } catch (e) { /* offline */ }
  }
  window.addEventListener('error', (e) => {
    if (!e || (!e.error && !e.message)) return;   // a missing image or file, not a code error
    report((e.error && e.error.name) || 'Error', e.message || (e.error && e.error.message), e.error && e.error.stack);
  });
  window.addEventListener('unhandledrejection', (e) => {
    const r = e && e.reason;
    if (r && typeof r === 'object') report(r.name || 'UnhandledRejection', r.message || String(r), r.stack);
    else report('UnhandledRejection', String(r));
  });
  window.AT = window.AT || {};
  window.AT.reportError = (err, where) => report((err && err.name) || 'Error', (where ? where + ': ' : '') + ((err && err.message) || err), err && err.stack);
})();
