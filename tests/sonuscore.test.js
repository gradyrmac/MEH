// Tests for js/sonuscore.js: the draws, the Sonuscore and the checks. Run with: node --test tests/
const test = require('node:test');
const assert = require('node:assert/strict');
const S = require('../js/sonuscore.js');

const ALL_INTERVALS = S.lists.SEMIS.slice(0, 13);   // 0 to 12, the default pool

function earCfg(over = {}) {
  return Object.assign({
    game: 'ear', cat: 'intervals', mode: 'speed', len: 30, instr: 'wave',
    melodic: true, arp: false, gap: 0.4, next: 600, just: false,
    pool: ALL_INTERVALS.slice(), seed: 1234
  }, over);
}

// Builds a log for a config. spec: array of { o, ms } where o is ok, wrong, skip, jump or timeout.
// Draws the same questions the server draws, so ok and wrong answers match what the check expects.
function logFor(cfg, spec) {
  const r = S.rng(cfg.seed);
  return spec.map((s, i) => {
    const q = S.draw(cfg, r);
    const e = { i, o: s.o, ms: s.ms };
    if (s.o === 'ok') e.ch = q.answer;
    if (s.o === 'wrong') e.ch = cfg.cat === 'pitch' ? (q.answer + 1) % 12 : cfg.cat === 'tuning' ? S.lists.TUNE_SHAPES.find((x) => x !== q.answer) : cfg.pool.find((x) => x !== q.answer);
    return e;
  });
}
const repeat = (n, item) => Array.from({ length: n }, () => ({ ...item }));

test('seeded generator: same seed, same numbers; values stay in [0, 1)', () => {
  const a = S.rng(42), b = S.rng(42);
  const xs = Array.from({ length: 50 }, () => a());
  const ys = Array.from({ length: 50 }, () => b());
  assert.deepEqual(xs, ys);
  assert.ok(xs.every((x) => x >= 0 && x < 1));
  const c = S.rng(43);
  const zs = Array.from({ length: 50 }, () => c());
  assert.notDeepEqual(xs, zs);
});

test('draws: same config and seed give the same questions, and every answer is on the list', () => {
  const cfg = earCfg({ pool: [0, 4, 7, 12] });
  const r1 = S.rng(cfg.seed), r2 = S.rng(cfg.seed);
  const a = Array.from({ length: 40 }, () => S.draw(cfg, r1).answer);
  const b = Array.from({ length: 40 }, () => S.draw(cfg, r2).answer);
  assert.deepEqual(a, b);
  assert.ok(a.every((x) => cfg.pool.includes(x)));
  assert.equal(new Set(a).size, 4);   // all four items show up across 40 draws
});

test('pitch draws stay in the chosen octaves', () => {
  const cfg = earCfg({ cat: 'pitch', octaves: [3, 5], melodic: false, gap: 0.4, next: 0, pool: undefined });
  const r = S.rng(7);
  for (let i = 0; i < 200; i++) {
    const q = S.draw(cfg, r);
    assert.ok(q.answer >= 0 && q.answer < 12);
    const octave = Math.floor(q.midi / 12) - 1;
    assert.ok(octave === 3 || octave === 5, 'octave ' + octave);
  }
});

test('canonPool sorts into the shared order, drops duplicates and rejects unknown ids', () => {
  assert.deepEqual(S.canonPool('intervals', [12, 0, 5, 5]), [0, 5, 12]);
  assert.deepEqual(S.canonPool('chords', ['min', 'maj']), ['maj', 'min']);
  assert.equal(S.canonPool('intervals', [99]), null);
  assert.equal(S.canonPool('chords', ['nope']), null);
  assert.equal(S.canonPool('bogus', [1]), null);
});

test('bits per answer: log2 N when perfect, zero at or below chance, otherwise the textbook formula', () => {
  assert.ok(Math.abs(S.bitsPerAnswer(1, 13) - Math.log2(13)) < 1e-12);
  assert.equal(S.bitsPerAnswer(1 / 13, 13), 0);
  assert.equal(S.bitsPerAnswer(0.5, 2), 0);
  assert.equal(S.bitsPerAnswer(0.1, 4), 0);
  const p = 0.9, n = 13;
  const closed = Math.log2(n) + p * Math.log2(p) + (1 - p) * Math.log2((1 - p) / (n - 1));
  assert.ok(Math.abs(S.bitsPerAnswer(p, n) - closed) < 1e-12);
  assert.ok(S.bitsPerAnswer(0.95, 13) > S.bitsPerAnswer(0.8, 13));
});

