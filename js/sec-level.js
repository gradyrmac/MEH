/* Section: Volume. Reads the output level in decibels relative to full scale (dBFS).
   It measures what MEH sends to the speaker. It cannot read your phone's volume or the speaker's real loudness. */
(function () {
  'use strict';
  const AT = window.AT;
  const buf = new Float32Array(2048);
  const L = { peak: -Infinity };
  const FLOOR = -60;

  const fmt = (db) => (db === -Infinity || db < -99 ? '−∞' : db.toFixed(1));

  AT.define({
    id: 'level',
    title: 'Volume (decibels)',
    wide: false,
    mount(root) {
      root.innerHTML = `
        <div class="lvl">
          <div class="lvl-read"><b data-role="db">−∞</b><span>dBFS now</span></div>
          <div class="lvl-meter"><i data-role="bar"></i></div>
          <div class="lvl-row"><span>Peak <b data-role="peak">−∞</b> dBFS</span>
            <button class="btn sm" data-act="resetPeak">Reset peak</button></div>
          <p class="muted hint">0 dBFS is the loudest the browser can send. This reads MEH's output only, not your phone's volume or the speaker's real loudness.</p>
        </div>`;
      root.addEventListener('click', (e) => {
        if (e.target.closest('[data-act="resetPeak"]')) L.peak = -Infinity;
      });
    },
    update() {},
    serialize() { return {}; },
    restore() {},
    reset() { L.peak = -Infinity; }
  });

  AT.onFrame(() => {
    const root = document.querySelector('[data-section="level"] .body');
    if (!root || !AT.analyser) return;
    AT.analyser.getFloatTimeDomainData(buf);
    let sum = 0, peakAbs = 0;
    for (let i = 0; i < buf.length; i++) {
      const x = buf[i];
      sum += x * x;
      const a = Math.abs(x);
      if (a > peakAbs) peakAbs = a;
    }
    const rms = Math.sqrt(sum / buf.length);
    const db = rms > 0 ? 20 * Math.log10(rms) : -Infinity;
    const pdb = peakAbs > 0 ? 20 * Math.log10(peakAbs) : -Infinity;
    if (pdb > L.peak) L.peak = pdb;
    const pct = Math.max(0, Math.min(100, ((db - FLOOR) / -FLOOR) * 100));
    const dbEl = root.querySelector('[data-role="db"]');
    const pkEl = root.querySelector('[data-role="peak"]');
    const bar = root.querySelector('[data-role="bar"]');
    if (dbEl) dbEl.textContent = fmt(db);
    if (pkEl) pkEl.textContent = fmt(L.peak);
    if (bar) bar.style.width = pct.toFixed(1) + '%';
  });
})();
