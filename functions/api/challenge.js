// 1v1 challenges between friends.
// The browser plays a speedrun or an Auditation round. The server keeps the clock, draws the same questions from the
// seed (js/sonuscore.js, the same file the browser uses), checks the answers and the timing, scores each run, and decides
// the winner. This is a plausibility check, not proof: a determined player can script answers. It stops made-up results,
// submissions that come in too early, and second attempts at the same questions.
// A speedrun's wall-clock cap is generous (10 times its length, at least 5 minutes): playback and the gaps between
// questions are not part of its length, so a run can take several times its length in real time. Leaving the page in the
// middle of a run (quit) forfeits it at once, so the other player is not kept waiting for the cap.
import SONU from '../../js/sonuscore.js';
import { json, readJson, currentUser, notify } from './_lib.js';

const PENDING_MS = 60 * 1000;          // no answer within a minute counts as a decline
const COUNTDOWN_MS = 10 * 1000;        // live: time to get ready after accepting
const LIVE_LATE_MS = 30 * 1000;        // live: a player who has not begun this long after the start forfeits
const TURN_MS = 24 * 60 * 60 * 1000;   // turn-based: time each player has for their turn
const GRACE_MS = 2 * 60 * 1000;        // Auditation: time allowed beyond its rounds before a missing result forfeits
const RUN_CAP_MIN_MS = 5 * 60 * 1000;  // speedrun: the least time a run may take on the server's clock (see runCapMs)
const RUN_CAP_MULT = 10;               // speedrun: a run may take this many times its length on the server's clock
const SUBMIT_TOL_MS = 2500;            // slack for clock differences between the server and the browser
const AUD_ROUNDS = 10;
const AUD_ROUND_MAX_MS = 33000;        // upper bound for one Auditation round (sec-audiate.js)
const AUD_MAX_SECS = 25;
const RECENT_MS = 14 * 24 * 60 * 60 * 1000;
const MAX_OPEN_OUT = 5;                // pending challenges one player may have out at once
const MAX_SENT_HOUR = 10;              // challenges one player may send in an hour
const ROOT_NAMES = ['C', 'C♯', 'D', 'D♯', 'E', 'F', 'F♯', 'G', 'G♯', 'A', 'A♯', 'B'];
const KIND_NAMES = { intervals: 'Intervals', chords: 'Chords', scales: 'Scales', pitch: 'Perfect pitch', tuning: 'Tuning' };
const REF_NAMES = { note: 'note first', tonic: 'C, then the note', none: 'no reference' };

export async function onRequestGet({ request, env }) {
  const me = await currentUser(request, env);
  if (!me) return json({ error: 'Sign in first.' }, 401);
  const t = Date.now();
  const rows = await env.DB.prepare(
    `SELECT * FROM challenges
      WHERE (challenger_id = ? OR challenged_id = ?)
        AND (status IN ('pending', 'active') OR (status IN ('finished', 'void') AND finished > ?))
      ORDER BY created DESC LIMIT 60`
  ).bind(me.id, me.id, t - RECENT_MS).all();
  const list = [];
  for (const row of rows.results || []) list.push(await resolve(env, row, t));
  const people = await peopleFor(env, list.flatMap((r) => [r.challenger_id, r.challenged_id]));
  const views = list.map((r) => view(r, me.id, people, t));
  return json({
    serverNow: t,
    incoming: views.filter((v) => v.status === 'pending' && v.role === 'challenged'),
    outgoing: views.filter((v) => v.status === 'pending' && v.role === 'challenger'),
    active: views.filter((v) => v.status === 'active'),
    results: views.filter((v) => v.status === 'finished' || v.status === 'void'),
    record: await recordOf(env, me.id)
  });
}

