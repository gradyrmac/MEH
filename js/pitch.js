/* Pitch detection for the tuner and Auditation: the McLeod Pitch Method (normalised square difference function),
   computed with an FFT so it is fast enough for phones, with parabolic interpolation for sub-cent precision.
   AT.pitch.detect(buffer, sampleRate) → { hz, clarity, rms } or null (silence, noise or no clear pitch).
   AT.pitch.openMic() → { read(), close() } on the page's one audio context, with the browser's voice
   processing (echo cancelling, noise suppression, auto gain) switched off, because it bends and mutes notes. */
(function () {
  'use strict';
  const root = typeof window !== 'undefined' ? window : globalThis;
  const AT = root.AT || (root.AT = {});

  // In-place radix-2 FFT on separate real and imaginary arrays (length a power of two).
  function fft(re, im, inverse) {
    const n = re.length;
    for (let i = 1, j = 0; i < n; i++) {
      let bit = n >> 1;
      for (; j & bit; bit >>= 1) j ^= bit;
      j ^= bit;
      if (i < j) { let t = re[i]; re[i] = re[j]; re[j] = t; t = im[i]; im[i] = im[j]; im[j] = t; }
    }
    for (let len = 2; len <= n; len <<= 1) {
      const ang = (inverse ? 2 : -2) * Math.PI / len;
      const wr = Math.cos(ang), wi = Math.sin(ang);
      for (let i = 0; i < n; i += len) {
        let cr = 1, ci = 0;
        for (let k = 0; k < len / 2; k++) {
          const a = i + k, b = a + len / 2;
          const xr = re[b] * cr - im[b] * ci, xi = re[b] * ci + im[b] * cr;
          re[b] = re[a] - xr; im[b] = im[a] - xi;
          re[a] += xr; im[a] += xi;
          const t = cr * wr - ci * wi; ci = cr * wi + ci * wr; cr = t;
        }
      }
    }
  }

  const work = {};
  function buffers(n) {
    if (work.n !== n) { work.n = n; work.re = new Float64Array(n); work.im = new Float64Array(n); }
    return work;
  }

  // opts: minHz (lowest note to look for, default 30), maxHz (default 2500), k (peak threshold, default 0.9),
  // minRms (quietest sound to read, default 0.002), minClarity (default 0.8).
  function detect(buf, sr, opts = {}) {
    const W = buf.length;
    const minHz = opts.minHz || 30, maxHz = opts.maxHz || 2500;
    let sum = 0, mean = 0;
    for (let i = 0; i < W; i++) mean += buf[i];
    mean /= W;
    for (let i = 0; i < W; i++) { const v = buf[i] - mean; sum += v * v; }
    const rms = Math.sqrt(sum / W);
    if (rms < (opts.minRms == null ? 0.002 : opts.minRms)) return null;

    // Autocorrelation r(τ) through the FFT (zero-padded to twice the window, so it is not circular).
    let n = 1; while (n < 2 * W) n <<= 1;
    const { re, im } = buffers(n);
    for (let i = 0; i < n; i++) { re[i] = i < W ? buf[i] - mean : 0; im[i] = 0; }
    fft(re, im, false);
    for (let i = 0; i < n; i++) { re[i] = re[i] * re[i] + im[i] * im[i]; im[i] = 0; }
    fft(re, im, true);
    // re[τ] / n is now r(τ).

    // NSDF: n(τ) = 2 r(τ) / m(τ), where m(τ) = Σ x[j]² + x[j+τ]² over the overlap. It runs from -1 to 1.
    const maxTau = Math.min(W - 1, Math.ceil(sr / minHz));
    const minTau = Math.max(2, Math.floor(sr / maxHz));
    const nsdf = new Float64Array(maxTau + 2);
    let m = 2 * sum;
    for (let tau = 0; tau <= maxTau + 1 && tau < W; tau++) {
      if (tau > 0) { const a = buf[tau - 1] - mean, b = buf[W - tau] - mean; m -= a * a + b * b; }
      nsdf[tau] = m > 1e-12 ? (2 * re[tau] / n) / m : 0;
    }

    // Key maxima: the highest point between each rise above zero and the next fall below it.
    const peaks = [];
    let tau = 1;
    while (tau < maxTau && nsdf[tau] > 0) tau++;          // skip the lobe around τ = 0
    while (tau < maxTau) {
      while (tau < maxTau && nsdf[tau] <= 0) tau++;
      let best = -1;
      while (tau < maxTau && nsdf[tau] > 0) { if (best < 0 || nsdf[tau] > nsdf[best]) best = tau; tau++; }
      if (best > 0) peaks.push(best);
    }
    if (!peaks.length) return null;
    let top = 0;
    for (const p of peaks) top = Math.max(top, nsdf[p]);
    const k = opts.k || 0.9;
    const pick = peaks.find((p) => p >= minTau && nsdf[p] >= k * top);
    if (!pick) return null;

    // Parabolic interpolation around the peak for a fractional lag.
    const y0 = nsdf[pick - 1], y1 = nsdf[pick], y2 = nsdf[pick + 1];
    const d = y0 - 2 * y1 + y2;
    const shift = d < 0 ? 0.5 * (y0 - y2) / d : 0;
    const clarity = Math.min(1, y1 - 0.25 * (y0 - y2) * shift);
    if (clarity < (opts.minClarity == null ? 0.8 : opts.minClarity)) return null;
    const hz = sr / (pick + shift);
    if (!(hz >= minHz && hz <= maxHz)) return null;
    return { hz, clarity, rms };
  }

  // One microphone reader on the page's audio context. read() returns detect() for the newest window.
  async function openMic(opts = {}) {
    if (!(navigator.mediaDevices && navigator.mediaDevices.getUserMedia)) throw new Error('This browser has no microphone access.');
    const ctx = AT.ensureAudio();
    const stream = await navigator.mediaDevices.getUserMedia({
      audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false }
    });
    // A phone can leave the context paused after the permission prompt; a paused context hears only silence.
    if (ctx.state !== 'running') { try { await ctx.resume(); } catch (e) { /* resumes on the next tap */ } }
    const src = ctx.createMediaStreamSource(stream);
    const an = ctx.createAnalyser();
    an.fftSize = opts.fftSize || 4096;
    an.smoothingTimeConstant = 0;
    src.connect(an);   // never connected to the speakers, so no feedback
    const buf = new Float32Array(an.fftSize);
    return {
      ctx,
      read(detectOpts) {
        if (ctx.state !== 'running') ctx.resume().catch(() => {});
        an.getFloatTimeDomainData(buf);
        return detect(buf, ctx.sampleRate, detectOpts);
      },
      close() {
        stream.getTracks().forEach((t) => t.stop());
        try { src.disconnect(); } catch (e) { /* gone */ }
      }
    };
  }

  AT.pitch = { detect, openMic, fft };
  if (typeof module !== 'undefined' && module.exports) module.exports = { detect, fft };
})();
