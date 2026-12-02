/* Sections: Intervals (equal vs just), Equal divisions (EDO), Scale modes.
   All sound goes through the wave chosen in the Tone generator. */
(function () {
  'use strict';
  const AT = window.AT;
  const T = AT.theory;
  const esc = AT.esc;
  const G_INT = 'intervals', G_EDO = 'tuning', G_MODE = 'modes';
  const wave = () => (AT.toneWave ? AT.toneWave() : 'sine');

  // Nearest just interval (within an octave) to a size in cents.
  function nearestJust(cents) {
    let best = null;
    T.JUST.forEach((e) => {
      const c = T.cents(e.n / e.d);
      const dd = Math.abs(c - cents);
      if (!best || dd < best.dd) best = { e, dd, off: cents - c };
    });
    return best;
  }

  /* =========================================================
     INTERVALS
     ========================================================= */
  const I = { just: false, root: 440 };

  function intervalsSkeleton(root) {
    root.innerHTML = `
      <div class="sx-bar">
        <div class="seg">
          <button data-act="just" data-v="1">Just</button>
          <button data-act="just" data-v="0">Equal</button>
        </div>
        <label class="field">Root (Hz)
          <input type="number" data-role="root" value="${I.root}" min="20" max="5000" step="0.01"></label>
        <button class="btn sm" data-act="ladder">Play ladder</button>
        ${AT.instrSeg(G_INT)}
        <button class="btn sm warn" data-halt="${G_INT}">Halt</button>
      </div>
      <canvas class="disp" data-role="ladder" height="320"></canvas>
      <div class="sx-cards" data-role="cards"></div>
      <div class="explain-row"><details class="math"><summary>The math</summary>
        <div class="mathbox">
          <p>Just top note = root × n ÷ d</p>
          <p>Equal top note = root × 2^(semitones ÷ 12)</p>
          <p>Gap in cents = 1200 × log₂(just ÷ equal)</p>
        </div>
      </details><details class="teach"><summary>Teach me</summary><div class="teachbox"><h4>What is this?</h4>
<p>A keyboard splits each octave into 12 equal steps. That is equal temperature. Every interval is a little bit off from a pure one, so the keyboard is a deal everyone agrees to.</p>
<h4>Pure intervals</h4>
<p>Just intonation uses simple fractions. A perfect fifth is 3 to 2, so it sounds locked in. The ladder shows each interval as a row. Each dot is where the pure and equal versions land.</p>
<h4>Try this</h4>
<ol><li>Pick the perfect fifth row and play the pure note, then the equal one.</li><li>Listen for the pure one to sit still while the equal one wobbles.</li><li>The gap is in cents. 100 cents is one semitone, so a gap of 2 cents is nearly invisible.</li></ol></div></details></div>`;
  }

  function drawLadder(root) {
    const cv = root.querySelector('[data-role="ladder"]');
    if (!cv) return;
    const { g, w, h } = AT.fitCanvas(cv);
    const p = AT.pal();
    g.clearRect(0, 0, w, h);
    const left = 120, right = 22, top = 30, bottom = 26;
    const rowH = (h - top - bottom) / T.JUST.length;
    const xOf = (c) => left + (c / 1200) * (w - left - right);

    g.font = '11px system-ui, sans-serif';
    g.strokeStyle = p.line;
    g.lineWidth = 1;
    g.fillStyle = p.dim;
    g.textAlign = 'center';
    for (let c = 0; c <= 1200; c += 200) {
      g.beginPath(); g.moveTo(xOf(c), top - 8); g.lineTo(xOf(c), h - bottom); g.stroke();
      g.fillText(c + '¢', xOf(c), h - 8);
    }
    g.textAlign = 'left';

    // Legend
    g.fillStyle = p.accent; g.beginPath(); g.arc(left, 12, 4.5, 0, 2 * Math.PI); g.fill();
    g.fillStyle = p.text; g.fillText('Just', left + 10, 16);
    g.strokeStyle = p.dim; g.lineWidth = 1.5; g.beginPath(); g.arc(left + 62, 12, 4.5, 0, 2 * Math.PI); g.stroke();
    g.fillStyle = p.text; g.fillText('Equal', left + 72, 16);

    T.JUST.forEach((e, i) => {
      const y = top + i * rowH + rowH / 2;
      const jc = T.cents(e.n / e.d), ec = e.semi * 100;
      const active = I.just ? 'just' : 'equal';
      g.strokeStyle = p.accent2; g.globalAlpha = 0.55; g.lineWidth = 2.5;
      g.beginPath(); g.moveTo(xOf(jc), y); g.lineTo(xOf(ec), y); g.stroke();
      g.globalAlpha = 1;

      g.strokeStyle = p.dim; g.lineWidth = 1.5;
      g.beginPath(); g.arc(xOf(ec), y, active === 'equal' ? 6 : 4.5, 0, 2 * Math.PI); g.stroke();
      g.fillStyle = active === 'just' ? p.accent : p.dim;
      g.beginPath(); g.arc(xOf(jc), y, active === 'just' ? 6 : 4.5, 0, 2 * Math.PI); g.fill();

      g.fillStyle = p.text;
      g.textAlign = 'right';
      g.font = '600 12px system-ui, sans-serif';
      g.fillText(e.name, left - 12, y + 4);
      g.textAlign = 'left';
    });
  }

  function intervalsUpdate(root) {
    root.querySelectorAll('[data-act="just"]').forEach((b) => {
      b.classList.toggle('on', (b.dataset.v === '1') === I.just);
    });
    const cards = root.querySelector('[data-role="cards"]');
    if (cards) {
      cards.innerHTML = T.JUST.map((e) => {
        const hz = T.intervalHz(I.root, e, I.just);
        return `<button class="sx-card" data-act="play" data-semi="${e.semi}" title="${esc(e.name)}">
          <b>${esc(e.name)}</b><span>${e.short}</span><small>${hz.toFixed(2)} Hz</small></button>`;
      }).join('');
    }
    drawLadder(root);
  }

  function playInterval(semi) {
    const e = T.JUST[semi];
    const top = T.intervalHz(I.root, e, I.just);
    const t = AT.ensureAudio().currentTime + 0.02;
    AT.voice(G_INT, I.root, t, 2.2, 0.16);
    AT.voice(G_INT, top, t, 2.2, 0.16);
  }

  function playLadder() {
    const base = AT.ensureAudio().currentTime + 0.05;
    T.JUST.forEach((e, i) => {
      const top = T.intervalHz(I.root, e, I.just);
      AT.voice(G_INT, I.root, base + i * 1.0, 0.92, 0.14);
      AT.voice(G_INT, top, base + i * 1.0, 0.92, 0.14);
    });
  }

  AT.define({
    id: 'intervals',
    title: 'Intervals',
    wide: false,
    mount(root) {
      intervalsSkeleton(root);
      root.addEventListener('click', (e) => {
        const b = e.target.closest('[data-act]');
        if (!b) return;
        if (b.dataset.act === 'just') I.just = b.dataset.v === '1';
        else if (b.dataset.act === 'play') playInterval(+b.dataset.semi);
        else if (b.dataset.act === 'ladder') playLadder();
        AT.refresh();
      });
      root.addEventListener('input', (e) => {
        if (e.target.dataset.role === 'root') {
          const v = +e.target.value;
          if (v >= 20 && v <= 5000) { I.root = v; intervalsUpdate(root); }
        }
      });
      intervalsUpdate(root);
    },
    update: intervalsUpdate,
    serialize() { return { just: I.just, root: I.root }; },
    restore(o) {
      if (!o) return;
      AT.halt(G_INT);
      I.just = o.just === true;
      const r = +o.root;
      I.root = r >= 20 && r <= 5000 ? r : 440;
    },
    reset() { AT.halt(G_INT); I.just = false; I.root = 440; }
  });
  AT.group(G_INT);

  /* =========================================================
     EQUAL DIVISIONS (EDO)
     ========================================================= */
  const E = { N: 12, start: 440, shift: 0 };

  function edoSkeleton(root) {
    root.innerHTML = `
      <div class="sx-bar">
        <label class="field">Steps per octave
          <input type="number" data-role="N" min="1" max="72" step="1" value="${E.N}"></label>
        <input type="range" class="sx-grow" data-role="Nr" min="1" max="72" step="1" value="${E.N}">
        <label class="field">Start (Hz)
          <input type="number" data-role="start" min="20" max="5000" step="0.01" value="${E.start}"></label>
        <button class="btn sm" data-act="edoAuto">Auto 440</button>
        <button class="btn sm go" data-act="edoPlay">Play octave</button>
        ${AT.instrSeg(G_EDO)}
        <button class="btn sm warn" data-halt="${G_EDO}">Halt</button>
      </div>
      <div class="sx-slide">
        <span class="muted">Slide the start by steps</span>
        <input type="range" data-role="shift" min="-24" max="24" step="1" value="${E.shift}">
        <output data-role="shiftOut">${E.shift}</output>
      </div>
      <div class="steps sx-wrap" data-role="steps"></div>
      <div class="explain-row"><details class="math"><summary>The math</summary>
        <div class="mathbox">
          <p>Step k frequency = start × 2^(k ÷ N)</p>
          <p>One step = 1200 ÷ N cents</p>
          <p>"≈" shows the closest just interval and how many cents it is off</p>
        </div>
      </details><details class="teach"><summary>Teach me</summary><div class="teachbox"><h4>What is this?</h4>
<p>Equal divisions cut the octave into a set number of equal steps. Twelve steps is the piano. Nineteen or thirty-one steps are finer, and some musicians use them to get closer to pure intervals.</p>
<h4>How big is a step?</h4>
<p>Divide 1200 cents by the number of steps. Nineteen steps is about 63 cents each, so each step is smaller than a piano semitone.</p>
<h4>Try this</h4>
<ol><li>Leave N at 12 and play the whole ladder. These are the notes you already know.</li><li>Change N to 19 and play it again. The steps sound closer together.</li><li>Look for a ≈ mark. It tells you which pure interval a step lands near, and how far off it is.</li></ol></div></details></div>`;
  }

  const edoStart = () => E.start * Math.pow(2, E.shift / E.N);

  function edoUpdate(root) {
    const box = root.querySelector('[data-role="steps"]');
    if (!box) return;
    const f0 = edoStart();
    const parts = [];
    for (let k = 0; k <= E.N; k++) {
      const f = f0 * Math.pow(2, k / E.N);
      const cents = (1200 * k) / E.N;
      let label, cls = 'w';
      if (E.N === 12) {
        const n = T.noteOf(f, AT.config.anchor);
        label = n.name;
        cls = T.isBlack(n.pc) ? 'h' : 'w';
      } else {
        label = 'Step ' + k;
      }
      if (k === 0) cls += ' a';
      const near = nearestJust(cents % 1200);
      const off = Math.round(near.off);
      parts.push(
        `<button class="step ${cls}" data-act="edoOne" data-k="${k}">
          <b>${esc(label)}</b>
          <small>${f.toFixed(2)} Hz</small>
          <small class="sx-dim">${Math.round(cents)}¢ ≈ ${near.e.short} ${off >= 0 ? '+' : ''}${off}¢</small>
        </button>`
      );
    }
    box.innerHTML = parts.join('');
  }

  function playEdoStep(k) {
    const f = edoStart() * Math.pow(2, k / E.N);
    AT.voice(G_EDO, f, AT.ensureAudio().currentTime + 0.02, 0.9, 0.16);
  }

  function playEdoOctave() {
    const base = AT.ensureAudio().currentTime + 0.05, f0 = edoStart();
    for (let k = 0; k <= E.N; k++) {
      AT.voice(G_EDO, f0 * Math.pow(2, k / E.N), base + k * 0.3, 0.32, 0.16);
    }
  }

  function setN(v, root) {
    const n = Math.round(v);
    if (!(n >= 1 && n <= 72)) return;
    E.N = n;
    const a = root.querySelector('[data-role="N"]'), b = root.querySelector('[data-role="Nr"]');
    if (a && +a.value !== n) a.value = n;
    if (b && +b.value !== n) b.value = n;
  }

  AT.define({
    id: 'tuning',
    title: 'Equal divisions',
    wide: false,
    mount(root) {
      edoSkeleton(root);
      root.addEventListener('click', (e) => {
        const b = e.target.closest('[data-act]');
        if (!b) return;
        if (b.dataset.act === 'edoOne') playEdoStep(+b.dataset.k);
        else if (b.dataset.act === 'edoPlay') playEdoOctave();
        else if (b.dataset.act === 'edoAuto') { E.start = 440; E.shift = 0; syncControls(root); }
        AT.refresh();
      });
      root.addEventListener('input', (e) => {
        const t = e.target, role = t.dataset.role;
        if (role === 'N') { setN(+t.value, root); }
        else if (role === 'Nr') { setN(+t.value, root); }
        else if (role === 'start') { const v = +t.value; if (v >= 20 && v <= 5000) E.start = v; }
        else if (role === 'shift') { E.shift = +t.value; const o = root.querySelector('[data-role="shiftOut"]'); if (o) o.textContent = E.shift; }
        edoUpdate(root);
      });
      edoUpdate(root);
    },
    update: edoUpdate,
    serialize() { return { N: E.N, start: E.start, shift: E.shift }; },
    restore(o) {
      if (!o) return;
      AT.halt(G_EDO);
      const n = Math.round(+o.N);
      E.N = n >= 1 && n <= 72 ? n : 12;
      const s = +o.start;
      E.start = s >= 20 && s <= 5000 ? s : 440;
      const sh = Math.round(+o.shift);
      E.shift = sh >= -24 && sh <= 24 ? sh : 0;
    },
    reset() { AT.halt(G_EDO); E.N = 12; E.start = 440; E.shift = 0; }
  });
  AT.group(G_EDO);

  function syncControls(root) {
    const set = (role, v) => { const el = root.querySelector('[data-role="' + role + '"]'); if (el) el.value = v; };
    set('N', E.N); set('Nr', E.N); set('start', E.start); set('shift', E.shift);
    const o = root.querySelector('[data-role="shiftOut"]'); if (o) o.textContent = E.shift;
  }

  /* =========================================================
     SCALE MODES
     ========================================================= */
  const M = { root: 9, mode: 'major' };
  const scaleDef = () => T.SCALES.find((s) => s.id === M.mode) || T.SCALES[0];
  const W_PC = [0, 2, 4, 5, 7, 9, 11];
  const B_KEYS = [{ pc: 1, after: 0 }, { pc: 3, after: 1 }, { pc: 6, after: 3 }, { pc: 8, after: 4 }, { pc: 10, after: 5 }];

  function modesSkeleton(root) {
    const groups = {};
    T.SCALES.forEach((s) => { (groups[s.group] = groups[s.group] || []).push(s); });
    const opts = Object.keys(groups).map((g) => (
      `<optgroup label="${esc(g)}">` + groups[g].map((s) => `<option value="${s.id}">${esc(s.name)}</option>`).join('') + '</optgroup>'
    )).join('');
    root.innerHTML = `
      <div class="sx-bar">
        <label class="field">Mode
          <select class="sel" data-role="mode">${opts}</select></label>
        <button class="btn sm go" data-act="modePlay">Play up</button>
        ${AT.instrSeg(G_MODE)}
        <button class="btn sm warn" data-halt="${G_MODE}">Halt</button>
      </div>
      <div class="chips" data-role="roots"></div>
      <div class="sx-formula" data-role="formula"></div>
      <canvas class="disp" data-role="keys" height="170"></canvas>
      <div class="steps sx-wrap" data-role="notes"></div>
      <div class="explain-row"><details class="math"><summary>The math</summary>
        <div class="mathbox">
          <p>W = whole step (2 semitones), H = half step (1), A = augmented second (3)</p>
          <p>Note k = root + the running sum of the steps up to k</p>
        </div>
      </details><details class="teach"><summary>Teach me</summary><div class="teachbox"><h4>What is this?</h4>
<p>A scale is a set of notes. A mode is the same set of notes, started from a different home note. Every mode has its own feeling.</p>
<h4>Counting the steps</h4>
<p>W is a whole step, two semitones. H is a half step, one semitone. A is a bigger jump of three semitones. Major is W W H W W W H. Read the pattern from any note and you get a scale.</p>
<h4>Try this</h4>
<ol><li>Play the major mode from C, which uses only the white keys.</li><li>Play Dorian. Same notes as major, but starting on D.</li><li>Notice the home note. That one note is what changes the mood.</li></ol></div></details></div>`;
    root.querySelector('[data-role="mode"]').value = M.mode;
  }

  function drawKeys(root) {
    const cv = root.querySelector('[data-role="keys"]');
    if (!cv) return;
    const { g, w, h } = AT.fitCanvas(cv);
    const p = AT.pal();
    const inScale = new Set(T.scaleOffsets(scaleDef().steps).map((o) => T.pc(M.root + o)));
    const rootPc = T.pc(M.root);
    const ww = w / 14, wh = h - 6, bw = ww * 0.6, bh = wh * 0.6;
    g.clearRect(0, 0, w, h);
    for (let i = 0; i < 14; i++) {
      const pc = W_PC[i % 7];
      const x = i * ww;
      const hit = inScale.has(pc);
      g.fillStyle = pc === rootPc && hit ? p.warn : hit ? p.accent2 : '#ffffff';
      g.strokeStyle = p.line; g.lineWidth = 1;
      g.fillRect(x + 1, 2, ww - 2, wh);
      g.strokeRect(x + 1, 2, ww - 2, wh);
      if (hit) { g.globalAlpha = 0.9; g.fillStyle = pc === rootPc ? p.warn : p.accent; g.fillRect(x + 1, wh - 6, ww - 2, 6); g.globalAlpha = 1; }
    }
    B_KEYS.forEach((b) => {
      for (let oct = 0; oct < 2; oct++) {
        const cx = (oct * 7 + b.after + 1) * ww;
        const hit = inScale.has(b.pc);
        g.fillStyle = b.pc === rootPc && hit ? p.warn : hit ? p.accent : '#23313f';
        g.fillRect(cx - bw / 2, 2, bw, bh);
      }
    });
  }

  function keyFromPoint(cv, x, y) {
    const rect = cv.getBoundingClientRect();
    const w = rect.width, h = rect.height;
    const ww = w / 14, wh = h - 6, bw = ww * 0.6, bh = wh * 0.6;
    if (y < bh + 2) {
      for (let oct = 0; oct < 2; oct++) {
        for (const b of B_KEYS) {
          const cx = (oct * 7 + b.after + 1) * ww;
          if (Math.abs(x - cx) < bw / 2) return { oct, pc: b.pc };
        }
      }
    }
    const i = Math.min(13, Math.max(0, Math.floor(x / ww)));
    return { oct: Math.floor(i / 7), pc: W_PC[i % 7] };
  }

  function modesUpdate(root) {
    const roots = root.querySelector('[data-role="roots"]');
    if (roots) {
      roots.innerHTML = T.SHARP.map((n, pc) => (
        `<button class="chip${pc === T.pc(M.root) ? ' on' : ''}" data-act="root" data-pc="${pc}">${n}</button>`
      )).join('');
    }
    const sc = scaleDef();
    const formula = root.querySelector('[data-role="formula"]');
    if (formula) {
      formula.innerHTML = sc.steps.map((s) => {
        const letter = s === 1 ? 'H' : s === 2 ? 'W' : 'A';
        const cls = s === 1 ? 'h' : s === 2 ? 'w' : 'a';
        return `<div class="step ${cls}"><b>${letter}</b><small>${s}</small></div>`;
      }).join('') + `<span class="sx-letters">${T.stepLetters(sc.steps)}</span>`;
    }
    const notes = root.querySelector('[data-role="notes"]');
    if (notes) {
      const offs = T.scaleOffsets(sc.steps);
      notes.innerHTML = offs.map((o, i) => {
        const pc = T.pc(M.root + o);
        return `<button class="step${T.isBlack(pc) ? ' h' : ' w'}${i === 0 ? ' a' : ''}" data-act="modeOne" data-o="${o}">
          <b>${T.SHARP[pc]}</b><small>${i + 1}</small></button>`;
      }).join('');
    }
    drawKeys(root);
  }

  function playModeNote(offset) {
    const midi = 60 + M.root + offset;
    AT.voice(G_MODE, AT.hzFromMidi(midi), AT.ensureAudio().currentTime + 0.02, 0.9, 0.16);
  }

  function playModeUp() {
    const offs = T.scaleOffsets(scaleDef().steps);
    const base = AT.ensureAudio().currentTime + 0.05;
    offs.forEach((o, i) => {
      AT.voice(G_MODE, AT.hzFromMidi(60 + M.root + o), base + i * 0.3, 0.34, 0.16);
    });
  }

  AT.define({
    id: 'modes',
    title: 'Scale modes',
    wide: false,
    mount(root) {
      modesSkeleton(root);
      root.addEventListener('click', (e) => {
        const b = e.target.closest('[data-act]');
        if (!b) return;
        if (b.dataset.act === 'root') M.root = +b.dataset.pc;
        else if (b.dataset.act === 'modeOne') playModeNote(+b.dataset.o);
        else if (b.dataset.act === 'modePlay') playModeUp();
        AT.refresh();
      });
      root.addEventListener('change', (e) => {
        if (e.target.dataset.role === 'mode') { M.mode = e.target.value; AT.refresh(); }
      });
      const cv = root.querySelector('[data-role="keys"]');
      cv.addEventListener('click', (e) => {
        const r = cv.getBoundingClientRect();
        const k = keyFromPoint(cv, e.clientX - r.left, e.clientY - r.top);
        const midi = 60 + k.oct * 12 + k.pc;
        AT.voice(G_MODE, AT.hzFromMidi(midi), AT.ensureAudio().currentTime + 0.02, 0.8, 0.16);
      });
      modesUpdate(root);
    },
    update: modesUpdate,
    serialize() { return { root: M.root, mode: M.mode }; },
    restore(o) {
      if (!o) return;
      AT.halt(G_MODE);
      const r = Math.round(+o.root);
      M.root = r >= 0 && r < 12 ? r : 9;
      M.mode = T.SCALES.some((s) => s.id === o.mode) ? o.mode : 'major';
    },
    reset() { AT.halt(G_MODE); M.root = 9; M.mode = 'major'; }
  });
  AT.group(G_MODE);
})();
