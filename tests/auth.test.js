// Tests for the sign-in and sign-up attempt limits. The real handlers run against in-memory SQLite standing in for D1.
// Run: node --test tests/auth.test.js
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import * as login from '../functions/api/login.js';
import * as signup from '../functions/api/signup.js';
import * as nameApi from '../functions/api/name.js';
import * as referApi from '../functions/api/refer.js';
import * as meApi from '../functions/api/me.js';
import { hashPassword, sha256 } from '../functions/api/_lib.js';

import LEGAL from '../js/legal.js';
const ADULT = { birthYear: 1990, birthMonth: 5, agree: LEGAL.TERMS_VERSION };
const MIN = 60 * 1000;
let now = 1_700_000_000_000;
const realNow = Date.now;
Date.now = () => now;
after(() => { Date.now = realNow; });

function fakeD1(db) {
  return { prepare(sql) { const st = db.prepare(sql); let a = []; const api = {
    bind(...x) { a = x; return api; },
    async first() { const r = st.get(...a); return r === undefined ? null : r; },
    async all() { return { results: st.all(...a) }; },
    async run() { const i = st.run(...a); return { meta: { last_row_id: Number(i.lastInsertRowid), changes: Number(i.changes) } }; }
  }; return api; } };
}
async function world({ attempts = true } = {}) {
  const db = new DatabaseSync(':memory:');
  let schema = readFileSync(new URL('../functions/schema.sql', import.meta.url), 'utf8');
  if (!attempts) schema = schema.replace(/CREATE TABLE IF NOT EXISTS attempts[^;]*;/, '').replace(/CREATE INDEX IF NOT EXISTS attempts_key[^;]*;/, '');
  db.exec(schema);
  db.exec('ALTER TABLE users ADD COLUMN age_band TEXT; ALTER TABLE users ADD COLUMN terms_version TEXT; ALTER TABLE users ADD COLUMN terms_at INTEGER');
  const { salt, hash } = await hashPassword('correct horse');
  db.prepare('INSERT INTO users (username, display, pass_salt, pass_hash, created) VALUES (?, ?, ?, ?, ?)').run('alice', 'Alice', salt, hash, 0);
  return { db, env: { DB: fakeD1(db) } };
}
const req = (body, ip = '1.2.3.4') => new Request('https://x/api', { method: 'POST', headers: { 'content-type': 'application/json', 'CF-Connecting-IP': ip }, body: JSON.stringify(body) });
const tryLogin = async (w, password, ip, username = 'alice') => (await login.onRequestPost({ request: req({ username, password }, ip), env: w.env })).status;

test('five wrong passwords lock that username for 15 minutes, even with the right password; then it opens again', async () => {
  const w = await world();
  for (let i = 0; i < 5; i++) assert.equal(await tryLogin(w, 'wrong' + i, '9.9.9.' + i), 401);
  assert.equal(await tryLogin(w, 'correct horse', '5.5.5.5'), 429, 'locked, whichever address');
  now += 15 * MIN + 1000;
  assert.equal(await tryLogin(w, 'correct horse', '5.5.5.5'), 200, 'the window has passed');
});

test('a right password below the limit still works, and does not count as a failure', async () => {
  const w = await world();
  for (let i = 0; i < 4; i++) assert.equal(await tryLogin(w, 'nope', '7.7.7.7'), 401);
  assert.equal(await tryLogin(w, 'correct horse', '7.7.7.7'), 200);
  const n = w.db.prepare("SELECT COUNT(*) AS n FROM attempts WHERE key = 'login:alice'").get().n;
  assert.equal(n, 4);
});

test('thirty failures from one address block it across usernames', async () => {
  const w = await world();
  for (let i = 0; i < 30; i++) await tryLogin(w, 'x', '8.8.8.8', 'user' + i);
  assert.equal(await tryLogin(w, 'correct horse', '8.8.8.8'), 429);
  assert.equal(await tryLogin(w, 'correct horse', '6.6.6.6'), 200, 'another address is fine');
});