export async function onRequestPost({ request, env }) {
  const me = await currentUser(request, env);
  if (!me) return json({ error: 'Sign in first.' }, 401);
  const body = await readJson(request);
  if (!body) return json({ error: 'Something went wrong. Try again.' }, 400);
  const t = Date.now();
  const action = String(body.action || '');
  if (action === 'create') return create(env, me, body, t);
  const id = Number(body.id);
  const row = Number.isInteger(id) ? await env.DB.prepare('SELECT * FROM challenges WHERE id = ?').bind(id).first() : null;
  if (!row || !sideOf(row, me.id)) return json({ error: 'That challenge is not yours.' }, 404);
  const r = await resolve(env, row, t);
  if (action === 'respond') return respond(env, me, r, body, t);
  if (action === 'cancel') return cancel(env, me, r, t);
  if (action === 'begin') return begin(env, me, r, t);
  if (action === 'submit') return submit(env, me, r, body, t);
  if (action === 'quit') return quit(env, me, r, t);
  return json({ error: 'Unknown action.' }, 400);
}

/* ---------- actions ---------- */

async function create(env, me, body, t) {
  const name = String(body.to || '').trim().replace(/^@/, '').toLowerCase();
  if (!/^[a-z0-9_]{3,20}$/.test(name)) return json({ error: 'That username does not look right.' }, 400);
  const other = await env.DB.prepare('SELECT id, username, display FROM users WHERE username = ?').bind(name).first();
  if (!other) return json({ error: 'No account has that username.' }, 404);
  if (other.id === me.id) return json({ error: 'That is you.' }, 400);
  const lo = Math.min(me.id, other.id);
  const hi = Math.max(me.id, other.id);
  const friend = await env.DB.prepare('SELECT status FROM friendships WHERE user_lo = ? AND user_hi = ?').bind(lo, hi).first();
  if (!friend || friend.status !== 'accepted') return json({ error: 'Challenges are for friends. Add them first.' }, 403);

  const game = body.game === 'ear' || body.game === 'aud' ? body.game : null;
  const mode = body.mode === 'live' || body.mode === 'turn' ? body.mode : null;
  if (!game || !mode) return json({ error: 'Pick a game and a mode.' }, 400);
  const built = buildConfig(game, body.config && typeof body.config === 'object' ? body.config : {});
  if (built.error) return json({ error: built.error }, 400);

  // Settle anything stale between these two first, so an old challenge does not block a new one.
  const pair = `((challenger_id = ? AND challenged_id = ?) OR (challenger_id = ? AND challenged_id = ?))`;
  const open = await env.DB.prepare(`SELECT * FROM challenges WHERE status IN ('pending', 'active') AND ${pair}`)
    .bind(me.id, other.id, other.id, me.id).all();
  for (const row of open.results || []) await resolve(env, row, t);
  const still = await env.DB.prepare(`SELECT COUNT(*) AS n FROM challenges WHERE status IN ('pending', 'active') AND ${pair}`)
    .bind(me.id, other.id, other.id, me.id).first();
  if (still && still.n) return json({ error: `You already have a challenge open with @${other.username}.` }, 409);

  const sent = await env.DB.prepare('SELECT COUNT(*) AS n FROM challenges WHERE challenger_id = ? AND created > ?')
    .bind(me.id, t - 60 * 60 * 1000).first();
  if (sent && sent.n >= MAX_SENT_HOUR) return json({ error: 'You have sent a lot of challenges this hour. Try again later.' }, 429);
  const outgoing = await env.DB.prepare("SELECT * FROM challenges WHERE challenger_id = ? AND status = 'pending'").bind(me.id).all();
  for (const row of outgoing.results || []) await resolve(env, row, t);
  const waiting = await env.DB.prepare("SELECT COUNT(*) AS n FROM challenges WHERE challenger_id = ? AND status = 'pending'").bind(me.id).first();
  if (waiting && waiting.n >= MAX_OPEN_OUT) return json({ error: 'Wait for some open challenges to be answered first.' }, 429);

  const check = SONU.checkConfig({ ...built.cfg, seed: 0 });   // the real seed is added below, the other settings are checked now
  if (check) return json({ error: 'Those settings do not work (' + check + ').' }, 400);
  const seed = randomSeed();
  const res = await env.DB.prepare(
    `INSERT INTO challenges (challenger_id, challenged_id, game, mode, config, seed, status, created, expires)
     VALUES (?, ?, ?, ?, ?, ?, 'pending', ?, ?)`
  ).bind(me.id, other.id, game, mode, JSON.stringify(built.cfg), seed, t, t + PENDING_MS).run();
  await notify(env, other.id, 'challenge', me.id);
  return json({ ok: true, id: res.meta.last_row_id, message: `Challenge sent to @${other.username}. They have a minute to answer.` });
}

