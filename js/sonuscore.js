/* MEH shared rules: seeded question draws, the Sonuscore, and the checks that make a result believable.
   The browser loads this file (window.AT.sonu). The server imports the same file (functions/api/challenge.js),
   so a challenge is drawn and scored the same way on both sides.

   Ear training, speedrun (30, 60 or 120 seconds):
     1. Only time spent answering counts. The clock starts once a question has finished playing, and it stops
        for playback, the gap between questions and the feedback flash.
     2. Every answer is one trial. A correct answer carries information. A wrong answer, a skip, an answer given
        before the question finished, or a question still open when time ran out is a miss.
     3. Bits per answer = log2 N + P·log2 P + (1 − P)·log2((1 − P) ÷ (N − 1)). N is the number of options and P the
        share of correct answers (Wolpaw's information transfer rate per selection). At or below chance (P ≤ 1 ÷ N)
        it is 0, so a guess is worth nothing.
     4. Bits per minute = bits per answer × answers ÷ run minutes.
     5. Difficulty = 1 + 1.5 × (hard settings on ÷ hard settings that apply to the kind). That is 1 to 2.5.
     6. Sonuscore = 1000 × (1 − e^(−bits per minute × difficulty ÷ 220)). Two-second perfect answers on the default
        setup score about 500 (the default counts Instant next question as one hard setting). Only extremely fast,
        perfect runs on the hardest setup approach 1000.

   Auditation: each round scores 100 for a note matched within a second, falling to 0 at 10 seconds, and 0 for a
   miss. The Sonuscore is the average round score times the ceiling for the settings (600 to 1000).

   Not ranked: quiz, streak and endless runs, runs with fewer than two options, and speedruns stopped before the
   time ran out. Those show their stats only.
*/
(function () {
  'use strict';

  // Lists that draws index into. Their order is part of the rules, so both sides sort the same way.
  const SEMIS = Array.from({ length: 20 }, (_, i) => i);                       // 0 to 19 semitones (up to a twelfth)
  const CHORDS = ['maj', 'min', 'dim', 'aug', 'sus2', 'sus4', 'maj7', 'dom7', 'min7', 'dim7', 'hdim7'];
  const SCALES = ['major', 'dorian', 'phrygian', 'lydian', 'mixolydian', 'minor', 'locrian', 'harmonic', 'melodic', 'blues', 'majpent', 'minpent', 'whole', 'chromatic'];
  const OCTAVES = [2, 3, 4, 5, 6];
  const NOTES = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11];   // perfect pitch note pool: pitch classes, 0 = C
  // Tuning: the second note is flat, tuned (the same) or sharp by this many cents (a hundredth of a semitone).
  const TUNE_SHAPES = ['flat', 'tuned', 'sharp'];
  const CENTS = [40, 20, 10, 5];
  const FIRST_NOTE_S = 0.7;      // tuning: how long the first note plays before the gap
  // Lock root: every question uses the same root note (a pitch class, 0 = C). With a fixed reference you match one note
  // against a note you have memorised instead of hearing a fresh relationship each time, which is far easier, so the
  // difficulty is halved. Perfect pitch has no root to lock.
  const LOCKED_ROOT = 0.5;
  // Inverted play makes a kind harder, so it raises the difficulty:
  //   intervals: played downward (descending intervals are recognised less reliably than ascending ones),
  //   scales: played downward, from the top note.
  const INVERTED = { intervals: 1.1, scales: 1.1 };
  // Pinpoint (Round 38): you hear it, you're told the first note (intervals) or the key (chords), and you tap the
  // answer note. It asks you to apply what you know, so it counts as a little harder than naming.
  const PINPOINT = 1.2;
  // Chord Pinpoint answers with the chords of the key (I ii iii IV V vi vii°). Showing them by chord name (D, Em, F#m...)
  // instead of numerals asks you to work out the key's chords as well: a little harder. pinWide drops the key's chords and
  // asks for the chord's root among all twelve notes: the hard version, scored by its twelve options.
  const PIN_NAMES = 1.1;
  const PIN_KINDS = { intervals: true, chords: true };
  // Chords in Pinpoint are the seven chords of a major key, by scale degree: I ii iii IV V vi vii°.
  const DEG_ROOT = [0, 2, 4, 5, 7, 9, 11];
  const DEG_CHORD = ['maj', 'min', 'min', 'maj', 'maj', 'min', 'dim'];
  const DEG_NAME = ['I', 'ii', 'iii', 'IV', 'V', 'vi', 'vii°'];
  const DEGS = [0, 1, 2, 3, 4, 5, 6];
  const pinOn = (cfg) => cfg.pin === true && !!PIN_KINDS[cfg.cat];
  const mod12 = (x) => ((x % 12) + 12) % 12;
  // The answer notes a Pinpoint run can have (pitch classes are told apart, so an octave and a unison are one note).
  function pinCount(cfg) {
    if (cfg.cat === 'chords') return cfg.pinWide === true ? 12 : Array.isArray(cfg.degs) ? cfg.degs.length : 0;
    return Array.isArray(cfg.pool) ? new Set(cfg.pool.map(mod12)).size : 0;
  }
  // Chords take an inversion pool instead (cfg.invs, a sorted list from 0 = root position, 1 = first, 2 = second,
  // 3 = third; the third only exists for seventh chords). Each question uses one of the chosen inversions the chord has.
  // The bass is no longer always the root, which is the strongest cue, and a mix of voicings is harder than one.
  //   difficulty × (1 + INV_EACH × inversions other than root + INV_MIX × (positions in the mix − 1))
  // A third inversion only counts for the share of the pool that are seventh chords.
  // Examples: 1st only ×1.07 · root + 1st ×1.11 · root, 1st, 2nd ×1.22 · all four with only sevenths ×1.33.
  const INV_EACH = 0.07;
  const INV_MIX = 0.04;
  const INV_POSITIONS = [0, 1, 2, 3];
  const SEVENTHS = ['maj7', 'dom7', 'min7', 'dim7', 'hdim7'];
  const chordSize = (id) => (SEVENTHS.includes(id) ? 4 : 3);
  const LENGTHS = [30, 60, 120];
  const GAPS = [0.15, 0.4, 0.8, 1.2];
  const NEXTS = [0, 600, 1200];
  const INSTRS = ['wave', 'piano', 'meow'];   // Meow is unlock-gated, so the server only allows wave and piano in challenges
  const REFS = ['note', 'tonic', 'none'];
  const COUNTS = [3, 2, 1];
  const OUTCOMES = ['ok', 'wrong', 'skip', 'jump', 'timeout'];
  const MIN_ANSWER_MS = 150;     // no human picks an option this fast. The browser charges at least this much per answer
  const TIME_TOL_MS = 300;       // slack for rounding between the browser and the server
  const MAX_TRIALS = 700;
  const X_SCALE = 220;           // Sonuscore = 1000 × (1 − e^(−x ÷ 220)). The default setup (13 intervals, Instant next on), every answer right at 2 s, gives about 500
  const QUIZ_COUNTS = [10, 25, 50, 100];
  const MIN_TIMED_MS = 30000;    // a quiz or streak is timed as at least 30 s (the shortest speedrun), so a few quick answers can't spike the rate
  const MAX_TIMED_TRIALS = 5000;
  const GAP_QUICK = 0.15;
  const HARD_CHORDS = ['dim', 'aug', 'maj7', 'dom7', 'min7', 'dim7', 'hdim7'];
  const SEVEN_PLUS = ['major', 'dorian', 'phrygian', 'lydian', 'mixolydian', 'minor', 'locrian', 'harmonic', 'melodic', 'chromatic'];
  // Auditation: the same note range and limits as sec-audiate.js.
  const AUD_LOW = 57, AUD_HIGH = 76, AUD_HOLD = 0.35, AUD_MAX = 25;
  const AUD_ROUND_OPTIONS = [10, 25];   // practice can use 25; a challenge always uses 10 (the server checks)

  // Mulberry32: a small seeded generator. The same seed gives the same numbers in every browser and on the server.
  function rng(seed) {
    let a = seed >>> 0;
    return function next() {
      a = (a + 0x6d2b79f5) >>> 0;
      let t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  const pick = (r, n) => Math.floor(r() * n);

  const listOf = (cat) => (cat === 'intervals' ? SEMIS : cat === 'chords' ? CHORDS : cat === 'scales' ? SCALES : cat === 'pitch' || cat === 'tuning' ? OCTAVES : null);
  const octavePool = (cat) => cat === 'pitch' || cat === 'tuning';
  // Perfect pitch can ask about only some notes (cfg.notes: 2 to 11 pitch classes, in order). Left out means all 12,
  // and then every question is drawn exactly as before.
  const pitchNotes = (cfg) => (cfg.cat === 'pitch' && Array.isArray(cfg.notes) ? cfg.notes : null);
  const lockedRoot = (cfg) => cfg.root != null;
  const invertedOn = (cfg) => cfg.inv === true && !!INVERTED[cfg.cat];
  const chordInvs = (cfg) => (cfg.cat === 'chords' && Array.isArray(cfg.invs) ? cfg.invs : null);
  function chordInvFactor(cfg) {
    const invs = chordInvs(cfg);
    if (!invs) return 1;
    const pool = cfg.pool || [];
    const share7 = pool.length ? pool.filter((c) => SEVENTHS.includes(c)).length / pool.length : 0;
    const w = (i) => (i === 3 ? share7 : 1);
    const nonRoot = invs.filter((i) => i > 0).reduce((n, i) => n + w(i), 0);
    const positions = invs.reduce((n, i) => n + w(i), 0);
    return 1 + INV_EACH * nonRoot + INV_MIX * Math.max(0, positions - 1);
  }
  const same = (a, b) => a.length === b.length && a.every((x, i) => x === b[i]);

  // The pool in its shared order, with duplicates removed. Returns null if any id is unknown.
  function canonPool(cat, ids) {
    const all = listOf(cat);
    if (!all || !Array.isArray(ids)) return null;
    if (!ids.every((v) => all.includes(v))) return null;
    return all.filter((x) => ids.includes(x));
  }

  // Draws one question. Each question takes exactly two numbers, in this order, on both sides.
  //   intervals, chords, scales: item from the pool, then the root (60 to 71).
  //   pitch: octave from the chosen octaves, then the pitch class (0 = C).
  //   tuning: the answer (flat, tuned or sharp), then the octave, then the pitch class of the first note.
  function draw(cfg, r) {
    if (cfg.cat === 'tuning') {
      const answer = TUNE_SHAPES[pick(r, 3)];
      // A locked root plays the same first note every time: the locked note in the lowest octave of the pool.
      const octave = lockedRoot(cfg) ? cfg.octaves[0] : cfg.octaves[pick(r, cfg.octaves.length)];
      const pc = lockedRoot(cfg) ? cfg.root : pick(r, 12);
      return { answer, midi: (octave + 1) * 12 + pc, cents: answer === 'tuned' ? 0 : answer === 'sharp' ? cfg.cents : -cfg.cents };
    }
    if (cfg.cat === 'pitch') {
      const octave = cfg.octaves[pick(r, cfg.octaves.length)];
      const notes = pitchNotes(cfg);
      const pc = notes ? notes[pick(r, notes.length)] : pick(r, 12);
      return { answer: pc, midi: (octave + 1) * 12 + pc };
    }
    if (pinOn(cfg) && cfg.cat === 'chords') {
      const key = lockedRoot(cfg) ? cfg.root : pick(r, 12);
      const deg = cfg.degs[pick(r, cfg.degs.length)];
      return { answer: cfg.pinWide === true ? mod12(key + DEG_ROOT[deg]) : deg, root: 60 + key, deg, chord: DEG_CHORD[deg] };
    }
    const item = cfg.pool[pick(r, cfg.pool.length)];
    const out = { answer: item, root: 60 + (lockedRoot(cfg) ? cfg.root : pick(r, 12)) };
    if (pinOn(cfg)) {   // intervals: the answer is the second note (below the first when played downward)
      out.item = item;
      out.answer = mod12(out.root + (cfg.inv ? -item : item));
      return out;
    }
    // Chord inversion: one of the chosen inversions this chord has (a triad has no third inversion; if none fit, root position).
    // Drawn last, so runs without inversions draw exactly the same questions as before.
    const invs = chordInvs(cfg);
    if (invs) {
      const fit = invs.filter((i) => i < chordSize(item));
      out.inv = fit.length ? fit[pick(r, fit.length)] : 0;
    }
    return out;
  }

  // Auditation draws one target note per round.
  function audTarget(r) { return AUD_LOW + pick(r, AUD_HIGH - AUD_LOW + 1); }

  function optionCount(cfg) { if (pinOn(cfg)) return pinCount(cfg); return cfg.cat === 'pitch' ? (pitchNotes(cfg) || NOTES).length : cfg.cat === 'tuning' ? 3 : Array.isArray(cfg.pool) ? cfg.pool.length : 0; }
  function optionOk(cfg, ch) {
    if (pinOn(cfg) && cfg.cat === 'chords' && cfg.pinWide !== true) return Number.isInteger(ch) && (cfg.degs || []).includes(ch);
    if (pinOn(cfg)) return Number.isInteger(ch) && ch >= 0 && ch < 12;
    if (cfg.cat === 'pitch') return Number.isInteger(ch) && (pitchNotes(cfg) || NOTES).includes(ch);
    if (cfg.cat === 'tuning') return TUNE_SHAPES.includes(ch);
    return Array.isArray(cfg.pool) && cfg.pool.includes(ch);
  }

  // The settings that make a kind harder. Each list has a fixed length per kind, so the difficulty is comparable.
  function hardSettings(cfg) {
    const pool = cfg.pool || [];
    if (cfg.cat === 'intervals') return [
      ['Ninths or above in the pool', pool.some((s) => s >= 13)],
      ['Notes together, or 0.15 s apart', !cfg.melodic || cfg.gap <= GAP_QUICK],
      ['Just tuning', cfg.just === true],
      ['Instant next question', cfg.next === 0]
    ];
    if (cfg.cat === 'chords') return [
      pinOn(cfg)
        ? ['The diminished vii° among the degrees', (cfg.degs || []).includes(6)]
        : ['Sevenths, diminished or augmented chords in the pool', pool.some((c) => HARD_CHORDS.includes(c))],
      ['Block chords, not arpeggiated', !cfg.arp],
      ['Just tuning', cfg.just === true],
      ['Instant next question', cfg.next === 0]
    ];
    if (cfg.cat === 'scales') return [
      ['Scales of seven or more notes in the pool', pool.some((s) => SEVEN_PLUS.includes(s))],
      ['Notes 0.15 s apart', cfg.gap <= GAP_QUICK],
      ['Just tuning', cfg.just === true],
      ['Instant next question', cfg.next === 0]
    ];
    const octs = Array.isArray(cfg.octaves) ? cfg.octaves : [];
    if (cfg.cat === 'tuning') return [
      // Pitch differences are measurably harder to hear low down (octave 2 is about 65 to 123 Hz).
      ['Octave 2 in the pool', octs.includes(2)],
      // The longer the silence, the more the first note fades from memory before the second one plays.
      ['Notes 0.8 s or more apart', cfg.gap >= 0.8],
      ['Instant next question', cfg.next === 0]
    ];
    return [
      ['Octave 2 or 6 in the pool', octs.includes(2) || octs.includes(6)],
      ['Instant next question', cfg.next === 0]
    ];
  }

  // Tuning: a smaller gap between the notes is far harder to hear. Each halving of the cents multiplies the difficulty
  // by 2^0.48 (about 1.39): 40 cents 1×, 20 cents 1.39×, 10 cents 1.94×, 5 cents 2.71×. Three answers carry little
  // information each, so without this a perfect 5-cent run would score like an easy one. The exponent is set so the
  // hardest tuning setup and the hardest interval setup give the same Sonuscore for the same perfect pace
  // (900 at 1.28 s an answer; tests/sonuscore.test.js checks it).
  const FINE_EXP = 0.48;
  const fineness = (cfg) => (cfg.cat === 'tuning' ? Math.pow(40 / cfg.cents, FINE_EXP) : 1);

  function difficultyOf(cfg) {
    const list = hardSettings(cfg);
    const on = list.filter(([, v]) => v).length;
    const fine = fineness(cfg);
    const lock = lockedRoot(cfg) ? LOCKED_ROOT : 1;
    const inv = invertedOn(cfg) ? INVERTED[cfg.cat] : chordInvFactor(cfg);
    const pin = pinOn(cfg) ? PINPOINT * (cfg.pinNames === true ? PIN_NAMES : 1) : 1;
    return { value: (1 + (1.5 * on) / list.length) * fine * lock * inv * pin, on, of: list.length, list, fine, lock, inv, pin };
  }

  // Information in one answer (bits). Zero at or below chance.
  function bitsPerAnswer(p, n) {
    if (!(n >= 2) || !(p > 1 / n)) return 0;
    if (p >= 1) return Math.log2(n);
    return Math.log2(n) + p * Math.log2(p) + (1 - p) * Math.log2((1 - p) / (n - 1));
  }

  // The settings a run is judged on. Anything missing or out of range fails the check.
  function checkConfig(cfg) {
    if (!cfg || typeof cfg !== 'object') return 'no settings';
    if (cfg.game === 'aud') {
      if (!REFS.includes(cfg.ref)) return 'bad reference';
      if (!COUNTS.includes(cfg.count)) return 'bad countdown';
      if (!AUD_ROUND_OPTIONS.includes(cfg.rounds)) return 'bad round count';
      return null;
    }
    if (cfg.game !== 'ear') return 'unknown game';
    if (cfg.mode !== 'speed') return 'only speedruns are ranked';
    if (!LENGTHS.includes(cfg.len)) return 'bad length';
    return checkEar(cfg);
  }

  // The Ear settings every scored mode shares (kind, sound, timing, pool, seed).
  function checkEar(cfg) {
    if (!cfg || typeof cfg !== 'object' || cfg.game !== 'ear') return 'unknown game';
    if (!listOf(cfg.cat)) return 'unknown kind';
    if (!INSTRS.includes(cfg.instr)) return 'bad sound';
    if (typeof cfg.melodic !== 'boolean' || typeof cfg.arp !== 'boolean' || typeof cfg.just !== 'boolean') return 'bad flags';
    if (!GAPS.includes(cfg.gap) || !NEXTS.includes(cfg.next)) return 'bad timing';
    if (!Number.isInteger(cfg.seed) || cfg.seed < 0 || cfg.seed > 0xffffffff) return 'bad seed';
    if (cfg.root != null && (cfg.cat === 'pitch' || !Number.isInteger(cfg.root) || cfg.root < 0 || cfg.root > 11)) return 'bad root';
    if (cfg.notes != null && cfg.cat !== 'pitch') return 'bad notes';
    if (cfg.pin != null && (cfg.pin !== true || !PIN_KINDS[cfg.cat])) return 'bad pinpoint';
    if (cfg.degs != null) {
      const v = cfg.degs;
      if (!(cfg.pin === true && cfg.cat === 'chords') || !Array.isArray(v) || v.length < 2 || v.length > 7) return 'bad degrees';
      if (!v.every((n, i) => DEGS.includes(n) && (i === 0 || n > v[i - 1]))) return 'bad degrees';
    }
    if (cfg.pin === true && cfg.cat === 'chords' && cfg.degs == null) return 'bad degrees';
    const pinChords = cfg.pin === true && cfg.cat === 'chords';
    if (cfg.pinWide != null && (cfg.pinWide !== true || !pinChords)) return 'bad pinpoint';
    if (cfg.pinNames != null && (cfg.pinNames !== true || !pinChords || cfg.pinWide === true)) return 'bad pinpoint';
    if (cfg.pin === true && pinCount(cfg) < 2) return 'pool too small';
    if (cfg.pin === true && cfg.invs != null) return 'bad inversions';
    if (cfg.inv != null && (typeof cfg.inv !== 'boolean' || !INVERTED[cfg.cat])) return 'bad inversion';
    if (cfg.invs != null) {
      const v = cfg.invs;
      if (cfg.cat !== 'chords' || !Array.isArray(v) || !v.length || v.length > 4) return 'bad inversions';
      if (!v.every((i, n) => INV_POSITIONS.includes(i) && (n === 0 || i > v[n - 1]))) return 'bad inversions';
      if (v.length === 1 && v[0] === 0) return 'bad inversions';   // root position only: leave invs out
    }
    if (octavePool(cfg.cat)) {
      if (cfg.just) return cfg.cat + ' has no just tuning';
      const octs = canonPool(cfg.cat, cfg.octaves);
      if (!octs || !octs.length || !same(octs, cfg.octaves)) return 'bad octaves';
      if (cfg.cat === 'tuning' && !CENTS.includes(cfg.cents)) return 'bad cents';
      if (cfg.notes != null) {
        const v = cfg.notes;
        if (cfg.cat !== 'pitch' || !Array.isArray(v) || v.length < 2 || v.length > 11) return 'bad notes';
        if (!v.every((n, i) => NOTES.includes(n) && (i === 0 || n > v[i - 1]))) return 'bad notes';
      }
      return null;
    }
    const pool = canonPool(cfg.cat, cfg.pool);
    if (!pool || !same(pool, cfg.pool)) return 'bad pool';
    return null;
  }

  // Scores one speedrun from its answer log. Returns { ok, error, score, ... }; score is null when not ok.
  //   log entries: { i, o, ch, ms }
  //     o:  'ok' | 'wrong' (ch is the option picked) | 'skip' | 'jump' | 'timeout'
  //     ms: time in the answer window (after the question finished). A jump or a skip costs at least MIN_ANSWER_MS,
  //         so answering early can't stop the clock and a run always ends. A timeout is what was left.
  function scoreSpeed(cfg, log) {
    const fail = (error) => ({ ok: false, error, score: null });
    const err = checkConfig(cfg);
    if (err) return fail(err);
    if (cfg.game !== 'ear') return fail('not an ear run');
    const n = optionCount(cfg);
    if (n < 2) return fail('needs two options to rank');
    if (!Array.isArray(log) || log.length < 1 || log.length > MAX_TRIALS) return fail('bad log size');
    const budget = cfg.len * 1000;
    const r = rng(cfg.seed);
    let spent = 0, correct = 0;
    for (let i = 0; i < log.length; i++) {
      const e = log[i];
      const expected = draw(cfg, r).answer;   // every question is drawn in order, so the list stays in step
      if (!e || e.i !== i || !OUTCOMES.includes(e.o)) return fail('bad entry at ' + i);
      if (typeof e.ms !== 'number' || !Number.isFinite(e.ms) || e.ms < 0) return fail('bad time at ' + i);
      if (e.o === 'timeout' && i !== log.length - 1) return fail('timeout before the end at ' + i);
      if ((e.o === 'jump' || e.o === 'skip') && e.ms < MIN_ANSWER_MS) return fail('too quick at ' + i);
      if (e.o === 'ok' || e.o === 'wrong') {
        if (e.ms < MIN_ANSWER_MS) return fail('answer too fast at ' + i);
        if (!optionOk(cfg, e.ch)) return fail('option not on the list at ' + i);
        const right = e.ch === expected;
        if (e.o === 'ok' && !right) return fail('wrong answer marked correct at ' + i);
        if (e.o === 'wrong' && right) return fail('right answer marked wrong at ' + i);
      }
      if (e.o === 'ok') correct += 1;
      spent += e.ms;
    }
    // A ranked run uses its whole time: answers, misses and any question left open at the end add up to the length.
    if (Math.abs(spent - budget) > TIME_TOL_MS) return fail('run time does not match the length');
    return rateScore(cfg, n, log.length, correct, cfg.len * 1000);
  }

  // The one formula every Ear mode uses. trials answers (correct of them right) in ms of answering time.
  function rateScore(cfg, n, trials, correct, ms) {
    const p = trials ? correct / trials : 0;
    const bits = bitsPerAnswer(p, n);
    const perMin = trials / (ms / 60000);
    const diff = difficultyOf(cfg);
    const bitsMin = bits * perMin;
    const score = Math.round(1000 * (1 - Math.exp(-(bitsMin * diff.value) / X_SCALE)) * 10) / 10;
    return {
      ok: true, error: null, score, trials, correct, accuracy: p, timedMs: ms,
      answersPerMin: perMin, bitsPerAnswer: bits, bitsPerMin: bitsMin,
      difficulty: diff.value, hardOn: diff.on, hardOf: diff.of
    };
  }

  // Scores a finished quiz or streak by how long it took: the same formula as a speedrun, with the run's own answering
  // time in place of the speedrun length (at least MIN_TIMED_MS). Time between questions and while notes play is not counted.
  //   quiz:   exactly cfg.count questions, all logged. A quiz stopped early is not scored (no picking the good part).
  //   streak: every answer right until the last. A streak that ends without a miss (the player stopped it) counts one
  //           extra miss at the player's average answer time, so stopping scores the same as missing at that pace.
  function scoreTimed(cfg, log) {
    const fail = (error) => ({ ok: false, error, score: null });
    const err = checkEar(cfg);
    if (err) return fail(err);
    if (cfg.mode !== 'quiz' && cfg.mode !== 'streak') return fail('not a quiz or streak');
    const n = optionCount(cfg);
    if (n < 2) return fail('needs two options to rank');
    if (!Array.isArray(log) || log.length < 1 || log.length > MAX_TIMED_TRIALS) return fail('bad log size');
    if (cfg.mode === 'quiz' && (!QUIZ_COUNTS.includes(cfg.count) || log.length !== cfg.count)) return fail('quiz not finished');
    const r = rng(cfg.seed);
    let spent = 0, correct = 0;
    for (let i = 0; i < log.length; i++) {
      const e = log[i];
      const expected = draw(cfg, r).answer;
      if (!e || e.i !== i || !OUTCOMES.includes(e.o) || e.o === 'timeout') return fail('bad entry at ' + i);
      if (typeof e.ms !== 'number' || !Number.isFinite(e.ms) || e.ms < MIN_ANSWER_MS) return fail('bad time at ' + i);
      if (e.o === 'ok' || e.o === 'wrong') {
        if (!optionOk(cfg, e.ch)) return fail('option not on the list at ' + i);
        const right = e.ch === expected;
        if (e.o === 'ok' && !right) return fail('wrong answer marked correct at ' + i);
        if (e.o === 'wrong' && right) return fail('right answer marked wrong at ' + i);
      }
      if (cfg.mode === 'streak' && e.o !== 'ok' && i !== log.length - 1) return fail('streak goes on after a miss at ' + i);
      if (e.o === 'ok') correct += 1;
      spent += e.ms;
    }
    let trials = log.length;
    const stopped = cfg.mode === 'streak' && log[log.length - 1].o === 'ok';
    // The stop is the miss, charged your average answer time. A real miss at that pace scores exactly the same,
    // and no real miss can be cheaper than the 150 ms floor, so stopping never scores better than missing.
    if (stopped) { trials += 1; spent += spent / log.length; }
    const out = rateScore(cfg, n, trials, correct, Math.max(spent, MIN_TIMED_MS));
    out.spentMs = spent;
    out.stoppedStreak = stopped;
    return out;
  }

  function audHardness(ref, count) { return (ref === 'none' ? 1 : 0) + (count === 1 ? 1 : count === 2 ? 0.5 : 0); }
  function audCeiling(ref, count) { return 600 + 200 * audHardness(ref, count); }
  // 100 for a match within a second, falling to 0 at ten seconds.
  function roundScore(secs) { return Math.max(0, Math.min(1, 1 - (secs - 1) / 9)) * 100; }

  // Scores one Auditation run. rounds: [{ ok, secs }] with secs measured from the start of singing.
  function scoreAud(cfg, rounds) {
    const fail = (error) => ({ ok: false, error, score: null });
    const err = checkConfig(cfg);
    if (err) return fail(err);
    if (cfg.game !== 'aud') return fail('not an Auditation run');
    if (!Array.isArray(rounds) || rounds.length !== cfg.rounds) return fail('round count');
    let total = 0, found = 0;
    for (let i = 0; i < rounds.length; i++) {
      const rd = rounds[i];
      if (!rd || typeof rd.ok !== 'boolean') return fail('bad round ' + i);
      if (rd.ok) {
        if (typeof rd.secs !== 'number' || !(rd.secs >= AUD_HOLD && rd.secs <= AUD_MAX)) return fail('bad time in round ' + i);
        total += roundScore(rd.secs);
        found += 1;
      }
    }
    const ceiling = audCeiling(cfg.ref, cfg.count);
    const average = total / cfg.rounds;
    const score = Math.round((average / 100) * ceiling * 10) / 10;
    return { ok: true, error: null, score, found, ceiling, average };
  }

  const SONU = {
    rng, pick, canonPool, checkConfig, checkEar, scoreTimed, draw, audTarget, optionCount, optionOk,
    hardSettings, difficultyOf, bitsPerAnswer, scoreSpeed,
    audHardness, audCeiling, roundScore, scoreAud,
    chordInvFactor, chordSize,
    lists: { DEGS, DEG_ROOT, DEG_CHORD, DEG_NAME, PINPOINT, PIN_NAMES, NOTES, SEVENTHS, INV_POSITIONS, TUNE_SHAPES, CENTS, FIRST_NOTE_S, SEMIS, CHORDS, SCALES, OCTAVES, LENGTHS, GAPS, NEXTS, INSTRS, REFS, COUNTS, OUTCOMES },
    limits: { LOCKED_ROOT, INVERTED, INV_EACH, INV_MIX, MIN_TIMED_MS, QUIZ_COUNTS, MIN_ANSWER_MS, TIME_TOL_MS, MAX_TRIALS, X_SCALE, GAP_QUICK, AUD_LOW, AUD_HIGH, AUD_HOLD, AUD_MAX, AUD_ROUND_OPTIONS }
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = SONU;
  if (typeof window !== 'undefined') { window.AT = window.AT || {}; window.AT.sonu = SONU; }
})();
