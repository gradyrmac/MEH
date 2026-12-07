// The always-on bot (bot/src/index.js): the Gateway handshake and "+" commands, with a fake socket and fake Discord REST.
// Run: node --test tests/gateway.test.js
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { Gateway, parseCommand, INTENTS } from '../bot/src/index.js';

function fakeD1(db) {
  return { prepare(sql) { const st = db.prepare(sql); let a = []; const api = {
    bind(...x) { a = x; return api; },
    async first() { const r = st.get(...a); return r === undefined ? null : r; },
    async all() { return { results: st.all(...a) }; },
    async run() { const i = st.run(...a); return { meta: { changes: Number(i.changes) } }; }
  }; return api; } };
}
function env() {
  const db = new DatabaseSync(':memory:');
  db.exec(readFileSync(new URL('../functions/schema.sql', import.meta.url), 'utf8'));
  db.exec('ALTER TABLE users ADD COLUMN public_json TEXT; ALTER TABLE users ADD COLUMN discord_id TEXT;');
  db.prepare("INSERT INTO users (username, display, pass_salt, pass_hash, created, discord_id, public_json) VALUES ('gravdy', 'gravdy', 's', 'h', 0, '111111111111111111', ?)")
    .run(JSON.stringify({ name: 'gravdy', level: 10, card: { stats: ['best'] }, values: { best: '698.1' } }));
  return { DB: fakeD1(db), DISCORD_BOT_TOKEN: 'tok' };
}
class FakeSocket {
  constructor() { this.sent = []; this.l = {}; }
  addEventListener(k, f) { this.l[k] = f; }
  send(s) { this.sent.push(JSON.parse(s)); }
  close() {}
  emit(p) { this.l.message({ data: JSON.stringify(p) }); }
}
function bot() {
  const g = new Gateway({ waitUntil: (p) => p }, env());
  g.sock = new FakeSocket(); g.posts = [];
  g.openSocket = async () => g.sock;
  g.rest = async (path, body) => { g.posts.push({ path, body }); return new Response('{}'); };
  return g;
}
const msg = (content, extra = {}) => ({ id: 'm1', channel_id: 'c1', content, author: { id: '111111111111111111', bot: false }, mentions: [], ...extra });

test('hello: identifies with the token, message intents and an online status, and heartbeats', async () => {
  const g = bot();
  await g.ensure();
  g.sock.emit({ op: 10, d: { heartbeat_interval: 45000 } });
  const id = g.sock.sent.find((x) => x.op === 2);
  assert.equal(id.d.token, 'tok');
  assert.equal(id.d.intents, INTENTS);
  assert.ok(INTENTS & 32768, 'message content');
  assert.equal(id.d.presence.status, 'online');
  g.sock.emit({ op: 1 });
  assert.ok(g.sock.sent.some((x) => x.op === 1), 'answers a heartbeat request');
  g.sock.emit({ op: 0, t: 'READY', s: 1, d: { session_id: 'S', resume_gateway_url: 'wss://resume.discord.gg' } });
  assert.equal(g.session, 'S');
  g.stop();
});

test('+stats replies in the channel with the card; +stats @member asks about them', async () => {
  const g = bot();
  await g.onMessage(msg('+stats'));
  assert.equal(g.posts[0].path, '/channels/c1/messages');
  assert.equal(g.posts[0].body.embeds[0].title, 'gravdy');
  assert.equal(g.posts[0].body.message_reference.message_id, 'm1');
  assert.equal(g.posts[0].body.flags, undefined);
  await g.onMessage(msg('+stats <@222>', { mentions: [{ id: '222222222222222222' }] }));
  assert.match(g.posts[1].body.content, /has not linked/);
});

test('other messages, unknown commands and bots are ignored; +help and +top answer', async () => {
  assert.equal(parseCommand(msg('hello +stats')), null);
  assert.equal(parseCommand(msg('+dance')), null);
  assert.equal(parseCommand(msg('+stats', { author: { id: '1', bot: true } })), null);
  assert.equal(parseCommand(msg('+STATS')).data.name, 'stats');
  const g = bot();
  await g.onMessage(msg('+help'));
  await g.onMessage(msg('+top'));
  assert.match(g.posts[0].body.embeds[0].description, /\+stats/);
  assert.match(g.posts[1].body.embeds[0].description, /698\.1/);
});

test('without the token set, it says so instead of connecting', async () => {
  const g = new Gateway({}, { DB: null });
  assert.deepEqual(await g.ensure(), { connected: false, why: 'DISCORD_BOT_TOKEN is not set' });
});
