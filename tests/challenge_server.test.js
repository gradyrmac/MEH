// Server tests for 1v1 challenges. The real handlers run against an in-memory SQLite database
// (node:sqlite) that stands in for Cloudflare D1, with a clock the tests control.
// Run: node --test tests/challenge_server.test.js
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import SONU from '../js/sonuscore.js';
import { sha256 } from '../functions/api/_lib.js';
import * as challenge from '../functions/api/challenge.js';
import * as friends from '../functions/api/friends.js';

const SEC = 1000;
const MIN = 60 * SEC;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;
const BASE = 1_700_000_000_000;

let now = BASE;
const realNow = Date.now;
Date.now = () => now;
after(() => { Date.now = realNow; });

// A D1 stand-in with the calls the handlers use: prepare, bind, first, all, run.
function fakeD1(db) {
  return {
    prepare(sql) {
      const stmt = db.prepare(sql);
      let args = [];
      const api = {
        bind(...a) { args = a; return api; },
        async first() { const row = stmt.get(...args); return row === undefined ? null : row; },
        async all() { return { results: stmt.all(...args) }; },
        async run() {
          const info = stmt.run(...args);
          return { meta: { last_row_id: Number(info.lastInsertRowid), changes: Number(info.changes) } };
        }
      };
      return api;
    }
  };
}

// Three users: alice and bob are friends, carol is not friends with anyone.
async function world() {
  now = BASE;
  const db = new DatabaseSync(':memory:');
  db.exec(readFileSync(new URL('../functions/schema.sql', import.meta.url), 'utf8'));
  // Production has these user columns from earlier rounds; the schema keeps them as commented ALTER lines.
  db.exec('ALTER TABLE users ADD COLUMN last_seen INTEGER DEFAULT 0; ALTER TABLE users ADD COLUMN referred_by INTEGER; ' +
    'ALTER TABLE users ADD COLUMN role TEXT; ALTER TABLE users ADD COLUMN public_json TEXT; ' +
    'ALTER TABLE users ADD COLUMN discord_id TEXT; ALTER TABLE users ADD COLUMN discord_name TEXT;');
  const env = { DB: fakeD1(db) };
  const users = {};
  for (const name of ['alice', 'bob', 'carol']) {
    const r = db.prepare('INSERT INTO users (username, display, pass_salt, pass_hash, created) VALUES (?, ?, ?, ?, ?)')
      .run(name, name, 's', 'h', 0);
    const id = Number(r.lastInsertRowid);
    const token = name + '-token';
    db.prepare('INSERT INTO sessions (token_hash, user_id, expires) VALUES (?, ?, ?)').run(await sha256(token), id, BASE + 30 * DAY);
    users[name] = { id, username: name, cookie: `meh_session=${token}` };
  }
  db.prepare("INSERT INTO friendships (user_lo, user_hi, status, requested_by, created) VALUES (?, ?, 'accepted', ?, 0)")
    .run(users.alice.id, users.bob.id, users.alice.id);
  return { db, env, users };
}

function call(handler, env, user, body) {
  const headers = { cookie: user.cookie };
  if (body) headers['content-type'] = 'application/json';
  const request = new Request('https://meh.test/api/challenge', {
    method: body ? 'POST' : 'GET', headers, body: body ? JSON.stringify(body) : undefined
  });
  return handler({ request, env }).then(async (res) => ({ status: res.status, body: await res.json() }));
}
const act = (w, who, body) => call(challenge.onRequestPost, w.env, w.users[who], body);
const state = (w, who) => call(challenge.onRequestGet, w.env, w.users[who]);

