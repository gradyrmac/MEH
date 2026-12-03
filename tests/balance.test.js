// Checks that the balance file and the pieces that show it still agree.
// Run from the project folder: node tests/balance.test.js
const assert = require('assert');
const fs = require('fs');
const path = require('path');

const B = require('../js/balance.js');
const root = path.join(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8');
let passed = 0;
const check = (name, fn) => { fn(); passed++; console.log('ok  ' + name); };

check('the level curve rises every step', () => {
  for (let L = 1; L < B.MAX_LEVEL; L++) assert(B.levelCost(L + 1) > B.levelCost(L), 'step ' + L + ' is not harder than step ' + (L - 1));
});

check('the last step is far harder than the first (insanely harder, not a runaway exponential)', () => {
  const ratio = B.levelCost(B.MAX_LEVEL - 1) / B.levelCost(1);
  assert(ratio >= 1000, 'ratio ' + ratio.toFixed(0) + ' is too small');
  assert(ratio <= 5000, 'ratio ' + ratio.toFixed(0) + ' is too large');
});

check('level totals are in step with the curve', () => {
  assert.strictEqual(B.LEVEL_START[2], B.levelCost(1));
  assert.strictEqual(B.LEVEL_START[B.MAX_LEVEL], B.LEVEL_START[B.MAX_LEVEL - 1] + B.levelCost(B.MAX_LEVEL - 1));
});

check('every unlock level has a line on the level track, and the track is in level order', () => {
  for (const [key, level] of Object.entries(B.UNLOCK)) {
    assert(B.LEVEL_REWARDS.some((r) => r.level === level), 'no level track line for ' + key);
  }
  const levels = B.LEVEL_REWARDS.map((r) => r.level);
  assert.deepStrictEqual(levels, levels.slice().sort((a, b) => a - b));
  for (const r of B.LEVEL_REWARDS) {
    assert(r.level >= 1 && r.level <= B.MAX_LEVEL, 'level out of range: ' + r.level);
    assert(r.text && r.text.trim(), 'empty track text at level ' + r.level);
    assert(!/keep going|coming soon/i.test(r.text) || r.level === B.UNLOCK.GUILD, 'placeholder text at level ' + r.level);
  }
});

check('every priced theme and every Frutiger theme has its colours in css/themes.css', () => {
  const css = read('css/themes.css');
  for (const id of [...Object.keys(B.PRICE), ...B.FRUTIGER_THEMES]) {
    assert(css.includes(`[data-theme="${id}"]`), 'no theme colours for ' + id);
  }
});

check('the shop prices are positive whole numbers, and galaxy is 25,000', () => {
  for (const [id, price] of Object.entries(B.PRICE)) {
    assert(Number.isInteger(price) && price > 0, 'bad price for ' + id);
  }
  assert.strictEqual(B.PRICE.galaxy, 25000);
});

check('Brots are one share of the XP from play, and runs use the same divisors', () => {
  assert.strictEqual(B.RUN_BROTS_DIVISOR, B.RUN_XP_DIVISOR * B.BROT_DIVISOR);
  assert.strictEqual(B.BROT_SHARE_TEXT, 'one fifth');
});

check('the shop, FAQ and profile read their numbers from balance, not from typed-in numbers', () => {
  const profile = read('js/sec-profile.js');
  const faq = read('js/sec-faq.js');
  const account = read('js/sec-account.js');
  assert(!/price: \d{3,}/.test(profile.replace(/price: 0,/g, '')), 'a Shop price is typed in');
  assert(!/Keep going/.test(profile), 'placeholder track text is back');
  assert(!/\bAT\.rules\b/.test(faq + profile), 'AT.rules is back');
  assert(!/refBonus/.test(profile + account), 'refBonus is back');
  assert(!/one fifth|10 XP more|Sonuscore ÷ 10\./.test(faq), 'the FAQ has typed-in balance numbers');
});

console.log(`\n${passed} checks passed`);