test('anchor: 15 perfect answers at 2 seconds in a 30 second run scores what the closed form says (about 400)', () => {
  const cfg = earCfg();
  const log = logFor(cfg, repeat(15, { o: 'ok', ms: 2000 }));
  const res = S.scoreSpeed(cfg, log);
  assert.equal(res.ok, true, res.error);
  const bits = Math.log2(13);
  const expected = 1000 * (1 - Math.exp(-(bits * 30) / 220));
  assert.ok(Math.abs(res.score - expected) < 0.06, res.score + ' vs ' + expected);
  assert.ok(res.score > 390 && res.score < 402);
  assert.equal(res.difficulty, 1);
});

test('skips count as misses: skipping the hard ones cannot beat answering them', () => {
  const cfg = earCfg();
  const perfect = S.scoreSpeed(cfg, logFor(cfg, repeat(15, { o: 'ok', ms: 2000 })));
  const skipper = S.scoreSpeed(cfg, logFor(cfg, [...repeat(10, { o: 'ok', ms: 2000 }), ...repeat(5, { o: 'skip', ms: 2000 })]));
  assert.equal(skipper.ok, true, skipper.error);
  assert.ok(skipper.score < perfect.score);
  assert.ok(skipper.score > 0);
});

test('stopping early is not ranked: a run that did not use its whole time fails the check', () => {
  const cfg = earCfg();
  const res = S.scoreSpeed(cfg, logFor(cfg, repeat(3, { o: 'ok', ms: 2000 })));
  assert.equal(res.ok, false);
  assert.equal(res.score, null);
});

test('volume counts: 15 correct answers beat 3 perfect answers that each took 10 seconds', () => {
  const cfg = earCfg();
  const many = S.scoreSpeed(cfg, logFor(cfg, repeat(15, { o: 'ok', ms: 2000 })));
  const few = S.scoreSpeed(cfg, logFor(cfg, repeat(3, { o: 'ok', ms: 10000 })));
  assert.equal(many.ok, true);
  assert.equal(few.ok, true);
  assert.ok(many.score > few.score * 3, many.score + ' vs ' + few.score);
});

test('guessing is worth nothing: random-level accuracy gives a score of zero', () => {
  const cfg = earCfg({ pool: [0, 4, 7, 12] });   // four options, so chance is 25%
  const spec = [];
  const r = S.rng(cfg.seed);
  // Exactly one in four correct, the rest wrong, fast.
  for (let i = 0; i < 40; i++) {
    const q = S.draw(cfg, r);
    if (i % 4 === 0) spec.push({ o: 'ok', ms: 500, ch: q.answer });
    else spec.push({ o: 'wrong', ms: 500, ch: cfg.pool.find((x) => x !== q.answer) });
  }
  const res = S.scoreSpeed(cfg, spec.map((e, i) => ({ ...e, i })));
  assert.equal(res.ok, false, 'a 40 answer log of 0.5 s each does not fill 30 seconds');
  // Same accuracy, scaled to fill the time: 25% correct is chance, so 0 bits and 0 score.
  const fill = spec.map((e, i) => ({ i, o: e.o, ms: 750, ...(e.ch !== undefined ? { ch: e.ch } : {}) }));
  const res2 = S.scoreSpeed(cfg, fill);
  assert.equal(res2.ok, true, res2.error);
  assert.equal(res2.score, 0);
});

test('checks: a correct answer marked wrong, or a wrong one marked right, fails', () => {
  const cfg = earCfg();
  const log = logFor(cfg, repeat(15, { o: 'ok', ms: 2000 }));
  log[3] = { ...log[3], o: 'wrong', ch: log[3].ch };          // right answer marked wrong
  assert.equal(S.scoreSpeed(cfg, log).ok, false);
  const log2 = logFor(cfg, repeat(15, { o: 'ok', ms: 2000 }));
  log2[5] = { ...log2[5], ch: cfg.pool.find((x) => x !== log2[5].ch) };   // wrong answer still marked ok
  assert.equal(S.scoreSpeed(cfg, log2).ok, false);
});