async function respond(env, me, row, body, t) {
  if (row.challenged_id !== me.id) return json({ error: 'Only the one challenged can answer.' }, 403);
  if (row.status !== 'pending') return json({ error: 'This challenge is no longer waiting for an answer.' }, 409);
  if (body.accept === true) {
    const fields = { status: 'active', responded: t };
    if (row.mode === 'live') fields.start_at = t + COUNTDOWN_MS;
    else { fields.turn_user = row.challenger_id; fields.turn_expires = t + TURN_MS; }
    await save(env, row.id, fields);
  } else {
    await save(env, row.id, { status: 'declined', responded: t });
  }
  // The inbox has one note per challenge: the request, to the one challenged. Answering it marks it read.
  // The sender gets no notes: they are on the waiting screen and see the answer there.
  await env.DB.prepare("UPDATE notifications SET read = 1 WHERE user_id = ? AND from_id = ? AND kind = 'challenge' AND read = 0")
    .bind(me.id, row.challenger_id).run();
  return reply(env, me.id, row.id, t);
}

async function cancel(env, me, row, t) {
  if (row.challenger_id !== me.id) return json({ error: 'Only the one who sent it can cancel.' }, 403);
  if (row.status !== 'pending') return json({ error: 'It is too late to cancel.' }, 409);
  await save(env, row.id, { status: 'cancelled', responded: t });
  return json({ ok: true });
}

// Starts your one run. The seed is only sent now, so nobody can study the questions before their run.
async function begin(env, me, row, t) {
  const s = sideOf(row, me.id);
  if (row.status !== 'active') return json({ error: 'This match is not running.' }, 409);
  if (row[s + '_started'] != null) return json({ error: 'This run has already started. Each player gets one run.' }, 409);
  if ((row.forfeit || '').includes(s)) return json({ error: 'You missed the start.' }, 409);
  let startedAt;
  if (row.mode === 'turn') {
    if (row.turn_user !== me.id) return json({ error: 'Waiting for the other player to finish their turn.' }, 409);
    startedAt = t;
  } else {
    if (t < row.start_at - SUBMIT_TOL_MS) return json({ error: 'Not yet.', wait: row.start_at - t }, 425);
    startedAt = row.start_at;   // both runs share one start time, so the clock is the same for both
  }
  await save(env, row.id, { [s + '_started']: startedAt });
  const cfg = parseJson(row.config, {});
  return json({ ok: true, seed: row.seed, config: cfg, startedAt, capMs: runCapMs(row, cfg), serverNow: t });
}

// The browser says goodbye when the page closes in the middle of a run (sent with keepalive). That run is forfeit at once,
// so the other player does not wait for the cap. A run that has not started, or has already a result, is left as it is.
async function quit(env, me, row, t) {
  const s = sideOf(row, me.id);
  const running = row.status === 'active' && row[s + '_started'] != null && !hasScore(row, s) && !(row.forfeit || '').includes(s);
  if (!running) return reply(env, me.id, row.id, t);
  if (row.mode === 'turn') {
    await finish(env, row, t, s);   // the turn side is the only one that can be running in a turn match
    return reply(env, me.id, row.id, t);
  }
  row.forfeit = (row.forfeit || '') + s;
  await save(env, row.id, { forfeit: row.forfeit });
  if (done(row, 'c') && done(row, 'd')) await finish(env, row, t, '');
  return reply(env, me.id, row.id, t);
}

