/* Section: Tuner. Listens through the microphone (McLeod pitch method, js/pitch.js), shows the MEH face and a cents scale,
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
    listening: false, mic: null,
    preset: 'chromatic', target: -1, ref: 440, refOn: false,
    hz: 0, cents: 0, shown: null, recent: [], frame: 0, status: '', note: '', quiet: 0
  };
  const IN_TUNE = 2;      // cents either side that read as in tune (green)
  const CLOSE = 10;       // cents either side that read as close (yellow)

  // Halting the tuner stops the microphone and the reference tone together.
  AT.group(GROUP).onHalt = () => { stopMic(); AT.halt(REF); };
  AT.group(REF).onHalt = () => { TU.refOn = false; };

  /* ---------- microphone ---------- */
  async function startMic() {
    if (AT.markUse) AT.markUse(); // a tone or mic started: a real use, so today counts for the streak
    TU.mic = await AT.pitch.openMic({ fftSize: 8192 });   // a long window: steadier and more precise, down to low E on a bass
    TU.listening = true;
    TU.status = 'Listening. Play one note at a time.';
  }

  function stopMic() {
    if (TU.mic) TU.mic.close();
    TU.mic = null;
    TU.listening = false;
    TU.hz = 0; TU.shown = null; TU.recent = []; TU.note = '';
  }

  async function toggleListen() {
    if (TU.listening) { stopMic(); TU.status = 'Microphone off.'; return; }
    try {
      await startMic();
    } catch (e) {
      console.error(e);
      TU.status = 'The microphone is blocked. Allow it for myearhertz.com in your browser settings, then press Listen again.';
      AT.toast('Allow the microphone to use the tuner');
    }
  }

  /* ---------- reading ---------- */
  // Each reading is precise to well under a cent (McLeod pitch method, js/pitch.js). On top of that the display
  // takes the median of the last five readings (drops stray jumps) and then eases the cents (steady, but quick).
  function readMic() {
    if (!TU.listening || !TU.mic) return;
    const r = TU.mic.read({ minHz: 27, maxHz: 2100 });
    if (!r) {
      // A short gap (between bow strokes, a breath) keeps the last reading; a longer one clears it.
      if (++TU.quiet > 12) { TU.recent = []; TU.hz = 0; TU.shown = null; TU.note = ''; }
      return;
    }
    TU.quiet = 0;
    TU.recent.push(r.hz);
    if (TU.recent.length > 5) TU.recent.shift();
    const s = TU.recent.slice().sort((a, b) => a - b);
    TU.hz = s[Math.floor(s.length / 2)];
  }

  // Cents from the chosen string, or from the nearest equal-tempered note.
  function readout() {
    if (!TU.hz) return null;
    const preset = PRESETS.find((p) => p.id === TU.preset);
    if (preset && preset.strings && TU.target >= 0) {
      const [label, midi] = preset.strings[TU.target];
      const target = AT.hzFromMidi(midi, TU.ref);
      return { big: label, sub: 'Target ' + target.toFixed(2) + ' Hz', cents: 1200 * Math.log2(TU.hz / target), hz: TU.hz };
    }
    const n = T.noteOf(TU.hz, TU.ref);
    return { big: n.name, sub: T.pcName(n.pc), cents: n.cents, hz: TU.hz };
  }

  // Eased cents for drawing: a new note jumps straight there, the same note glides.
  function eased(info) {
    if (!info) { TU.shown = null; return null; }
    if (TU.shown == null || TU.note !== info.big) TU.shown = info.cents;
    else TU.shown += (info.cents - TU.shown) * 0.35;
    TU.note = info.big;
    return TU.shown;
  }

  /* ---------- drawing ---------- */
  // The MEH face listens: sleepy when nothing plays, leaning and looking left when flat, right when sharp,
  // and wide awake with a smile when you are in tune. Under it, a fine scale from 50 cents flat to 50 sharp.
  function drawTuner(cv, info, c, now) {
    const { g, w, h } = AT.fitCanvas(cv);
    const p = AT.pal();
    g.clearRect(0, 0, w, h);
    const live = !!(info && TU.listening && c != null);
    const abs = live ? Math.abs(c) : 99;
    const col = !live ? p.dim : abs <= IN_TUNE ? p.ok : abs <= CLOSE ? p.warn : p.bad;
    const lean = live ? Math.max(-1, Math.min(1, c / 50)) : 0;

    // Face
    const fx = w / 2, fy = h * 0.4, R = Math.min(w * 0.2, h * 0.3);
    g.save();
    g.translate(fx, fy);
    g.rotate(lean * 0.35);
    if (live && abs <= IN_TUNE) {   // a soft pulse while in tune
      const ph = (now * 1.2) % 1;
      g.strokeStyle = p.ok; g.globalAlpha = (1 - ph) * 0.5; g.lineWidth = 3;
      g.beginPath(); g.arc(0, 0, R * (1.05 + ph * 0.35), 0, 2 * Math.PI); g.stroke();
      g.globalAlpha = 1;
    }
    const grad = g.createRadialGradient(-R * 0.35, -R * 0.45, R * 0.1, 0, 0, R);
    grad.addColorStop(0, live && abs <= IN_TUNE ? '#9ff0bc' : '#8fe0ff');
    grad.addColorStop(1, live && abs <= IN_TUNE ? p.ok : '#1479d8');
    g.fillStyle = grad;
    g.beginPath(); g.arc(0, 0, R, 0, 2 * Math.PI); g.fill();
    // Eyes: half shut and sleepy (MEH) when idle; open, looking toward the way you need to go, when listening.
    const look = live ? -lean * R * 0.08 : 0;
    const open = !live ? 0.45 : abs <= IN_TUNE ? 1 : 0.75;
    g.fillStyle = '#fff';
    for (const ex of [-0.36, 0.36]) {
      const ew = R * 0.27, eh = R * 0.27 * open;
      g.beginPath();
      // Idle: the MEH half-shut eyes. Listening: open eyes.
      if (!live) g.ellipse(ex * R, -R * 0.18, ew, Math.max(2, eh), 0, 0, Math.PI);
      else g.ellipse(ex * R + look, -R * 0.18, ew, eh, 0, 0, 2 * Math.PI);
      g.fill();
      if (live) {
        g.fillStyle = '#0c2a4a';
        g.beginPath(); g.arc(ex * R + look * 2.2, -R * 0.18, R * 0.08, 0, 2 * Math.PI); g.fill();
        g.fillStyle = '#fff';
      }
    }
    // Mouth: flat when idle or off, a smile when in tune, a little slant toward the side you are on otherwise.
    g.strokeStyle = '#fff'; g.lineCap = 'round'; g.lineWidth = R * 0.13;
    g.beginPath();
    if (live && abs <= IN_TUNE) { g.arc(0, R * 0.22, R * 0.34, 0.15 * Math.PI, 0.85 * Math.PI); }
    else { const tilt = live ? lean * R * 0.12 : 0; g.moveTo(-R * 0.34, R * 0.42 + tilt); g.lineTo(R * 0.34, R * 0.42 - tilt); }
    g.stroke();
    g.restore();

    // Scale: -50 to +50 cents, a tick every cent, longer every 5 and 10, the in-tune band in green.
    const sx = w * 0.06, sw = w * 0.88, sy = h * 0.86;
    const xOf = (ct) => sx + ((Math.max(-50, Math.min(50, ct)) + 50) / 100) * sw;
    g.fillStyle = p.ok; g.globalAlpha = 0.25;
    g.fillRect(xOf(-IN_TUNE), sy - 22, xOf(IN_TUNE) - xOf(-IN_TUNE), 30);
    g.globalAlpha = 1;
    for (let ct = -50; ct <= 50; ct++) {
      const big = ct % 10 === 0, mid = ct % 5 === 0;
      g.strokeStyle = big ? '#dbe9f7' : '#7f97b1';
      g.lineWidth = big ? 2 : 1;
      g.globalAlpha = big || mid ? 1 : 0.55;
      const len = big ? 18 : mid ? 12 : 6;
      g.beginPath(); g.moveTo(xOf(ct), sy); g.lineTo(xOf(ct), sy - len); g.stroke();
    }
    g.globalAlpha = 1;
    g.fillStyle = '#9fb6cf'; g.font = '11px system-ui, sans-serif'; g.textAlign = 'center';
    for (const ct of [-50, -25, 0, 25, 50]) g.fillText((ct > 0 ? '+' : '') + ct, xOf(ct), sy + 16);
    // Marker
    if (live) {
      const x = xOf(c);
      g.fillStyle = col;
      g.beginPath(); g.moveTo(x, sy - 26); g.lineTo(x - 8, sy - 38); g.lineTo(x + 8, sy - 38); g.closePath(); g.fill();
      g.fillRect(x - 1.5, sy - 26, 3, 30);
    }
  }

  function tunerFrame(now) {
    const cvs = document.querySelectorAll('[data-viz="tuner"]');
    if (!cvs.length) return;
    TU.frame++;
    if (TU.listening) readMic();
    const info = readout();
    const c = eased(info);
    cvs.forEach((cv) => drawTuner(cv, info, c, now));
    const root = document.querySelector('[data-section="tuner"] .body');
    if (!root) return;
    const big = root.querySelector('[data-role="note"]');
    const hz = root.querySelector('[data-role="hz"]');
    const cents = root.querySelector('[data-role="cents"]');
    const sub = root.querySelector('[data-role="sub"]');
    if (info && c != null) {
      big.textContent = info.big;
      hz.textContent = info.hz.toFixed(2) + ' Hz';
      const a = Math.abs(c);
      cents.textContent = a <= IN_TUNE ? 'In tune · ' + (c >= 0 ? '+' : '−') + a.toFixed(1) + ' ¢'
        : (c < 0 ? 'Flat · −' : 'Sharp · +') + a.toFixed(1) + ' ¢';
      cents.dataset.state = a <= IN_TUNE ? 'ok' : a <= CLOSE ? 'close' : 'off';
      if (sub) sub.textContent = info.sub;
    } else {
      big.textContent = TU.listening ? '–' : 'Off';
      hz.textContent = '— Hz';
      cents.textContent = TU.listening ? 'Play one note' : 'Press Listen to start';
      cents.dataset.state = '';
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
    if (cv) drawTuner(cv, readout(), TU.shown, performance.now() / 1000);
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
            <div class="tuner-readout">
              <div class="big" data-role="note">Off</div>
              <div class="tuner-nums"><span class="tuner-cents" data-role="cents">Press Listen to start</span><span class="hz" data-role="hz">— Hz</span><span class="muted" data-role="sub"></span></div>
            </div>
            <canvas class="tuner-cv" data-viz="tuner" height="300"></canvas>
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
