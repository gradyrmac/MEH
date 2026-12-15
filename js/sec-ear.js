/* Section: Ear training. Intervals (up to an octave by default, 9ths and beyond on request),
   chords, scales and perfect pitch.
   Modes: Quiz (open), Speedrun (30, 60 or 120 seconds), Streak (ends on the first miss), Endless.
   Speedruns, finished quizzes and streaks earn a Sonuscore (see js/sonuscore.js); endless training does not. Every finished run leaves a card you can copy.
   Each run draws its questions from a seed, so a challenge gives both players the same list. */
(function () {
  'use strict';
  const AT = window.AT;
  const T = AT.theory;
  const esc = AT.esc;
  const GROUP = 'ear';

  const CATS = [
    ['intervals', 'Intervals', 'interval'], ['chords', 'Chords', 'chord'],
    ['scales', 'Scales', 'scale'], ['pitch', 'Perfect pitch', 'perfect pitch'], ['tuning', 'Tuning', 'tuning']
  ];
  // Tuning: two notes play, and you say whether the second is flat, tuned (the same) or sharp.
  const TUNE_OPTS = [{ id: 'flat', label: 'Flat' }, { id: 'tuned', label: 'Tuned' }, { id: 'sharp', label: 'Sharp' }];
  const CENT_OPTS = [[40, '40 cents'], [20, '20 cents'], [10, '10 cents'], [5, '5 cents']];
  const octavePool = (cat) => cat === 'pitch' || cat === 'tuning';
  const MODES = [['quiz', 'Quiz'], ['speed', 'Speedrun'], ['streak', 'Streak'], ['endless', 'Endless']];
  const COUNTS = [10, 25, 50, 100];
  const LENGTHS = [30, 60, 120];
  const GAPS = [[0.15, 'Quick'], [0.4, 'Medium'], [0.8, 'Slow'], [1.2, 'Relaxed']];
  const NEXTS = [[0, 'Instant'], [600, '0.6 s'], [1200, '1.2 s']];
  const DEFAULT_SCALES = ['major', 'dorian', 'phrygian', 'lydian', 'mixolydian', 'minor', 'locrian', 'harmonic', 'melodic', 'majpent', 'minpent', 'blues'];

  // Intervals up to the octave come from the theory table. The 9ths and beyond are extra.
  const BASE_INTS = T.JUST.filter((e) => e.semi >= 0 && e.semi <= 12).map((e) => ({ semi: e.semi, name: e.name, short: e.short, n: e.n, d: e.d }));
  const EXT_INTS = [
    { semi: 13, name: 'Minor ninth', short: 'm9', n: 32, d: 15 },
    { semi: 14, name: 'Major ninth', short: 'M9', n: 9, d: 4 },
    { semi: 15, name: 'Minor tenth', short: 'm10', n: 12, d: 5 },
    { semi: 16, name: 'Major tenth', short: 'M10', n: 5, d: 2 },
    { semi: 17, name: 'Perfect eleventh', short: 'P11', n: 8, d: 3 },
    { semi: 18, name: 'Augmented eleventh', short: '#11', n: 45, d: 16 },
    { semi: 19, name: 'Perfect twelfth', short: 'P12', n: 3, d: 1 }
  ];
  // Chip rows for the pool: pairs sit side by side, in order, so they are quicker to click.
  const INT_ROWS = [[0, 12], [1, 2], [3, 4], [5, 7], [6], [8, 9], [10, 11], [13, 14], [15, 16], [17, 18], [19]];
  const CHORD_ROWS = [['sus2', 'sus4'], ['dim', 'aug'], ['maj', 'min'], ['maj7', 'min7'], ['dom7', 'dim7'], ['hdim7']];
  const INT_BY = {};
  BASE_INTS.concat(EXT_INTS).forEach((i) => { INT_BY[i.semi] = i; });
  const EXT_SEMIS = EXT_INTS.map((i) => i.semi);
  const BASE_SEMIS = BASE_INTS.map((i) => i.semi);

  const E = {
    cat: 'intervals', mode: 'quiz', len: 60, count: 25, just: false, melodic: true, arp: false,
    gap: 0.4, next: 0,
    octaves: new Set([3, 4, 5]),   // perfect pitch: which octaves the notes come from (C4 is octave 4)
    notes: new Set([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]),   // perfect pitch: which notes can be asked (0 = C)
    tuneOctaves: new Set([3, 4, 5]),   // tuning: which octaves the first note comes from
    cents: 20,                     // tuning: how far off a flat or sharp second note is
    root: null,                    // lock root: null for a random root each question, or a pitch class (0 = C)
    inv: false,                    // inverted: intervals and scales played downward
    invs: new Set([0]),            // chord inversions to use: 0 root position, 1 first, 2 second, 3 third (sevenths)
    screen: 'pick',                // 'pick' (choose a skill), 'play' (Ear Training) or 'aud' (Audiation), Round 38
    pin: false,                    // Pinpoint: tap the answer note instead of naming it (intervals and chords)
    pinNames: false,               // chord Pinpoint: chords shown by name (D, Em...) instead of numerals
    pinWide: false,                // chord Pinpoint: tap the chord's root among all twelve notes (very hard)
    degs: new Set([0, 1, 2, 3, 4, 5, 6]),   // Pinpoint chords: which scale degrees can come up (I to vii°)
    gear: false,                   // the settings panel is open
    pools: {
      intervals: new Set(BASE_SEMIS),
      chords: new Set(T.CHORDS.map((c) => c.id)),
      scales: new Set(DEFAULT_SCALES)
    },
    run: null,     // the run in progress, see startSession
    q: null,       // the question on screen
    queued: null,  // the next question, drawn ahead so there is no generation delay
    card: null,    // finished card
    kbd: false,    // the key listener is attached
    keymode: false,  // answer by pressing keys instead of clicking
    flats: false,    // perfect pitch names the black keys with flats (D♭) instead of sharps (C♯)
    binds: {},       // 'intervals:7' -> 'k'. An empty string means the item has no key
    listen: null,    // the item waiting for a key press to bind
    matchSaved: null // the player's own settings while a challenge run is on, put back afterwards
  };
  // Default keys, in order down the pool. Any of them can be rebound in keyboard mode.
  const DEFAULT_KEYS = 'asdfghjklqwertyuiopzxcvbnm';   // 26 keys: enough for all 20 intervals

  AT.group(GROUP).onHalt = () => { if (E.run) clearTimeout(E.run.timer); E.run = null; E.q = null; E.queued = null; };
  // Pop-ups wait until this is false (see sec-popup.js).
  AT.trainingCheck('ear', () => !!E.run);

  const ratioOf = (semi, just) => (just ? INT_BY[semi].n / INT_BY[semi].d : Math.pow(2, semi / 12));
  const catSing = (cat = E.cat) => (CATS.find((c) => c[0] === cat) || CATS[0])[2];
  const catLabel = () => (CATS.find((c) => c[0] === E.cat) || CATS[0])[1];
  const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);

  // Every item the current category can ask about, in its natural order.
  function universe(cat) {
    if (cat === 'intervals') return BASE_INTS.concat(EXT_INTS).map((i) => ({ id: i.semi, label: i.name }));
    if (cat === 'chords') return T.CHORDS.map((c) => ({ id: c.id, label: c.name }));
    if (cat === 'scales') return T.SCALES.map((s) => ({ id: s.id, label: s.name }));
    if (cat === 'pitch') return T.SHARP.map((n, i) => ({ id: i, label: n }));
    if (cat === 'tuning') return TUNE_OPTS.slice();
    return [];
  }
  // What an answer is called on screen. Perfect pitch follows the sharps or flats switch.
  const labelOf = (o, cat = E.cat) => (cat === 'pitch' ? (E.flats ? T.FLAT : T.SHARP)[o.id] : o.label);
  const bindKeyOf = (cat, id) => cat + ':' + id;
  // The key for one item: the player's own binding if set, otherwise its place in the default list.
  function keyFor(id, cat = E.cat) {
    const k = E.binds[bindKeyOf(cat, id)];
    if (k !== undefined) return k;
    const i = universe(cat).findIndex((x) => x.id === id);
    return i >= 0 && i < DEFAULT_KEYS.length ? DEFAULT_KEYS[i] : '';
  }
  // Gives a key to one item and takes it off any other item that had it.
  function bindKey(id, key) {
    const cat = E.cat;
    universe(cat).forEach((x) => {
      if (x.id !== id && keyFor(x.id, cat) === key) E.binds[bindKeyOf(cat, x.id)] = '';
    });
    E.binds[bindKeyOf(cat, id)] = key;
  }
  const keyLabel = (k) => (k ? k.toUpperCase() : '—');

  /* ---------- the settings a run uses ---------- */
  // The settings as they stand now. A run takes a copy at its start, so changing a setting mid-run waits for the next run.
  function configNow() {
    const cat = E.cat;
    return {
      game: 'ear', cat, mode: E.mode, len: E.len, count: E.count, instr: AT.effInstr(GROUP),   // a locked Meow plays Wave, and the run records that
      ...kindSettings(cat),
      seed: 0
    };
  }
  // The settings that depend on the kind. Perfect pitch and tuning use octave pools; tuning adds the cents.
  function kindSettings(cat, opts) {
    const out = { melodic: E.melodic, arp: E.arp, gap: E.gap, next: E.next, just: octavePool(cat) ? false : E.just };
    if (E.root != null && cat !== 'pitch') out.root = E.root;   // lock root (perfect pitch has no root)
    if (E.inv && INV_KINDS.includes(cat)) out.inv = true;        // inverted (raises the difficulty)
    const pin = pinNow(cat) && !(opts && opts.noPin);
    if (cat === 'chords' && !pin) { const v = [...E.invs].sort((a, b) => a - b); if (v.length && !(v.length === 1 && v[0] === 0)) out.invs = v; }
    if (pin) out.pin = true;
    if (cat === 'pitch') {
      out.octaves = AT.sonu.canonPool('pitch', Array.from(E.octaves));
      if (E.notes.size < 12) out.notes = [...E.notes].sort((a, b) => a - b);   // all 12 is left out (the default)
    }
    else if (cat === 'tuning') { out.octaves = AT.sonu.canonPool('tuning', Array.from(E.tuneOctaves)); out.cents = E.cents; }
    else if (pin && cat === 'chords') {
      out.pool = AT.sonu.canonPool('chords', ['maj', 'min', 'dim']); out.degs = [...E.degs].sort((a, b) => a - b);
      if (E.pinWide) out.pinWide = true; else if (E.pinNames) out.pinNames = true;
    }
    else out.pool = AT.sonu.canonPool(cat, Array.from(E.pools[cat]));
    return out;
  }
  const INV_KINDS = ['intervals', 'scales'];
  // The skill picker (Round 38). Audiation is its own window in this room; picking it shows that window.
  const SKILLS = [['intervals', 'Intervals', 'intervals'], ['chords', 'Chords', 'chords'], ['scales', 'Scales', 'scales'],
    ['pitch', 'Perfect pitch', 'pitch'], ['tuning', 'Tuning', 'tuner'], ['aud', 'Audiation', 'audiation']];
  const PIN_KINDS = ['intervals', 'chords'];
  const pinNow = (cat = E.cat) => E.pin && PIN_KINDS.includes(cat);

  // Spelling in a major key, the way it is written: each key takes its usual name (fewest sharps or flats:
  // D♭, E♭, A♭, B♭ rather than C♯, D♯, G♯, A♯), and each scale degree takes the next letter, so F major has B♭
  // (not A♯) and F♯ major has E♯ (not F).
  const KEY_SPELL = [[0, ''], [1, '♭'], [1, ''], [2, '♭'], [2, ''], [3, ''], [3, '♯'], [4, ''], [5, '♭'], [5, ''], [6, '♭'], [6, '']];
  const LETTERS = ['C', 'D', 'E', 'F', 'G', 'A', 'B'], LETTER_PC = [0, 2, 4, 5, 7, 9, 11];
  const ACC = { '-2': '𝄫', '-1': '♭', 0: '', 1: '♯', 2: '𝄪' };
  function spellDeg(keyPc, deg) {
    const letter = (KEY_SPELL[keyPc][0] + deg) % 7;
    const pc = (keyPc + AT.sonu.lists.DEG_ROOT[deg]) % 12;
    const off = ((pc - LETTER_PC[letter] + 18) % 12) - 6;
    return LETTERS[letter] + ACC[off];
  }
  const noteName = (pc) => (E.flats ? T.FLAT : T.SHARP)[((pc % 12) + 12) % 12];
  // Pinpoint keys follow a piano keyboard on the computer keys: A W S E D F T G Y H U J is C to B.
  const PIANO_KEYS = 'awsedftgyhuj';
  const INV_NAMES = ['Root', '1st', '2nd', '3rd'];
  // Enough items to ask a question.
  function startable(cfg) {
    if (cfg.pin) return AT.sonu.optionCount(cfg) >= 2;
    if (octavePool(cfg.cat)) return cfg.octaves.length >= 1;
    if (cfg.cat === 'intervals') return cfg.pool.length >= 2;
    return cfg.pool.length >= 1;
  }

  /* ---------- sound ---------- */
  // Wave notes are cut when the next one starts, and boosted, so they don't smear together.
  // Piano and Meow are recorded notes that ring out, so they use the longer note lengths below.
  const isPiano = () => AT.effInstr(GROUP) !== 'wave';
  function vox(freq, t, dur, lvl = 0.16) {
    return AT.voice(GROUP, freq, t, dur, isPiano() ? lvl : lvl * 3.2);
  }

  // Each player returns the audio time the question has finished sounding (its last note starts).
  // The answer window opens then, so a quick answer during playback counts as too early.
  function playInterval(cfg, root, semi) {
    const t = AT.ensureAudio().currentTime + 0.05;
    const rootHz = AT.hzFromMidi(root);
    // Inverted: the second note is below the first (a descending interval).
    const topHz = cfg.inv ? rootHz / ratioOf(semi, cfg.just) : rootHz * ratioOf(semi, cfg.just);
    if (cfg.melodic) {
      vox(rootHz, t, isPiano() ? 1.6 : cfg.gap, 0.16);
      vox(topHz, t + cfg.gap, isPiano() ? 1.6 : 1.2, 0.16);
      return t + cfg.gap;
    }
    vox(rootHz, t, 1.8, 0.14);
    vox(topHz, t, 1.8, 0.14);
    return t;
  }

  // The note that tells the answer apart from everything else in the pool, counting from 0. The answer clock starts
  // there: before it the answer can't be known, so answering earlier is too early. Two scales or arpeggios that share
  // their first notes can only be told apart once they differ (major and minor at the 3rd note, dorian and natural
  // minor at the 6th). When the answer's notes all appear at the start of a longer item, it is only known at its last note.
  // seqOf may give one sequence, or a list of them (every way an item can sound, like a chord's inversions).
  function decisiveIndex(seqOf, pool, answer, played) {
    const a = played || seqOf(answer);
    const all = (x) => (Array.isArray(x[0]) ? x : [x]);
    const others = pool.filter((id) => id !== answer).flatMap((id) => all(seqOf(id)));
    for (let k = 0; k < a.length; k++) {
      const told = others.every((b) => b.length <= k || b[k] !== a[k] || b.slice(0, k).some((x, i) => x !== a[i]));
      if (told) return k;
    }
    return a.length - 1;
  }
  const chordSeq = (id) => T.CHORDS.find((c) => c.id === id).ints;
  const scaleSeq = (id) => T.scaleOffsets(T.SCALES.find((x) => x.id === id).steps);
  // Inverted: scales come down from the top note, so they are compared from the top.
  const scaleSeqDown = (id) => scaleSeq(id).slice().reverse();
  // A chord in inversion k: its lowest k notes move up an octave. As semitones above the new bass note.
  function invertInts(ints, k) {
    const n = ints.length, kk = ((k % n) + n) % n;
    const up = ints.map((x, i) => (i < kk ? x + 12 : x)).sort((a, b) => a - b);
    return up.map((x) => x - up[0]);
  }

  function playChord(cfg, root, chord, inv) {
    const t = AT.ensureAudio().currentTime + 0.05;
    // Inversion: the lowest notes move up an octave, so another chord tone is in the bass. Played lowest to highest.
    const k = (inv || 0) % chord.ints.length;
    const freqs = T.chordHz(AT.hzFromMidi(root), chord, cfg.just).map((f, i) => (i < k ? f * 2 : f)).sort((a, b) => a - b);
    freqs.forEach((f, i) => {
      if (cfg.arp) {
        const last = i === freqs.length - 1;
        vox(f, t + i * cfg.gap, isPiano() || last ? 1.4 : cfg.gap, 0.14);
      } else {
        vox(f, t, 2.2, 0.12);
      }
    });
    if (!cfg.arp) return t;
    // With inversions the answer is only known once the notes tell it apart from every inversion of the others.
    if (!cfg.invs) return t + decisiveIndex(chordSeq, cfg.pool, chord.id) * cfg.gap;
    // Any chosen inversion of the other chords could be playing, so compare against all of them.
    const shapes = (id) => { const ints = chordSeq(id); return cfg.invs.filter((i) => i < ints.length).map((i) => invertInts(ints, i)); };
    return t + decisiveIndex(shapes, cfg.pool, chord.id, invertInts(chord.ints, k)) * cfg.gap;
  }

  function playScale(cfg, root, sc) {
    const t = AT.ensureAudio().currentTime + 0.05;
    const up = T.scaleOffsets(sc.steps);
    const offs = cfg.inv ? up.slice().reverse() : up;   // inverted: from the top note down
    offs.forEach((o, i) => {
      const last = i === offs.length - 1;
      // Just scales use the same ratios as the intervals, measured from the root. Equal scales use semitones.
      const hz = cfg.just && INT_BY[o] ? AT.hzFromMidi(root) * INT_BY[o].n / INT_BY[o].d : AT.hzFromMidi(root + o);
      vox(hz, t + i * cfg.gap, isPiano() || last ? 1.0 : cfg.gap, 0.15);
    });
    return t + decisiveIndex(cfg.inv ? scaleSeqDown : scaleSeq, cfg.pool, sc.id) * cfg.gap;
  }

  // One question from the run's seeded list. The server draws the same list to check a challenge.
  function makeQuestion() {
    const R = E.run;
    const cfg = R.cfg;
    const d = AT.sonu.draw(cfg, R.rng);
    if (cfg.cat === 'tuning') {
      // The first note, a gap, then the second note flat, tuned or sharp by the run's cents. The answer clock starts
      // when the second note starts, since that is the moment the two can be compared.
      const first = AT.sonu.lists.FIRST_NOTE_S;
      return {
        answer: d.answer,
        options: TUNE_OPTS.slice(),
        play: () => {
          const t = AT.ensureAudio().currentTime + 0.05;
          const hz = AT.hzFromMidi(d.midi);
          AT.voice(GROUP, hz, t, first, 0.2);
          AT.voice(GROUP, hz * Math.pow(2, d.cents / 1200), t + first + cfg.gap, 1.2, 0.2);
          return t + first + cfg.gap;
        }
      };
    }
    if (cfg.cat === 'pitch') {
      const midi = d.midi;
      return {
        answer: d.answer,
        options: (cfg.notes || AT.sonu.lists.NOTES).map((i) => ({ id: i, label: T.SHARP[i] })),   // only the notes in the pool
        play: () => { const t = AT.ensureAudio().currentTime + 0.05; AT.voice(GROUP, AT.hzFromMidi(midi), t, 2.0, 0.18); return t; }
      };
    }
    // Pinpoint: the twelve notes are the answers. Intervals tell you the first note; chords tell you the key, play
    // the key's note, then the chord, and you tap the chord's root.
    if (cfg.pin) {
      const L = AT.sonu.lists;
      const opts = L.NOTES.map((i) => ({ id: i, label: noteName(i) }));
      if (cfg.cat === 'intervals') {
        return { answer: d.answer, options: opts, pinNotes: true, pin: { kind: 'intervals', first: d.root % 12, down: !!cfg.inv }, play: () => playInterval(cfg, d.root, d.item) };
      }
      const chord = T.CHORDS.find((c) => c.id === d.chord);
      const chordRoot = d.root + L.DEG_ROOT[d.deg];
      // The key's chords as answers, by numeral (I ii iii...) or by name in this key (D, Em, F#m...); or all twelve roots.
      const SUFFIX = { maj: '', min: 'm', dim: '°' };
      const degOpts = cfg.degs.map((g) => ({ id: g, label: cfg.pinNames ? spellDeg(d.root % 12, g) + SUFFIX[L.DEG_CHORD[g]] : L.DEG_NAME[g] }));
      return {
        answer: d.answer, options: cfg.pinWide ? opts : degOpts, pinNotes: !!cfg.pinWide, pin: { kind: 'chords', key: d.root % 12, deg: d.deg },
        play: () => {
          const t = AT.ensureAudio().currentTime + 0.05;
          vox(AT.hzFromMidi(d.root), t, 0.9, 0.16);                 // the key's note first, in the chord's register
          const late = { ...cfg };
          const startAt = t + 1.0;
          // The chord, a moment after the key's note (block or arpeggiated, as set).
          const freqs = T.chordHz(AT.hzFromMidi(chordRoot), chord, cfg.just).slice().sort((a, b) => a - b);
          freqs.forEach((f, i) => (late.arp ? vox(f, startAt + i * cfg.gap, isPiano() || i === freqs.length - 1 ? 1.4 : cfg.gap, 0.14) : vox(f, startAt, 2.2, 0.12)));
          return late.arp ? startAt + (freqs.length - 1) * cfg.gap : startAt;
        }
      };
    }
    if (cfg.cat === 'intervals') {
      return {
        answer: d.answer,
        options: cfg.pool.map((s) => ({ id: s, label: INT_BY[s].name, short: INT_BY[s].short })),
        play: () => playInterval(cfg, d.root, d.answer)
      };
    }
    if (cfg.cat === 'chords') {
      const chord = T.CHORDS.find((c) => c.id === d.answer);
      return {
        answer: d.answer,
        options: cfg.pool.map((id) => ({ id, label: T.CHORDS.find((c) => c.id === id).name })),
        play: () => playChord(cfg, d.root, chord, d.inv)
      };
    }
    const sc = T.SCALES.find((s) => s.id === d.answer);
    return {
      answer: d.answer,
      options: cfg.pool.map((id) => ({ id, label: T.SCALES.find((s) => s.id === id).name })),
      play: () => playScale(cfg, d.root, sc)
    };
  }

  /* ---------- session ---------- */
  const randomSeed = () => Math.floor(Math.random() * 4294967296);

  // match (optional): { cfg, seed, label, done } from a challenge. A match gets its settings and seed from the server.
  function startSession(match) {
    const cfg = match ? match.cfg : configNow();
    if (!match && !startable(cfg)) {
      AT.toast(cfg.pin ? (cfg.cat === 'chords' ? 'Pick at least two degrees' : 'Pick intervals that land on at least two different notes') : octavePool(cfg.cat) ? 'Pick at least one octave' : cfg.cat === 'intervals' ? 'Pick at least two intervals' : 'Pick at least one ' + catSing(cfg.cat));
      return;
    }
    AT.halt(GROUP);
    if (match) { E.screen = 'play'; E.gear = false; }
    AT.preload && AT.preload();   // the piano is ready before the first question
    E.card = null;
    E.carry = null; E.lastFb = null;
    const seed = match ? match.seed : randomSeed();
    cfg.seed = seed;
    E.run = {
      mode: cfg.mode, cfg, seed, rng: AT.sonu.rng(seed), shown: 0, target: E.count, match: match || null,
      budget: cfg.mode === 'speed' ? cfg.len * 1000 : null,   // milliseconds of answer time in a speedrun
      spent: 0, endAt: 0, timer: null, stopped: false,
      correct: 0, total: 0, streak: 0, best: 0, times: [], log: [], items: {}, jumps: 0, timeouts: 0, skips: 0
    };
    AT.every(GROUP, 200, tick);
    E.queued = makeQuestion();
    nextQuestion();
  }

  function nextQuestion() {
    const R = E.run;
    if (!R) return;
    const q = E.queued || makeQuestion();
    E.queued = null;
    E.q = Object.assign(q, { idx: R.shown, start: 0, answered: false, picked: null, ok: null, jumped: false, secs: 0 });
    R.shown += 1;
    const heard = E.q.play();
    E.q.start = AT.heardAt(heard);   // the answer window opens once the question has finished sounding
    E.queued = makeQuestion();       // drawn while the notes ring, shown next
    if (R.budget != null) armBudget();
    AT.refresh();
    // Clear the carried colours when they run out (or when the new question opens, whichever comes first).
    if (E.carry) {
      const end = Math.min(E.carry.until, E.q.start);
      E.carry.until = end;
      AT.later(GROUP, Math.max(0, end - performance.now()) + 20, () => AT.refresh());
    }
  }

  // The run's time runs out inside an answer window, so the open question is logged as a timeout.
  function armBudget() {
    const R = E.run, q = E.q;
    clearTimeout(R.timer);
    R.endAt = q.start + (R.budget - R.spent);
    R.timer = setTimeout(() => budgetEnd(R), Math.max(0, R.endAt - performance.now()));
  }

  // The timer belongs to one run: if that run was halted or replaced, it does nothing.
  function budgetEnd(owner) {
    const R = E.run, q = E.q;
    if (!R || R !== owner || !q || q.answered) return;
    q.answered = true;
    q.ok = false;
    logAnswer('timeout', Math.max(0, R.budget - R.spent));
    AT.silence(GROUP);
    endSession(true);
  }

  // Records one question in the run: an answer, a skip, a timeout or a jump. Every shown question is logged once.
  function logAnswer(o, ms, ch) {
    const R = E.run, q = E.q;
    const t = Math.round(ms * 10) / 10;   // tenths of a millisecond
    const entry = { i: q.idx, o, ms: t };
    if (o === 'ok' || o === 'wrong') entry.ch = ch;
    R.log.push(entry);
    R.spent += t;
    R.total += 1;
    if (o === 'jump') R.jumps += 1;
    if (o === 'skip') R.skips += 1;
    if (o === 'timeout') R.timeouts += 1;
    const itemKey = String(q.answer);
    const itemLabel = (q.options.find((x) => x.id === q.answer) || {}).label || itemKey;
    const it = R.items[itemKey] || (R.items[itemKey] = { label: itemLabel, n: 0, ok: 0, t: 0 });
    it.n += 1;
    if (o === 'ok') it.ok += 1;
    if (o !== 'jump') it.t += t / 1000;
    if (o === 'ok' || o === 'wrong') R.times.push(t / 1000);
    if (o === 'ok') {
      R.correct += 1; R.streak += 1; R.best = Math.max(R.best, R.streak);
    } else {
      R.streak = 0;
    }
  }

  // After an answer the buttons hold their colours (right green, a wrong pick red) until the next question.
  // With a short gap (Instant next) the colours carry onto the next question for about a second while it plays.
  const CARRY_MS = 1000;
  function markAnswered() {
    const q = E.q;
    E.carry = { right: q.answer, wrong: q.ok ? null : q.picked, until: performance.now() + CARRY_MS };
    E.lastFb = feedbackFor(q);
  }

  function answer(idx) {
    const R = E.run, q = E.q;
    if (!R || !q || q.answered) return;
    const opt = q.options[idx];
    if (!opt) return;
    AT.silence(GROUP);   // cut the sound now so it can't overlap the next question
    clearTimeout(R.timer);
    const now = performance.now();
    q.answered = true;
    q.picked = opt.id;
    q.jumped = now < q.start;   // answered before the question had finished sounding
    q.ok = !q.jumped && opt.id === q.answer;
    // Every answer is charged at least the human floor, so no answer can be faster than the server accepts. A jump
    // (answered before the question finished) is negative here, so it is charged the floor too: jumping can't stall a run.
    const ms = Math.max(now - q.start, AT.sonu.limits.MIN_ANSWER_MS);
    q.secs = ms / 1000;
    logAnswer(q.jumped ? 'jump' : q.ok ? 'ok' : 'wrong', ms, opt.id);
    markAnswered();
    AT.refresh();
    afterAnswer(q.ok);
  }

  function skip() {
    const R = E.run, q = E.q;
    if (!R || !q || q.answered) return;
    AT.silence(GROUP);
    clearTimeout(R.timer);
    const now = performance.now();
    q.answered = true;
    q.picked = null;
    q.ok = false;
    q.jumped = false;
    const ms = Math.max(now - q.start, AT.sonu.limits.MIN_ANSWER_MS);   // a skip costs the floor too, even during playback
    q.secs = ms / 1000;
    logAnswer('skip', ms);
    markAnswered();
    AT.refresh();
    afterAnswer(false);   // a skip is a miss
  }

  // What comes after an answer or a skip: the run ends, or the next question follows after the gap.
  function afterAnswer(ok) {
    const R = E.run;
    if (R.budget != null && R.spent >= R.budget - 1) { AT.later(GROUP, 900, () => endSession(true)); return; }
    if (R.mode === 'quiz' && R.total >= R.target) { AT.later(GROUP, 900, () => endSession(true)); return; }
    if (R.mode === 'streak' && !ok) { AT.later(GROUP, 1300, () => endSession(true)); return; }
    const gap = ok ? R.cfg.next : Math.max(R.cfg.next, 1200);
    AT.later(GROUP, gap, nextQuestion);
  }

  const avgTime = (R) => (R.times.length ? R.times.reduce((s, x) => s + x, 0) / R.times.length : null);

  function poolCount(cfg = configNow()) {
    if (cfg.cat === 'intervals') return cfg.pool.length + ' intervals';
    if (cfg.cat === 'chords' && cfg.pin) return cfg.pinWide ? 'all 12 roots' : cfg.degs.length + ' chords' + (cfg.pinNames ? ' by name' : '');
    if (cfg.cat === 'chords') return cfg.pool.length + ' chords';
    if (cfg.cat === 'scales') return cfg.pool.length + ' scales';
    if (cfg.cat === 'pitch') return (cfg.notes ? cfg.notes.length + ' notes · ' : '') + cfg.octaves.length + (cfg.octaves.length === 1 ? ' octave' : ' octaves');
    if (cfg.cat === 'tuning') return cfg.cents + ' cents · ' + cfg.octaves.length + ' octaves';
    return 'any octave';
  }

  function setupLine(cfg = configNow()) {
    const lock = cfg.root != null ? ' · root locked on ' + (E.flats ? T.FLAT : T.SHARP)[cfg.root] : '';
    const inv = (cfg.inv ? ' · downward' : '') + (cfg.invs ? ' · inversions: ' + cfg.invs.map((i) => INV_NAMES[i].toLowerCase()).join(', ') : '');
    return (cfg.pin ? 'Pinpoint · ' : '') + setupBase(cfg) + inv + lock;
  }
  function setupBase(cfg) {
    const tune = cfg.just ? 'Just' : 'Equal';
    if (cfg.cat === 'tuning') return 'Two notes, ' + cfg.gap + ' s apart · ' + poolCount(cfg);
    const play = cfg.cat === 'pitch' ? 'one note' : cfg.cat === 'intervals' && cfg.melodic ? 'one after another, ' + cfg.gap + ' s apart' : cfg.cat === 'chords' && cfg.arp ? 'arpeggiated' : 'simultaneous';
    return tune + ' · ' + play + ' · ' + poolCount(cfg);
  }

  // Sonuscore for speedruns, quizzes and streaks. The rules live in js/sonuscore.js, shared with the server.
  const SCORING = 'Sonuscore = 1000 × (1 − e^(−bits per minute × difficulty ÷ 220)). Only time spent answering counts (a quiz or streak counts as at least 30 s). Guesses, skips and timeouts score nothing.';

  // Ends the run. Stopping a speedrun before its time is up is not ranked.
  function endSession(show) {
    const R = E.run;
    if (!R) return;
    clearTimeout(R.timer);
    if (R.budget != null && R.spent < R.budget - 1) R.stopped = true;
    const card = show && R.total > 0 ? buildCard(R) : null;
    E.card = card;
    if (card && card.score != null && AT.addRun) { const got = AT.addRun(card.score); card.brots = got.brots; card.xp = got.xp; }
    const okTimes = R.log.filter((e) => e.o === 'ok').map((e) => e.ms / 1000);
    // Bot check: 10 or more correct answers that all land within 0.05 s of each other.
    const flagged = okTimes.length >= 10 && Math.max(...okTimes) - Math.min(...okTimes) <= 0.05;
    // Quiz badges and quiz counts need the whole quiz: a quiz stopped after one right answer is not 100% on a quiz.
    const quizDone = R.mode === 'quiz' && R.total >= R.target;
    if (R.total > 0 && AT.recordRun) {
      const avgCorrect = okTimes.length ? okTimes.reduce((x, y) => x + y, 0) / okTimes.length : null;
      AT.recordRun({
        answers: R.total, correct: R.correct, score: card ? card.score : null, avgCorrect, easy: !!card && card.difficulty != null && card.difficulty <= 1, flagged,
        jumps: R.jumps, zeroQuiz: quizDone && R.correct === 0, brots: (card && card.brots) || 0, best: R.best,
        maxed: quizDone && R.target >= 100 && R.correct === R.total, perfect: quizDone && R.correct === R.total, quiz: quizDone
      });
      // Anonymous run record for the statistics in the privacy policy. Skipped if the player opted out.
      if (AT.trackEvent) AT.trackEvent('run', {
        mode: R.mode, cat: R.cfg.cat, len: R.cfg.len, count: R.target, score: card ? card.score : null, correct: R.correct, total: R.total,
        accuracy: R.total ? R.correct / R.total : 0, avgSecs: avgCorrect, jumps: R.jumps, flagged, skips: R.skips, timeouts: R.timeouts,
        ranked: !!card && card.score != null, difficulty: card ? card.difficulty : undefined, bitsMin: card ? card.bitsPerMin : undefined
      });
    }
    const match = R.match;
    AT.halt(GROUP);
    if (match && match.done) {
      const result = { cfg: R.cfg, seed: R.seed, log: R.log, card, ranked: !!card && card.score != null, flagged };
      if (flagged) setTimeout(() => showBotCheck(() => match.done(result)), 700);
      else match.done(result);
    } else if (flagged) {
      setTimeout(() => showBotCheck(null), 700);
    }
    AT.refresh();
  }

  function tick() {
    if (!E.run) return;
    const el = root && root.querySelector('[data-role="timer"]');
    if (el) el.textContent = timerText();
  }

  function timerText() {
    const R = E.run;
    if (!R) return '';
    if (R.budget != null) {
      const open = E.q && !E.q.answered && performance.now() > E.q.start ? performance.now() - E.q.start : 0;
      return Math.max(0, Math.ceil((R.budget - R.spent - open) / 1000)) + ' s left';
    }
    if (R.mode === 'streak') return 'Streak ' + R.streak;
    if (R.mode === 'quiz') return R.total + ' / ' + R.target;
    return R.total + ' answered';
  }

  /* ---------- rendering ---------- */
  let root = null;

  // All-time numbers from your saved stats. They do not reset between runs.
  function statsHTML() {
    const s = AT.lifetime ? AT.lifetime() : {};
    const pctOk = s.answers ? Math.round((s.correct / s.answers) * 100) + '%' : '—';
    return `
      <div class="stat"><b>${s.answers ? s.correct + ' / ' + s.answers : '—'}</b><span>All-time correct (${pctOk})</span></div>
      <div class="stat"><b>${s.longestStreak || 0}</b><span>Longest streak</span></div>
      <div class="stat"><b>${s.bestScore ? s.bestScore.toFixed(1) : '—'}</b><span>Best Sonuscore</span></div>
      <div class="stat"><b>${s.fastAvg == null ? '—' : s.fastAvg.toFixed(2) + ' s'}</b><span>Fastest average</span></div>`;
  }

  // Quick check popup for runs whose answers were all almost exactly the same speed. onPass runs after the check is confirmed.
  function showBotCheck(onPass) {
    const wrap = document.createElement('div');
    wrap.className = 'bot-check';
    wrap.innerHTML = '<div class="bot-box" role="dialog" aria-modal="true" aria-label="Quick check">' +
      '<b>Quick check</b>' +
      '<p>Every correct answer in that run landed at almost exactly the same speed. Confirm you are a real person to keep the score and earn the Verified Human badge.</p>' +
      '<button class="btn go" type="button" data-role="human">I am a real person</button></div>';
    document.body.appendChild(wrap);
    wrap.querySelector('[data-role="human"]').addEventListener('click', () => {
      wrap.remove();
      if (AT.passBotCheck) AT.passBotCheck();
      if (onPass) onPass();
    });
  }

  const listHTML = (xs, empty = 'Not enough answers yet') => (xs.length
    ? '<ul>' + xs.map((x) => `<li>${esc(x)}</li>`).join('') + '</ul>'
    : `<p class="muted">${empty}</p>`);

  // Builds the card from a finished run.
  function buildCard(R) {
    const cfg = R.cfg;
    const sc = R.mode === 'speed' ? (R.stopped ? null : AT.sonu.scoreSpeed(cfg, R.log))
      : R.mode === 'quiz' || R.mode === 'streak' ? AT.sonu.scoreTimed(cfg, R.log) : null;
    const scored = !!sc && sc.ok;
    const avg = avgTime(R);
    const fastest = R.times.length ? Math.min(...R.times) : null;
    const pct = R.total ? Math.round((R.correct / R.total) * 100) : 0;
    const grade = R.mode === 'quiz' ? gradeOf(pct) : null;
    const kind = (cfg.pin ? 'Pinpoint ' : '') + catSing(cfg.cat);
    const title = R.mode === 'speed' ? cfg.len + ' second ' + kind + ' speedrun'
      : R.mode === 'streak' ? cap(kind) + ' streak'
      : R.mode === 'quiz' ? R.target + ' ' + kind + ' quiz'
      : 'Endless ' + kind + ' training';
    let note = '';
    if (scored && sc.stoppedStreak) note = 'Stopped before a miss, so the stop counts as one miss at the average answer time.';
    if (scored && sc.spentMs != null && sc.spentMs < AT.sonu.limits.MIN_TIMED_MS) note = (note ? note + ' ' : '') + 'Under 30 s of answering, so it is timed as 30 s.';
    if (!scored) {
      if (R.mode === 'endless') note = 'Endless training has no Sonuscore. Speedruns, quizzes and streaks do.';
      else if (R.mode === 'speed' && R.stopped) note = 'Stopped before the time ran out, so not ranked.';
      else if (R.mode === 'quiz' && R.total < R.target) note = 'Stopped before the last question, so not ranked.';
      else note = 'Not ranked: ' + (sc ? sc.error : 'no answers') + '.';
    }
    const rows = [
      ['Answers', R.total + ' (' + R.correct + ' correct, ' + pct + '%)'],
      ['Time answering', sc && sc.ok && sc.spentMs != null ? (sc.spentMs / 1000).toFixed(1) + ' s' : '—'],
      ['Answers per minute', scored ? sc.answersPerMin.toFixed(1) : '—'],
      ['Bits per answer', scored ? sc.bitsPerAnswer.toFixed(2) : '—'],
      ['Bits per minute', scored ? sc.bitsPerMin.toFixed(1) : '—'],
      ['Difficulty', scored ? sc.difficulty.toFixed(2) + '×' : '—'],
      ['Average answer', avg == null ? '—' : avg.toFixed(2) + ' s'],
      ['Median answer', median(R.times) == null ? '—' : median(R.times).toFixed(2) + ' s'],
      ['Fastest answer', fastest == null ? '—' : fastest.toFixed(2) + ' s'],
      ['Skipped or timed out', String(R.skips + R.timeouts)],
      ['Too early', String(R.jumps)],
      ['Best streak', String(R.best)],
      ['Setup', setupLine(cfg)]
    ];
    const items = Object.values(R.items).map((x) => ({ label: x.label, n: x.n, ok: x.ok, acc: x.ok / x.n, avg: x.t / x.n }));
    const fmt = (x) => `${x.label} · ${x.ok}/${x.n} · ${x.avg.toFixed(2)} s avg`;
    // Best first. The top part is Strongest and the rest is Work on, so nothing is ever in both lists.
    // With few answer types (Tuning has three) Strongest takes about half: one of three, two of four.
    const ranked = items.slice().sort((a, b) => b.acc - a.acc || a.avg - b.avg);
    const topN = ranked.length ? Math.max(1, Math.min(3, Math.floor(ranked.length / 2))) : 0;
    const strongest = ranked.slice(0, topN).map(fmt);
    const weakest = ranked.slice(topN).filter((x) => x.ok < x.n).reverse().slice(0, 3).map(fmt);
    // The four numbers most people want, shown up front. Everything else is under "All stats".
    const key = [
      ['Correct', R.correct + '/' + R.total + ' (' + pct + '%)'],
      ['Average answer', avg == null ? '—' : avg.toFixed(2) + ' s'],
      ['Best streak', String(R.best)],
      ['Difficulty', scored ? sc.difficulty.toFixed(2) + '×' : '—']
    ];
    const acct = AT.account && AT.account.state && AT.account.state.user;
    const who = acct && acct.username ? '@' + acct.username : '';
    const when = new Date().toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
    return {
      title, score: scored ? sc.score : null, grade, rows, key, who, when, setup: setupLine(cfg), strongest, weakest, mode: R.mode, note,
      difficulty: scored ? sc.difficulty : null, bitsPerMin: scored ? sc.bitsPerMin : null, hardOn: scored ? sc.hardOn : null, hardOf: scored ? sc.hardOf : null
    };
  }

  // Letter grade from accuracy for a fixed-length quiz.
  const GRADES = [[97, 'A+'], [93, 'A'], [90, 'A-'], [87, 'B+'], [83, 'B'], [80, 'B-'], [77, 'C+'], [73, 'C'], [70, 'C-'], [60, 'D'], [0, 'F']];
  const gradeOf = (pct) => GRADES.find(([min]) => pct >= min)[1];

  const median = (xs) => {
    if (!xs.length) return null;
    const s = xs.slice().sort((a, b) => a - b);
    const m = Math.floor(s.length / 2);
    return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
  };

  function cardText(c) {
    return 'MEH · ' + c.title + '\n' +
      (c.score != null ? 'Sonuscore: ' + c.score.toFixed(1) + ' / 1000' : c.grade ? 'Grade: ' + c.grade : 'Not ranked') + '\n' +
      c.rows.map(([k, v]) => k + ': ' + v).join('\n') + '\n' +
      'Strongest: ' + (c.strongest.join('; ') || '—') + '\n' +
      'Work on: ' + (c.weakest.join('; ') || 'no misses') + '\n' +
      (c.note ? c.note + '\n' : '') +
      SCORING;
  }

  function cardHTML() {
    const c = E.card;
    if (!c) return '';
    const label = c.score != null ? 'Sonuscore' : c.grade ? 'Grade' : 'Not ranked';
    const big = c.score != null ? c.score.toFixed(1) : (c.grade || '—');
    return `<div class="aero-card" data-role="card">
      <div class="aero-title">MEH · ear training${c.who ? ' · ' + esc(c.who) : ''}${c.when ? ' · ' + esc(c.when) : ''}</div>
      <h3>${esc(c.title)}</h3>
      <div class="aero-score"><span>${label}</span><b>${big}</b>${c.grade && c.score != null ? `<small>Grade ${c.grade}</small>` : ''}</div>
      ${c.score != null ? `<div class="gain-bar"><span class="gain-n"><b>+${c.brots || 0}</b><span class="sym-ico ico ico-brots" role="img" aria-label="Brots"></span></span><span class="gain-n"><b>+${c.xp || 0}</b><span class="sym-ico ico ico-xp" role="img" aria-label="XP"></span></span></div>` : ''}
      ${c.key ? `<div class="aero-key">${c.key.map(([k, v]) => `<div><b>${esc(v)}</b><span>${esc(k)}</span></div>`).join('')}</div>` : ''}
      <div class="aero-items"><div><h4>Strongest</h4>${listHTML(c.strongest)}</div><div><h4>Work on</h4>${listHTML(c.weakest, 'No misses this run')}</div></div>
      ${c.setup ? `<p class="aero-setup">${esc(c.setup)}</p>` : ''}
      ${c.note ? `<p class="aero-setup">${esc(c.note)}</p>` : ''}
      <details class="aero-more"><summary>All stats</summary>
        <div class="aero-rows">${c.rows.map(([k, v]) => `<div><span>${esc(k)}</span><b>${esc(v)}</b></div>`).join('')}</div>
      </details>
      <div class="row tight">
        <button class="btn sm go" data-act="copy">Copy result</button>
        <button class="btn sm" data-act="dismiss">Dismiss</button>
      </div>
    </div>`;
  }

  // Keyboard mode: one chip per item in the category, showing its key. Click one, then press a key.
  function keymapHTML() {
    const items = universe(E.cat);
    const waiting = E.listen && E.listen.cat === E.cat ? items.find((x) => x.id === E.listen.id) : null;
    const hint = waiting
      ? `<p class="muted">Press a key for <b>${esc(waiting.label)}</b>. Esc cancels.</p>`
      : '<p class="muted">Click an answer, then press its key.</p>';
    const chips = items.map((x) => {
      const on = waiting && waiting.id === x.id;
      return `<button class="chip${on ? ' on' : ''}" data-act="bind" data-id="${x.id}"><kbd>${keyLabel(keyFor(x.id))}</kbd> ${esc(x.label)}</button>`;
    }).join('');
    return `<div class="ear-keymap-head"><b>Keys</b></div>${hint}<div class="chips notes ear-keys">${chips}</div>`;
  }

  function promptText() {
    const q = E.q;
    if (q && q.pin) {
      if (q.pin.kind === 'intervals') return `<span class="pin-note">${noteName(q.pin.first)}${q.pin.down ? '<small>going down</small>' : ''}</span>`;
      return `<span class="pin-note">${spellDeg(q.pin.key, 0)}<small>major key</small></span>`;
    }
    const names = { intervals: 'Name the interval', chords: 'Name the chord', scales: 'Name the scale', pitch: 'Name the note', tuning: 'Is the second note flat, tuned or sharp?' };
    const how = E.cat === 'intervals' && E.melodic ? ' (played one after another)' : E.cat === 'intervals' ? ' (played together)' : '';
    return names[E.cat] + how;
  }

  function poolHTML() {
    if (E.cat === 'tuning') {
      return '<div class="seg ear-cents">' + CENT_OPTS.map(([v, l]) => `<button class="${v === E.cents ? 'on' : ''}" data-act="cents" data-v="${v}">${l}</button>`).join('') + '</div>'
        + '<p class="muted">Fewer cents: harder, more points.</p>'
        + '<div class="pair-chips">' + [2, 3, 4, 5, 6].map((o) => `<button class="chip${E.tuneOctaves.has(o) ? ' on' : ''}" data-act="tuneOctave" data-id="${o}">Octave ${o} (C${o} to B${o})</button>`).join('') + '</div>'
        + '<p class="muted">Octave 2 counts as hard.</p>';
    }
    if (E.cat === 'pitch') {
      const names = E.flats ? T.FLAT : T.SHARP;
      return '<div class="pair-chips">' + [2, 3, 4, 5, 6].map((o) => `<button class="chip${E.octaves.has(o) ? ' on' : ''}" data-act="octave" data-id="${o}">Octave ${o} (C${o} to B${o})</button>`).join('') + '</div>'
        + ''
        + '<div class="note-chips">' + AT.sonu.lists.NOTES.map((n) => `<button class="chip${E.notes.has(n) ? ' on' : ''}${[1, 3, 6, 8, 10].includes(n) ? ' black' : ''}" data-act="pitchNote" data-id="${n}">${names[n]}</button>`).join('') + '</div>'
        + `<p class="muted">Fewer notes, lower score.</p>`;
    }
    const rows = (list, chip) => list.map((row) => (
      `<div class="pair-chips${row.length === 1 ? ' single' : ''}">${row.map(chip).join('')}</div>`
    )).join('');
    if (E.cat === 'intervals') {
      const extOn = EXT_SEMIS.some((s) => E.pools.intervals.has(s));
      const chip = (s) => {
        const e = INT_BY[s];
        return `<button class="chip${E.pools.intervals.has(s) ? ' on' : ''}${s > 12 ? ' ext' : ''}" data-act="pool" data-id="${s}" title="${esc(e.name)}">${e.short}</button>`;
      };
      return `<button class="chip ext-toggle${extOn ? ' on' : ''}" data-act="extend">${extOn ? 'Remove' : 'Add'} 9ths and up</button>` + BASE_INTS.concat(EXT_INTS).map((e) => chip(e.semi)).join('');
    }
    if (E.cat === 'chords' && pinNow()) {
      const L = AT.sonu.lists;
      const seg = (act, items, cur) => '<div class="seg">' + items.map(([v, l]) => `<button class="${v === cur ? 'on' : ''}" data-act="${act}" data-v="${v}">${l}</button>`).join('') + '</div>';
      return ('<div class="note-chips deg-chips">' + L.DEGS.map((g) => `<button class="chip${E.degs.has(g) ? ' on' : ''}" data-act="deg" data-id="${g}" title="${esc(T.CHORDS.find((c) => c.id === L.DEG_CHORD[g]).name)}">${L.DEG_NAME[g]}</button>`).join('') + '</div>')
        + '<div class="pin-opts">'
        + `<div class="row tight"><span class="muted">Answers</span>${seg('pinWide', [['0', 'Chords in the key'], ['1', 'All 12 roots (very hard)']], E.pinWide ? '1' : '0')}</div>`
        + (E.pinWide ? '' : `<div class="row tight"><span class="muted">Show chords as</span>${seg('pinNames', [['0', 'Numerals (I, IV, V)'], ['1', 'Chord names (×1.1)']], E.pinNames ? '1' : '0')}</div>`)
        + '</div>';
    }
    if (E.cat === 'chords') {
      const chip = (id) => {
        const c = T.CHORDS.find((x) => x.id === id);
        return `<button class="chip${E.pools.chords.has(id) ? ' on' : ''}" data-act="pool" data-id="${id}">${esc(c.name)}</button>`;
      };
      return T.CHORDS.map((c) => chip(c.id)).join('');
    }
    return T.SCALES.map((s) => `<button class="chip${E.pools.scales.has(s.id) ? ' on' : ''}" data-act="pool" data-id="${s.id}">${esc(s.name)}</button>`).join('');
  }

  function render(el) {
    const q1 = (sel) => el.querySelector(sel);
    // Which screen: the skill picker, Ear Training, or Audiation (its own window in this room). A challenge run is
    // always on the Ear Training screen, and the Challenge room has no picker.
    const grid = el.closest('.room-grid');
    const inMatchRoom = !!(grid && grid.classList.contains('room-grid-match'));
    if (inMatchRoom || (E.run && E.run.match)) E.screen = 'play';
    const view = E.screen;
    if (grid && !inMatchRoom) grid.dataset.earview = view;
    const vis = (role, on) => { const n = q1(`[data-role="${role}"]`); if (n) n.hidden = !on; };
    vis('pick', view === 'pick');
    vis('head', view !== 'pick');
    vis('play', view === 'play');
    const skills = q1('[data-role="skills"]');
    if (skills) skills.innerHTML = SKILLS.map(([id, label, ico]) => `<button class="skill-tile" data-act="skill" data-id="${id}"><span class="ico ico-${ico}" aria-hidden="true"></span><b>${label}</b></button>`).join('');
    const sk = SKILLS.find((x) => x[0] === (view === 'aud' ? 'aud' : E.cat)) || SKILLS[0];
    const nameBox = q1('[data-role="skillName"]');
    if (nameBox) nameBox.innerHTML = `<b>${sk[1]}</b>`;
    const back = q1('[data-act="skills"]'); if (back) back.hidden = inMatchRoom || !!(E.run && E.run.match);
    const gearBtn = q1('[data-role="gearBtn"]');
    // Stats and settings: two buttons together at the bottom. Each opens its panel just under Start. Out of the way during a run.
    const running = !!E.run;
    if (gearBtn) { gearBtn.classList.toggle('on', E.gear); gearBtn.setAttribute('aria-expanded', String(E.gear)); }
    const statsBtn = q1('[data-role="statsBtn"]');
    if (statsBtn) { statsBtn.classList.toggle('on', !!E.statsOpen); statsBtn.setAttribute('aria-expanded', String(!!E.statsOpen)); }
    vis('tools', view === 'play' && !running && !inMatchRoom);
    vis('setpanel', view === 'play' && E.gear && !running);
    vis('statpanel', view === 'play' && !!E.statsOpen && !running && !inMatchRoom);
    const game = q1('[data-role="game"]');
    if (game) {
      game.hidden = !PIN_KINDS.includes(E.cat) || running;
      game.innerHTML = [['name', 'Label', 'label'], ['pin', 'Pinpoint', 'pinpoint']].map(([id, l, ico]) => `<button class="${(id === 'pin') === pinNow() ? 'on' : ''}" data-act="game" data-id="${id}">${ico ? `<span class="ico ico-${ico}" aria-hidden="true"></span>` : ''}${l}</button>`).join('');
    }
    vis('replayBtn', !!E.run);
    vis('skipBtn', !!E.run);
    const modes = q1('[data-role="modes"]');
    if (modes) modes.hidden = running;
    if (modes) modes.innerHTML = MODES.map(([id, label]) => `<button class="${id === E.mode ? 'on' : ''}" data-act="mode" data-id="${id}">${label}</button>`).join('');
    const len = q1('[data-role="lengthRow"]');
    if (len) {
      len.style.display = E.mode === 'speed' && !running ? '' : 'none';
      len.querySelector('.seg').innerHTML = LENGTHS.map((s) => `<button class="${s === E.len ? 'on' : ''}" data-act="len" data-v="${s}">${s} s</button>`).join('');
    }
    const cnt = q1('[data-role="countRow"]');
    if (cnt) {
      cnt.style.display = E.mode === 'quiz' && !running ? '' : 'none';
      cnt.querySelector('.seg').innerHTML = COUNTS.map((n) => `<button class="${n === E.count ? 'on' : ''}" data-act="count" data-v="${n}" aria-label="${n} questions">${n}<span class="ear-qs-m"> Qs</span></button>`).join('');
    }
    const setSeg = (role, items, cur, act) => {
      const box = q1(`[data-role="${role}"]`);
      if (box) box.innerHTML = items.map(([v, label]) => `<button class="${+v === cur ? 'on' : ''}" data-act="${act}" data-v="${v}">${label}</button>`).join('');
    };
    setSeg('tune', [[1, 'Just'], [0, 'Equal']], E.just ? 1 : 0, 'just');
    setSeg('gap', GAPS, E.gap, 'gap');
    setSeg('next', NEXTS, E.next, 'next');
    const instr = q1('[data-role="instr"]');
    if (instr) instr.innerHTML = AT.instrSeg(GROUP);
    const mel = q1('[data-role="melodic"]'); if (mel) mel.checked = E.melodic;
    const arp = q1('[data-role="arp"]'); if (arp) arp.checked = E.arp;
    const show = (role, on) => { const r = q1(`[data-role="${role}"]`); if (r) r.style.display = on ? '' : 'none'; };
    show('gapRow', (E.cat === 'intervals' && E.melodic) || (E.cat === 'chords' && E.arp) || E.cat === 'scales' || E.cat === 'tuning');
    // Settings that do nothing for this kind are hidden (just tuning, one after another, arpeggios).
    show('tuneRow', !octavePool(E.cat));
    show('melodicRow', E.cat === 'intervals');
    show('arpRow', E.cat === 'chords');
    // Chord inversions: pick which ones can come up. The third inversion only exists for seventh chords.
    const invsBox = q1('[data-role="invs"]');
    if (invsBox && E.cat === 'chords') {
      const pool = [...E.pools.chords];
      const has7 = pool.some((c) => AT.sonu.lists.SEVENTHS.includes(c));
      invsBox.innerHTML = INV_NAMES.map((n, i) => `<button class="chip${E.invs.has(i) ? ' on' : ''}" data-act="invs" data-v="${i}"${i === 3 && !has7 ? ' disabled title="Sevenths only"' : ''}>${n}</button>`).join('');
      const v = [...E.invs].sort((a, b) => a - b);
      const f = AT.sonu.chordInvFactor({ cat: 'chords', pool: AT.sonu.canonPool('chords', pool) || [], invs: v.length === 1 && v[0] === 0 ? null : v });
      q1('[data-role="invsHint"]').textContent = f > 1.0001 ? `×${f.toFixed(2)} difficulty` : 'Root position only';
    }
    const km = q1('[data-role="keymode"]'); if (km) km.checked = E.keymode;
    // Inverted: intervals and scales are played downward.
    const inv = q1('[data-role="inv"]');
    show('invRow', INV_KINDS.includes(E.cat));
    if (inv && INV_KINDS.includes(E.cat)) {
      inv.checked = E.inv;
      q1('[data-role="invText"]').textContent = E.cat === 'intervals' ? 'Play downward' : 'Play from the top note down';
      q1('[data-role="invHint"]').textContent = `×${AT.sonu.limits.INVERTED[E.cat]} difficulty`;
    }
    // Root: random each question, or locked to one note. Perfect pitch has no root.
    const rootRow = q1('[data-role="rootRow"]');
    if (rootRow) {
      rootRow.style.display = E.cat === 'pitch' ? 'none' : '';
      q1('[data-role="rootMode"]').innerHTML = [['random', 'Random'], ['locked', 'Locked']].map(([v, l]) => `<button class="${(E.root == null ? 'random' : 'locked') === v ? 'on' : ''}" data-act="rootMode" data-v="${v}">${l}</button>`).join('');
      const notes = q1('[data-role="rootNote"]');
      notes.style.display = E.root == null ? 'none' : '';
      notes.innerHTML = E.root == null ? '' : (E.flats ? T.FLAT : T.SHARP).map((n, i) => `<button class="${i === E.root ? 'on' : ''}" data-act="rootNote" data-v="${i}">${n}</button>`).join('');
    }
    show('namesRow', E.cat === 'pitch' || pinNow());
    show('keyRow', !pinNow());   // Pinpoint answers with a piano layout on the keys (A W S E D ... J)
    show('invsRow', E.cat === 'chords' && !pinNow());
    const rootLab = q1('[data-role="rootLab"]'); if (rootLab) rootLab.textContent = pinNow() && E.cat === 'chords' ? 'Key' : 'Root';
    const names = q1('[data-role="names"]');
    if (names) {
      names.innerHTML = [[0, 'Sharps ♯'], [1, 'Flats ♭']].map(([v, l]) => `<button class="${(E.flats ? 1 : 0) === v ? 'on' : ''}" data-act="names" data-v="${v}" aria-pressed="${(E.flats ? 1 : 0) === v}">${l}</button>`).join('');
    }
    const keymap = q1('[data-role="keymap"]');
    if (keymap) {
      keymap.style.display = E.keymode ? '' : 'none';
      if (E.keymode) keymap.innerHTML = keymapHTML();
    }
    const pool = q1('[data-role="pool"]'); if (pool) pool.innerHTML = poolHTML();
    const count = q1('[data-role="poolCount"]'); if (count) count.textContent = poolCount();
    const sum = q1('[data-role="poolSum"]'); if (sum) sum.textContent = '· ' + poolCount();
    const start = q1('[data-role="startBtn"]');
    if (start) { start.textContent = E.run ? 'Stop' : 'Start'; start.disabled = !!(E.run && E.run.match); start.classList.toggle('go', !E.run); start.classList.toggle('warn', !!E.run); }
    const banner = q1('[data-role="matchBanner"]');
    if (banner) { banner.style.display = E.run && E.run.match ? '' : 'none'; banner.textContent = E.run && E.run.match ? E.run.match.label : ''; }
    const stats = q1('[data-role="stats"]'); if (stats) stats.innerHTML = statsHTML();
    const timer = q1('[data-role="timer"]'); if (timer) timer.textContent = timerText();
    const card = q1('[data-role="result"]'); if (card) card.innerHTML = cardHTML();

    const prompt = q1('[data-role="prompt"]');
    const options = q1('[data-role="options"]');
    const feedback = q1('[data-role="feedback"]');
    if (!E.run || !E.q) {
      if (prompt) prompt.innerHTML = E.card ? 'Run finished. Results below.' : '';
      if (options) options.innerHTML = '';
      if (feedback) { feedback.className = 'ear-feedback'; feedback.textContent = ''; }
      return;
    }
    const q = E.q;
    if (prompt) prompt.innerHTML = promptText();
    if (options) {
      const btn = (o, i) => {
        let cls = 'opt' + (q.pinNotes && [1, 3, 6, 8, 10].includes(o.id) ? ' blk' : '');
        if (q.answered) {
          if (o.id === q.answer) cls += ' right';
          if (o.id === q.picked && !q.ok) cls += ' wrong';
        } else if (E.carry && performance.now() < E.carry.until) {
          if (o.id === E.carry.right) cls += ' right carry';
          if (o.id === E.carry.wrong) cls += ' wrong carry';
        }
        const key = q.pinNotes
          ? `<kbd>${PIANO_KEYS[o.id].toUpperCase()}</kbd>`
          : E.keymode
          ? `<kbd>${keyLabel(keyFor(o.id))}</kbd>`
          : (q.options.length <= 9 ? `<kbd>${i + 1}</kbd>` : '');
        return `<button class="${cls}" data-act="answer" data-idx="${i}">${key}${esc(labelOf(o))}</button>`;
      };
      // Intervals and chords sit in the competitive pair order, two to a row. Everything else is a plain grid.
      const rowsFor = q.pin ? null : E.cat === 'intervals' ? INT_ROWS : E.cat === 'chords' ? CHORD_ROWS : null;
      options.classList.toggle('pin', !!q.pinNotes);
      options.classList.toggle('degs', !!q.pin && !q.pinNotes);
      // Buttons stay big unless the pool reaches above the octave, then they shrink to fit the phone.
      options.classList.toggle('compact', E.cat === 'intervals' && q.options.some((o) => o.id > 12));
      options.classList.toggle('pitch', E.cat === 'pitch' && !q.pin);   // the twelve notes sit 4 across and 3 down
      options.style.setProperty('--pcols', String(Math.min(4, q.options.length)));   // a smaller note pool: up to 4 across
      options.classList.toggle('tuning', E.cat === 'tuning');  // flat, tuned and sharp sit in one row
      if (rowsFor) {
        options.innerHTML = rowsFor.map((row) => {
          const items = row.map((id) => q.options.findIndex((o) => o.id === id)).filter((i) => i >= 0);
          if (!items.length) return '';
          return `<div class="opt-row${items.length === 1 ? ' single' : ''}">${items.map((i) => btn(q.options[i], i)).join('')}</div>`;
        }).join('');
      } else {
        options.innerHTML = q.options.map((o, i) => btn(o, i)).join('');
      }
    }
    if (feedback) {
      // The last result stays up until the next answer replaces it.
      const fb = q.answered ? feedbackFor(q) : E.lastFb;
      feedback.className = 'ear-feedback' + (fb ? ' ' + fb.cls : '');
      feedback.textContent = fb ? fb.text : '';
    }
  }

  function feedbackFor(q) {
    if (q.jumped) return { cls: 'bad', text: 'Too early. Wait until the question has finished.' };
    if (q.ok) return { cls: 'good', text: 'Correct · ' + q.secs.toFixed(2) + ' s' };
    const right = q.options.find((o) => o.id === q.answer);
    return { cls: 'bad', text: (q.picked == null ? 'Skipped. ' : 'Not quite. ') + 'It was ' + (right ? labelOf(right) : '') + '.' };
  }

  // Changing the category or mode ends the run like Stop does. A speedrun stopped early is not ranked.
  function changeCat(id) {
    if (E.run) endSession(true);
    E.cat = id; E.queued = null; E.card = null;
  }

  function bind(el) {
    el.addEventListener('click', (e) => {
      const b = e.target.closest('[data-act]');
      if (!b) return;
      const act = b.dataset.act;
      // A challenge run is locked: only answering, replaying, skipping and copying work until it ends.
      if (E.run && E.run.match && !['answer', 'replay', 'skip', 'copy', 'dismiss', 'names', 'gear'].includes(act)) return;
      if (act === 'names') { E.flats = b.dataset.v === '1'; AT.refresh(); return; }
      if (act === 'skill') {
        const id = b.dataset.id;
        if (id === 'aud') { if (E.run) endSession(true); E.screen = 'aud'; }
        else { if (id !== E.cat) changeCat(id); E.screen = 'play'; }
        E.gear = false;
      } else if (act === 'skills') { if (E.run) endSession(true); E.screen = 'pick'; E.gear = false; if (AT.halt) AT.halt('audiate'); }
      else if (act === 'game') { if (E.run) endSession(true); E.pin = b.dataset.id === 'pin'; E.queued = null; E.card = null; }
      else if (act === 'gear') { E.gear = !E.gear; if (E.gear) E.statsOpen = false; }
      else if (act === 'statsT') { E.statsOpen = !E.statsOpen; if (E.statsOpen) E.gear = false; }
      else if (act === 'pinWide') { if (E.run) endSession(true); E.pinWide = b.dataset.v === '1'; E.queued = null; }
      else if (act === 'pinNames') { if (E.run) endSession(true); E.pinNames = b.dataset.v === '1'; E.queued = null; }
      else if (act === 'deg') {
        const g = +b.dataset.id;
        if (E.degs.has(g)) { if (E.degs.size > 2) E.degs.delete(g); else AT.toast('Keep at least two degrees'); } else E.degs.add(g);
        E.queued = null;
      }
      else if (act === 'cat') changeCat(b.dataset.id);
      else if (act === 'mode') { if (E.run) endSession(true); E.mode = b.dataset.id; E.card = null; }
      else if (act === 'len') E.len = +b.dataset.v;
      else if (act === 'count') E.count = +b.dataset.v;
      else if (act === 'just') { E.just = b.dataset.v === '1'; E.queued = null; }
      else if (act === 'gap') E.gap = +b.dataset.v;
      else if (act === 'next') E.next = +b.dataset.v;
      else if (act === 'cents') { E.cents = +b.dataset.v; E.queued = null; }
      else if (act === 'rootMode') { E.root = b.dataset.v === 'locked' ? (E.root == null ? 0 : E.root) : null; E.queued = null; }
      else if (act === 'rootNote') { E.root = +b.dataset.v; E.queued = null; }
      else if (act === 'invs') {
        const v = +b.dataset.v;
        if (E.invs.has(v)) { if (E.invs.size > 1) E.invs.delete(v); } else E.invs.add(v);
        E.queued = null;
      }
      else if (act === 'tuneOctave') {
        const o = +b.dataset.id;
        if (E.tuneOctaves.has(o)) { if (E.tuneOctaves.size > 1) E.tuneOctaves.delete(o); else AT.toast('Keep at least one octave'); }
        else E.tuneOctaves.add(o);
        E.queued = null;
      }
      else if (act === 'pitchNote') {
        const n = +b.dataset.id;
        if (E.notes.has(n)) { if (E.notes.size > 2) E.notes.delete(n); else AT.toast('Keep at least two notes'); }
        else E.notes.add(n);
        E.queued = null;
      }
      else if (act === 'octave') {
        const o = +b.dataset.id;
        if (E.octaves.has(o)) { if (E.octaves.size > 1) E.octaves.delete(o); else AT.toast('Keep at least one octave'); }
        else E.octaves.add(o);
        E.queued = null;
      } else if (act === 'pool') {
        const set = E.pools[E.cat === 'pitch' ? 'intervals' : E.cat];
        const id = E.cat === 'intervals' ? +b.dataset.id : b.dataset.id;
        if (set.has(id)) set.delete(id); else set.add(id);
        E.queued = null;
      } else if (act === 'extend') {
        const on = EXT_SEMIS.some((s) => E.pools.intervals.has(s));
        EXT_SEMIS.forEach((s) => (on ? E.pools.intervals.delete(s) : E.pools.intervals.add(s)));
        E.queued = null;
      } else if (act === 'start') {
        if (E.run) endSession(true);
        else {
          startSession();
          // Bring the whole game into view, so nothing needs scrolling while you play.
          const win = el.closest('.win');
          if (E.run && win) requestAnimationFrame(() => win.scrollIntoView({ behavior: 'smooth', block: 'start' }));
        }
      } else if (act === 'answer') {
        answer(+b.dataset.idx);
      } else if (act === 'replay') {
        if (E.q) E.q.play();
      } else if (act === 'skip') {
        skip();
      } else if (act === 'copy') copyResult();
      else if (act === 'dismiss') E.card = null;
      else if (act === 'bind') {
        // Pitch and intervals use numbers for their ids; chords and scales use names.
        const raw = b.dataset.id;
        E.listen = { cat: E.cat, id: E.cat === 'intervals' || E.cat === 'pitch' ? +raw : raw };
      }
      // An answer or a skip redraws the buttons itself, so a second redraw is not needed.
      if (act !== 'answer' && act !== 'skip') AT.refresh();
    });
    el.addEventListener('change', (e) => {
      if (E.run && E.run.match) return;
      if (e.target.dataset.role === 'melodic') E.melodic = e.target.checked;
      if (e.target.dataset.role === 'arp') E.arp = e.target.checked;
      if (e.target.dataset.role === 'inv') E.inv = e.target.checked;
      if (e.target.dataset.role === 'keymode') { E.keymode = e.target.checked; E.listen = null; }
      E.queued = null;
      AT.refresh();
    });
  }

  function copyResult() {
    if (!E.card) return;
    const text = cardText(E.card);
    const done = () => AT.toast('Copied');
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(done, () => AT.toast('Select the card and copy it'));
    } else {
      AT.toast('Select the card and copy it');
    }
  }

  // Keys, while the ear room is on screen and no text field has focus.
  //   Keyboard mode: a bound key answers at once. Key repeat is ignored, so holding a key counts once.
  //   Otherwise: 1 to 9 answer, and R replays.
  function onKey(e) {
    if (!root || !document.body.contains(root)) return;
    if (/input|textarea|select/i.test(document.activeElement && document.activeElement.tagName)) return;
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (E.listen) {
      // Binding a key for an answer. Esc cancels.
      e.preventDefault();
      if (e.key !== 'Escape' && e.key.length === 1) bindKey(E.listen.id, e.key.toLowerCase());
      E.listen = null;
      AT.refresh();
      return;
    }
    if (!E.q || E.q.answered) return;
    if (E.q.pinNotes) {
      if (e.repeat || e.key.length !== 1) return;
      const pc = PIANO_KEYS.indexOf(e.key.toLowerCase());
      const idx = pc >= 0 ? E.q.options.findIndex((o) => o.id === pc) : -1;
      if (idx >= 0) { e.preventDefault(); answer(idx); }
      return;
    }
    if (E.keymode) {
      if (e.repeat || e.key.length !== 1) return;
      const k = e.key.toLowerCase();
      const idx = E.q.options.findIndex((o) => keyFor(o.id) === k);
      if (idx >= 0) { e.preventDefault(); answer(idx); return; }
    }
    if (E.keymode) return;
    const n = parseInt(e.key, 10);
    if (n >= 1 && n <= Math.min(9, E.q.options.length)) answer(n - 1);
  }

  /* ---------- settings in and out (saved with the account, and used by challenges) ---------- */
  function applyState(o) {
    E.cat = CATS.some((c) => c[0] === o.cat) ? o.cat : 'intervals';
    E.mode = MODES.some((m) => m[0] === o.mode) ? o.mode : 'quiz';
    E.len = LENGTHS.includes(+o.len) ? +o.len : 60;
    E.count = COUNTS.includes(+o.count) ? +o.count : 25;
    E.just = o.just === true;
    E.melodic = o.melodic !== false;
    E.arp = !!o.arp;
    E.gap = GAPS.some((g) => g[0] === +o.gap) ? +o.gap : 0.4;
    E.next = NEXTS.some((g) => g[0] === +o.next) ? +o.next : 0;
    AT.instr[GROUP] = o.instr === 'piano' || (o.instr === 'meow' && AT.soundUnlocked('meow')) ? o.instr : 'wave';
    const octs = (o.octaves || []).map(Number).filter((n) => n >= 2 && n <= 6);
    if (octs.length) E.octaves = new Set(octs);
    const notes = Array.isArray(o.notes) ? [...new Set(o.notes.map(Number).filter((n) => Number.isInteger(n) && n >= 0 && n <= 11))] : [];
    E.notes = new Set(notes.length >= 2 ? notes : AT.sonu.lists.NOTES);
    const tOcts = (o.tuneOctaves || []).map(Number).filter((n) => n >= 2 && n <= 6);
    if (tOcts.length) E.tuneOctaves = new Set(tOcts);
    if (CENT_OPTS.some(([v]) => v === +o.cents)) E.cents = +o.cents;
    E.root = Number.isInteger(o.root) && o.root >= 0 && o.root <= 11 ? o.root : null;
    E.pin = o.pin === true;
    E.pinWide = o.pinWide === true;
    E.pinNames = o.pinNames === true && !E.pinWide;
    const degs = Array.isArray(o.degs) ? [...new Set(o.degs.map(Number).filter((g) => Number.isInteger(g) && g >= 0 && g <= 6))] : [];
    E.degs = new Set(degs.length >= 2 ? degs : [0, 1, 2, 3, 4, 5, 6]);
    E.inv = o.inv === true;
    E.invs = new Set(Array.isArray(o.invs) && o.invs.length ? o.invs.filter((i) => [0, 1, 2, 3].includes(i)) : [0]);
    if (!E.invs.size) E.invs.add(0);
    const ints = (o.intervals || []).map(Number).filter((n) => INT_BY[n]);
    if (ints.length) E.pools.intervals = new Set(ints);
    const chords = (o.chords || []).filter((id) => T.CHORDS.some((c) => c.id === id));
    if (chords.length) E.pools.chords = new Set(chords);
    const scales = (o.scales || []).filter((id) => T.SCALES.some((s) => s.id === id));
    if (scales.length) E.pools.scales = new Set(scales);
  }

  function currentState() {
    return {
      cat: E.cat, mode: E.mode, len: E.len, count: E.count, just: E.just, melodic: E.melodic, arp: E.arp, gap: E.gap, next: E.next,
      instr: AT.instrOf(GROUP), keymode: E.keymode, flats: E.flats, binds: E.binds, octaves: Array.from(E.octaves), notes: [...E.notes],
      tuneOctaves: Array.from(E.tuneOctaves), cents: E.cents, root: E.root, inv: E.inv, invs: [...E.invs], pin: E.pin, pinWide: E.pinWide, pinNames: E.pinNames, degs: [...E.degs],
      intervals: Array.from(E.pools.intervals), chords: Array.from(E.pools.chords), scales: Array.from(E.pools.scales)
    };
  }

  // Challenge runs. The server sends the settings and the seed. The player's own settings are put back when the run ends.
  AT.earMatch = {
    // match: { cfg, seed, label, done(result) }. Called only when no run is on.
    start(match) {
      if (E.run) return false;
      E.matchSaved = currentState();
      applyState(Object.assign({}, E.matchSaved, {
        cat: match.cfg.cat, mode: 'speed', len: match.cfg.len, just: match.cfg.just, melodic: match.cfg.melodic, arp: match.cfg.arp,
        gap: match.cfg.gap, next: match.cfg.next, instr: match.cfg.instr,
        octaves: match.cfg.cat === 'pitch' ? match.cfg.octaves : Array.from(E.octaves),
        notes: match.cfg.cat === 'pitch' ? (match.cfg.notes || AT.sonu.lists.NOTES) : [...E.notes],
        tuneOctaves: match.cfg.cat === 'tuning' ? match.cfg.octaves : Array.from(E.tuneOctaves),
        cents: match.cfg.cat === 'tuning' ? match.cfg.cents : E.cents,
        root: match.cfg.root != null ? match.cfg.root : null,
        inv: match.cfg.inv === true,
        pin: match.cfg.pin === true,
        pinWide: match.cfg.pinWide === true,
        pinNames: match.cfg.pinNames === true,
        degs: Array.isArray(match.cfg.degs) ? match.cfg.degs : [...E.degs],
        invs: Array.isArray(match.cfg.invs) ? match.cfg.invs : [0],
        intervals: match.cfg.cat === 'intervals' ? match.cfg.pool : Array.from(E.pools.intervals),
        chords: match.cfg.cat === 'chords' ? match.cfg.pool : Array.from(E.pools.chords),
        scales: match.cfg.cat === 'scales' ? match.cfg.pool : Array.from(E.pools.scales)
      }));
      const saved = E.matchSaved;
      const done = match.done;
      startSession(Object.assign({}, match, {
        cfg: Object.assign({}, match.cfg, { mode: 'speed' }),   // a challenge is always a speedrun, so its time budget is armed
        done: (res) => { E.matchSaved = null; applyState(saved); AT.refresh(); done(res); }
      }));
      if (!E.run) { E.matchSaved = null; applyState(saved); return false; }
      AT.refresh();
      return true;
    },
    busy() { return !!(E.run && E.run.match); },
    // The settings a challenge uses for one kind, taken from the player's own ear settings. The server checks them.
    setup(cat) {
      return { cat, ...kindSettings(cat, { noPin: true }) };   // the challenge form picks Label or Pinpoint itself
    },
    // True while a practice run is on (a challenge can't start over it).
    practising() { return !!E.run && !E.run.match; },
    // Everything the challenge form offers, with the same names as the training settings.
    choices() {
      const items = {
        intervals: BASE_INTS.concat(EXT_INTS).map((e) => ({ id: e.semi, label: e.short, title: e.name, ext: e.semi > 12 })),
        chords: T.CHORDS.map((c) => ({ id: c.id, label: c.name })),
        scales: T.SCALES.map((x) => ({ id: x.id, label: x.name })),
        pitch: [2, 3, 4, 5, 6].map((o) => ({ id: o, label: 'Octave ' + o })),
        tuning: [2, 3, 4, 5, 6].map((o) => ({ id: o, label: 'Octave ' + o }))
      };
      return { cats: CATS.map(([id, label]) => [id, label]), lengths: LENGTHS.slice(), gaps: GAPS.slice(), nexts: NEXTS.slice(), cents: CENT_OPTS.slice(), notes: (E.flats ? T.FLAT : T.SHARP).slice(), items, baseInts: BASE_INTS.map((e) => e.semi) };
    }
  };

  AT.define({
    id: 'ear',
    title: 'Ear training',
    wide: true,
    mount(el) {
      root = el;
      if (!E.kbd) { document.addEventListener('keydown', onKey); E.kbd = true; }
      el.innerHTML = `
        <div class="ear-pick" data-role="pick">
          <div class="skill-grid" data-role="skills"></div>
        </div>
        <div class="ear-head" data-role="head">
          <button class="btn sm ear-back" data-act="skills" aria-label="Back to all skills"><span class="back-arrow" aria-hidden="true">‹</span><span class="ico ico-ear back-ico" aria-hidden="true"></span></button>
          <span class="ear-skill" data-role="skillName"></span>
          <span class="ear-headpad"></span>
        </div>
        <div class="ear-play" data-role="play">
          <div class="seg ear-game" data-role="game"></div>
          <div class="seg ear-modes" data-role="modes"></div>
          <div class="ear-lengthrow" data-role="lengthRow"><span class="muted ear-rowlabel">Length</span><div class="seg" aria-label="Length"></div></div>
          <div class="ear-lengthrow" data-role="countRow"><span class="muted ear-rowlabel">Questions</span><div class="seg" aria-label="Questions"></div></div>
          <div class="ear-keymap" data-role="keymap" style="display:none"></div>
          <div class="ear-match" data-role="matchBanner" style="display:none"></div>
          <div class="ear-body">
            <div class="ear-stage">
              <div class="ear-prompt" data-role="prompt"></div>
              <div class="ear-actions">
                <button class="btn go" data-act="start" data-role="startBtn">Start</button>
                <button class="btn sm" data-act="replay" data-role="replayBtn" aria-label="Play again" title="Play again">↻</button>
                <button class="btn sm" data-act="skip" data-role="skipBtn">Skip</button>
                <span class="muted" data-role="timer"></span>
              </div>
              <div class="ear-options" data-role="options"></div>
              <div class="ear-feedback" data-role="feedback"></div>
            </div>
            <div data-role="result">${cardHTML()}</div>
          </div>
          <div class="ear-tools" data-role="tools">
            <button class="chip-btn ear-tool" data-act="statsT" data-role="statsBtn" aria-label="Stats" aria-expanded="false" title="Stats"><span class="ico ico-stats" aria-hidden="true"></span></button>
            <button class="chip-btn ear-tool" data-act="gear" data-role="gearBtn" aria-label="Settings" aria-expanded="false" title="Settings"><span class="ico ico-settings" aria-hidden="true"></span></button>
          </div>
          <div class="ear-setpanel" data-role="setpanel" hidden>
            <h4 class="ear-group">Pool · <span data-role="poolCount"></span></h4>
            <div class="chips ear-pool" data-role="pool"></div>
            <h4 class="ear-group">Sound</h4>
            <div class="ear-set"><span class="ear-lab">Sound</span><span data-role="instr"></span></div>
            <div class="ear-set" data-role="tuneRow"><span class="ear-lab">Tuning</span><div class="seg" data-role="tune"></div></div>
            <h4 class="ear-group">How it plays</h4>
            <div class="ear-set" data-role="melodicRow"><span class="ear-lab">Notes</span><label class="chk"><input type="checkbox" data-role="melodic" ${E.melodic ? 'checked' : ''}> One after another</label></div>
            <div class="ear-set" data-role="arpRow"><span class="ear-lab">Chords</span><label class="chk"><input type="checkbox" data-role="arp" ${E.arp ? 'checked' : ''}> Arpeggiate</label></div>
            <div class="ear-set" data-role="gapRow"><span class="ear-lab">Gap</span><div class="seg" data-role="gap"></div></div>
            <div class="ear-set" data-role="invRow"><span class="ear-lab">Direction</span><label class="chk"><input type="checkbox" data-role="inv" ${E.inv ? 'checked' : ''}> <span data-role="invText"></span></label><small class="muted ear-hint" data-role="invHint"></small></div>
            <div class="ear-set" data-role="invsRow"><span class="ear-lab">Inversions</span><div class="chips" data-role="invs"></div><small class="muted ear-hint" data-role="invsHint"></small></div>
            <div class="ear-set ear-rootrow" data-role="rootRow"><span class="ear-lab" data-role="rootLab">Root</span><div class="seg" data-role="rootMode"></div><div class="seg ear-rootnotes" data-role="rootNote"></div><small class="muted ear-hint">Locked: half the difficulty.</small></div>
            <div class="ear-set" data-role="namesRow"><span class="ear-lab">Note names</span><div class="seg ear-names" data-role="names"></div></div>
            <h4 class="ear-group">Flow</h4>
            <div class="ear-set"><span class="ear-lab">Next question</span><div class="seg" data-role="next"></div></div>
            <div class="ear-set" data-role="keyRow"><span class="ear-lab">Keyboard</span><label class="chk"><input type="checkbox" data-role="keymode" ${E.keymode ? 'checked' : ''}> Answer with keys</label></div>
            <details class="ear-sub aero-explain"><summary>How the Sonuscore works</summary>
          <div class="aero-steps">
            <div class="aero-step"><b>Bits per answer</b><span>How much one correct answer tells you. More options is worth more. A guess is worth nothing.</span></div>
            <div class="aero-step"><b>Answers per minute</b><span>Only the time you spend answering counts. Playback and the gap between questions do not.</span></div>
            <div class="aero-step"><b>Difficulty</b><span>Harder settings raise it, from 1 up to 2.5 times. In Tuning, fewer cents multiply it further.</span></div>
          </div>
          <p class="formula">Sonuscore = 1000 × (1 − e^(−bits per minute × difficulty ÷ 220))</p>
          <p class="muted">Two-second perfect answers on the default setup score about 500, because Instant next question counts as a hard setting. Skips, timeouts and answers before a question has finished count as misses. A speedrun has to use its whole time: stopping early is not ranked. Quizzes and streaks are scored by how long they took (at least 30 s). A quiz has to be finished. Stopping a streak counts as a miss at the average answer time. Endless runs show stats only. Interval difficulty counts the ninths, notes together or 0.15 s apart, just tuning and instant next question. Chords count sevenths and diminished or augmented chords, block chords, just tuning and instant next question. Scales count seven-note scales, notes 0.15 s apart, just tuning and instant next question. Perfect pitch counts octaves 2 and 6, and instant next question. Its note pool sets how much each answer is worth: with fewer notes a right answer carries less information (all 12 notes 3.58 bits, the 7 white keys 2.81, three notes 1.58), so a smaller pool scores lower for the same pace. Tuning counts octave 2, notes 0.8 s or more apart and instant next question, and its difficulty is also multiplied by how fine the cents are (40 cents 1×, 20 cents 1.39×, 10 cents 1.94×, 5 cents 2.71×), so its hardest setup scores the same as the hardest intervals. Locking the root halves the difficulty. The clock starts once the question can be answered: for scales and arpeggios, at the first note that tells the answer apart from the rest of the pool.</p>
        </details>
          </div>
          <div class="ear-statpanel" data-role="statpanel" hidden><div class="ear-stats" data-role="stats"></div></div>
        </div>`;
      bind(el);
      render(el);
    },
    update(el) { render(el); },
    serialize() {
      return E.matchSaved || currentState();
    },
    restore(o) {
      if (!o) return;
      AT.halt(GROUP);
      applyState(o);
      E.keymode = o.keymode === true;
      E.flats = o.flats === true;
      E.binds = {};
      if (o.binds && typeof o.binds === 'object') {
        Object.keys(o.binds).forEach((k) => { if (typeof o.binds[k] === 'string' && o.binds[k].length <= 1) E.binds[k] = o.binds[k]; });
      }
    },
    reset() {
      AT.halt(GROUP);
      E.cat = 'intervals'; E.mode = 'quiz'; E.len = 60; E.count = 25; E.just = false; E.melodic = true; E.arp = false; E.gap = 0.4; E.next = 0;
      E.octaves = new Set([3, 4, 5]); E.notes = new Set(AT.sonu.lists.NOTES);
      E.tuneOctaves = new Set([3, 4, 5]); E.cents = 20; E.root = null; E.inv = false; E.invs = new Set([0]);
      E.pin = false; E.pinWide = false; E.pinNames = false; E.degs = new Set([0, 1, 2, 3, 4, 5, 6]); E.screen = 'pick'; E.gear = false;
      E.pools.intervals = new Set(BASE_SEMIS);
      E.pools.chords = new Set(T.CHORDS.map((c) => c.id));
      E.pools.scales = new Set(DEFAULT_SCALES);
      E.card = null;
      AT.instr[GROUP] = 'wave';
      E.keymode = false; E.binds = {}; E.listen = null; E.matchSaved = null;
    }
  });
})();