test('checks: a jump or a skip costs at least the floor, and no answer can be faster than the floor', () => {
  const cfg = earCfg();
  // Free jumps and skips are refused: they would let a run never end.
  const jumpFree = logFor(cfg, [{ o: 'jump', ms: 0 }, ...repeat(14, { o: 'ok', ms: 2000 }), { o: 'timeout', ms: 2000 }]);
  assert.equal(S.scoreSpeed(cfg, jumpFree).ok, false);
  const skipFree = logFor(cfg, [{ o: 'skip', ms: 0 }, ...repeat(14, { o: 'ok', ms: 2000 }), { o: 'timeout', ms: 2000 }]);
  assert.equal(S.scoreSpeed(cfg, skipFree).ok, false);
  const fast = logFor(cfg, [{ o: 'ok', ms: 50 }, ...repeat(14, { o: 'ok', ms: 2000 })]);
  assert.equal(S.scoreSpeed(cfg, fast).ok, false);
  // A jump that costs the floor is a miss. The run still uses its whole time: 150 ms, 14 answers of 2 s, then the last question times out.
  const jumpOk = logFor(cfg, [{ o: 'jump', ms: 150 }, ...repeat(14, { o: 'ok', ms: 2000 }), { o: 'timeout', ms: 1850 }]);
  const res = S.scoreSpeed(cfg, jumpOk);
  assert.equal(res.ok, true, res.error);
  assert.equal(res.correct, 14);
  assert.equal(res.trials, 16);
});

test('checks: a run made only of jumps still ends, because each one uses up time', () => {
  const cfg = earCfg();
  // 30 seconds at the floor is 200 jumps of 150 ms. Every one counts as a miss, so the score is zero, but the run is valid.
  const allJumps = logFor(cfg, Array.from({ length: 200 }, () => ({ o: 'jump', ms: 150 })));
  const res = S.scoreSpeed(cfg, allJumps);
  assert.equal(res.ok, true, res.error);
  assert.equal(res.correct, 0);
  assert.equal(res.score, 0);
});

test('checks: a timeout must be the last entry', () => {
  const cfg = earCfg();
  const bad = logFor(cfg, [{ o: 'timeout', ms: 2000 }, ...repeat(14, { o: 'ok', ms: 2000 })]);
  assert.equal(S.scoreSpeed(cfg, bad).ok, false);
  const good = logFor(cfg, [...repeat(14, { o: 'ok', ms: 2000 }), { o: 'timeout', ms: 2000 }]);
  assert.equal(S.scoreSpeed(cfg, good).ok, true);
});

test('difficulty: all four interval settings on give 2.5 times, and the score rises', () => {
  const easy = earCfg();
  const hard = earCfg({ pool: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13], melodic: false, just: true, next: 0 });
  assert.equal(S.difficultyOf(easy).value, 1);
  assert.equal(S.difficultyOf(hard).value, 2.5);
  const sEasy = S.scoreSpeed(easy, logFor(easy, repeat(15, { o: 'ok', ms: 2000 })));
  const sHard = S.scoreSpeed(hard, logFor(hard, repeat(15, { o: 'ok', ms: 2000 })));
  assert.equal(sHard.ok, true, sHard.error);
  assert.ok(sHard.score > sEasy.score);
  assert.ok(sHard.score < 1000);
});

test('not ranked: one option, quiz mode, and a pitch run with just tuning', () => {
  const one = earCfg({ pool: [5] });
  assert.equal(S.scoreSpeed(one, logFor(one, repeat(1, { o: 'ok', ms: 30000 }))).ok, false);
  const quiz = earCfg({ mode: 'quiz' });
  assert.equal(S.checkConfig(quiz), 'only speedruns are ranked');
  const pitchJust = earCfg({ cat: 'pitch', octaves: [4], just: true, pool: undefined });
  assert.equal(S.checkConfig(pitchJust), 'pitch has no just tuning');
});

test('the pool must already be in shared order (the server rejects a re-ordered list)', () => {
  const cfg = earCfg({ pool: [12, 0, 5] });
  assert.equal(S.checkConfig(cfg), 'bad pool');
});

test('scores: pitch with 12 options and two-second perfect answers is near the same anchor', () => {
  const cfg = earCfg({ cat: 'pitch', octaves: [3, 4, 5], melodic: false, gap: 0.4, next: 600, pool: undefined });
  const res = S.scoreSpeed(cfg, logFor(cfg, repeat(15, { o: 'ok', ms: 2000 })));
  assert.equal(res.ok, true, res.error);
  const expected = 1000 * (1 - Math.exp(-(Math.log2(12) * 30) / 220));
  assert.ok(Math.abs(res.score - expected) < 0.06);
});