// A full run of 'budgetMs': every question takes msEach, and every wrongEvery-th answer is wrong (if set).
// A run that ends partway through a question gets a final timeout entry, as the browser sends it.
function wrongOf(cfg, answer) {
  if (cfg.cat === 'pitch') return (answer + 1) % 12;
  if (cfg.cat === 'tuning') return SONU.lists.TUNE_SHAPES.find((x) => x !== answer);
  return cfg.pool.find((x) => x !== answer);
}
function makeLog(cfg, seed, budgetMs, { msEach = 2000, wrongEvery = 0 } = {}) {
  const r = SONU.rng(seed);
  const log = [];
  let left = budgetMs;
  let i = 0;
  while (left >= msEach) {
    const d = SONU.draw(cfg, r);
    const wrong = wrongEvery > 0 && i % wrongEvery === wrongEvery - 1;
    log.push(wrong ? { i, o: 'wrong', ch: wrongOf(cfg, d.answer), ms: msEach } : { i, o: 'ok', ch: d.answer, ms: msEach });
    left -= msEach;
    i += 1;
  }
  if (left > 0) {
    SONU.draw(cfg, r);
    log.push({ i, o: 'timeout', ms: left });
  }
  return log;
}
const intervals = (over = {}) => ({ cat: 'intervals', len: 30, pool: [0, 4, 7, 12], just: false, melodic: true, arp: false, gap: 0.4, next: 0, instr: 'wave', ...over });
const aud = (over = {}) => ({ ref: 'note', count: 3, ...over });
const rounds = (n, ok, secs) => Array.from({ length: n }, () => (ok ? { ok: true, secs } : { ok: false }));

test('a live speedrun: both start together, the questions are the same, and the higher Sonuscore wins', async () => {
  const w = await world();
  let r = await act(w, 'alice', { action: 'create', to: 'bob', game: 'ear', mode: 'live', config: intervals() });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const id = r.body.id;

  const incoming = await state(w, 'bob');
  assert.equal(incoming.body.incoming.length, 1);
  assert.equal(incoming.body.incoming[0].opponent.username, 'alice');
  assert.equal(incoming.body.incoming[0].expires, BASE + MIN, 'a challenge waits a minute');
  assert.equal(incoming.body.incoming[0].seed, undefined, 'the seed is never in the state');

  r = await act(w, 'bob', { action: 'respond', id, accept: true });
  assert.equal(r.body.match.status, 'active');
  const startAt = r.body.match.startAt;
  assert.equal(startAt, BASE + 10 * SEC, 'live matches get a ten-second countdown');

  r = await act(w, 'alice', { action: 'begin', id });
  assert.equal(r.status, 425, 'no run before the start');
  now = startAt;
  const a = await act(w, 'alice', { action: 'begin', id });
  const b = await act(w, 'bob', { action: 'begin', id });
  assert.equal(a.status, 200);
  assert.equal(b.status, 200);
  assert.equal(a.body.seed, b.body.seed, 'both players get the same questions');
  assert.equal(a.body.startedAt, startAt);
  const cfg = { ...a.body.config, seed: a.body.seed };

  now = startAt + 30 * SEC;
  const logA = makeLog(cfg, cfg.seed, 30 * SEC);
  r = await act(w, 'alice', { action: 'submit', id, log: logA });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.match.them.submitted, false, 'live: the other score stays hidden until both are in');
  assert.equal(r.body.match.them.score, undefined);

  const logB = makeLog(cfg, cfg.seed, 30 * SEC, { wrongEvery: 2 });
  r = await act(w, 'bob', { action: 'submit', id, log: logB });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.match.status, 'finished');
  assert.equal(r.body.match.winner, 'them', 'bob sees alice as the winner');

  const scoreA = SONU.scoreSpeed(cfg, logA).score;
  const scoreB = SONU.scoreSpeed(cfg, logB).score;
  assert.ok(scoreA > scoreB);
  const done = await state(w, 'alice');
  assert.equal(done.body.results.length, 1);
  assert.equal(done.body.results[0].winner, 'me');
  assert.equal(done.body.results[0].me.score, scoreA);
  assert.equal(done.body.results[0].them.score, scoreB, 'the score is shown once the match is over');
  assert.deepEqual(done.body.record, { wins: 1, losses: 0 });

  const fl = await call(friends.onRequestGet, w.env, w.users.bob);
  const alice = fl.body.friends.find((x) => x.username === 'alice');
  assert.deepEqual([alice.wins, alice.losses], [0, 1], 'friends see the 1v1 record');
});

