/* Section: Ear training. Intervals (up to an octave by default, 9ths and beyond on request),
   chords, scales and perfect pitch.
   Modes: Quiz (open), Speedrun (30, 60 or 120 seconds), Streak (ends on the first miss).
   Every finished run leaves an Sonuscore card you can copy. Nothing is saved anywhere. */
(function () {
  'use strict';
  const AT = window.AT;
  const T = AT.theory;
  const esc = AT.esc;
  const GROUP = 'ear';

  const CATS = [
    ['intervals', 'Intervals', 'interval'], ['chords', 'Chords', 'chord'],
    ['scales', 'Scales', 'scale'], ['pitch', 'Perfect pitch', 'perfect pitch']
  ];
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
    pools: {
      intervals: new Set(BASE_SEMIS),
      chords: new Set(T.CHORDS.map((c) => c.id)),
      scales: new Set(DEFAULT_SCALES)
    },
    run: null,     // { mode, len, startedAt, deadline, correct, total, streak, best, points, times[] }
    q: null,       // the question on screen
    queued: null,  // the next question, prepared ahead so there is no generation delay
    card: null,    // finished Sonuscore card
    kbd: false,    // the key listener is attached
    keymode: false,  // answer by pressing keys instead of clicking
    binds: {},       // 'intervals:7' -> 'k'. An empty string means the item has no key
    listen: null     // the item waiting for a key press to bind
  };
  // Default keys, in order down the pool. Any of them can be rebound in keyboard mode.
  const DEFAULT_KEYS = 'asdfghjklzxcvbnm';

  AT.group(GROUP).onHalt = () => { E.run = null; E.q = null; E.queued = null; };
  // Pop-ups wait until this is false (see sec-popup.js).
  AT.trainingCheck('ear', () => !!E.run);

  const ratioOf = (semi) => (E.just ? INT_BY[semi].n / INT_BY[semi].d : Math.pow(2, semi / 12));
  const catSing = () => (CATS.find((c) => c[0] === E.cat) || CATS[0])[2];
  const catLabel = () => (CATS.find((c) => c[0] === E.cat) || CATS[0])[1];
  const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);
  // Roots sit in C4 to B4, a comfortable register that stays near the piano sample's A4.
  const rootMidi = () => 60 + Math.floor(Math.random() * 12);

  // Every item the current category can ask about, in its natural order.
  function universe(cat) {
    if (cat === 'intervals') return BASE_INTS.concat(EXT_INTS).map((i) => ({ id: i.semi, label: i.name }));
    if (cat === 'chords') return T.CHORDS.map((c) => ({ id: c.id, label: c.name }));
    if (cat === 'scales') return T.SCALES.map((s) => ({ id: s.id, label: s.name }));
    if (cat === 'pitch') return T.SHARP.map((n, i) => ({ id: i, label: n }));
    return [];
  }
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

  /* ---------- question makers ---------- */
  // Wave notes are cut when the next one starts, and boosted, so they don't smear together.
  // Piano and guitar may overlap, as they ring out.
  // Piano and Meow are recorded notes that ring out, so they use the longer note lengths below.
  const isPiano = () => AT.effInstr(GROUP) !== 'wave';
  function vox(freq, t, dur, lvl = 0.16) {
    return AT.voice(GROUP, freq, t, dur, isPiano() ? lvl : lvl * 3.2);
  }

  // Returns the audio time the second note is scheduled for (melodic only), so the answer clock can start when it is heard.
  function playInterval(root, semi) {
    const t = AT.ensureAudio().currentTime + 0.05;
    const rootHz = AT.hzFromMidi(root);
    const topHz = rootHz * ratioOf(semi);
    if (E.melodic) {
      vox(rootHz, t, isPiano() ? 1.6 : E.gap, 0.16);
      vox(topHz, t + E.gap, isPiano() ? 1.6 : 1.2, 0.16);
      return t + E.gap;
    }
    vox(rootHz, t, 1.8, 0.14);
    vox(topHz, t, 1.8, 0.14);
    return null;
  }

  function playChord(root, chord) {
    const t = AT.ensureAudio().currentTime + 0.05;
    const freqs = T.chordHz(AT.hzFromMidi(root), chord, E.just);
    freqs.forEach((f, i) => {
      if (E.arp) {
        const last = i === freqs.length - 1;
        vox(f, t + i * E.gap, isPiano() || last ? 1.4 : E.gap, 0.14);
      } else {
        vox(f, t, 2.2, 0.12);
      }
    });
  }

  function playScale(root, sc) {
    const t = AT.ensureAudio().currentTime + 0.05;
    const offs = T.scaleOffsets(sc.steps);
    offs.forEach((o, i) => {
      const last = i === offs.length - 1;
      // Just scales use the same ratios as the intervals, measured from the root. Equal scales use semitones.
      const hz = E.just && INT_BY[o] ? AT.hzFromMidi(root) * INT_BY[o].n / INT_BY[o].d : AT.hzFromMidi(root + o);
      vox(hz, t + i * E.gap, isPiano() || last ? 1.0 : E.gap, 0.15);
    });
  }

  // How hard a question is. Harder kinds are worth more, so 30 and 60 second runs compare fairly.
  function weightOf(q) {
    if (E.cat === 'intervals') {
      let w = 1 + (q.answer > 12 ? 0.35 : 0) + (E.melodic ? 0 : 0.25) + (E.just ? 0.1 : 0);
      return w;
    }
    if (E.cat === 'chords') {
      const ch = T.CHORDS.find((c) => c.id === q.answer);
      const n = ch ? ch.ints.length : 3;
      return (n <= 3 ? 1.0 : n === 4 ? 1.3 : 1.5) + (E.arp ? 0 : 0.2);
    }
    if (E.cat === 'scales') {
      const sc = T.SCALES.find((x) => x.id === q.answer);
      return sc && sc.steps.length <= 6 ? 1.2 : 1.5;
    }
    return 1.0;
  }

  // Typical answer time per kind, in seconds. A quicker answer earns more of each point.
  const TAU = { intervals: 3.0, chords: 4.0, scales: 7.0, pitch: 2.5 };
  // Speed factor for one correct answer, from 0.5 to 1. Answers in 0.5 seconds or less keep all of it, then it falls gently.
  // At TAU 3 (intervals): 1.0 at 0.5 s, 0.9 at 1.7 s, 0.8 at 2.9 s, 0.5 from 6.5 s on.
  function speedFactor(secs, tau) { return Math.min(1, Math.max(0.5, 1 - (0.5 * Math.max(0, secs - 0.5)) / (2 * tau))); }

  function makeQuestion() {
    const q = makeRaw();
    if (q) q.weight = weightOf(q);
    return q;
  }

  function makeRaw() {
    if (E.cat === 'intervals') {
      const pool = Array.from(E.pools.intervals).sort((a, b) => a - b);
      if (pool.length < 2) { AT.toast('Pick at least two intervals'); return null; }
      const semi = pool[Math.floor(Math.random() * pool.length)];
      const root = rootMidi();
      return {
        answer: semi,
        options: pool.map((s) => ({ id: s, label: INT_BY[s].name, short: INT_BY[s].short })),
        play: () => playInterval(root, semi)
      };
    }
    if (E.cat === 'chords') {
      const pool = T.CHORDS.filter((c) => E.pools.chords.has(c.id));
      if (!pool.length) { AT.toast('Pick at least one chord'); return null; }
      const chord = pool[Math.floor(Math.random() * pool.length)];
      const root = rootMidi();
      return {
        answer: chord.id,
        options: pool.map((c) => ({ id: c.id, label: c.name })),
        play: () => playChord(root, chord)
      };
    }
    if (E.cat === 'scales') {
      const pool = T.SCALES.filter((s) => E.pools.scales.has(s.id));
      if (!pool.length) { AT.toast('Pick at least one scale'); return null; }
      const sc = pool[Math.floor(Math.random() * pool.length)];
      const root = rootMidi();
      return {
        answer: sc.id,
        options: pool.map((s) => ({ id: s.id, label: s.name })),
        play: () => playScale(root, sc)
      };
    }
    // Perfect pitch: one sustained note over two octaves, name the pitch class
    const octs = Array.from(E.octaves);
    const o = octs[Math.floor(Math.random() * octs.length)];
    const pc = Math.floor(Math.random() * 12);
    const midi = (o + 1) * 12 + pc;   // scientific octave: C4 = 60, so octave o starts at (o + 1) × 12
    return {
      answer: pc,
      options: T.SHARP.map((n, i) => ({ id: i, label: n })),
      play: () => AT.voice(GROUP, AT.hzFromMidi(midi), AT.ensureAudio().currentTime + 0.05, 2.0, 0.18)
    };
  }

  /* ---------- session ---------- */
  function startSession() {
    AT.halt(GROUP);
    AT.preload && AT.preload();   // the piano is ready before the first question
    E.card = null;
    E.run = {
      mode: E.mode, len: E.len, target: E.count, startedAt: performance.now(), deadline: performance.now() + E.len * 1000,
      correct: 0, total: 0, streak: 0, best: 0, points: 0, times: [], answers: [], items: {}, jumps: 0,
      cat: E.cat, hard: E.cat === 'intervals' ? hardSettingsOn() : 0
    };
    AT.every(GROUP, 200, tick);
    E.queued = makeQuestion();
    nextQuestion();
  }

  function nextQuestion() {
    if (!E.run) return;
    const q = E.queued || makeQuestion();
    E.queued = null;
    if (!q) { endSession(false); return; }
    E.q = Object.assign(q, { start: 0, answered: false, picked: null, ok: null });
    const played = E.q.play();
    // The answer clock starts when the second note is heard for melodic interval questions, so the first note and the gap are not counted.
    E.q.start = typeof played === 'number' ? AT.heardAt(played) : performance.now();
    E.queued = makeQuestion();   // prepared while the notes ring
    AT.refresh();
  }

  function answer(idx) {
    if (!E.run || !E.q || E.q.answered) return;
    const opt = E.q.options[idx];
    if (!opt) return;
    AT.silence(GROUP);   // cut the sound now so it can't overlap the next question
    const q = E.q, r = E.run;
    const secs = (performance.now() - q.start) / 1000;
    q.answered = true;
    q.picked = opt.id;
    // Answering before the second note has started counts as a miss.
    const jumped = E.melodic && E.cat === 'intervals' && !E.arp && performance.now() < q.start;
    q.jumped = jumped;
    q.ok = !jumped && opt.id === q.answer;
    if (jumped) r.jumps += 1;
    // Flash the chosen button green (or red for a miss), and the right answer green, for about a second.
    const flash = (i, cls) => { const el = document.querySelector('[data-act="answer"][data-idx="' + i + '"]'); if (!el) return; el.classList.remove('flash-good', 'flash-bad'); void el.offsetWidth; el.classList.add(cls); setTimeout(() => el.classList.remove(cls), 950); };
    flash(idx, q.ok ? 'flash-good' : 'flash-bad');
    if (!q.ok) { const ci = q.options.findIndex((o) => o.id === q.answer); if (ci >= 0) flash(ci, 'flash-good'); }
    q.secs = jumped ? 0 : secs;
    r.total++;
    if (!jumped) r.times.push(secs);
    // Quality: a correct answer earns its weight, scaled by its speed factor (see speedFactor).
    // A miss earns nothing here; accuracy is applied in the score instead.
    const speed = speedFactor(secs, TAU[E.cat]);
    const quality = q.ok ? q.weight * speed : 0;
    r.answers.push({ ok: q.ok, secs, w: q.weight, quality });
    // Per-item record for the strongest and weakest lists on the result card.
    const itemKey = String(q.answer);
    const itemLabel = (q.options.find((o) => o.id === q.answer) || {}).label || itemKey;
    const it = r.items[itemKey] || (r.items[itemKey] = { label: itemLabel, n: 0, ok: 0, t: 0 });
    it.n++;
    if (q.ok) it.ok++;
    if (!jumped) it.t += secs;
    if (q.ok) {
      r.correct++; r.streak++; r.best = Math.max(r.best, r.streak);
    } else {
      r.streak = 0;
    }
    r.points += quality;
    AT.refresh();
    const finished = r.mode === 'quiz' && r.total >= r.target;
    if (finished) { pauseRun(900); AT.later(GROUP, 900, () => endSession(true)); }
    else if (r.mode === 'streak' && !q.ok) { pauseRun(1300); AT.later(GROUP, 1300, () => endSession(true)); }
    else {
      const gap = q.ok ? E.next : Math.max(E.next, 1200);
      pauseRun(gap);
      AT.later(GROUP, gap, nextQuestion);
    }
  }

  // The gap between questions is not the player's time, so the run clock stops for it.
  function pauseRun(ms) {
    const r = E.run;
    if (!r) return;
    r.deadline += ms;
    r.pausedMs = (r.pausedMs || 0) + ms;
  }

  const avgTime = (r) => (r.times.length ? r.times.reduce((s, x) => s + x, 0) / r.times.length : null);

  function poolCount() {
    if (E.cat === 'intervals') return E.pools.intervals.size + ' intervals';
    if (E.cat === 'chords') return E.pools.chords.size + ' chords';
    if (E.cat === 'scales') return E.pools.scales.size + ' scales';
    if (E.cat === 'pitch') return E.octaves.size + ' octaves';
    return 'any octave';
  }

  function setupLine() {
    const tune = E.just ? 'Just' : 'Equal';
    const play = E.cat === 'pitch' ? 'one note' : E.melodic && E.cat === 'intervals' ? 'one after another, ' + E.gap + ' s apart' : E.arp && E.cat === 'chords' ? 'arpeggiated' : 'simultaneous';
    return tune + ' · ' + play + ' · ' + poolCount();
  }

  // Sonuscore, 0 to 1000. Three parts, multiplied together:
  //   ceiling  = how hard the setup is. Easy setups top out at 400. The hardest reach 1000.
  //   accuracy = correct ÷ total.
  //   speed    = how quick your correct answers were, from 35% (slow) to 100% (instant).
  //   score    = ceiling × accuracy × speed
  function scoreOf(r) {
    const acc = r.total ? r.correct / r.total : 0;
    const right = r.answers.filter((a) => a.ok);
    const speed = right.length ? right.reduce((sum, a) => sum + a.quality / a.w, 0) / right.length : 0;
    const meanW = r.answers.length ? r.answers.reduce((sum, a) => sum + a.w, 0) / r.answers.length : 1;
    // Interval runs: 400 base, plus 100 for each of six harder settings (see HARD_SETTINGS). Other kinds keep the weight-based ceiling.
    const ceiling = r.cat === 'intervals' ? 400 + 100 * (r.hard || 0) : Math.min(1000, 400 + (600 * Math.max(0, meanW - 1)) / 0.7);
    return { quality: r.points, acc, speed, ceiling, meanW, score: Math.round(ceiling * acc * speed * 10) / 10 };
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

  // Builds the Sonuscore card from a finished run.
  function buildCard(r) {
    const avg = avgTime(r);
    const fastest = r.times.length ? Math.min(...r.times) : null;
    const pct = r.total ? Math.round((r.correct / r.total) * 100) : 0;
    const scored = r.mode === 'speed' || r.mode === 'streak' || r.mode === 'quiz';
    const sc = scored ? scoreOf(r) : null;
    const grade = r.mode === 'quiz' ? gradeOf(r.total ? (r.correct / r.total) * 100 : 0) : null;
    const meanW = r.answers.length ? r.answers.reduce((s, a) => s + a.w, 0) / r.answers.length : 1;
    const title = r.mode === 'speed' ? r.len + ' second ' + catSing() + ' speedrun'
      : r.mode === 'streak' ? cap(catSing()) + ' streak'
      : r.mode === 'quiz' ? r.target + ' ' + catSing() + ' quiz'
      : 'Endless ' + catSing() + ' training';
    const rows = [
      ['Correct', r.correct + ' of ' + r.total + ' (' + pct + '%)'],
      ['Average answer', avg == null ? '—' : avg.toFixed(2) + ' s'],
      ['Median answer', median(r.times) == null ? '—' : median(r.times).toFixed(2) + ' s'],
      ['Fastest answer', fastest == null ? '—' : fastest.toFixed(2) + ' s'],
      ['Best streak', String(r.best)],
      ['Difficulty weight', meanW.toFixed(2) + '×'],
      ['Ceiling for this setup', sc ? Math.round(sc.ceiling) + ' max' : '—'],
      ['Accuracy', pct + '%'],
      ['Speed', sc ? Math.round(sc.speed * 100) + '%' : '—'],
      ['Setup', setupLine()]
    ];
    const items = Object.values(r.items).map((x) => ({ label: x.label, n: x.n, ok: x.ok, acc: x.ok / x.n, avg: x.t / x.n }));
    const fmt = (x) => `${x.label} · ${x.ok}/${x.n} · ${x.avg.toFixed(2)} s avg`;
    const strongest = items.slice().sort((a, b) => b.acc - a.acc || a.avg - b.avg).slice(0, 3).map(fmt);
    const missed = items.filter((x) => x.ok < x.n);
    const worstPool = missed.some((x) => x.n >= 2) ? missed.filter((x) => x.n >= 2) : missed;
    const weakest = worstPool.slice().sort((a, b) => a.acc - b.acc || b.avg - a.avg).slice(0, 3).map(fmt);
    return { title, score: sc ? sc.score : null, grade, rows, strongest, weakest, mode: r.mode };
  }

  function cardText(c) {
    return 'MEH · ' + c.title + '\n' +
      (c.grade ? 'Grade: ' + c.grade + '\n' : 'Sonuscore: ' + (c.score == null ? 'not ranked' : c.score.toFixed(1) + ' / 1000') + '\n') +
      c.rows.map(([k, v]) => k + ': ' + v).join('\n') + '\n' +
      'Strongest: ' + (c.strongest.join('; ') || '—') + '\n' +
      'Work on: ' + (c.weakest.join('; ') || 'no misses') + '\n' +
      SCORING;
  }

  // Ends the session. A card appears only when there was at least one answer.
  function endSession(show) {
    const r = E.run;
    E.card = r && show && r.total > 0 ? buildCard(r) : null;
    if (E.card && E.card.score != null && AT.addRun) { const got = AT.addRun(E.card.score); E.card.brots = got.brots; E.card.xp = got.xp; }
    if (E.card && AT.recordRun) {
      const okTimes = r.answers.filter((a) => a.ok).map((a) => a.secs);
      const avgCorrect = okTimes.length ? okTimes.reduce((x, y) => x + y, 0) / okTimes.length : null;
      // Bot check: 10 or more correct answers that all land within 0.05 s of each other.
      const flagged = okTimes.length >= 10 && Math.max(...okTimes) - Math.min(...okTimes) <= 0.05;
      AT.recordRun({
        answers: r.total, correct: r.correct, score: E.card.score, avgCorrect, easy: E.card.ceiling <= 400, flagged,
        jumps: r.jumps || 0, zeroQuiz: r.mode === 'quiz' && r.total > 0 && r.correct === 0, brots: E.card.brots || 0, best: r.best,
        maxed: r.mode === 'quiz' && r.target >= 100 && r.total > 0 && r.correct === r.total,
        perfect: r.mode === 'quiz' && r.total > 0 && r.correct === r.total, quiz: r.mode === 'quiz'
      });
      // Shown after AT.halt below, so it is not cancelled with the run.
      // Anonymous run record for the statistics in the privacy policy. Skipped if the player opted out.
      if (AT.trackEvent) AT.trackEvent('run', { mode: r.mode, cat: E.cat, len: r.len, count: r.target, score: E.card.score, correct: r.correct, total: r.total,
        hard: r.hard, ceiling: E.card.ceiling, accuracy: r.total ? r.correct / r.total : 0, avgSecs: avgCorrect, jumps: r.jumps || 0, flagged });
      if (flagged) setTimeout(showBotCheck, 700);
    }
    AT.halt(GROUP);
    AT.refresh();
  }

  function tick() {
    const r = E.run;
    if (!r) return;
    if (r.mode === 'speed' && performance.now() >= r.deadline) { endSession(true); return; }
    const el = root && root.querySelector('[data-role="timer"]');
    if (el) el.textContent = timerText();
  }

  function timerText() {
    const r = E.run;
    if (!r) return '';
    if (r.mode === 'speed') return Math.max(0, Math.ceil((r.deadline - performance.now()) / 1000)) + ' s left';
    if (r.mode === 'streak') return 'Streak ' + r.streak;
    if (r.mode === 'quiz') return r.total + ' / ' + r.target;
    return r.total + ' answered';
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

  const SCORING = 'Score = ceiling × accuracy × speed. Interval ceilings rise by 100 for each of six harder settings, so only all six reach 1000.';
  // The six harder interval settings. Each one adds 100 to the ceiling, so 1000 needs all six, and no single setting dominates.
  const HARD_SETTINGS = [
    ['Any ninth or above in the pool', () => [...E.pools.intervals].some((x) => x > 12)],
    ['Simultaneous notes', () => !E.melodic],
    ['Just tuning', () => E.just],
    ['Instant next question', () => E.next === 0],
    ['120 second run', () => E.len === 120],
    ['Every interval in the pool', () => Object.keys(INT_BY).every((k) => E.pools.intervals.has(+k))]
  ];
  function hardSettingsOn() { return HARD_SETTINGS.filter(([, on]) => on()).length; }
  // Quick check popup for runs whose answers were all almost exactly the same speed.
  function showBotCheck() {
    const wrap = document.createElement('div');
    wrap.className = 'bot-check';
    wrap.innerHTML = '<div class="bot-box" role="dialog" aria-modal="true" aria-label="Quick check">' +
      '<b>Quick check</b>' +
      '<p>Every correct answer in that run landed at almost exactly the same speed. Confirm you are a real person to keep the score and earn the Verified Human badge.</p>' +
      '<button class="btn go" type="button" data-role="human">I am a real person</button></div>';
    document.body.appendChild(wrap);
    wrap.querySelector('[data-role="human"]').addEventListener('click', () => { wrap.remove(); if (AT.passBotCheck) AT.passBotCheck(); });
  }

  const listHTML = (xs, empty = 'Not enough answers yet') => (xs.length
    ? '<ul>' + xs.map((x) => `<li>${esc(x)}</li>`).join('') + '</ul>'
    : `<p class="muted">${empty}</p>`);

  function cardHTML() {
    const c = E.card;
    if (!c) return '';
    return `<div class="aero-card" data-role="card">
      <div class="aero-title">MEH · ear training</div>
      <h3>${esc(c.title)}</h3>
      <div class="aero-score"><span>${c.score == null ? (c.grade ? 'Grade' : 'Not ranked') : 'Sonuscore'}</span><b>${c.score == null ? (c.grade || '—') : c.score.toFixed(1)}</b>${c.grade && c.score != null ? `<small>Grade ${c.grade}</small>` : ''}</div>
      ${c.score != null ? `<div class="gain-bar"><span class="gain-n"><b>+${c.brots || 0}</b><span class="sym-ico ico ico-brots" role="img" aria-label="Brots"></span></span><span class="gain-n"><b>+${c.xp || 0}</b><span class="sym-ico ico ico-xp" role="img" aria-label="XP"></span></span></div>` : ''}
      <div class="aero-rows">${c.rows.map(([k, v]) => `<div><span>${esc(k)}</span><b>${esc(v)}</b></div>`).join('')}</div>
      <div class="aero-items"><div><h4>Strongest</h4>${listHTML(c.strongest)}</div><div><h4>Work on</h4>${listHTML(c.weakest, 'No misses this run')}</div></div>
      <p class="aero-foot">${esc(SCORING)}</p>
      <div class="row tight">
        <button class="btn sm go" data-act="copy">Copy result</button>
        <button class="btn sm" data-act="dismiss">Dismiss</button>
      </div>
    </div>`;
  }

  function poolHTML() {
    if (E.cat === 'pitch') return '<div class="pair-chips">' + [2, 3, 4, 5, 6].map((o) => `<button class="chip${E.octaves.has(o) ? ' on' : ''}" data-act="octave" data-id="${o}">Octave ${o} (C${o} to B${o})</button>`).join('') + '</div><p class="muted">Each question plays one note from the octaves you pick.</p>';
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
    const cats = q1('[data-role="cats"]');
    if (cats) cats.innerHTML = CATS.map(([id, label]) => `<button class="chip${id === E.cat ? ' on' : ''}" data-act="cat" data-id="${id}">${label}</button>`).join('');
    const modes = q1('[data-role="modes"]');
    if (modes) modes.innerHTML = MODES.map(([id, label]) => `<button class="${id === E.mode ? 'on' : ''}" data-act="mode" data-id="${id}">${label}</button>`).join('');
    const len = q1('[data-role="lengthRow"]');
    if (len) {
      len.style.display = E.mode === 'speed' ? '' : 'none';
      len.querySelector('.seg').innerHTML = LENGTHS.map((s) => `<button class="${s === E.len ? 'on' : ''}" data-act="len" data-v="${s}">${s} s</button>`).join('');
    }
    const cnt = q1('[data-role="countRow"]');
    if (cnt) {
      cnt.style.display = E.mode === 'quiz' ? '' : 'none';
      cnt.querySelector('.seg').innerHTML = COUNTS.map((n) => `<button class="${n === E.count ? 'on' : ''}" data-act="count" data-v="${n}">${n}</button>`).join('');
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
    const gapRow = q1('[data-role="gapRow"]');
    if (gapRow) gapRow.style.display = (E.cat === 'intervals' && E.melodic) || (E.cat === 'chords' && E.arp) || E.cat === 'scales' ? '' : 'none';
    const km = q1('[data-role="keymode"]'); if (km) km.checked = E.keymode;
    const keymap = q1('[data-role="keymap"]');
    if (keymap) {
      keymap.style.display = E.keymode ? '' : 'none';
      if (E.keymode) keymap.innerHTML = keymapHTML();
    }
    const pool = q1('[data-role="pool"]'); if (pool) pool.innerHTML = poolHTML();
    const count = q1('[data-role="poolCount"]'); if (count) count.textContent = poolCount();
    const start = q1('[data-role="startBtn"]'); if (start) start.textContent = E.run ? 'Stop' : 'Start';
    const stats = q1('[data-role="stats"]'); if (stats) stats.innerHTML = statsHTML();
    const timer = q1('[data-role="timer"]'); if (timer) timer.textContent = timerText();
    const card = q1('[data-role="result"]'); if (card) card.innerHTML = cardHTML();

    const prompt = q1('[data-role="prompt"]');
    const options = q1('[data-role="options"]');
    const feedback = q1('[data-role="feedback"]');
    if (!E.run || !E.q) {
      if (prompt) prompt.innerHTML = E.card ? 'Run finished. Your Sonuscore is below.' : 'Pick a category and press <b>Start</b>.';
      if (options) options.innerHTML = '';
      if (feedback) { feedback.className = 'ear-feedback'; feedback.textContent = ''; }
      return;
    }
    const q = E.q;
    if (prompt) prompt.innerHTML = promptText();
    if (options) {
      const btn = (o, i) => {
        let cls = 'opt';
        if (q.answered) {
          if (o.id === q.answer) cls += ' right';
          if (o.id === q.picked && !q.ok) cls += ' wrong';
        }
        const key = E.keymode
          ? `<kbd>${keyLabel(keyFor(o.id))}</kbd>`
          : (q.options.length <= 9 ? `<kbd>${i + 1}</kbd>` : '');
        return `<button class="${cls}" data-act="answer" data-idx="${i}">${key}${esc(o.label)}</button>`;
      };
      // Intervals and chords sit in the competitive pair order, two to a row. Everything else is a plain grid.
      const rowsFor = E.cat === 'intervals' ? INT_ROWS : E.cat === 'chords' ? CHORD_ROWS : null;
      // Buttons stay big unless the pool reaches above the octave, then they shrink to fit the phone.
      options.classList.toggle('compact', E.cat === 'intervals' && q.options.some((o) => o.id > 12));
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
      if (!q.answered) { feedback.className = 'ear-feedback'; feedback.textContent = ''; }
      else if (q.jumped) { feedback.className = 'ear-feedback bad'; feedback.textContent = 'Too early. Wait for the second note.'; }
      else if (q.ok) { feedback.className = 'ear-feedback good'; feedback.textContent = 'Correct · ' + q.secs.toFixed(2) + ' s'; }
      else {
        const right = q.options.find((o) => o.id === q.answer);
        feedback.className = 'ear-feedback bad';
        feedback.textContent = 'Not quite. It was ' + (right ? right.label : '') + '.';
      }
    }
  }

  // Keyboard mode: one chip per item in the category, showing its key. Click one, then press a key.
  function keymapHTML() {
    const items = universe(E.cat);
    const waiting = E.listen && E.listen.cat === E.cat ? items.find((x) => x.id === E.listen.id) : null;
    const hint = waiting
      ? `<p class="muted">Press a key for <b>${esc(waiting.label)}</b>. Esc cancels.</p>`
      : '<p class="muted">Click an answer, then press the key you want for it. Two answers can\'t share a key.</p>';
    const chips = items.map((x) => {
      const on = waiting && waiting.id === x.id;
      return `<button class="chip${on ? ' on' : ''}" data-act="bind" data-id="${x.id}"><kbd>${keyLabel(keyFor(x.id))}</kbd> ${esc(x.label)}</button>`;
    }).join('');
    return `<div class="ear-keymap-head"><b>Keys</b></div>${hint}<div class="chips ear-keys">${chips}</div>`;
  }

  function promptText() {
    const names = { intervals: 'Name the interval', chords: 'Name the chord', scales: 'Name the scale', pitch: 'Name the note' };
    const how = E.cat === 'intervals' && E.melodic ? ' (played one after another)' : E.cat === 'intervals' ? ' (played together)' : '';
    return names[E.cat] + how;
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

  // Changing the category or mode ends the run like Start does, so its answers still count.
  function changeCat(id) {
    if (E.run) endSession(true);
    E.cat = id; E.queued = null; E.card = null;
  }

  function bind(el) {
    el.addEventListener('click', (e) => {
      const b = e.target.closest('[data-act]');
      if (!b) return;
      const act = b.dataset.act;
      if (act === 'cat') changeCat(b.dataset.id);
      else if (act === 'mode') { if (E.run) endSession(true); E.mode = b.dataset.id; E.card = null; }
      else if (act === 'len') E.len = +b.dataset.v;
      else if (act === 'count') E.count = +b.dataset.v;
      else if (act === 'just') { E.just = b.dataset.v === '1'; E.queued = null; }
      else if (act === 'gap') E.gap = +b.dataset.v;
      else if (act === 'next') E.next = +b.dataset.v;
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
        if (E.run) endSession(true); else startSession();
      } else if (act === 'answer') {
        answer(+b.dataset.idx);
      } else if (act === 'replay') {
        if (E.q) E.q.play();
      } else if (act === 'skip') {
        if (E.run && E.q && !E.q.answered) nextQuestion();
      } else if (act === 'copy') copyResult();
      else if (act === 'dismiss') E.card = null;
      else if (act === 'bind') {
        // Pitch and intervals use numbers for their ids; chords and scales use names.
        const raw = b.dataset.id;
        E.listen = { cat: E.cat, id: E.cat === 'intervals' || E.cat === 'pitch' ? +raw : raw };
      }
      AT.refresh();
    });
    el.addEventListener('change', (e) => {
      if (e.target.dataset.role === 'melodic') E.melodic = e.target.checked;
      if (e.target.dataset.role === 'arp') E.arp = e.target.checked;
      if (e.target.dataset.role === 'keymode') { E.keymode = e.target.checked; E.listen = null; }
      E.queued = null;
      AT.refresh();
    });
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

  AT.define({
    id: 'ear',
    title: 'Ear training',
    wide: true,
    mount(el) {
      root = el;
      if (!E.kbd) { document.addEventListener('keydown', onKey); E.kbd = true; }
      el.innerHTML = `
        <div class="ear-top">
          <div class="chips" data-role="cats"></div>
          <div class="seg" data-role="modes"></div>
        </div>
        <div class="ear-lengthrow" data-role="lengthRow"><span class="muted">Length</span><div class="seg"></div></div>
        <div class="ear-lengthrow" data-role="countRow"><span class="muted">Questions</span><div class="seg"></div></div>
        <details class="ear-box">
          <summary>Settings</summary>
          <div class="ear-settings">
            <div class="ear-set"><span class="muted">Tuning</span><div class="seg" data-role="tune"></div></div>
            <div class="ear-set"><label class="chk"><input type="checkbox" data-role="melodic" ${E.melodic ? 'checked' : ''}> One after another</label></div>
            <div class="ear-set"><label class="chk"><input type="checkbox" data-role="arp" ${E.arp ? 'checked' : ''}> Arpeggiate chords</label></div>
            <div class="ear-set" data-role="gapRow"><span class="muted">Gap between notes</span><div class="seg" data-role="gap"></div></div>
            <div class="ear-set"><span class="muted">Next question after</span><div class="seg" data-role="next"></div></div>
            <div class="ear-set"><span class="muted">Sound</span><span data-role="instr"></span></div>
            <div class="ear-set"><label class="chk"><input type="checkbox" data-role="keymode" ${E.keymode ? 'checked' : ''}> Keyboard mode (answer with keys, like a rhythm game)</label></div>
          </div>
        </details>
        <details class="ear-box">
          <summary>Pool · <span data-role="poolCount"></span></summary>
          <div class="chips ear-pool" data-role="pool"></div>
        </details>
        <div class="ear-keymap" data-role="keymap" style="display:none"></div>
        <div class="ear-body">
          <div class="ear-stage">
            <div class="ear-prompt" data-role="prompt"></div>
            <div class="ear-actions">
              <button class="btn go" data-act="start" data-role="startBtn">Start</button>
              <button class="btn warn" data-halt="${GROUP}">Halt</button>
              <button class="btn sm" data-act="replay" aria-label="Play again" title="Play again. Change the key in Settings.">↻</button>
              <button class="btn sm" data-act="skip">Skip</button>
              <span class="muted" data-role="timer"></span>
            </div>
            <div class="ear-options" data-role="options"></div>
            <div class="ear-feedback" data-role="feedback"></div>
          </div>
          <div class="ear-stats" data-role="stats"></div>
          <div data-role="result">${cardHTML()}</div>
        </div>
        <details class="ear-box aero-explain"><summary>How the Sonuscore works</summary>
          <div class="aero-steps">
            <div class="aero-step"><b>Ceiling</b><span>Harder setups can reach 1000. Easy ones top out at 400.</span></div>
            <div class="aero-step"><b>Accuracy</b><span>The share you got right.</span></div>
            <div class="aero-step"><b>Speed</b><span>Quick correct answers count fully. Slow ones count for less.</span></div>
          </div>
          <p class="formula">score = ceiling × accuracy × speed</p>
          <p class="muted">Interval ceiling is 400, plus 100 for each of six harder settings: any ninth or above, simultaneous notes, just tuning, instant next question, a 120 second run, and every interval in the pool. All six reach 1000. Chord and scale ceilings rise with their own harder setups. Quiz runs have no clock, so they show stats and no score.</p>
        </details>`;
      bind(el);
      render(el);
    },
    update(el) { render(el); },
    serialize() {
      return {
        cat: E.cat, mode: E.mode, len: E.len, count: E.count, just: E.just, melodic: E.melodic, arp: E.arp, gap: E.gap, next: E.next,
        instr: AT.instrOf(GROUP), keymode: E.keymode, binds: E.binds,
        intervals: Array.from(E.pools.intervals), chords: Array.from(E.pools.chords), scales: Array.from(E.pools.scales)
      };
    },
    restore(o) {
      if (!o) return;
      AT.halt(GROUP);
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
      E.keymode = o.keymode === true;
      E.binds = {};
      if (o.binds && typeof o.binds === 'object') {
        Object.keys(o.binds).forEach((k) => { if (typeof o.binds[k] === 'string' && o.binds[k].length <= 1) E.binds[k] = o.binds[k]; });
      }
      const ints = (o.intervals || []).map(Number).filter((n) => INT_BY[n]);
      if (ints.length) E.pools.intervals = new Set(ints);
      const chords = (o.chords || []).filter((id) => T.CHORDS.some((c) => c.id === id));
      if (chords.length) E.pools.chords = new Set(chords);
      const scales = (o.scales || []).filter((id) => T.SCALES.some((s) => s.id === id));
      if (scales.length) E.pools.scales = new Set(scales);
    },
    reset() {
      AT.halt(GROUP);
      E.cat = 'intervals'; E.mode = 'quiz'; E.len = 60; E.count = 25; E.just = false; E.melodic = true; E.arp = false; E.gap = 0.4; E.next = 0;
      E.pools.intervals = new Set(BASE_SEMIS);
      E.pools.chords = new Set(T.CHORDS.map((c) => c.id));
      E.pools.scales = new Set(DEFAULT_SCALES);
      E.card = null;
      AT.instr[GROUP] = 'wave';
      E.keymode = false; E.binds = {}; E.listen = null;
    }
  });
})();