test('Auditation: instant matches on default settings score 600, the hardest settings score 1000', () => {
  const base = { game: 'aud', ref: 'note', count: 3, rounds: 10 };
  const rounds = Array.from({ length: 10 }, () => ({ ok: true, secs: 1 }));
  assert.equal(S.scoreAud(base, rounds).score, 600);
  assert.equal(S.scoreAud({ game: 'aud', ref: 'none', count: 1, rounds: 10 }, rounds).score, 1000);
  assert.equal(S.scoreAud(base, Array.from({ length: 10 }, () => ({ ok: false }))).score, 0);
});

test('Auditation: a round time outside the note hold and the round limit fails the check', () => {
  const base = { game: 'aud', ref: 'note', count: 3, rounds: 10 };
  const short = Array.from({ length: 10 }, () => ({ ok: true, secs: 0.1 }));
  assert.equal(S.scoreAud(base, short).ok, false);
  assert.equal(S.scoreAud(base, Array.from({ length: 9 }, () => ({ ok: false }))).ok, false);
});

/* ---------- quizzes and streaks: scored by how long they took ---------- */
const quizCfg = (over = {}) => earCfg(Object.assign({ mode: 'quiz', count: 25 }, over));
const streakCfg = (over = {}) => earCfg(Object.assign({ mode: 'streak' }, over));

test('quiz: same answers at the same pace score the same as a speedrun of that length', () => {
  const sp = S.scoreSpeed(earCfg(), logFor(earCfg(), repeat(15, { o: 'ok', ms: 2000 })));
  const qc = quizCfg({ count: 25 });
  const qz = S.scoreTimed(qc, logFor(qc, repeat(25, { o: 'ok', ms: 2000 })));
  assert.equal(qz.ok, true, qz.error);
  // Same accuracy and the same answers per minute give the same Sonuscore, whatever the run length.
  assert.ok(Math.abs(qz.score - sp.score) < 0.11, qz.score + ' vs ' + sp.score);
});

test('quiz: taking longer scores lower, misses score lower, and the closed form holds', () => {
  const qc = quizCfg();
  const fast = S.scoreTimed(qc, logFor(qc, repeat(25, { o: 'ok', ms: 2000 })));
  const slow = S.scoreTimed(qc, logFor(qc, repeat(25, { o: 'ok', ms: 4000 })));
  const spec = repeat(25, { o: 'ok', ms: 2000 }); [3, 9, 15, 21].forEach((i) => { spec[i].o = 'wrong'; });
  const missy = S.scoreTimed(qc, logFor(qc, spec));
  assert.ok(fast.score > slow.score && fast.score > missy.score);
  const expected = 1000 * (1 - Math.exp(-(Math.log2(13) * 25 / (100 / 60)) / 220));
  assert.ok(Math.abs(slow.score - expected) < 0.06, slow.score + ' vs ' + expected);
});

test('quiz: under 30 s of answering is timed as 30 s; an unfinished quiz is not scored', () => {
  const qc = quizCfg({ count: 10 });
  const quick = S.scoreTimed(qc, logFor(qc, repeat(10, { o: 'ok', ms: 1000 })));
  assert.equal(quick.timedMs, 30000);
  assert.equal(quick.spentMs, 10000);
  const expected = 1000 * (1 - Math.exp(-(Math.log2(13) * 10 / 0.5) / 220));
  assert.ok(Math.abs(quick.score - expected) < 0.06);
  const unfinished = S.scoreTimed(quizCfg(), logFor(quizCfg(), repeat(20, { o: 'ok', ms: 2000 })));
  assert.equal(unfinished.ok, false);
  assert.equal(S.scoreTimed(quizCfg({ count: 7 }), logFor(quizCfg({ count: 7 }), repeat(7, { o: 'ok', ms: 2000 }))).ok, false);
});

test('quiz: the same checks as a speedrun (answer key, floor, no timeouts)', () => {
  const qc = quizCfg({ count: 10 });
  const good = logFor(qc, repeat(10, { o: 'ok', ms: 1500 }));
  const forged = good.map((e) => ({ ...e })); forged[2].ch = qc.pool.find((x) => x !== good[2].ch);
  assert.equal(S.scoreTimed(qc, forged).ok, false);
  const tooFast = good.map((e) => ({ ...e })); tooFast[4].ms = 100;
  assert.equal(S.scoreTimed(qc, tooFast).ok, false);
  const timeout = good.map((e) => ({ ...e })); timeout[9] = { i: 9, o: 'timeout', ms: 1500 };
  assert.equal(S.scoreTimed(qc, timeout).ok, false);
});

