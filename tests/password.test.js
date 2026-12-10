// Password rules and changing a password (Round 32).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { passwordProblem } from '../functions/api/_password.js';
import * as change from '../functions/api/account/password.js';
import * as login from '../functions/api/login.js';
import { hashPassword, sha256 } from '../functions/api/_lib.js';

test('common, username-based and repeated passwords are refused; good ones pass', () => {
  for (const p of ['password', 'password1', 'Password1', '12345678', 'qwertyuiop', 'iloveyou', 'aaaaaaaa', 'football', 'grady_was_here1']) {
    assert.ok(passwordProblem(p, 'grady_was_here'), p);
  }
  assert.ok(passwordProblem('short', ''));
  for (const p of ['trumpet-in-the-goin-band', 'Lubbock#Raiders2026', 'correct horse battery staple', 'longenough1']) assert.equal(passwordProblem(p, 'grady'), '', p);
});

function fakeD1(db) {
  const prep = (sql) => { const st = db.prepare(sql); let a = []; const api = {
    bind(...x) { a = x; return api; },
    async first() { const r = st.get(...a); return r === undefined ? null : r; },
    async all() { return { results: st.all(...a) }; },
    async run() { const i = st.run(...a); return { meta: { changes: Number(i.changes) } }; }
  }; return api; };
  return { prepare: prep, async batch(l) { for (const s of l) await s.run(); return []; } };
}

test('changing the password needs the current one, refuses weak ones, and signs out other devices', async () => {
  const db = new DatabaseSync(':memory:');
  db.exec(readFileSync(new URL('../functions/schema.sql', import.meta.url), 'utf8'));
  const env = { DB: fakeD1(db) };
  const { salt, hash } = await hashPassword('trumpet-in-the-goin-band');
  const id = Number(db.prepare("INSERT INTO users (username, display, pass_salt, pass_hash, created) VALUES ('g', 'g', ?, ?, 0)").run(salt, hash).lastInsertRowid);
  for (const t of ['phone', 'laptop']) db.prepare('INSERT INTO sessions (token_hash, user_id, expires) VALUES (?, ?, ?)').run(await sha256(t), id, Date.now() + 864e5);
  const req = (b) => new Request('https://x/api/account/password', { method: 'POST', headers: { 'content-type': 'application/json', cookie: 'meh_session=phone' }, body: JSON.stringify(b) });
  assert.equal((await change.onRequestPost({ request: req({ current: 'nope', next: 'Lubbock#Raiders2026' }), env })).status, 401);
  assert.equal((await change.onRequestPost({ request: req({ current: 'trumpet-in-the-goin-band', next: 'password1' }), env })).status, 400);
  assert.equal((await change.onRequestPost({ request: req({ current: 'trumpet-in-the-goin-band', next: 'Lubbock#Raiders2026' }), env })).status, 200);
  assert.deepEqual(db.prepare('SELECT token_hash FROM sessions WHERE user_id = ?').all(id).map((r) => r.token_hash), [await sha256('phone')]);
  const li = (p) => login.onRequestPost({ request: new Request('https://x/api/login', { method: 'POST', headers: { 'content-type': 'application/json', 'CF-Connecting-IP': '9.9.9.9' }, body: JSON.stringify({ username: 'g', password: p }) }), env });
  assert.equal((await li('trumpet-in-the-goin-band')).status, 401, 'old password no longer works');
  const ok = await li('Lubbock#Raiders2026');
  assert.equal(ok.status, 200); assert.equal((await ok.json()).weakPassword, false);
});