test('five new accounts an hour from one address; the sixth waits', async () => {
  const w = await world();
  for (let i = 0; i < 5; i++) {
    const r = await signup.onRequestPost({ request: req({ username: 'new' + i, password: 'longenough1', ...ADULT }, '4.4.4.4'), env: w.env });
    assert.equal(r.status, 200);
  }
  const sixth = await signup.onRequestPost({ request: req({ username: 'new9', password: 'longenough1', ...ADULT }, '4.4.4.4'), env: w.env });
  assert.equal(sixth.status, 429);
  const other = await signup.onRequestPost({ request: req({ username: 'other', password: 'longenough1', ...ADULT }, '3.3.3.3'), env: w.env });
  assert.equal(other.status, 200);
});

test('without the attempts table (before the migration), sign-in and sign-up work as before', async () => {
  const w = await world({ attempts: false });
  for (let i = 0; i < 12; i++) assert.equal(await tryLogin(w, 'wrong', '1.1.1.1'), 401);
  assert.equal(await tryLogin(w, 'correct horse', '1.1.1.1'), 200);
  const r = await signup.onRequestPost({ request: req({ username: 'fresh', password: 'longenough1', ...ADULT }), env: w.env });
  assert.equal(r.status, 200);
});

/* ---------- names ---------- */
async function signedIn(w, username) {
  const id = w.db.prepare('SELECT id FROM users WHERE username = ?').get(username).id;
  const token = username + '-tok';
  w.db.prepare('INSERT INTO sessions (token_hash, user_id, expires) VALUES (?, ?, ?)').run(await sha256(token), id, now + 30 * 864e5);
  return `meh_session=${token}`;
}
const nameReq = (cookie, body) => new Request('https://x/api/name', { method: 'POST', headers: { 'content-type': 'application/json', cookie }, body: JSON.stringify(body) });
const rename = async (w, cookie, body) => { const r = await nameApi.onRequestPost({ request: nameReq(cookie, body), env: w.env }); return { status: r.status, body: await r.json() }; };

test('names: Japanese and other scripts are fine; huge glyphs, Zalgo and over-long names are refused', async () => {
  const w = await world();
  w.db.exec('ALTER TABLE users ADD COLUMN name_changed INTEGER');
  const c = await signedIn(w, 'alice');
  let r = await rename(w, c, { display: 'グラディ 🎺' });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(w.db.prepare("SELECT display FROM users WHERE username = 'alice'").get().display, 'グラディ 🎺');
  for (const bad of ['﷽', 'Z\u0301\u0302\u0303\u0304\u0305a', 'x'.repeat(21), '   ']) {
    r = await rename(w, c, { display: JSON.parse('"' + bad + '"') });
    assert.equal(r.status, 400, bad);
  }
  r = await rename(w, c, { display: 'shit_lord' });
  assert.equal(r.status, 200, 'a bad-word name is allowed; the filter masks it on screen');
  assert.equal(w.db.prepare("SELECT display FROM users WHERE username = 'alice'").get().display, 'shit_lord', 'stored as typed');
});

test('names: an @username change is saved for everyone, once every 14 days; taken and reserved names are refused', async () => {
  const w = await world();
  w.db.exec('ALTER TABLE users ADD COLUMN name_changed INTEGER');
  const { salt, hash } = await hashPassword('x');
  w.db.prepare('INSERT INTO users (username, display, pass_salt, pass_hash, created) VALUES (?, ?, ?, ?, ?)').run('bob', 'Bob', salt, hash, 0);
  const c = await signedIn(w, 'alice');
  assert.equal((await rename(w, c, { username: 'bob' })).status, 409, 'taken');
  assert.equal((await rename(w, c, { username: 'admin' })).status, 409, 'reserved');
  assert.equal((await rename(w, c, { username: 'グラディ' })).status, 400, '@usernames stay a to z, 0 to 9 and _');
  let r = await rename(w, c, { username: 'alice_2' });
  assert.equal(r.status, 200);
  assert.equal(r.body.user.username, 'alice_2');
  now += 3 * 864e5;
  assert.equal((await rename(w, c, { username: 'alice_3' })).status, 429, 'too soon');
  assert.equal((await rename(w, c, { display: 'Still fine' })).status, 200, 'display names can change any time');
  now += 12 * 864e5;
  assert.equal((await rename(w, c, { username: 'alice_3' })).status, 200);
  // The session still works after the rename, and sign-in uses the new name.
  assert.equal(await tryLogin(w, 'correct horse', '2.2.2.2', 'alice_3'), 200);
});

