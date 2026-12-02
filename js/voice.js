/* Shared voices. Sections pick Wave (the tone generator's wave) or Piano per section.
   AT.voice(group, freq, when, dur, level) plays whichever the group has chosen.
   Piano is always the recorded sample, pitched to each note. There is no synth fallback. */
(function () {
  'use strict';
  const AT = window.AT;

  AT.instr = {};
  // The master Default sound. A section's own Wave/Piano switch overrides it until the master changes.
  // Named defInstr, not master: AT.master is the Web Audio output node in core.js.
  AT.defInstr = 'wave';
  AT.instrOf = (g) => AT.instr[g] || AT.defInstr;
  AT.effInstr = (g) => (AT.instrOf(g) === 'piano' ? 'piano' : 'wave');
  AT.samples = {};
  AT.pianoQueue = [];   // notes asked for before the sample has loaded; played as soon as it has
  const SAMPLES = { piano: { url: 'audio/piano_a4.mp3', hz: 440 } };

  function playSample(smp, key, freq, t, dur, level) {
    const c = AT.ensureAudio();
    const src = c.createBufferSource();
    src.buffer = smp.buffer;
    src.playbackRate.value = freq / smp.hz;
    const g = c.createGain();
    // A 12 ms ease in, so the sample never starts with a click.
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(level * 2.6, t + 0.012);
    g.gain.setValueAtTime(level * 2.6, t + Math.max(0.012, dur - 0.2));
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(g);
    g.connect(AT.out(key));
    AT.track(key, src);
    src.start(t);
    src.stop(t + dur + 0.05);
    return src;
  }

  function loadSample(name) {
    const info = SAMPLES[name];
    if (!info || AT.samples[name]) return;
    AT.samples[name] = { loading: true };
    fetch(info.url)
      .then((r) => r.arrayBuffer())
      .then((b) => AT.ensureAudio().decodeAudioData(b))
      .then((buf) => {
        AT.samples[name] = { buffer: buf, hz: info.hz };
        const c = AT.ensureAudio();
        AT.pianoQueue.splice(0).forEach((it) => playSample(AT.samples.piano, it.key, it.freq, c.currentTime + 0.05, it.dur, it.level));
      })
      .catch(() => {
        AT.samples[name] = { failed: true };
        AT.pianoQueue.length = 0;
        AT.safe(() => AT.toast('Piano sample failed to load'));
      });
  }

  // Starts the piano download early, so the first note doesn't wait for it.
  AT.preload = () => loadSample('piano');

  AT.pluck = (key, freq, when, dur, level = 0.16) => {
    if (AT.markUse) AT.markUse(); // a tone or mic started: a real use, so today counts for the streak
    const c = AT.ensureAudio();
    const t = when == null ? c.currentTime : when;
    loadSample('piano');
    const smp = AT.samples.piano;
    if (smp && smp.buffer) return playSample(smp, key, freq, t, dur, level);
    if (smp && smp.failed) return null;
    AT.pianoQueue.push({ key, freq, dur, level });
    return null;
  };

  // Stops a group's sound now with a short fade. Unlike halt, the section keeps its state.
  AT.silence = (key) => {
    const g = AT.group(key);
    const old = g.out;
    const list = Array.from(g.nodes);
    g.nodes.clear();
    g.out = null;
    for (let i = AT.pianoQueue.length - 1; i >= 0; i--) {
      if (AT.pianoQueue[i].key === key) AT.pianoQueue.splice(i, 1);
    }
    if (old) {
      // A 50 ms ramp to silence, then the notes stop. Stopping mid-wave is what made the clicks.
      const now = AT.ctx.currentTime;
      old.gain.cancelScheduledValues(now);
      old.gain.setValueAtTime(old.gain.value, now);
      old.gain.linearRampToValueAtTime(0, now + 0.05);
      setTimeout(() => {
        list.forEach((n) => { try { n.stop(); } catch (e) { /* already ended */ } });
        old.disconnect();
      }, 90);
    }
  };

  AT.voice = (key, freq, when, dur, level = 0.16) => {
    const t = when == null || !isFinite(when) ? AT.ensureAudio().currentTime : when;
    if (AT.effInstr(key) === 'piano' && isFinite(freq)) {
      loadSample('piano');
      // If the sample could not load, use Wave so the section is never silent.
      if (!(AT.samples.piano && AT.samples.piano.failed)) return AT.pluck(key, freq, t, dur, level * 2.2);
    }
    return AT.tone(key, AT.toneWave ? AT.toneWave() : 'sine', freq, t, dur, level);
  };

  // Wave / Piano switch for a section.
  AT.instrSeg = (g) => {
    const cur = AT.instrOf(g);
    return `<div class="seg instr" title="Sound">` +
      `<button data-instr="${g}" data-v="wave" class="${cur === 'wave' ? 'on' : ''}">Wave</button>` +
      `<button data-instr="${g}" data-v="piano" class="${cur === 'piano' ? 'on' : ''}">Piano</button></div>`;
  };

  // Highlights each Wave/Piano switch from the choice it really makes, so none can show a stale choice.
  AT.syncInstr = () => {
    document.querySelectorAll('[data-instr]').forEach((x) => {
      x.classList.toggle('on', x.dataset.v === AT.instrOf(x.dataset.instr));
    });
  };
  const refreshAll = AT.refresh;
  AT.refresh = () => { refreshAll(); AT.syncInstr(); };

  document.addEventListener('click', (e) => {
    const b = e.target.closest && e.target.closest('[data-instr]');
    if (!b) return;
    AT.instr[b.dataset.instr] = b.dataset.v === 'piano' ? 'piano' : 'wave';
    AT.syncInstr();
  });
})();
