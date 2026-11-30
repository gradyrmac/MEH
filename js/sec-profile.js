/* Sections: Profile and Shop. A preview. Competitive stats, badges and friends are sample data, and nothing is sent anywhere.
   The streak, join date, points and shop purchases are real, and kept on this device only. */
(function () {
  'use strict';
  const AT = window.AT;
  const esc = AT.esc;
  const DAY = 864e5;

  const KEY = 'meh.profile';
  const JOIN_KEY = 'meh.joined';
  const UNLOCK_KEY = 'meh.unlocks';
  const STREAK_KEY = 'tonewright.streak';
  const OG_BEFORE = '2027-01-01';   // placeholder cutoff for the OG badge
  const USER_RE = /^[a-z0-9_]{3,20}$/;
  const DEFAULT_PIC = 'img/meh-mono.png';   // the desaturated MEH logo, used until someone uploads a picture

  // Sample numbers for the preview. Nothing here reads a real account yet.
  const SAMPLE = { wins: 14, losses: 9, bestScore: 812.4, speedruns: 23, quizzes: 6, answers: 1240, accuracy: 84, misses: 3, cleanRuns: 1 };

  const P = {
    display: 'Your name',
    username: 'yourname',
    userSet: false,               // once a username is set, it can only change every 2 weeks
    userChanged: 0,
    theme: '',                    // '' = use the theme you have on
    shareTheme: false,
    friends: [],
    avatarUrl: ''                 // this session only, never saved
  };

  function load() {
    try { Object.assign(P, JSON.parse(localStorage.getItem(KEY)) || {}); } catch (e) { /* storage blocked: defaults */ }
    // Drop the old sample friends from devices that saved them before.
    const SAMPLE_USERS = ['sinewave', 'hertzbreaker', 'overtonefan'];
    P.friends = (P.friends || []).filter((f) => !SAMPLE_USERS.includes(f.user));
  }
  function save() {
    try {
      localStorage.setItem(KEY, JSON.stringify({
        display: P.display, username: P.username, userSet: P.userSet, userChanged: P.userChanged,
        theme: P.theme, shareTheme: P.shareTheme, friends: P.friends
      }));
    } catch (e) { /* not saved */ }
  }
  load();

  const dayStr = (d) => d.toISOString().slice(0, 10);
  function joined() {
    try {
      let d = localStorage.getItem(JOIN_KEY);
      if (!d) { d = dayStr(new Date()); localStorage.setItem(JOIN_KEY, d); }
      return d;
    } catch (e) { return dayStr(new Date()); }
  }
  function streak() {
    try { return (JSON.parse(localStorage.getItem(STREAK_KEY)) || {}).count || 0; } catch (e) { return 0; }
  }
  const accepted = () => P.friends.filter((f) => !f.pending);
  const monthYear = (iso) => new Date(iso + 'T00:00:00').toLocaleDateString(undefined, { month: 'long', year: 'numeric' });

  // Badges are placeholders. Names and wording are drafts for the real creative pass later.
  const BADGES = [
    { id: 'brovertone', name: 'Brovertone', desc: 'Add 5 friends.', ok: () => accepted().length >= 5 },
    { id: 'og', name: 'OG', desc: 'Joined before ' + OG_BEFORE + '.', ok: () => joined() < OG_BEFORE },
    { id: 'week', name: 'Week Warrior', desc: 'Open the site 7 days in a row.', ok: () => streak() >= 7 },
    { id: 'hundred', name: 'Hundred Club', desc: 'Open the site 100 days in a row.', ok: () => streak() >= 100 },
    { id: 'magnet', name: 'Friend Magnet', desc: 'Add 10 friends.', ok: () => accepted().length >= 10 },
    { id: 'hertz', name: 'Whoops', desc: 'Miss at least one question.', ok: () => SAMPLE.misses >= 1 },
    { id: 'pitch', name: 'Pitch Perfect', desc: 'Keep 90% accuracy over a quiz.', ok: () => SAMPLE.accuracy >= 90 },
    { id: 'sound', name: 'Mic Check', desc: 'Finish your first run.', ok: () => SAMPLE.cleanRuns >= 1 }
  ];

  /* ---------- points, levels and the shop ---------- */
  // Themes that are always free. Everything else needs buying in the Shop.
  const FREE_THEMES = ['aero', 'dark', 'modern', 'moderndark', 'technozen', 'xp'];
  const SHOP = [
    { id: 'blossom', name: 'Cherry blossom', price: 100, blurb: 'Soft pink petals that fall.' },
    { id: 'sunflower', name: 'Sunflower', price: 150, blurb: 'Warm yellow and brown.' },
    { id: 'mono', name: 'Monochrome', price: 120, blurb: 'Black, white and sharp edges.' },
    { id: 'synth', name: 'Synthwave', price: 200, blurb: 'Neon grid and a pink sun.' },
    { id: 'forest', name: 'Forest', price: 200, blurb: 'Pines, moss and a serif heading.' }
  ];
  const PERKS = [
    { lvl: 2, text: 'A level badge on your profile' },
    { lvl: 3, text: 'A custom song on your profile (coming soon)' },
    { lvl: 5, text: 'Extra profile frames (coming soon)' }
  ];

  function unlocks() {
    try { return JSON.parse(localStorage.getItem(UNLOCK_KEY)) || []; } catch (e) { return []; }
  }
  function setUnlocks(list) {
    try { localStorage.setItem(UNLOCK_KEY, JSON.stringify(list)); } catch (e) { /* not saved */ }
  }
  // Points: 10 for each day of streak, 25 for each badge you have.
  const earned = () => streak() * 10 + BADGES.filter((b) => b.ok()).length * 25;
  const spent = () => SHOP.filter((i) => unlocks().includes(i.id)).reduce((s, i) => s + i.price, 0);
  const balance = () => earned() - spent();
  // XP only goes up and sets your level. Coins are what the Shop spends, and spending never lowers your XP.
  const level = () => Math.floor(earned() / 100) + 1;
  const xpInLevel = () => earned() % 100;

  // The theme picker in app.js asks this before it switches.
  AT.isUnlocked = (id) => FREE_THEMES.includes(id) || unlocks().includes(id);

  /* ---------- header chip: your picture, streak and name ---------- */
  function renderChip() {
    const b = document.getElementById('profileBtn');
    if (!b) return;
    const av = `<img src="${P.avatarUrl || DEFAULT_PIC}" alt="">`;
    b.innerHTML = `<span class="chip-av">${av}</span><span class="chip-fire" title="Day streak">🔥 ${streak()}</span><span class="chip-name">${esc(P.display)}</span>`;
  }
  AT.renderChip = renderChip;

  /* ---------- the Profile section ---------- */
  function statsList() {
    const ratio = SAMPLE.losses ? (SAMPLE.wins / SAMPLE.losses).toFixed(2) : SAMPLE.wins.toFixed(2);
    return [
      { v: SAMPLE.wins + ' / ' + SAMPLE.losses, l: 'Competitive wins / losses' },
      { v: ratio, l: 'Win to loss ratio', big: true },
      { v: SAMPLE.bestScore.toFixed(1), l: 'Best Sonuscore' },
      { v: SAMPLE.speedruns, l: 'Speedruns' },
      { v: SAMPLE.quizzes, l: 'Quizzes' },
      { v: SAMPLE.answers.toLocaleString(), l: 'Answers given' },
      { v: SAMPLE.accuracy + '%', l: 'Accuracy' },
      { v: streak(), l: 'Day streak (real)' }
    ];
  }

  function themeOptionsHTML() {
    const own = Array.from(document.querySelectorAll('#themeSel option'));
    return '<option value="">Use my current theme</option>' +
      own.map((o) => `<option value="${esc(o.value)}">${esc(o.textContent)}</option>`).join('');
  }

  let root = null;
  let shopRoot = null;
  let showAllBadges = false;
  const q = (sel) => (root ? root.querySelector(sel) : null);

  function update() {
    renderChip();
    if (!root) return;
    const av = q('[data-role="avatar"]');
    if (av) av.innerHTML = `<img src="${P.avatarUrl || DEFAULT_PIC}" alt="Profile picture">`;
    const set = (role, text) => { const el = q('[data-role="' + role + '"]'); if (el) el.textContent = text; };
    set('display', P.display);
    set('user', '@' + P.username);
    set('joined', 'Member since ' + monthYear(joined()));
    const stats = q('[data-role="stats"]');
    if (stats) stats.innerHTML = statsList().map((s) => `<div class="pf-stat${s.big ? ' big' : ''}"><b>${esc(String(s.v))}</b><span>${esc(s.l)}</span></div>`).join('');
    const pts = q('[data-role="points"]');
    if (pts) pts.innerHTML = `<div class="pf-stat big"><b>Level ${level()}</b><span>${xpInLevel()} / 100 XP to level ${level() + 1}</span></div>
      <div class="pf-stat"><b>${balance()}</b><span>Coins to spend</span></div>
      <div class="pf-stat"><b>${earned()}</b><span>Total XP</span></div>`;
    const badges = q('[data-role="badges"]');
    if (badges) {
      const shown = showAllBadges ? BADGES : BADGES.filter((b) => b.ok());
      const grid = shown.length
        ? shown.map((b) => {
          const on = b.ok();
          return `<div class="pf-badge${on ? ' on' : ''}"><b>${esc(b.name)}</b><small>${on ? esc(b.desc) : 'Locked. ' + esc(b.desc)}</small></div>`;
        }).join('')
        : '<p class="muted">No badges yet. Keep your streak going and add friends.</p>';
      const more = showAllBadges
        ? '<button class="btn sm" data-act="moreBadges">Hide unearned</button>'
        : '<button class="btn sm" data-act="moreBadges">Show all</button>';
      badges.innerHTML = `<div class="pf-badges">${grid}</div><p>${more}</p>`;
    }
    set('friendCount', '(' + accepted().length + ')');
    const friends = q('[data-role="friends"]');
    if (friends) friends.innerHTML = P.friends.length
      ? P.friends.map((f) => `<div class="pf-friend"><i>${esc(f.name.charAt(0).toUpperCase())}</i>
          <div><b>${esc(f.name)}</b><small>@${esc(f.user)} · ${f.pending ? 'Request pending' : `<span class="pf-dot${f.online ? '' : ' off'}"></span>${f.online ? 'Online' : 'Offline'}`}</small></div>
          <button class="btn sm" data-act="unfriend" data-user="${esc(f.user)}">Remove</button></div>`).join('')
      : '<p class="muted">No friends yet. Send a request above.</p>';
    // Inputs are only refilled when you are not typing in them, so a refresh never wipes your text.
    const fill = (role, value) => { const el = q('[data-role="' + role + '"]'); if (el && document.activeElement !== el) el.value = value; };
    fill('inDisplay', P.display);
    fill('inUser', P.username);
    const pt = q('[data-role="pfTheme"]');
    if (pt && document.activeElement !== pt) pt.value = P.theme;
    const ps = q('[data-role="pfShare"]');
    if (ps) ps.checked = !!P.shareTheme;
    const hint = q('[data-role="userHint"]');
    if (hint) {
      const next = P.userSet && Date.now() - P.userChanged < 14 * DAY ? new Date(P.userChanged + 14 * DAY).toLocaleDateString() : '';
      hint.textContent = next ? 'You can change your username again on ' + next + '.' : 'You can change your username once every 2 weeks.';
    }
  }

  AT.define({
    id: 'profile',
    title: 'Profile',
    wide: true,
    mount(el) {
      load();
      root = el;
      el.innerHTML = `
        <div class="pf">
          <div class="pf-account">
            <b>You are using MEH without an account.</b>
            <span>Your streak, points and unlocks are saved on this device only. We strongly suggest making an account, so your progress follows you.</span>
            <div class="pf-account-btns">
              <button class="btn sm go" data-act="accountSoon">Create account</button>
              <button class="btn sm" data-act="accountSoon">Sign in</button>
            </div>
          </div>
          <p class="pf-banner">Preview. Stats, badges and friends are sample data, and nothing is shared yet. Your streak, points and join date are real, and kept on this device.</p>
          <div class="pf-card">
            <div class="pf-avatar" data-role="avatar"></div>
            <div class="pf-id">
              <h3 data-role="display"></h3>
              <small class="pf-user" data-role="user"></small>
              <p class="muted pf-joined" data-role="joined"></p>
            </div>
            <label class="btn sm pf-upload">Change picture
              <input type="file" accept="image/*" data-role="file" hidden></label>
          </div>
          <h4>Level and points</h4>
          <div class="pf-stats" data-role="points"></div>
          <h4>Stats</h4>
          <div class="pf-stats" data-role="stats"></div>
          <h4>Badges</h4>
          <div data-role="badges"></div>
          <h4>Friends <span class="muted" data-role="friendCount"></span></h4>
          <form class="pf-add" data-role="addForm">
            <input data-role="addUser" placeholder="@username" aria-label="Friend's @username" maxlength="21">
            <button class="btn sm go" type="submit">Send request</button>
          </form>
          <div class="pf-friends" data-role="friends"></div>
          <details class="pf-edit">
            <summary>Edit profile</summary>
            <label class="field">Nickname <input data-role="inDisplay" maxlength="24"></label>
            <label class="field">@username <input data-role="inUser" maxlength="20" placeholder="letters, numbers or _"></label>
            <p class="muted" data-role="userHint"></p>
            <button class="btn sm" data-act="saveProfile">Save</button>
          </details>
          <details class="pf-edit">
            <summary>Profile theme</summary>
            <label class="field">Theme <select class="sel" data-role="pfTheme">${themeOptionsHTML()}</select></label>
            <label class="pf-check"><input type="checkbox" data-role="pfShare"> Show my profile in this theme for everyone</label>
            <p class="muted">Preview only. Other people will see this once accounts exist.</p>
          </details>
        </div>`;

      el.addEventListener('click', (e) => {
        const b = e.target.closest('[data-act]');
        if (!b) return;
        if (b.dataset.act === 'saveProfile') {
          const d = q('[data-role="inDisplay"]').value.trim();
          const u = q('[data-role="inUser"]').value.trim().replace(/^@/, '').toLowerCase();
          if (u && !USER_RE.test(u)) { AT.toast('Usernames use 3 to 20 letters, numbers or _'); return; }
          if (u && u !== P.username) {
            if (P.userSet && Date.now() - P.userChanged < 14 * DAY) {
              AT.toast('You can change your username again on ' + new Date(P.userChanged + 14 * DAY).toLocaleDateString() + '.');
              return;
            }
            P.username = u;
            P.userSet = true;
            P.userChanged = Date.now();
          }
          if (d) P.display = d.slice(0, 24);
          save();
          update();
          AT.toast('Saved on this device');
        } else if (b.dataset.act === 'accountSoon') {
          AT.toast('Accounts are not built yet. Everything stays on this device for now.');
        } else if (b.dataset.act === 'moreBadges') {
          showAllBadges = !showAllBadges;
          update();
        } else if (b.dataset.act === 'unfriend') {
          P.friends = P.friends.filter((f) => f.user !== b.dataset.user);
          save();
          update();
        }
      });

      el.addEventListener('change', (e) => {
        const role = e.target.dataset.role;
        if (role === 'pfTheme') { P.theme = e.target.value; save(); }
        else if (role === 'pfShare') { P.shareTheme = e.target.checked; save(); }
        else if (role === 'file') {
          const f = e.target.files && e.target.files[0];
          if (!f) return;
          if (P.avatarUrl) URL.revokeObjectURL(P.avatarUrl);
          P.avatarUrl = URL.createObjectURL(f);
          AT.toast('Picture shown for this session. Not saved.');
        }
        update();
      });

      el.querySelector('[data-role="addForm"]').addEventListener('submit', (e) => {
        e.preventDefault();
        const input = q('[data-role="addUser"]');
        const u = input.value.trim().replace(/^@/, '').toLowerCase();
        if (!USER_RE.test(u)) { AT.toast('That username does not look right'); return; }
        if (u === P.username || P.friends.some((f) => f.user === u)) { AT.toast('Already friends, or that is you'); return; }
        P.friends.push({ name: u, user: u, online: false, pending: true });
        input.value = '';
        save();
        update();
        AT.toast('Request sent. Preview only.');
      });

      update();
    },
    update,
    serialize() { return {}; },
    restore() {},
    reset() {}
  });

  /* ---------- the Shop section ---------- */
  function renderShop() {
    if (!shopRoot) return;
    const owned = unlocks();
    const bal = balance();
    shopRoot.innerHTML = `
      <div class="pf">
        <p class="pf-banner">Streak and badges earn you XP, which sets your level, and coins, which buy themes. Coins are spent here, and XP never goes down. Everything is cosmetic. Nothing costs money.</p>
        <div class="pf-stats">
          <div class="pf-stat big"><b>${bal}</b><span>Coins to spend</span></div>
          <div class="pf-stat"><b>Level ${level()}</b><span>${xpInLevel()} / 100 XP to level ${level() + 1}</span></div>
          <div class="pf-stat"><b>${earned()}</b><span>Total XP</span></div>
        </div>
        <div class="shop-grid">${SHOP.map((item) => {
          const has = owned.includes(item.id);
          const can = !has && bal >= item.price;
          const act = has
            ? `<button class="btn sm" data-pick="${item.id}">Use this theme</button>`
            : `<button class="btn sm${can ? ' go' : ''}" data-buy="${item.id}"${can ? '' : ' disabled'}>Buy for ${item.price}</button>`;
          return `<div class="shop-item${has ? ' owned' : ''}" data-theme="${item.id}"><b>${esc(item.name)}</b><small>${esc(item.blurb)}</small><div class="shop-act">${act}</div></div>`;
        }).join('')}</div>
        <h4>Perks by level</h4>
        <ul class="shop-perks">${PERKS.map((p) => `<li class="${level() >= p.lvl ? 'on' : ''}">Level ${p.lvl}: ${esc(p.text)}</li>`).join('')}</ul>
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

  renderChip();
})();
