/* Sections: Profile, Shop, and the Social rooms (Public profile, Friends, Guilds). Friends, challenges and guilds are a preview until accounts exist.
   XP, Brots, streak, unlocks, the profile name and your published card are real, and kept on this device only. */
(function () {
  'use strict';
  const AT = window.AT;
  const esc = AT.esc;
  const DAY = 864e5;
  // Shrinks a picked picture to a square of the given size, returned as a small JPEG data address that can be saved.
  // A wide banner for the top of a card: cropped to 640 x 200, then made smaller until it fits the save limit.
  AT.resizeBanner = (file) => new Promise((resolve, reject) => {
    const img = new Image();
    const url = URL.createObjectURL(file);
    img.onload = () => {
      const c = document.createElement('canvas');
      c.width = 640; c.height = 200;
      const x = c.getContext('2d');
      const sc = Math.max(640 / img.width, 200 / img.height);
      const w = 640 / sc, h = 200 / sc;
      x.drawImage(img, (img.width - w) / 2, (img.height - h) / 2, w, h, 0, 0, 640, 200);
      URL.revokeObjectURL(url);
      for (const q of [0.7, 0.5, 0.35]) {
        const d = c.toDataURL('image/jpeg', q);
        if (d.length <= BANNER_MAX()) { resolve(d); return; }
      }
      reject(new Error('too big'));
    };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('picture')); };
    img.src = url;
  });
  const BANNER_MAX = () => window.MEH_BALANCE.BANNER_MAX_CHARS;

  // Crop a picked picture before it becomes the profile picture. The picture sits under a round frame: drag it to place it,
  // zoom with the slider, a pinch, the mouse wheel or + and -, and the arrow keys nudge it. "Use picture" keeps exactly
  // what is inside the frame, as a size x size JPEG. Resolves with the data address, or null when cancelled.
  AT.cropImage = (file, size) => new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('picture')); };
    img.onload = () => {
      const W = img.naturalWidth, H = img.naturalHeight;
      const back = document.createElement('div');
      back.className = 'ch-backdrop crop-backdrop';
      back.innerHTML = `<div class="ch-box crop-box" role="dialog" aria-modal="true" aria-labelledby="cropTitle">
          <h3 id="cropTitle">Crop picture</h3>
          <div class="crop-view" data-role="view" tabindex="0" aria-label="Drag to move the picture. Arrow keys move it, plus and minus zoom.">
            <img data-role="img" alt="" draggable="false"><span class="crop-ring" aria-hidden="true"></span>
          </div>
          <label class="crop-zoom"><span>Zoom</span><input type="range" min="1" max="4" step="0.01" value="1" data-role="zoom" aria-label="Zoom"></label>
          <div class="ch-btns"><button class="btn" type="button" data-crop="cancel">Cancel</button><button class="btn go" type="button" data-crop="ok">Use picture</button></div>
        </div>`;
      document.body.appendChild(back);
      const view = back.querySelector('[data-role="view"]');
      const pic = back.querySelector('[data-role="img"]');
      const zoomIn = back.querySelector('[data-role="zoom"]');
      pic.src = url;
      let V = view.clientWidth || 260;
      let base = V / Math.min(W, H);     // the smallest scale that still fills the frame
      let zoom = 1, x = 0, y = 0;        // x, y: the picture's top-left corner inside the frame
      const scale = () => base * zoom;
      const clamp = () => {
        const s = scale();
        x = Math.min(0, Math.max(V - W * s, x));
        y = Math.min(0, Math.max(V - H * s, y));
      };
      const draw = () => {
        clamp();
        const s = scale();
        pic.style.width = (W * s) + 'px';
        pic.style.height = (H * s) + 'px';
        pic.style.transform = `translate(${x}px, ${y}px)`;
        zoomIn.value = String(zoom);
      };
      // Zoom about a point in the frame (the centre unless a pinch or the wheel says where).
      const zoomTo = (z, cx = V / 2, cy = V / 2) => {
        const before = scale();
        zoom = Math.min(4, Math.max(1, z));
        const after = scale();
        x = cx - (cx - x) * (after / before);
        y = cy - (cy - y) * (after / before);
        draw();
      };
      x = (V - W * base) / 2; y = (V - H * base) / 2;   // start centred
      draw();

      const pts = new Map();
      let pinch = null;
      view.addEventListener('pointerdown', (e) => {
        view.setPointerCapture(e.pointerId);
        pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
        if (pts.size === 2) {
          const [a, b] = Array.from(pts.values());
          pinch = { d: Math.hypot(a.x - b.x, a.y - b.y), z: zoom };
        }
      });
      view.addEventListener('pointermove', (e) => {
        const p = pts.get(e.pointerId);
        if (!p) return;
        const dx = e.clientX - p.x, dy = e.clientY - p.y;
        pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
        if (pts.size === 2 && pinch) {
          const [a, b] = Array.from(pts.values());
          const r = view.getBoundingClientRect();
          zoomTo(pinch.z * (Math.hypot(a.x - b.x, a.y - b.y) / pinch.d), (a.x + b.x) / 2 - r.left, (a.y + b.y) / 2 - r.top);
        } else if (pts.size === 1) {
          x += dx; y += dy; draw();
        }
      });
      const lift = (e) => { pts.delete(e.pointerId); if (pts.size < 2) pinch = null; };
      view.addEventListener('pointerup', lift);
      view.addEventListener('pointercancel', lift);
      view.addEventListener('wheel', (e) => {
        e.preventDefault();
        const r = view.getBoundingClientRect();
        zoomTo(zoom * Math.exp(-e.deltaY * 0.0015), e.clientX - r.left, e.clientY - r.top);
      }, { passive: false });
      zoomIn.addEventListener('input', () => zoomTo(Number(zoomIn.value)));
      window.addEventListener('resize', onResize);
      function onResize() {   // the frame can change size (a phone turning): keep the same part of the picture in view
        const nv = view.clientWidth || V;
        if (nv === V) return;
        const k = nv / V;
        x *= k; y *= k; V = nv; base = V / Math.min(W, H); draw();
      }

      const finish = (ok) => {
        let out = null;
        if (ok) {
          const s = scale();
          const c = document.createElement('canvas');
          c.width = c.height = size;
          const g = c.getContext('2d');
          g.imageSmoothingQuality = 'high';
          g.drawImage(img, -x / s, -y / s, V / s, V / s, 0, 0, size, size);
          out = c.toDataURL('image/jpeg', 0.85);
        }
        window.removeEventListener('resize', onResize);
        back.remove();
        URL.revokeObjectURL(url);
        resolve(out);
      };
      back.addEventListener('click', (e) => {
        if (e.target === back) { finish(false); return; }
        const b = e.target.closest('[data-crop]');
        if (b) finish(b.dataset.crop === 'ok');
      });
      back.addEventListener('keydown', (e) => {
        if (e.key === 'Escape') { e.preventDefault(); finish(false); }
        else if (e.key === 'Enter' && e.target.tagName !== 'BUTTON') { e.preventDefault(); finish(true); }
        else if (e.key === '+' || e.key === '=') zoomTo(zoom * 1.1);
        else if (e.key === '-') zoomTo(zoom / 1.1);
        else if (e.key.indexOf('Arrow') === 0 && e.target === view) {
          e.preventDefault();
          const step = e.shiftKey ? 20 : 5;
          if (e.key === 'ArrowLeft') x += step; else if (e.key === 'ArrowRight') x -= step;
          else if (e.key === 'ArrowUp') y += step; else y -= step;
          draw();
        }
      });
      view.focus();
    };
    img.src = url;
  });
  AT.resizeImage = (file, size) => new Promise((resolve, reject) => {
    const img = new Image();
    const url = URL.createObjectURL(file);
    img.onload = () => {
      const c = document.createElement('canvas');
      c.width = c.height = size;
      const x = c.getContext('2d');
      const s = Math.min(img.width, img.height);
      x.drawImage(img, (img.width - s) / 2, (img.height - s) / 2, s, s, 0, 0, size, size);
      URL.revokeObjectURL(url);
      resolve(c.toDataURL('image/jpeg', 0.85));
    };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('picture')); };
    img.src = url;
  });

  const KEY = 'meh.profile';
  const JOIN_KEY = 'meh.joined';
  const UNLOCK_KEY = 'meh.unlocks';
  const STREAK_KEY = 'tonewright.streak';
  const XP_KEY = 'meh.xp';          // { xp, day }: XP from streak days, credited once per day
  const RUN_KEY = 'meh.runxp';      // legacy XP from older ear runs (score ÷ 20). New runs are stored in meh.econ.
  const FILTER_KEY = 'meh.filter';  // '0' turns the profanity filter off
  const OG_BEFORE = '2027-01-01';
  const USER_RE = /^[a-z0-9_]{3,20}$/;
  const DEFAULT_PIC = 'img/meh-mono.png';   // the desaturated MEH logo, used until someone uploads a picture
  // Numbers (levels, XP, Brots, prices, rewards) live in js/balance.js. Change them there.
  const BAL = window.MEH_BALANCE;
  const MAX_LEVEL = BAL.MAX_LEVEL;
  const levelCost = BAL.levelCost;
  const LEVEL_START = BAL.LEVEL_START;
  const THEME_LEVEL = BAL.UNLOCK.THEME;   // profile themes unlock at this level
  const MIDI_LEVEL = BAL.UNLOCK.MIDI;     // the profile MIDI slot unlocks at this level
  const GUILD_LEVEL = BAL.UNLOCK.GUILD;   // making or joining a guild
  const MIDI_MAX_BYTES = 300000;   // profile MIDI files are kept small so they fit on this device
  // Preview unlocks (everything unlocked, max level, every badge, the sample friend, extra Brots) are for the admin account only.
  // The server sets the flag at sign-in. Everyone else sees the real numbers.
  const previewOn = () => { try { return localStorage.getItem('meh.admin') === '1'; } catch (e) { return false; } };
  const previewBrots = () => (previewOn() ? 10000 : 0);
  // Tester is a server role, copied here at sign-in (see sec-account.js).
  const isTester = () => { try { return localStorage.getItem('meh.tester') === '1'; } catch (e) { return false; } };

  // Sample numbers for the preview. Nothing here reads a real account yet.
  // Real stats for this player. Filled in by finished runs (see AT.recordRun), never shared between players.
  const STATS_KEY = 'meh.stats';
  const EMPTY_STATS = { answers: 0, correct: 0, misses: 0, runs: 0, clean: 0, bestScore: 0, fastAvg: null, lastBrots: 0, easyRuns: 0, maxClean: 0, zeros: 0, jumps: 0, longestStreak: 0, pendingBest: 0, perfect: 0, quizRuns: 0 };
  function realStats() {
    try { return Object.assign({}, EMPTY_STATS, JSON.parse(localStorage.getItem(STATS_KEY)) || {}); } catch (e) { return Object.assign({}, EMPTY_STATS); }
  }
  AT.lifetime = () => realStats();
  // Called when a scored run finishes. Ear runs pass answers and correct; Audiate passes only a score.
  AT.recordRun = ({ answers = 0, correct = 0, score = null, avgCorrect = null, easy = false, maxed = false, flagged = false, jumps = 0, zeroQuiz = false, brots = 0, best = 0, perfect = false, quiz = false } = {}) => {
    const s = realStats();
    s.answers += answers; s.correct += correct; s.misses += Math.max(0, answers - correct);
    s.runs += 1;
    // Night owl and early bird: which hour the run finished, on this device's clock.
    const hour = new Date().getHours();
    if (hour < BAL.BADGE_GOALS.nightOwlUntil) s.nightOwl = true;
    if (hour >= BAL.BADGE_GOALS.earlyBirdFrom && hour < BAL.BADGE_GOALS.earlyBirdUntil) s.earlyBird = true;
    if (answers > 0 && correct === answers) s.clean += 1;
    if (score != null) {
      // A run the bot check flagged does not count for your best until you pass that check.
      if (flagged) s.pendingBest = Math.max(s.pendingBest || 0, score);
      else s.bestScore = Math.max(s.bestScore, score);
      s.lastBrots = brots;
    }
    // Fastest average answer: only runs with at least fastestMinCorrect correct answers count.
    if (avgCorrect != null && correct >= BAL.BADGE_GOALS.fastestMinCorrect && !flagged && (s.fastAvg == null || avgCorrect < s.fastAvg)) s.fastAvg = avgCorrect;
    if (easy) s.easyRuns = (s.easyRuns || 0) + 1;
    if (maxed) s.maxClean = (s.maxClean || 0) + 1;
    if (zeroQuiz) s.zeros = (s.zeros || 0) + 1;
    s.jumps = (s.jumps || 0) + jumps;
    if (perfect) s.perfect = (s.perfect || 0) + 1;
    if (quiz) s.quizRuns = (s.quizRuns || 0) + 1;
    s.longestStreak = Math.max(s.longestStreak || 0, best);
    try { localStorage.setItem(STATS_KEY, JSON.stringify(s)); } catch (e) { /* not saved */ }
    renderChip();
  };

  // Called when someone passes the bot check. A flagged run's score only counts from here on.
  AT.passBotCheck = () => {
    const s = realStats();
    s.verified = true;
    s.bestScore = Math.max(s.bestScore, s.pendingBest || 0);
    s.pendingBest = 0;
    try { localStorage.setItem(STATS_KEY, JSON.stringify(s)); } catch (e) { /* not saved */ }
    renderChip();
    AT.toast && AT.toast('Thanks, you are verified.');
  };

  const P = {
    display: 'New player',
    username: 'yourname',
    userSet: false,               // once a username is set, it can only change every 2 weeks
    userChanged: 0,
    friends: [],
    discordLinked: false,         // set from the server (AT.setDiscord), never by the page itself
    discordName: '',
    schoolVerified: false,        // set once a school email is verified (accounts are not built yet)
    pub: null,                    // the published card, see normalizePub()
    published: false,             // true once you have pressed Publish at least once
    avatarUrl: ''                 // a 128 pixel picture, saved with your profile
  };

  function load() {
    try { Object.assign(P, JSON.parse(localStorage.getItem(KEY)) || {}); } catch (e) { /* storage blocked: defaults */ }
    // Drop the old sample friends from devices that saved them before.
    const SAMPLE_USERS = ['sinewave', 'hertzbreaker', 'overtonefan', 'gradymacnaughton'];
    P.friends = (P.friends || []).filter((f) => !SAMPLE_USERS.includes(f.user));
  }
  function save() {
    try {
      localStorage.setItem(KEY, JSON.stringify({
        display: P.display, avatarUrl: P.avatarUrl, username: P.username, userSet: P.userSet, userChanged: P.userChanged,
        friends: P.friends, discordLinked: P.discordLinked, discordName: P.discordName, discordId: P.discordId, schoolVerified: P.schoolVerified,
        pub: P.pub ? pub() : P.pub, published: P.published
      }));
      return true;
    } catch (e) { return false; }
  }
  load();

  /* ---------- profanity filter (on by default, can be turned off in Settings) ---------- */
  const BAD = ['fuck', 'shit', 'bitch', 'asshole', 'bastard', 'cunt', 'dick', 'faggot', 'nigger', 'nigga', 'retard'];
  const BAD_RE = new RegExp('\\b(' + BAD.join('|') + ')\\b', 'gi');
  const filterOn = () => { try { return localStorage.getItem(FILTER_KEY) !== '0'; } catch (e) { return true; } };
  AT.filterOn = filterOn;
  AT.setFilter = (on) => { try { localStorage.setItem(FILTER_KEY, on ? '1' : '0'); } catch (e) { /* not saved */ } };
  // Profanity filter is on by default. Once, after this update, it is switched back on for everyone.
  try { if (localStorage.getItem('meh.filterV') !== '2') { localStorage.setItem(FILTER_KEY, '1'); localStorage.setItem('meh.filterV', '2'); } } catch (e) { /* not saved */ }
  // Names (display names and @usernames) are never changed when saved. With the filter on, bad words in them show as
  // asterisks on this screen only. The rules are in js/names.js.
  AT.showName = (text) => (filterOn() && AT.names ? AT.names.maskName(text) : String(text == null ? '' : text));
  const showName = (t) => AT.showName(t);
  AT.cleanText = (text) => (filterOn() ? String(text).replace(BAD_RE, (m) => '*'.repeat(m.length)) : String(text));

  const dayStr = (d) => d.toISOString().slice(0, 10);
  const localDay = () => { const d = new Date(); return d.getFullYear() + '-' + (d.getMonth() + 1) + '-' + d.getDate(); };
  function joined() {
    try {
      let d = localStorage.getItem(JOIN_KEY);
      if (!d) { d = dayStr(new Date()); localStorage.setItem(JOIN_KEY, d); }
      return d;
    } catch (e) { return dayStr(new Date()); }
  }
  // Accounts made before 2027 get the OG badge, the reef ring and the Christmas theme.
  const isOG = () => joined() < OG_BEFORE;
  function streak() {
    if (AT.streakNow) return AT.streakNow();   // 0 once 24 hours pass with no activity
    try { return (JSON.parse(localStorage.getItem(STREAK_KEY)) || {}).count || 0; } catch (e) { return 0; }
  }
  const accepted = () => P.friends.filter((f) => !f.pending);
  const monthYear = (iso) => new Date(iso + 'T00:00:00').toLocaleDateString(undefined, { month: 'long', year: 'numeric' });
  const currentTheme = () => document.body.getAttribute('data-theme') || 'modern';
  // The theme a card shows. A card theme only counts from level 10 (when profile themes unlock) and once one is picked.
  // Before that, or with None picked, the card follows the theme of whoever is looking at it.
  const cardThemeOf = (p, lvl) => (p && p.theme && p.theme !== 'none' && (Number(lvl) || 1) >= THEME_LEVEL ? p.theme : '');
  AT.cardThemeOf = cardThemeOf;

  /* ---------- XP: streak days, badges and ear runs ---------- */
  // Each day you open the site earns 10 XP, plus 1 more for every full week of streak. No cap: progress is steady, it just takes time.
  const dailyXp = (s) => (s < 1 ? BAL.DAILY_XP_BASE : BAL.DAILY_XP_BASE + BAL.DAILY_XP_PER_WEEK * Math.floor((s - 1) / 7));
  // Each day you open the site also earns Brots: a share of that day's XP (BROT_DIVISOR in balance.js). No cap.
  const streakBrots = (s) => Math.floor(dailyXp(s) / BAL.BROT_DIVISOR);
  function ledger() {
    try { return Object.assign({ xp: 0, day: '' }, JSON.parse(localStorage.getItem(XP_KEY))); } catch (e) { return { xp: 0, day: '' }; }
  }
  function saveLedger(l) { try { localStorage.setItem(XP_KEY, JSON.stringify(l)); } catch (e) { /* not saved */ } }
  // The highest level you have ever reached. Rewards are kept at this level, so a change to the curve never takes one back.
  function topLevel() { if (previewOn()) return BAL.MAX_LEVEL; const l = ledger(); return l.top != null ? l.top : level(); }
  // A level reward is open if you had it before, or your highest level has reached it.
  function rewardOpen(key) { if (previewOn()) return true; const l = ledger(); return !!(l.grants && l.grants[key]) || topLevel() >= BAL.UNLOCK[key.toUpperCase()]; }
  // Stat and badge slots on your card, by the highest level reached.
  const slotN = () => BAL.statSlots(topLevel());
  // Brots for each new level reached, once. The first time this runs for an account it only records where that account is,
  // so existing accounts get no back pay. It also keeps any reward their old level earned under the old curve.
  function creditLevels() {
    const l = ledger();
    if (l.top == null) {
      const old = BAL.legacyLevel(earned());
      l.grants = Object.assign({}, l.grants, {
        theme: old >= BAL.LEGACY_UNLOCK.THEME,
        midi: old >= BAL.LEGACY_UNLOCK.MIDI,
        guild: old >= BAL.LEGACY_UNLOCK.GUILD
      });
      l.grantsV = 2;
      l.top = Math.max(level(), old);
      saveLedger(l);
      if (AT.refreshThemes) AT.refreshThemes();
      return;
    }
    // Accounts from before the profile theme moved from level 5 to level 10 keep the theme they had.
    if (l.grantsV !== 2) {
      l.grants = Object.assign({}, l.grants, { theme: l.top >= BAL.LEGACY_UNLOCK.THEME });
      l.grantsV = 2;
      saveLedger(l);
    }
    const now = level();
    if (now <= l.top) return;
    for (let n = l.top + 1; n <= now; n++) l.brots = (l.brots || 0) + BAL.levelBrots(n);
    l.top = now;
    saveLedger(l);
    if (AT.refreshThemes) AT.refreshThemes();
  }
  AT.creditLevels = creditLevels;
  // Called once when the site opens, after the streak is counted. Credits today's XP a single time.
  function creditDay() {
    const l = ledger();
    const today = localDay();
    if (l.day === today) return;
    l.xp += dailyXp(streak());
    l.brots = (l.brots || 0) + streakBrots(streak());
    l.day = today;
    saveLedger(l);
    creditLevels();
    renderChip();
  }
  AT.creditDay = creditDay;
  function runXp() { try { return Number(localStorage.getItem(RUN_KEY)) || 0; } catch (e) { return 0; } }
  // Ear runs: XP is Sonuscore ÷ 10. Brots are Sonuscore ÷ 50. No daily cap, so playing longer always earns more.
  // Legacy XP from older runs stays in RUN_KEY.
  const ECON_KEY = 'meh.econ';
  // runXp and runBrots are totals from before this change. score is the Sonuscore added up over every run since then.
  const freshEcon = () => ({ runXp: 0, runBrots: 0, score: 0 });
  function econ() { try { return Object.assign(freshEcon(), JSON.parse(localStorage.getItem(ECON_KEY))); } catch (e) { return freshEcon(); } }
  // Called once for every finished scored run. Returns what was credited.
  AT.addRun = (score) => {
    const e = econ();
    const before = e.score || 0;
    const after = before + Math.max(0, Number(score) || 0);
    e.score = after;
    // XP and Brots are worked out from the running total, so short runs add up instead of rounding to zero.
    const xp = Math.floor(after / BAL.RUN_XP_DIVISOR) - Math.floor(before / BAL.RUN_XP_DIVISOR);
    const brots = Math.floor(after / BAL.RUN_BROTS_DIVISOR) - Math.floor(before / BAL.RUN_BROTS_DIVISOR);
    try { localStorage.setItem(ECON_KEY, JSON.stringify(e)); } catch (err) { /* not saved */ }
    creditLevels();
    renderChip();
    return { xp, brots };
  };

  // Badges are placeholders. Names and wording are drafts for the real creative pass later.
  const { BADGE_XP, BADGE_BROTS, REFERRAL_XP, REFERRAL_BROTS, BADGE_GOALS: G } = BAL;
  // Read by the FAQ, so its numbers always match the code.
  AT.balance = BAL;
  AT.levelCost = levelCost;
  AT.xpForLevel = (n) => LEVEL_START[Math.max(1, Math.min(n, MAX_LEVEL))];
  const BADGES = [
    { id: 'brovertone', name: 'Brovertone', desc: `Add ${G.friendsBrovertone} friends`, ok: () => accepted().length >= G.friendsBrovertone },
    { id: 'og', name: 'OG', desc: 'Joined before 2027', ok: () => isOG() },
    { id: 'week', name: 'Week Warrior', desc: `${G.weekStreak}-day streak`, ok: () => streak() >= G.weekStreak },
    { id: 'hundred', name: 'Hundred Club', desc: `${G.hundredStreak}-day streak`, ok: () => streak() >= G.hundredStreak },
    { id: 'magnet', name: 'L’Aimant', desc: `${G.friendsMagnet} friends`, ok: () => accepted().length >= G.friendsMagnet },
    { id: 'hertz', name: 'Whoops', desc: 'Miss one question', ok: () => realStats().misses >= 1 },
    { id: 'pitch', name: 'Test Taker', desc: '100% on a quiz', ok: () => (realStats().perfect || 0) >= 1 },
    { id: 'sound', name: 'Mic Check', desc: 'Finish a run', ok: () => realStats().runs >= 1 },
    { id: 'discord', name: 'Discord Linked', desc: 'Link Discord', ok: () => !!P.discordLinked },
    { id: 'nerd', name: 'Nerd', desc: 'Verify school email', ok: () => !!P.schoolVerified },
    { id: 'locked', name: 'Locked In', desc: '100% on the maximum question count', ok: () => (realStats().maxClean || 0) >= 1 },
    { id: 'bread', name: 'Bread', desc: `Earn ${G.bread.toLocaleString()} Brots`, ok: () => brotsEarned() >= G.bread },
    { id: 'bakery', name: 'Bakery', desc: `Earn ${G.bakery.toLocaleString()} Brots`, ok: () => brotsEarned() >= G.bakery },
    { id: 'better', name: 'I’m Better', desc: `Reach level ${MAX_LEVEL}`, ok: () => level() >= MAX_LEVEL },
    { id: 'wheels', name: 'Training Wheels', desc: 'Finish a training run on the easiest settings', ok: () => (realStats().easyRuns || 0) >= 1 },
    { id: 'master', name: 'Master', desc: `Sonuscore above ${G.masterScore}`, ok: () => realStats().bestScore > G.masterScore },
    { id: 'jumped', name: 'Jumped the Gun', desc: 'Answer before the question finishes', ok: () => (realStats().jumps || 0) >= 1 },
    { id: 'yikes', name: 'Yikes', desc: 'Score 0 on a quiz', ok: () => (realStats().zeros || 0) >= 1 },
    { id: 'human', name: 'Verified Human', desc: 'Pass the bot check', ok: () => !!realStats().verified },
    { id: 'leader', name: 'Leader', desc: `Get ${G.referralsLeader} referrals`, ok: () => (AT.refCount || 0) >= G.referralsLeader },
    { id: 'nightowl', name: 'Night Owl', desc: `Finish a run between midnight and ${G.nightOwlUntil}am`, ok: () => !!realStats().nightOwl },
    { id: 'earlybird', name: 'Early Bird', desc: `Finish a run between ${G.earlyBirdFrom}am and ${G.earlyBirdUntil}am`, ok: () => !!realStats().earlyBird },
    { id: 'collector', name: 'Collector', desc: 'Own every priced theme in the Shop', ok: () => SHOP.filter((i) => i.price > 0 && !i.pack).every((i) => shopIsOwned(i)) },
    { id: 'tester', name: 'Tester', desc: 'Helped test MEH', ok: () => isTester() },
    // Launch event: 5 referrals made before the end of Friday, December 11, 2026 (Central). Kept for good once earned.
    { id: 'prelude', name: 'Prelude',
      get desc() {
        const n = G.preludeReferrals;
        return Date.now() < BAL.PRELUDE_ENDS
          ? `Launch event: refer ${n} friends by the end of December 11, 2026`
          : `Launch event: ${n} referrals by December 11, 2026. The event has ended`;
      },
      ok: () => (AT.preludeCount || 0) >= G.preludeReferrals }
  ];
  // Badges for reaching a level. Their list text says the level, and they pay nothing extra.
  BAL.LEVEL_BADGES.forEach((lb) => BADGES.push({ id: lb.id, name: lb.name, desc: 'Reach level ' + lb.level, ok: () => topLevel() >= lb.level }));
  const badgeById = (id) => BADGES.find((b) => b.id === id);
  AT.badgeInfo = (id) => badgeById(id);
  const hasBadge = (b) => previewOn() || b.ok();

  /* ---------- Brots, levels and the shop ---------- */
  // Brots are the shop currency. From play you earn one Brot for every five XP, and spending them never lowers your XP.
  const FREE_THEMES = ['modern', 'moderndark'];
  // The Frutiger themes come with one pack, which only a verified school email can unlock. No Brots.
  const FRUTIGER = BAL.FRUTIGER_THEMES;
  const FRUT_NAMES = { aero: 'Frutiger Aero', dark: 'Dark Aero', technozen: 'Technozen', xp: 'Windows XP' };
  const SHOP = [
    { id: 'frutiger', name: 'Frutiger pack', price: 0, pack: true, needs: 'Link school email', blurb: `Four Frutiger themes. A verified school email unlocks the pack and gives ${BAL.FRUTIGER_PACK_BROTS} Brots.` },
    { id: 'galaxy', name: 'Galaxy', price: BAL.PRICE.galaxy, blurb: 'Deep space, stars and violet light.' },
    { id: 'royalty', name: 'Royalty', price: BAL.PRICE.royalty, blurb: 'Gold on deep purple.' },
    { id: 'heat', name: 'Heat', price: BAL.PRICE.heat, blurb: 'Fire colours, orange to red.' },
    { id: 'cloud9', name: 'Cloud 9', price: BAL.PRICE.cloud9, blurb: 'Just you, in the sky.' },
    { id: 'blossom', name: 'Cherry Blossom', price: BAL.PRICE.blossom, blurb: 'Soft pink petals that fall.' },
    { id: 'sunflower', name: 'Sunflower', price: BAL.PRICE.sunflower, blurb: 'Warm yellow, brown and sunflowers.' },
    { id: 'mono', name: 'The Void', price: BAL.PRICE.mono, blurb: 'Black and white, inverted.' },
    { id: 'synth', name: 'Synthwave', price: BAL.PRICE.synth, blurb: 'Neon grid and a pink sun.' },
    { id: 'forest', name: 'Forest', price: BAL.PRICE.forest, blurb: 'Pines, moss and a serif heading.' },
    { id: 'gameboy', name: 'Gameboy', price: BAL.PRICE.gameboy, blurb: 'A grey console with green screens and pixel buttons.' }
  ];
  // Every theme's name. The Index and the Settings picker both use these.
  const SKIN_NAME = {
    modern: 'Light', moderndark: 'Dark', aero: 'Frutiger Aero', dark: 'Dark Aero', technozen: 'Technozen', xp: 'Windows XP',
    blossom: 'Cherry Blossom', cat: 'Cat', synth: 'Synthwave', forest: 'Forest', sunflower: 'Sunflower', mono: 'The Void',
    galaxy: 'Galaxy', royalty: 'Royalty', heat: 'Heat', cloud9: 'Cloud 9', xmas: 'Christmas 2026', gameboy: 'Gameboy',
    neon: 'Neon Diner', sunset: 'Sunset', ocean: 'Ocean', terminal: 'Terminal'
  };


  function unlocks() {
    try { return JSON.parse(localStorage.getItem(UNLOCK_KEY)) || []; } catch (e) { return []; }
  }
  function setUnlocks(list) {
    try { localStorage.setItem(UNLOCK_KEY, JSON.stringify(list)); } catch (e) { /* not saved */ }
  }
  // Total XP: streak XP, badge XP and ear-run XP. Spending Brots never changes it.
  // Status badges depend on XP or Brots, so they are left out of those totals (otherwise they would count themselves).
  const STATUS_BADGES = ['bread', 'bakery', 'better', ...BAL.LEVEL_BADGES.map((b) => b.id)];
  // Brots for each badge, paid once while you hold it.
  const earnedBadges = () => BADGES.filter((b) => !STATUS_BADGES.includes(b.id) && hasBadge(b));
  // Discord Linked pays its own one-time bonus (BAL.DISCORD_BROTS, from the server) instead of the usual badge Brots.
  const ONE_TIME = { discord: () => BAL.DISCORD_BROTS };
  const badgeBrots = (id) => (STATUS_BADGES.includes(id) ? 0 : ONE_TIME[id] ? ONE_TIME[id]() : BADGE_BROTS);
  AT.badgeList = () => BADGES.map((b) => ({ name: b.name, desc: b.desc, brots: badgeBrots(b.id), status: STATUS_BADGES.includes(b.id) }));
  // XP: level progress. Streak XP, ear-run XP, badge XP and referral XP.
  const realEarned = () => Math.floor(ledger().xp + runXp() + econ().runXp + Math.floor((econ().score || 0) / BAL.RUN_XP_DIVISOR) + earnedBadges().length * BADGE_XP + (AT.refXp || 0));
  // Brots: the shop currency. Streak Brots, ear-run Brots and badge Brots. Spending never lowers either total.
  const brotsEarned = () => Math.floor((ledger().brots || 0) + econ().runBrots + Math.floor((econ().score || 0) / BAL.RUN_BROTS_DIVISOR) + earnedBadges().filter((b) => !ONE_TIME[b.id]).length * BADGE_BROTS + (AT.discordBrots || 0) + (AT.refBrots || 0));
  const earned = () => (previewOn() ? Math.max(realEarned(), LEVEL_START[MAX_LEVEL]) : realEarned());
  // What you paid for each owned item. New purchases record their price. Older ones use the price they had then.
  const paidFor = (i) => { const p = ledger().paid || {}; if (p[i.id] != null) return p[i.id]; return BAL.LEGACY_PRICE[i.id] != null ? BAL.LEGACY_PRICE[i.id] : (i.price || 0); };
  const spent = () => SHOP.filter((i) => unlocks().includes(i.id)).reduce((s, i) => s + paidFor(i), 0);
  const balance = () => brotsEarned() + previewBrots() - spent();
  const level = () => { const x = earned(); let L = 1; while (L < MAX_LEVEL && x >= LEVEL_START[L + 1]) L++; return L; };
  AT.myLevel = () => level();
  const levelNeed = () => levelCost(Math.min(level(), MAX_LEVEL - 1));
  const xpInLevel = () => (level() >= MAX_LEVEL ? levelNeed() : earned() - LEVEL_START[level()]);

  // The theme picker in app.js asks this before it switches.
  AT.isUnlocked = (id) => previewOn()
    || FREE_THEMES.includes(id)
    || unlocks().includes(id)
    || (FRUTIGER.includes(id) && unlocks().includes('frutiger'))
    || (id === 'xmas' && isOG())
    || (BAL.LEVEL_THEMES[id] != null && topLevel() >= BAL.LEVEL_THEMES[id])
    || (BAL.BADGE_THEMES[id] != null && hasBadge(badgeById(BAL.BADGE_THEMES[id])));

  // The Brot symbol: a B with a line through it, inside a circle.
  const brotIcon = (cls = 'brot-ico') => `<span class="${cls} ico ico-brots" role="img" aria-label="Brots"></span>`;
  // Social links. Logos are round. Used under the account box and in About us.
  const SOCIAL = [
    { href: 'https://discord.gg/c9HxUCHPkp', img: 'img/discord.png', label: 'Discord' },
    { href: 'https://instagram.com/myearhertz', img: 'img/icon-instagram.png', label: 'Instagram' },
    { href: 'https://www.tiktok.com/@myearhertz', img: 'img/icon-tiktok.png', label: 'TikTok' }
  ];
  const socialRowHTML = () => `<div class="social-row">${SOCIAL.map((s) => `<a class="social-link" href="${s.href}" target="_blank" rel="noopener" aria-label="${s.label}, @myearhertz"><img src="${s.img}" alt=""><span>${s.label}</span></a>`).join('')}</div>`;
  AT.socialRowHTML = socialRowHTML;
  AT.refreshFriends = () => refreshServerFriends();
  AT.brotIcon = brotIcon;
  // XP symbol: until the XP icon file is added, XP shows as a small text tag.
  const xpIcon = (cls = 'sym-ico') => `<span class="${cls} ico ico-xp" role="img" aria-label="XP"></span>`;
  const symStat = (n, kind) => `<div class="pf-stat sym"><b>${n}</b>${kind === 'brots' ? brotIcon('sym-ico') : xpIcon()}</div>`;

  /* ---------- header chip: your picture and name ---------- */
  function renderChip() {
    creditLevels();
    if (AT.checkCelebrations) AT.checkCelebrations();
    const b = document.getElementById('profileBtn');
    if (!b) return;
    b.innerHTML = `<span class="chip-av"><img class="${P.avatarUrl ? '' : 'pic-default'}" src="${P.avatarUrl || DEFAULT_PIC}" alt=""></span>`;
    const g = document.querySelector('[data-role="gateAv"]');   // the Profile button on the house picker shows your picture
    if (g) g.innerHTML = `<img class="${P.avatarUrl ? '' : 'pic-default'}" src="${P.avatarUrl || DEFAULT_PIC}" alt="">`;
    const n = document.querySelector('#profileChip .chip-name');
    if (n) n.textContent = showName(P.display || '');
  }
  AT.renderChip = renderChip;

  /* ---------- celebrations: level ups, new badges and invites. Queued here, shown after training (see sec-popup.js) ---------- */
  const POP_KEY = 'meh.pops';
  const SEEN_KEY = 'meh.seen';      // the level and badges already celebrated (or present on the first look)
  const INV_KEY = 'meh.invSeen';    // invites and acceptances already queued
  const readJSON = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) || d; } catch (e) { return d; } };
  const writeJSON = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { /* not saved */ } };
  const popKey = (it) => it.kind === 'badge' ? 'badge:' + it.id : it.kind === 'level' ? 'level:' + it.level : it.kind + ':' + (it.user || '');
  // Queued pop-ups, with any repeats from older versions removed (one pop-up per badge, level or friend).
  const popQueue = readJSON(POP_KEY, []).filter((it, i, all) => all.findIndex((x) => popKey(x) === popKey(it)) === i);
  writeJSON(POP_KEY, popQueue);
  AT.celebrate = (item) => {
    if (popQueue.some((x) => popKey(x) === popKey(item))) return;   // already waiting to be shown
    popQueue.push(item);
    if (popQueue.length > 50) popQueue.splice(0, popQueue.length - 50);
    writeJSON(POP_KEY, popQueue);
  };
  AT.popQueue = () => popQueue;
  AT.popDone = () => { popQueue.shift(); writeJSON(POP_KEY, popQueue); };
  // Looks for a new level or badge since the last look, and queues a pop-up for each. The first look only records where you are,
  // so existing accounts get no pop-ups for what they already had. Admin previews never pop up.
  AT.checkCelebrations = () => {
    const s = Object.assign({ top: null, badges: null }, readJSON(SEEN_KEY, {}));
    const top = topLevel();
    const held = BADGES.filter(hasBadge).map((b) => b.id);
    if (previewOn() || s.top == null || s.badges == null) { s.top = top; s.badges = held; }
    else {
      if (top > s.top) { AT.celebrate({ kind: 'level', from: s.top, level: top }); s.top = top; }
      held.filter((id) => !s.badges.includes(id)).forEach((id) => AT.celebrate({ kind: 'badge', id }));
      // A badge celebrated once is never celebrated again, even if it drops off for a moment (Bread and Bakery
      // read your current Brots, which count low while the page is still loading your account).
      s.badges = Array.from(new Set(s.badges.concat(held)));
    }
    writeJSON(SEEN_KEY, s);
  };
  // Friend requests and acceptances from the inbox. The first look only records them.
  AT.onInbox = (d) => {
    if (!d) return;
    const seen = readJSON(INV_KEY, null);
    const keys = [];
    const fresh = [];
    (d.requests || []).forEach((r) => {
      const k = 'req:' + r.username;
      keys.push(k);
      if (seen && !seen.includes(k)) fresh.push({ kind: 'invite', user: r.username, name: showName(r.display || r.username) });
    });
    (d.notes || []).forEach((n) => {
      if (n.kind !== 'friend_accepted') return;
      const k = 'note:' + n.id;
      keys.push(k);
      if (seen && !seen.includes(k)) fresh.push({ kind: 'accepted', user: n.from || '', name: showName(n.display || n.from || 'Someone') });
    });
    fresh.forEach((f) => AT.celebrate(f));
    writeJSON(INV_KEY, (seen || []).concat(keys).slice(-300));
  };

  /* ---------- stats, rings, MIDI and the public card ---------- */
  const PUB_STATS = [['wl', 'W / L (1v1 only)'], ['best', 'Best Sonuscore'], ['speed', 'Total runs'], ['fastest', 'Fastest average answer'], ['days', 'Days since joined'], ['quizzes', 'Quizzes'], ['answers', 'Answers'], ['accuracy', 'Accuracy'], ['longest', 'Longest answer streak'], ['friends', 'Friends'], ['streak', 'Day streak'], ['referrals', 'Referrals']];
  const PUB_STAT_LABEL = Object.fromEntries(PUB_STATS);

  // Days since your first visit, counted by calendar day. The day you join is day 0.
  const daysSinceJoined = () => {
    const start = new Date(joined() + 'T00:00:00');
    const today = new Date(); today.setHours(0, 0, 0, 0);
    return Math.max(0, Math.round((today - start) / DAY));
  };
  // Your 1v1 record from the server (finished matches against other players only). A dash when signed out or before the first look.
  function wlText() {
    const st = AT.challenge && AT.challenge.state ? AT.challenge.state() : null;
    const rec = st && st.record;
    return rec ? `${rec.wins} / ${rec.losses}` : '—';
  }
  function statsList() {
    const s = realStats();
    return {
      days: daysSinceJoined(),
      wl: wlText(),           // W / L from the server's record (see sec-match.js and functions/api/challenge.js).
      best: s.bestScore ? s.bestScore.toFixed(1) : '—',
      speed: s.runs,
      fastest: s.fastAvg == null ? '—' : s.fastAvg.toFixed(2) + ' s',
      quizzes: s.quizRuns || 0,
      longest: s.longestStreak || 0,
      answers: s.answers.toLocaleString(),
      accuracy: s.answers ? Math.round((100 * s.correct) / s.answers) + '%' : '—',
      streak: streak(),
      friends: accepted().length,
      referrals: AT.refCount || 0
    };
  }
  const statValue = (id) => String(statsList()[id]);
  // The numbers on your published card, saved with it so friends see your numbers, not theirs.
  AT.publicValues = () => { const out = {}; const list = statsList(); pub().stats.filter(Boolean).forEach((id) => { out[id] = String(list[id]); }); return out; };
  // Names of the badges shown on the published card (the Discord bot prints these).
  AT.publicBadges = () => pub().badges.filter(Boolean).map((id) => { const b = badgeById(id); return b ? b.name : ''; }).filter(Boolean);
  AT.memberSince = () => 'Member since ' + monthYear(joined());

  // Rings are unlocked, never picked by colour. The MIDI song is its own slot, not a ring.
  const RINGS = [
    { id: 'none', name: 'None', need: '', ok: () => true },
    { id: 'reef', name: 'Reef', need: 'Joined before 2027', ok: () => isOG() }
  ];
  const ringOk = (id) => { const r = RINGS.find((x) => x.id === id); return !!r && (previewOn() || r.ok()); };

  // The published card: three stats, three badges, a ring, an optional MIDI song, a profile theme and the Discord switch.
  const emptyPub = () => ({ stats: [null, null, null, null], badges: [null, null, null, null], ring: 'none', theme: '', discord: false, midi: null, banner: null, btnTheme: '', frame: 'none' });
  function normalizeMidi(m) {
    if (!m || typeof m.data !== 'string' || !m.data || m.data.length > MIDI_MAX_BYTES * 1.4) return null;
    return { name: String(m.name || 'Song').slice(0, 40), data: m.data };
  }
  function normalizePub(p) {
    p = p || {};
    const e = emptyPub();
    const fit = (arr, valid) => [0, 1, 2, 3].map((i) => {
      const id = Array.isArray(arr) && typeof arr[i] === 'string' ? arr[i] : null;
      return id && valid(id) ? id : null;
    });
    e.stats = fit(p.stats, (id) => !!PUB_STAT_LABEL[id]);
    e.badges = fit(p.badges, (id) => !!badgeById(id));
    e.ring = ringOk(p.ring) ? p.ring : 'none';
    e.theme = typeof p.theme === 'string' ? p.theme : '';
    e.discord = !!p.discord;
    e.midi = normalizeMidi(p.midi);
    e.banner = typeof p.banner === 'string' && /^data:image\/(jpeg|png);base64,/.test(p.banner) && p.banner.length <= BANNER_MAX() ? p.banner : null;
    e.btnTheme = typeof p.btnTheme === 'string' && /^[a-z0-9]{1,20}$/.test(p.btnTheme) ? p.btnTheme : '';
    e.frame = p.frame === 'frame' ? 'frame' : 'none';
    return e;
  }
  // The card only shows as many stats and badges as the highest level reached allows.
  const pub = () => {
    const o = normalizePub(P.pub);
    const n = slotN();
    if (Array.isArray(o.stats)) o.stats = o.stats.slice(0, n);
    if (Array.isArray(o.badges)) o.badges = o.badges.slice(0, n);
    return o;
  };

  const picHTML = (pfp) => (pfp
    ? `<img src="${esc(pfp)}" alt="">`
    : `<img class="pic-default" src="${DEFAULT_PIC}" alt="">`);

  // MIDI helpers. The file is kept as base64 text, so it survives a reload on this device.
  const midiCache = { key: '', song: null };
  function songOf(m) {
    if (!m || !AT.midi) return null;
    if (midiCache.key !== m.data) {
      let song = null;
      try { song = AT.midi.parse(b64Bytes(m.data), m.name); } catch (e) { song = null; }
      midiCache.key = m.data;
      midiCache.song = song && song.tracks && song.tracks.length ? song : null;
    }
    return midiCache.song;
  }
  function b64Bytes(b64) {
    const bin = atob(b64);
    const u = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i);
    return u.buffer;
  }
  function bufToB64(buf) {
    const u = new Uint8Array(buf);
    let s = '';
    for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode.apply(null, u.subarray(i, i + 0x8000));
    return btoa(s);
  }
  // Plays a profile's song once. Called from a click, so the browser lets the sound start.
  let midiUser = null;   // whose song is playing right now, so its card shows Stop
  let midiTimer = 0;
  function stopMidi() {
    AT.halt('pubmidi');
    clearTimeout(midiTimer);
    midiUser = null;
    socUpdate();
  }
  function playMidi(m, user) {
    const song = songOf(m);
    if (!song) { AT.toast("That song can't be played"); return; }
    const c = AT.ensureAudio();
    AT.halt('pubmidi');
    clearTimeout(midiTimer);
    const w = AT.toneWave ? AT.toneWave() : 'sine';
    const t0 = c.currentTime + 0.1;
    let n = 0, end = 0;
    song.tracks.forEach((tr) => tr.notes.forEach((note) => {
      if (n++ > 4000) return;
      end = Math.max(end, note.s + note.d);
      AT.tone('pubmidi', w, AT.hzFromMidi(note.m), t0 + note.s, Math.max(0.03, note.d), 0.04 + 0.12 * (note.v / 127), 0.006, Math.min(0.12, note.d));
    }));
    midiUser = user || null;
    midiTimer = setTimeout(() => { midiUser = null; socUpdate(); }, (end + 0.8) * 1000);
    socUpdate();
  }
  // Which song belongs to a user: your own published one, or a friend's card.
  function midiFor(user) {
    if (user === P.username) return pub().midi;
    const f = P.friends.find((x) => x.user === user);
    return f && f.card ? normalizePub(f.card).midi : null;
  }

  // A card as other people see it. Used on the profile page, in a friend's row and in the editor preview.
  function cardHTML(p, who) {
    // A friend's card shows only their own numbers. Your own card (no values passed) reads your stats.
    const valueOf = (id) => (who.values ? (who.values[id] != null ? who.values[id] : '—') : statValue(id));
    const stats = p.stats.filter(Boolean).map((id) => `<div class="cl-stat"><b>${esc(valueOf(id))}</b><span>${esc(PUB_STAT_LABEL[id])}</span></div>`).join('');
    const badges = p.badges.filter(Boolean).map((id) => {
      const b = badgeById(id);
      return `<div class="cl-badge"><b>${esc(b.name)}</b><small>${esc(b.desc)}</small></div>`;
    }).join('');
    const midi = p.midi
      ? `<div class="cl-midi" data-theme="${esc(p.btnTheme || '')}"><span>♫ ${esc(p.midi.name)}</span>${midiUser === who.user
          ? `<button class="btn sm warn" data-act="stopMidi" data-user="${esc(who.user)}">Stop</button>`
          : `<button class="btn sm go" data-act="playMidi" data-user="${esc(who.user)}">Play</button>`}</div>`
      : '';
    const noStats = who.note && !stats ? `<p class="muted cl-note">${esc(who.note)}</p>` : '';
    // Levels start at 2, so a level 1 card shows no level.
    // Friend cards show the level where the join date was; other cards keep the level line (from level 2) and the date.
    // Every card reads the same: the name, then "@user · Level N" under it.
    const lvl = '';
    const meta = ' · Level ' + (who.level || 1);
    // A Discord button (left of Challenge and Remove) opens their Discord profile, where you can add them.
    // Only when they linked Discord and switched "Show my linked Discord" on.
    const dId = p.discord && who.discordLinked && /^\d{5,25}$/.test(String(who.discordId || '')) ? String(who.discordId) : '';
    const discordBtn = dId ? `<a class="fr-ico fr-discord" href="https://discord.com/users/${dId}" target="_blank" rel="noopener"
        aria-label="Open ${esc(who.discordName || 'their')} Discord profile" title="Add ${esc(who.discordName || 'them')} on Discord"><img src="img/discord-96.png" alt=""></a>` : '';
    const actions = discordBtn + (who.actions || '');
    const banner = p.banner ? `<img class="cl-banner" src="${esc(p.banner)}" alt="">` : '';
    return `<div class="card-live${p.frame === 'frame' ? ' framed' : ''}${banner ? ' has-banner' : ''}${actions ? ' has-actions' : ''}" data-theme="${esc(cardThemeOf(p, who.level) || currentTheme())}">
      ${banner}
      <div class="cl-head">
        <div class="pf-avatar cl-av ring-${esc(p.ring)}">${picHTML(who.pfp)}</div>
        <div class="cl-id"><b>${esc(showName(who.name))}</b>${lvl}<small>@${esc(showName(who.user))}${meta}</small></div>
        ${actions ? `<div class="cl-actions" data-theme="${esc(p.btnTheme || '')}">${actions}</div>` : ''}
      </div>
      <div class="cl-body">
        ${midi}
        ${stats ? `<div class="cl-stats">${stats}</div>` : noStats}
        ${badges ? `<div class="cl-badges">${badges}</div>` : ''}
      </div>
    </div>`;
  }
  // Discord: Link button, or the linked name with Unlink. Only for signed-in players.
  function renderDiscordRow() {
    const el = document.querySelector('[data-role="discordRow"]');
    if (!el) return;
    const signedIn = !!(AT.account && AT.account.state && AT.account.state.user);
    if (!signedIn) { el.hidden = true; return; }
    el.hidden = false;
    el.innerHTML = P.discordLinked
      ? `<b>Discord</b><span>Linked as <b>${esc(P.discordName || 'Discord')}</b>. Friends see it on the card if it is switched on in Social.</span>
         <button class="btn sm" data-act="unlinkDiscord">Unlink</button>`
      : `<b>Discord</b><span>Link Discord for the Discord Linked badge and ${BAL.DISCORD_BROTS} Brots (once). MEH only sees the Discord name, never messages or servers.</span>
         <button class="btn sm go" data-act="linkDiscord">Link Discord</button>`;
  }
  AT.setDiscord = (d) => {
    const was = P.discordLinked + '|' + P.discordName + '|' + P.discordId;
    P.discordLinked = !!d;
    P.discordName = d ? String(d.name || '') : '';
    P.discordId = d && /^\d{5,25}$/.test(String(d.id || '')) ? String(d.id) : '';
    if (was !== P.discordLinked + '|' + P.discordName + '|' + P.discordId) { save(); if (AT.checkCelebrations) AT.checkCelebrations(); if (AT.renderChip) AT.renderChip(); }
    renderDiscordRow();
  };
  async function unlinkDiscord() {
    try {
      const r = await fetch('/api/discord/unlink', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}', credentials: 'same-origin' });
      if (!r.ok) throw new Error();
      AT.setDiscord(null);
      AT.toast('Discord unlinked.');
    } catch (e) { AT.toast('Could not unlink. Try again.'); }
  }

  const ownWho = () => ({ name: P.display, user: P.username, pfp: P.avatarUrl, level: level(), discordLinked: P.discordLinked, discordName: P.discordName, discordId: P.discordId });

  /* ---------- Profile room ---------- */
  let pRoot = null;     // the Profile room element
  let shopRoot = null;  // the Shop room element
  let pubRoot = null;   // the Public profile bubble
  let frRoot = null;    // the Friends bubble
  let guRoot = null;    // the Guilds bubble
  let editing = false;  // the public profile editor is open
  let trackOpen = false;
  let draft = null;
  let drag = null;
  let ghost = null;
  const openCards = new Set();   // friends whose card is open in the Friends bubble
  const pq = (sel) => (pRoot ? pRoot.querySelector(sel) : null);
  const sq = (sel) => {
    for (const r of [pubRoot, frRoot, guRoot]) {
      const n = r ? r.querySelector(sel) : null;
      if (n) return n;
    }
    return null;
  };

  function allStatsHTML() {
    const held = BADGES.filter(hasBadge);
    const badges = held.length
      ? '<div class="pf-tiles3">' + held.map((b) => `<div class="pf-tile"><b>${esc(b.name)}</b><small>${esc(b.desc)}</small></div>`).join('') + '</div>'
      : '<p class="muted">No badges yet.</p>';
    return '<p class="pf-tile-label">Stats</p><div class="pf-tiles4">' + PUB_STATS.map(([id, label]) =>
      `<div class="pf-tile"><b>${esc(statValue(id))}</b><small>${esc(label)}</small></div>`).join('') + '</div>' +
      '<p class="pf-tile-label">Badges</p>' + badges +
      '<p class="muted">Badges you have not earned, and how to get them, are in the Index.</p>';
  }

  function profileUpdate() {
    renderChip();
    if (!pRoot) return;
    const av = pq('[data-role="avatar"]');
    if (av) av.innerHTML = picHTML(P.avatarUrl);
    const set = (role, text) => { const el = pq('[data-role="' + role + '"]'); if (el) el.textContent = text; };
    set('display', P.display);
    set('user', '@' + P.username);
    set('joined', 'Member since ' + monthYear(joined()));
    const lvlName = pq('[data-role="lvlName"]');
    if (lvlName) lvlName.textContent = 'Level ' + level();
    const lvl = pq('[data-role="lvlText"]');
    if (lvl) lvl.textContent = level() >= MAX_LEVEL ? 'Max level' : xpInLevel() + ' / ' + levelNeed() + ' XP to level ' + (level() + 1);
    const bar = pq('[data-role="lvlBar"]');
    if (bar) bar.style.width = (100 * xpInLevel() / levelNeed()) + '%';
    const pts = pq('[data-role="points"]');
    if (pts) pts.innerHTML = `${symStat(balance(), 'brots')}
      ${symStat(earned(), 'xp')}`;
    const all = pq('[data-role="allStats"]');
    if (all) all.innerHTML = allStatsHTML();
    const more = pq('[data-act="more"]');
    if (more) more.setAttribute('aria-expanded', String(trackOpen));
    const track = pq('[data-role="track"]');
    if (track) { track.hidden = !trackOpen; if (trackOpen) track.innerHTML = trackHTML(); }
    const live = pq('[data-role="live"]');
    if (live) {
      // Your one profile card: what others see, with the edit button on it. Before you publish, it is a preview only you see.
      const edit = '<button class="btn sm go cl-edit" data-act="editPublic" aria-label="Edit profile">Edit</button>';
      live.innerHTML = cardHTML(pub(), Object.assign(ownWho(), { discordLinked: false, actions: edit }))
        + (P.published ? '' : '<p class="muted pf-unpub">Only you see this until you publish it.</p>');
    }
  }

  function trackHTML() {
    const top = topLevel();
    const next = BAL.LEVEL_REWARDS.find((r) => r.level > top);
    return BAL.LEVEL_REWARDS.map((r) => {
      const state = top >= r.level ? 'done' : (next && next.level === r.level ? 'next' : 'locked');
      return `<div class="skill-node ${state}"><b>Level ${r.level}</b><span>${esc(r.text)}</span></div>`;
    }).join('');
  }

  AT.define({
    id: 'profile',
    title: 'Profile',
    wide: true,
    mount(el) {
      load();
      pRoot = el;
      el.innerHTML = `
        <div class="pf">
          <div class="pf-account" data-role="account"></div>
          <div class="pf-signed-only">
          <div class="pf-live" data-role="live"></div>
          <div class="pf-level">
            <div class="pf-lvl-head">
              <b class="pf-lvl-name" data-role="lvlName"></b>
              <span class="pf-lvl-text" data-role="lvlText"></span>
              <button class="btn sm" data-act="more" aria-expanded="false" aria-controls="skillTrack">More</button>
            </div>
            <div class="pf-bar"><i data-role="lvlBar"></i></div>
            <div class="pf-stats shop-stats pf-points" data-role="points"></div>
          </div>
          <div class="skill-track" id="skillTrack" data-role="track" hidden></div>
          <details class="bubble" open>
            <summary class="icon-sum" aria-label="Stats and badges" title="Stats and badges"><span class="ico ico-stats" aria-hidden="true"></span></summary>
            <div class="bubble-body" data-role="allStats"></div>
          </details>
          <div class="pf-refer">
            <b>Refer a friend</b>
            <span>When a friend makes an account, they enter this @username. Both of you get ${BAL.REFERRAL_BROTS} Brots and ${BAL.REFERRAL_XP} XP, plus a referral point in stats every time it works.</span>
            <div class="pf-refer-row"><button class="btn sm go" data-act="copyRef">Copy my referral link</button></div>
          </div>
          <div class="pf-school pf-discord" data-role="discordRow"></div>
          <div class="pf-school">
            <b>School email</b>
            <span>Verify one to unlock the Frutiger pack and get ${BAL.FRUTIGER_PACK_BROTS} Brots. It is kept separate from the account email.</span>
            <button class="btn sm" data-act="schoolSoon">Verify school email</button>
          </div>
          </div>
          <div class="pf-account-tools" data-role="accountTools"></div>
          ${AT.socialRowHTML ? AT.socialRowHTML() : ''}
        </div>`;
      if (AT.renderAccount) AT.renderAccount(el.querySelector('[data-role="account"]'));
      el.addEventListener('click', (e) => {
        const b = e.target.closest('[data-act]');
        if (!b) return;
        if (b.dataset.act === 'more') { trackOpen = !trackOpen; profileUpdate(); }
        else if (b.dataset.act === 'copyRef') copyRefLink();
        else if (b.dataset.act === 'accountSoon') AT.toast('Accounts are not built yet. Everything stays on this device for now.');
        else if (b.dataset.act === 'linkDiscord') location.href = '/api/discord/start';
        else if (b.dataset.act === 'unlinkDiscord') unlinkDiscord();
        else if (b.dataset.act === 'schoolSoon') AT.toast('School email checks need the server.');
        else if (b.dataset.act === 'editPublic') { if (AT.editPublicProfile) AT.editPublicProfile(); }
        else if (b.dataset.act === 'playMidi') playMidi(midiFor(b.dataset.user), b.dataset.user);
        else if (b.dataset.act === 'stopMidi') stopMidi();
      });
      renderDiscordRow();
      profileUpdate();
    },
    update: profileUpdate,
    serialize() { return {}; },
    restore() {},
    reset() {}
  });

  /* ---------- Social rooms: public profile, friends and guilds ---------- */


  function startDraft() { draft = pub(); }
  const placedAt = (kind, id) => draft[kind].indexOf(id);

  // Places a copy of a stat or badge in a slot. An item sits in one slot only, so moving it clears its old slot.
  function placeAt(kind, id, index) {
    const b = kind === 'badges' ? badgeById(id) : null;
    if (b && !hasBadge(b)) { AT.toast('Earn that badge first'); return; }
    draft[kind] = draft[kind].map((x, i) => (x === id && i !== index ? null : x));
    draft[kind][index] = id;
  }
  // A tap on a tray tile fills the next empty slot. A tap on a placed one takes it out.
  function quickAdd(kind, id) {
    const at = placedAt(kind, id);
    if (at >= 0) { draft[kind][at] = null; return; }
    const i = draft[kind].slice(0, slotN()).indexOf(null);
    if (i < 0) { AT.toast('All ' + slotN() + ' slots are full. Remove one first.'); return; }
    placeAt(kind, id, i);
  }

  function editorHTML() {
    return `<section class="pe" data-role="editor">
      <div class="pe-bar">
        <span class="pe-state" data-role="peState"></span>
        <div class="pe-btns">
          <button class="btn go" data-act="publish">Publish</button>
          <button class="btn" data-act="discard">Discard changes</button>
          <button class="btn" data-act="closeEditor">Close</button>
        </div>
      </div>
      <div class="pe-top"><div class="pe-name">
        <label class="field">Nickname <input data-role="inDisplay" maxlength="64" placeholder="Up to 20 characters"></label>
        <label class="field">@username <input data-role="inUser" maxlength="20" placeholder="letters, numbers or _"></label>
        <button class="btn sm" data-act="saveProfile">Save name</button>
        <p class="muted" data-role="userHint"></p>
      </div>
      <p class="muted pe-how">Tap or drag a tile onto a slot. Tap it again to remove. ${slotN()} stats, ${slotN()} badges.</p></div>
      <div class="pe-stage" data-role="stage"></div>
      <div class="pe-tray">
        <h5>Stats</h5>
        <div class="pe-tiles" data-tray="stats" data-role="trayStats"></div>
        <h5>Badges</h5>
        <div class="pe-tiles" data-tray="badges" data-role="trayBadges"></div>
        <h5>Profile MIDI</h5>
        <div class="pe-midi" data-role="midiBox"></div>
        <p class="muted" data-role="midiHint"></p>
        <h5>Picture ring</h5>
        <div class="pe-rings" data-role="rings"></div>
        <h5>Profile theme</h5>
        <select class="sel" data-role="draftTheme" aria-label="Profile theme"></select>
        <p class="muted" data-role="themeHint"></p>
        <h5>Banner</h5>
        <div class="pe-midi" data-role="bannerBox"></div>
        <p class="muted" data-role="bannerHint"></p>
        <h5>Card buttons</h5>
        <select class="sel" data-role="btnTheme" aria-label="Card button theme"></select>
        <p class="muted" data-role="btnHint"></p>
        <h5>Card frame</h5>
        <label class="pf-check"><input type="checkbox" data-role="draftFrame"> Frame around my card</label>
        <p class="muted" data-role="frameHint"></p>
        <h5>Discord</h5>
        <label class="pf-check"><input type="checkbox" data-role="draftDiscord"> Show my linked Discord</label>
        <p class="muted" data-role="discordHint"></p>
      </div>
      <input type="file" accept="image/*" data-role="file" hidden>
      <input type="file" accept=".mid,.midi,audio/midi" data-role="midiFile" hidden>
      <input type="file" accept="image/*" data-role="bannerFile" hidden>
    </section>`;
  }

  function tileHTML(kind, id, src, index) {
    if (kind === 'stats') {
      const used = src === 'tray' && placedAt('stats', id) >= 0;
      return `<div class="pe-tile${used ? ' used' : ''}" data-kind="stats" data-id="${id}" data-src="${src}"${index != null ? ` data-index="${index}"` : ''}><b>${esc(statValue(id))}</b><small>${esc(PUB_STAT_LABEL[id])}</small></div>`;
    }
    const b = badgeById(id);
    const locked = !hasBadge(b);
    const used = src === 'tray' && placedAt('badges', id) >= 0;
    const cls = ['pe-tile', locked ? 'locked' : '', used ? 'used' : ''].filter(Boolean).join(' ');
    return `<div class="${cls}" data-kind="badges" data-id="${id}" data-src="${src}"${index != null ? ` data-index="${index}"` : ''}><b>${esc(b.name)}</b><small>${esc(b.desc)}</small></div>`;
  }

  // Draws the editor from the draft: the card, the trays, MIDI, rings, theme and Discord.
  function renderEditor() {
    const stage = sq('[data-role="stage"]');
    if (!stage || !draft) return;
    const slot = (kind, i) => {
      const id = draft[kind][i];
      return `<div class="pe-slot${id ? ' filled' : ''}" data-slot data-kind="${kind}" data-index="${i}">${id ? tileHTML(kind, id, 'slot', i) : '<span class="pe-drop">Drop here</span>'}</div>`;
    };
    stage.setAttribute('data-theme', draft.theme || currentTheme());
    stage.innerHTML = `
      <div class="pe-stage-top">
        <div class="pf-avwrap">
          <div class="pf-avatar pe-av ring-${esc(draft.ring)}">${picHTML(P.avatarUrl)}</div>
          <button class="pf-pencil" type="button" data-act="pic" aria-label="Change picture" title="Change picture">
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 20h4L19 9l-4-4L4 16z" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/><path d="M13.5 6.5l4 4" stroke="currentColor" stroke-width="1.8"/></svg>
          </button>
        </div>
        <div class="pe-stage-id"><b>${esc(showName(P.display))}</b><small>@${esc(showName(P.username))} · Level ${level()}</small></div>
      </div>
      <p class="pe-label">Stats</p>
      <div class="pe-slots">${Array.from({ length: slotN() }, (_, i) => slot('stats', i)).join('')}</div>
      <p class="pe-label">Badges</p>
      <div class="pe-slots">${Array.from({ length: slotN() }, (_, i) => slot('badges', i)).join('')}</div>`;
    sq('[data-role="trayStats"]').innerHTML = PUB_STATS.map(([id]) => tileHTML('stats', id, 'tray')).join('');
    sq('[data-role="trayBadges"]').innerHTML = BADGES.filter(hasBadge).map((b) => tileHTML('badges', b.id, 'tray')).join('') ||
      '<p class="muted">Earn a badge to put it on the card. The Index shows how.</p>';
    // MIDI: its own slot, unlocked at level 10. It shows above the stats and badges on the public card.
    const midiOk = rewardOpen('midi');
    const mb = sq('[data-role="midiBox"]');
    if (mb) {
      mb.innerHTML = draft.midi
        ? `<span>♫ ${esc(draft.midi.name)}</span><button class="btn sm" data-act="midiPick"${midiOk ? '' : ' disabled'}>Replace</button><button class="btn sm" data-act="midiRemove">Remove</button>`
        : `<button class="btn sm" data-act="midiPick"${midiOk ? '' : ' disabled'}>Upload MIDI</button>`;
    }
    sq('[data-role="midiHint"]').textContent = midiOk
      ? 'Plays once when someone opens the card. Files up to 300 KB.'
      : 'Unlocks at level ' + MIDI_LEVEL + '. You are level ' + level() + '.';
    sq('[data-role="rings"]').innerHTML = RINGS.map((r) => {
      const ok = ringOk(r.id);
      return `<button type="button" class="pe-ring${draft.ring === r.id ? ' on' : ''}" data-ring="${r.id}"${ok ? '' : ' disabled'}><span class="pe-swatch ring-${r.id}"></span>${esc(r.name)}${ok ? '' : `<small>${esc(r.need)}</small>`}</button>`;
    }).join('');
    const sel = sq('[data-role="draftTheme"]');
    sel.innerHTML = themeOptionsHTML();
    sel.value = draft.theme;
    // Profile themes are picked from level 10. Until then the card shows None: each viewer sees it in their own theme.
    const themeOpen = previewOn() || level() >= THEME_LEVEL;
    sel.disabled = !themeOpen;
    if (!themeOpen) { sel.value = ''; draft.theme = ''; }
    sq('[data-role="themeHint"]').textContent = !themeOpen
      ? 'Profile themes unlock at level ' + THEME_LEVEL + '. You are level ' + level() + '. Until then the card shows None: everyone sees it in their own theme.'
      : 'Any theme you own can sit on the card. None means everyone sees it in their own theme.';
    const bannerOk = rewardOpen('banner');
    const bb = sq('[data-role="bannerBox"]');
    if (bb) {
      bb.innerHTML = draft.banner
        ? `<img class="pe-banner-prev" src="${esc(draft.banner)}" alt=""><button class="btn sm" data-act="bannerPick"${bannerOk ? '' : ' disabled'}>Replace</button><button class="btn sm" data-act="bannerRemove"${bannerOk ? '' : ' disabled'}>Remove</button>`
        : `<button class="btn sm" data-act="bannerPick"${bannerOk ? '' : ' disabled'}>Upload banner</button>`;
    }
    sq('[data-role="bannerHint"]').textContent = bannerOk
      ? 'A wide picture across the top of the card.'
      : 'Unlocks at level ' + BAL.UNLOCK.BANNER + '. You are level ' + level() + '.';
    const bsel = sq('[data-role="btnTheme"]');
    bsel.innerHTML = themeOptionsHTML();
    bsel.value = draft.btnTheme || '';
    bsel.disabled = !bannerOk;
    sq('[data-role="btnHint"]').textContent = bannerOk
      ? 'The theme for the buttons on the card. None means they follow the theme of whoever is looking.'
      : 'Unlocks at level ' + BAL.UNLOCK.BANNER + '.';
    const frameOk = rewardOpen('frame');
    const dfr = sq('[data-role="draftFrame"]');
    if (dfr) { dfr.checked = draft.frame === 'frame'; dfr.disabled = !frameOk; }
    sq('[data-role="frameHint"]').textContent = frameOk
      ? 'A frame around the whole card.'
      : 'Unlocks at level ' + BAL.UNLOCK.FRAME + '. You are level ' + level() + '.';
    const dc = sq('[data-role="draftDiscord"]');
    dc.checked = !!draft.discord;
    dc.disabled = !P.discordLinked;
    sq('[data-role="discordHint"]').textContent = P.discordLinked ? '' : 'Link Discord in Profile first.';
    const changed = JSON.stringify(draft) !== JSON.stringify(pub());
    const st = sq('[data-role="peState"]');
    st.textContent = changed ? 'Unpublished changes' : (P.published ? '' : 'Not published yet');
    st.classList.toggle('dirty', changed);
    const fillName = (role, value) => { const el = sq('[data-role="' + role + '"]'); if (el && document.activeElement !== el) el.value = value; };
    fillName('inDisplay', P.display);
    fillName('inUser', P.username);
    const hint = sq('[data-role="userHint"]');
    if (hint) {
      const next = P.userSet && Date.now() - P.userChanged < 14 * DAY ? new Date(P.userChanged + 14 * DAY).toLocaleDateString() : '';
      hint.textContent = next ? 'Username can change again on ' + next + '.' : 'Usernames can change once every 2 weeks.';
    }
  }

  function themeOptionsHTML(noneLabel = 'None') {
    const own = Array.from(document.querySelectorAll('#themeSel option'));
    return `<option value="">${esc(noneLabel)}</option>` +
      own.map((o) => `<option value="${esc(o.value)}">${esc(o.textContent)}</option>`).join('');
  }

  // Finds the slot or the tray under the pointer while dragging.
  function overTarget(x, y) {
    const hit = document.elementFromPoint(x, y);
    if (!hit) return null;
    const slot = hit.closest('[data-slot]');
    if (slot) return { node: slot, slot: { kind: slot.dataset.kind, index: Number(slot.dataset.index) } };
    const tray = hit.closest('[data-tray]');
    if (tray) return { node: tray, tray: tray.dataset.tray };
    return null;
  }
  function clearOver() {
    document.querySelectorAll('.is-over').forEach((n) => n.classList.remove('is-over'));
  }

  // One set of window listeners for dragging, so mounting the page again never doubles them.
  let windowBound = false;
  function bindWindow() {
    if (windowBound) return;
    windowBound = true;
    window.addEventListener('pointermove', (e) => {
      if (!drag) return;
      if (!drag.moved && Math.hypot(e.clientX - drag.x, e.clientY - drag.y) > 6) {
        drag.moved = true;
        ghost = document.createElement('div');
        ghost.className = 'pe-ghost';
        ghost.textContent = drag.label;
        document.body.appendChild(ghost);
      }
      if (!drag.moved) return;
      ghost.style.left = e.clientX + 'px';
      ghost.style.top = e.clientY + 'px';
      clearOver();
      const over = overTarget(e.clientX, e.clientY);
      if (over) over.node.classList.add('is-over');
    });
    const end = (e) => {
      if (!drag) return;
      const d = drag;
      drag = null;
      if (ghost) { ghost.remove(); ghost = null; }
      clearOver();
      if (!draft) return;
      if (!d.moved) {
        if (d.src === 'tray') quickAdd(d.kind, d.id);
        else draft[d.kind][d.index] = null;
      } else {
        const over = overTarget(e.clientX, e.clientY);
        if (over && over.slot && over.slot.kind === d.kind) {
          if (d.src === 'slot') draft[d.kind][d.index] = null;
          placeAt(d.kind, d.id, over.slot.index);
        } else if (d.src === 'slot') {
          draft[d.kind][d.index] = null;   // dropped anywhere that is not a slot: it comes off the card
        }
      }
      socUpdate();
    };
    window.addEventListener('pointerup', end);
    window.addEventListener('pointercancel', end);
  }

  // Opens the public profile editor (from Social, or from the card in the Profile tab).
  function openPublicEditor() {
    editing = true;
    draft = pub();
    socUpdate();
    const ed = sq('[data-role="editor"]');
    if (ed) ed.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }
  AT.editPublicProfile = () => {
    if (AT.openRoom) AT.openRoom('social');
    requestAnimationFrame(openPublicEditor);
  };

  // What the Public profile bubble shows: the card, or the editor while you are editing it.
  function publicBodyHTML() {
    const p = pub();
    return `<div class="pb-top">
        ${P.published ? '<span></span>' : '<span class="pe-state">Not published yet</span>'}
        <button class="btn go" data-act="editPublic">Edit Public Profile</button>
      </div>
      ${P.published ? cardHTML(p, ownWho()) : '<p class="muted">Nothing is published yet. Press Edit Public Profile to build the card.</p>'}`;
  }

  function friendRowHTML(f) {
    const status = f.incoming ? 'Wants to be friends' : f.pending ? 'Request pending' : '';
    const avatar = f.pfp ? `<img src="${esc(f.pfp)}" alt="">` : esc(Array.from(showName(f.name))[0] || '?').toUpperCase();
    const nm = esc(showName(f.name));      // as shown (masked by the filter when it is on)
    const u = esc(f.user);                 // the real @username, for the buttons
    const uShown = esc(showName(f.user));
    const removeBtn = `<button class="fr-ico fr-remove" type="button" data-act="unfriend" data-user="${u}" data-name="${nm}" aria-label="Remove ${nm} as a friend" title="Remove friend"><span class="ico ico-remove" aria-hidden="true"></span></button>`;
    if (f.pending) {
      // Requests that are not accepted show no profile. Incoming requests can be accepted here.
      const accept = f.incoming ? `<button class="btn sm go" data-act="accept" data-user="${u}">Accept</button>` : '';
      return `<div class="pf-friend-wrap"><div class="pf-friend">
        <div class="fr-id"><i>${avatar}</i><span class="fr-name"><b>${nm}</b><small>@${uShown}${status ? ' · ' + status : ''}</small></span></div>
        <div class="fr-actions">${accept}${removeBtn}</div>
      </div></div>`;
    }
    // What a 1v1 with this friend is doing right now (from the server, see sec-match.js). Otherwise, the challenge button.
    const st = AT.challengeFor ? AT.challengeFor(f.user) : null;
    const challengeBtn = !st
      ? `<button class="fr-ico fr-challenge" type="button" data-act="challenge" data-user="${u}" aria-label="Challenge ${nm}" title="Challenge ${nm}"><span class="ico ico-challenge" aria-hidden="true"></span></button>`
      : st.kind === 'answer' ? `<button class="btn sm go" type="button" data-act="answerChallenge" data-id="${st.id}">Answer</button>`
      : st.kind === 'play' ? `<button class="btn sm go" type="button" data-act="playChallenge" data-id="${st.id}">Play turn</button>`
      : st.kind === 'sent' ? `<span class="fr-sent">${esc(st.text)}</span><button class="btn sm" type="button" data-act="cancelChallenge" data-id="${st.id}">Cancel</button>`
      : `<span class="fr-sent">${esc(st.text)}</span>`;
    const cardData = normalizePub(f.card || null);
    // The friend's card theme, from level 10 and once picked; otherwise the viewer's own theme (never the friend's app theme).
    const card = cardHTML(cardData, {
      name: f.name, user: f.user, pfp: f.pfp, level: f.level || 1, discordLinked: !!f.discord, discordName: (f.discord && f.discord.name) || '', discordId: (f.discord && f.discord.id) || '',
      values: f.values || {}, friend: true, note: f.card ? '' : 'No published stats yet.',
      actions: challengeBtn + removeBtn,
    });
    const record = `<p class="fr-sent">1v1 record: ${f.wins || 0} won, ${f.losses || 0} lost</p>`;
    return `<div class="pf-friend-wrap">${record}<div class="fr-card">${card}</div></div>`;
  }

  function publicHTML() {
    return `<div class="pf"><div data-role="publicBody"></div></div>`;
  }
  function friendsHTML() {
    return `<div class="pf">
      <form class="pf-add" data-role="addForm">
        <input data-role="addUser" placeholder="@username" aria-label="Friend's @username" maxlength="21">
        <button class="btn sm go" type="submit">Send request</button>
      </form>
      <p class="muted">Tap a name to see their card.</p>
      <div class="pf-friends" data-role="friends"></div>
    </div>`;
  }
  // When signed in, the friend list comes from the server: accepted friends, plus requests in either direction.
  function refreshServerFriends() {
    if (!AT.friends || !AT.friends.signedIn()) return;
    AT.friends.list().then((r) => {
      if (!r.ok || !r.data.friends) return;
      P.friends = r.data.friends.map((f) => ({
        name: f.display || f.username, user: f.username, online: !!f.online,
        pending: f.status !== 'accepted', incoming: f.status === 'incoming', wins: f.wins || 0, losses: f.losses || 0, pfp: f.pfp || null, card: f.card || null, level: f.level || 1, values: f.values || {}, joined: f.joined || '', theme: f.theme || '', discord: f.discord && typeof f.discord === 'object' ? f.discord : null
      }));
      save();
      socUpdate();
    });
  }
  // Copies your referral link. Friends can also type your @username when they make an account.
  function copyRefLink() {
    const u = P.username;
    if (!u) { AT.toast('Pick a username first, then copy the link.'); return; }
    const text = 'https://myearhertz.com/?ref=' + u;
    const done = () => AT.toast('Referral link copied. Friends can also enter @' + u + ' when they make an account.');
    if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(text).then(done, () => AT.toast(text));
    else AT.toast(text);
  }
  function guildsHTML() {
    return `<div class="pf">
      <p class="muted">Guilds are invite only. Each guild has a unique tag, but names can repeat.</p>
      <div class="guild-make">
        <button class="btn go" data-act="makeGuild">Make a guild</button>
        <span class="muted">Unlocks at level ${GUILD_LEVEL} for a fee. A school email makes guilds free. A guild unlocks ranked play.</span>
      </div>
      <p class="muted">You are not in a guild yet.</p>
    </div>`;
  }

  // Draws whichever Social bubbles are on screen.
  function socUpdate() {
    const body = sq('[data-role="publicBody"]');
    if (body) {
      if (editing) {
        if (!body.querySelector('[data-role="editor"]')) {
          if (!draft) startDraft();
          body.innerHTML = editorHTML();
        }
        renderEditor();
      } else {
        body.innerHTML = publicBodyHTML();
      }
    }
    const list = sq('[data-role="friends"]');
    if (list) list.innerHTML = P.friends.length ? P.friends.map(friendRowHTML).join('') : '<p class="muted">No friends yet. Send a request above.</p>';
    profileUpdate();
  }

  // Challenge: pick the game, mode, length and sound. The settings come from your own Ear training or Auditation settings,
  // and the server checks them (see functions/api/challenge.js). Your friend sees nothing until the match runs.
  // The challenge form: every setting of the run, starting from your own training settings.
  // Meow is not offered (the server plays Wave for it), so the sounds are Piano and Wave.
  const AUD_REFS = [['note', 'Note first'], ['tonic', 'C, then the note'], ['none', 'No reference']];
  const AUD_COUNTS = [[3, '3 s'], [2, '2 s'], [1, '1 s']];
  function openChallenge(user) {
    const f = P.friends.find((x) => x.user === user);
    if (!f) return;
    const C = AT.earMatch.choices();
    const own = (cat) => AT.earMatch.setup(cat);
    const base = own('intervals');
    const aud0 = AT.audMatch.setup();
    const st = {
      game: 'intervals', len: 30, instr: 'piano', mode: 'live',
      just: !!base.just, melodic: base.melodic !== false, arp: !!base.arp, gap: base.gap, next: base.next, inv: base.inv === true, invs: Array.isArray(base.invs) && base.invs.length ? base.invs.slice() : [0],
      pools: {
        intervals: new Set(own('intervals').pool || []),
        chords: new Set(own('chords').pool || []),
        scales: new Set(own('scales').pool || [])
      },
      octaves: new Set(own('pitch').octaves || [4]),
      tuneOctaves: new Set(own('tuning').octaves || [3, 4, 5]),
      cents: own('tuning').cents || 20,
      root: own('intervals').root != null ? own('intervals').root : null,   // lock root: null is random
      ref: aud0.ref, count: aud0.count,
      pin: false, pinWide: false, pinNames: false, degs: Array.isArray(own('chords').degs) && own('chords').degs.length >= 2 ? own('chords').degs.slice() : [0, 3, 4]
    };
    const pinOk = (g) => g === 'intervals' || g === 'chords';
    const seg = (key, items, cur) => `<div class="seg ch-seg">${items.map(([v, l]) => `<button type="button" class="${String(v) === String(cur) ? 'on' : ''}" data-k="${key}" data-v="${v}">${esc(l)}</button>`).join('')}</div>`;
    const row = (label, inner, hint) => `<div class="ch-row"><span class="ch-label">${label}</span>${inner}${hint ? `<small class="muted">${hint}</small>` : ''}</div>`;
    const cfgNow = () => {
      if (st.game === 'aud') return { game: 'aud', ref: st.ref, count: st.count, instr: st.instr };
      const cat = st.game;
      const c = { game: 'ear', cat, mode: 'speed', len: st.len, instr: st.instr, just: cat !== 'pitch' && st.just, melodic: st.melodic, arp: st.arp, gap: st.gap, next: st.next, seed: 0 };
      if (cat === 'pitch') c.octaves = AT.sonu.canonPool('pitch', Array.from(st.octaves)) || [];
      else if (cat === 'tuning') { c.octaves = AT.sonu.canonPool('tuning', Array.from(st.tuneOctaves)) || []; c.cents = st.cents; c.just = false; }
      else c.pool = AT.sonu.canonPool(cat, Array.from(st.pools[cat])) || [];
      if (st.root != null && cat !== 'pitch') c.root = st.root;   // lock root
      if (st.inv && (cat === 'intervals' || cat === 'scales')) c.inv = true;   // played downward
      if (cat === 'chords' && st.invs && !(st.invs.length === 1 && st.invs[0] === 0)) c.invs = st.invs.slice();   // inversion pool
      // Pinpoint: tap the second note (intervals) or the chord's root by scale degree (chords).
      if (st.pin && pinOk(cat)) {
        c.pin = true;
        if (cat === 'chords') {
          c.degs = st.degs.slice().sort((a, b) => a - b); delete c.invs;
          if (st.pinWide) c.pinWide = true; else if (st.pinNames) c.pinNames = true;
        }
      }
      return c;
    };
    const problem = (c) => {
      if (c.game === 'aud') return '';
      if (c.cat === 'pitch' || c.cat === 'tuning') return c.octaves.length ? '' : 'Pick at least one octave.';
      if (c.pin && c.cat === 'chords') return c.degs.length >= 2 ? '' : 'Pick at least two degrees.';
      if (c.pin) { const err = AT.sonu.checkConfig(c); if (err) return 'Pick intervals that land on at least two different notes.'; }
      return c.pool.length >= 2 ? '' : 'Pick at least two.';
    };
    const back = document.createElement('div');
    back.className = 'ch-backdrop';
    back.innerHTML = `<form class="ch-box" role="dialog" aria-modal="true" aria-labelledby="chTitle">
      <h3 id="chTitle">Challenge ${esc(showName(f.name))}</h3>
      <div class="ch-body" data-role="body"></div>
      <p class="fr-sent" data-role="err" hidden></p>
      <div class="ch-btns"><button class="btn" type="button" data-ch="cancel">Cancel</button><button class="btn go" type="submit">Send challenge</button></div>
    </form>`;
    document.body.appendChild(back);
    const form = back.querySelector('form');
    const body = form.querySelector('[data-role="body"]');
    const err = form.querySelector('[data-role="err"]');
    const sendBtn = form.querySelector('[type="submit"]');
    const draw = () => {
      const g = st.game, aud = g === 'aud';
      const games = C.cats.concat([['aud', 'Auditation']]);
      let html = row('Game', seg('game', games, g));
      if (aud) {
        html += row('Reference', seg('ref', AUD_REFS, st.ref));
        html += row('Countdown', seg('count', AUD_COUNTS, st.count), '10 rounds. Sing or play the note when the countdown ends.');
      } else {
        if (pinOk(g)) html += row('Play', seg('pin', [[0, 'Label'], [1, 'Pinpoint']], st.pin ? 1 : 0),
          st.pin ? (g === 'chords' ? 'Hear the key, then a chord. Tap its root. Pinpoint is 1.2× harder.' : 'Told the first note, tap the second. Pinpoint is 1.2× harder.') : '');
        const chordPin = st.pin && g === 'chords';
        if (chordPin) html += row('Answers', seg('pinWide', [[0, 'Chords in the key'], [1, 'All 12 roots']], st.pinWide ? 1 : 0), st.pinWide ? 'Tap the chord\'s root among all twelve notes. Very hard.' : '');
        if (chordPin && !st.pinWide) html += row('Show as', seg('pinNames', [[0, 'Numerals'], [1, 'Chord names']], st.pinNames ? 1 : 0), st.pinNames ? 'Chord names in the key, like D, Em, F♯m. Counts 1.1× harder.' : '');
        if (chordPin) html += row('Degrees', `<div class="chips">${AT.sonu.lists.DEG_NAME.map((n, i) => `<button type="button" class="chip${st.degs.includes(i) ? ' on' : ''}" data-k="deg" data-v="${i}">${esc(n)}</button>`).join('')}</div>`);
        html += row('Length', seg('len', C.lengths.map((v) => [v, v + ' s']), st.len));
        const items = C.items[g];
        const on = g === 'pitch' ? st.octaves : g === 'tuning' ? st.tuneOctaves : st.pools[g];
        if (g === 'tuning') html += row('Cents', seg('cents', C.cents, st.cents), 'How far off a flat or sharp note is. Fewer is harder.');
        const chips = items.map((it) => `<button type="button" class="chip${on.has(it.id) ? ' on' : ''}${it.ext ? ' ext' : ''}" data-k="pool" data-v="${esc(String(it.id))}"${it.title ? ` title="${esc(it.title)}"` : ''}>${esc(it.label)}</button>`).join('');
        const quick = g === 'pitch' || g === 'tuning' ? '' : `<div class="ch-quick"><button type="button" class="chip" data-k="all">All</button>${g === 'intervals' ? '<button type="button" class="chip" data-k="basic">Up to the octave</button>' : ''}<button type="button" class="chip" data-k="none">None</button></div>`;
        if (!chordPin) html += row(g === 'pitch' || g === 'tuning' ? 'Octaves' : 'Pool', `<div class="chips ch-pool">${chips}</div>${quick}`);
        if (g === 'intervals') html += row('Notes', seg('melodic', [[1, 'One after another'], [0, 'Together']], st.melodic ? 1 : 0));
        if (g === 'chords') html += row('Chords', seg('arp', [[0, 'Together'], [1, 'Arpeggiated']], st.arp ? 1 : 0));
        if (g === 'intervals' || g === 'scales') html += row('Inverted', seg('inv', [[0, 'Off'], [1, 'On']], st.inv ? 1 : 0),
          st.inv ? 'Played downward. Harder, so it raises the difficulty.' : '');
        if (g === 'chords' && !chordPin) html += row('Inversions', `<div class="chips">${['Root', '1st', '2nd', '3rd'].map((n, i) => `<button type="button" class="chip${st.invs.includes(i) ? ' on' : ''}" data-k="invs" data-v="${i}">${n}</button>`).join('')}</div>`,
          'Each question uses one of these. More, and more of a mix, raises the difficulty.');
        if ((g === 'intervals' && st.melodic) || (g === 'chords' && st.arp) || g === 'scales' || g === 'tuning') html += row('Gap between notes', seg('gap', C.gaps, st.gap));
        if (g !== 'pitch' && g !== 'tuning') html += row('Tuning', seg('just', [[0, 'Equal'], [1, 'Just']], st.just ? 1 : 0));
        html += row('Next question', seg('next', C.nexts, st.next));
        if (g !== 'pitch') {
          html += row('Root', seg('rootMode', [['random', 'Random'], ['locked', 'Locked']], st.root == null ? 'random' : 'locked'),
            st.root == null ? '' : 'Every question uses the same root. This halves the difficulty.');
          if (st.root != null) html += `<div class="ch-row">${seg('root', C.notes.map((n, i) => [i, n]), st.root)}</div>`;
        }
      }
      html += row('Sound', seg('instr', [['piano', 'Piano'], ['wave', 'Wave']], st.instr));
      html += row('Mode', seg('mode', [['live', 'Live'], ['turn', 'Turn by turn']], st.mode),
        st.mode === 'live' ? 'You both start together after a 10-second countdown.' : 'You go first, then they play. Each turn has 24 hours.');
      const c = cfgNow();
      const bad = problem(c);
      let summary = '';
      if (!aud && !bad) {
        const d = AT.sonu.difficultyOf(c);
        summary = `${AT.sonu.optionCount(c)} options · difficulty ${d.value.toFixed(2)}× (${d.on} of ${d.of} hard settings)`;
      }
      html += `<p class="ch-summary${bad ? ' bad' : ''}">${esc(bad || summary)}</p>`;
      body.innerHTML = html;
      sendBtn.disabled = !!bad;
    };
    body.addEventListener('click', (e) => {
      const b = e.target.closest('[data-k]');
      if (!b) return;
      const k = b.dataset.k, v = b.dataset.v, g = st.game;
      const pool = g === 'pitch' ? st.octaves : g === 'tuning' ? st.tuneOctaves : st.pools[g];
      const idOf = (x) => (g === 'intervals' || g === 'pitch' || g === 'tuning' ? Number(x) : x);
      if (k === 'game') st.game = v;
      else if (k === 'pin') st.pin = v === '1';
      else if (k === 'pinWide') st.pinWide = v === '1';
      else if (k === 'pinNames') st.pinNames = v === '1';
      else if (k === 'deg') { const i = Number(v); if (st.degs.includes(i)) st.degs = st.degs.filter((x) => x !== i); else st.degs = st.degs.concat([i]); }
      else if (k === 'len') st.len = Number(v);
      else if (k === 'ref') st.ref = v;
      else if (k === 'count') st.count = Number(v);
      else if (k === 'instr') st.instr = v;
      else if (k === 'mode') st.mode = v;
      else if (k === 'melodic') st.melodic = v === '1';
      else if (k === 'arp') st.arp = v === '1';
      else if (k === 'inv') st.inv = v === '1';
      else if (k === 'invs') {
        const i = +v;
        if (st.invs.includes(i)) { if (st.invs.length > 1) st.invs = st.invs.filter((x) => x !== i); }
        else st.invs = st.invs.concat([i]).sort((a, b) => a - b);
      }
      else if (k === 'just') st.just = v === '1';
      else if (k === 'gap') st.gap = Number(v);
      else if (k === 'next') st.next = Number(v);
      else if (k === 'cents') st.cents = Number(v);
      else if (k === 'rootMode') st.root = v === 'locked' ? (st.root == null ? 0 : st.root) : null;
      else if (k === 'root') st.root = Number(v);
      else if (k === 'pool') { const id = idOf(v); if (pool.has(id)) pool.delete(id); else pool.add(id); }
      else if (k === 'all') C.items[g].forEach((it) => pool.add(it.id));
      else if (k === 'basic') { pool.clear(); C.baseInts.forEach((x) => pool.add(x)); }
      else if (k === 'none') pool.clear();
      err.hidden = true;
      draw();
    });
    draw();
    const close = () => back.remove();
    back.addEventListener('click', (e) => { if (e.target === back) close(); });
    back.querySelector('[data-ch="cancel"]').addEventListener('click', close);
    back.addEventListener('keydown', (e) => { if (e.key === 'Escape') close(); });
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const c = cfgNow();
      if (problem(c)) return;
      const aud = c.game === 'aud';
      const config = aud ? { ref: c.ref, count: c.count, instr: c.instr }
        : { cat: c.cat, len: c.len, instr: c.instr, just: c.just, melodic: c.melodic, arp: c.arp, gap: c.gap, next: c.next, pool: c.pool, octaves: c.octaves, cents: c.cents, root: c.root, inv: c.inv === true, invs: Array.isArray(c.invs) ? c.invs : [0], pin: c.pin === true, degs: c.degs, pinWide: c.pinWide === true, pinNames: c.pinNames === true };
      err.hidden = true;
      sendBtn.disabled = true;
      const r = await AT.challenge.act({ action: 'create', to: f.user, game: aud ? 'aud' : 'ear', mode: st.mode, config });
      sendBtn.disabled = false;
      if (!r.ok) { err.hidden = false; err.textContent = r.data.error || 'That did not send. Try again.'; return; }
      close();
      AT.challenge.wait(r.data.id, f.user);   // the waiting screen: the turning logo and the time left to answer
    });
    const first = body.querySelector('button');
    if (first) first.focus();
  }

  // Hooks for the challenge code (sec-match.js) and the rest of the page.
  AT.refreshSocial = () => socUpdate();
  AT.refreshFriends = () => refreshServerFriends();
  // theme: the published card's theme (what friends see), else the theme in use.
  AT.profileIdentity = () => ({ display: P.display, username: P.username, pfp: P.avatarUrl || null, level: level(), theme: (P.published && cardThemeOf(pub(), level())) || currentTheme() });

  function bindSocialEvents(el) {
    el.addEventListener('pointerdown', (e) => {
      const tile = e.target.closest && e.target.closest('.pe-tile');
      if (!tile || !editing || !draft || tile.classList.contains('locked') || e.button > 0) return;
      drag = {
        kind: tile.dataset.kind, id: tile.dataset.id, src: tile.dataset.src, index: Number(tile.dataset.index),
        x: e.clientX, y: e.clientY, moved: false,
        label: tile.querySelector('b').textContent
      };
    });
    el.addEventListener('click', (e) => {
      const ring = e.target.closest('[data-ring]');
      if (ring && editing && draft && !ring.disabled) { draft.ring = ring.dataset.ring; socUpdate(); return; }
      const b = e.target.closest('[data-act]');
      if (!b) return;
      const act = b.dataset.act;
      if (act === 'editPublic') openPublicEditor(); else if (act === 'closeEditor') {
        editing = false;
        socUpdate();
      } else if (act === 'discard') {
        draft = pub();
        socUpdate();
        AT.toast('Changes thrown away');
      } else if (act === 'publish') {
        P.pub = JSON.parse(JSON.stringify(draft));
        P.published = true;
        if (!save()) { AT.toast('Not saved: this device is out of room for the song. Try a smaller MIDI file.'); return; }
        editing = false;
        socUpdate();
        AT.toast('Published. The card is live.');
      } else if (act === 'pic') {
        const f = sq('[data-role="file"]');
        if (f) f.click();
      } else if (act === 'midiPick') {
        const f = sq('[data-role="midiFile"]');
        if (f) f.click();
      } else if (act === 'bannerPick') {
        const f = sq('[data-role="bannerFile"]');
        if (f) f.click();
      } else if (act === 'bannerRemove') {
        draft.banner = null;
        socUpdate();
      } else if (act === 'midiRemove') {
        draft.midi = null;
        socUpdate();
      } else if (act === 'playMidi') {
        playMidi(midiFor(b.dataset.user), b.dataset.user);
      } else if (act === 'stopMidi') {
        stopMidi();
      } else if (act === 'saveProfile') {
        // Names are saved as typed (the profanity filter only masks them on screen). The rules are in js/names.js.
        const rawD = sq('[data-role="inDisplay"]').value;
        const u = sq('[data-role="inUser"]').value.trim().replace(/^@/, '').toLowerCase();
        const shown = rawD.trim() ? AT.names.checkDisplay(rawD) : { ok: true, name: P.display };
        if (!shown.ok) { AT.toast(shown.error); return; }
        if (u && !USER_RE.test(u)) { AT.toast('Usernames use 3 to 20 letters, numbers or _'); return; }
        const newUser = u && u !== P.username ? u : null;
        if (AT.friends && AT.friends.signedIn() && AT.account) {
          // Signed in: the account holds the names, so friends, challenges and the inbox see the change.
          b.disabled = true;
          AT.account.saveName(shown.name, newUser).then((r) => {
            b.disabled = false;
            if (!r.ok) { AT.toast(r.error); return; }
            P.display = r.user.display;
            if (r.user.username !== P.username) { P.username = r.user.username; P.userSet = true; P.userChanged = Date.now(); }
            save(); socUpdate();
            AT.toast('Saved');
          });
          return;
        }
        if (newUser) {
          if (P.userSet && Date.now() - P.userChanged < 14 * DAY) {
            AT.toast('Username can change again on ' + new Date(P.userChanged + 14 * DAY).toLocaleDateString() + '.');
            return;
          }
          P.username = newUser;
          P.userSet = true;
          P.userChanged = Date.now();
        }
        P.display = shown.name;
        save();
        socUpdate();
        AT.toast('Saved on this device');
      } else if (act === 'showCard') {
        const u = b.dataset.user;
        if (openCards.has(u)) { openCards.delete(u); socUpdate(); return; }
        openCards.add(u);
        socUpdate();
        // Opening a friend's card plays their song, since the tap counts as the sound's start.
        const m = midiFor(u);
        if (m) playMidi(m, u);
      } else if (act === 'challenge') {
        openChallenge(b.dataset.user);
      } else if (act === 'answerChallenge') {
        AT.challengeOpen(+b.dataset.id);
      } else if (act === 'playChallenge') {
        AT.challengePlay(+b.dataset.id);
      } else if (act === 'cancelChallenge') {
        AT.challenge.act({ action: 'cancel', id: +b.dataset.id }).then((r) => {
          AT.toast(r.ok ? 'Challenge cancelled' : (r.data.error || 'Could not cancel.'));
          AT.challenge.refresh();
        });
      } else if (act === 'accept') {
        AT.friends.act('accept', b.dataset.user).then((r) => {
          AT.toast(r.ok ? r.data.message : (r.data.error || 'Could not accept.'));
          refreshServerFriends();
        });
      } else if (act === 'unfriend') {
        if (!window.confirm('Remove ' + (b.dataset.name || 'this person') + ' as a friend?')) return;
        if (AT.friends && AT.friends.signedIn()) {
          AT.friends.act('remove', b.dataset.user).then(() => refreshServerFriends());
        } else {
          P.friends = P.friends.filter((f) => f.user !== b.dataset.user);
          save();
          socUpdate();
        }
      } else if (act === 'leaderboard') {
        const board = sq('[data-role="board"]');
        if (!board) return;
        const open = board.hidden;
        board.hidden = !open;
        b.setAttribute('aria-expanded', String(open));
      } else if (act === 'makeGuild') {
        AT.toast(!rewardOpen('guild') ? 'Guilds open at level ' + GUILD_LEVEL + '.' : 'Guilds need accounts. Coming soon.');
      }
    });
    el.addEventListener('change', (e) => {
      const t = e.target;
      if (t.dataset.role === 'draftTheme' && draft) { draft.theme = t.value; socUpdate(); return; }
      if (t.dataset.role === 'draftDiscord' && draft) { draft.discord = t.checked; socUpdate(); return; }
      if (t.dataset.role === 'btnTheme' && draft) { draft.btnTheme = t.value; socUpdate(); return; }
      if (t.dataset.role === 'draftFrame' && draft) { draft.frame = t.checked ? 'frame' : 'none'; socUpdate(); return; }
      if (t.dataset.role === 'bannerFile') {
        const f = t.files && t.files[0];
        t.value = '';
        if (!f || !draft) return;
        if (!rewardOpen('banner')) { AT.toast('Banners unlock at level ' + BAL.UNLOCK.BANNER); return; }
        AT.resizeBanner(f).then((url) => { draft.banner = url; socUpdate(); })
          .catch(() => AT.toast('That picture is too big. Try a smaller one.'));
        return;
      }
      if (t.dataset.role === 'file') {
        const f = t.files && t.files[0];
        if (!f) return;
        t.value = '';   // picking the same file again opens the cropper again
        AT.cropImage(f, 128).then((url) => {
          if (!url) return;   // cancelled: the old picture stays
          P.avatarUrl = url; save(); socUpdate(); AT.toast('Picture saved.');
        }).catch(() => AT.toast('That picture could not be used.'));
      }
      if (t.dataset.role === 'midiFile') {
        const f = t.files && t.files[0];
        t.value = '';
        if (!f || !draft) return;
        if (!rewardOpen('midi')) { AT.toast('Profile MIDI unlocks at level ' + MIDI_LEVEL); return; }
        if (f.size > MIDI_MAX_BYTES) { AT.toast('MIDI files up to 300 KB work here'); return; }
        if (!AT.midi) { AT.toast('MIDI support is not loaded yet'); return; }
        f.arrayBuffer().then((buf) => {
          const name = f.name.replace(/\.[^.]+$/, '').slice(0, 40);
          const song = AT.midi.parse(buf, name);
          if (!song.tracks.length) throw new Error('no notes');
          draft.midi = { name, data: bufToB64(buf) };
          socUpdate();
          AT.toast('Song added. Press Publish to put it on the card.');
        }).catch(() => AT.toast("Couldn't read that as a MIDI file"));
      }
    });
    el.addEventListener('submit', (e) => {
      if (!e.target.matches('[data-role="addForm"]')) return;
      e.preventDefault();
      const input = el.querySelector('[data-role="addUser"]');
      const u = input.value.trim().replace(/^@/, '').toLowerCase();
      if (!USER_RE.test(u)) { AT.toast('That username does not look right'); return; }
      if (u === P.username) { AT.toast("That's you"); return; }
      if (!AT.friends || !AT.friends.signedIn()) { AT.toast('Sign in above to send friend requests.'); return; }
      input.value = '';
      AT.friends.act('request', u).then((r) => {
        AT.toast(r.ok ? r.data.message : (r.data.error || 'Could not send the request.'));
        refreshServerFriends();
      });
    });
  }

  AT.define({
    id: 'publicprofile',
    title: 'Public profile',
    wide: true,
    mount(el) {
      load();
      bindWindow();
      pubRoot = el;
      el.innerHTML = publicHTML();
      bindSocialEvents(el);
      socUpdate();
    },
    update: socUpdate,
    serialize() { return {}; },
    restore() {},
    reset() {}
  });

  AT.define({
    id: 'friends',
    title: 'Friends',
    wide: true,
    mount(el) {
      load();
      refreshServerFriends();
      frRoot = el;
      el.innerHTML = friendsHTML();
      bindSocialEvents(el);
      socUpdate();
      refreshServerFriends();
    },
    update: socUpdate,
    serialize() { return {}; },
    restore() {},
    reset() {}
  });

  AT.define({
    id: 'guilds',
    title: 'Guilds',
    wide: true,
    mount(el) {
      guRoot = el;
      el.innerHTML = guildsHTML();
      bindSocialEvents(el);
    },
    update() {},
    serialize() { return {}; },
    restore() {},
    reset() {}
  });

  /* ---------- Shop ---------- */
  function shopIsOwned(item) {
    if (previewOn()) return true;
    if (item.level) return topLevel() >= item.level || unlocks().includes(item.id);
    if (item.og) return isOG() || unlocks().includes(item.id);
    return unlocks().includes(item.id);
  }
  function packChips() {
    return '<div class="pack-themes">' + FRUTIGER.map((id) => `<span class="pack-chip" data-theme="${id}">${FRUT_NAMES[id]}<span class="pack-btn" aria-hidden="true"></span></span>`).join('') + '</div>';
  }
  function renderShop() {
    if (!shopRoot) return;
    const bal = balance();
    shopRoot.innerHTML = `
      <div class="pf">
        <div class="pf-stats shop-stats">
          ${symStat(bal, 'brots')}
        </div>
        <div class="shop-grid">${SHOP.slice().sort((a, b) => (a.price || 0) - (b.price || 0)).map((item) => {
          const has = shopIsOwned(item);
          const can = !has && bal >= item.price;
          let act;
          if (has && item.pack) act = '<span class="muted">Unlocked. Pick a Frutiger theme in Settings.</span>';
          else if (has) act = `<button class="btn sm" data-pick="${item.id}">Use this theme</button>`;
          else if (item.needs) act = `<button class="btn sm" disabled>${esc(item.needs)}</button>`;
          else act = `<button class="btn sm${can ? ' go' : ''}" data-buy="${item.id}"${can ? '' : ' disabled'}>Buy for ${item.price.toLocaleString('en-US')}</button>`
;
          const cls = `shop-item${has ? ' owned' : ''}${item.pack ? ' pack' : ''}`;
          const theme = item.pack ? '' : ` data-theme="${item.id}"`;
          // How many Brots are still needed, under the description (away from the coloured corner).
          const need = !has && !item.needs && !can ? `<small class="shop-need">${(item.price - Math.max(0, bal)).toLocaleString('en-US')} more Brots to go</small>` : '';
          return `<div class="${cls}"${theme}><b>${esc(item.name)}</b><small>${esc(item.blurb)}</small>${need}${item.pack ? packChips() : ''}<div class="shop-act">${act}</div></div>`;
        }).join('')}</div>
      </div>`;
  }

  AT.define({
    id: 'shop',
    title: 'Shop',
    wide: true,
    mount(el) {
      shopRoot = el;
      el.addEventListener('click', (e) => {
        const buy = e.target.closest('[data-buy]');
        const pick = e.target.closest('[data-pick]');
        if (buy) {
          const item = SHOP.find((i) => i.id === buy.dataset.buy);
          if (!item || balance() < item.price) return;
          const lg = ledger();
          lg.paid = Object.assign({}, lg.paid, { [item.id]: item.price });
          saveLedger(lg);
          setUnlocks(unlocks().concat(item.id));
          if (AT.refreshThemes) AT.refreshThemes();
          AT.toast(item.name + ' unlocked. Pick it under Use this theme.');
          renderShop();
        } else if (pick) {
          const sel = document.getElementById('themeSel');
          if (sel) { sel.value = pick.dataset.pick; sel.dispatchEvent(new Event('change')); }
        }
      });
      renderShop();
    },
    update: renderShop,
    serialize() { return {}; },
    restore() {},
    reset() {}
  });

  /* ---------- the Index: every badge, skin, ring and sound, and how to get it ---------- */
  // How to get a theme, in words.
  function skinHow(id) {
    if (id === 'modern' || id === 'moderndark') return '';   // the group is already called Free
    if (FRUTIGER.includes(id)) return 'In the Frutiger pack. Link a school email to unlock it.';
    if (id === 'xmas') return 'Joined before 2027.';
    if (BAL.LEVEL_THEMES[id] != null) return 'Reach level ' + BAL.LEVEL_THEMES[id] + '.';
    if (BAL.BADGE_THEMES[id] != null) return 'Earn the ' + badgeById(BAL.BADGE_THEMES[id]).name + ' badge.';
    const item = SHOP.find((i) => i.id === id);
    return item && item.price ? 'Buy it in the Shop.' : '';   // the price shows at the bottom of the block
  }
  AT.indexBadges = () => BADGES.map((b) => ({ id: b.id, name: b.name, how: b.desc, ok: hasBadge(b), status: STATUS_BADGES.includes(b.id), brots: badgeBrots(b.id) }));
  AT.indexSkins = () => [
    { name: 'Free', ids: ['modern', 'moderndark'] },
    { name: 'Frutiger pack', ids: FRUTIGER },
    { name: 'Shop', ids: SHOP.filter((i) => i.price && !i.pack).map((i) => i.id) },
    { name: 'From a level or a badge', ids: Object.keys(BAL.LEVEL_THEMES).concat(Object.keys(BAL.BADGE_THEMES)) },
    { name: 'Special', ids: ['xmas'] }
  ].map((g) => ({ name: g.name, items: g.ids.map((id) => ({ id, name: SKIN_NAME[id], ok: AT.isUnlocked(id), how: skinHow(id), price: (SHOP.find((i) => i.id === id && i.price && !i.pack) || {}).price || 0 })) }))
    .concat([{ name: 'Card frame', items: [{ id: 'frame', name: 'Card frame', ok: rewardOpen('frame'), how: 'Reach level ' + BAL.UNLOCK.FRAME + '. Turn it on in the profile editor.' }] }]);
  AT.indexRings = () => RINGS.map((r) => ({ id: r.id, name: r.name, ok: ringOk(r.id), how: r.need ? r.need.replace(/\.?$/, '.') : 'Free.' }));
  AT.indexSounds = () => [
    { id: 'wave', name: 'Wave', ok: true, how: 'Free.' },
    { id: 'piano', name: 'Piano', ok: true, how: 'Free.' },
    { id: 'meow', name: 'Meow', ok: AT.soundUnlocked('meow'), how: 'Reach level ' + BAL.UNLOCK.MEOW + '.' }
  ];
  // The Meow sound is unlocked by level, like the other rewards. The admin preview has everything.
  AT.soundUnlocked = (id) => id !== 'meow' || rewardOpen('meow');

  renderChip();
})();
