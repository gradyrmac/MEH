/* Balance: every number that sets levels, XP, Brots, prices, unlocks, badge goals and level rewards.
 *
 * Change a number here and everything that shows it follows: the Shop prices and blurbs, the level track,
 * the badge list, the FAQ, the referral text and the XP and Brots rules in the code.
 * Run `node tests/balance.test.js` after a change. It fails if the pieces stop agreeing.
 *
 * This file loads first (see index.html). It must not depend on anything else.
 */
(function (root) {
  const MAX_LEVEL = 100;

  // Level curve. The step from level L to L + 1 costs LEVEL_BASE_XP + LEVEL_STEP_XP × L².
  // That gives a steep climb without a pure exponential: the step from 99 to 100 costs about 1,900 times the step from 1 to 2.
  const LEVEL_BASE_XP = 30;
  const LEVEL_STEP_XP = 7;
  const levelCost = (L) => LEVEL_BASE_XP + LEVEL_STEP_XP * L * L;   // XP to go from level L to level L + 1
  const LEVEL_START = [0, 0];                                       // LEVEL_START[n] = total XP needed to reach level n
  for (let n = 2; n <= MAX_LEVEL; n++) LEVEL_START[n] = LEVEL_START[n - 1] + levelCost(n - 1);

  // XP and Brots from play.
  const RUN_XP_DIVISOR = 10;                                        // a finished run gives Sonuscore ÷ 10 XP
  const BROT_DIVISOR = 5;                                           // Brots from play are one fifth of the XP
  const RUN_BROTS_DIVISOR = RUN_XP_DIVISOR * BROT_DIVISOR;          // so a run gives Sonuscore ÷ 50 Brots
  const DAILY_XP_BASE = 10;                                         // opening MEH on a streak day
  const DAILY_XP_PER_WEEK = 1;                                      // plus this for each full week of streak
  const BROT_SHARE_WORDS = { 2: 'one half', 3: 'one third', 4: 'one quarter', 5: 'one fifth', 10: 'one tenth' };
  const BROT_SHARE_TEXT = BROT_SHARE_WORDS[BROT_DIVISOR] || ('one in ' + BROT_DIVISOR);

  // Flat rewards.
  const BADGE_XP = 50;             // XP for each badge you hold
  const BADGE_BROTS = 50;          // Brots for each badge you hold, paid once
  const REFERRAL_XP = 250;         // XP for each side of a referral (the person referred, and the person who referred)
  const REFERRAL_BROTS = 250;      // Brots for each side of a referral
  const FRUTIGER_PACK_BROTS = 1000; // Brots for verifying a school email

  // Goals for badges that have a number in them.
  const BADGE_GOALS = {
    friendsBrovertone: 5,
    friendsMagnet: 10,
    weekStreak: 7,
    hundredStreak: 100,
    bread: 1000,        // Brots earned
    bakery: 10000,      // Brots earned
    referralsLeader: 10,
    masterScore: 900    // Sonuscore above this
  };

  // Levels that unlock things. The level track reads these, so changing one moves its line on the track.
  const UNLOCK = { THEME: 5, MIDI: 10, GUILD: 25 };

  // Shop prices in Brots, by theme id. Themes not listed here are free or come from a pack or the OG token.
  const PRICE = {
    galaxy: 25000,
    royalty: 16500,
    heat: 12500,
    cloud9: 10000,
    blossom: 8500,
    sunflower: 8500,
    mono: 6500,
    synth: 12500,
    forest: 12500
  };

  // The Frutiger pack: four themes unlocked by one verified school email.
  const FRUTIGER_THEMES = ['aero', 'dark', 'technozen', 'xp'];

  // Level rewards that are live today, in order. Only real features go here.
  // Each entry's level is read from UNLOCK where it has one, so the track can't drift from the gate it describes.
  const LEVEL_REWARDS = [
    { level: 1, text: 'Where it starts' },
    { level: 2, text: 'Your level shows on your profile card' },
    { level: UNLOCK.THEME, text: 'Pick any theme you own for your profile card' },
    { level: UNLOCK.MIDI, text: 'Profile MIDI: a song that plays on your card' },
    { level: UNLOCK.GUILD, text: 'Make or join a guild (coming soon)' }
  ];

  const B = {
    MAX_LEVEL, LEVEL_BASE_XP, LEVEL_STEP_XP, levelCost, LEVEL_START,
    RUN_XP_DIVISOR, BROT_DIVISOR, RUN_BROTS_DIVISOR, BROT_SHARE_TEXT, DAILY_XP_BASE, DAILY_XP_PER_WEEK,
    BADGE_XP, BADGE_BROTS, REFERRAL_XP, REFERRAL_BROTS, FRUTIGER_PACK_BROTS,
    BADGE_GOALS, UNLOCK, PRICE, FRUTIGER_THEMES, LEVEL_REWARDS
  };
  root.MEH_BALANCE = B;
  if (typeof module !== 'undefined' && module.exports) module.exports = B;
})(typeof window !== 'undefined' ? window : globalThis);
