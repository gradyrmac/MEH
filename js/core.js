/* Tonewright core: audio groups, halting, section registry, frame loop, small helpers.
   Every section gets its own audio group. Halting a group fades its output out,
   stops everything it started, and cancels its timers. Other groups keep playing. */
(function () {
  'use strict';
  const AT = (window.AT = window.AT || {});

  AT.$ = (root, sel) => root.querySelector(sel);
  AT.$$ = (root, sel) => Array.from(root.querySelectorAll(sel));
  AT.safe = (fn) => { try { return fn(); } catch (e) { console.error(e); return undefined; } };
  AT.clamp = (x, a, b) => Math.min(b, Math.max(a, x));
  AT.rand = (n) => Math.floor(Math.random() * n);
  AT.pick = (arr) => arr[AT.rand(arr.length)];
  AT.fmtHz = (f) => (Number.isFinite(f) && f > 0 ? f.toFixed(2) : '—');

  AT.ctx = null;
  AT.master = null;
  AT.analyser = null;
  AT.volume = 0.9;
  AT.config = { anchor: 440, semi: 0 };   // shared tuning reference (A4 and transposition)
  AT.waves = {};                          // PeriodicWave registry: 'harmonic', imported tables
  AT.readyHooks = [];                     // run once the AudioContext exists
  AT.BUILTIN = ['sine', 'triangle', 'square', 'sawtooth'];
  AT.palette = {};

  /* ---------- audio groups ---------- */
  const groups = {};
  AT.group = (key) => {
    if (!groups[key]) groups[key] = { out: null, nodes: new Set(), timers: new Set(), intervals: new Set(), onHalt: null };
    return groups[key];
  };

  // Any sound or listening counts for the streak (Round 37): every tool, game and the microphone start here.
  // Only the Enable sound switch passes { quiet: true }, since turning sound on isn't playing.
  AT.ensureAudio = function (opts) {
    if (!(opts && opts.quiet) && AT.markUse) { try { AT.markUse(); } catch (e) { /* never block sound */ } }
    if (!AT.ctx) {
      const Ctor = window.AudioContext || window.webkitAudioContext;
      AT.ctx = new Ctor();
      AT.master = AT.ctx.createGain();
      AT.master.gain.value = AT.volume;
      AT.analyser = AT.ctx.createAnalyser();
      AT.analyser.fftSize = 2048;
      AT.analyser.smoothingTimeConstant = 0.6;
      // A gentle compressor catches peaks so the sound can be pushed louder without clipping.
      const comp = AT.ctx.createDynamicsCompressor();
      comp.threshold.value = -10; comp.knee.value = 6; comp.ratio.value = 4; comp.attack.value = 0.005; comp.release.value = 0.2;
      AT.master.connect(comp);
      comp.connect(AT.analyser);
      AT.analyser.connect(AT.ctx.destination);
      AT.readyHooks.forEach((fn) => AT.safe(fn));
    }
    if (AT.ctx.state === 'suspended') AT.ctx.resume();
    return AT.ctx;
  };
  AT.setVolume = (v) => {
    AT.volume = v;
    if (AT.master) AT.master.gain.setTargetAtTime(v, AT.ctx.currentTime, 0.02);
  };
  // Each group's output is created lazily, so a fresh one can replace it after a halt.
  AT.out = (key) => {
    AT.ensureAudio();
    const g = AT.group(key);
    if (!g.out) { g.out = AT.ctx.createGain(); g.out.connect(AT.master); }
    return g.out;
  };
  AT.track = (key, node) => {
    const g = AT.group(key);
    g.nodes.add(node);
    node.onended = () => g.nodes.delete(node);
    return node;
  };
  AT.later = (key, ms, fn) => {
    const g = AT.group(key);
    const id = setTimeout(() => { g.timers.delete(id); fn(); }, ms);
    g.timers.add(id);
    return id;
  };
  AT.every = (key, ms, fn) => {
    const id = setInterval(fn, ms);
    AT.group(key).intervals.add(id);
    return id;
  };

  AT.halt = (key) => {
    const g = groups[key];
    if (!g) return;
    g.timers.forEach((id) => clearTimeout(id)); g.timers.clear();
    g.intervals.forEach((id) => clearInterval(id)); g.intervals.clear();
    const old = g.out, list = Array.from(g.nodes);
    g.nodes.clear();
    g.out = null;
    if (old && AT.ctx) {
      const now = AT.ctx.currentTime;
      old.gain.cancelScheduledValues(now);
      old.gain.setValueAtTime(old.gain.value, now);
      old.gain.linearRampToValueAtTime(0, now + 0.06);
      setTimeout(() => {
        list.forEach((n) => { try { n.stop(); } catch (e) { /* already ended */ } });
        try { old.disconnect(); } catch (e) { /* already gone */ }
      }, 110);
    }
    if (g.onHalt) AT.safe(() => g.onHalt());
    AT.refresh();
  };
  // A challenge run is not stopped by a halt. It runs out on its own (see sec-match.js).
  AT.haltAll = () => { if (AT.matchLocked && AT.matchLocked()) return; Object.keys(groups).forEach((k) => AT.halt(k)); };

  // True while a group is making sound or has playback queued.
  AT.groupBusy = (key) => { const g = groups[key]; return !!g && (g.nodes.size + g.intervals.size + g.timers.size) > 0; };
  // One button per tool: a button marked data-run="group" starts it, reads Stop while it plays, and stops it when pressed again.
  // data-stop sets the Stop label (default "Stop").
  document.addEventListener('click', (e) => {
    const b = e.target.closest && e.target.closest('[data-run]');
    if (!b || !AT.groupBusy(b.dataset.run)) return;
    e.stopPropagation();
    e.preventDefault();
    AT.halt(b.dataset.run);
  }, true);
  AT.paintRunButtons = () => {
    // "Halt all" in the header only shows while something is playing.
    const ha = document.getElementById('haltAll');
    if (ha) { const any = Object.keys(groups).some((k) => AT.groupBusy(k)); if (ha.hidden === any) ha.hidden = !any; }
    document.querySelectorAll('[data-run]').forEach((b) => {
      const on = AT.groupBusy(b.dataset.run);
      if (b.dataset.busy === String(on)) return;
      if (b.dataset.label == null) { b.dataset.label = b.textContent; b.dataset.wasGo = b.classList.contains('go') ? '1' : ''; }
      b.textContent = on ? (b.dataset.stop || 'Stop') : b.dataset.label;
      b.classList.toggle('warn', on);
      b.classList.toggle('go', !on && b.dataset.wasGo === '1');
      b.dataset.busy = String(on);
    });
  };

  /* ---------- oscillators and one-shot notes ---------- */
  AT.makeOsc = (type, freq) => {
    AT.ensureAudio();
    const o = AT.ctx.createOscillator();
    if (AT.BUILTIN.includes(type)) o.type = type;
    else if (AT.waves[type]) o.setPeriodicWave(AT.waves[type]);
    else o.type = 'sine';
    o.frequency.value = freq;
    return o;
  };
  // A single note with a short envelope, routed through the group's output.
  AT.tone = (key, type, freq, when, dur, level = 0.2, attack = 0.012, release = 0.09) => {
    if (AT.markUse) AT.markUse(); // a tone or mic started: a real use, so today counts for the streak
    const c = AT.ensureAudio();
    const t = when == null ? c.currentTime : when;
    const o = AT.track(key, AT.makeOsc(type, freq));
    const g = c.createGain();
    const hold = Math.max(t + attack, t + dur - release);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(level, t + attack);
    g.gain.setValueAtTime(level, hold);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g);
    g.connect(AT.out(key));
    o.start(t);
    o.stop(t + dur + 0.05);
    return o;
  };

  /* ---------- section registry ---------- */
  AT.sections = {};
  AT.mounts = [];
  AT.define = (def) => { AT.sections[def.id] = def; return def; };
  // Builds one window (title bar + body) for a section and lets the section fill it.
  AT.mount = (id, container) => {
    const def = AT.sections[id];
    if (!def) return null;
    const wrap = document.createElement('details');
    wrap.className = 'win' + (def.wide ? ' wide' : '');
    wrap.open = true;
    wrap.dataset.section = id;
    wrap.innerHTML = `<summary>${def.title}</summary><div class="body"></div>`;
    container.appendChild(wrap);
    const root = wrap.querySelector('.body');
    AT.mounts.push({ id, root, def });
    AT.safe(() => def.mount(root));
    AT.safe(() => AT.paintRanges(root));
    return root;
  };
  AT.clearMounts = () => { AT.mounts.length = 0; };
  AT.refresh = () => {
    AT.mounts.forEach((m) => {
      if (!m.def.update) return;
      AT.safe(() => { m.def.update(m.root); AT.paintRanges(m.root); });
    });
  };

  /* ---------- sliders: paint the filled part of the track ---------- */
  AT.paintRange = (el) => {
    const min = +el.min || 0, max = +el.max || 100, v = +el.value;
    el.style.setProperty('--p', (((v - min) / (max - min || 1)) * 100).toFixed(2) + '%');
  };
  AT.paintRanges = (root) => { root.querySelectorAll('input[type="range"]').forEach(AT.paintRange); };
  document.addEventListener('input', (e) => {
    if (e.target && e.target.type === 'range') AT.paintRange(e.target);
  });

  /* ---------- frame loop: visualizers register hooks here ---------- */
  AT.frameN = 0;
  const hooks = new Set();
  AT.onFrame = (fn) => { hooks.add(fn); };
  setInterval(() => {
    AT.frameN++;
    if (AT.frameN % 3 === 0 && AT.paintRunButtons) AT.paintRunButtons();
    const now = performance.now() / 1000;
    hooks.forEach((fn) => {
      let keep = true;
      try { keep = fn(now, AT.frameN) !== false; } catch (e) { console.error(e); }
      if (!keep) hooks.delete(fn);
    });
  }, 33);

  /* ---------- palette: canvases read theme colours from here ---------- */
  AT.readPalette = () => {
    const cs = getComputedStyle(document.body);
    const g = (n) => cs.getPropertyValue(n).trim();
    AT.palette = {
      accent: g('--accent'), accent2: g('--accent2'), ok: g('--ok'), bad: g('--bad'), warn: g('--warn'),
      text: g('--text'), dim: g('--text-dim'), display: g('--display'), line: g('--line'), line2: g('--line2'),
      panel: g('--panel-solid'), edge: g('--panel-edge')
    };
  };

  /* ---------- training: a run in progress ---------- */
  // Each training section registers a check. Pop-ups (level ups, badges, invites) wait until none of them is running.
  AT.trainingChecks = {};
  AT.trainingCheck = (key, fn) => { AT.trainingChecks[key] = fn; };
  AT.isTraining = () => Object.keys(AT.trainingChecks).some((k) => AT.safe(() => AT.trainingChecks[k]()) === true);

  /* ---------- toast ---------- */
  let toastTimer = null;
  AT.toast = (msg) => {
    const t = document.getElementById('toast');
    if (!t) return;
    t.textContent = msg;
    t.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => t.classList.remove('show'), 2600);
  };

  /* ---------- drag and drop, or click to pick a file ---------- */
  AT.dropZone = (zone, input, handler) => {
    zone.tabIndex = 0;
    zone.addEventListener('click', () => input.click());
    zone.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); input.click(); }
    });
    input.addEventListener('change', () => {
      if (input.files[0]) handler(input.files[0]);
      input.value = '';
    });
    ['dragenter', 'dragover'].forEach((ev) => zone.addEventListener(ev, (e) => { e.preventDefault(); zone.classList.add('over'); }));
    ['dragleave', 'drop'].forEach((ev) => zone.addEventListener(ev, (e) => { e.preventDefault(); zone.classList.remove('over'); }));
    zone.addEventListener('drop', (e) => {
      const f = e.dataTransfer && e.dataTransfer.files[0];
      if (f) handler(f);
    });
  };
})();
