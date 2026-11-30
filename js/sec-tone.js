/* Section: Tone generator. Voices, waves, harmonic sliders, imported wavetables.
   Also defines the shared helpers every other section uses (palette, canvas fitting, wave data). */
(function () {
  'use strict';
  const AT = window.AT;
  const T = AT.theory;
  const GROUP = 'tone';
  const HARM_N = 16;
  const K = 128;
  const BUILTIN = ['sine', 'triangle', 'square', 'sawtooth'];
  const NAMES = { sine: 'Sine', triangle: 'Triangle', square: 'Square', sawtooth: 'Sawtooth', harmonic: 'Harmonic sliders' };

  /* ---------- shared helpers ---------- */
  AT.esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  AT.pal = () => {
    const p = AT.palette || {};
    return {
      accent: p.accent || '#2a8ee0', accent2: p.accent2 || '#8fd6fb', ok: p.ok || '#2fae5b',
      bad: p.bad || '#e0523b', warn: p.warn || '#f0b429', text: p.text || '#17324d',
      dim: p.dim || '#6b7f99', line: p.line || 'rgba(20,60,100,.18)', display: p.display || '#0c2a4a',
      panel: p.panel || '#ffffff'
    };
  };

  // Sizes a canvas to its CSS box at the device pixel ratio and returns a 2D context in CSS pixels.
  AT.fitCanvas = (cv) => {
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const w = Math.max(20, cv.clientWidth || 300);
    const h = Math.max(20, cv.clientHeight || parseInt(cv.getAttribute('height'), 10) || 120);
    const bw = Math.round(w * dpr), bh = Math.round(h * dpr);
    if (cv.width !== bw) cv.width = bw;
    if (cv.height !== bh) cv.height = bh;
    const g = cv.getContext('2d');
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    return { g, w, h };
  };

  AT.hzLabel = (hz) => {
    if (!(hz > 0)) return '';
    const n = T.noteOf(hz, AT.config.anchor);
    const c = Math.round(n.cents);
    return n.name + ' ' + (c >= 0 ? '+' : '') + c + '¢';
  };

  /* ---------- wave registry ---------- */
  const defaultHarm = () => { const a = new Array(HARM_N).fill(0); a[0] = 1; return a; };
  AT.harm = defaultHarm();
  AT.imported = {}; // name -> { real: number[], imag: number[] }

  // Fourier coefficients for the built-in shapes, the harmonic sliders and imported tables.
  AT.waveData = (name) => {
    const real = new Array(K + 1).fill(0), imag = new Array(K + 1).fill(0);
    if (name === 'sine') imag[1] = 1;
    else if (name === 'triangle') {
      for (let k = 1; k <= K; k += 2) imag[k] = (8 / (Math.PI * Math.PI)) * ((((k - 1) / 2) % 2) ? -1 : 1) / (k * k);
    } else if (name === 'square') {
      for (let k = 1; k <= K; k += 2) imag[k] = 4 / (Math.PI * k);
    } else if (name === 'sawtooth') {
      for (let k = 1; k <= K; k++) imag[k] = (2 / Math.PI) * (k % 2 ? 1 : -1) / k;
    } else if (name === 'harmonic') {
      AT.harm.forEach((a, i) => { imag[i + 1] = a; });
    } else if (AT.imported[name]) {
      const d = AT.imported[name];
      for (let k = 0; k <= K; k++) { real[k] = d.real[k] || 0; imag[k] = d.imag[k] || 0; }
    }
    return { real, imag };
  };

  AT.waveList = () => BUILTIN.concat(['harmonic'], Object.keys(AT.imported));
  AT.waveName = (w) => NAMES[w] || w;
  const knownWave = (w) => BUILTIN.includes(w) || w === 'harmonic' || !!AT.imported[w];

  // Builds PeriodicWave objects for everything that is not a plain built-in shape.
  const buildWave = (name) => {
    if (!AT.ctx || BUILTIN.includes(name)) return;
    const d = AT.waveData(name);
    AT.waves[name] = AT.ctx.createPeriodicWave(Float32Array.from(d.real), Float32Array.from(d.imag));
  };
  const buildAll = () => {
    if (!AT.ctx) return;
    Object.keys(AT.waves).forEach((k) => { if (!BUILTIN.includes(k) && k !== 'harmonic' && !AT.imported[k]) delete AT.waves[k]; });
    buildWave('harmonic');
    Object.keys(AT.imported).forEach(buildWave);
  };
  AT.readyHooks.push(buildAll);

  /* ---------- wavetable import ---------- */
  // One period of a waveform, resampled to 1024 points, normalised to a peak of 1.
  const oneCycle = (data) => {
    if (data.length < 4) throw new Error('too short');
    let start = 0;
    for (let i = 1; i < data.length; i++) { if (data[i - 1] < 0 && data[i] >= 0) { start = i; break; } }
    let end = Math.min(data.length, start + 2048);
    for (let i = start + 2; i < Math.min(data.length, start + 4096); i++) {
      if (data[i - 1] < 0 && data[i] >= 0) { end = i; break; }
    }
    const seg = data.slice(start, end);
    const out = new Array(1024);
    let peak = 0;
    for (let i = 0; i < 1024; i++) {
      const x = (i / 1024) * seg.length, i0 = Math.floor(x), f = x - i0;
      const v = seg[i0] * (1 - f) + (seg[i0 + 1] !== undefined ? seg[i0 + 1] : seg[i0]) * f;
      out[i] = v;
      peak = Math.max(peak, Math.abs(v));
    }
    return out.map((v) => v / (peak || 1));
  };

  // Discrete Fourier transform of one cycle, keeping the first K harmonics.
  const dft = (s) => {
    const N = s.length, real = new Array(K + 1).fill(0), imag = new Array(K + 1).fill(0);
    for (let k = 1; k <= K; k++) {
      let a = 0, b = 0;
      for (let n = 0; n < N; n++) {
        const th = (2 * Math.PI * k * n) / N;
        a += s[n] * Math.cos(th);
        b += s[n] * Math.sin(th);
      }
      real[k] = (2 / N) * a;
      imag[k] = (2 / N) * b;
    }
    return { real, imag };
  };

  AT.readWavetable = async (file) => {
    const base = (file.name.replace(/\.[^.]+$/, '').trim() || 'Wavetable').slice(0, 24);
    if (/\.json$/i.test(file.name)) {
      const j = JSON.parse(await file.text());
      if (j && Array.isArray(j.real) && Array.isArray(j.imag)) {
        return { name: base, real: j.real.slice(0, K + 1).map(Number), imag: j.imag.slice(0, K + 1).map(Number) };
      }
      const s = Array.isArray(j) ? j : j && j.samples;
      if (!Array.isArray(s)) throw new Error('unrecognised json');
      return Object.assign({ name: base }, dft(oneCycle(s.map(Number))));
    }
    const ctx = AT.ensureAudio();
    const buf = await ctx.decodeAudioData(await file.arrayBuffer());
    return Object.assign({ name: base }, dft(oneCycle(buf.getChannelData(0))));
  };

  /* ---------- state ---------- */
  const S = { wave: 'sine', voices: [], rootId: null, nextId: 1, playing: false, stackJust: true };

  AT.group(GROUP).onHalt = () => {
    S.playing = false;
    S.voices.forEach((v) => { v.osc = null; v.gain = null; });
  };

  /* ---------- audio ---------- */
  function startVoice(v) {
    const c = AT.ensureAudio();
    stopVoice(v);
    const o = AT.track(GROUP, AT.makeOsc(v.wave, v.hz));
    const g = c.createGain();
    g.gain.value = 0.0001;
    g.gain.setTargetAtTime(v.level, c.currentTime, 0.02);
    o.connect(g);
    g.connect(AT.out(GROUP));
    o.start();
    v.osc = o;
    v.gain = g;
  }

  function stopVoice(v) {
    const o = v.osc, g = v.gain;
    v.osc = null;
    v.gain = null;
    if (!o) return;
    if (g && AT.ctx) g.gain.setTargetAtTime(0, AT.ctx.currentTime, 0.008);
    setTimeout(() => { try { o.stop(); } catch (e) { /* already stopped */ } }, 60);
  }

  function restartVoices() {
    S.voices.forEach(stopVoice);
    S.voices.forEach(startVoice);
  }

  /* ---------- actions ---------- */
  function addVoice(hz, fromLabel) {
    if (!(hz >= 20 && hz <= 20000)) { AT.toast('Pick a frequency between 20 and 20000 Hz'); return null; }
    const v = { id: S.nextId++, hz, wave: S.wave, level: 0.16, from: fromLabel || '', osc: null, gain: null };
    S.voices.push(v);
    S.playing = true;
    startVoice(v);
    return v;
  }

  function findVoice(id) { return S.voices.find((v) => v.id === id); }

  function removeVoice(id) {
    const v = findVoice(id);
    if (!v) return;
    stopVoice(v);
    S.voices = S.voices.filter((x) => x.id !== id);
    if (S.rootId === id) S.rootId = null;
  }

  function addAbove(id, semi) {
    const root = findVoice(id);
    if (!root) return;
    const e = T.JUST[semi];
    const hz = S.stackJust ? root.hz * e.n / e.d : root.hz * Math.pow(2, semi / 12);
    addVoice(hz, e.short + ' above root');
  }

  function setWave(w) {
    if (!knownWave(w)) return;
    S.wave = w;
    S.voices.forEach((v) => { v.wave = w; });
    if (S.playing) restartVoices();
  }

  function startAll() {
    if (!S.voices.length) { AT.toast('Add a frequency first'); return; }
    S.playing = true;
    S.voices.forEach((v) => { if (!v.osc) startVoice(v); });
  }

  function liveHarm() {
    if (!AT.waves.harmonic) return;
    S.voices.forEach((v) => { if (v.osc && v.wave === 'harmonic') v.osc.setPeriodicWave(AT.waves.harmonic); });
  }

  async function importFile(f) {
    try {
      const w = await AT.readWavetable(f);
      let name = w.name, i = 2;
      while (AT.imported[name]) name = w.name + ' ' + i++;
      AT.imported[name] = { real: w.real, imag: w.imag };
      buildWave(name);
      setWave(name);
      AT.toast('Loaded wavetable: ' + name);
    } catch (e) {
      console.error(e);
      AT.toast("Couldn't read that file as a wavetable");
    }
    AT.refresh();
  }

  /* ---------- rendering ---------- */
  function skeleton(root) {
    const harm = AT.harm.map((v, k) => (
      `<div class="harm-row"><span>h${k + 1}</span>` +
      `<input type="range" min="0" max="1" step="0.01" value="${v}" data-h="${k}">` +
      `<output>${v.toFixed(2)}</output></div>`
    )).join('');
    root.innerHTML = `
      <div class="sx-bar">
        <button class="btn sm go" data-act="startAll">Start all</button>
        <button class="btn sm warn" data-halt="${GROUP}">Halt</button>
        <button class="btn sm" data-act="clearVoices">Clear voices</button>
      </div>
      <div class="chips" data-role="waves"></div>
      <div class="sx-split">
        <div class="sx-main">
          <canvas class="disp" data-role="preview" height="150"></canvas>
          <div class="sx-harm" data-role="harmPanel">
            <div class="row tight"><span class="muted">Harmonic sliders, h1 to h16</span>
              <button class="btn sm" data-act="harmReset">Reset</button></div>
            <div class="harm-grid" data-role="harm">${harm}</div>
          </div>
          <div class="drop" data-role="drop">Drop a wavetable here (.json, or any audio file), or click to pick one</div>
          <input type="file" data-role="file" accept=".json,audio/*" hidden>
          <div class="chips" data-role="imported"></div>
        </div>
        <div class="sx-side">
          <div class="row">
            <label class="field">Frequency (Hz)
              <input type="number" data-role="hz" value="440" min="20" max="20000" step="0.01"></label>
            <span class="muted" data-role="hzName"></span>
          </div>
          <div class="row"><button class="btn go" data-act="add">Add frequency</button></div>
          <div class="row tight">
            <span class="muted">Stack above root</span>
            <div class="seg">
              <button data-act="stack" data-just="1">Just</button>
              <button data-act="stack" data-just="0">Equal</button>
            </div>
          </div>
          <div class="voice-list" data-role="voices"></div>
        </div>
      </div>`;
  }

  function syncHarm(root) {
    root.querySelectorAll('input[data-h]').forEach((r) => {
      const k = +r.dataset.h;
      if (+r.value !== AT.harm[k]) r.value = AT.harm[k];
      const out = r.nextElementSibling;
      if (out) out.textContent = AT.harm[k].toFixed(2);
    });
  }

  function drawPreview(root) {
    const cv = root.querySelector('canvas[data-role="preview"]');
    if (!cv) return;
    const { g, w, h } = AT.fitCanvas(cv);
    const p = AT.pal();
    g.clearRect(0, 0, w, h);
    g.fillStyle = p.panel;
    g.globalAlpha = 0.55;
    g.fillRect(0, 0, w, h);
    g.globalAlpha = 1;
    g.strokeStyle = p.line;
    g.lineWidth = 1;
    g.beginPath(); g.moveTo(0, h / 2); g.lineTo(w, h / 2); g.stroke();

    const d = AT.waveData(S.wave);
    const ks = [];
    for (let k = 1; k <= K; k++) if (d.real[k] || d.imag[k]) ks.push(k);
    const N = 360, vals = new Array(N);
    let peak = 0;
    for (let i = 0; i < N; i++) {
      const th = (i / N) * 2 * Math.PI;
      let y = 0;
      ks.forEach((k) => { y += d.real[k] * Math.cos(k * th) + d.imag[k] * Math.sin(k * th); });
      vals[i] = y;
      peak = Math.max(peak, Math.abs(y));
    }
    g.strokeStyle = p.accent;
    g.lineWidth = 2.4;
    g.lineJoin = 'round';
    g.beginPath();
    vals.forEach((y, i) => {
      const x = (i / (N - 1)) * w, yy = h / 2 - (y / (peak || 1)) * (h * 0.36);
      if (i) g.lineTo(x, yy); else g.moveTo(x, yy);
    });
    g.stroke();
    g.fillStyle = p.dim;
    g.font = '600 12px system-ui, sans-serif';
    g.fillText(AT.waveName(S.wave), 10, 18);
  }

  function renderVoices(root) {
    const list = root.querySelector('[data-role="voices"]');
    if (!list) return;
    if (!S.voices.length) {
      list.innerHTML = '<p class="muted">No frequencies yet. Add one, then lock it as a root to stack justly tuned notes on it.</p>';
      return;
    }
    list.innerHTML = S.voices.map((v) => {
      const isRoot = v.id === S.rootId;
      const chips = isRoot
        ? '<div class="chips"><span class="muted">Add above, ' + (S.stackJust ? 'just' : 'equal') + ':</span>' +
          T.JUST.slice(1).map((e) => (
            `<button class="chip" data-act="above" data-id="${v.id}" data-semi="${e.semi}" title="${e.name}">+${e.short}</button>`
          )).join('') + '</div>'
        : '';
      return `<div class="voice${isRoot ? ' root' : ''}">
        <div class="vname"><b>${v.hz.toFixed(2)} Hz</b> <span class="muted">${AT.esc(AT.hzLabel(v.hz))}</span>
          ${isRoot ? '<span class="tag on">Root</span>' : ''}
          ${v.from ? '<span class="muted">· ' + AT.esc(v.from) + '</span>' : ''}</div>
        <div class="row tight">
          <button class="btn sm" data-act="lock" data-id="${v.id}">${isRoot ? 'Unlock root' : 'Lock as root'}</button>
          <button class="btn sm danger" data-act="remove" data-id="${v.id}">Remove</button>
        </div>
        ${chips}
      </div>`;
    }).join('');
  }

  function update(root) {
    const q = (s) => root.querySelector(s);
    const waves = q('[data-role="waves"]');
    if (waves) {
      waves.innerHTML = AT.waveList().map((w) => (
        `<button class="chip${w === S.wave ? ' on' : ''}" data-act="wave" data-w="${AT.esc(w)}">${AT.esc(AT.waveName(w))}</button>`
      )).join('');
    }
    const panel = q('[data-role="harmPanel"]');
    if (panel) panel.style.display = S.wave === 'harmonic' ? '' : 'none';
    syncHarm(root);
    const imp = q('[data-role="imported"]');
    if (imp) {
      const names = Object.keys(AT.imported);
      imp.innerHTML = names.length
        ? names.map((n) => `<button class="chip" data-act="importRemove" data-name="${AT.esc(n)}">Remove ${AT.esc(n)}</button>`).join('')
        : '';
    }
    root.querySelectorAll('[data-act="stack"]').forEach((b) => {
      b.classList.toggle('on', (b.dataset.just === '1') === S.stackJust);
    });
    const hzIn = q('[data-role="hz"]');
    const hzName = q('[data-role="hzName"]');
    if (hzIn && hzName) hzName.textContent = AT.hzLabel(+hzIn.value);
    renderVoices(root);
    drawPreview(root);
  }

  function bind(root) {
    root.addEventListener('click', (e) => {
      const b = e.target.closest('[data-act]');
      if (!b) return;
      const act = b.dataset.act;
      if (act === 'wave') setWave(b.dataset.w);
      else if (act === 'add') {
        const hz = parseFloat(root.querySelector('[data-role="hz"]').value);
        addVoice(hz, 'Custom');
      } else if (act === 'startAll') startAll();
      else if (act === 'clearVoices') { AT.halt(GROUP); S.voices = []; S.rootId = null; }
      else if (act === 'lock') S.rootId = S.rootId === +b.dataset.id ? null : +b.dataset.id;
      else if (act === 'remove') removeVoice(+b.dataset.id);
      else if (act === 'above') addAbove(+b.dataset.id, +b.dataset.semi);
      else if (act === 'stack') S.stackJust = b.dataset.just === '1';
      else if (act === 'harmReset') {
        AT.harm = defaultHarm();
        buildWave('harmonic');
        liveHarm();
      } else if (act === 'importRemove') {
        const name = b.dataset.name;
        delete AT.imported[name];
        if (AT.waves[name]) delete AT.waves[name];
        if (S.wave === name) setWave('sine');
        S.voices.forEach((v) => { if (v.wave === name) v.wave = 'sine'; });
      }
      AT.refresh();
    });

    root.addEventListener('input', (e) => {
      const t = e.target;
      if (t.dataset && t.dataset.h !== undefined) {
        const k = +t.dataset.h;
        AT.harm[k] = +t.value;
        const out = t.nextElementSibling;
        if (out) out.textContent = (+t.value).toFixed(2);
        buildWave('harmonic');
        liveHarm();
        drawPreview(root);
      } else if (t.dataset && t.dataset.role === 'hz') {
        const hzName = root.querySelector('[data-role="hzName"]');
        if (hzName) hzName.textContent = AT.hzLabel(+t.value);
      }
    });

    const zone = root.querySelector('[data-role="drop"]');
    const file = root.querySelector('[data-role="file"]');
    AT.dropZone(zone, file, importFile);
  }

  /* ---------- section definition ---------- */
  AT.define({
    id: 'tone',
    title: 'Tone generator',
    wide: true,
    mount(root) {
      skeleton(root);
      bind(root);
      update(root);
    },
    update,
    serialize() {
      return {
        wave: S.wave,
        harm: AT.harm.map((v) => +v.toFixed(3)),
        stackJust: S.stackJust,
        voices: S.voices.map((v) => ({ hz: +v.hz.toFixed(3), wave: v.wave, root: v.id === S.rootId })),
        imported: Object.keys(AT.imported).map((name) => {
          const d = AT.imported[name];
          return {
            name,
            real: d.real.slice(0, 49).map((x) => +Number(x).toFixed(4)),
            imag: d.imag.slice(0, 49).map((x) => +Number(x).toFixed(4))
          };
        })
      };
    },
    restore(o) {
      if (!o) return;
      AT.halt(GROUP);
      AT.imported = {};
      (o.imported || []).slice(0, 12).forEach((d) => {
        if (!d || !Array.isArray(d.real) || !Array.isArray(d.imag)) return;
        AT.imported[String(d.name).slice(0, 24)] = { real: d.real.map(Number), imag: d.imag.map(Number) };
      });
      AT.harm = new Array(HARM_N).fill(0).map((_, i) => {
        const v = Array.isArray(o.harm) ? +o.harm[i] : NaN;
        return Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : (i === 0 ? 1 : 0);
      });
      S.wave = knownWave(o.wave) ? o.wave : 'sine';
      S.stackJust = o.stackJust !== false;
      S.rootId = null;
      S.voices = [];
      (o.voices || []).slice(0, 24).forEach((v) => {
        const hz = +v.hz;
        if (!(hz >= 20 && hz <= 20000)) return;
        const nv = { id: S.nextId++, hz, wave: knownWave(v.wave) ? v.wave : S.wave, level: 0.16, from: '', osc: null, gain: null };
        S.voices.push(nv);
        if (v.root) S.rootId = nv.id;
      });
      buildAll();
    },
    reset() {
      AT.halt(GROUP);
      S.voices = [];
      S.rootId = null;
      S.wave = 'sine';
      S.stackJust = true;
      AT.harm = defaultHarm();
      AT.imported = {};
      Object.keys(AT.waves).forEach((k) => { if (!BUILTIN.includes(k)) delete AT.waves[k]; });
      buildAll();
    }
  });

  // Exposed for other sections that want to borrow the current wave choice.
  AT.toneWave = () => S.wave;
  AT.toneSetWave = (w) => setWave(w);
})();