test('names: sign-up uses the same rules; reserved names cannot be taken', async () => {
  const w = await world();
  const up = async (body) => (await signup.onRequestPost({ request: req(Object.assign({ password: 'longenough1', ...ADULT }, body), '1.9.9.9'), env: w.env })).status;
  assert.equal(await up({ username: 'admin' }), 409);
  assert.equal(await up({ username: 'kenji', display: '﷽' }), 400);
  assert.equal(await up({ username: 'kenji', display: '健二' }), 200);
  assert.equal(w.db.prepare("SELECT display FROM users WHERE username = 'kenji'").get().display, '健二');
});

test('names: without the name_changed column (before the migration), renaming still works', async () => {
  const w = await world();
  const c = await signedIn(w, 'alice');
  const r = await rename(w, c, { username: 'alice_new', display: 'Al' });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(w.db.prepare('SELECT username, display FROM users WHERE username = ?').get('alice_new').display, 'Al');
});

/* ---------- the Prelude launch event ---------- */
test('Prelude: referrals made before the end of Dec 11 count; later ones do not; older undated ones count', async () => {
  const w = await world();
  w.db.exec('ALTER TABLE users ADD COLUMN referred_by INTEGER; ALTER TABLE users ADD COLUMN referred_at INTEGER; ALTER TABLE users ADD COLUMN role TEXT');
  const { salt, hash } = await hashPassword('x');
  const mk = (u) => w.db.prepare('INSERT INTO users (username, display, pass_salt, pass_hash, created) VALUES (?, ?, ?, ?, ?)').run(u, u, salt, hash, 0);
  ['f1', 'f2', 'f3', 'f4', 'f5', 'f6'].forEach(mk);
  // f1 was referred before referred_at existed (no date).
  w.db.prepare("UPDATE users SET referred_by = (SELECT id FROM users WHERE username = 'alice') WHERE username = 'f1'").run();
  const refer = async (u) => { const c = await signedIn(w, u); const r = await referApi.onRequestPost({ request: new Request('https://x/api/refer', { method: 'POST', headers: { 'content-type': 'application/json', cookie: c }, body: JSON.stringify({ username: 'alice' }) }), env: w.env }); assert.equal(r.status, 200); };
  now = meApi.PRELUDE_ENDS - 3 * 864e5;
  await refer('f2'); await refer('f3'); await refer('f4');
  now = meApi.PRELUDE_ENDS - 1000;            // 11:59:59 PM on Dec 11, Central
  await refer('f5');
  now = meApi.PRELUDE_ENDS + 1000;            // just after midnight
  await refer('f6');
  const c = await signedIn(w, 'alice');
  const me = await (await meApi.onRequestGet({ request: new Request('https://x/api/me', { headers: { cookie: c } }), env: w.env })).json();
  assert.equal(me.referral.referrals, 6);
  assert.equal(me.referral.prelude, 5, 'f1 (undated) and f2 to f5 count; f6 came after the deadline');
});

test('Prelude: before the referred_at column exists, every referral counts and referring still works', async () => {
  const w = await world();
  w.db.exec('ALTER TABLE users ADD COLUMN referred_by INTEGER; ALTER TABLE users ADD COLUMN role TEXT');
  const { salt, hash } = await hashPassword('x');
  w.db.prepare('INSERT INTO users (username, display, pass_salt, pass_hash, created) VALUES (?, ?, ?, ?, ?)').run('g1', 'g1', salt, hash, 0);
  const cg = await signedIn(w, 'g1');
  const r = await referApi.onRequestPost({ request: new Request('https://x/api/refer', { method: 'POST', headers: { 'content-type': 'application/json', cookie: cg }, body: JSON.stringify({ username: 'alice' }) }), env: w.env });
  assert.equal(r.status, 200);
  const c = await signedIn(w, 'alice');
  const me = await (await meApi.onRequestGet({ request: new Request('https://x/api/me', { headers: { cookie: c } }), env: w.env })).json();
  assert.equal(me.referral.prelude, 1);
});
