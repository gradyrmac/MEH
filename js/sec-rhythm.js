/* Sections: Beat frequency, Polyrhythm, Metronome.
   Scheduling uses a lookahead loop that reads the AudioContext clock, so timing stays steady. */
(function () {
  'use strict';
  const AT = window.AT;
  const T = AT.theory;
  const esc = AT.esc;
  const wave = () => (AT.toneWave ? AT.toneWave() : 'sine');
  const BEAT = 'beats', POLY = 'poly', METRO = 'metro';

  // A number box and a slider bound to the same key.
  const pairHTML = (key, min, max, step, value, label) => (
    `<label class="field">${label}<input type="number" data-pair="${key}" min="${min}" max="${max}" step="${step}" value="${value}"></label>` +
    `<input type="range" class="sx-grow" data-pair="${key}" min="${min}" max="${max}" step="${step}" value="${value}">`
  );
  // Keeps the other control for a key in step with the one the user is editing.
  function syncPair(root, key, v, skip) {
    root.querySelectorAll('[data-pair="' + key + '"]').forEach((el) => {
      if (el !== skip && +el.value !== v) el.value = v;
    });
  }

  /* =========================================================
     BEAT FREQUENCY
     ========================================================= */
  // Limited mode keeps tone B within this many Hz of tone A, so it still beats. Full range frees both tones.
  const B_SPAN = 30;
  const B = { f1: 440, f2: 444, live: null, full: false };
  const clampF2 = (v) => (B.full ? v : Math.min(B.f1 + B_SPAN, Math.max(B.f1 - B_SPAN, v)));
  AT.group(BEAT).onHalt = () => { B.live = null; };

  // Teaching diagram: two equally loud tones (A = 4 cycles, B = 5 cycles across the picture, so one beat fits it), and their sum below.
  // Where the two waves pull against each other with equal strength, the sum falls to zero: that is the moment of silence.
  function beatDiagram() {
    const W = 560, N = 240, A = 4, B = 5;
    const X = (x) => 20 + x * (W - 40);
    const line = (fn, cy, scale) => {
      let d = '';
      for (let i = 0; i <= N; i++) { const x = i / N; d += (i ? 'L' : 'M') + X(x).toFixed(1) + ' ' + (cy - scale * fn(x)).toFixed(1); }
      return d;
    };
    const tone = (k) => (x) => Math.sin(2 * Math.PI * k * x);
    const sum = (x) => (tone(A)(x) + tone(B)(x)) / 2;   // shown at half height so it fits its row
    const sx = X(0.5).toFixed(1);
    return `<svg class="beat-diagram" viewBox="0 0 ${W} 230" role="img" aria-label="Two tones, 4 and 5 cycles, and their sum. The sum falls to zero in the middle, where the two tones cancel.">
      <text x="20" y="22" class="bd-label">Tone A</text><path d="${line(tone(A), 52, 22)}" fill="none" stroke="#2a8ee0" stroke-width="2"/>
      <text x="20" y="98" class="bd-label">Tone B</text><path d="${line(tone(B), 128, 22)}" fill="none" stroke="#ff7a1a" stroke-width="2"/>
      <text x="20" y="170" class="bd-label">Both together</text><path d="${line(sum, 200, 22)}" fill="none" stroke="currentColor" stroke-width="2.4"/>
      <line x1="${sx}" y1="150" x2="${sx}" y2="222" stroke="currentColor" stroke-dasharray="4 4" opacity=".55"/>
      <text x="${sx}" y="146" text-anchor="middle" class="bd-label">silence</text>
    </svg>`;
  }
  const BEAT_TEACH = `<h4>What you hear</h4>
<p>Two tones that are close in pitch, played together, sound like one tone that swells and fades. Each swell is a beat.</p>
<h4>What the air is doing</h4>
<p>Sound is air being pushed and pulled in waves. Each tone pushes the air in its own rhythm. When the two pushes line up, the air is pushed hard and it sounds loud. Because the tones are close, the pushes slowly drift out of line, then back in.</p>
${beatDiagram()}
<p>Halfway between two loud moments, one tone is pushing the air one way and the other is pulling it back with the same force. The two cancel, the air barely moves, and you hear a gap. This needs both tones to be equally loud. With unequal tones the gap only dips and never goes fully quiet.</p>
<h4>How fast it pulses</h4>
<p>The beat rate is the difference between the two frequencies: |f2 − f1|. Tones at 440 and 443 Hz beat 3 times a second, because 443 minus 440 is 3. The picture above is slowed down so one beat fits across it.</p>
<h4>Why the tuners' trick works</h4>
<p>As the tones get closer, the swells get slower. When they match, the pushes stay in line and the beat disappears. So a beat that has stopped means the two pitches match.</p>
<h4>Try this</h4>
<ol><li>Start with the two tones far apart, then move one slowly toward the other.</li><li>Watch the diagram: the swells stretch out as the tones get closer.</li><li>Set both tones to equal loudness, then compare the gap at the bottom of each swell with unequal loudness.</li></ol>`;

  function beatsSkeleton(root) {
    root.innerHTML = `
      <div class="sx-bar">
        <button class="btn sm go" data-act="bStart" data-run="${BEAT}">Start</button>
        <span class="sx-pill" data-role="bRate"></span>
      </div>
      <div class="sx-grid2">
        <div class="row">${pairHTML('f1', 20, 2000, 0.01, B.f1, 'Tone A (Hz)')}</div>
        <div class="row">${pairHTML('f2', 20, 2000, 0.01, B.f2, 'Tone B (Hz)')}</div>
      </div>
      <label class="chk"><input type="checkbox" data-role="bFull" ${B.full ? 'checked' : ''}> Full range on both tones (off: tone B stays within ${B_SPAN} Hz of tone A)</label>
      <canvas class="disp" data-viz="beatWave" height="230"></canvas>
      <p class="muted" data-role="bText"></p>
      <div class="explain-row"><details class="math"><summary>The math</summary>
        <div class="mathbox">
          <p>Beat rate = |f2 − f1|</p>
          <p>The two tones add up into a loudness that swells and fades at that rate.</p>
          <p>The picture is scaled so both tones fit the width. The ratio between them is exact, so the beat rate is too.</p>
        </div>
      </details><details class="teach"><summary>Teach me</summary><div class="teachbox">${BEAT_TEACH}</div></details></div>`;
  }

  function drawBeatWave(cv) {
    const { g, w, h } = AT.fitCanvas(cv);
    const p = AT.pal();
    g.clearRect(0, 0, w, h);
    const fm = (B.f1 + B.f2) / 2, cyc = 5;
    const f1v = (cyc * B.f1) / fm, f2v = (cyc * B.f2) / fm;
    const phase = B.live && AT.ctx ? AT.ctx.currentTime * 0.4 : 0;
    const N = Math.max(240, Math.floor(w));
    // Top panel: A and B on the same axis, so they overlap. Bottom panel: their sum.
    const topH = h * 0.56, botH = h - topH;
    const topC = topH / 2, botC = topH + botH / 2;
    const ampTop = topH * 0.34, ampBot = botH * 0.36;
    const s1 = (t) => Math.sin(2 * Math.PI * (f1v * t + phase));
    const s2 = (t) => Math.sin(2 * Math.PI * (f2v * t + phase));
    const sum = (t) => (s1(t) + s2(t)) / 2;
    const trace = (c, amp, fn, col, width, alpha) => {
      g.save(); g.globalAlpha = alpha; g.strokeStyle = col; g.lineWidth = width; g.beginPath();
      for (let i = 0; i <= N; i++) {
        const t = i / N, x = t * w, y = c - fn(t) * amp;
        if (i) g.lineTo(x, y); else g.moveTo(x, y);
      }
      g.stroke(); g.restore();
    };

    g.strokeStyle = p.line; g.lineWidth = 1;
    g.beginPath(); g.moveTo(0, topH); g.lineTo(w, topH); g.stroke();
    g.save(); g.globalAlpha = 0.3; g.beginPath(); g.moveTo(0, topC); g.lineTo(w, topC); g.stroke(); g.restore();
    g.save(); g.globalAlpha = 0.3; g.beginPath(); g.moveTo(0, botC); g.lineTo(w, botC); g.stroke(); g.restore();

    trace(topC, ampTop, s1, p.accent, 2.2, 0.9);
    trace(topC, ampTop, s2, p.accent2, 2.2, 0.85);
    trace(botC, ampBot, sum, p.warn, 2.6, 1);

    // The envelope of the sum, dashed. It touches the centre line where the two tones cancel.
    g.setLineDash([5, 5]); g.strokeStyle = p.dim; g.lineWidth = 1.2;
    [1, -1].forEach((sgn) => {
      g.beginPath();
      for (let i = 0; i <= N; i++) {
        const t = i / N, env = Math.abs(Math.cos(Math.PI * (f2v - f1v) * t));
        const x = t * w, y = botC + sgn * env * ampBot;
        if (i) g.lineTo(x, y); else g.moveTo(x, y);
      }
      g.stroke();
    });
    g.setLineDash([]);

    // Dots where the tones silence each other completely.
    const diff = Math.abs(f2v - f1v);
    if (diff > 0) {
      g.fillStyle = p.dim;
      for (let k = 0; k < 80; k++) {
        const t = (k + 0.5) / diff;
        if (t > 1) break;
        g.beginPath(); g.arc(t * w, botC, 3.5, 0, 2 * Math.PI); g.fill();
      }
    }

    g.font = '600 12px system-ui, sans-serif';
    g.fillStyle = p.accent; g.fillText('A  ' + B.f1.toFixed(2) + ' Hz', 10, 16);
    g.fillStyle = p.accent2; g.fillText('B  ' + B.f2.toFixed(2) + ' Hz', 10, 34);
    g.fillStyle = p.warn; g.fillText('A + B', 10, topH + 18);
  }

  function beatsUpdate(root) {
    const d = Math.abs(B.f2 - B.f1);
    const pill = root.querySelector('[data-role="bRate"]');
    if (pill) pill.textContent = d.toFixed(2) + ' Hz beat';
    const txt = root.querySelector('[data-role="bText"]');
    if (txt) {
      txt.textContent = d > 0
        ? AT.hzLabel(B.f1) + ' against ' + AT.hzLabel(B.f2) + '. One swell every ' + (1 / d).toFixed(3) + ' s.'
        : AT.hzLabel(B.f1) + ' against the same pitch. No beating.';
    }
    // Keep the tone B controls' limits in step with tone A.
    const lo = B.full ? 20 : Math.max(20, B.f1 - B_SPAN), hi = B.full ? 2000 : Math.min(2000, B.f1 + B_SPAN);
    root.querySelectorAll('[data-pair="f2"]').forEach((el) => { el.min = lo; el.max = hi; });
    const cv = root.querySelector('[data-viz="beatWave"]');
    if (cv) drawBeatWave(cv);
  }

  function beatsStart() {
    const c = AT.ensureAudio();
    AT.halt(BEAT);
    const w = wave(), t = c.currentTime + 0.02;
    const o1 = AT.track(BEAT, AT.makeOsc(w, B.f1));
    const o2 = AT.track(BEAT, AT.makeOsc(w, B.f2));
    const g1 = c.createGain(), g2 = c.createGain();
    g1.gain.value = 0.2; g2.gain.value = 0.2;
    o1.connect(g1); o2.connect(g2);
    g1.connect(AT.out(BEAT)); g2.connect(AT.out(BEAT));
    o1.start(t); o2.start(t);
    B.live = { o1, o2 };
  }

  AT.define({
    id: 'beats',
    title: 'Beat frequency',
    wide: false,
    mount(root) {
      beatsSkeleton(root);
      root.addEventListener('click', (e) => {
        const b = e.target.closest('[data-act="bStart"]');
        if (b) beatsStart();
        if (b) AT.refresh();
      });
      root.addEventListener('change', (e) => {
        if (e.target.dataset.role !== 'bFull') return;
        B.full = e.target.checked;
        B.f2 = clampF2(B.f2);
        syncPair(root, 'f2', B.f2, null);
        beatsUpdate(root);
      });
      root.addEventListener('input', (e) => {
        const key = e.target.dataset.pair;
        if (!key) return;
        const v = +e.target.value;
        if (!(v >= 20 && v <= 2000)) return;
        B[key] = key === 'f2' ? clampF2(v) : v;
        if (key === 'f1') B.f2 = clampF2(B.f2);   // moving A keeps B inside its limit
        syncPair(root, 'f1', B.f1, null);
        syncPair(root, 'f2', B.f2, null);
        if (B.live) {
          const c = AT.ctx;
          B.live.o1.frequency.setTargetAtTime(B.f1, c.currentTime, 0.02);
          B.live.o2.frequency.setTargetAtTime(B.f2, c.currentTime, 0.02);
        }
        beatsUpdate(root);
      });
      beatsUpdate(root);
    },
    update: beatsUpdate,
    serialize() { return { f1: B.f1, f2: B.f2, full: B.full }; },
    restore(o) {
      if (!o) return;
      AT.halt(BEAT);
      const a = +o.f1, b = +o.f2;
      B.f1 = a >= 20 && a <= 2000 ? a : 440;
      B.full = o.full === true;
      B.f2 = clampF2(b >= 20 && b <= 2000 ? b : 444);
    },
    reset() { AT.halt(BEAT); B.f1 = 440; B.f2 = 444; B.full = false; }
  });

  /* =========================================================
     POLYRHYTHM
     ========================================================= */
  // Built for drummers: "3 over 2" means 3 even hits (the top) against 2 beats (the bottom).
  // The tempo is the bottom beat, so one cycle (one bar of the pattern) lasts b beats.
  // Each cycle reads the settings when it starts, so changes land cleanly on the next downbeat
  // and the picture never drifts away from the sound.
  const P = {
    a: 3, b: 2, bpm: 90, hear: 'both', grid: false,
    running: false, cycles: [], taps: [],
    sounds: { A: null, B: null }
  };
  const POLY_PRESETS = [[3, 2], [4, 3], [5, 4], [5, 3], [7, 4], [5, 2], [7, 8], [9, 8]];
  // Phrases drummers say to feel the pattern. One syllable per grid step that has a hit.
  const POLY_SAY = { '3:2': 'Hot cup of tea', '2:3': 'Hot cup of tea', '4:3': 'Pass the golden butter', '3:4': 'Pass the golden butter' };
  AT.group(POLY).onHalt = () => { P.running = false; P.cycles = []; };

  const gcd = (x, y) => (y ? gcd(y, x % y) : x);
  const polyGrid = (a, b) => (a * b) / gcd(a, b);           // the smallest count both voices fit on
  const cycleLen = (b, bpm) => (b * 60) / bpm;              // seconds for one cycle

  function stepperHTML(key, label) {
    return `<div class="pr-step pr-${key}"><span>${label}</span>
      <button class="btn sm" data-act="pDec" data-k="${key}" aria-label="Fewer ${label.toLowerCase()} hits">−</button>
      <b data-role="pv-${key}">${P[key]}</b>
      <button class="btn sm" data-act="pInc" data-k="${key}" aria-label="More ${label.toLowerCase()} hits">+</button></div>`;
  }

  function polySkeleton(root) {
    root.innerHTML = `
      <div class="sx-bar">
        <button class="btn sm go" data-act="pToggle" data-role="pToggle">Start</button>
        <button class="btn sm" data-act="pTap">Tap tempo</button>
      </div>
      <canvas class="disp pr-grid" data-viz="poly" height="170"></canvas>
      <div class="sx-readout" data-role="pRead"></div>
      <div class="pr-ratio">${stepperHTML('a', 'Top')}<span class="pr-over">over</span>${stepperHTML('b', 'Beat')}</div>
      <div class="chips pr-presets" data-role="pPresets"></div>
      <div class="row">${pairHTML('pbpm', 30, 240, 1, P.bpm, 'Tempo (beats per minute)')}</div>
      <div class="row tight"><span class="muted">Hear</span><div class="seg pr-hear" data-role="pHear"></div></div>
      <label class="chk"><input type="checkbox" data-role="pGrid" ${P.grid ? 'checked' : ''}> Count clicks on every grid step</label>
      <details class="ear-box pr-sounds"><summary>Your own sounds</summary>
        <div class="sx-drops">
          <div class="drop" data-role="dropA">Sound for the top. Drop a file or click.</div>
          <input type="file" data-role="fileA" accept="audio/*" hidden>
          <div class="muted" data-role="nameA"></div>
          <div class="drop" data-role="dropB">Sound for the beat. Drop a file or click.</div>
          <input type="file" data-role="fileB" accept="audio/*" hidden>
          <div class="muted" data-role="nameB"></div>
          <button class="btn sm" data-act="pDefaultSounds">Back to the default sounds</button>
        </div>
      </details>
      <div class="explain-row"><details class="teach"><summary>Teach me</summary><div class="teachbox"><h4>What is "3 over 2"?</h4>
<p>Two even rhythms in the same space: 3 hits on top, spread evenly across 2 beats. Both land together on the first hit of every cycle.</p>
<h4>How to count it</h4>
<p>Multiply the two numbers (or find the smallest number both divide into) and count that many even steps. For 3 over 2, count 1 2 3 4 5 6. The top plays on 1, 3 and 5. The beat plays on 1 and 4. The grid above shows exactly that.</p>
<h4>Practise it</h4>
<ol><li>Start slow. Set Hear to Beat only and play the top yourself, one hand.</li><li>Swap: Top only, and you play the beat.</li><li>Then both hands with both voices, then turn the voices off one at a time and keep going.</li><li>Speed up only when it feels easy.</li></ol></div></details></div>`;
  }

  // The cycle the clock is in now (or the next one, just before it starts).
  function cycleAt(now) {
    for (let i = P.cycles.length - 1; i >= 0; i--) if (P.cycles[i].t0 <= now) return P.cycles[i];
    return null;
  }

  function polyUpdate(root) {
    ['a', 'b'].forEach((k) => { const el = root.querySelector('[data-role="pv-' + k + '"]'); if (el) el.textContent = P[k]; });
    const tg = root.querySelector('[data-role="pToggle"]');
    if (tg) { tg.textContent = P.running ? 'Stop' : 'Start'; tg.classList.toggle('go', !P.running); tg.classList.toggle('warn', P.running); }
    const pre = root.querySelector('[data-role="pPresets"]');
    if (pre) pre.innerHTML = POLY_PRESETS.map(([x, y]) => `<button class="chip${x === P.a && y === P.b ? ' on' : ''}" data-act="pPreset" data-v="${x}:${y}">${x}:${y}</button>`).join('');
    const hear = root.querySelector('[data-role="pHear"]');
    if (hear) hear.innerHTML = [['both', 'Both'], ['a', 'Top only'], ['b', 'Beat only']].map(([v, l]) => `<button class="${P.hear === v ? 'on' : ''}" data-act="pHear" data-v="${v}">${l}</button>`).join('');
    const read = root.querySelector('[data-role="pRead"]');
    if (read) {
      const L = polyGrid(P.a, P.b);
      const say = POLY_SAY[P.a + ':' + P.b];
      read.innerHTML = `<p class="sx-big">${P.a} over ${P.b}</p>
        <p class="muted">Count ${L} steps per bar${say ? ' · say “' + say + '”' : ''} · one bar is ${cycleLen(P.b, P.bpm).toFixed(2)} s</p>`;
    }
    const na = root.querySelector('[data-role="nameA"]');
    if (na) na.textContent = P.sounds.A ? 'Using: ' + P.sounds.A.name : 'Default: high wood click';
    const nb = root.querySelector('[data-role="nameB"]');
    if (nb) nb.textContent = P.sounds.B ? 'Using: ' + P.sounds.B.name : 'Default: low click';
    const cv = root.querySelector('[data-viz="poly"]');
    if (cv) drawPoly(cv, AT.ctx ? AT.ctx.currentTime : 0);
  }

  // A step grid, like a drum machine: the count on top, then a row for the top voice and a row for the beat.
  function drawPoly(cv, now) {
    const { g, w, h } = AT.fitCanvas(cv);
    const p = AT.pal();
    g.clearRect(0, 0, w, h);
    const cyc = P.running ? cycleAt(now) : null;
    const a = cyc ? cyc.a : P.a, b = cyc ? cyc.b : P.b;
    const L = polyGrid(a, b);
    const pad = 8, cw = (w - pad * 2) / L;
    const frac = cyc ? Math.min(0.9999, (now - cyc.t0) / cyc.len) : -1;
    const cur = frac >= 0 ? Math.floor(frac * L) : -1;
    const rows = [{ n: a, col: p.accent, y: 52, label: 'Top' }, { n: b, col: p.accent2, y: 112, label: 'Beat' }];
    const rh = 44, gap = Math.min(4, cw * 0.15);
    g.textAlign = 'center';
    g.font = '600 ' + Math.max(9, Math.min(13, cw * 0.55)) + 'px system-ui, sans-serif';
    for (let k = 0; k < L; k++) {
      const x = pad + k * cw;
      if (cw >= 11 || k % Math.ceil(11 / cw) === 0) { g.fillStyle = k === cur ? p.text : p.dim; g.fillText(String(k + 1), x + cw / 2, 30); }
      rows.forEach((r) => {
        const hit = k % (L / r.n) === 0;
        g.globalAlpha = hit ? (k === cur ? 1 : 0.72) : (k === cur ? 0.3 : 0.12);
        g.fillStyle = hit ? r.col : p.line;
        const rr = Math.min(8, cw / 3);
        g.beginPath();
        if (g.roundRect) g.roundRect(x + gap / 2, r.y, cw - gap, rh, rr); else g.rect(x + gap / 2, r.y, cw - gap, rh);
        g.fill();
        g.globalAlpha = 1;
      });
    }
    if (frac >= 0) {
      const x = pad + frac * (w - pad * 2);
      g.strokeStyle = p.warn; g.lineWidth = 2.4;
      g.beginPath(); g.moveTo(x, 40); g.lineTo(x, 160); g.stroke();
    }
    g.textAlign = 'left';
  }

  function polyClick(key, t, accent, quiet) {
    const c = AT.ctx;
    const g = c.createGain();
    const sound = quiet ? null : P.sounds[key];
    let src, dur = 0;
    if (sound) {
      src = c.createBufferSource();
      src.buffer = sound.buffer;
      g.gain.value = accent ? 1 : 0.75;
    } else {
      const f = quiet ? 3000 : key === 'A' ? 1900 : 900;
      src = AT.makeOsc(quiet ? 'sine' : 'triangle', accent ? f * 1.12 : f);
      const lvl = quiet ? 0.05 : (accent ? 0.42 : 0.26);
      g.gain.setValueAtTime(lvl, t);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.05);
      dur = 0.06;
    }
    src.connect(g);
    g.connect(AT.out(POLY));
    AT.track(POLY, src);
    src.start(t);
    if (dur) src.stop(t + dur);
  }

  // Schedules every hit of a cycle when it is within reach, then queues the next cycle with the settings as they are then.
  function polyTick() {
    const c = AT.ctx;
    if (!P.running || !c) return;
    const horizon = c.currentTime + 0.15;
    let last = P.cycles[P.cycles.length - 1];
    if (last && last.t0 + last.len < c.currentTime - 0.5) {   // the tab slept: start fresh instead of firing a backlog
      P.cycles = [];
      last = null;
    }
    if (!last) { last = { t0: c.currentTime + 0.05, len: cycleLen(P.b, P.bpm), a: P.a, b: P.b, done: false }; P.cycles.push(last); }
    while (last.t0 < horizon) {
      if (!last.done) {
        const L = polyGrid(last.a, last.b);
        for (let k = 0; k < L; k++) {
          const t = last.t0 + (k * last.len) / L;
          const onA = k % (L / last.a) === 0, onB = k % (L / last.b) === 0;
          if (onA && P.hear !== 'b') polyClick('A', t, k === 0);
          if (onB && P.hear !== 'a') polyClick('B', t, k === 0);
          if (P.grid && !(onA && P.hear !== 'b') && !(onB && P.hear !== 'a')) polyClick('G', t, false, true);
        }
        last.done = true;
      }
      const next = { t0: last.t0 + last.len, len: cycleLen(P.b, P.bpm), a: P.a, b: P.b, done: false };
      P.cycles.push(next);
      if (P.cycles.length > 4) P.cycles.shift();
      last = next;
    }
  }

  function polyStart() {
    AT.ensureAudio();
    AT.halt(POLY);
    P.running = true;
    P.cycles = [];
    polyTick();
    AT.every(POLY, 25, polyTick);
  }

  function polyTap() {
    const now = performance.now();
    if (P.taps.length && now - P.taps[P.taps.length - 1] > 2500) P.taps = [];
    P.taps.push(now);
    if (P.taps.length > 6) P.taps.shift();
    if (P.taps.length >= 2) {
      let sum = 0;
      for (let i = 1; i < P.taps.length; i++) sum += P.taps[i] - P.taps[i - 1];
      P.bpm = Math.min(240, Math.max(30, Math.round(60000 / (sum / (P.taps.length - 1)))));
    }
  }

  async function importSound(key, file) {
    try {
      const c = AT.ensureAudio();
      const buf = await c.decodeAudioData(await file.arrayBuffer());
      P.sounds[key] = { name: file.name.slice(0, 40), buffer: buf };
    } catch (e) {
      console.error(e);
      AT.toast("Couldn't decode that sound");
    }
    AT.refresh();
  }

  AT.define({
    id: 'poly',
    title: 'Polyrhythm',
    wide: false,
    mount(root) {
      polySkeleton(root);
      root.addEventListener('click', (e) => {
        const b = e.target.closest('[data-act]');
        if (!b) return;
        const act = b.dataset.act;
        if (act === 'pToggle') { if (P.running) { AT.halt(POLY); return; } polyStart(); }
        else if (act === 'pTap') { polyTap(); syncPair(root, 'pbpm', P.bpm, null); }
        else if (act === 'pInc' || act === 'pDec') { const k = b.dataset.k; P[k] = Math.min(12, Math.max(1, P[k] + (act === 'pInc' ? 1 : -1))); }
        else if (act === 'pPreset') { const [x, y] = b.dataset.v.split(':').map(Number); P.a = x; P.b = y; }
        else if (act === 'pHear') P.hear = b.dataset.v;
        else if (act === 'pDefaultSounds') P.sounds = { A: null, B: null };
        else return;
        AT.refresh();
      });
      root.addEventListener('change', (e) => { if (e.target.dataset.role === 'pGrid') P.grid = e.target.checked; });
      root.addEventListener('input', (e) => {
        if (e.target.dataset.pair !== 'pbpm') return;
        const v = Math.round(+e.target.value);
        if (!(v >= 30 && v <= 240)) return;
        P.bpm = v;
        syncPair(root, 'pbpm', v, e.target);
        polyUpdate(root);
      });
      const bindDrop = (key, zoneRole, fileRole) => {
        const zone = root.querySelector('[data-role="' + zoneRole + '"]');
        const file = root.querySelector('[data-role="' + fileRole + '"]');
        AT.dropZone(zone, file, (f) => importSound(key, f));
      };
      bindDrop('A', 'dropA', 'fileA');
      bindDrop('B', 'dropB', 'fileB');
      polyUpdate(root);
    },
    update: polyUpdate,
    serialize() { return { a: P.a, b: P.b, bpm: P.bpm, hear: P.hear, grid: P.grid }; },
    restore(o) {
      if (!o) return;
      AT.halt(POLY);
      const a = Math.round(+o.a), b = Math.round(+o.b);
      P.a = a >= 1 && a <= 12 ? a : 3;
      P.b = b >= 1 && b <= 12 ? b : 2;
      // Older saves kept a cycle length in seconds instead of a tempo.
      let bpm = Math.round(+o.bpm);
      if (!(bpm >= 30 && bpm <= 240) && +o.cycle > 0) bpm = Math.round((P.b * 60) / +o.cycle);
      P.bpm = bpm >= 30 && bpm <= 240 ? bpm : 90;
      P.hear = ['both', 'a', 'b'].includes(o.hear) ? o.hear : 'both';
      P.grid = o.grid === true;
    },
    reset() {
      AT.halt(POLY);
      P.a = 3; P.b = 2; P.bpm = 90; P.hear = 'both'; P.grid = false; P.taps = [];
      P.sounds = { A: null, B: null };
    }
  });

  /* =========================================================
     METRONOME
     ========================================================= */
  // den is the beat unit under the time signature: 4 is a quarter note, 8 an eighth, and so on.
  const M = { bpm: 96, bpb: 4, den: 4, sub: 1, running: false, next: 0, step: 0, queue: [], cur: -1, taps: [], states: null, t0: 0 };
  const DENS = [2, 4, 8, 16];
  AT.group(METRO).onHalt = () => { M.running = false; M.queue = []; M.cur = -1; };
  const SUBS = [[1, 'Quarter'], [2, 'Eighths'], [3, 'Triplets'], [4, 'Sixteenths']];
  // Each beat cycles strong → weak → off. Strong is the theme's green, weak the aero blue, off is grey.
  const NEXT_STATE = { strong: 'weak', weak: 'off', off: 'strong' };
  function ensureStates() {
    const old = M.states || [];
    M.states = Array.from({ length: M.bpb }, (_, i) => old[i] || (i === 0 ? 'strong' : 'weak'));
  }

  function metroSkeleton(root) {
    root.innerHTML = `
      <div class="sx-bar">
        <button class="btn sm go" data-act="mStart" data-run="${METRO}">Start</button>
        <button class="btn sm" data-act="tap">Tap tempo</button>
      </div>
      <div class="sx-split">
        <div class="sx-main">
          <div class="beats" data-viz="beats"></div>
          <p class="muted hint">Click a number to cycle strong, weak, or off.</p>
        </div>
        <div class="sx-side">
          <div class="row">${pairHTML('bpm', 30, 300, 1, M.bpm, 'Tempo (BPM)')}</div>
          <div class="row tight"><span class="muted">Beats per bar (top number)</span>
            <div class="chips notes" data-role="bpb"></div></div>
          <div class="row tight"><span class="muted">Beat unit (bottom number)</span>
            <div class="chips notes" data-role="den"></div></div>
          <div class="row tight"><span class="muted">Subdivide</span>
            <div class="chips" data-role="sub"></div></div>
        </div>
      </div>`;
  }

  function metroUpdate(root) {
    const bpbBox = root.querySelector('[data-role="bpb"]');
    if (bpbBox) {
      bpbBox.innerHTML = [2, 3, 4, 5, 6, 7, 8].map((n) => (
        `<button class="chip${n === M.bpb ? ' on' : ''}" data-act="bpb" data-v="${n}">${n}</button>`
      )).join('');
    }
    const denBox = root.querySelector('[data-role="den"]');
    if (denBox) {
      denBox.innerHTML = DENS.map((n) => (
        `<button class="chip${n === M.den ? ' on' : ''}" data-act="den" data-v="${n}">${n}</button>`
      )).join('');
    }
    const subBox = root.querySelector('[data-role="sub"]');
    if (subBox) {
      subBox.innerHTML = SUBS.map(([n, label]) => (
        `<button class="chip${n === M.sub ? ' on' : ''}" data-act="sub" data-v="${n}">${label}</button>`
      )).join('');
    }
    ensureStates();
    const beats = root.querySelector('[data-viz="beats"]');
    if (beats) {
      beats.innerHTML = M.states.map((st, i) => (
        `<button class="mcell ${st}" data-act="cell" data-i="${i}" aria-label="Beat ${i + 1}, ${st}">${i + 1}</button>`
      )).join('');
    }
  }

  function click(freq, level, t) {
    AT.tone(METRO, 'sine', freq, t, 0.06, level, 0.002, 0.04);
  }

  function metroTick() {
    const c = AT.ctx;
    if (!M.running || !c) return;
    const horizon = c.currentTime + 0.12;
    while (M.next < horizon) {
      const isBeat = M.step % M.sub === 0;
      const beat = Math.floor(M.step / M.sub) % M.bpb;
      const st = (M.states && M.states[beat]) || 'weak';
      if (st !== 'off') {
        if (isBeat && st === 'strong') click(1760, 0.5, M.next);
        else if (isBeat) click(1200, 0.3, M.next);
        else click(860, 0.12, M.next);
      }
      if (isBeat) M.queue.push({ t: M.next, beat });
      M.step = (M.step + 1) % (M.bpb * M.sub);
      // Tempo counts quarter notes, so a beat unit of 8 makes each beat half as long.
      M.next += (4 / M.den) * 60 / (M.bpm * M.sub);
    }
  }

  function metroStart() {
    const c = AT.ensureAudio();
    AT.halt(METRO);
    M.running = true;
    M.step = 0;
    M.next = c.currentTime + 0.05;
    M.t0 = M.next;
    ensureStates();
    M.queue = [];
    M.cur = -1;
    AT.every(METRO, 25, metroTick);
  }

  function tap() {
    const now = performance.now();
    if (M.taps.length && now - M.taps[M.taps.length - 1] > 2500) M.taps = [];
    M.taps.push(now);
    if (M.taps.length > 6) M.taps.shift();
    if (M.taps.length >= 2) {
      const gaps = [];
      for (let i = 1; i < M.taps.length; i++) gaps.push(M.taps[i] - M.taps[i - 1]);
      const avg = gaps.reduce((s, x) => s + x, 0) / gaps.length;
      M.bpm = Math.min(300, Math.max(30, Math.round(60000 / avg)));
    }
  }

  // Highlights the beat that is sounding now, read from the audio clock.
  function metroFrame() {
    const c = AT.ctx;
    if (!c) return;
    while (M.queue.length && M.queue[0].t <= c.currentTime) M.cur = M.queue.shift().beat;
    document.querySelectorAll('.mcell').forEach((el, i) => el.classList.toggle('on', i === M.cur && M.running));
  }

  AT.define({
    id: 'metro',
    title: 'Metronome',
    wide: false,
    mount(root) {
      metroSkeleton(root);
      root.addEventListener('click', (e) => {
        const b = e.target.closest('[data-act]');
        if (!b) return;
        const act = b.dataset.act;
        if (act === 'mStart') metroStart();
        else if (act === 'tap') tap();
        else if (act === 'bpb') M.bpb = +b.dataset.v;
        else if (act === 'sub') M.sub = +b.dataset.v;
        else if (act === 'den') M.den = +b.dataset.v;
        else if (act === 'cell') { ensureStates(); const i = +b.dataset.i; M.states[i] = NEXT_STATE[M.states[i]] || 'weak'; }
        AT.refresh();
      });
      root.addEventListener('input', (e) => {
        if (e.target.dataset.pair !== 'bpm') return;
        const v = +e.target.value;
        if (!(v >= 30 && v <= 300)) return;
        M.bpm = v;
        syncPair(root, 'bpm', v, e.target);
      });
      metroUpdate(root);
    },
    update: metroUpdate,
    serialize() { return { bpm: M.bpm, bpb: M.bpb, den: M.den, sub: M.sub }; },
    restore(o) {
      if (!o) return;
      AT.halt(METRO);
      const bpm = +o.bpm, bpb = Math.round(+o.bpb), sub = Math.round(+o.sub), den = Math.round(+o.den);
      M.bpm = bpm >= 30 && bpm <= 300 ? bpm : 96;
      M.bpb = bpb >= 2 && bpb <= 8 ? bpb : 4;
      M.den = DENS.includes(den) ? den : 4;
      M.sub = [1, 2, 3, 4].includes(sub) ? sub : 1;
    },
    reset() { AT.halt(METRO); M.bpm = 96; M.bpb = 4; M.den = 4; M.sub = 1; M.taps = []; M.states = null; }
  });

  // Frame hooks for the animated pieces. They find their canvases on the page each time.
  AT.onFrame(() => {
    const beatCv = document.querySelector('[data-viz="beatWave"]');
    if (beatCv && B.live) drawBeatWave(beatCv);
    const polyCv = document.querySelector('[data-viz="poly"]');
    if (polyCv && P.running) drawPoly(polyCv, AT.ctx ? AT.ctx.currentTime : 0);
    metroFrame();
  });
})();
