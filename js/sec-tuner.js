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
  // A clock face: 0 cents at 12 o'clock, sharp going clockwise and flat going anticlockwise, ±50 cents at 6.
  // A tick every cent (longer every 5 and 10), the in-tune band in green at the top, and a dot for where you are.
  const FACES = { idle: 'img/tuner-idle.png', meh: 'img/tuner-meh.png', mad: 'img/tuner-mad.png', happy: 'img/tuner-happy.png' };
  const angleOf = (c) => (Math.max(-50, Math.min(50, c)) / 50) * Math.PI;   // 0 at the top, clockwise positive
  const FAR = 15;   // more than this many cents off: the mad face
  function faceFor(live, abs) { return !live ? 'idle' : abs <= IN_TUNE ? 'happy' : abs <= FAR ? 'meh' : 'mad'; }

  function drawTuner(cv, info, c, now) {
    const { g, w, h } = AT.fitCanvas(cv);
    g.clearRect(0, 0, w, h);
    const live = !!(info && TU.listening && c != null);
    const abs = live ? Math.abs(c) : 99;
    const col = !live ? '#7f97b1' : abs <= IN_TUNE ? '#43d17a' : abs <= FAR ? '#f0b429' : '#ff5a4a';
    const cx = w / 2, cy = h / 2, R = Math.min(w, h) / 2 - 14;
    const pt = (a, r) => [cx + Math.sin(a) * r, cy - Math.cos(a) * r];
    // In-tune band
    // In-tune band: its own lane just inside the ring, so the trail outside it never covers it.
    const font = (getComputedStyle(cv).getPropertyValue('--font-head') || '').trim() || 'sans-serif';
    g.strokeStyle = '#43d17a'; g.globalAlpha = live && abs <= IN_TUNE ? 1 : 0.45; g.lineWidth = 6; g.lineCap = 'butt';
    g.beginPath(); g.arc(cx, cy, R - 6, -Math.PI / 2 + angleOf(-IN_TUNE), -Math.PI / 2 + angleOf(IN_TUNE)); g.stroke();
    g.globalAlpha = 1; g.lineCap = 'butt';
    // Ticks
    for (let ct = -50; ct < 50; ct++) {
      const big = ct % 10 === 0, mid = ct % 5 === 0;
      const a = angleOf(ct), len = big ? R * 0.11 : mid ? R * 0.075 : R * 0.04;
      const [x0, y0] = pt(a, R - 12), [x1, y1] = pt(a, R - 12 - len);
      g.strokeStyle = big ? '#dbe9f7' : '#7f97b1'; g.globalAlpha = big || mid ? 1 : 0.6; g.lineWidth = big ? 2.5 : 1.2;
      g.beginPath(); g.moveTo(x0, y0); g.lineTo(x1, y1); g.stroke();
    }
    g.globalAlpha = 1;
    g.fillStyle = '#9fb6cf'; g.font = `600 ${Math.max(11, R * 0.065)}px ${font}`; g.textAlign = 'center'; g.textBaseline = 'middle';
    for (const ct of [-40, -30, -20, -10, 0, 10, 20, 30, 40]) {
      const [x, y] = pt(angleOf(ct), R - 12 - R * 0.19);
      g.fillText(ct === 0 ? '0' : (ct > 0 ? '+' : '−') + Math.abs(ct), x, y);
    }
    { const [x, y] = pt(Math.PI, R - 12 - R * 0.19); g.fillText('±50', x, y); }
    // Where you are: a dot on the ring, with a soft trail back to 0.
    if (live) {
      g.strokeStyle = col; g.lineWidth = 6; g.lineCap = 'butt';   // solid trail on the outer lane
      g.beginPath();
      const a = angleOf(c);
      if (a >= 0) g.arc(cx, cy, R + 4, -Math.PI / 2, -Math.PI / 2 + a); else g.arc(cx, cy, R + 4, -Math.PI / 2 + a, -Math.PI / 2);
      g.stroke(); g.globalAlpha = 1;
      const [x, y] = pt(a, R + 4);
      g.fillStyle = col; g.beginPath(); g.arc(x, y, 7, 0, 2 * Math.PI); g.fill();
      if (abs <= IN_TUNE) {   // a pulse while in tune
        const ph = (now * 1.1) % 1;
        g.strokeStyle = '#43d17a'; g.globalAlpha = (1 - ph) * 0.5; g.lineWidth = 3;
        g.beginPath(); g.arc(cx, cy, R * (0.5 + ph * 0.12), 0, 2 * Math.PI); g.stroke(); g.globalAlpha = 1;
      }
    }
    // The face in the middle turns toward the dot: right of 12 when sharp, left when flat.
    const face = cv.parentElement && cv.parentElement.querySelector('.tn-face');
    if (face) {
      const kind = faceFor(live, abs);
      if (face.dataset.kind !== kind) { face.dataset.kind = kind; face.src = FACES[kind]; }
      face.style.transform = `translate(-50%, -50%) rotate(${live ? (angleOf(c) * 180) / Math.PI : 0}deg)`;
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
    if (lb) { lb.textContent = TU.listening ? 'Stop' : 'Listen'; lb.classList.toggle('warn', TU.listening); lb.classList.toggle('go', !TU.listening); }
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
    wide: true,   // the tuner fills the width: a big clock face
    mount(root) {
      root.innerHTML = `
        <div class="tn">
          <div class="tn-dial">
            <canvas data-viz="tuner"></canvas>
            <img class="tn-face" src="img/tuner-idle.png" data-kind="idle" alt="">
          </div>
          <div class="tuner-readout">
            <div class="big" data-role="note">Off</div>
            <div class="tuner-nums"><span class="tuner-cents" data-role="cents">Press Listen to start</span><span class="hz" data-role="hz">— Hz</span><span class="muted" data-role="sub"></span></div>
          </div>
          <div class="tn-actions">
            <button class="btn go tn-listen" data-act="listen">Listen</button>
            <button class="btn tn-gear" data-act="tnSettings" aria-expanded="false" aria-label="Tuner settings" title="Tuner settings"><span class="ico ico-settings" aria-hidden="true"></span></button>
          </div>
          <div class="tn-settings" data-role="tnSettings" hidden>
            <div class="sx-bar">
              <label class="field">Instrument
                <select class="sel" data-role="preset">
                  ${PRESETS.map((p) => `<option value="${p.id}">${esc(p.name)}</option>`).join('')}
                </select></label>
              <label class="field">A4 = <input type="number" data-role="ref" min="390" max="490" step="0.1" value="${TU.ref}"> Hz</label>
              <button class="btn sm" data-act="ref">Play reference A</button>
              <button class="btn sm warn" data-halt="${GROUP}">Halt</button>
            </div>
            <h4>Strings</h4>
            <div class="chips" data-role="strings"></div>
            <p class="muted" data-role="status"></p>
          </div>
        </div>`;
      root.addEventListener('click', (e) => {
        const b = e.target.closest('[data-act]');
        if (!b) return;
        const act = b.dataset.act;
        if (act === 'listen') toggleListen().then(() => AT.refresh());
        else if (act === 'tnSettings') {
          const box = root.querySelector('[data-role="tnSettings"]');
          box.hidden = !box.hidden;
          b.setAttribute('aria-expanded', String(!box.hidden));
          b.classList.toggle('on', !box.hidden);
        }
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