test('streak: ends at the first miss; stopping scores exactly like missing at your average pace', () => {
  const sc = streakCfg();
  const missed = S.scoreTimed(sc, logFor(sc, repeat(20, { o: 'ok', ms: 2000 }).concat([{ o: 'wrong', ms: 2000 }])));
  const stopped = S.scoreTimed(sc, logFor(sc, repeat(20, { o: 'ok', ms: 2000 })));
  assert.equal(missed.ok, true, missed.error);
  assert.equal(stopped.stoppedStreak, true);
  assert.equal(stopped.score, missed.score);
  assert.equal(missed.accuracy, 20 / 21);
  // The fastest possible deliberate miss is never worse than stopping, so stopping can't be used to dodge a miss.
  const quickMiss = S.scoreTimed(sc, logFor(sc, repeat(20, { o: 'ok', ms: 2000 }).concat([{ o: 'wrong', ms: S.limits.MIN_ANSWER_MS }])));
  assert.ok(quickMiss.score >= stopped.score);
  // A longer streak at the same pace scores higher.
  const longer = S.scoreTimed(sc, logFor(sc, repeat(40, { o: 'ok', ms: 2000 }).concat([{ o: 'wrong', ms: 2000 }])));
  assert.ok(longer.score > missed.score);
});

test('streak: answers after a miss are refused; a first-answer miss scores 0', () => {
  const sc = streakCfg();
  const spec = repeat(6, { o: 'ok', ms: 1500 }); spec[2].o = 'wrong';
  assert.equal(S.scoreTimed(sc, logFor(sc, spec)).ok, false);
  const zero = S.scoreTimed(sc, logFor(sc, [{ o: 'skip', ms: 900 }]));
  assert.equal(zero.ok, true);
  assert.equal(zero.score, 0);
});

test('speedrun scoring is unchanged and still refuses quiz and streak configs', () => {
  assert.equal(S.scoreSpeed(quizCfg(), logFor(quizCfg(), repeat(25, { o: 'ok', ms: 2000 }))).ok, false);
  assert.equal(S.scoreTimed(earCfg(), logFor(earCfg(), repeat(15, { o: 'ok', ms: 2000 }))).ok, false);
  assert.equal(S.checkConfig(quizCfg()), 'only speedruns are ranked');
});

test('Master: about 1.28 s per answer, all right, on the hardest interval setup reaches 900', () => {
  const m = quizCfg({ count: 100, melodic: false, just: true, next: 0, pool: S.lists.SEMIS.slice() });
  const at = (ms) => S.scoreTimed(m, logFor(m, repeat(100, { o: 'ok', ms }))).score;
  assert.ok(at(1250) > 900 && at(1300) < 900);
  assert.ok(Math.abs(at(1000) - 947.5) < 0.2);
});

/* ---------- Tuning ---------- */
const tuneCfg = (over = {}) => earCfg(Object.assign({ cat: 'tuning', pool: undefined, octaves: [3, 4, 5], cents: 20 }, over));

test('tuning: draws are seeded, cover flat, tuned and sharp, and carry the right cents', () => {
  const cfg = tuneCfg({ cents: 10 });
  const a = S.rng(5), b = S.rng(5);
  const qa = Array.from({ length: 300 }, () => S.draw(cfg, a));
  const qb = Array.from({ length: 300 }, () => S.draw(cfg, b));
  assert.deepEqual(qa, qb);
  for (const shape of ['flat', 'tuned', 'sharp']) assert.ok(qa.some((q) => q.answer === shape));
  for (const q of qa) {
    assert.equal(q.cents, q.answer === 'tuned' ? 0 : q.answer === 'sharp' ? 10 : -10);
    const oct = Math.floor(q.midi / 12) - 1;
    assert.ok([3, 4, 5].includes(oct));
  }
});

test('tuning: settings are checked (cents, octaves, no just tuning), and only flat, tuned or sharp are answers', () => {
  assert.equal(S.checkConfig(tuneCfg()), null);
  assert.equal(S.checkConfig(tuneCfg({ cents: 7 })), 'bad cents');
  assert.equal(S.checkConfig(tuneCfg({ octaves: [] })), 'bad octaves');
  assert.equal(S.checkConfig(tuneCfg({ just: true })), 'tuning has no just tuning');
  assert.equal(S.optionCount(tuneCfg()), 3);
  const cfg = tuneCfg();
  const log = logFor(cfg, repeat(15, { o: 'ok', ms: 2000 }));
  log[3] = { ...log[3], o: 'wrong', ch: 'very sharp' };
  assert.equal(S.scoreSpeed(cfg, log).ok, false);
});