test('a turn match: the challenger plays first, the challenged player sees the score to beat, and each run is checked', async () => {
  const w = await world();
  let r = await act(w, 'alice', { action: 'create', to: 'bob', game: 'ear', mode: 'turn', config: intervals({ len: 30, pool: [0, 3, 4, 7, 12], just: true, next: 600, instr: 'piano' }) });
  const id = r.body.id;
  r = await act(w, 'bob', { action: 'respond', id, accept: true });
  assert.equal(r.body.match.turn, 'them', 'the challenger goes first');

  r = await act(w, 'bob', { action: 'begin', id });
  assert.equal(r.status, 409, 'not your turn');

  r = await act(w, 'alice', { action: 'begin', id });
  assert.equal(r.status, 200);
  const { seed, config, startedAt } = r.body;
  const cfg = { ...config, seed };
  assert.equal(config.instr, 'piano');
  assert.equal((await act(w, 'alice', { action: 'begin', id })).status, 409, 'one run each');

  now = startedAt + 20 * SEC;
  r = await act(w, 'alice', { action: 'submit', id, log: makeLog(cfg, seed, 30 * SEC) });
  assert.equal(r.status, 400, 'a submission that comes in too early is refused');

  now = startedAt + 30 * SEC;
  const made = makeLog(cfg, seed, 30 * SEC);
  made[0].ch = made[0].ch === 0 ? 4 : 0;
  made[0].o = 'ok';
  r = await act(w, 'alice', { action: 'submit', id, log: made });
  assert.equal(r.status, 400, 'an answer marked right that is not right is refused');

  const fast = makeLog(cfg, seed, 30 * SEC, { msEach: 100 });
  r = await act(w, 'alice', { action: 'submit', id, log: fast });
  assert.equal(r.status, 400, 'answers faster than a person can make them are refused');

  r = await act(w, 'alice', { action: 'submit', id, log: makeLog(cfg, seed, 30 * SEC, { wrongEvery: 3 }) });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.match.turn, 'them', 'now it is bob\'s turn');
  const aliceScore = r.body.match.me.score;

  const bobsView = await state(w, 'bob');
  assert.equal(bobsView.body.active[0].turn, 'me');
  assert.equal(bobsView.body.active[0].them.score, aliceScore, 'the challenged player sees the score to beat');

  now = startedAt + 30 * SEC + 5 * MIN;
  r = await act(w, 'bob', { action: 'begin', id });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const cfgB = { ...r.body.config, seed: r.body.seed };
  now = r.body.startedAt + 30 * SEC;
  r = await act(w, 'bob', { action: 'submit', id, log: makeLog(cfgB, cfgB.seed, 30 * SEC) });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.match.status, 'finished');
  assert.equal(r.body.match.winner, 'me', 'bob\'s perfect run beats alice\'s run with wrong answers');
});

test('a challenge nobody answers in a minute counts as a decline', async () => {
  const w = await world();
  const r = await act(w, 'alice', { action: 'create', to: 'bob', game: 'ear', mode: 'live', config: intervals() });
  now = BASE + MIN + 1;
  const s = await state(w, 'bob');
  assert.equal(s.body.incoming.length, 0, 'the pop-up is gone');
  const row = w.db.prepare('SELECT status FROM challenges WHERE id = ?').get(r.body.id);
  assert.equal(row.status, 'expired');
  const late = await act(w, 'bob', { action: 'respond', id: r.body.id, accept: true });
  assert.equal(late.status, 409);
  const notes = w.db.prepare('SELECT kind FROM notifications WHERE user_id = ?').all(w.users.alice.id);
  assert.equal(notes.length, 0, 'the sender gets no inbox notes (the waiting screen shows the answer)');
});

test('one inbox note per challenge: the request, to the one challenged; answering it marks it read', async () => {
  for (const accept of [false, true]) {
    const w = await world();
    const r = await act(w, 'alice', { action: 'create', to: 'bob', game: 'ear', mode: 'live', config: intervals() });
    let bobNotes = w.db.prepare('SELECT kind, read FROM notifications WHERE user_id = ?').all(w.users.bob.id);
    assert.deepEqual(bobNotes.map((n) => [n.kind, n.read]), [['challenge', 0]]);
    const d = await act(w, 'bob', { action: 'respond', id: r.body.id, accept });
    assert.equal(d.body.match.status, accept ? 'active' : 'declined');
    bobNotes = w.db.prepare('SELECT kind, read FROM notifications WHERE user_id = ?').all(w.users.bob.id);
    assert.deepEqual(bobNotes.map((n) => [n.kind, n.read]), [['challenge', 1]], 'answering marks the request read');
    const aliceNotes = w.db.prepare('SELECT kind FROM notifications WHERE user_id = ?').all(w.users.alice.id);
    assert.equal(aliceNotes.length, 0, 'the sender gets nothing');
  }
});

