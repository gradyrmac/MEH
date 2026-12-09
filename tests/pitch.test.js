// Pitch detection (js/pitch.js): sub-cent accuracy on clean tones, rich tones and low notes; silence and noise read as nothing.
// Run: node --test tests/pitch.test.js
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const { detect } = createRequire(import.meta.url)('../js/pitch.js');
const sr = 48000;
const tone = (hz, harm, W = 8192) => Float32Array.from({ length: W }, (_, i) => 0.2 * harm.reduce((v, a, k) => v + a * Math.sin(2 * Math.PI * hz * (k + 1) * i / sr + 0.3 * (k + 1)), 0));
const cents = (a, b) => 1200 * Math.log2(a / b);

test('within half a cent from low E on a bass to high C', () => {
  for (const hz of [41.2, 82.41, 110, 196, 261.63, 440, 441.78, 880, 2093]) {
    for (const harm of [[1], [1, 0.5, 0.33, 0.25, 0.2], [0.3, 1, 0.6, 0.3]]) {
      if (hz * harm.length > 9000) continue;
      const r = detect(tone(hz, harm), sr);
      assert.ok(r, `${hz} Hz read`);
      assert.ok(Math.abs(cents(r.hz, hz)) < 0.5, `${hz} Hz: ${cents(r.hz, hz).toFixed(3)} cents off`);
    }
  }
});

test('a weak fundamental is not mistaken for the octave above', () => {
  const r = detect(tone(110, [0.25, 1, 0.7, 0.4]), sr);
  assert.ok(Math.abs(cents(r.hz, 110)) < 1);
});

test('silence and noise give no reading', () => {
  assert.equal(detect(new Float32Array(4096), sr), null);
  let seed = 7; const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647) * 2 - 1;
  assert.equal(detect(Float32Array.from({ length: 4096 }, () => rnd() * 0.1), sr), null);
});
