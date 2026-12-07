// The Discord bot: signature check, PING, and each command, against in-memory SQLite.
// Run: node --test tests/bot.test.js
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import * as interactions from '../functions/api/discord/interactions.js';
import { COMMANDS } from '../functions/api/discord/_bot.js';

function fakeD1(db) {
  return { prepare(sql) { const st = db.prepare(sql); let a = []; const api = {
    bind(...x) { a = x; return api; },
    async first() { const r = st.get(...a); return r === undefined ? null : r; },
    async all() { return { results: st.all(...a) }; },
    async run() { const i = st.run(...a); return { meta: { last_row_id: Number(i.lastInsertRowid), changes: Number(i.changes) } }; }
  }; return api; } };
}
const hex = (b) => Buffer.from(b).toString('hex');
const keys = await crypto.subtle.generateKey({ name: 'Ed25519' }, true, ['sign', 'verify']);
const PUB = hex(await crypto.subtle.exportKey('raw', keys.publicKey));
async function send(env, payload, { forge = false } = {}) {
  const body = JSON.stringify(payload);
  const ts = String(Math.floor(Date.now() / 1000));
  let sig = hex(await crypto.subtle.sign({ name: 'Ed25519' }, keys.privateKey, new TextEncoder().encode(ts + body)));
  if (forge) sig = sig.replace(/^./, (c) => (c === 'a' ? 'b' : 'a'));
  const res = await interactions.onRequestPost({ request: new Request('https://x/api/discord/interactions', { method: 'POST', headers: { 'x-signature-ed25519': sig, 'x-signature-timestamp': ts }, body }), env });
  return { status: res.status, body: res.status === 200 ? await res.json() : null };
}
function world() {
  const db = new DatabaseSync(':memory:');
  db.exec(readFileSync(new URL('../functions/schema.sql', import.meta.url), 'utf8'));
  db.exec('ALTER TABLE users ADD COLUMN public_json TEXT; ALTER TABLE users ADD COLUMN discord_id TEXT; ALTER TABLE users ADD COLUMN discord_name TEXT;');
  const add = (u, did, pub) => Number(db.prepare("INSERT INTO users (username, display, pass_salt, pass_hash, created, discord_id, public_json) VALUES (?, ?, 's', 'h', 0, ?, ?)").run(u, u[0].toUpperCase() + u.slice(1), did, JSON.stringify(pub)).lastInsertRowid);
  const g = add('gravdy', '111111111111111111', { name: 'gravdy', level: 10, card: { stats: ['best'] }, values: { best: '698.1', fastest: '0.92 s' }, badgeNames: ['OG', 'Mic Check'], joined: 'Member since December 2026' });
  const b = add('brochoa', '222222222222222222', { name: 'brochoa', level: 15, card: { stats: ['best'] }, values: { best: '630.1' } });
  add('hidden', null, { level: 4, card: null, values: { best: '999' } });
  db.prepare("INSERT INTO challenges (challenger_id, challenged_id, game, mode, config, seed, status, created, expires, winner_id) VALUES (?, ?, 'intervals', 'quiz', '{}', 1, 'finished', 0, 0, ?)").run(g, b, b);
  return { DB: fakeD1(db), DISCORD_PUBLIC_KEY: PUB };
}
const cmd = (name, user = '111111111111111111', options) => ({ type: 2, member: { user: { id: user } }, data: { name, options } });

test('Discord PING gets PONG; a forged or missing signature is refused', async () => {
  const env = world();
  assert.deepEqual((await send(env, { type: 1 })).body, { type: 1 });
  assert.equal((await send(env, { type: 1 }, { forge: true })).status, 401);
  const res = await interactions.onRequestPost({ request: new Request('https://x', { method: 'POST', body: '{"type":1}' }), env });
  assert.equal(res.status, 401);
});

test('/stats shows your published card, 1v1 record and badges', async () => {
  const { body } = await send(world(), cmd('stats'));
  const e = body.data.embeds[0];
  assert.equal(e.title, 'gravdy');
  const f = Object.fromEntries(e.fields.map((x) => [x.name, x.value]));
  assert.equal(f.Level, '10');
  assert.equal(f['1v1'], '0 won · 1 lost');
  assert.equal(f['Best Sonuscore'], '698.1');
  assert.equal(f.Badges, 'OG · Mic Check');
  assert.equal(body.data.flags, 0, 'posted for everyone');
});

test('/stats member: another linked member; unlinked members get a private note', async () => {
  const env = world();
  const other = await send(env, cmd('stats', '111111111111111111', [{ name: 'member', type: 6, value: '222222222222222222' }]));
  assert.equal(other.body.data.embeds[0].title, 'brochoa');
  const none = await send(env, cmd('stats', '111111111111111111', [{ name: 'member', type: 6, value: '333333333333333333' }]));
  assert.match(none.body.data.content, /has not linked/);
  assert.equal(none.body.data.flags, 64, 'only the asker sees it');
  const me = await send(env, cmd('stats', '999999999999999999'));
  assert.match(me.body.data.content, /not linked to MEH yet/);
});

test('/top lists published Best Sonuscores only, highest first', async () => {
  const { body } = await send(world(), cmd('top'));
  const d = body.data.embeds[0].description;
  assert.ok(d.indexOf('gravdy') < d.indexOf('brochoa'));
  assert.ok(!d.includes('hidden'), 'an unpublished card stays private');
});

test('/link and /meh answer; every command is registered with a description', async () => {
  const env = world();
  assert.equal((await send(env, cmd('link'))).body.data.flags, 64);
  assert.ok((await send(env, cmd('meh'))).body.data.embeds[0].url.startsWith('https://myearhertz.com'));
  for (const c of COMMANDS) { assert.match(c.name, /^[a-z]{2,32}$/); assert.ok(c.description.length <= 100); }
});