test('a player who misses the live start forfeits, and the other player wins with a result', async () => {
  const w = await world();
  let r = await act(w, 'alice', { action: 'create', to: 'bob', game: 'ear', mode: 'live', config: intervals() });
  const id = r.body.id;
  r = await act(w, 'bob', { action: 'respond', id, accept: true });
  now = r.body.match.startAt;
  const a = await act(w, 'alice', { action: 'begin', id });
  const cfg = { ...a.body.config, seed: a.body.seed };
  now = a.body.startedAt + 30 * SEC;
  r = await act(w, 'alice', { action: 'submit', id, log: makeLog(cfg, cfg.seed, 30 * SEC) });
  assert.equal(r.body.match.status, 'active', 'still waiting on bob, who has not begun');

  now = a.body.startedAt + 30 * SEC + 40 * SEC;
  const s = await state(w, 'alice');
  assert.equal(s.body.results.length, 1);
  assert.equal(s.body.results[0].winner, 'me');
  assert.equal(s.body.results[0].them.forfeited, true);
  const late = await act(w, 'bob', { action: 'begin', id });
  assert.equal(late.status, 409, 'bob cannot start after missing the start');
});

test('a live match where nobody starts is void: no winner and no record', async () => {
  const w = await world();
  let r = await act(w, 'alice', { action: 'create', to: 'bob', game: 'ear', mode: 'live', config: intervals() });
  r = await act(w, 'bob', { action: 'respond', id: r.body.id, accept: true });
  now = BASE + 10 * SEC + 31 * SEC;
  const s = await state(w, 'alice');
  assert.equal(s.body.results.length, 1);
  assert.equal(s.body.results[0].winner, 'void');
  assert.deepEqual(s.body.record, { wins: 0, losses: 0 });
});

test('a turn that is not taken within a day ends the match, and the other player wins', async () => {
  const w = await world();
  let r = await act(w, 'alice', { action: 'create', to: 'bob', game: 'ear', mode: 'turn', config: intervals() });
  r = await act(w, 'bob', { action: 'respond', id: r.body.id, accept: true });
  now = BASE + 24 * HOUR + 1;
  const s = await state(w, 'bob');
  assert.equal(s.body.results.length, 1);
  assert.equal(s.body.results[0].winner, 'me', 'bob wins because alice did not play her turn');
});

test('two identical runs are a draw, and a draw leaves the record alone', async () => {
  const w = await world();
  let r = await act(w, 'alice', { action: 'create', to: 'bob', game: 'ear', mode: 'live', config: intervals() });
  const id = r.body.id;
  r = await act(w, 'bob', { action: 'respond', id, accept: true });
  now = r.body.match.startAt;
  const a = await act(w, 'alice', { action: 'begin', id });
  const b = await act(w, 'bob', { action: 'begin', id });
  const cfg = { ...a.body.config, seed: a.body.seed };
  now = a.body.startedAt + 30 * SEC;
  const same = makeLog(cfg, cfg.seed, 30 * SEC, { wrongEvery: 4 });
  await act(w, 'alice', { action: 'submit', id, log: same });
  r = await act(w, 'bob', { action: 'submit', id, log: same });
  assert.equal(r.body.match.winner, 'draw');
  assert.equal(b.status, 200);
  const s = await state(w, 'alice');
  assert.deepEqual(s.body.record, { wins: 0, losses: 0 });
});

