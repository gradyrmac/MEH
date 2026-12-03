/* Audiate: hear a note (or nothing), count down while you hold it in your head, then the note name appears and you sing or play it.
   Your pitch is checked from the microphone. Competitive: the faster you match the note, the higher the score. Score ÷ 10 becomes XP. */
(function () {
  'use strict';
  const AT = window.AT;
  const GROUP = 'audiate';
  const NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
  // Written names: the note you read on your instrument, for each transposing kind. Concert is the sounding pitch.
  const PITCH = { concert: { label: 'Concert (Sounding)', shift: 0 }, bb: { label: 'Bb (Trumpet, Clarinet)', shift: 2 }, eb: { label: 'Eb (Alto Sax)', shift: 9 }, f: { label: 'F (French Horn)', shift: 7 } };
  const LOW = 57, HIGH = 76;          // A3 to E5, concert pitch
  const TOL = 50;                     // cents either side that count as in tune
  const HOLD = 0.35;                  // seconds in tune before the round is won
  const NOTE_LEN = 1.2;               // seconds the target note sounds
  const MAX_ROUND = 25;               // seconds before a round is missed

  const S = { pitch: 'concert', rounds: 10, ref: 'note', count: 3, run: null, mic: null, raf: 0 };
  // Pop-ups wait until this run is over (see sec-popup.js).
  AT.trainingCheck('audiate', () => !!S.run);
  // Reference: what plays before the countdown.
  //   note  = the target note only (default)
  //   tonic = a C, then the target note
  //   none  = nothing at all. You see the name when the countdown ends, then sing it (hardest with a short countdown)
  const REF = { note: { label: 'Play the note first' }, tonic: { label: 'Play C, then the note' }, none: { label: 'No reference (hardest)' } };
  const COUNTS = [3, 2, 1];

  const nameOf = (m, shift) => { const w = m + shift; return NAMES[((w % 12) + 12) % 12] + (Math.floor(w / 12) - 1); };
  const hzOf = (m) => AT.hzFromMidi(m);

  // Harder settings raise the score ceiling: no reference adds 1, a 2-second countdown adds 0.5, a 1-second countdown adds 1.
  // The ceiling is 600 on the default settings and 1000 on the hardest, so a 1000 needs the hardest settings and perfect matches.
  function hardness(ref, count) { return (ref === 'none' ? 1 : 0) + (count === 1 ? 1 : count === 2 ? 0.5 : 0); }
  function ceilingFor(ref, count) { return 600 + 200 * hardness(ref, count); }

  // Autocorrelation: finds the strongest repeating pattern in the sound. Returns a frequency, or -1 for silence or noise.
  function detect(buf, sr) {
    let energy = 0;
    for (let i = 0; i < buf.length; i++) energy += buf[i] * buf[i];
    if (energy / buf.length < 0.0001) return -1;
    const minLag = Math.floor(sr / 1000), maxLag = Math.min(buf.length - 1, Math.floor(sr / 70));
    let best = -1, bestCorr = 0;
    for (let lag = minLag; lag <= maxLag; lag++) {
      let c = 0;
      for (let i = 0; i < buf.length - lag; i++) c += buf[i] * buf[i + lag];
      if (c > bestCorr) { bestCorr = c; best = lag; }
    }
    return best > 0 && bestCorr > 0.6 * energy ? sr / best : -1;
  }

  async function startMic() {
    if (S.mic) return true;
    try {
      if (AT.markUse) AT.markUse(); // a tone or mic started: a real use, so today counts for the streak
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const Ctor = window.AudioContext || window.webkitAudioContext;
      const ctx = new Ctor();
      const src = ctx.createMediaStreamSource(stream);
      const an = ctx.createAnalyser();
      an.fftSize = 2048;
      src.connect(an);
      S.mic = { stream, ctx, an, buf: new Float32Array(an.fftSize) };
      return true;
    } catch (e) {
      AT.toast('Allow microphone access to audiate.');
      return false;
    }
  }
  function stopMic() {
    if (!S.mic) return;
    S.mic.stream.getTracks().forEach((t) => t.stop());
    S.mic.ctx.close();
    S.mic = null;
  }

  let root = null;
  const q = (sel) => (root ? root.querySelector(sel) : null);
  const setText = (sel, t) => { const el = q(sel); if (el) el.textContent = t; };

  function show() {
    const r = S.run;
    const shift = PITCH[S.pitch].shift;
    if (!r) {
      setText('[data-role="target"]', '—');
      setText('[data-role="status"]', 'Press Start. You will hear a note, then a countdown. The note name appears when the countdown ends. Sing or play it.');
      return;
    }
    if (r.phase === 'listen') setText('[data-role="target"]', S.ref === 'none' ? 'Get ready' : 'Listen');
    else if (r.phase === 'count') setText('[data-role="target"]', String(r.shown));
    else setText('[data-role="target"]', nameOf(r.target, shift));   // sing and hit: the name is shown
    setText('[data-role="status"]', r.msg || '');
    setText('[data-role="progress"]', 'Round ' + Math.min(r.i + 1, S.rounds) + ' of ' + S.rounds + ' · score so far ' + Math.round(r.total));
  }

  function nextRound() {
    const r = S.run;
    if (r.i >= S.rounds) return finish();
    r.target = LOW + Math.floor(Math.random() * (HIGH - LOW + 1));
    r.phase = 'listen';
    r.msg = '';
    r.held = 0;
    show();
    let lead = 0.4;   // a short pause before the countdown when nothing plays
    if (S.ref === 'tonic') {
      AT.voice(GROUP, hzOf(60), null, 0.9, 0.14);
      AT.voice(GROUP, hzOf(r.target), AT.ctx.currentTime + 1.0, NOTE_LEN, 0.18);
      lead = 1.0 + NOTE_LEN;
    } else if (S.ref === 'note') {
      AT.voice(GROUP, hzOf(r.target), null, NOTE_LEN, 0.18);
      lead = NOTE_LEN;
    }
    r.timer = setTimeout(() => countdown(r, S.count), lead * 1000);
  }

  // Counts down one second at a time, showing 3, 2, 1. When it ends, the note name appears and the timer starts.
  function countdown(r, n) {
    if (S.run !== r) return;
    if (n > 0) {
      r.phase = 'count';
      r.shown = n;
      r.msg = 'Audiate the note.';
      show();
      r.timer = setTimeout(() => countdown(r, n - 1), 1000);
    } else {
      r.phase = 'sing';
      r.t0 = performance.now();
      r.msg = 'Sing or play it within a quarter tone.';
      show();
    }
  }

  function roundScore(secs) {
    // Under 1 second scores 100. It falls to 0 at 10 seconds.
    return Math.max(0, Math.min(1, 1 - (secs - 1) / 9)) * 100;
  }

  function endRound(pts, msg) {
    const r = S.run;
    r.total += pts;
    r.msg = msg;
    r.phase = 'hit';
    r.i += 1;
    show();
    r.timer = setTimeout(nextRound, 1200);
  }

  function finish() {
    const r = S.run;
    const avg = r.total / S.rounds;                              // 0 to 100
    const score = Math.round((avg / 100) * r.ceil * 10) / 10;    // scaled to the ceiling for these settings
    S.run = null;
    cancelAnimationFrame(S.raf);
    stopMic();
    AT.halt(GROUP);
    AT.addRun && AT.addRun(score);
    AT.recordRun && AT.recordRun({ score });
    setText('[data-role="target"]', 'Score ' + score.toFixed(1) + ' / ' + r.ceil);
    setText('[data-role="status"]', 'Run finished. Faster matches score higher. The score is worth ' + (score / window.MEH_BALANCE.RUN_XP_DIVISOR).toFixed(1) + ' XP.');
    setText('[data-role="progress"]', '');
    setButtons(false);
  }

  function loop() {
    const r = S.run;
    if (!r || !root || !root.isConnected) return;
    if (r.phase === 'sing' && S.mic) {
      const now = performance.now();
      const secs = (now - r.t0) / 1000;
      if (secs > MAX_ROUND) {
        endRound(0, 'Missed. The note was ' + nameOf(r.target, PITCH[S.pitch].shift) + '.');
      } else {
        S.mic.an.getFloatTimeDomainData(S.mic.buf);
        const f = detect(S.mic.buf, S.mic.ctx.sampleRate);
        if (f > 0) {
          const cents = 1200 * Math.log2(f / hzOf(r.target));
          if (Math.abs(cents) <= TOL) {
            r.held += 1 / 60;
            if (r.held >= HOLD) endRound(roundScore(secs), 'In tune after ' + secs.toFixed(1) + ' s.');
          } else {
            r.held = 0;
          }
        } else {
          r.held = 0;
        }
      }
    }
    S.raf = requestAnimationFrame(loop);
  }

  async function start() {
    if (!(await startMic())) return;
    AT.ensureAudio();
    S.run = { i: 0, total: 0, target: 60, phase: 'listen', held: 0, msg: '', timer: null, t0: 0, shown: 0, ceil: ceilingFor(S.ref, S.count) };
    setButtons(true);
    nextRound();
    S.raf = requestAnimationFrame(loop);
  }

  function stop() {
    if (S.run && S.run.timer) clearTimeout(S.run.timer);
    S.run = null;
    cancelAnimationFrame(S.raf);
    stopMic();
    setButtons(false);
    show();
  }

  function setButtons(running) {
    const go = q('[data-act="startAud"]'), halt = q('[data-act="stopAud"]');
    if (go) go.disabled = running;
    if (halt) halt.disabled = !running;
  }

  AT.define({
    id: 'audiate',
    title: 'Auditation',
    mount(el) {
      root = el;
      el.innerHTML = `
        <div class="aud">
          <div class="aud-set">
            <label class="field">Pitch
              <select class="sel" data-role="pitch">${Object.keys(PITCH).map((k) => `<option value="${k}"${k === S.pitch ? ' selected' : ''}>${PITCH[k].label}</option>`).join('')}</select>
            </label>
            <label class="field">Reference
              <select class="sel" data-role="ref">${Object.keys(REF).map((k) => `<option value="${k}"${k === S.ref ? ' selected' : ''}>${REF[k].label}</option>`).join('')}</select>
            </label>
            <label class="field">Countdown
              <select class="sel" data-role="count">${COUNTS.map((n) => `<option value="${n}"${n === S.count ? ' selected' : ''}>${n} second${n === 1 ? '' : 's'}</option>`).join('')}</select>
            </label>
            <label class="field">Rounds
              <select class="sel" data-role="rounds">${[10, 25].map((n) => `<option value="${n}"${n === S.rounds ? ' selected' : ''}>${n}</option>`).join('')}</select>
            </label>
          </div>
          <div class="aud-controls">
            <button class="btn go" data-act="startAud">Start</button>
            <button class="btn warn" data-act="stopAud" disabled>Stop</button>
          </div>
          <p class="aud-progress muted" data-role="progress"></p>
          <div class="aud-target" data-role="target">—</div>
          <p class="aud-status" data-role="status"></p>
          <p class="muted">Concert pitch is the default. Pick Bb, Eb or F to see the note as you would read it on a transposing instrument. The check is always against the sounding pitch. The note name appears when the countdown ends. Sing or play it within a quarter tone.</p>
          <p class="muted">The ceiling is 600 on the default settings. No reference and a 1-second countdown raise it to 1000, so a 1000 needs the hardest settings and near-perfect matches.</p>
        </div>`;
      el.addEventListener('click', (e) => {
        const b = e.target.closest('[data-act]');
        if (!b || b.disabled) return;
        if (b.dataset.act === 'startAud') start();
        else if (b.dataset.act === 'stopAud') stop();
      });
      el.addEventListener('change', (e) => {
        if (e.target.dataset.role === 'pitch') { S.pitch = e.target.value; show(); }
        if (e.target.dataset.role === 'ref') { S.ref = e.target.value; }
        if (e.target.dataset.role === 'count') { S.count = Number(e.target.value) || 3; }
        if (e.target.dataset.role === 'rounds') { S.rounds = Number(e.target.value) || 10; }
      });
      show();
    },
    update() { show(); },
    serialize() { return { pitch: S.pitch, rounds: S.rounds, ref: S.ref, count: S.count }; },
    restore(o) {
      if (!o) return;
      if (PITCH[o.pitch]) S.pitch = o.pitch;
      if (o.rounds === 10 || o.rounds === 25) S.rounds = o.rounds;
      if (REF[o.ref]) S.ref = o.ref;
      if (COUNTS.indexOf(o.count) !== -1) S.count = o.count;
    },
    reset() { stop(); S.pitch = 'concert'; S.rounds = 10; S.ref = 'note'; S.count = 3; }
  });
})();
