// PostHog and Sentry forwarding (Round 35): what leaves MEH's server, and that it never carries personal details.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import * as event from '../functions/api/event.js';
import * as err from '../functions/api/err.js';
import { onRequest as middleware } from '../functions/api/_middleware.js';
import { parseStack, sentryEvent } from '../functions/api/_sentry.js';
import { sha256 } from '../functions/api/_lib.js';

function fakeD1(db) {
  return { prepare(sql) { const st = db.prepare(sql); let a = []; const api = {
    bind(...x) { a = x; return api; },
    async first() { const r = st.get(...a); return r === undefined ? null : r; },
    async all() { return { results: st.all(...a) }; },
    async run() { st.run(...a); return {}; }
  }; return api; } };
}
function world() {
  const db = new DatabaseSync(':memory:');
  db.exec(readFileSync(new URL('../functions/schema.sql', import.meta.url), 'utf8'));
  return { db, env: { DB: fakeD1(db) } };
}
// Capture what would be sent instead of sending it.
function capture() {
  const out = []; const real = globalThis.fetch;
  globalThis.fetch = async (url, opt) => { out.push({ url: String(url), headers: opt.headers, body: opt.body }); return new Response('{}'); };
  return { out, restore: () => { globalThis.fetch = real; } };
}
const waits = []; const waitUntil = (p) => waits.push(p);
const post = (path, body, extra = {}) => new Request('https://myearhertz.com' + path, { method: 'POST', headers: { 'content-type': 'application/json', 'CF-Connecting-IP': '203.0.113.7', ...extra }, body: JSON.stringify(body) });

test('play records go to PostHog with no IP, name or email; the device ID or "u"+account number only', async () => {
  const w = world(); const c = capture();
  try {
    await event.onRequestPost({ request: post('/api/event', { kind: 'run', visitor: 'v-123', src: 'direct', data: { mode: 'quiz', cat: 'pitch', score: 412.3 } }), env: w.env, waitUntil });
    await event.onRequestPost({ request: post('/api/event', { kind: 'room', visitor: 'v-123', data: { room: 'ear' } }), env: w.env, waitUntil });
    assert.equal((await event.onRequestPost({ request: post('/api/event', { kind: 'room', visitor: 'v', data: { room: '<script>' } }), env: w.env, waitUntil })).status, 400);
    const id = Number(w.db.prepare("INSERT INTO users (username, display, pass_salt, pass_hash, created) VALUES ('grady', 'Grady', 's', 'h', 0)").run().lastInsertRowid);
    w.db.prepare('INSERT INTO sessions (token_hash, user_id, expires) VALUES (?, ?, ?)').run(await sha256('tok'), id, Date.now() + 864e5);
    await event.onRequestPost({ request: post('/api/event', { kind: 'visit', visitor: 'v-123', src: 'site:instagram.com' }, { cookie: 'meh_session=tok' }), env: w.env, waitUntil });
  } finally { c.restore(); }
  assert.equal(c.out.length, 3);
  const evs = c.out.map((o) => JSON.parse(o.body));
  assert.ok(c.out.every((o) => o.url === 'https://us.i.posthog.com/i/v0/e/'));
  assert.deepEqual(evs.map((e) => e.event), ['run_finished', 'room_opened', 'visit']);
  assert.equal(evs[0].distinct_id, 'v-123'); assert.equal(evs[0].properties.score, 412.3);
  assert.equal(evs[1].properties.room, 'ear');
  assert.equal(evs[2].distinct_id, 'u1'); assert.equal(evs[2].properties.source, 'site:instagram.com');
  const all = JSON.stringify(evs);
  assert.ok(!all.includes('203.0.113.7') && !all.includes('grady') && !all.includes('Grady'), 'no IP, username or display name');
  assert.ok(evs.every((e) => e.properties.$geoip_disable === true && e.properties.$ip === null));
});

test('browser crash reports go to Sentry as technical details only', async () => {
  const w = world(); const c = capture();
  try {
    const stack = 'TypeError: x is undefined\n    at drawTuner (https://myearhertz.com/js/sec-tuner.js?v=2:120:7)\n    at loop (https://myearhertz.com/js/sec-tuner.js:200:3)';
    const r = await err.onRequestPost({ request: post('/api/err', { type: 'TypeError', message: 'x is undefined', stack, path: '/?src=ig&secret=1', browser: 'Mozilla/5.0 (iPhone)' }), env: w.env, waitUntil });
    assert.equal(r.status, 200);
  } finally { c.restore(); }
  assert.equal(c.out.length, 1);
  assert.match(c.out[0].url, /^https:\/\/o4512585878667264\.ingest\.us\.sentry\.io\/api\/4512585906257920\/envelope\/$/);
  const ev = JSON.parse(c.out[0].body.split('\n')[2]);
  assert.equal(ev.exception.values[0].type, 'TypeError');
  assert.deepEqual(ev.exception.values[0].stacktrace.frames.map((f) => [f.function, f.filename, f.lineno]), [['loop', '/js/sec-tuner.js', 200], ['drawTuner', '/js/sec-tuner.js', 120]]);
  assert.equal(ev.request.url, 'https://myearhertz.com/', 'query strings are dropped');
  assert.ok(!c.out[0].body.includes('203.0.113.7'));
});

test('Firefox stacks parse too; server errors are reported and answered with a plain message', async () => {
  assert.deepEqual(parseStack('render@https://myearhertz.com/js/app.js:5:9').map((f) => [f.function, f.filename, f.lineno, f.colno]), [['render', '/js/app.js', 5, 9]]);
  const c = capture();
  let res;
  try {
    res = await middleware({ request: new Request('https://myearhertz.com/api/save?x=1'), env: {}, waitUntil, next: async () => { throw new TypeError('boom'); } });
  } finally { c.restore(); }
  assert.equal(res.status, 500);
  const ev = JSON.parse(c.out[0].body.split('\n')[2]);
  assert.equal(ev.tags.where, 'server'); assert.equal(ev.exception.values[0].value, 'boom'); assert.equal(ev.request.url, 'https://myearhertz.com/api/save');
  assert.ok(sentryEvent({ message: 'x' }).event_id.length === 32);
});
