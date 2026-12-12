// Sentry (Round 35): crash reports, forwarded by MEH's own server so visitors' browsers never contact Sentry.
// A report holds only technical details: the error, where in MEH's code it happened, the page path (no query), the
// browser and the MEH version. No IP address (the request comes from Cloudflare), account, name or email.
export const SENTRY_DSN = 'https://d936849681b2b2af0eb98123b150289b@o4512585878667264.ingest.us.sentry.io/4512585906257920';
export const RELEASE = 'meh@2026-12-11';

function parseDsn(dsn) {
  const m = /^https:\/\/([^@]+)@([^/]+)\/(\d+)$/.exec(dsn);
  return m ? { key: m[1], host: m[2], project: m[3] } : null;
}
const hex32 = () => [...crypto.getRandomValues(new Uint8Array(16))].map((b) => b.toString(16).padStart(2, '0')).join('');

// "at fn (https://x/js/a.js:10:5)" (Chrome, Safari) or "fn@https://x/js/a.js:10:5" (Firefox) -> Sentry frames, oldest first.
export function parseStack(stack) {
  const frames = [];
  for (const line of String(stack || '').split('\n').slice(0, 40)) {
    const m = /^\s*at (?:(.+?) \()?(.+?):(\d+):(\d+)\)?\s*$/.exec(line) || /^\s*(.*?)@(.+?):(\d+):(\d+)\s*$/.exec(line);
    if (!m) continue;
    const file = m[2].replace(/^https?:\/\/[^/]+/, '').replace(/[?#].*$/, '');
    frames.push({ function: (m[1] || '?').slice(0, 120), filename: file.slice(0, 200), abs_path: file.slice(0, 200), lineno: +m[3], colno: +m[4], in_app: file.startsWith('/js/') || file.startsWith('/functions/') });
  }
  return frames.reverse();
}

// Builds a Sentry event from a browser report or a server error.
export function sentryEvent({ type = 'Error', message = '', stack = '', path = '', browser = '', where = 'browser', level = 'error' }) {
  const frames = parseStack(stack);
  return {
    event_id: hex32(),
    timestamp: Date.now() / 1000,
    platform: 'javascript',
    level,
    release: RELEASE,
    environment: 'production',
    tags: { where },
    request: path ? { url: 'https://myearhertz.com' + String(path).replace(/[?#].*$/, '').slice(0, 200) } : undefined,
    contexts: browser ? { browser: { name: String(browser).slice(0, 200) } } : undefined,
    exception: { values: [{ type: String(type).slice(0, 80), value: String(message).slice(0, 500), stacktrace: frames.length ? { frames } : undefined }] }
  };
}

export function sendSentry(env, waitUntil, ev) {
  const d = parseDsn(SENTRY_DSN);
  if (!d || (env && env.SENTRY_OFF)) return;
  const body = JSON.stringify({ event_id: ev.event_id, sent_at: new Date().toISOString(), dsn: SENTRY_DSN }) + '\n'
    + JSON.stringify({ type: 'event' }) + '\n' + JSON.stringify(ev) + '\n';
  const p = fetch(`https://${d.host}/api/${d.project}/envelope/`, {
    method: 'POST',
    headers: { 'content-type': 'application/x-sentry-envelope', 'x-sentry-auth': `Sentry sentry_version=7, sentry_key=${d.key}, sentry_client=meh-server/1.0` },
    body
  }).catch(() => {});
  if (waitUntil) waitUntil(p);
}
