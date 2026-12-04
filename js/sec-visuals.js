/* Section: Visualizers. Oscilloscope, spectrogram and spectrum, read from the master output.
   With sound off, each one runs a gentle idle animation so it is never blank. */
(function () {
  'use strict';
  const AT = window.AT;
  const KINDS = [['scope', 'Oscilloscope'], ['spectro', 'Spectrogram'], ['bars', 'Spectrum']];
  const V = { kind: 'scope', frozen: false };
  const history = new WeakMap(); // canvas -> offscreen history for the spectrogram
  let timeData = null, freqData = null;

  function readAnalyser() {
    if (!AT.analyser) return false;
    const n = AT.analyser.fftSize, m = AT.analyser.frequencyBinCount;
    if (!timeData || timeData.length !== n) timeData = new Uint8Array(n);
    if (!freqData || freqData.length !== m) freqData = new Uint8Array(m);
    AT.analyser.getByteTimeDomainData(timeData);
    AT.analyser.getByteFrequencyData(freqData);
    return true;
  }

  // Stand-in data for when the audio graph has not started yet.
  function idleTime(n, t) {
    const a = new Uint8Array(n);
    for (let i = 0; i < n; i++) {
      const x = i / n;
      a[i] = 128 + 58 * Math.sin(2 * Math.PI * 3 * x + t * 2) + 18 * Math.sin(2 * Math.PI * 7 * x - t * 1.3);
    }
    return a;
  }
  function idleFreq(n, t) {
    const a = new Uint8Array(n), c = (0.5 + 0.42 * Math.sin(t * 0.45)) * n;
    for (let i = 0; i < n; i++) {
      const d = (i - c) / (n * 0.14);
      a[i] = Math.min(255, 255 * 0.85 * Math.exp(-d * d) + 14 * (0.5 + 0.5 * Math.sin(i * 0.7 + t * 3)));
    }
    return a;
  }

  function background(g, w, h, p) {
    const grd = g.createLinearGradient(0, 0, 0, h);
    grd.addColorStop(0, p.display);
    grd.addColorStop(1, '#03080f');
    g.fillStyle = grd;
    g.fillRect(0, 0, w, h);
    g.strokeStyle = 'rgba(255,255,255,.07)';
    g.lineWidth = 1;
    for (let x = 0; x <= w; x += w / 8) { g.beginPath(); g.moveTo(x, 0); g.lineTo(x, h); g.stroke(); }
    for (let y = 0; y <= h; y += h / 4) { g.beginPath(); g.moveTo(0, y); g.lineTo(w, y); g.stroke(); }
  }

  function drawScope(g, w, h, data, p) {
    background(g, w, h, p);
    g.strokeStyle = p.accent;
    g.lineWidth = 2.4;
    g.lineJoin = 'round';
    g.shadowColor = p.accent;
    g.shadowBlur = 12;
    g.beginPath();
    const n = data.length;
    for (let i = 0; i < n; i++) {
      const x = (i / (n - 1)) * w, y = (data[i] / 255) * h;
      if (i) g.lineTo(x, y); else g.moveTo(x, y);
    }
    g.stroke();
    g.shadowBlur = 0;
  }

  function drawBars(g, w, h, data, p, rate) {
    background(g, w, h, p);
    const n = 56, nyq = rate / 2, bins = data.length;
    const bw = w / n;
    const grd = g.createLinearGradient(0, h, 0, 0);
    grd.addColorStop(0, p.accent);
    grd.addColorStop(1, p.warn);
    g.fillStyle = grd;
    for (let i = 0; i < n; i++) {
      const f0 = 30 * Math.pow(16000 / 30, i / n), f1 = 30 * Math.pow(16000 / 30, (i + 1) / n);
      const b0 = Math.min(bins - 1, Math.floor((f0 / nyq) * bins));
      const b1 = Math.max(b0, Math.min(bins - 1, Math.floor((f1 / nyq) * bins)));
      let sum = 0, cnt = 0;
      for (let b = b0; b <= b1; b++) { sum += data[b]; cnt++; }
      const v = cnt ? sum / cnt / 255 : 0;
      const bh = Math.max(2, v * h * 0.94);
      g.fillRect(i * bw + 2, h - bh, bw - 4, bh);
    }
  }

  // Scrolls the spectrogram one slice to the left and paints a new slice on the right.
  function drawSpectro(cv, w, h, data, rate, p) {
    const W = cv.width, H = cv.height;
    let hist = history.get(cv);
    if (!hist || hist.width !== W || hist.height !== H) {
      hist = document.createElement('canvas');
      hist.width = W; hist.height = H;
      history.set(cv, hist);
    }
    const hg = hist.getContext('2d');
    const step = Math.max(2, Math.round(W / 300));
    const tmp = document.createElement('canvas');
    tmp.width = W; tmp.height = H;
    tmp.getContext('2d').drawImage(hist, 0, 0);
    hg.setTransform(1, 0, 0, 1, 0, 0);
    hg.clearRect(0, 0, W, H);
    hg.drawImage(tmp, -step, 0);
    const nyq = rate / 2, bins = data.length;
    const rows = 120, rh = H / rows;
    for (let r = 0; r < rows; r++) {
      const frac = 1 - r / rows;
      const f = 30 * Math.pow(16000 / 30, frac);
      const b = Math.min(bins - 1, Math.max(0, Math.floor((f / nyq) * bins)));
      const v = data[b] / 255;
      const hue = 205 - 175 * v;
      hg.fillStyle = 'hsl(' + hue + ' 90% ' + (6 + 66 * v) + '%)';
      hg.fillRect(W - step, r * rh, step, rh + 1);
    }
    const g = cv.getContext('2d');
    g.save();
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.drawImage(hist, 0, 0);
    g.restore();
    g.strokeStyle = 'rgba(255,255,255,.12)';
    g.font = '11px system-ui, sans-serif';
    g.fillStyle = 'rgba(255,255,255,.55)';
    [[100, '100 Hz'], [1000, '1 kHz'], [8000, '8 kHz']].forEach(([f, label]) => {
      const y = H - (Math.log(f / 30) / Math.log(16000 / 30)) * H;
      g.beginPath(); g.moveTo(0, y); g.lineTo(w, y); g.stroke();
      g.fillText(label, 8, y - 4);
    });
  }

  function drawOne(cv, live, t) {
    const { g, w, h } = AT.fitCanvas(cv);
    const p = AT.pal();
    const rate = AT.ctx ? AT.ctx.sampleRate : 44100;
    // The live buffers are made by the draw loop once sound is on; until they exist, the idle preview is drawn.
    const td = live && timeData ? timeData : idleTime(512, t);
    const fd = live && freqData ? freqData : idleFreq(128, t);
    if (V.kind === 'scope') drawScope(g, w, h, td, p);
    else if (V.kind === 'bars') drawBars(g, w, h, fd, p, rate);
    else if (V.kind === 'spectro') drawSpectro(cv, w, h, fd, rate, p);
    if (!live) {
      g.fillStyle = 'rgba(255,255,255,.75)';
      g.font = '600 12px system-ui, sans-serif';
      g.fillText('Idle preview. Enable sound to see the live output.', 10, h - 10);
    }
  }

  function hintFor(live) {
    return live ? 'Live from the master output' : 'Idle preview, enable sound for live output';
  }

  function update(root) {
    const cv = root.querySelector('[data-viz="vis"]');
    const hint = root.querySelector('[data-role="visHint"]');
    const live = !!AT.analyser;
    if (hint) hint.textContent = hintFor(live);
    const sel = root.querySelector('[data-role="kind"]');
    if (sel && sel.value !== V.kind) sel.value = V.kind;
    if (cv) drawOne(cv, live, performance.now() / 1000);
  }

  AT.define({
    id: 'visuals',
    title: 'Visualizers',
    wide: false,
    mount(root) {
      const opts = KINDS.map(([v, label]) => `<option value="${v}">${label}</option>`).join('');
      root.innerHTML = `
        <div class="sx-bar">
          <label class="field">Visualizer
            <select class="sel" data-role="kind">${opts}</select></label>
          <button class="btn sm" data-act="freeze">${V.frozen ? 'Resume' : 'Freeze'}</button>
          <span class="muted" data-role="visHint"></span>
        </div>
        <canvas class="disp" data-viz="vis" height="260"></canvas>`;
      root.addEventListener('click', (e) => {
        const b = e.target.closest('[data-act="freeze"]');
        if (!b) return;
        V.frozen = !V.frozen;
        b.textContent = V.frozen ? 'Resume' : 'Freeze';
      });
      root.addEventListener('change', (e) => {
        if (e.target.dataset.role === 'kind') { V.kind = e.target.value; update(root); }
      });
      update(root);
    },
    update,
    serialize() { return { kind: V.kind }; },
    restore(o) {
      if (o && KINDS.some(([v]) => v === o.kind)) V.kind = o.kind;
    },
    reset() { V.kind = 'scope'; V.frozen = false; }
  });

  // One frame hook draws every visualizer on the page.
  AT.onFrame((now) => {
    if (V.frozen) return;
    const cvs = document.querySelectorAll('[data-viz="vis"]');
    if (!cvs.length) return;
    const live = readAnalyser();
    cvs.forEach((cv) => drawOne(cv, live, now));
  });
})();
