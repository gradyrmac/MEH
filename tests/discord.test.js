// Discord linking: the real start, callback and unlink handlers, with Discord's two web calls stubbed.
// Run: node --test tests/discord.test.js
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import * as start from '../functions/api/discord/start.js';
import * as callback from '../functions/api/discord/callback.js';
import * as unlink from '../functions/api/discord/unlink.js';
import * as meApi from '../functions/api/me.js';
import { sha256 } from '../functions/api/_lib.js';

function fakeD1(db) {
  return { prepare(sql) { const st = db.prepare(sql); let a = []; const api = {
    bind(...x) { a = x; return api; },
    async first() { const r = st.get(...a); return r === undefined ? null : r; },
    async all() { return { results: st.all(...a) }; },
    async run() { const i = st.run(...a); return { meta: { last_row_id: Number(i.lastInsertRowid), changes: Number(i.changes) } }; }
  }; return api; } };
}
async function world() {
  const db = new DatabaseSync(':memory:');
  db.exec(readFileSync(new URL('../functions/schema.sql', import.meta.url), 'utf8'));
  db.exec('ALTER TABLE users ADD COLUMN role TEXT; ALTER TABLE users ADD COLUMN referred_by INTEGER; ALTER TABLE users ADD COLUMN referred_at INTEGER;' +
    'ALTER TABLE users ADD COLUMN discord_id TEXT; ALTER TABLE users ADD COLUMN discord_name TEXT; ALTER TABLE users ADD COLUMN discord_bonus INTEGER;' +
    'CREATE UNIQUE INDEX users_discord ON users (discord_id) WHERE discord_id IS NOT NULL;');
  for (const [u, t] of [['alice', 'tokA'], ['bob', 'tokB']]) {
    const id = Number(db.prepare("INSERT INTO users (username, display, pass_salt, pass_hash, created) VALUES (?, ?, 's', 'h', 0)").run(u, u).lastInsertRowid);
    db.prepare('INSERT INTO sessions (token_hash, user_id, expires) VALUES (?, ?, ?)').run(await sha256(t), id, Date.now() + 864e5);
  }
  return { db, env: { DB: fakeD1(db), DISCORD_CLIENT_SECRET: 'sekrit' } };
}
const get = (path, cookie) => new Request('https://myearhertz.com' + path, { headers: cookie ? { cookie } : {} });
const realFetch = globalThis.fetch;
after(() => { globalThis.fetch = realFetch; });
let discordUser = { id: '123456789012345678', username: 'gravdy', global_name: 'Gravdy' };
const sent = [];
globalThis.fetch = async (url, init = {}) => {
  sent.push({ url: String(url), body: init.body ? String(init.body) : '' });
  if (String(url).endsWith('/oauth2/token')) return new Response(JSON.stringify({ access_token: 'acc' }), { status: 200 });
  if (String(url).endsWith('/users/@me')) return new Response(JSON.stringify(discordUser), { status: 200 });
  return new Response('no', { status: 404 });
};

async function linkAs(w, tok) {
  const s = await start.onRequestGet({ request: get('/api/discord/start', 'meh_session=' + tok), env: w.env });
  assert.equal(s.status, 302);
  const loc = new URL(s.headers.get('location'));
  assert.equal(loc.origin + loc.pathname, 'https://discord.com/oauth2/authorize');
  assert.equal(loc.searchParams.get('scope'), 'identify', 'only the Discord name and id');
  assert.equal(loc.searchParams.get('redirect_uri'), 'https://myearhertz.com/api/discord/callback');
  const state = loc.searchParams.get('state');
  const cookie = `meh_session=${tok}; meh_dstate=${state}`;
  const c = await callback.onRequestGet({ request: get(`/api/discord/callback?code=abc&state=${state}`, cookie), env: w.env });
  return new URL(c.headers.get('location')).searchParams.get('discord');
}