test('Auditation: ten rounds, the fastest finds win, and a run that is too quick is refused', async () => {
  const w = await world();
  let r = await act(w, 'alice', { action: 'create', to: 'bob', game: 'aud', mode: 'live', config: aud({ instr: 'piano' }) });
  const id = r.body.id;
  r = await act(w, 'bob', { action: 'respond', id, accept: true });
  now = r.body.match.startAt;
  const a = await act(w, 'alice', { action: 'begin', id });
  const b = await act(w, 'bob', { action: 'begin', id });
  assert.equal(a.body.config.instr, 'piano');
  assert.equal(a.body.config.rounds, 10, 'always ten rounds');

  // Ten rounds of 2 seconds each: a note-first reference (1.2 s), a 3 s countdown, the 2 s sing and a 1.2 s pause.
  const minMs = 10 * (1200 + 3000 + 2000 + 1200);
  now = a.body.startedAt + minMs - 10 * SEC;
  r = await act(w, 'alice', { action: 'submit', id, rounds: rounds(10, true, 2) });
  assert.equal(r.status, 400, 'a run that could not have finished yet is refused');

  now = a.body.startedAt + minMs;
  r = await act(w, 'alice', { action: 'submit', id, rounds: rounds(10, true, 2) });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const aScore = SONU.scoreAud({ game: 'aud', ref: 'note', count: 3, rounds: 10 }, rounds(10, true, 2)).score;
  assert.equal(r.body.match.me.score, aScore);

  // Bob misses every round. Every miss takes the full 25 seconds.
  const missMs = 10 * (1200 + 3000 + 25000 + 1200);
  now = b.body.startedAt + missMs;
  r = await act(w, 'bob', { action: 'submit', id, rounds: rounds(10, false) });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.match.winner, 'them', 'bob sees alice as the winner');
  assert.equal(r.body.match.them.score, aScore);
});

test('a challenge is only for friends, with a valid game and a sensible setting', async () => {
  const w = await world();
  let r = await act(w, 'alice', { action: 'create', to: 'carol', game: 'ear', mode: 'live', config: intervals() });
  assert.equal(r.status, 403, 'carol is not a friend');
  r = await act(w, 'alice', { action: 'create', to: 'bob', game: 'ear', mode: 'sometimes', config: intervals() });
  assert.equal(r.status, 400);
  r = await act(w, 'alice', { action: 'create', to: 'bob', game: 'ear', mode: 'live', config: intervals({ pool: [0] }) });
  assert.equal(r.status, 400, 'at least two intervals');
  r = await act(w, 'alice', { action: 'create', to: 'bob', game: 'ear', mode: 'live', config: intervals({ pool: [0, 99] }) });
  assert.equal(r.status, 400, 'unknown intervals are refused');
  r = await act(w, 'alice', { action: 'create', to: 'bob', game: 'ear', mode: 'live', config: intervals({ len: 45 }) });
  assert.equal(r.status, 400, 'only 30, 60 or 120 seconds');
  r = await act(w, 'alice', { action: 'create', to: 'bob', game: 'ear', mode: 'live', config: intervals({ instr: 'meow' }) });
  assert.equal(r.status, 200, 'Meow is not offered in challenges, so it falls back to Wave');
  assert.equal(w.db.prepare('SELECT config FROM challenges WHERE id = ?').get(r.body.id).config.includes('"instr":"wave"'), true);
  r = await act(w, 'alice', { action: 'create', to: 'bob', game: 'ear', mode: 'live', config: intervals() });
  assert.equal(r.status, 409, 'one open challenge at a time between two players');
  r = await act(w, 'alice', { action: 'create', to: 'alice', game: 'ear', mode: 'live', config: intervals() });
  assert.equal(r.status, 400, 'not against yourself');
});

test('an answer that does not match the seed cannot be submitted, and the first valid run is kept', async () => {
  const w = await world();
  let r = await act(w, 'alice', { action: 'create', to: 'bob', game: 'ear', mode: 'turn', config: intervals() });
  const id = r.body.id;
  await act(w, 'bob', { action: 'respond', id, accept: true });
  r = await act(w, 'alice', { action: 'begin', id });
  const cfg = { ...r.body.config, seed: r.body.seed };
  now = r.body.startedAt + 30 * SEC;
  const bogus = makeLog(cfg, cfg.seed, 30 * SEC);
  bogus[2].o = 'wrong';
  bogus[2].ch = 'nonsense';
  r = await act(w, 'alice', { action: 'submit', id, log: bogus });
  assert.equal(r.status, 400);
  r = await act(w, 'alice', { action: 'submit', id, log: makeLog(cfg, cfg.seed, 30 * SEC) });
  assert.equal(r.status, 200);
  r = await act(w, 'alice', { action: 'submit', id, log: makeLog(cfg, cfg.seed, 30 * SEC) });
  assert.equal(r.status, 409, 'once a result is in, it stays');
});

