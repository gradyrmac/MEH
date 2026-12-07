// Verified / Unverified roles: on join (bot), on link and unlink (site). Discord's REST API is faked.
// Run: node --test tests/roles.test.js
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { setVerified, onJoin, clearRoleCache } from '../functions/api/discord/_roles.js';
import { Gateway } from '../bot/src/index.js';

function fakeD1(db) {
  return { prepare(sql) { const st = db.prepare(sql); let a = []; const api = {
    bind(...x) { a = x; return api; },
    async first() { const r = st.get(...a); return r === undefined ? null : r; },
    async all() { return { results: st.all(...a) }; },
    async run() { const i = st.run(...a); return { meta: { changes: Number(i.changes) } }; }
  }; return api; } };
}
// A fake Discord: one server "G" with roles Verified (V) and Unverified (U); member 111 is in it, 999 is not.
function discord() {
  const calls = [];
  const has = new Set(['111111111111111111']);
  const f = async (url, init) => {
    const path = url.replace('https://discord.com/api/v10', '');
    calls.push(init.method + ' ' + path);
    assert.equal(init.headers.authorization, 'Bot tok');
    if (path === '/users/@me/guilds') return Response.json([{ id: 'G' }]);
    if (path === '/guilds/G/roles') return Response.json([{ id: 'E', name: '@everyone' }, { id: 'V', name: 'Verified' }, { id: 'U', name: ' unverified ' }]);
    const m = path.match(/^\/guilds\/G\/members\/(\d+)\/roles\/[VU]$/);
    if (m) return new Response(null, { status: has.has(m[1]) ? 204 : 404 });
    return new Response('?', { status: 404 });
  };
  return { f, calls };
}
function env(linked = []) {
  const db = new DatabaseSync(':memory:');
  db.exec(readFileSync(new URL('../functions/schema.sql', import.meta.url), 'utf8'));
  db.exec('ALTER TABLE users ADD COLUMN discord_id TEXT;');
  linked.forEach((d, i) => db.prepare("INSERT INTO users (username, display, pass_salt, pass_hash, created, discord_id) VALUES (?, ?, 's', 'h', 0, ?)").run('u' + i, 'u' + i, d));
  return { DB: fakeD1(db), DISCORD_BOT_TOKEN: 'tok' };
}
beforeEach(() => clearRoleCache());

test('linking: gives Verified and takes Unverified; unlinking does the reverse', async () => {
  const d = discord();
  assert.equal(await setVerified(env(), '111111111111111111', true, d.f), 1);
  assert.ok(d.calls.includes('PUT /guilds/G/members/111111111111111111/roles/V'));
  assert.ok(d.calls.includes('DELETE /guilds/G/members/111111111111111111/roles/U'));
  d.calls.length = 0;
  await setVerified(env(), '111111111111111111', false, d.f);
  assert.ok(d.calls.includes('PUT /guilds/G/members/111111111111111111/roles/U'));
  assert.ok(d.calls.includes('DELETE /guilds/G/members/111111111111111111/roles/V'));
});

test('someone not in the server is skipped quietly; no token or a bad id does nothing', async () => {
  const d = discord();
  assert.equal(await setVerified(env(), '999999999999999999', true, d.f), 0);
  assert.equal(await setVerified({ DB: null }, '111111111111111111', true, d.f), 0);
  assert.equal(await setVerified(env(), 'abc', true, d.f), 0);
});

test('joining: Unverified for a new face, Verified straight away if already linked on MEH', async () => {
  const d = discord();
  assert.equal(await onJoin(env(), 'G', '111111111111111111', d.f), 'unverified');
  assert.ok(d.calls.includes('PUT /guilds/G/members/111111111111111111/roles/U'));
  d.calls.length = 0;
  assert.equal(await onJoin(env(['111111111111111111']), 'G', '111111111111111111', d.f), 'verified');
  assert.ok(d.calls.includes('PUT /guilds/G/members/111111111111111111/roles/V'));
});

test('the bot asks Discord for member joins and handles GUILD_MEMBER_ADD (bots ignored)', async () => {
  const g = new Gateway({ waitUntil: () => {} }, env());
  const seen = [];
  g.later = (p) => { seen.push(p); return p; };
  g.onPayload({ op: 0, t: 'GUILD_MEMBER_ADD', s: 5, d: { guild_id: 'G', user: { id: '111111111111111111' } } });
  g.onPayload({ op: 0, t: 'GUILD_MEMBER_ADD', s: 6, d: { guild_id: 'G', user: { id: '222222222222222222', bot: true } } });
  assert.equal(seen.length, 1);
  const { INTENTS } = await import('../bot/src/index.js');
  assert.ok(INTENTS & 2, 'Server Members intent');
});
