/* Section: Tuner. Listens through the microphone (YIN pitch detection), shows a cents dial,
   has instrument presets and a reference tone. The mic stays off unless you press Listen. */
(function () {
  'use strict';
  const AT = window.AT;
  const T = AT.theory;
  const esc = AT.esc;
  const GROUP = 'tuner';
  const REF = 'tunerRef';
  const PRESETS = [
    { id: 'chromatic', name: 'Chromatic', strings: null },
    { id: 'guitar', name: 'Guitar', strings: [['E2', 40], ['A2', 45], ['D3', 50], ['G3', 55], ['B3', 59], ['E4', 64]] },
    { id: 'bass', name: 'Bass', strings: [['E1', 28], ['A1', 33], ['D2', 38], ['G2', 43]] },
    { id: 'ukulele', name: 'Ukulele', strings: [['G4', 67], ['C4', 60], ['E4', 64], ['A4', 69]] },
    { id: 'violin', name: 'Violin', strings: [['G3', 55], ['D4', 62], ['A4', 69], ['E5', 76]] },
    { id: 'cello', name: 'Cello', strings: [['C2', 36], ['G2', 43], ['D3', 50], ['A3', 57]] }
  ];

  const TU = {
    listening: false, stream: null, src: null, an: null, buf: null,
    preset: 'chromatic', target: -1, ref: 440, refOn: false,
    hz: 0, clarity: 0, recent: [], frame: 0, status: '', smoothCents: 0
  };

  // Halting the tuner stops the microphone and the reference tone together.
  AT.group(GROUP).onHalt = () => { stopMic(); AT.halt(REF); };
  AT.group(REF).onHalt = () => { TU.refOn = false; };

  /* ---------- microphone ---------- */
  async function startMic() {
    if (AT.markUse) AT.markUse(); // a tone or mic started: a real use, so today counts for the streak
    const c = AT.ensureAudio();
    if (!(navigator.mediaDevices && navigator.mediaDevices.getUserMedia)) throw new Error('no mic api');
    const stream = await navigator.mediaDevices.getUserMedia({
      audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false }
    });
    const src = c.createMediaStreamSource(stream);
    const an = c.createAnalyser();
    an.fftSize = 4096;
    src.connect(an); // not connected to the speakers, so no feedback loop
    TU.stream = stream;
    TU.src = src;
    TU.an = an;
    TU.buf = new Float32Array(an.fftSize);
    TU.listening = true;
    TU.status = 'Listening. Play one note at a time.';
  }

  function stopMic() {
    if (TU.stream) TU.stream.getTracks().forEach((t) => t.stop());
    if (TU.src) { try { TU.src.disconnect(); } catch (e) { /* gone */ } }
    TU.stream = null; TU.src = null; TU.an = null; TU.buf = null;
    TU.listening = false;
    TU.hz = 0;
    TU.recent = [];
  }

  async function toggleListen() {
    if (TU.listening) { stopMic(); TU.status = 'Microphone off.'; return; }
    try {
      await startMic();
    } catch (e) {
      console.error(e);
      TU.status = 'Microphone is blocked in this preview. It works once MEH runs on its own domain, after you allow the mic.';
      AT.toast('Microphone unavailable here');
    }
  }

  /* ---------- pitch detection (YIN) ---------- */
  function detectPitch(buf, sr) {
    const W = 1024;
    let rms = 0;
    for (let i = 0; i < W; i++) rms += buf[i] * buf[i];
    rms = Math.sqrt(rms / W);
    if (rms < 0.01) return null;
    const minTau = Math.max(2, Math.floor(sr / 1100));
    const maxTau = Math.min(Math.floor(sr / 40), W - 1);
    const d = new Float32Array(maxTau + 1);
    for (let tau = 1; tau <= maxTau; tau++) {
      let s = 0;
      for (let i = 0; i < W; i++) { const df = buf[i] - buf[i + tau]; s += df * df; }
      d[tau] = s;
    }
    const cm = new Float32Array(maxTau + 1);
    cm[0] = 1;
    let run = 0;
    for (let tau = 1; tau <= maxTau; tau++) {
      run += d[tau];
      cm[tau] = run > 0 ? (d[tau] * tau) / run : 1;
    }
    let tau = -1;
    for (let t = minTau; t <= maxTau; t++) {
      if (cm[t] < 0.12) {
        while (t + 1 <= maxTau && cm[t + 1] < cm[t]) t++;
        tau = t;
        break;
      }
    }
    if (tau < 0) {
      let best = minTau;
      for (let t = minTau; t <= maxTau; t++) if (cm[t] < cm[best]) best = t;
      if (cm[best] < 0.35) tau = best; else return null;
    }
    const x0 = cm[tau - 1], x1 = cm[tau], x2 = tau + 1 <= maxTau ? cm[tau + 1] : cm[tau];
    const denom = x0 - 2 * x1 + x2;
    const shift = denom !== 0 ? (x0 - x2) / (2 * denom) : 0;
    const hz = sr / (tau + shift);
    return { hz, clarity: 1 - x1 };
  }

  // Median of the last few readings keeps the display steady.
  function smoothed() {
    if (!TU.recent.length) return 0;
    const s = TU.recent.slice().sort((a, b) => a - b);
    return s[Math.floor(s.length / 2)];
  }

  function readMic() {
    if (!TU.listening || !TU.an || !AT.ctx) return;
    TU.an.getFloatTimeDomainData(TU.buf);
    const r = detectPitch(TU.buf, AT.ctx.sampleRate);
    if (r && r.hz >= 25 && r.hz <= 2000) {
      TU.recent.push(r.hz);
      if (TU.recent.length > 5) TU.recent.shift();
      TU.hz = smoothed();
      TU.clarity = r.clarity;
    } else if (!r) {
      TU.recent = [];
      TU.hz = 0;
      TU.clarity = 0;
    }
  }

  // Cents from the chosen target (a string) or from the nearest equal-tempered note.
  function readout() {
    const ref = TU.ref;
    if (!TU.hz) return null;
    const preset = PRESETS.find((p) => p.id === TU.preset);
    if (preset && preset.strings && TU.target >= 0) {
      const [label, midi] = preset.strings[TU.target];
      const target = AT.hzFromMidi(midi, ref);
      const c = 1200 * Math.log2(TU.hz / target);
      return { big: label, sub: 'Target ' + target.toFixed(2) + ' Hz', cents: c, hz: TU.hz };
    }
    const n = T.noteOf(TU.hz, ref);
    return { big: n.name, sub: T.pcName(n.pc), cents: n.cents, hz: TU.hz };
  }

  /* ---------- drawing ---------- */
  const ARC = 0.98;
  const angleOf = (c) => -Math.PI / 2 + (Math.max(-50, Math.min(50, c)) / 50) * ARC;

  function drawDial(cv, info, now) {
    const { g, w, h } = AT.fitCanvas(cv);
    const p = AT.pal();
    g.clearRect(0, 0, w, h);
    const cx = w / 2, cy = h * 0.9, R = Math.min(w * 0.44, h * 0.84);

    // Track
    g.lineCap = 'round';
    g.strokeStyle = p.line;
    g.lineWidth = 18;
    g.beginPath(); g.arc(cx, cy, R, angleOf(-50), angleOf(50)); g.stroke();

    // In-tune window
    g.strokeStyle = p.ok;
    g.globalAlpha = 0.85;
    g.beginPath(); g.arc(cx, cy, R, angleOf(-5), angleOf(5)); g.stroke();
    g.globalAlpha = 1;

    // Ticks
    for (let c = -50; c <= 50; c += 5) {
      const a = angleOf(c), major = c % 10 === 0;
      const r0 = R - (major ? 30 : 22), r1 = R - 12;
      g.strokeStyle = major ? p.text : p.dim;
      g.lineWidth = major ? 2 : 1.2;
      g.beginPath();
      g.moveTo(cx + Math.cos(a) * r0, cy + Math.sin(a) * r0);
      g.lineTo(cx + Math.cos(a) * r1, cy + Math.sin(a) * r1);
      g.stroke();
    }

    const live = info && TU.listening;
    const c = live ? info.cents : 0;
    const abs = Math.abs(c);
    const col = !live ? p.dim : abs <= 5 ? p.ok : abs <= 15 ? p.warn : p.bad;

    // Pulsing rings when in tune
    if (live && abs <= 5) {
      for (let k = 0; k < 3; k++) {
        const ph = ((now * 0.9 + k / 3) % 1);
        g.strokeStyle = p.ok;
        g.globalAlpha = (1 - ph) * 0.35;
        g.lineWidth = 2;
        g.beginPath(); g.arc(cx, cy, 20 + ph * 60, 0, 2 * Math.PI); g.stroke();
      }
      g.globalAlpha = 1;
    }

    // Needle
    const a = angleOf(c);
    g.shadowColor = col;
    g.shadowBlur = live ? 16 : 0;
    g.strokeStyle = col;
    g.lineWidth = 3.5;
    g.beginPath();
    g.moveTo(cx, cy);
    g.lineTo(cx + Math.cos(a) * (R - 6), cy + Math.sin(a) * (R - 6));
    g.stroke();
    g.shadowBlur = 0;
    g.fillStyle = col;
    g.beginPath(); g.arc(cx, cy, 9, 0, 2 * Math.PI); g.fill();
    g.fillStyle = p.panel;
    g.beginPath(); g.arc(cx, cy, 3.5, 0, 2 * Math.PI); g.fill();
    g.lineCap = 'butt';
  }

  function tunerFrame(now) {
    const cvs = document.querySelectorAll('[data-viz="tuner"]');
    if (!cvs.length) return;
    TU.frame++;
    if (TU.listening && TU.frame % 2 === 0) readMic();
    const info = readout();
    cvs.forEach((cv) => drawDial(cv, info, now));
    const root = document.querySelector('[data-section="tuner"] .body');
    if (!root) return;
    const big = root.querySelector('[data-role="note"]');
    const hz = root.querySelector('[data-role="hz"]');
    const cents = root.querySelector('[data-role="cents"]');
    const sub = root.querySelector('[data-role="sub"]');
    if (info) {
      big.textContent = info.big;
      hz.textContent = info.hz.toFixed(2) + ' Hz';
      const c = Math.round(info.cents);
      const word = Math.abs(c) <= 5 ? 'In tune' : c < 0 ? 'Flat, ' + Math.abs(c) + ' cents' : 'Sharp, ' + c + ' cents';
      cents.textContent = word;
      if (sub) sub.textContent = info.sub;
    } else {
      big.textContent = TU.listening ? '–' : 'Off';
      hz.textContent = '— Hz';
      cents.textContent = TU.listening ? 'Play one note' : 'Press Listen to start';
      if (sub) sub.textContent = '';
    }
    const st = root.querySelector('[data-role="status"]');
    if (st) st.textContent = TU.status;
  }

  /* ---------- section ---------- */
  function stringsHTML() {
    const preset = PRESETS.find((p) => p.id === TU.preset);
    if (!preset || !preset.strings) return '<p class="muted">Chromatic reads the nearest note. Pick an instrument to tune to its strings.</p>';
    return preset.strings.map(([label, midi], i) => (
      `<button class="chip${i === TU.target ? ' on' : ''}" data-act="string" data-i="${i}" title="${esc(label)}">${esc(label)} · ${AT.hzFromMidi(midi, TU.ref).toFixed(1)} Hz</button>`
    )).join('');
  }

  function update(root) {
    const lb = root.querySelector('[data-act="listen"]');
    if (lb) lb.textContent = TU.listening ? 'Stop listening' : 'Listen';
    const rb = root.querySelector('[data-act="ref"]');
    if (rb) rb.textContent = TU.refOn ? 'Stop reference' : 'Play reference A';
    const sb = root.querySelector('[data-role="strings"]');
    if (sb) sb.innerHTML = stringsHTML();
    const pre = root.querySelector('[data-role="preset"]');
    if (pre && pre.value !== TU.preset) pre.value = TU.preset;
    const refIn = root.querySelector('[data-role="ref"]');
    if (refIn && +refIn.value !== TU.ref) refIn.value = TU.ref;
    const cv = root.querySelector('[data-viz="tuner"]');
    if (cv) drawDial(cv, readout(), performance.now() / 1000);
  }

  AT.define({
    id: 'tuner',
    title: 'Tuner',
    wide: false,
    mount(root) {
      root.innerHTML = `
        <div class="sx-bar">
          <button class="btn sm go" data-act="listen">Listen</button>
          <button class="btn sm warn" data-halt="${GROUP}">Halt</button>
          <label class="field">Instrument
            <select class="sel" data-role="preset">
              ${PRESETS.map((p) => `<option value="${p.id}">${esc(p.name)}</option>`).join('')}
            </select></label>
          <label class="field">A4 = <input type="number" data-role="ref" min="390" max="490" step="0.1" value="${TU.ref}"> Hz</label>
        </div>
        <div class="tuner-layout">
          <div class="tuner-stage">
            <canvas class="disp" data-viz="tuner" height="250"></canvas>
            <div class="tuner-readout">
              <div class="big" data-role="note">Off</div>
              <div class="hz" data-role="hz">— Hz</div>
              <div class="muted" data-role="sub"></div>
              <div class="muted" data-role="cents">Press Listen to start</div>
            </div>
          </div>
          <div class="side-card">
            <h4>Strings</h4>
            <div class="chips" data-role="strings"></div>
            <h4>Reference</h4>
            <div class="row tight">
              <button class="btn sm" data-act="ref">Play reference A</button>
            </div>
            <p class="muted" data-role="status"></p>
          </div>
        </div>`;
      root.addEventListener('click', (e) => {
        const b = e.target.closest('[data-act]');
        if (!b) return;
        const act = b.dataset.act;
        if (act === 'listen') toggleListen().then(() => AT.refresh());
        else if (act === 'string') {
          const i = +b.dataset.i;
          TU.target = TU.target === i ? -1 : i;
        } else if (act === 'ref') {
          if (TU.refOn) AT.halt(REF);
          else {
            const c = AT.ensureAudio();
            AT.tone(REF, 'sine', TU.ref, c.currentTime + 0.02, 2.5, 0.2);
            TU.refOn = true;
            AT.later(REF, 2500, () => { TU.refOn = false; AT.refresh(); });
          }
        }
        AT.refresh();
      });
      root.addEventListener('change', (e) => {
        if (e.target.dataset.role === 'preset') {
          TU.preset = e.target.value;
          TU.target = -1;
        }
        AT.refresh();
      });
      root.addEventListener('input', (e) => {
        if (e.target.dataset.role === 'ref') {
          const v = +e.target.value;
          if (v >= 390 && v <= 490) { TU.ref = v; update(root); }
        }
      });
      update(root);
    },
    update,
    serialize() { return { preset: TU.preset, target: TU.target, ref: TU.ref }; },
    restore(o) {
      if (!o) return;
      AT.halt(GROUP);
      TU.preset = PRESETS.some((p) => p.id === o.preset) ? o.preset : 'chromatic';
      const t = Math.round(+o.target);
      TU.target = Number.isFinite(t) ? t : -1;
      const r = +o.ref;
      TU.ref = r >= 390 && r <= 490 ? r : 440;
    },
    reset() { AT.halt(GROUP); AT.halt(REF); TU.preset = 'chromatic'; TU.target = -1; TU.ref = 440; TU.status = ''; }
  });

  AT.onFrame(tunerFrame);
})();
