// Day streaks on the server (functions/api/streak.js): counting rules and the endpoint.
// Run: node --test tests/streak.test.js
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import * as streak from '../functions/api/streak.js';
import { sha256 } from '../functions/api/_lib.js';
const { streakFrom, plausibleDay } = streak;

test('Snapchat rules: alive through today, broken by a whole missed day', () => {
  const days = ['2026-12-02', '2026-12-03', '2026-12-04', '2026-12-05', '2026-12-06', '2026-12-07'];
  assert.deepEqual(streakFrom(days, '2026-12-07'), { count: 6, activeToday: true, longest: 6 });
  assert.equal(streakFrom(days, '2026-12-08').count, 6, 'not played yet today: still 6 until midnight');
  assert.equal(streakFrom(days, '2026-12-08').activeToday, false);
  assert.equal(streakFrom(days, '2026-12-09').count, 0, 'missed all of Dec 8: gone');
  assert.equal(streakFrom([...days, '2026-12-09'], '2026-12-09').count, 1);
  assert.equal(streakFrom([...days, '2026-12-09'], '2026-12-09').longest, 6);
  assert.equal(streakFrom(['2026-12-31', '2027-01-01'], '2027-01-01').count, 2, 'across the new year');
  assert.equal(streakFrom(['2027-02-28', '2027-03-01'], '2027-03-01').count, 2, 'across a month end');
  assert.equal(streakFrom([], '2026-12-08').count, 0);
});

test('only real, current local dates are accepted', () => {
  const now = Date.UTC(2026, 11, 8, 20);
  assert.ok(plausibleDay('2026-12-08', now));
  assert.ok(plausibleDay('2026-12-09', now), 'UTC+14 is already tomorrow');
  assert.ok(plausibleDay('2026-12-07', now), 'UTC-12 is still yesterday');
  assert.ok(!plausibleDay('2026-12-20', now));
  assert.ok(!plausibleDay('2026-02-30', now));
  assert.ok(!plausibleDay('2026-12-8', now));
});

function fakeD1(db) {
  return { prepare(sql) { const st = db.prepare(sql); let a = []; const api = {
    bind(...x) { a = x; return api; },
    async first() { const r = st.get(...a); return r === undefined ? null : r; },
    async all() { return { results: st.all(...a) }; },
    async run() { const i = st.run(...a); return { meta: { changes: Number(i.changes) } }; }
  }; return api; } };
}
test('24-hour rule: lasts 24 hours from the last activity, not until midnight; +1 on each new day', () => {
  const { advance, view, WINDOW } = streak;
  const h = 3600 * 1000, t0 = Date.UTC(2026, 11, 8, 6);   // Dec 8, 00:00 in Texas
  let st = advance(null, '2026-12-08', t0 + 23 * h);          // 11 pm Dec 8
  assert.equal(st.count, 1);
  st = advance(st, '2026-12-09', t0 + 45 * h);               // 9 pm Dec 9: 22 hours later, a new day
  assert.equal(st.count, 2);
  st = advance(st, '2026-12-09', t0 + 46 * h);               // again the same day: no change
  assert.equal(st.count, 2);
  assert.equal(view(st, '2026-12-10', t0 + 46 * h + WINDOW - 1).count, 2, 'still alive a minute before 24 hours');
  assert.equal(view(st, '2026-12-10', t0 + 46 * h + WINDOW + 1).count, 0, 'gone after 24 hours');
  assert.equal(advance(st, '2026-12-11', t0 + 46 * h + 30 * h).count, 1, 'a 30-hour gap starts over');
  assert.equal(advance(st, '2026-12-11', t0 + 46 * h + 30 * h).longest, 2);
  assert.equal(view(st, '2026-12-09', t0 + 46 * h).activeToday, true);
});

test('the endpoint: phone and PC the same day count once; GET reads without counting', async () => {
  const db = new DatabaseSync(':memory:');
  db.exec(readFileSync(new URL('../functions/schema.sql', import.meta.url), 'utf8'));
  const id = Number(db.prepare("INSERT INTO users (username, display, pass_salt, pass_hash, created) VALUES ('g', 'g', 's', 'h', 0)").run().lastInsertRowid);
  db.prepare('INSERT INTO sessions (token_hash, user_id, expires) VALUES (?, ?, ?)').run(await sha256('t'), id, Date.now() + 864e5);
  const env = { DB: fakeD1(db) };
  const today = new Date().toISOString().slice(0, 10);
  const yest = new Date(Date.now() - 864e5).toISOString().slice(0, 10);
  db.prepare('INSERT INTO streak_state (user_id, count, last_day, last_at, longest) VALUES (?, 4, ?, ?, 4)').run(id, yest, Date.now() - 20 * 3600 * 1000);
  const post = () => streak.onRequestPost({ request: new Request('https://x/api/streak', { method: 'POST', headers: { 'content-type': 'application/json', cookie: 'meh_session=t' }, body: JSON.stringify({ day: today }) }), env }).then((r) => r.json());
  const get = await (await streak.onRequestGet({ request: new Request('https://x/api/streak?day=' + today, { headers: { cookie: 'meh_session=t' } }), env })).json();
  assert.equal(get.count, 4); assert.equal(get.activeToday, false);
  assert.equal((await post()).count, 5);
  assert.equal((await post()).count, 5, 'second device the same day');
  const anon = await streak.onRequestPost({ request: new Request('https://x/api/streak', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{"day":"2026-12-08"}' }), env });
  assert.equal(anon.status, 401);
});
