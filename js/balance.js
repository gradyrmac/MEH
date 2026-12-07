/* Balance: every number that sets levels, XP, Brots, prices, unlocks, badge goals and level rewards.
 *
 * Change a number here and everything that shows it follows: the Shop prices and blurbs, the level track,
 * the level badges, the stat slots, the FAQ, the referral text and the XP and Brots rules in the code.
 * Run `node tests/balance.test.js` after a change. It fails if the pieces stop agreeing.
 *
 * This file loads first (see index.html). It must not depend on anything else.
 */
(function (root) {
  const MAX_LEVEL = 100;

  // Level curve. The step from level L to L + 1 costs LEVEL_BASE_XP + LEVEL_STEP_XP × L².
  // Level 2 costs 37 XP. The step from 99 to 100 costs about 1,850 times that.
  const LEVEL_BASE_XP = 30;
  const LEVEL_STEP_XP = 7;
  const levelCost = (L) => LEVEL_BASE_XP + LEVEL_STEP_XP * L * L;   // XP to go from level L to level L + 1
  const LEVEL_START = [0, 0];                                       // LEVEL_START[n] = total XP needed to reach level n
  for (let n = 2; n <= MAX_LEVEL; n++) LEVEL_START[n] = LEVEL_START[n - 1] + levelCost(n - 1);

  // The curve before the change above (150 + 10 for each level). Used once, to keep the rewards existing accounts already earned.
  const LEGACY_LEVEL_START = [0, 0];
  for (let n = 2; n <= MAX_LEVEL; n++) LEGACY_LEVEL_START[n] = LEGACY_LEVEL_START[n - 1] + (150 + 10 * (n - 2));
  const legacyLevel = (xp) => { let L = 1; while (L < MAX_LEVEL && xp >= LEGACY_LEVEL_START[L + 1]) L++; return L; };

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
  const DISCORD_BROTS = 500;       // Brots for linking Discord: paid once ever per account, and once ever per Discord account (the server decides)

  // Brots paid for each level you reach that has no named reward on the track. From each level up to the next tier.
  const BROT_TIERS = [
    { from: 2, brots: 50 },
    { from: 10, brots: 100 },
    { from: 20, brots: 500 },
    { from: 25, brots: 1000 },
    { from: 50, brots: 1500 },
    { from: 75, brots: 2000 }
  ];

  // Goals for badges that have a number in them.
  // Launch event: the Prelude badge goes to anyone with 5 referrals made before the end of Friday, December 11, 2026,
  // Central time (midnight CST is 06:00 UTC). functions/api/me.js counts with the same moment; tests/balance.test.js checks it.
  const PRELUDE_ENDS = Date.UTC(2026, 11, 12, 6, 0, 0);

  const BADGE_GOALS = {
    friendsBrovertone: 5,
    friendsMagnet: 10,
    weekStreak: 7,
    hundredStreak: 100,
    bread: 1000,        // Brots earned
    bakery: 10000,      // Brots earned
    referralsLeader: 10,
    preludeReferrals: 5,    // Prelude (launch event): this many referrals made before PRELUDE_ENDS
    masterScore: 900,   // Sonuscore above this
    fastestMinCorrect: 10,  // a run needs this many correct answers to count for fastest average
    nightOwlUntil: 4,   // Night owl: a run finished before this hour (midnight to 4am)
    earlyBirdFrom: 5,   // Early bird: a run finished from this hour (5am)...
    earlyBirdUntil: 7   // ...to just before this one (7am)
  };

  // Levels that unlock things. Each one has a line on the level track (LEVEL_REWARDS) below.
  const UNLOCK = {
    CAT: 9,          // cat theme
    MEOW: 9,         // the Meow sound (plays in place of piano or wave)
    FRAME: 27,       // card frame for your profile card
    MIDI: 25,        // profile MIDI
    GUILD: 30,       // guilds
    NEON: 40,        // Neon Diner theme
    THEME: 10,       // profile card themes (any theme you own can sit on your card)
    SUNSET: 51,      // Sunset theme
    OCEAN: 58,       // Ocean theme
    BANNER: 50       // custom profile banner and card button theme
  };
  // Largest banner picture that can be saved, as text (a data URL). Kept small so a friend's card stays light.
  const BANNER_MAX_CHARS = 30000;
  // The same unlocks under the old curve, so existing accounts keep what they had.
  const LEGACY_UNLOCK = { THEME: 5, MIDI: 10, GUILD: 25 };

  // Profile card slots: how many stats and how many badges you can show, by level.
  const STAT_SLOTS = [
    { level: 1, slots: 1 },
    { level: 5, slots: 2 },
    { level: 15, slots: 3 },
    { level: 45, slots: 4 }
  ];
  const statSlots = (L) => STAT_SLOTS.filter((s) => L >= s.level).pop().slots;

  // The level track. Every entry is a reward you can see on the track. A badge entry also names the badge it gives.
  const LEVEL_REWARDS = [
    { level: 1, text: 'You start here' },
    { level: 2, text: 'Your level shows on your profile card' },
    { level: 5, text: '2 stats and 2 badges on your profile card' },
    { level: 7, text: 'Lucky badge', badge: 'Lucky' },
    { level: UNLOCK.CAT, text: 'Cat theme (buttons that stand alone get cat ears) and the Meow sound' },
    { level: 12, text: 'Octave badge', badge: 'Octave' },
    { level: 15, text: '3 stats and 3 badges on your profile card' },
    { level: 20, text: 'Perfect 4th badge', badge: 'Perfect 4th' },
    { level: UNLOCK.FRAME, text: 'Card frame for your profile card' },
    { level: UNLOCK.MIDI, text: 'Profile MIDI: play your song with a start and stop button' },
    { level: UNLOCK.GUILD, text: 'Guilds, and ranked play with them (coming soon)' },
    { level: 31, text: 'Edo badge', badge: 'Edo' },
    { level: 33, text: 'Architect badge', badge: 'Architect' },
    { level: UNLOCK.NEON, text: 'Neon Diner theme' },
    { level: UNLOCK.THEME, text: 'Profile card themes: any theme you own can sit on your card' },
    { level: 45, text: '4 stats and 4 badges on your profile card' },
    { level: UNLOCK.SUNSET, text: 'Sunset theme' },
    { level: 50, text: 'Tritone badge', badge: 'Tritone' },
    { level: 64, text: 'Stacked badge', badge: 'Stacked' },
    { level: 67, text: 'Headache badge', badge: 'Headache' },
    { level: 69, text: 'Heh badge', badge: 'Heh' },
    { level: 88, text: 'Grand badge', badge: 'Grand' },
    { level: UNLOCK.OCEAN, text: 'Ocean theme' },
    { level: UNLOCK.BANNER, text: 'Custom profile banner: your own picture, and a theme for the card buttons' }
  ].sort((a, b) => a.level - b.level);   // in level order, whatever order the rows are typed in
  // Badges given by reaching a level. They pay no XP or Brots of their own, since the level already does.
  const LEVEL_BADGES = LEVEL_REWARDS.filter((r) => r.badge).map((r) => ({
    level: r.level, name: r.badge, id: r.badge.toLowerCase().replace(/[^a-z0-9]/g, '')
  }));
  const NAMED_LEVELS = LEVEL_REWARDS.map((r) => r.level);
  // Brots for a level you reach. Levels with a named reward pay none; the rest follow BROT_TIERS.
  const levelBrots = (L) => {
    if (NAMED_LEVELS.includes(L)) return 0;
    let brots = 0;
    for (const t of BROT_TIERS) if (L >= t.from) brots = t.brots;
    return brots;
  };

  // Shop prices in Brots, by theme id. Themes not listed here are free, come from a pack, from the OG token or from a level.
  const PRICE = {
    galaxy: 20000,
    royalty: 15000,
    heat: 10000,
    cloud9: 9000,
    blossom: 5000,
    sunflower: 7500,
    mono: 2500,
    synth: 12500,
    forest: 10000,
    gameboy: 17500
  };
  // What each theme cost before the price change. Anything bought then still costs this, so nobody's balance drops.
  const LEGACY_PRICE = {
    galaxy: 3000, royalty: 2000, heat: 1500, cloud9: 1200, blossom: 1000,
    sunflower: 1000, mono: 800, synth: 1500, forest: 1500
  };

  // Themes that come from a level: theme id -> the level that unlocks it.
  const LEVEL_THEMES = { cat: UNLOCK.CAT, neon: UNLOCK.NEON, sunset: UNLOCK.SUNSET, ocean: UNLOCK.OCEAN };
  // Themes that come from a badge: theme id -> the badge id that unlocks it.
  const BADGE_THEMES = { terminal: 'human' };

  // The Frutiger pack: four themes unlocked by one verified school email.
  const FRUTIGER_THEMES = ['aero', 'dark', 'technozen', 'xp'];

  const B = {
    MAX_LEVEL, LEVEL_BASE_XP, LEVEL_STEP_XP, levelCost, LEVEL_START, LEGACY_LEVEL_START, legacyLevel,
    RUN_XP_DIVISOR, BROT_DIVISOR, RUN_BROTS_DIVISOR, BROT_SHARE_TEXT, DAILY_XP_BASE, DAILY_XP_PER_WEEK,
    BADGE_XP, BADGE_BROTS, REFERRAL_XP, REFERRAL_BROTS, FRUTIGER_PACK_BROTS, DISCORD_BROTS,
    BADGE_GOALS, PRELUDE_ENDS, UNLOCK, LEGACY_UNLOCK, STAT_SLOTS, statSlots, BROT_TIERS, levelBrots,
    LEVEL_REWARDS, LEVEL_BADGES, BANNER_MAX_CHARS, PRICE, LEGACY_PRICE, LEVEL_THEMES, BADGE_THEMES, FRUTIGER_THEMES
  };
  root.MEH_BALANCE = B;
  if (typeof module !== 'undefined' && module.exports) module.exports = B;
})(typeof window !== 'undefined' ? window : globalThis);