test('link: start sends to Discord, callback saves the id and name, /api/me reports it, the token is not kept', async () => {
  const w = await world();
  assert.equal(await linkAs(w, 'tokA'), 'linked');
  const row = w.db.prepare("SELECT discord_id, discord_name FROM users WHERE username = 'alice'").get();
  assert.deepEqual({ ...row }, { discord_id: '123456789012345678', discord_name: 'Gravdy' });
  assert.ok(sent.some((x) => x.body.includes('client_secret=sekrit') && x.body.includes('code=abc')));
  const me = await (await meApi.onRequestGet({ request: get('/api/me', 'meh_session=tokA'), env: w.env })).json();
  assert.deepEqual(me.discord, { name: 'Gravdy', id: '123456789012345678' });
});

test('a callback with the wrong state, or no sign-in, links nothing', async () => {
  const w = await world();
  const bad = await callback.onRequestGet({ request: get('/api/discord/callback?code=abc&state=forged', 'meh_session=tokA; meh_dstate=real'), env: w.env });
  assert.equal(new URL(bad.headers.get('location')).searchParams.get('discord'), 'expired');
  const anon = await start.onRequestGet({ request: get('/api/discord/start'), env: w.env });
  assert.equal(new URL(anon.headers.get('location')).searchParams.get('discord'), 'signin');
  assert.equal(w.db.prepare('SELECT COUNT(*) AS n FROM users WHERE discord_id IS NOT NULL').get().n, 0);
});

test('one Discord account can link to only one MEH account; unlink frees it', async () => {
  const w = await world();
  assert.equal(await linkAs(w, 'tokA'), 'linked');
  assert.equal(await linkAs(w, 'tokB'), 'taken');
  const u = await unlink.onRequestPost({ request: new Request('https://myearhertz.com/api/discord/unlink', { method: 'POST', headers: { 'content-type': 'application/json', cookie: 'meh_session=tokA' }, body: '{}' }), env: w.env });
  assert.equal(u.status, 200);
  assert.equal(await linkAs(w, 'tokB'), 'linked');
});

test('without the secret set in Cloudflare, linking says it is off', async () => {
  const w = await world();
  delete w.env.DISCORD_CLIENT_SECRET;
  const s = await start.onRequestGet({ request: get('/api/discord/start', 'meh_session=tokA'), env: w.env });
  assert.equal(new URL(s.headers.get('location')).searchParams.get('discord'), 'off');
});

test('the 500 Brot bonus is paid once ever: kept after unlinking, never again on relink, never for the same Discord on another account', async () => {
  const w = await world();
  const bonus = async (tok) => (await (await meApi.onRequestGet({ request: get('/api/me', 'meh_session=' + tok), env: w.env })).json()).discordBonus;
  const unl = (tok) => unlink.onRequestPost({ request: new Request('https://myearhertz.com/api/discord/unlink', { method: 'POST', headers: { 'content-type': 'application/json', cookie: 'meh_session=' + tok }, body: '{}' }), env: w.env });
  discordUser = { id: '111111111111111111', username: 'one' };
  assert.equal(await linkAs(w, 'tokA'), 'linked');
  assert.equal(await bonus('tokA'), true);
  const firstAt = w.db.prepare("SELECT discord_bonus FROM users WHERE username = 'alice'").get().discord_bonus;
  await unl('tokA');
  assert.equal(await bonus('tokA'), true, 'unlinking keeps the Brots');
  assert.equal(await linkAs(w, 'tokA'), 'linked');
  assert.equal(w.db.prepare("SELECT discord_bonus FROM users WHERE username = 'alice'").get().discord_bonus, firstAt, 'relinking pays nothing new');
  await unl('tokA');
  assert.equal(await linkAs(w, 'tokB'), 'linked', 'bob links the same Discord after alice let it go');
  assert.equal(await bonus('tokB'), false, 'but that Discord already paid out once');
  discordUser = { id: '222222222222222222', username: 'two' };
  await unl('tokA');
  assert.equal(await linkAs(w, 'tokA'), 'linked', 'alice links a different Discord');
  assert.equal(w.db.prepare("SELECT discord_bonus FROM users WHERE username = 'alice'").get().discord_bonus, firstAt, 'still only the one bonus on her account');
});