test('the friends list still works, with the record in it', async () => {
  const w = await world();
  const before = await call(friends.onRequestGet, w.env, w.users.alice);
  assert.equal(before.status, 200);
  assert.equal(before.body.friends[0].username, 'bob');
  assert.equal(before.body.friends[0].wins, 0);
  assert.equal(before.body.friends[0].losses, 0);
  const add = await call(friends.onRequestPost, w.env, w.users.carol, { action: 'request', username: 'alice' });
  assert.equal(add.status, 200, JSON.stringify(add.body));
  const carols = await call(friends.onRequestGet, w.env, w.users.carol);
  assert.equal(carols.body.friends[0].status, 'outgoing');
  assert.equal(carols.body.friends[0].wins, 0, 'no record until a match is played');
});

test('a run can take much longer than its length in real time (playback and gaps), up to its cap', async () => {
  const w = await world();
  let r = await act(w, 'alice', { action: 'create', to: 'bob', game: 'ear', mode: 'live', config: intervals({ len: 30, gap: 1.2, next: 1200 }) });
  const id = r.body.id;
  r = await act(w, 'bob', { action: 'respond', id, accept: true });
  now = r.body.match.startAt;
  const a = await act(w, 'alice', { action: 'begin', id });
  const b = await act(w, 'bob', { action: 'begin', id });
  const cfg = { ...a.body.config, seed: a.body.seed };
  // Playback and gaps stretch the run to 200 s of real time. That is fine: a 30-second run's cap is 5 minutes.
  now = a.body.startedAt + 200 * SEC;
  r = await act(w, 'alice', { action: 'submit', id, log: makeLog(cfg, cfg.seed, 30 * SEC, { wrongEvery: 2 }) });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  // Bob is still going at 400 s, past the cap, so his run is forfeit and alice wins.
  now = b.body.startedAt + 400 * SEC;
  const s = await state(w, 'bob');
  assert.equal(s.body.results.length, 1);
  assert.equal(s.body.results[0].winner, 'them', 'bob sees alice win');
  assert.equal(s.body.results[0].me.forfeited, true);
  const late = await act(w, 'bob', { action: 'submit', id, log: makeLog(cfg, cfg.seed, 30 * SEC) });
  assert.equal(late.status, 409, 'a result after the cap is refused');
});

test('leaving the page in the middle of a run forfeits it at once, so the other player is not kept waiting', async () => {
  const w = await world();
  let r = await act(w, 'alice', { action: 'create', to: 'bob', game: 'ear', mode: 'live', config: intervals() });
  const id = r.body.id;
  r = await act(w, 'bob', { action: 'respond', id, accept: true });
  now = r.body.match.startAt;
  const a = await act(w, 'alice', { action: 'begin', id });
  await act(w, 'bob', { action: 'begin', id });
  const cfg = { ...a.body.config, seed: a.body.seed };
  now = a.body.startedAt + 5 * SEC;
  const q = await act(w, 'bob', { action: 'quit', id });
  assert.equal(q.status, 200);
  assert.equal(q.body.match.status, 'active', 'alice has not finished yet');
  now = a.body.startedAt + 30 * SEC;
  r = await act(w, 'alice', { action: 'submit', id, log: makeLog(cfg, cfg.seed, 30 * SEC) });
  assert.equal(r.body.match.status, 'finished');
  assert.equal(r.body.match.winner, 'me', 'bob forfeited, so alice wins');
  const again = await act(w, 'bob', { action: 'quit', id });
  assert.equal(again.status, 200, 'quitting again changes nothing');
  assert.equal(again.body.match.winner, 'them');
});

test('quitting before starting does nothing: the start-time rule still decides', async () => {
  const w = await world();
  let r = await act(w, 'alice', { action: 'create', to: 'bob', game: 'ear', mode: 'live', config: intervals() });
  const id = r.body.id;
  r = await act(w, 'bob', { action: 'respond', id, accept: true });
  now = r.body.match.startAt;
  const q = await act(w, 'bob', { action: 'quit', id });
  assert.equal(q.status, 200);
  assert.equal(q.body.match.status, 'active');
  assert.equal(q.body.match.me.started, false);
});

