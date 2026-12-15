/* Shared voices. Sections pick Wave (the tone generator's wave), Piano or Meow per section.
   AT.voice(group, freq, when, dur, level) plays whichever the group has chosen.
   Piano and Meow are recorded samples, pitched to each note. There is no synth fallback. */
(function () {
  'use strict';
  const AT = window.AT;

  AT.instr = {};
  // The master Default sound. A section's own switch overrides it until the master changes.
  // Named defInstr, not master: AT.master is the Web Audio output node in core.js.
  AT.defInstr = 'wave';
  // Meow is unlocked by level (see sec-profile.js). Until the profile loads, Meow stays off.
  AT.soundUnlocked = AT.soundUnlocked || ((id) => id !== 'meow');
  AT.instrOf = (g) => AT.instr[g] || AT.defInstr;
  // The sound a group really plays: 'piano', 'meow' or 'wave'. A locked Meow falls back to wave.
  AT.effInstr = (g) => {
    const v = AT.instrOf(g);
    if (v === 'piano') return 'piano';
    if (v === 'meow' && AT.soundUnlocked('meow')) return 'meow';
    return 'wave';
  };
  AT.samples = {};
  AT.pianoQueue = [];   // notes asked for before their sample has loaded; played as soon as it has
  // hz is the pitch the recording sounds at, measured from its harmonics (they sit at whole multiples of it).
  // The piano is left as it was for now. Note: this recording measures as A3 (220 Hz), so with hz 440 every piano
  // note plays an octave low. The new piano is due in a later update.
  // Meow comes from a soundfont: one recording per key from A3 (57) to C6 (84), so notes in that range play at
  // the pitch they were recorded at, with no stretching; notes outside it stretch the nearest end.
  const CAT_LO = 57, CAT_HI = 84;
  const SAMPLES = { piano: { url: 'audio/piano_a4.mp3', hz: 440 } };
  for (let m = CAT_LO; m <= CAT_HI; m++) SAMPLES['meow' + m] = { url: 'audio/cat/' + m + '.mp3', hz: 440 * Math.pow(2, (m - 69) / 12) };
  // The recording a note plays from: piano has one, Meow the cat note nearest the note asked for.
  function sampleFor(name, freq) {
    if (name !== 'meow') return name;
    const m = Math.round(69 + 12 * Math.log2(freq / 440));
    return 'meow' + Math.min(CAT_HI, Math.max(CAT_LO, m));
  }

  function playSample(smp, key, freq, t, dur, level) {
    const c = AT.ensureAudio();
    const src = c.createBufferSource();
    src.buffer = smp.buffer;
    src.playbackRate.value = freq / smp.hz;
    const g = c.createGain();
    // A 4 ms ease in on top of the cleaned start (see cleanStart), just enough that nothing clicks.
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(level * 2.6, t + 0.004);
    g.gain.setValueAtTime(level * 2.6, t + Math.max(0.004, dur - 0.2));
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(g);
    g.connect(AT.out(key));
    AT.track(key, src);
    src.start(t);
    src.stop(t + dur + 0.05);
    return src;
  }

  // Cleans a recording's start once, when it loads:
  // 1. Cuts the silence before the note (the piano file had about 29 ms), so every note sounds on its beat.
  // 2. Smooths the first 25 ms with a gentle low-pass that fades out, which removes the hard jump
  //    in the piano file that clicked on every note, while the note keeps its attack.
  // 3. A 5 ms fade in from silence.
  function cleanStart(buf) {
    const sr = buf.sampleRate;
    let peak = 0;
    for (let ch = 0; ch < buf.numberOfChannels; ch++) {
      const d = buf.getChannelData(ch);
      for (let i = 0; i < d.length; i++) { const v = Math.abs(d[i]); if (v > peak) peak = v; }
    }
    if (!peak) return buf;
    let onset = buf.length;
    for (let ch = 0; ch < buf.numberOfChannels; ch++) {
      const d = buf.getChannelData(ch);
      for (let i = 0; i < d.length; i++) if (Math.abs(d[i]) > peak * 0.015) { onset = Math.min(onset, i); break; }
    }
    const start = Math.max(0, onset - Math.round(0.001 * sr));
    const len = buf.length - start;
    const out = new AudioBuffer({ length: len, numberOfChannels: buf.numberOfChannels, sampleRate: sr });
    const N = Math.min(len, Math.round(0.025 * sr)), F = Math.min(len, Math.round(0.005 * sr));
    const a = 1 - Math.exp(-2 * Math.PI * 1500 / sr);
    for (let ch = 0; ch < buf.numberOfChannels; ch++) {
      const src = buf.getChannelData(ch).subarray(start);
      const d = new Float32Array(src);
      let y = 0;
      for (let k = 0; k < N; k++) {
        y += a * (src[k] - y);
        const w = 0.5 - 0.5 * Math.cos(Math.PI * k / N);   // 0 = all smoothed, 1 = the raw recording
        d[k] = y * (1 - w) + src[k] * w;
      }
      for (let k = 0; k < F; k++) d[k] *= 0.5 - 0.5 * Math.cos(Math.PI * k / F);
      out.copyToChannel(d, ch);
    }
    return out;
  }

  function loadSample(name) {
    const info = SAMPLES[name];
    if (!info || AT.samples[name]) return;
    AT.samples[name] = { loading: true };
    fetch(info.url)
      .then((r) => r.arrayBuffer())
      .then((b) => AT.ensureAudio({ quiet: true }).decodeAudioData(b))   // loading a sound isn't playing
      .then((buf) => {
        let clean = buf;
        try { clean = cleanStart(buf); } catch (e) { /* an old browser without AudioBuffer(): play it as recorded */ }
        AT.samples[name] = { buffer: clean, hz: info.hz };
        const c = AT.ensureAudio({ quiet: true });
        const waiting = AT.pianoQueue.filter((it) => it.name === name);
        AT.pianoQueue = AT.pianoQueue.filter((it) => it.name !== name);
        waiting.forEach((it) => playSample(AT.samples[name], it.key, it.freq, c.currentTime + 0.05, it.dur, it.level));
      })
      .catch(() => {
        AT.samples[name] = { failed: true };
        AT.pianoQueue = AT.pianoQueue.filter((it) => it.name !== name);
        AT.safe(() => AT.toast((name.startsWith('meow') ? 'Meow' : 'Piano') + ' sample failed to load'));
      });
  }

  // The performance.now() time at which audio scheduled for ctxTime (AudioContext seconds) is heard.
  // Uses the browser's output timestamp, so a timer started with it begins when the sound is heard, not when it was scheduled.
  AT.heardAt = (ctxTime) => {
    const c = AT.ensureAudio();
    const ts = c.getOutputTimestamp ? c.getOutputTimestamp() : null;
    if (ts && ts.performanceTime > 0 && c.state === 'running') return ts.performanceTime + (ctxTime - ts.contextTime) * 1000;
    return performance.now() + (ctxTime - c.currentTime + (c.outputLatency || 0)) * 1000;
  };

  // Starts the piano download early, so the first note doesn't wait for it.
  AT.preload = () => loadSample('piano');

  // Plays one note from a named sample ('piano' or 'meow'). Queues it if the sample is still loading.
  function sampleNote(inst, key, freq, when, dur, level) {
    if (AT.markUse) AT.markUse(); // Piano and Meow notes count for the streak too, like Wave notes
    const c = AT.ensureAudio();
    const t = when == null ? c.currentTime : when;
    const name = sampleFor(inst, freq);
    if (inst === 'meow') for (let m = CAT_LO; m <= CAT_HI; m++) loadSample('meow' + m);   // the whole cat, small files
    loadSample(name);
    const smp = AT.samples[name];
    if (smp && smp.buffer) return playSample(smp, key, freq, t, dur, level);
    if (smp && smp.failed) return null;
    AT.pianoQueue.push({ name, key, freq, dur, level });
    return null;
  }

  AT.pluck = (key, freq, when, dur, level = 0.16) => {
    if (AT.markUse) AT.markUse(); // a tone or mic started: a real use, so today counts for the streak
    return sampleNote('piano', key, freq, when, dur, level);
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
    const sound = AT.effInstr(key);
    if (sound !== 'wave' && isFinite(freq)) {
      const name = sampleFor(sound, freq);
      loadSample(name);
      // If the sample could not load, use Wave so the section is never silent.
      if (!(AT.samples[name] && AT.samples[name].failed)) return sampleNote(sound, key, freq, t, dur, level * 2.2);
    }
    return AT.tone(key, AT.toneWave ? AT.toneWave() : 'sine', freq, t, dur, level);
  };

  // The sounds a section can pick, in the order the switch shows them. Meow shows locked until its level.
  AT.SOUND_CHOICES = [['wave', 'Wave'], ['piano', 'Piano'], ['meow', 'Meow']];
  // Wave / Piano / Meow switch for a section.
  AT.instrSeg = (g) => {
    const cur = AT.instrOf(g);
    const btn = ([v, label]) => {
      const locked = v === 'meow' && !AT.soundUnlocked('meow');
      const cls = [cur === v ? 'on' : '', locked ? 'locked' : ''].filter(Boolean).join(' ');
      return `<button data-instr="${g}" data-v="${v}" class="${cls}"${locked ? ` title="Unlocks at level ${window.MEH_BALANCE.UNLOCK.MEOW}"` : ''}>${label}</button>`;
    };
    return `<div class="seg instr" title="Sound">${AT.SOUND_CHOICES.map(btn).join('')}</div>`;
  };

  // Highlights each switch from the choice it really makes, so none can show a stale choice.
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
    const v = b.dataset.v;
    if (v === 'meow' && !AT.soundUnlocked('meow')) { AT.toast('Meow unlocks at level ' + window.MEH_BALANCE.UNLOCK.MEOW); return; }
    AT.instr[b.dataset.instr] = ['piano', 'meow'].includes(v) ? v : 'wave';
    AT.syncInstr();
  });
})();