async function submit(env, me, row, body, t) {
  const s = sideOf(row, me.id);
  if (row.status !== 'active') return json({ error: 'This match is not running.' }, 409);
  const started = row[s + '_started'];
  if (started == null) return json({ error: 'Start the run first.' }, 409);
  if (hasScore(row, s)) return json({ error: 'This result is already in.' }, 409);
  if (row.mode === 'turn' && row.turn_user !== me.id) return json({ error: 'Waiting for the other player to finish their turn.' }, 409);
  const cfg = parseJson(row.config, {});
  if (t > started + runCapMs(row, cfg)) return json({ error: 'That came in after the time limit.' }, 409);

  let res, log;
  if (row.game === 'ear') {
    log = body.log;
    res = SONU.scoreSpeed({ ...cfg, seed: row.seed }, log);
    if (!res.ok) return json({ error: 'That run did not check out (' + res.error + ').' }, 400);
    // A speedrun's length is answer time, so its result can't come in before that much wall-clock time has passed.
    if (t < started + cfg.len * 1000 - SUBMIT_TOL_MS) return json({ error: 'That came in before the run could have finished.' }, 400);
  } else {
    log = body.rounds;
    res = SONU.scoreAud(cfg, log);
    if (!res.ok) return json({ error: 'That run did not check out (' + res.error + ').' }, 400);
    if (t < started + minAudMs(cfg, log) - SUBMIT_TOL_MS) return json({ error: 'That came in before the run could have finished.' }, 400);
  }
  await save(env, row.id, {
    [s + '_score']: res.score,
    [s + '_stats']: JSON.stringify(statsOf(row.game, res)),
    [s + '_log']: JSON.stringify(log)
  });
  row[s + '_score'] = res.score;
  if (row.mode === 'turn' && s === 'c') {
    // The challenger has played, so the challenged player's turn starts now and they can see the score to beat.
    const turnExpires = t + TURN_MS;
    await save(env, row.id, { turn_user: row.challenged_id, turn_expires: turnExpires });
    row.turn_user = row.challenged_id;
    row.turn_expires = turnExpires;
    await notify(env, row.challenged_id, 'challenge_turn', row.challenger_id);
  }
  return reply(env, me.id, row.id, t);
}

/* ---------- the clock ---------- */

// Settles what time has decided. Runs on every read and write, so a challenge that has run out is settled when anyone looks.
async function resolve(env, row, t) {
  if (row.status === 'pending') {
    if (t < row.expires) return row;
    await save(env, row.id, { status: 'expired', responded: row.expires });
    row.status = 'expired';
    return row;
  }
  if (row.status !== 'active') return row;
  const cfg = parseJson(row.config, {});
  const cap = runCapMs(row, cfg);
  if (row.mode === 'turn') {
    const cur = row.turn_user === row.challenger_id ? 'c' : 'd';
    const started = row[cur + '_started'];
    const late = started != null ? t > started + cap : t > row.turn_expires;
    // A turn that runs out ends the match at once. The other player wins.
    if (late && !hasScore(row, cur)) return finish(env, row, t, cur);
  } else {
    let forfeit = row.forfeit || '';
    for (const s of ['c', 'd']) {
      if (hasScore(row, s) || forfeit.includes(s)) continue;
      const started = row[s + '_started'];
      const late = started != null ? t > started + cap : t > row.start_at + LIVE_LATE_MS;
      if (late) forfeit += s;
    }
    if (forfeit !== (row.forfeit || '')) {
      row.forfeit = forfeit;
      await save(env, row.id, { forfeit });
    }
  }
  if (done(row, 'c') && done(row, 'd')) return finish(env, row, t, '');
  return row;
}

const done = (row, s) => hasScore(row, s) || (row.forfeit || '').includes(s);

