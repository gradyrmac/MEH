/* Audiate: hear a note, then hold it in your head, then sing or play it. Your pitch is checked from the microphone.
   Competitive: the faster you match the note, the higher the score. Score ÷ 10 becomes XP. */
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
  const WAIT = 1.6;                   // seconds of silence to audiate in
  const MAX_ROUND = 25;               // seconds before a round is missed

  const S = { pitch: 'concert', rounds: 10, ref: 'none', run: null, mic: null, raf: 0 };
  // Reference: 'none' plays only the note. 'tonic' plays a C first, then the note after a short gap.
  const REF = { none: { label: 'No reference' }, tonic: { label: 'Play C first' } };

  const nameOf = (m, shift) => { const w = m + shift; return NAMES[((w % 12) + 12) % 12] + (Math.floor(w / 12) - 1); };
  const hzOf = (m) => AT.hzFromMidi(m);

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
      setText('[data-role="status"]', 'Press Start. You will hear a note, then it goes quiet. Hold it in your head, then sing or play it.');
      return;
    }
    if (r.phase === 'listen') setText('[data-role="target"]', 'Listen');
    else if (r.phase === 'sing') setText('[data-role="target"]', 'Audiate it, then sing or play');
    else if (r.phase === 'hit') setText('[data-role="target"]', nameOf(r.target, shift));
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
    const gap = S.ref === 'tonic' ? 1.0 : 0;
    if (gap) AT.voice(GROUP, hzOf(60), null, 0.9, 0.14);
    AT.voice(GROUP, hzOf(r.target), gap ? AT.ctx.currentTime + gap : null, 1.2, 0.18);
    r.timer = setTimeout(() => {
      r.phase = 'sing';
      r.t0 = performance.now();
      r.msg = 'Silence. Audiate the note, then match it.';
      show();
    }, (WAIT + gap) * 1000);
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
    const score = Math.round((r.total / S.rounds) * 10 * 10) / 10;   // average of 0 to 100, scaled to 0 to 1000
    S.run = null;
    cancelAnimationFrame(S.raf);
    stopMic();
    AT.halt(GROUP);
    AT.addRun && AT.addRun(score);
    AT.recordRun && AT.recordRun({ score });
    setText('[data-role="target"]', 'Score ' + score.toFixed(1) + ' / 1000');
    setText('[data-role="status"]', 'Run finished. Faster matches score higher. The score is worth ' + (score / 10).toFixed(1) + ' XP.');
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
    S.run = { i: 0, total: 0, target: 60, phase: 'listen', held: 0, msg: '', timer: null, t0: 0 };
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
          <p class="muted">Concert pitch is the default. Pick Bb, Eb or F to see the note as you would read it on a transposing instrument. The check is always against the sounding pitch. Sing or play the note within a quarter tone.</p>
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
        if (e.target.dataset.role === 'rounds') { S.rounds = Number(e.target.value) || 10; }
      });
      show();
    },
    update() { show(); },
    serialize() { return { pitch: S.pitch, rounds: S.rounds, ref: S.ref }; },
    restore(o) {
      if (!o) return;
      if (PITCH[o.pitch]) S.pitch = o.pitch;
      if (o.rounds === 10 || o.rounds === 25) S.rounds = o.rounds;
      if (REF[o.ref]) S.ref = o.ref;
    },
    reset() { stop(); S.pitch = 'concert'; S.rounds = 10; S.ref = 'none'; }
  });
})();