test('the payloads the browser really sends are accepted: an Ear speedrun (begun as a speedrun) and an Auditation', async () => {
  // The Ear payload exactly as the friends form sent it in the browser check: the default 13-interval pool, piano, 60 seconds, next 0.
  const w = await world();
  const earConfig = { cat: 'intervals', just: false, melodic: true, arp: false, gap: 0.4, next: 0, pool: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12], len: 60, instr: 'piano' };
  let r = await act(w, 'alice', { action: 'create', to: 'bob', game: 'ear', mode: 'live', config: earConfig });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const id = r.body.id;
  r = await act(w, 'bob', { action: 'respond', id, accept: true });
  now = r.body.match.startAt;
  const a = await act(w, 'alice', { action: 'begin', id });
  assert.equal(a.status, 200, JSON.stringify(a.body));
  assert.equal(a.body.config.mode, 'speed', 'the browser relies on the server to say this is a speedrun');
  assert.equal(a.body.config.len, 60);
  assert.equal(a.body.config.instr, 'piano');

  // The Auditation payload exactly as the friends form sent it. Only one open challenge per pair, so it gets a fresh world.
  const w2 = await world();
  r = await act(w2, 'alice', { action: 'create', to: 'bob', game: 'aud', mode: 'live', config: { instr: 'piano', ref: 'note', count: 3 } });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  r = await act(w2, 'bob', { action: 'respond', id: r.body.id, accept: true });
  assert.equal(r.status, 200, JSON.stringify(r.body));
});

test('the full challenge form: chords, scales and perfect pitch with their own pools and settings are accepted and replayed', async () => {
  const cases = [
    // Exactly what the phone check sent: four chords, arpeggiated, quick gap, just tuning, 60 s.
    { cat: 'chords', len: 60, instr: 'piano', just: true, melodic: true, arp: true, gap: 0.15, next: 0, pool: ['maj', 'min', 'dim', 'aug'] },
    { cat: 'scales', len: 30, instr: 'wave', just: false, melodic: true, arp: false, gap: 0.4, next: 600, pool: ['major', 'minor', 'dorian'] },
    { cat: 'pitch', len: 120, instr: 'piano', just: false, melodic: true, arp: false, gap: 0.4, next: 1200, octaves: [3, 4] },
    { cat: 'tuning', len: 30, instr: 'wave', just: false, melodic: true, arp: false, gap: 0.8, next: 0, octaves: [2, 4], cents: 10 },
    { cat: 'scales', len: 30, instr: 'piano', just: false, melodic: true, arp: false, gap: 0.4, next: 0, pool: ['major', 'minor'], root: 9 }
  ];
  for (const config of cases) {
    const w = await world();
    let r = await act(w, 'alice', { action: 'create', to: 'bob', game: 'ear', mode: 'turn', config });
    assert.equal(r.status, 200, config.cat + ': ' + JSON.stringify(r.body));
    const id = r.body.id;
    r = await act(w, 'bob', { action: 'respond', id, accept: true });
    assert.equal(r.status, 200);
    const b = await act(w, 'alice', { action: 'begin', id });
    assert.equal(b.status, 200, JSON.stringify(b.body));
    assert.equal(b.body.config.cat, config.cat);
    if (config.pool) assert.deepEqual(b.body.config.pool.slice().sort(), config.pool.slice().sort());
    else assert.deepEqual(b.body.config.octaves, config.octaves);
    if (config.cents) assert.equal(b.body.config.cents, config.cents);
    if (config.root != null) assert.equal(b.body.config.root, config.root);
    assert.equal(b.body.config.arp, config.arp);
    assert.equal(b.body.config.gap, config.gap);
    // A run on those settings is replayed and scored by the shared rules.
    const log = makeLog(b.body.config, b.body.seed, config.len * 1000, { msEach: 1500 });
    now += config.len * 1000 + 30 * SEC;   // the run takes its length plus playback in real time
    const s = await act(w, 'alice', { action: 'submit', id, log });
    assert.equal(s.status, 200, JSON.stringify(s.body));
    assert.ok(s.body.match.me.score > 0);
  }
  // A chord pool of one is refused (nothing to tell apart).
  const w = await world();
  const r = await act(w, 'alice', { action: 'create', to: 'bob', game: 'ear', mode: 'turn', config: { ...cases[0], pool: ['maj'] } });
  assert.equal(r.status, 400);
});