// Ends the match. forfeit is the side that forfeited on its turn (turn-based), or '' when both runs are in or forfeited.
async function finish(env, row, t, forfeit) {
  let winnerSide = null;
  let status = 'finished';
  if (forfeit) {
    row.forfeit = (row.forfeit || '') + forfeit;
    winnerSide = other(forfeit);
  } else if (hasScore(row, 'c') && hasScore(row, 'd')) {
    winnerSide = row.c_score > row.d_score ? 'c' : row.d_score > row.c_score ? 'd' : null;   // equal scores are a draw
  } else if (hasScore(row, 'c')) {
    winnerSide = 'c';
  } else if (hasScore(row, 'd')) {
    winnerSide = 'd';
  } else {
    status = 'void';   // neither player produced a result
  }
  const winnerId = winnerSide === 'c' ? row.challenger_id : winnerSide === 'd' ? row.challenged_id : null;
  row.status = status;
  row.winner_id = winnerId;
  row.finished = t;
  await save(env, row.id, { status, winner_id: winnerId, finished: t, forfeit: row.forfeit || null });
  return row;   // no inbox note: the result shows as the result card
}

/* ---------- helpers ---------- */

async function reply(env, meId, id, t, extra = {}) {
  const row = await env.DB.prepare('SELECT * FROM challenges WHERE id = ?').bind(id).first();
  const r = await resolve(env, row, t);
  const people = await peopleFor(env, [r.challenger_id, r.challenged_id]);
  return json({ ok: true, match: view(r, meId, people, t), ...extra });
}

// Builds the settings a challenge stores. Anything the browser sends is checked and put in shared order here.
// Meow is not offered in challenges (it is unlocked by level), so only Wave and Piano are accepted.
function buildConfig(game, input) {
  const instr = input.instr === 'piano' ? 'piano' : 'wave';
  if (game === 'aud') {
    const cfg = { game: 'aud', ref: String(input.ref || ''), count: Number(input.count), rounds: AUD_ROUNDS, instr };
    if (SONU.checkConfig({ ...cfg, seed: 0 })) return { error: 'Those Auditation settings do not work.' };
    return { cfg };
  }
  const cat = String(input.cat || '');
  if (!Object.prototype.hasOwnProperty.call(KIND_NAMES, cat)) return { error: 'Pick a kind.' };
  const len = Number(input.len);
  if (!SONU.lists.LENGTHS.includes(len)) return { error: 'Pick 30, 60 or 120 seconds.' };
  const cfg = {
    game: 'ear', cat, mode: 'speed', len, instr,
    just: cat !== 'pitch' && cat !== 'tuning' && input.just === true,
    melodic: input.melodic !== false,
    arp: input.arp === true,
    gap: Number(input.gap),
    next: Number(input.next)
  };
  // Inverted: intervals and scales downward, chords in random inversions.
  if (input.inv === true && (cat === 'intervals' || cat === 'scales')) cfg.inv = true;
  // Chords: an inversion pool (0 = root position … 3 = third). Checked by the shared rules below.
  if (cat === 'chords' && Array.isArray(input.invs)) {
    const invs = [...new Set(input.invs.filter((i) => Number.isInteger(i)))].sort((a, b) => a - b);
    if (invs.length && !(invs.length === 1 && invs[0] === 0)) cfg.invs = invs;
  }
  // Pinpoint: tap the second note (intervals) or the chord's root by scale degree (chords). The shared rules check the rest.
  if (input.pin === true && (cat === 'intervals' || cat === 'chords')) {
    cfg.pin = true;
    if (cat === 'chords') {
      cfg.degs = [...new Set((Array.isArray(input.degs) ? input.degs : []).map(Number).filter((d) => Number.isInteger(d)))].sort((a, b) => a - b);
      delete cfg.invs;
      if (cfg.degs.length < 2) return { error: 'Pick at least two degrees.' };
      if (input.pinWide === true) cfg.pinWide = true;
      else if (input.pinNames === true) cfg.pinNames = true;
    }
  }
  // Lock root: the same root note (0 = C) for every question. Perfect pitch has no root.
  if (input.root != null && input.root !== '' && cat !== 'pitch') {
    cfg.root = Number(input.root);
    if (!Number.isInteger(cfg.root) || cfg.root < 0 || cfg.root > 11) return { error: 'Pick a root note.' };
  }
  if (cat === 'pitch' || cat === 'tuning') {
    cfg.octaves = SONU.canonPool(cat, (Array.isArray(input.octaves) ? input.octaves : []).map(Number)) || [];
    if (cfg.octaves.length < 1) return { error: 'Pick at least one octave.' };
    if (cat === 'tuning') {
      cfg.cents = Number(input.cents);
      if (!SONU.lists.CENTS.includes(cfg.cents)) return { error: 'Pick 40, 20, 10 or 5 cents.' };
    }
  } else {
    const raw = Array.isArray(input.pool) ? input.pool : [];
    cfg.pool = SONU.canonPool(cat, cat === 'intervals' ? raw.map(Number) : raw.map(String)) || [];
    if (cfg.pool.length < 2) return { error: 'Pick at least two ' + KIND_NAMES[cat].toLowerCase() + '.' };
  }
  return { cfg };
}