test('tuning: fewer cents and each hard setting score higher; guessing scores about nothing', () => {
  const q = (over) => tuneCfg(Object.assign({ mode: 'quiz', count: 50 }, over));
  const score = (cfg, ms = 1500) => S.scoreTimed(cfg, logFor(cfg, repeat(cfg.count, { o: 'ok', ms }))).score;
  const byCents = [40, 20, 10, 5].map((c) => score(q({ cents: c })));
  assert.ok(byCents.every((x, i) => i === 0 || x > byCents[i - 1]), JSON.stringify(byCents));
  const base = score(q({ cents: 10 }));
  assert.ok(score(q({ cents: 10, octaves: [2, 3] })) > base, 'octave 2');
  assert.ok(score(q({ cents: 10, gap: 0.8 })) > base, 'long gap');
  assert.ok(score(q({ cents: 10, next: 0 })) > base, 'instant next');
  // Chance is one in three: a run right a third of the time scores close to nothing, even on the hardest setup.
  const hard = q({ cents: 5, octaves: [2], gap: 1.2, next: 0, count: 51 });
  const spec = repeat(51, { o: 'wrong', ms: 500 }).map((x, i) => (i % 3 === 0 ? { o: 'ok', ms: 500 } : x));
  assert.ok(S.scoreTimed(hard, logFor(hard, spec)).score < 5);
});

test('tuning: the hardest tuning setup and the hardest interval setup score the same for the same perfect pace', () => {
  const tune = tuneCfg({ mode: 'quiz', count: 100, cents: 5, octaves: [2, 3, 4], gap: 0.8, next: 0 });
  const ints = earCfg({ mode: 'quiz', count: 100, melodic: false, just: true, next: 0, pool: S.lists.SEMIS.slice() });
  for (const ms of [1000, 1280, 2000]) {
    const t = S.scoreTimed(tune, logFor(tune, repeat(100, { o: 'ok', ms }))).score;
    const i = S.scoreTimed(ints, logFor(ints, repeat(100, { o: 'ok', ms }))).score;
    assert.ok(Math.abs(t - i) < 6, `${ms} ms: tuning ${t}, intervals ${i}`);
  }
});

/* ---------- lock root ---------- */
test('lock root: every question uses the locked root; tuning uses the locked note in the lowest octave', () => {
  const cfg = earCfg({ root: 7 });
  const r = S.rng(11);
  assert.ok(Array.from({ length: 40 }, () => S.draw(cfg, r)).every((q) => q.root === 67));
  const t = tuneCfg({ root: 2, octaves: [3, 5] });
  const r2 = S.rng(11);
  assert.ok(Array.from({ length: 40 }, () => S.draw(t, r2)).every((q) => q.midi === 4 * 12 + 2));
});

test('lock root: halves the difficulty, lowers the score, and is refused for perfect pitch or a bad note', () => {
  const free = earCfg({ mode: 'quiz', count: 25, next: 0, pool: S.lists.SEMIS.slice(0, 13) });
  const locked = Object.assign({}, free, { root: 0 });
  assert.equal(S.difficultyOf(locked).value, S.difficultyOf(free).value * 0.5);
  const sc = (c) => S.scoreTimed(c, logFor(c, repeat(25, { o: 'ok', ms: 2000 }))).score;
  assert.ok(Math.abs(sc(free) - 500.3) < 0.2);
  assert.ok(Math.abs(sc(locked) - 293.1) < 0.2);
  assert.equal(S.checkConfig(earCfg({ cat: 'pitch', pool: undefined, octaves: [4], root: 0 })), 'bad root');
  assert.equal(S.checkConfig(earCfg({ root: 12 })), 'bad root');
  assert.equal(S.checkConfig(earCfg({ root: 1.5 })), 'bad root');
  assert.equal(S.checkConfig(earCfg({ root: 0 })), null);
});

