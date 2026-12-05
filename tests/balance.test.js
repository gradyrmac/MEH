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

check('the last step is far harder than the first, but not a runaway exponential', () => {
  const ratio = B.levelCost(B.MAX_LEVEL - 1) / B.levelCost(1);
  assert(ratio >= 1000 && ratio <= 5000, 'ratio ' + ratio.toFixed(0));
});

check('level totals match the curve', () => {
  assert.strictEqual(B.LEVEL_START[2], B.levelCost(1));
  assert.strictEqual(B.LEVEL_START[B.MAX_LEVEL], B.LEVEL_START[B.MAX_LEVEL - 1] + B.levelCost(B.MAX_LEVEL - 1));
});

check('every unlock has a line on the level track', () => {
  for (const [key, level] of Object.entries(B.UNLOCK)) {
    assert(B.LEVEL_REWARDS.some((r) => r.level === level), 'no level track line for ' + key);
  }
});

check('the track is in level order, with no placeholder text', () => {
  const levels = B.LEVEL_REWARDS.map((r) => r.level);
  assert.deepStrictEqual(levels, levels.slice().sort((a, b) => a - b));
  for (const r of B.LEVEL_REWARDS) {
    assert(r.level >= 1 && r.level <= B.MAX_LEVEL, 'level out of range: ' + r.level);
    assert(r.text && r.text.trim(), 'empty track text at level ' + r.level);
    assert(!/keep going/i.test(r.text), 'placeholder text at level ' + r.level);
    assert(!/coming soon/i.test(r.text) || r.level === B.UNLOCK.GUILD, 'coming soon on level ' + r.level);
  }
});

check('every level badge has its track line, and names the same badge', () => {
  for (const lb of B.LEVEL_BADGES) {
    const row = B.LEVEL_REWARDS.find((r) => r.level === lb.level);
    assert(row && row.badge === lb.name, 'badge ' + lb.name + ' is not on the track at level ' + lb.level);
    assert(lb.id && /^[a-z0-9]+$/.test(lb.id), 'bad badge id for ' + lb.name);
  }
});

check('Brots per level: none on named levels, then the tiers', () => {
  assert.strictEqual(B.levelBrots(20), 0, 'level 20 has a named reward');
  assert.strictEqual(B.levelBrots(3), 50);
  assert.strictEqual(B.levelBrots(11), 100);
  assert.strictEqual(B.levelBrots(21), 500);
  assert.strictEqual(B.levelBrots(26), 1000);
  assert.strictEqual(B.levelBrots(51), 0, 'level 51 is the Sunset theme, a named reward');
  assert.strictEqual(B.levelBrots(52), 1500);
  assert.strictEqual(B.levelBrots(40), 0, 'level 40 is the Neon Diner theme');
  assert.strictEqual(B.levelBrots(58), 0, 'level 58 is the Ocean theme');
  assert.strictEqual(B.levelBrots(76), 2000);
});

check('stat and badge slots grow with level: 1, 2, 3, then 4', () => {
  assert.strictEqual(B.statSlots(1), 1);
  assert.strictEqual(B.statSlots(5), 2);
  assert.strictEqual(B.statSlots(14), 2);
  assert.strictEqual(B.statSlots(15), 3);
  assert.strictEqual(B.statSlots(45), 4);
  assert.strictEqual(B.statSlots(100), 4);
});

check('the old curve and old prices are kept for existing accounts', () => {
  assert.strictEqual(B.legacyLevel(B.LEGACY_LEVEL_START[26]), 26);
  assert.strictEqual(B.legacyLevel(B.LEGACY_LEVEL_START[26] - 1), 25);
  for (const id of Object.keys(B.LEGACY_PRICE)) assert(B.PRICE[id] != null, 'legacy price for unknown theme ' + id);
  assert.strictEqual(B.LEGACY_PRICE.galaxy, 3000);
});

check('every priced theme, level theme, badge theme and Frutiger theme has its colours in css/themes.css', () => {
  const css = read('css/themes.css');
  for (const id of [...Object.keys(B.PRICE), ...Object.keys(B.LEVEL_THEMES), ...Object.keys(B.BADGE_THEMES), ...B.FRUTIGER_THEMES]) {
    assert(css.includes(`[data-theme="${id}"]`), 'no theme colours for ' + id);
  }
});

check('the shop prices are positive whole numbers, and galaxy is 20,000', () => {
  for (const [id, price] of Object.entries(B.PRICE)) assert(Number.isInteger(price) && price > 0, 'bad price for ' + id);
  assert.strictEqual(B.PRICE.galaxy, 20000);
});

check('Brots are one share of the XP from play, and runs use the same divisors', () => {
  assert.strictEqual(B.RUN_BROTS_DIVISOR, B.RUN_XP_DIVISOR * B.BROT_DIVISOR);
  assert.strictEqual(B.BROT_SHARE_TEXT, 'one fifth');
});

check('the Brots icon file is in place', () => {
  assert(fs.existsSync(path.join(root, 'img/icon-brots.png')));
});

check('the Shop, profile, account and FAQ read numbers from balance, not typed in', () => {
  const profile = read('js/sec-profile.js');
  const faq = read('js/sec-faq.js');
  const account = read('js/sec-account.js');
  assert(!/price: \d{3,}/.test(profile.replace(/price: 0,/g, '')), 'a Shop price is typed in');
  assert(!/Keep going/.test(profile), 'placeholder track text is back');
  assert(!/\bAT\.rules\b/.test(faq + profile), 'AT.rules is back');
  assert(!/refBonus/.test(profile + account), 'refBonus is back');
  assert(!/one fifth|10 XP more|Sonuscore ÷ 10\./.test(faq), 'the FAQ has typed-in balance numbers');
  assert(!/(THEME|MIDI|GUILD)_LEVEL\s*=\s*\d/.test(profile), 'an unlock level is typed in');
});

check('the Prelude event ends at the same moment on the site and the server (end of Dec 11, 2026, Central)', () => {
  const me = fs.readFileSync(path.join(__dirname, '../functions/api/me.js'), 'utf8');
  assert(me.includes('Date.UTC(2026, 11, 12, 6, 0, 0)'), 'me.js has a different deadline');
  assert.strictEqual(B.PRELUDE_ENDS, Date.UTC(2026, 11, 12, 6, 0, 0));
  assert.strictEqual(new Date(B.PRELUDE_ENDS).toLocaleString('en-US', { timeZone: 'America/Chicago' }), '12/12/2026, 12:00:00 AM');
  assert.strictEqual(B.BADGE_GOALS.preludeReferrals, 5);
});

console.log(`\n${passed} checks passed`);
