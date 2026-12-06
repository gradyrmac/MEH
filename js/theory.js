/* Tonewright theory: pure maths and names. No audio lives here. */
(function () {
  'use strict';
  const AT = (window.AT = window.AT || {});
  const T = (AT.theory = {});

  T.SHARP = ['C', 'C♯', 'D', 'D♯', 'E', 'F', 'F♯', 'G', 'G♯', 'A', 'A♯', 'B'];
  T.FLAT = ['C', 'D♭', 'D', 'E♭', 'E', 'F', 'G♭', 'G', 'A♭', 'A', 'B♭', 'B'];
  T.pc = (x) => ((x % 12) + 12) % 12;
  T.isBlack = (pc) => [1, 3, 6, 8, 10].includes(T.pc(pc));
  T.pcName = (pc, flats) => (flats ? T.FLAT : T.SHARP)[T.pc(pc)];

  T.cents = (ratio) => 1200 * Math.log2(ratio);
  T.hzFromMidi = (m, anchor) => (anchor || AT.config.anchor) * Math.pow(2, (m - 69) / 12);
  T.midiFromHz = (f, anchor) => 69 + 12 * Math.log2(f / (anchor || AT.config.anchor));
  T.midiOf = (pc, octave) => (octave + 1) * 12 + T.pc(pc);
  T.octaveOf = (midi) => Math.floor(midi / 12) - 1;
  T.label = (midi, flats) => T.pcName(midi, flats) + T.octaveOf(midi);
  T.edoHz = (anchor, steps, N) => anchor * Math.pow(2, steps / N);
  T.edoCents = (steps, N) => (1200 * steps) / N;

  // Nearest equal-tempered note to a frequency, with the leftover offset in cents.
  T.noteOf = (f, anchor) => {
    const m = T.midiFromHz(f, anchor);
    const r = Math.round(m);
    return {
      midi: r,
      pc: T.pc(r),
      octave: T.octaveOf(r),
      name: T.label(r),
      cents: (m - r) * 100,
      hz: T.hzFromMidi(r, anchor)
    };
  };

  /* ---------- just intonation ---------- */
  // Ordered by size, unison to octave. Index equals semitones in 12-TET.
  T.JUST = [
    { semi: 0, name: 'Unison', short: 'P1', n: 1, d: 1 },
    { semi: 1, name: 'Minor second', short: 'm2', n: 16, d: 15 },
    { semi: 2, name: 'Major second', short: 'M2', n: 9, d: 8 },
    { semi: 3, name: 'Minor third', short: 'm3', n: 6, d: 5 },
    { semi: 4, name: 'Major third', short: 'M3', n: 5, d: 4 },
    { semi: 5, name: 'Perfect fourth', short: 'P4', n: 4, d: 3 },
    { semi: 6, name: 'Tritone', short: 'TT', n: 45, d: 32 },
    { semi: 7, name: 'Perfect fifth', short: 'P5', n: 3, d: 2 },
    { semi: 8, name: 'Minor sixth', short: 'm6', n: 8, d: 5 },
    { semi: 9, name: 'Major sixth', short: 'M6', n: 5, d: 3 },
    { semi: 10, name: 'Minor seventh', short: 'm7', n: 9, d: 5 },
    { semi: 11, name: 'Major seventh', short: 'M7', n: 15, d: 8 },
    { semi: 12, name: 'Octave', short: 'P8', n: 2, d: 1 }
  ];

  // Frequency of an interval above a root, just or equal.
  T.intervalHz = (root, entry, just) => (just ? root * entry.n / entry.d : root * Math.pow(2, entry.semi / 12));
  T.ratioText = (e) => (e.n === e.d ? '1' : e.n + ':' + e.d);

  T.gcd = (a, b) => (b ? T.gcd(b, a % b) : Math.abs(a));
  T.reduce = (n, d) => {
    const g = T.gcd(n, d) || 1;
    return { n: n / g, d: d / g };
  };

  // Name a frequency ratio of any size. Returns the interval name, whether it is exact,
  // how many octaves it sits above the base interval, and the cents off when it is not exact.
  T.nameRatio = (r) => {
    if (!(r > 0)) return null;
    let x = r, oct = 0;
    while (x >= 2 - 1e-9) { x /= 2; oct++; }
    while (x < 1 - 1e-9) { x *= 2; oct--; }
    if (Math.abs(x - 1) < 1e-9) {
      if (oct === 0) return { name: 'Unison', exact: true, octaves: 0, cents: 0 };
      return { name: oct === 1 ? 'Octave' : oct + ' octaves', exact: true, octaves: oct, cents: 0 };
    }
    let best = null;
    T.JUST.forEach((e) => {
      if (e.semi === 0 || e.semi === 12) return;
      const off = T.cents(x) - T.cents(e.n / e.d);
      const c = Math.abs(off);
      if (!best || c < best.c) best = { e, c, off };
    });
    const exact = Math.abs(x - best.e.n / best.e.d) < 1e-9;
    return { name: best.e.name, exact, octaves: oct, cents: best.c, off: best.off };
  };

  // Plain-language reading of a two-voice ratio, e.g. 2:3 gives "Perfect fifth".
  T.describeRatio = (a, b) => {
    const hi = Math.max(a, b), lo = Math.min(a, b);
    if (!(lo > 0)) return 'Silent';
    const red = T.reduce(hi, lo);
    const r = T.nameRatio(red.n / red.d);
    if (!r) return 'Silent';
    if (!r.exact) {   // short, so the readout never changes length much: "Perfect fifth (20c flat)"
      const c = Math.round(r.cents);
      return r.name + (c === 0 ? ' (≈)' : ' (' + c + 'c ' + (r.off < 0 ? 'flat' : 'sharp') + ')');
    }
    if (r.name === 'Octave' || r.name.endsWith('octaves') || r.name === 'Unison') return r.name;
    if (r.octaves > 0) return r.name + ' + ' + (r.octaves === 1 ? 'octave' : r.octaves + ' octaves');
    return r.name;
  };

  /* ---------- scales and modes ---------- */
  // Step patterns in semitones. Letters: 1 = H (half), 2 = W (whole), 3 = A (augmented second).
  T.SCALES = [
    { id: 'major', name: 'Major (Ionian)', steps: [2, 2, 1, 2, 2, 2, 1], group: 'Diatonic' },
    { id: 'dorian', name: 'Dorian', steps: [2, 1, 2, 2, 2, 1, 2], group: 'Diatonic' },
    { id: 'phrygian', name: 'Phrygian', steps: [1, 2, 2, 2, 1, 2, 2], group: 'Diatonic' },
    { id: 'lydian', name: 'Lydian', steps: [2, 2, 2, 1, 2, 2, 1], group: 'Diatonic' },
    { id: 'mixolydian', name: 'Mixolydian', steps: [2, 2, 1, 2, 2, 1, 2], group: 'Diatonic' },
    { id: 'minor', name: 'Natural minor (Aeolian)', steps: [2, 1, 2, 2, 1, 2, 2], group: 'Diatonic' },
    { id: 'locrian', name: 'Locrian', steps: [1, 2, 2, 1, 2, 2, 2], group: 'Diatonic' },
    { id: 'harmonic', name: 'Harmonic minor', steps: [2, 1, 2, 2, 1, 3, 1], group: 'Minor family' },
    { id: 'melodic', name: 'Melodic minor', steps: [2, 1, 2, 2, 2, 2, 1], group: 'Minor family' },
    { id: 'blues', name: 'Blues hexatonic', steps: [3, 2, 1, 1, 3, 2], group: 'Minor family' },
    { id: 'majpent', name: 'Major pentatonic', steps: [2, 2, 3, 2, 3], group: 'Pentatonic' },
    { id: 'minpent', name: 'Minor pentatonic', steps: [3, 2, 2, 3, 2], group: 'Pentatonic' },
    { id: 'whole', name: 'Whole tone', steps: [2, 2, 2, 2, 2, 2], group: 'Symmetric' },
    { id: 'chromatic', name: 'Chromatic', steps: [1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1], group: 'Symmetric' }
  ];
  T.stepLetters = (steps) => steps.map((s) => (s === 1 ? 'H' : s === 2 ? 'W' : 'A')).join('');
  // Semitone offsets from the root, including the closing note.
  T.scaleOffsets = (steps) => {
    const out = [0];
    steps.forEach((s) => out.push(out[out.length - 1] + s));
    return out;
  };

  /* ---------- chords ---------- */
  T.CHORDS = [
    { id: 'maj', name: 'Major', ints: [0, 4, 7], just: [1, 5 / 4, 3 / 2] },
    { id: 'min', name: 'Minor', ints: [0, 3, 7], just: [1, 6 / 5, 3 / 2] },
    { id: 'dim', name: 'Diminished', ints: [0, 3, 6], just: [1, 6 / 5, 36 / 25] },
    { id: 'aug', name: 'Augmented', ints: [0, 4, 8], just: [1, 5 / 4, 25 / 16] },
    { id: 'sus2', name: 'Suspended 2', ints: [0, 2, 7], just: [1, 9 / 8, 3 / 2] },
    { id: 'sus4', name: 'Suspended 4', ints: [0, 5, 7], just: [1, 4 / 3, 3 / 2] },
    { id: 'maj7', name: 'Major 7', ints: [0, 4, 7, 11], just: [1, 5 / 4, 3 / 2, 15 / 8] },
    { id: 'dom7', name: 'Dominant 7', ints: [0, 4, 7, 10], just: [1, 5 / 4, 3 / 2, 9 / 5] },
    { id: 'min7', name: 'Minor 7', ints: [0, 3, 7, 10], just: [1, 6 / 5, 3 / 2, 9 / 5] },
    { id: 'dim7', name: 'Diminished 7', ints: [0, 3, 6, 9], just: [1, 6 / 5, 36 / 25, 216 / 125] },
    { id: 'hdim7', name: 'Half-diminished 7', ints: [0, 3, 6, 10], just: [1, 6 / 5, 36 / 25, 9 / 5] }
  ];
  T.chordHz = (root, chord, just) => chord.ints.map((semi, i) => (
    just ? root * chord.just[i] : root * Math.pow(2, semi / 12)
  ));

  /* ---------- circle of fifths ---------- */
  // Pitch class p sits at slot (7 * p) mod 12 around the circle, slot 0 = C at the top.
  T.cofPos = (pc) => T.pc(7 * T.pc(pc));
  T.cofAngle = (pc) => -90 + 30 * T.cofPos(pc);
  T.hueOf = (pc) => T.cofPos(pc) * 30;
  T.HUE_NAMES = ['Red', 'Orange', 'Yellow', 'Chartreuse', 'Green', 'Spring', 'Cyan', 'Azure', 'Blue', 'Violet', 'Magenta', 'Rose'];
  T.colourName = (pc) => T.HUE_NAMES[T.cofPos(pc)];

  /* ---------- equal divisions ---------- */
  T.edoLabel = (k, N) => (N === 12 ? T.pcName(k) : 'step ' + (k >= 0 ? '+' : '') + k);

  /* ---------- polyrhythm helpers ---------- */
  // Hit times inside one cycle for a stream that plays n pulses per cycle.
  T.pulseTimes = (n, cycleSec) => {
    const out = [];
    for (let k = 0; k < n; k++) out.push((k * cycleSec) / n);
    return out;
  };

  /* ---------- ear training pools ---------- */
  T.NOTE_NAMES_FLAT = T.FLAT;
  T.INTERVAL_POOL = T.JUST.filter((e) => e.semi > 0 && e.semi < 12).map((e) => e.semi);

  // Shorthands the sections use directly.
  AT.hzFromMidi = T.hzFromMidi;
  AT.midiFromHz = T.midiFromHz;
  AT.T = T;
})();