test('inverted and inversions: downward for intervals and scales; chords take an inversion pool, scored by the mix', () => {
  const base = { game: 'ear', cat: 'chords', mode: 'speed', len: 60, instr: 'wave', just: false, melodic: true, arp: false, gap: 0.4, next: 600, seed: 3, pool: S.canonPool('chords', ['maj', 'min', 'maj7']) };
  const ok = S.checkConfig(base);
  assert.equal(S.checkConfig({ ...base, invs: [0, 1, 2, 3] }), ok);
  assert.equal(S.checkConfig({ ...base, inv: true }), 'bad inversion', 'chords use the pool, not the toggle');
  assert.equal(S.checkConfig({ ...base, invs: [0] }), 'bad inversions', 'root only means no inversions');
  assert.equal(S.checkConfig({ ...base, invs: [2, 1] }), 'bad inversions', 'must be in order');
  assert.equal(S.checkConfig({ ...base, invs: [4] }), 'bad inversions');
  const iv = { ...base, cat: 'intervals', pool: S.lists.SEMIS.slice(0, 13) };
  assert.equal(S.checkConfig({ ...iv, invs: [1] }), 'bad inversions');
  assert.ok(Math.abs(S.difficultyOf({ ...iv, inv: true }).value / S.difficultyOf(iv).value - 1.1) < 1e-9);
  // Difficulty grows with each inversion and with the mix; a third inversion counts for the sevenths' share.
  const f = (invs, pool = ['maj', 'min']) => S.chordInvFactor({ cat: 'chords', pool, invs });
  assert.ok(f([1]) < f([0, 1]) && f([0, 1]) < f([0, 1, 2]));
  assert.equal(f([0, 1, 2, 3]), f([0, 1, 2]), 'triads have no third inversion');
  assert.ok(f([0, 1, 2, 3], ['maj7', 'dom7']) > f([0, 1, 2, 3], ['maj', 'maj7']));
  assert.ok(f([0, 1, 2, 3], ['maj7']) < 1.4, 'not overpowered');
  // Draws: answer and root unchanged; each inversion is one the chord has, from the chosen ones.
  const a = S.draw(base, S.rng(9)), b = S.draw({ ...base, invs: [1, 2, 3] }, S.rng(9));
  assert.equal(a.answer, b.answer); assert.equal(a.root, b.root); assert.equal(a.inv, undefined);
  const r = S.rng(11);
  for (let i = 0; i < 300; i++) {
    const d = S.draw({ ...base, invs: [1, 3] }, r);
    assert.ok(d.answer === 'maj7' ? [1, 3].includes(d.inv) : d.inv === 1);
  }
});

test('perfect pitch note pool: only pool notes are drawn and accepted, and fewer notes score lower', () => {
  const S2 = S;
  const base = { game: 'ear', mode: 'speed', len: 60, cat: 'pitch', instr: 'wave', melodic: true, arp: false, just: false, gap: 0.4, next: 0, octaves: [3, 4, 5], seed: 77 };
  assert.equal(S2.checkConfig(base), null);
  const three = { ...base, notes: [0, 4, 7] };
  assert.equal(S2.checkConfig(three), null);
  for (const bad of [[0], [4, 0], [0, 0, 4], [0, 12], Array.from({ length: 12 }, (_, i) => i)]) assert.ok(S2.checkConfig({ ...base, notes: bad }), String(bad));
  assert.ok(S2.checkConfig({ ...base, cat: 'intervals', pool: [3, 4], octaves: undefined, notes: [0, 4] }));
  // all 12 left out: exactly the same questions as before
  const r1 = S2.rng(5), r2 = S2.rng(5);
  for (let i = 0; i < 50; i++) assert.deepEqual(S2.draw(base, r1), S2.draw({ ...base }, r2));
  const r = S2.rng(9), seen = new Set();
  for (let i = 0; i < 300; i++) { const d = S2.draw(three, r); seen.add(d.answer); assert.equal(d.midi % 12, d.answer); }
  assert.deepEqual([...seen].sort((a, b) => a - b), [0, 4, 7]);
  assert.equal(S2.optionCount(three), 3);
  // A perfect run at the same pace: 3 notes is worth log2(3)/log2(12) of the information, so a lower Sonuscore.
  const run = (cfg) => {
    const rr = S2.rng(cfg.seed); const log = [];
    for (let i = 0, t = 0; t < 60000; i++) { const d = S2.draw(cfg, rr); log.push({ i, o: 'ok', ch: d.answer, ms: 1500 }); t += 1500; }
    return S2.scoreSpeed(cfg, log);
  };
  const full = run(base), small = run(three);
  assert.ok(full.ok && small.ok, (full.error || '') + (small.error || ''));
  assert.ok(small.score < full.score, `${small.score} < ${full.score}`);
  const two = run({ ...base, notes: [0, 6] });
  assert.ok(two.score < small.score);
});