function settingsLabel(game, cfg) {
  if (game === 'aud') return `Auditation · 10 rounds · ${REF_NAMES[cfg.ref] || cfg.ref} · ${cfg.count}-second countdown`;
  const kind = KIND_NAMES[cfg.cat] || cfg.cat;
  const n = SONU.optionCount(cfg);
  const INV_NAMES = ['root', '1st', '2nd', '3rd'];
  const lock = (cfg.inv ? ' · downward' : '') + (cfg.invs ? ' · inversions: ' + cfg.invs.map((i) => INV_NAMES[i]).join(', ') : '') + (cfg.root != null ? ` · root locked on ${ROOT_NAMES[cfg.root]}` : '');
  if (cfg.cat === 'tuning') return `Tuning speedrun · ${cfg.len} s · ${cfg.cents} cents · ${cfg.octaves.length} octaves · ${cfg.instr === 'piano' ? 'Piano' : 'Wave'}${lock}`;
  const tuning = cfg.cat === 'pitch' ? '' : ` · ${cfg.just ? 'just tuning' : 'equal tuning'}`;
  return `${cfg.pin ? 'Pinpoint ' + kind.toLowerCase() : kind} speedrun · ${cfg.len} s · ${n} options · ${cfg.instr === 'piano' ? 'Piano' : 'Wave'}${tuning}${lock}`;
}

// The longest a run may take on the server's clock, from its start to its result. Only answer time counts toward a
// speedrun's length, while playback and the gap between questions do not, so a run can take several times its length in
// real time. The cap is generous (10 times the length, at least 5 minutes) and only stops a run that has gone quiet.
// An Auditation run's rounds take at most 33 seconds each, so its cap is its rounds plus the grace time.
function runCapMs(row, cfg) {
  return row.game === 'ear' ? Math.max(RUN_CAP_MIN_MS, cfg.len * 1000 * RUN_CAP_MULT) : AUD_ROUNDS * AUD_ROUND_MAX_MS + GRACE_MS;
}

// The shortest an Auditation run can be, given its rounds: each round waits for the reference and the countdown,
// then takes as long as it took to sing (or the full 25 seconds when missed), then pauses for 1.2 seconds.
function minAudMs(cfg, rounds) {
  const lead = cfg.ref === 'tonic' ? 2200 : cfg.ref === 'note' ? 1200 : 400;
  return rounds.reduce((sum, rd) => sum + lead + cfg.count * 1000 + (rd.ok ? rd.secs * 1000 : AUD_MAX_SECS * 1000) + 1200, 0);
}

function statsOf(game, res) {
  if (game === 'ear') {
    return {
      score: res.score, trials: res.trials, correct: res.correct, accuracy: res.accuracy,
      answersPerMin: res.answersPerMin, bitsPerMin: res.bitsPerMin, bitsPerAnswer: res.bitsPerAnswer,
      difficulty: res.difficulty, hardOn: res.hardOn, hardOf: res.hardOf
    };
  }
  return { score: res.score, found: res.found, ceiling: res.ceiling, average: res.average };
}

