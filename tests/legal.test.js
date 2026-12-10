// Age groups, agreeing to the Terms, data export and account deletion (Round 31).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import LEGAL from '../js/legal.js';
import * as signup from '../functions/api/signup.js';
import * as agree from '../functions/api/agree.js';
import * as me from '../functions/api/me.js';
import * as account from '../functions/api/account/index.js';
import * as del from '../functions/api/account/delete.js';
import { hashPassword, sha256 } from '../functions/api/_lib.js';

function fakeD1(db) {
  const prep = (sql) => { const st = db.prepare(sql); let a = []; const api = {
    bind(...x) { a = x; return api; },
    async first() { const r = st.get(...a); return r === undefined ? null : r; },
    async all() { return { results: st.all(...a) }; },
    async run() { const i = st.run(...a); return { meta: { last_row_id: Number(i.lastInsertRowid), changes: Number(i.changes) } }; }
  }; return api; };
  return { prepare: prep, async batch(list) { const out = []; for (const s of list) out.push(await s.run()); return out; } };
}
async function world() {
  const db = new DatabaseSync(':memory:');
  db.exec(readFileSync(new URL('../functions/schema.sql', import.meta.url), 'utf8'));
  db.exec(`ALTER TABLE users ADD COLUMN age_band TEXT; ALTER TABLE users ADD COLUMN terms_version TEXT; ALTER TABLE users ADD COLUMN terms_at INTEGER;
    ALTER TABLE users ADD COLUMN referred_by INTEGER; ALTER TABLE users ADD COLUMN role TEXT; ALTER TABLE users ADD COLUMN public_json TEXT;
    ALTER TABLE users ADD COLUMN discord_id TEXT; ALTER TABLE users ADD COLUMN discord_name TEXT; ALTER TABLE users ADD COLUMN discord_bonus INTEGER`);
  return { db, env: { DB: fakeD1(db) } };
}
const post = (body, cookie) => new Request('https://x/api', { method: 'POST', headers: { 'content-type': 'application/json', 'CF-Connecting-IP': '1.1.1.1', ...(cookie ? { cookie } : {}) }, body: JSON.stringify(body) });
const get = (cookie) => new Request('https://x/api', { headers: { cookie } });
async function user(w, name, extra = '') {
  const { salt, hash } = await hashPassword('correct horse');
  const id = Number(w.db.prepare('INSERT INTO users (username, display, pass_salt, pass_hash, created) VALUES (?, ?, ?, ?, 0)').run(name, name, salt, hash).lastInsertRowid);
  w.db.prepare('INSERT INTO sessions (token_hash, user_id, expires) VALUES (?, ?, ?)').run(await sha256('t' + name), id, Date.now() + 864e5);
  return { id, cookie: 'meh_session=t' + name };
}

test('age groups: birth month and year only; a birthday month counts as reached', () => {
  const now = new Date(Date.UTC(2026, 11, 10));
  assert.equal(LEGAL.ageBand(2013, 12, now), '13-17', 'turns 13 this month');
  assert.equal(LEGAL.ageBand(2014, 1, now), 'under');
  assert.equal(LEGAL.ageBand(2008, 12, now), '18+');
  assert.equal(LEGAL.ageBand(2009, 1, now), '13-17');
  assert.equal(LEGAL.ageBand(2050, 1, now), null);
  assert.equal(LEGAL.ageBand(2000, 13, now), null);
});

test('sign-up: needs a real birth month and year and the agreement; under 13 is refused; only the age group is kept', async () => {
  const w = await world();
  const y = new Date().getUTCFullYear();
  const up = async (b) => signup.onRequestPost({ request: post({ username: 'kid', password: 'longenough1', ...b }), env: w.env });
  assert.equal((await up({})).status, 400);
  const kid = await up({ birthYear: y - 9, birthMonth: 1, agree: LEGAL.TERMS_VERSION });
  assert.equal(kid.status, 403); assert.equal((await kid.json()).under, true);
  assert.equal(w.db.prepare('SELECT COUNT(*) n FROM users').get().n, 0, 'nothing kept for an under-13');
  assert.equal((await up({ birthYear: y - 15, birthMonth: 1 })).status, 400, 'no agreement');
  assert.equal((await up({ birthYear: y - 15, birthMonth: 1, agree: 'old' })).status, 400, 'an old version does not count');
  assert.equal((await up({ birthYear: y - 15, birthMonth: 1, agree: LEGAL.TERMS_VERSION })).status, 200);
  const row = w.db.prepare("SELECT * FROM users WHERE username = 'kid'").get();
  assert.equal(row.age_band, '13-17'); assert.equal(row.terms_version, LEGAL.TERMS_VERSION); assert.ok(row.terms_at);
  assert.ok(!JSON.stringify(row).includes(String(y - 15)), 'no birth year stored');
});