test('Pinpoint: intervals answer with the second note, chords with the root of a degree; checked and scored like any run', () => {
  const base = { game: 'ear', mode: 'speed', len: 60, instr: 'wave', melodic: true, arp: false, just: false, gap: 0.4, next: 0, seed: 11 };
  const iv = { ...base, cat: 'intervals', pool: [3, 4, 7, 12], pin: true };
  assert.equal(S.checkConfig(iv), null);
  assert.equal(S.optionCount(iv), 4, 'm3, M3, P5, P8: four different answer notes');
  assert.equal(S.optionCount({ ...iv, pool: [0, 7, 12] }), 2, 'P1 and P8 land on the same note');
  const r = S.rng(4), r2 = S.rng(4);
  for (let i = 0; i < 200; i++) {
    const d = S.draw(iv, r), plain = S.draw({ ...iv, pin: undefined }, r2);
    assert.equal(d.item, plain.answer); assert.equal(d.root, plain.root, 'same questions as Name it, only the answer differs');
    assert.equal(d.answer, (d.root + d.item) % 12);
  }
  const down = { ...iv, inv: true };
  const dd = S.draw(down, S.rng(9));
  assert.equal(dd.answer, (((dd.root - dd.item) % 12) + 12) % 12, 'played downward: the note below');
  const ch = { ...base, cat: 'chords', pool: ['maj', 'min', 'dim'], pin: true, degs: [0, 3, 4, 5] };
  assert.equal(S.checkConfig(ch), null);
  assert.equal(S.optionCount(ch), 4);
  const rr = S.rng(2);
  for (let i = 0; i < 100; i++) {
    const d = S.draw(ch, rr);
    assert.ok([0, 3, 4, 5].includes(d.deg));
    assert.equal(d.answer, d.deg, 'the key\'s chords are the answers: the degree itself');
    assert.equal(d.chord, S.lists.DEG_CHORD[d.deg]);
    assert.ok(S.optionOk(ch, d.answer)); assert.ok(!S.optionOk(ch, 1), 'ii is not in this pool');
  }
  // All 12 roots: the same questions, answered by the chord's root note among twelve.
  const wide = { ...ch, pinWide: true };
  assert.equal(S.checkConfig(wide), null);
  assert.equal(S.optionCount(wide), 12);
  const w1 = S.rng(2), w2 = S.rng(2);
  for (let i = 0; i < 100; i++) {
    const a = S.draw(ch, w1), b = S.draw(wide, w2);
    assert.equal(a.deg, b.deg); assert.equal(a.root, b.root);
    assert.equal(b.answer, (b.root + S.lists.DEG_ROOT[b.deg]) % 12);
  }
  // Chord names instead of numerals: a little harder; names can't be combined with all 12 roots.
  const names = { ...ch, pinNames: true };
  assert.equal(S.checkConfig(names), null);
  assert.ok(Math.abs(S.difficultyOf(names).value / S.difficultyOf(ch).value - S.lists.PIN_NAMES) < 1e-9);
  for (const bad of [{ ...wide, pinNames: true }, { ...iv, pinWide: true }, { ...ch, pinWide: 1 }, { ...iv, pinNames: true }]) assert.ok(S.checkConfig(bad), JSON.stringify(bad).slice(0, 80));
  for (const bad of [{ ...ch, degs: [3] }, { ...ch, degs: [4, 3] }, { ...ch, degs: undefined }, { ...iv, cat: 'scales', pool: ['major', 'minor'] }, { ...iv, pool: [0, 12] }, { ...ch, invs: [0, 1] }]) assert.ok(S.checkConfig(bad), JSON.stringify(bad).slice(0, 80));
  // Harder than naming the same pool
  assert.ok(S.difficultyOf(iv).value > S.difficultyOf({ ...iv, pin: undefined }).value);
  // A perfect run scores, and a wrong note counts as wrong
  const run = (cfg, wrong) => {
    const g = S.rng(cfg.seed), log = [];
    for (let i = 0, t = 0; t < 60000; i++) { const d = S.draw(cfg, g); log.push({ i, o: wrong ? 'bad' : 'ok', ch: wrong ? (d.answer + 1) % 12 : d.answer, ms: 2000 }); t += 2000; }
    return S.scoreSpeed(cfg, log);
  };
  const good = run(iv), bad = run(iv, true);
  assert.ok(good.ok, good.error); assert.ok(good.score > 0); assert.ok(!bad.ok || bad.score === 0 || bad.score < good.score);
});
