/* Section: Circle of fifths. Toggle notes on the ring, drop in a shape preset, play them,
   and optionally show the colour wheel behind the notes. */
(function () {
  'use strict';
  const AT = window.AT;
  const T = AT.theory;
  const esc = AT.esc;
  const GROUP = 'circle';

  const SHAPES = [
    { id: 'maj', name: 'Major', offs: [0, 4, 7] },
    { id: 'min', name: 'Minor', offs: [0, 3, 7] },
    { id: 'dim', name: 'Diminished', offs: [0, 3, 6] },
    { id: 'aug', name: 'Augmented', offs: [0, 4, 8] },
    { id: 'dom7', name: 'Dominant 7', offs: [0, 4, 7, 10] },
    { id: 'maj7', name: 'Major 7', offs: [0, 4, 7, 11] },
    { id: 'min7', name: 'Minor 7', offs: [0, 3, 7, 10] },
    { id: 'scale', name: 'Major scale', offs: [0, 2, 4, 5, 7, 9, 11] },
    { id: 'pent', name: 'Minor pentatonic', offs: [0, 3, 5, 7, 10] },
    { id: 'whole', name: 'Whole tone', offs: [0, 2, 4, 6, 8, 10] },
    { id: 'chrom', name: 'Chromatic', offs: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11] },
    { id: 'clear', name: 'Clear', offs: [] }
  ];

  const C = { on: new Set([0, 4, 7]), root: 0, connect: 'pitch', wheel: false, just: false, flats: true, shape: 'maj' };

  const sameList = (a, b) => a.length === b.length && a.every((x, i) => x === b[i]);

  // Chord templates as semitones above the root. Matching is by set, not by order.
  const CHORD_T = [
    ['', [0, 4, 7]], ['m', [0, 3, 7]], ['dim', [0, 3, 6]], ['aug', [0, 4, 8]],
    ['sus2', [0, 2, 7]], ['sus4', [0, 5, 7]], ['6', [0, 4, 7, 9]], ['m6', [0, 3, 7, 9]],
    ['7', [0, 4, 7, 10]], ['maj7', [0, 4, 7, 11]], ['m7', [0, 3, 7, 10]], ['m7b5', [0, 3, 6, 10]],
    ['dim7', [0, 3, 6, 9]], ['mMaj7', [0, 3, 7, 11]], ['5', [0, 7]]
  ];
  const EXT_NAME = { 2: '9', 5: '11', 9: '13' };

  // Works out a chord symbol like Cmaj7 (omit 5) or G9 from the toggled notes. Returns null if none fits.
  function chordSymbol(pcs) {
    let best = null;
    pcs.forEach((r) => {
      const rel = new Set(pcs.map((p) => (p - r + 12) % 12));
      CHORD_T.forEach(([suf, ints]) => {
        const missing = ints.filter((i) => !rel.has(i));
        if (missing.length > 1 || (missing.length === 1 && missing[0] !== 7)) return;   // only the 5th may go
        const extra = Array.from(rel).filter((i) => !ints.includes(i));
        if (extra.length > 1 || extra.some((i) => !EXT_NAME[i])) return;                // one 9/11/13 at most
        const score = extra.length * 2 + missing.length + (r === C.root ? 0 : 0.5);
        if (!best || score < best.score) best = { score, r, suf, ints, missing, extra };
      });
    });
    if (!best) return null;
    const has7 = best.ints.some((i) => i === 10 || i === 11);
    let sym = T.pcName(best.r, C.flats);
    if (best.extra.length) {
      const e = EXT_NAME[best.extra[0]];
      if (best.suf === '7') sym += e;
      else if (best.suf === 'maj7' || best.suf === 'm7') sym += best.suf.replace('7', '') + e;
      else if (has7) sym += best.suf + e;
      else sym += best.suf + 'add' + e;
    } else {
      sym += best.suf;
    }
    if (best.missing.length) sym += ' (omit 5)';
    return sym;
  }

  // The centre label: the chord symbol if there is one, else a scale name, else the note count.
  function nameSet() {
    const pcs = Array.from(C.on).sort((a, b) => a - b);
    if (!pcs.length) return ['Nothing toggled', ''];
    const sym = chordSymbol(pcs);
    const names = pcs.map((pc) => T.pcName(pc, C.flats)).join(' ');
    if (sym) return [sym, names];
    for (const r of pcs) {
      const rel = pcs.map((p) => (p - r + 12) % 12).sort((a, b) => a - b);
      for (const sc of T.SCALES) {
        const offs = T.scaleOffsets(sc.steps).slice(0, -1).sort((a, b) => a - b);
        if (rel.length === offs.length && rel.every((x, i) => x === offs[i])) return [T.pcName(r, C.flats) + ' ' + sc.name, names];
      }
    }
    return [pcs.length + ' notes', names];
  }

  /* ---------- drawing ---------- */
  function svgFor() {
    const cx = 200, cy = 200, R = 148, inner = 96, minorR = 64;
    const pt = (pc, r) => {
      const a = (T.cofAngle(pc) * Math.PI) / 180;
      return [cx + r * Math.cos(a), cy + r * Math.sin(a)];
    };
    const parts = [];
    parts.push(`<svg viewBox="0 0 400 400" class="cof" role="group" aria-label="Circle of fifths">`);
    parts.push(`<circle cx="${cx}" cy="${cy}" r="${R + 36}" style="fill:var(--accent-soft, rgba(37,99,235,.08))"/>`);
    if (C.wheel) {
      for (let p = 0; p < 12; p++) {
        const r = R + 20;
        const a1 = ((-90 + 30 * p - 15) * Math.PI) / 180, a2 = a1 + Math.PI / 6;
        const x1 = cx + r * Math.cos(a1), y1 = cy + r * Math.sin(a1);
        const x2 = cx + r * Math.cos(a2), y2 = cy + r * Math.sin(a2);
        parts.push(`<path d="M${cx} ${cy} L${x1.toFixed(1)} ${y1.toFixed(1)} A${r} ${r} 0 0 1 ${x2.toFixed(1)} ${y2.toFixed(1)} Z" style="fill:hsl(${p * 30} 80% 58%);opacity:.3"/>`);
      }
    }
    parts.push(`<circle cx="${cx}" cy="${cy}" r="${R + 22}" style="fill:none;stroke:var(--line2, rgba(20,60,100,.25));stroke-width:1.2"/>`);
    parts.push(`<circle cx="${cx}" cy="${cy}" r="${inner}" style="fill:none;stroke:var(--line2, rgba(20,60,100,.18));stroke-width:1"/>`);
    for (let pc = 0; pc < 12; pc++) {
      const [x1, y1] = pt(pc, R + 22), [x2, y2] = pt(pc, R + 30);
      parts.push(`<line x1="${x1.toFixed(1)}" y1="${y1.toFixed(1)}" x2="${x2.toFixed(1)}" y2="${y2.toFixed(1)}" style="stroke:var(--line2, rgba(20,60,100,.35));stroke-width:1.2"/>`);
    }
    // The shape goes round the ring in order, so it never crosses itself.
    const pcs = Array.from(C.on);
    if (pcs.length >= 2) {
      const order = pcs.slice().sort((a, b) => T.cofPos(a) - T.cofPos(b));
      const pts = order.map((pc) => pt(pc, R).map((v) => v.toFixed(1)).join(',')).join(' ');
      parts.push(`<polygon points="${pts}" style="fill:var(--accent-soft, rgba(37,99,235,.18));stroke:var(--accent, #2563eb);stroke-width:2;stroke-linejoin:round"/>`);
    }
    // Relative minors sit inside the inner ring, under their major.
    for (let p = 0; p < 12; p++) {
      const pc = (7 * p) % 12;
      const [x, y] = pt(pc, minorR);
      parts.push(`<text x="${x.toFixed(1)}" y="${y.toFixed(1)}" dominant-baseline="central" text-anchor="middle" style="fill:var(--text-dim, #5b6575);font:600 11px system-ui, sans-serif">${T.pcName((pc + 9) % 12, C.flats)}m</text>`);
    }
    for (let pc = 0; pc < 12; pc++) {
      const [x, y] = pt(pc, R);
      const on = C.on.has(pc);
      // Colour only when the colour wheel is on. Otherwise toggled notes take the theme's accent.
      const fill = on ? (C.wheel ? `hsl(${T.hueOf(pc)} 72% 54%)` : 'var(--accent)') : 'var(--panel-solid, #fff)';
      const stroke = on ? (C.wheel ? `hsl(${T.hueOf(pc)} 72% 40%)` : 'var(--accent)') : 'var(--line2, rgba(20,60,100,.35))';
      const ink = on ? (C.wheel ? '#fff' : 'var(--on-accent, #fff)') : 'var(--text, #17324d)';
      parts.push(
        `<g class="node${on ? ' on' : ''}" data-pc="${pc}" tabindex="0" role="button" aria-pressed="${on}" style="cursor:pointer">` +
        `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="19" style="fill:${fill};stroke:${stroke};stroke-width:1.6"/>` +
        `<text x="${x.toFixed(1)}" y="${y.toFixed(1)}" dominant-baseline="central" text-anchor="middle" style="fill:${ink};font:700 14px system-ui, sans-serif">${T.pcName(pc, C.flats)}</text>` +
        `</g>`
      );
    }
    const [cname, cquality] = nameSet();
    parts.push(`<text x="${cx}" y="${cy - 2}" dominant-baseline="central" text-anchor="middle" style="fill:var(--text, #17324d);font:700 22px system-ui, sans-serif">${esc(cname)}</text>`);
    parts.push(`<text x="${cx}" y="${cy + 20}" dominant-baseline="central" text-anchor="middle" style="fill:var(--text-dim, #5b6575);font:500 12px system-ui, sans-serif">${esc(cquality)}</text>`);
    parts.push('</svg>');
    return parts.join('');
  }

  function colourChips() {
    const pcs = Array.from(C.on).sort((a, b) => T.cofPos(a) - T.cofPos(b));
    if (!pcs.length) return '<p class="muted">Toggle a note on the ring to see its colour.</p>';
    return pcs.map((pc) => (
      `<span class="chip on"><i class="sx-swatch" style="background:hsl(${T.hueOf(pc)} 78% 56%)"></i>${T.pcName(pc, C.flats)} · ${T.colourName(pc)}</span>`
    )).join('');
  }

  function update(root) {
    const fig = root.querySelector('[data-role="fig"]');
    if (fig) fig.innerHTML = svgFor();
    const side = root.querySelector('[data-role="side"]');
    if (side) {
      const shapeChips = SHAPES.map((s) => (
        `<button class="chip${s.id === C.shape ? ' on' : ''}" data-act="shape" data-id="${s.id}">${esc(s.name)}</button>`
      )).join('');
      const rootChips = T.SHARP.map((n, pc) => (
        `<button class="chip${pc === C.root ? ' on' : ''}" data-act="root" data-pc="${pc}">${C.flats ? T.FLAT[pc] : n}</button>`
      )).join('');
      side.innerHTML = `
        <p class="playing-line">${esc(playingLine())}</p>
        <h4>Shapes</h4>
        <div class="chips">${shapeChips}</div>
        <h4>Root</h4>
        <div class="chips">${rootChips}</div>
        <div class="row tight">
          <button class="btn sm${C.wheel ? ' on' : ''}" data-act="wheel">${C.wheel ? 'Hide' : 'Show'} colour wheel</button>
          <button class="btn sm" data-act="flats">${C.flats ? 'Use sharps' : 'Use flats'}</button>
        </div>
        ${C.wheel ? `<h4>Colours of toggled notes</h4><div class="chips">${colourChips()}</div>` : ''}`;
    }
    const ins = root.querySelector('[data-role="instr"]');
    if (ins) ins.innerHTML = AT.instrSeg(GROUP);
    const line = root.querySelector('[data-role="playing"]');
    if (line) line.textContent = playingLine();
    const jb = root.querySelector('[data-act="just"]');
    if (jb) jb.classList.toggle('on', C.just);
    const je = root.querySelector('[data-act="equal"]');
    if (je) je.classList.toggle('on', !C.just);
  }

  /* ---------- playing ---------- */
  // Frequencies of the toggled notes, stacked from the root in just or equal tuning.
  // Notes are voiced from the root's C4 octave upward, so the chord sits in a playable register.
  function chordFreqs() {
    const base = AT.hzFromMidi(60 + T.pc(C.root));
    return Array.from(C.on)
      .map((pc) => T.pc(pc - C.root))
      .sort((a, b) => a - b)
      .map((s) => base * (C.just ? T.JUST[s].n / T.JUST[s].d : Math.pow(2, s / 12)));
  }

  function playingLine() {
    const pcs = Array.from(C.on).map((pc) => T.pc(pc - C.root)).sort((a, b) => a - b);
    if (!pcs.length) return 'Toggle notes on the ring to build a chord.';
    return 'Will play: ' + pcs.map((s) => T.pcName((C.root + s) % 12, C.flats)).join(' · ') + (C.just ? ' (just)' : ' (equal)');
  }

  function playCircle(arp) {
    const freqs = chordFreqs();
    if (!freqs.length) { AT.toast('Toggle some notes first'); return; }
    const c = AT.ensureAudio();
    const t0 = c.currentTime + 0.03;
    freqs.forEach((f, i) => {
      const t = arp ? t0 + i * 0.28 : t0;
      AT.voice(GROUP, f, t, arp ? 0.5 : 2.4, 0.34);
    });
  }

  function toggle(pc) {
    if (C.on.has(pc)) C.on.delete(pc); else C.on.add(pc);
  }

  AT.define({
    id: 'circle',
    title: 'Circle of fifths',
    wide: true,
    mount(root) {
      root.innerHTML = `
        <div class="sx-bar">
          <button class="btn sm go" data-act="play">Play</button>
          <button class="btn sm" data-act="arp">Arpeggio</button>
          <button class="btn sm warn" data-halt="${GROUP}">Halt</button>
          <div class="seg">
            <button data-act="just" class="${C.just ? 'on' : ''}">Just</button>
            <button data-act="equal" class="${C.just ? '' : 'on'}">Equal</button>
          </div>
          <span data-role="instr"></span>
        </div>
        <div class="circle-layout">
          <div class="circle-fig" data-role="fig"></div>
          <div class="side-card" data-role="side"></div>
        </div>`;
      root.addEventListener('click', (e) => {
        const node = e.target.closest('.node');
        if (node) {
          toggle(+node.dataset.pc);
          AT.refresh();
          return;
        }
        const b = e.target.closest('[data-act]');
        if (!b) return;
        const act = b.dataset.act;
        if (act === 'play') playCircle(false);
        else if (act === 'arp') playCircle(true);
        else if (act === 'just') C.just = true;
        else if (act === 'equal') C.just = false;
        else if (act === 'shape') {
          const s = SHAPES.find((x) => x.id === b.dataset.id);
          if (s) {
            C.shape = s.id;
            C.on = new Set(s.offs.map((o) => T.pc(o + C.root)));
          }
        } else if (act === 'root') {
          C.root = +b.dataset.pc;
          const s = SHAPES.find((x) => x.id === C.shape);
          if (s && s.offs.length) C.on = new Set(s.offs.map((o) => T.pc(o + C.root)));
        } else if (act === 'connect') C.connect = b.dataset.v;
        else if (act === 'wheel') C.wheel = !C.wheel;
        else if (act === 'flats') C.flats = !C.flats;
        AT.refresh();
      });
      root.addEventListener('keydown', (e) => {
        const node = e.target.closest && e.target.closest('.node');
        if (node && (e.key === 'Enter' || e.key === ' ')) {
          e.preventDefault();
          toggle(+node.dataset.pc);
          AT.refresh();
        }
      });
      update(root);
    },
    update,
    serialize() {
      return { on: Array.from(C.on).sort((a, b) => a - b), root: C.root, connect: C.connect, wheel: C.wheel, flats: C.flats, just: C.just, shape: C.shape };
    },
    restore(o) {
      if (!o) return;
      AT.halt(GROUP);
      C.on = new Set((o.on || []).map((x) => +x).filter((x) => x >= 0 && x < 12));
      const r = Math.round(+o.root);
      C.root = r >= 0 && r < 12 ? r : 0;
      C.connect = o.connect === 'fifths' ? 'fifths' : 'pitch';
      C.wheel = !!o.wheel;
      C.flats = !!o.flats;
      C.just = o.just === true;
      C.shape = SHAPES.some((s) => s.id === o.shape) ? o.shape : 'maj';
    },
    reset() {
      AT.halt(GROUP);
      C.on = new Set([0, 4, 7]); C.root = 0; C.connect = 'pitch'; C.wheel = false; C.just = false; C.flats = true; C.shape = 'maj';
    }
  });
})();
