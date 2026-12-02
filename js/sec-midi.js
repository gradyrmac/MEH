/* Section: MIDI. Reads Standard MIDI Files (format 0 and 1, tick timing), shows a piano roll,
   lets you mute tracks, and plays the song through the Tone generator's wave (or one you pick here). */
(function () {
  'use strict';
  const AT = window.AT;
  const esc = AT.esc;
  const GROUP = 'midi';

  const MD = {
    song: null,       // { name, ppq, bpm, duration, tracks:[{name, count, notes:[{s,d,m,v}]}] }
    enabled: [],      // per track on/off
    sched: [],        // notes for the current play run, sorted by start time
    idx: 0,
    playing: false,
    origin: 0,        // audio clock time when song position 0 would sound
    speed: 1,
    pos: 0,           // song position in seconds while stopped
    inst: '',         // '' = use the Tone generator's wave
    grid: true        // the pitch rows and beat lines behind the falling notes
  };

  AT.group(GROUP).onHalt = () => {
    if (MD.playing) MD.pos = songPos();
    MD.playing = false;
  };

  const wave = () => MD.inst || (AT.toneWave ? AT.toneWave() : 'sine');

  /* ---------- parsing ---------- */
  function parseSMF(buf) {
    const dv = new DataView(buf);
    const str = (o, n) => String.fromCharCode.apply(null, new Uint8Array(buf, o, n));
    if (buf.byteLength < 14 || str(0, 4) !== 'MThd') throw new Error('not a MIDI file');
    const hdrLen = dv.getUint32(4);
    const format = dv.getUint16(8);
    const ntrks = dv.getUint16(10);
    const division = dv.getUint16(12);
    if (division & 0x8000) throw new Error('SMPTE timing is not supported');
    const ppq = division;
    let p = 8 + hdrLen;
    const tracks = [];
    const tempos = [];
    let ti = 0;
    while (ti < ntrks && p + 8 <= buf.byteLength) {
      const id = str(p, 4);
      const len = dv.getUint32(p + 4);
      const start = p + 8, end = Math.min(buf.byteLength, start + len);
      p = start + len;
      if (id !== 'MTrk') continue;
      ti++;
      tracks.push(parseTrack(dv, start, end, tempos));
    }
    return { format, ppq, tracks, tempos };
  }

  function parseTrack(dv, q, end, tempos) {
    let tick = 0, run = 0, name = '';
    const open = new Map();   // key -> [start ticks]
    const notes = [];
    const readVLQ = () => {
      let v = 0, b;
      do { b = dv.getUint8(q++); v = (v << 7) | (b & 0x7f); } while (b & 0x80 && q < end);
      return v;
    };
    try {
      while (q < end) {
        tick += readVLQ();
        const b = dv.getUint8(q);
        let st;
        if (b & 0x80) { st = b; q++; }
        else { if (!run) break; st = run; }
        if (st === 0xff) {
          const type = dv.getUint8(q++);
          const len = readVLQ();
          const s = q;
          if (type === 0x51 && len === 3) {
            const us = (dv.getUint8(s) << 16) | (dv.getUint8(s + 1) << 8) | dv.getUint8(s + 2);
            tempos.push({ tick, us });
          } else if (type === 0x03 && !name) {
            name = String.fromCharCode.apply(null, new Uint8Array(dv.buffer, dv.byteOffset + s, len)).trim();
          }
          q = s + len;
          run = 0;
        } else if (st === 0xf0 || st === 0xf7) {
          q += readVLQ();
          run = 0;
        } else {
          run = st;
          const hi = st & 0xf0, ch = st & 0x0f;
          if (hi === 0xc0 || hi === 0xd0) { q += 1; continue; }
          const note = dv.getUint8(q++), vel = dv.getUint8(q++);
          const key = ch + ':' + note;
          if (hi === 0x90 && vel > 0) {
            if (!open.has(key)) open.set(key, []);
            open.get(key).push({ tick, vel });
          } else if (hi === 0x80 || (hi === 0x90 && vel === 0)) {
            const list = open.get(key);
            if (list && list.length) {
              const on = list.shift();
              notes.push({ t0: on.tick, t1: tick, m: note, v: on.vel });
            }
          }
        }
      }
    } catch (e) {
      console.warn('Track ended early', e);
    }
    open.forEach((list, key) => {
      list.forEach((on) => notes.push({ t0: on.tick, t1: tick, m: +key.split(':')[1], v: on.vel }));
    });
    return { name, raw: notes };
  }

  // Ticks to seconds through the tempo map.
  function makeToSec(tempos, ppq) {
    const map = tempos.slice().sort((a, b) => a.tick - b.tick);
    if (!map.length || map[0].tick > 0) map.unshift({ tick: 0, us: 500000 });
    return (tk) => {
      let sec = 0, lastTick = 0, lastUs = map[0].us;
      for (let i = 1; i < map.length; i++) {
        const t = map[i];
        if (t.tick > tk) break;
        sec += ((t.tick - lastTick) * lastUs) / 1e6 / ppq;
        lastTick = t.tick;
        lastUs = t.us;
      }
      return sec + ((tk - lastTick) * lastUs) / 1e6 / ppq;
    };
  }

  function buildSong(name, parsed) {
    const toSec = makeToSec(parsed.tempos, parsed.ppq);
    let duration = 0;
    const tracks = parsed.tracks.map((tr, i) => {
      const notes = tr.raw.map((n) => {
        const s = toSec(n.t0), e = toSec(n.t1);
        duration = Math.max(duration, e);
        return { s, d: Math.max(0.02, e - s), m: n.m, v: n.v };
      }).sort((a, b) => a.s - b.s);
      return { name: tr.name || 'Track ' + (i + 1), count: notes.length, notes };
    }).filter((t) => t.count > 0);
    const firstTempo = parsed.tempos.slice().sort((a, b) => a.tick - b.tick)[0];
    const bpm = Math.round(60000000 / (firstTempo ? firstTempo.us : 500000));
    return { name, ppq: parsed.ppq, bpm, duration, tracks };
  }

  // Built-in demo so the player can be tried without a file.
  function demoSong() {
    // C, Am, F, G as offsets from C4, one bar (2 seconds) each
    const prog = [[0, 4, 7, 12], [-3, 0, 4, 9], [-7, -3, 0, 5], [-5, -1, 2, 7]];
    const notes = [];
    const step = 0.25;
    prog.forEach((chord, bar) => {
      for (let k = 0; k < 8; k++) {
        const off = chord[k % chord.length];
        notes.push({ s: bar * 2 + k * step, d: step * 0.9, m: 60 + off, v: 90 });
      }
    });
    const bass = [];
    [48, 45, 41, 43].forEach((m, i) => {
      bass.push({ s: i * 2, d: 1.9, m, v: 100 });
      bass.push({ s: i * 2 + 1, d: 0.9, m: m + 12, v: 80 });
    });
    const duration = 8;
    return {
      name: 'Demo loop', ppq: 480, bpm: 120, duration,
      tracks: [
        { name: 'Track 1', count: notes.length, notes },
        { name: 'Track 2', count: bass.length, notes: bass }
      ]
    };
  }

  /* ---------- playback ---------- */
  function songPos() {
    if (!MD.playing || !AT.ctx) return MD.pos;
    return Math.max(0, (AT.ctx.currentTime - MD.origin) * MD.speed);
  }

  function buildSched() {
    const list = [];
    if (!MD.song) return list;
    MD.song.tracks.forEach((tr, i) => {
      if (MD.enabled[i] === false) return;
      tr.notes.forEach((n) => list.push(n));
    });
    return list.sort((a, b) => a.s - b.s);
  }

  // Starts playback from a song position, mapping song time to the audio clock.
  function playFrom(p) {
    if (!MD.song) return;
    const c = AT.ensureAudio();
    AT.halt(GROUP);
    MD.sched = buildSched();
    MD.idx = 0;
    while (MD.idx < MD.sched.length && MD.sched[MD.idx].s < p) MD.idx++;
    MD.origin = c.currentTime + 0.05 - p / MD.speed;
    MD.pos = p;
    MD.playing = true;
    AT.every(GROUP, 25, schedule);
  }

  function schedule() {
    const c = AT.ctx;
    if (!MD.playing || !c) return;
    const now = c.currentTime, horizon = now + 0.15;
    const w = wave();
    while (MD.idx < MD.sched.length) {
      const n = MD.sched[MD.idx];
      const when = MD.origin + n.s / MD.speed;
      if (when > horizon) break;
      MD.idx++;
      if (when < now - 0.02) continue;
      const level = 0.05 + 0.13 * (n.v / 127);
      AT.tone(GROUP, w, AT.hzFromMidi(n.m), when, Math.max(0.03, n.d / MD.speed), level, 0.006, Math.min(0.12, n.d / MD.speed));
    }
    if (MD.idx >= MD.sched.length && songPos() > MD.song.duration + 0.6) {
      MD.playing = false;
      MD.pos = 0;
      AT.halt(GROUP);
      AT.refresh();
    }
  }

  const fmtTime = (s) => {
    const m = Math.floor(s / 60), sec = Math.floor(s % 60);
    return m + ':' + (sec < 10 ? '0' : '') + sec;
  };

  /* ---------- loading ---------- */
  function setSong(song) {
    MD.song = song;
    MD.enabled = song.tracks.map(() => true);
    MD.pos = 0;
    MD.idx = 0;
    AT.halt(GROUP);
    AT.refresh();
  }

  async function loadFile(f) {
    try {
      const buf = await f.arrayBuffer();
      const parsed = parseSMF(buf);
      const song = buildSong(f.name.replace(/\.[^.]+$/, '').slice(0, 48), parsed);
      if (!song.tracks.length) throw new Error('no notes');
      setSong(song);
      AT.toast('Loaded ' + song.name);
    } catch (e) {
      console.error(e);
      AT.toast("Couldn't read that as a MIDI file");
    }
  }

  /* ---------- rendering ---------- */
  const hueOfTrack = (i) => (i * 67 + 200) % 360;

  // Falling notes. Each note slides left toward a hit line, and it sounds as it reaches the line.
  // Past the line it keeps sliding for a short buffer, then fades. The grid is optional.
  const TRACK_COLOURS = ['accent', 'accent2', 'ok', 'warn', 'bad'];

  function drawFall(cv) {
    const { g, w, h } = AT.fitCanvas(cv);
    const p = AT.pal();
    g.clearRect(0, 0, w, h);
    g.globalAlpha = 0.92;
    g.fillStyle = p.display;
    g.fillRect(0, 0, w, h);
    g.globalAlpha = 1;
    if (!MD.song) {
      g.fillStyle = p.dim;
      g.font = '600 13px system-ui, sans-serif';
      g.fillText('No song yet. Drop a MIDI file above, or try the demo.', 14, h / 2);
      return;
    }
    const song = MD.song;
    let lo = 127, hi = 0;
    song.tracks.forEach((tr, i) => {
      if (MD.enabled[i] === false) return;
      tr.notes.forEach((n) => { if (n.m < lo) lo = n.m; if (n.m > hi) hi = n.m; });
    });
    if (hi < lo) { lo = 48; hi = 72; }
    lo = Math.max(0, lo - 2); hi = Math.min(127, hi + 2);
    const span = Math.max(12, hi - lo + 1);
    const rowH = h / span;
    const pos = songPos();
    const hitX = w * 0.2;                 // the line notes sound on
    const pxPerSec = (w - hitX) / 4;      // four seconds of notes show to the right of the line
    const yOf = (m) => h - (m - lo + 1) * rowH;

    if (MD.grid) {
      g.fillStyle = p.accent2;
      for (let m = lo; m <= hi; m++) {
        g.globalAlpha = m % 12 === 0 ? 0.4 : 0.14;
        g.fillRect(0, yOf(m) + rowH - 1, w, 1);
      }
      const beat = 60 / (song.bpm || 120);
      for (let k = Math.floor(pos / beat); ; k++) {
        const x = hitX + (k * beat - pos) * pxPerSec;
        if (x > w) break;
        if (x < 0) continue;
        g.globalAlpha = k % 4 === 0 ? 0.4 : 0.14;
        g.fillRect(Math.round(x), 0, 1, h);
      }
      g.globalAlpha = 1;
    }

    const cols = TRACK_COLOURS.map((k) => p[k]);
    song.tracks.forEach((tr, i) => {
      if (MD.enabled[i] === false) return;
      const col = cols[i % cols.length];
      tr.notes.forEach((n) => {
        const x = hitX + (n.s - pos) * pxPerSec;
        const nw = Math.max(3, n.d * pxPerSec);
        if (x > w || x + nw < 0) return;
        // Notes left of the line fade over the buffer, so they never pop out.
        const fade = x < hitX ? Math.max(0, Math.min(1, (x + nw) / (hitX * 0.8))) : 1;
        if (fade <= 0) return;
        const sounding = MD.playing && pos >= n.s && pos < n.s + n.d;
        g.globalAlpha = fade * (sounding ? 1 : 0.85);
        g.fillStyle = col;
        g.fillRect(x, yOf(n.m) + 1, nw, Math.max(2, rowH - 2));
      });
    });

    // The hit line, with a soft band of light around it.
    g.globalAlpha = 0.12;
    g.fillStyle = p.warn;
    g.fillRect(hitX - 10, 0, 20, h);
    g.globalAlpha = 0.9;
    g.fillRect(hitX - 1, 0, 2, h);
    g.globalAlpha = 1;
  }

  function trackListHTML() {
    if (!MD.song) return '<div class="trk empty">Tracks appear here once a song is loaded.</div>';
    return MD.song.tracks.map((tr, i) => {
      const on = MD.enabled[i] !== false;
      return `<button class="trk${on ? '' : ' off'}" data-act="track" data-i="${i}">
        <i style="background:hsl(${hueOfTrack(i)} 82% 52%)"></i>
        <span><b>${esc(tr.name)}</b><small>${tr.count} notes</small></span>
        <em>${on ? 'On' : 'Muted'}</em></button>`;
    }).join('');
  }

  function update(root) {
    const info = root.querySelector('[data-role="info"]');
    if (info) {
      info.innerHTML = MD.song
        ? `<span class="midi-info"><b>${esc(MD.song.name)}</b> · ${MD.song.bpm} BPM · ${fmtTime(MD.song.duration)} · ${MD.song.tracks.reduce((s, t) => s + t.count, 0)} notes</span>`
        : '<span class="midi-info muted">Nothing loaded</span>';
    }
    const seek = root.querySelector('[data-role="seek"]');
    if (seek) {
      seek.max = MD.song ? MD.song.duration.toFixed(2) : 0;
      if (document.activeElement !== seek) seek.value = songPos().toFixed(2);
    }
    const time = root.querySelector('[data-role="time"]');
    if (time) time.textContent = fmtTime(songPos()) + ' / ' + fmtTime(MD.song ? MD.song.duration : 0);
    const tl = root.querySelector('[data-role="tracks"]');
    if (tl) tl.innerHTML = trackListHTML();
    const pb = root.querySelector('[data-act="play"]');
    if (pb) pb.textContent = MD.playing ? 'Pause' : 'Play';
    const cv = root.querySelector('[data-viz="fall"]');
    if (cv) drawFall(cv);
    const gb = root.querySelector('[data-act="grid"]');
    if (gb) gb.classList.toggle('on', MD.grid);
  }

  AT.define({
    id: 'midi',
    title: 'MIDI player',
    wide: true,
    mount(root) {
      const insts = [['', 'Tone generator wave']].concat(AT.waveList().map((w) => [w, AT.waveName(w)]));
      root.innerHTML = `
        <div class="sx-bar">
          <button class="btn sm go" data-act="play">Play</button>
          <button class="btn sm" data-act="restart">Restart</button>
          <button class="btn sm warn" data-halt="${GROUP}">Halt</button>
          <label class="field">Speed
            <select class="sel" data-role="speed">
              ${[0.25, 0.5, 0.75, 1, 1.25, 1.5, 2].map((s) => `<option value="${s}"${s === MD.speed ? ' selected' : ''}>${Math.round(s * 100)}%</option>`).join('')}
            </select></label>
          <label class="field">Sound
            <select class="sel" data-role="inst">
              ${insts.map(([v, l]) => `<option value="${esc(v)}"${v === MD.inst ? ' selected' : ''}>${esc(l)}</option>`).join('')}
            </select></label>
          <button class="btn sm" data-act="demo">Load demo</button>
          <button class="btn sm${MD.grid ? ' on' : ''}" data-act="grid">Grid</button>
        </div>
        <div class="drop" data-role="drop">Drop a .mid or .midi file here, or click to pick one</div>
        <input type="file" data-role="file" accept=".mid,.midi,audio/midi" hidden>
        <div class="midi-top" data-role="info"></div>
        <div class="sx-seek">
          <input type="range" class="sx-grow" data-role="seek" min="0" max="0" step="0.01" value="0">
          <span class="muted" data-role="time">0:00 / 0:00</span>
        </div>
        <canvas class="roll" data-viz="fall" height="280"></canvas>
        <div class="trk-list" data-role="tracks"></div>`;

      root.addEventListener('click', (e) => {
        const b = e.target.closest('[data-act]');
        if (!b) return;
        const act = b.dataset.act;
        if (act === 'play') {
          if (MD.playing) { MD.pos = songPos(); AT.halt(GROUP); }
          else playFrom(MD.pos >= (MD.song ? MD.song.duration : 0) ? 0 : MD.pos);
        } else if (act === 'restart') playFrom(0);
        else if (act === 'demo') setSong(demoSong());
        else if (act === 'grid') MD.grid = !MD.grid;
        else if (act === 'track') {
          const i = +b.dataset.i;
          MD.enabled[i] = MD.enabled[i] === false;
          if (MD.playing) playFrom(songPos());
        }
        AT.refresh();
      });

      root.addEventListener('change', (e) => {
        const role = e.target.dataset.role;
        if (role === 'speed') {
          const was = songPos();
          MD.speed = +e.target.value;
          if (MD.playing) playFrom(was);
        } else if (role === 'inst') {
          MD.inst = e.target.value;
        } else if (role === 'seek') {
          const p = +e.target.value;
          if (MD.playing) playFrom(p);
          else MD.pos = p;
        }
        AT.refresh();
      });

      root.addEventListener('input', (e) => {
        if (e.target.dataset.role === 'seek') {
          const p = +e.target.value;
          const time = root.querySelector('[data-role="time"]');
          if (time) time.textContent = fmtTime(p) + ' / ' + fmtTime(MD.song ? MD.song.duration : 0);
        }
      });

      AT.dropZone(root.querySelector('[data-role="drop"]'), root.querySelector('[data-role="file"]'), loadFile);
      update(root);
    },
    update,
    serialize() {
      return { speed: MD.speed, inst: MD.inst, enabled: MD.enabled.slice(), grid: MD.grid, demo: !!MD.song && MD.song.name.indexOf('Demo') === 0 };
    },
    restore(o) {
      if (!o) return;
      AT.halt(GROUP);
      const sp = +o.speed;
      MD.speed = [0.25, 0.5, 0.75, 1, 1.25, 1.5, 2].includes(sp) ? sp : 1;
      MD.inst = AT.waveList().includes(o.inst) ? o.inst : '';
      MD.grid = o.grid !== false;
      if (o.demo) { MD.song = demoSong(); MD.enabled = MD.song.tracks.map(() => true); }
      if (Array.isArray(o.enabled) && MD.song) MD.enabled = MD.song.tracks.map((_, i) => o.enabled[i] !== false);
    },
    reset() {
      AT.halt(GROUP);
      MD.song = null; MD.enabled = []; MD.pos = 0; MD.speed = 1; MD.inst = ''; MD.idx = 0;
    }
  });

  AT.onFrame(() => {
    const cv = document.querySelector('[data-viz="fall"]');
    if (cv && MD.playing) drawFall(cv);
    const root = document.querySelector('[data-section="midi"] .body');
    if (root && MD.playing) {
      const seek = root.querySelector('[data-role="seek"]');
      if (seek && document.activeElement !== seek) seek.value = songPos().toFixed(2);
      const time = root.querySelector('[data-role="time"]');
      if (time) time.textContent = fmtTime(songPos()) + ' / ' + fmtTime(MD.song ? MD.song.duration : 0);
      const pb = root.querySelector('[data-act="play"]');
      if (pb && pb.textContent !== 'Pause') pb.textContent = 'Pause';
    }
  });

  // Used by the profile: turn a MIDI file's bytes into a song (tracks of notes with times in seconds).
  AT.midi = { parse: (buf, name) => buildSong(name, parseSMF(buf)) };

})();