// What one player is allowed to see. The other score is only shown when the match is over, or on a turn
// when it is yours to beat it. Live matches keep the other score hidden until both runs are in.
function view(row, meId, people, t) {
  const s = sideOf(row, meId);
  const o = other(s);
  const cfg = parseJson(row.config, {});
  const opp = people.get(s === 'c' ? row.challenged_id : row.challenger_id) || { username: 'unknown', display: 'unknown' };
  const over = row.status === 'finished' || row.status === 'void';
  const revealed = over || (row.mode === 'turn' && row.turn_user === meId && hasScore(row, o));
  const forfeit = row.forfeit || '';
  let winner = null;
  if (over) winner = row.status === 'void' ? 'void' : row.winner_id == null ? 'draw' : row.winner_id === meId ? 'me' : 'them';
  const active = row.status === 'active';
  return {
    id: row.id,
    status: row.status,
    game: row.game,
    mode: row.mode,
    role: s === 'c' ? 'challenger' : 'challenged',
    opponent: { username: opp.username, display: opp.display },
    label: settingsLabel(row.game, cfg),
    created: row.created,
    expires: row.status === 'pending' ? row.expires : null,
    startAt: active && row.mode === 'live' ? row.start_at : null,
    turn: active && row.mode === 'turn' ? (row.turn_user === meId ? 'me' : 'them') : null,
    turnExpires: active && row.mode === 'turn' ? row.turn_expires : null,
    me: { started: row[s + '_started'] != null, score: row[s + '_score'], stats: parseJson(row[s + '_stats'], null), forfeited: forfeit.includes(s) },
    them: revealed
      ? { submitted: hasScore(row, o), score: row[o + '_score'], stats: parseJson(row[o + '_stats'], null), forfeited: forfeit.includes(o) }
      : { submitted: hasScore(row, o), forfeited: forfeit.includes(o) },
    winner,
    finished: row.finished || null,
    serverNow: t
  };
}

async function recordOf(env, meId) {
  const row = await env.DB.prepare(
    // Two lookups, one per side, so each uses its player index instead of reading every finished match on the site.
    // A draw (no winner) counts for neither.
    `SELECT COALESCE(SUM(CASE WHEN winner_id = ? THEN 1 ELSE 0 END), 0) AS wins,
            COALESCE(SUM(CASE WHEN winner_id IS NOT NULL AND winner_id <> ? THEN 1 ELSE 0 END), 0) AS losses
       FROM (SELECT winner_id FROM challenges WHERE challenger_id = ? AND status = 'finished'
             UNION ALL
             SELECT winner_id FROM challenges WHERE challenged_id = ? AND status = 'finished')`
  ).bind(meId, meId, meId, meId).first();
  return { wins: row ? row.wins : 0, losses: row ? row.losses : 0 };
}

async function peopleFor(env, ids) {
  const uniq = [...new Set(ids.filter((x) => Number.isInteger(x)))];
  const map = new Map();
  if (!uniq.length) return map;
  const rows = await env.DB.prepare(`SELECT id, username, display FROM users WHERE id IN (${uniq.map(() => '?').join(', ')})`)
    .bind(...uniq).all();
  for (const u of rows.results || []) map.set(u.id, u);
  return map;
}

async function save(env, id, fields) {
  const keys = Object.keys(fields);
  await env.DB.prepare(`UPDATE challenges SET ${keys.map((k) => `${k} = ?`).join(', ')} WHERE id = ?`)
    .bind(...keys.map((k) => fields[k]), id).run();
}

function sideOf(row, userId) {
  return row.challenger_id === userId ? 'c' : row.challenged_id === userId ? 'd' : null;
}
const other = (s) => (s === 'c' ? 'd' : 'c');
const hasScore = (row, s) => row[s + '_score'] != null;

function parseJson(text, fallback) {
  if (text == null) return fallback;
  try { const v = JSON.parse(text); return v == null ? fallback : v; } catch (e) { return fallback; }
}

function randomSeed() {
  const b = new Uint32Array(1);
  crypto.getRandomValues(b);
  return b[0];
}