test('existing accounts are asked again; agreeing clears it; an under-13 answer deletes the account', async () => {
  const w = await world();
  const a = await user(w, 'old');
  assert.equal((await (await me.onRequestGet({ request: get(a.cookie), env: w.env })).json()).needsTerms, true);
  const ok = await agree.onRequestPost({ request: post({ agree: LEGAL.TERMS_VERSION, birthYear: 1995, birthMonth: 3 }, a.cookie), env: w.env });
  assert.equal(ok.status, 200);
  assert.equal((await (await me.onRequestGet({ request: get(a.cookie), env: w.env })).json()).needsTerms, false);
  const b = await user(w, 'young');
  const r = await agree.onRequestPost({ request: post({ agree: LEGAL.TERMS_VERSION, birthYear: new Date().getUTCFullYear() - 10, birthMonth: 1 }, b.cookie), env: w.env });
  assert.equal((await r.json()).deleted, true);
  assert.equal(w.db.prepare("SELECT COUNT(*) n FROM users WHERE username = 'young'").get().n, 0);
});

test('export has your data but never the password; delete needs the password and removes everything linked', async () => {
  const w = await world();
  const a = await user(w, 'ann'), b = await user(w, 'bob');
  w.db.prepare("INSERT INTO friendships VALUES (?, ?, 'friends', ?, 1)").run(a.id, b.id, a.id);
  w.db.prepare("INSERT INTO notifications (user_id, kind, from_id, created) VALUES (?, 'friend', ?, 1)").run(b.id, a.id);
  w.db.prepare("INSERT INTO events (created, kind, user_id, visitor, data) VALUES (1, 'run', ?, 'v', '{\"score\":5}')").run(a.id);
  w.db.prepare("INSERT INTO streak_days VALUES (?, '2026-12-01')").run(a.id);
  w.db.prepare('UPDATE users SET referred_by = ? WHERE id = ?').run(a.id, b.id);
  const ex = await account.onRequestGet({ request: get(a.cookie), env: w.env });
  const data = JSON.parse(await ex.text());
  assert.equal(data.account.username, 'ann'); assert.equal(data.friends[0].username, 'bob'); assert.equal(data.records.length, 1);
  assert.ok(!('pass_hash' in data.account) && !('pass_salt' in data.account));
  assert.match(ex.headers.get('content-disposition'), /attachment/);
  assert.equal((await del.onRequestPost({ request: post({ password: 'wrong', confirm: 'DELETE' }, a.cookie), env: w.env })).status, 401);
  assert.equal((await del.onRequestPost({ request: post({ password: 'correct horse' }, a.cookie), env: w.env })).status, 400, 'must type DELETE');
  const gone = await del.onRequestPost({ request: post({ password: 'correct horse', confirm: 'DELETE' }, a.cookie), env: w.env });
  assert.equal(gone.status, 200); assert.match(gone.headers.get('set-cookie'), /Max-Age=0/);
  for (const [sql, n] of [['SELECT COUNT(*) n FROM users WHERE id = ?', 0], ['SELECT COUNT(*) n FROM sessions WHERE user_id = ?', 0],
    ['SELECT COUNT(*) n FROM events WHERE user_id = ?', 0], ['SELECT COUNT(*) n FROM streak_days WHERE user_id = ?', 0],
    ['SELECT COUNT(*) n FROM notifications WHERE from_id = ?', 0], ['SELECT COUNT(*) n FROM friendships WHERE user_lo = ?', 0]]) {
    assert.equal(w.db.prepare(sql).get(a.id).n, n, sql);
  }
  assert.equal(w.db.prepare('SELECT referred_by FROM users WHERE id = ?').get(b.id).referred_by, null);
  assert.equal(w.db.prepare("SELECT COUNT(*) n FROM users WHERE username = 'bob'").get().n, 1, 'friends keep their accounts');
});
