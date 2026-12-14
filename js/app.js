/* App shell: intro, rooms, custom build, theme, halt and delete controls, share links. */
(function () {
  'use strict';
  const AT = window.AT;

  // Web3Forms access key for the feedback form. Get one free at web3forms.com and paste it here.
  const WEB3FORMS_KEY = 'be1bd465-c92f-4bc8-b881-4ae505b33567';

  // Themes sit under umbrellas in the picker. Each item is [id, label].
  const THEME_GROUPS = [
    { name: 'Frutiger', items: [['aero', 'Frutiger Aero'], ['dark', 'Dark Aero'], ['technozen', 'Technozen'], ['xp', 'Windows XP']] },
    { name: 'Modern', items: [['modern', 'Light'], ['moderndark', 'Dark']] },
    { name: 'More', items: [['blossom', 'Cherry Blossom'], ['cat', 'Cat'], ['synth', 'Synthwave'], ['forest', 'Forest'], ['sunflower', 'Sunflower'], ['mono', 'The Void'], ['galaxy', 'Galaxy'], ['royalty', 'Royalty'], ['heat', 'Heat'], ['cloud9', 'Cloud 9'], ['gameboy', 'Gameboy'], ['neon', 'Neon Diner'], ['sunset', 'Sunset'], ['ocean', 'Ocean'], ['terminal', 'Terminal'], ['xmas', 'Christmas 2026']] }
  ];
  const THEMES = THEME_GROUPS.reduce((all, g) => all.concat(g.items), []);

  const ROOMS = [
    {
      id: 'index', name: 'Index',
      blurb: 'Every badge, skin, ring, sound and stat, and how to get it.',
      sections: ['indexroom'],
      guide: 'Pick a part at the top. Anything you have not got yet says how to get it. Shop has the themes you can buy. Everything else is earned: by levels, badges or the other things listed here.'
    },
    {
      id: 'sound', name: 'Sound Lab',
      blurb: 'Make tones and watch the wave.',
      sections: ['tone', 'beats', 'visuals'],
      guide: 'Pick a wave, or drop in your own wavetable (a .json of harmonics, or any audio file). Add a frequency, lock it as the root, then stack justly tuned notes above it. Every window has its own Halt. Halt all stops everything, and Delete all clears the room.'
    },
    {
      id: 'theory', name: 'Theory',
      blurb: 'Tuning, scales and the circle of fifths.',
      sections: ['tuning', 'modes', 'circle'],
      guide: 'Flip between Just and Equal to hear and see the difference. The ladder shows how far apart the two are for each interval. Equal divisions let you slice the octave into any number of steps. Scale modes show the W, H and A formula and the keys. The circle of fifths lets you toggle notes, drop in shapes and see their colours.'
    },
    {
      id: 'practice', name: 'Practice',
      blurb: 'Tune up, keep time, try polyrhythms.',
      sections: ['tuner', 'metro', 'poly', 'visuals', 'level'],
      guide: 'The tuner needs microphone access, so allow it when your browser asks. The dial shows cents, and the needle glows when you are in tune. The polyrhythm doubles its speed each time you press Double. Above about 20 hits per second the two voices start to blend into a pitch.'
    },
    {
      id: 'ear', name: 'Ear Training',
      blurb: 'Quizzes, speedruns and streaks.',
      sections: ['ear', 'audiate'],
      guide: 'Pick what to train (intervals, chords, scales, perfect pitch or tuning) and a mode, then press Start and pick the matching answer. Quiz is a set number of questions, Speedrun a set time, Streak ends on your first miss, and Endless is practice with no score. Settings has the sound, how it plays, your pool and how the Sonuscore works. Results come as a card you can copy or screenshot.'
    },
    {
      id: 'midi', name: 'MIDI',
      blurb: 'Play MIDI files on a piano roll.',
      sections: ['midi', 'visuals'],
      guide: 'Drop in a .mid or .midi file, or try the demo. Mute tracks you do not want to hear. Speed and sound are set above the roll. Files are read in your browser and never uploaded.'
    },
    {
      id: 'custom', name: 'Custom Build',
      blurb: 'Pick the windows you want.',
      sections: null,
      guide: 'Tap a window name to add it or take it away. Windows that share state, such as the visualizers, can sit in more than one room.'
    },
    {
      id: 'profile', name: 'Profile',
      blurb: 'Your level, your card and your name.',
      sections: ['profile'],
      guide: 'Your level, XP, Brots and day streak. Play anything each day to keep the streak. Badges are earned as you play: open the Index to see how to get the rest. Build the card other people see in Social.'
    },
    {
      id: 'shop', name: 'Shop',
      blurb: 'Spend Brots on themes.',
      sections: ['shop'],
      guide: `Streak, badges and finished ear runs earn XP, which sets your level. Brots come at ${(window.MEH_BALANCE && window.MEH_BALANCE.BROT_SHARE_TEXT) || 'one fifth'} of the XP you earn from play, and you spend them here. Spending never lowers your XP. Buy a theme here, then pick it under Use this theme or in Settings. Everything is cosmetic, and nothing costs money. Check your level and the rewards for each level under More on your profile.`
    },
    {
      id: 'social', name: 'Social',
      blurb: 'Friends, 1v1 and guilds.',
      sections: ['publicprofile', 'friends', 'guilds'],
      guide: 'Public profile is where you build the card other people see. Friends: tap a name to see their card, then Challenge them and pick the game, pool and every setting. Guilds are invite only, and the leaderboard lists the top guilds. Accounts come later, so for now nothing is sent.'
    },
    {
      // Only opens while a challenge is on: the trainer with its settings hidden. Not in the tiles or tabs.
      id: 'match', name: 'Challenge',
      blurb: 'Your 1v1 run.',
      sections: ['ear'],
      guide: ''
    },
    {
      id: 'faq', name: 'FAQ',
      blurb: 'How XP, Brots, Sonuscore and badges work.',
      sections: ['faq'],
      guide: 'Tap a question to open it. The numbers here are the ones the site uses.'
    }
  ];

  const DEFAULT_CUSTOM = [];
  // Saved per browser. The account save copies these too, so they follow a signed-in player.
  const readPref = (k, d) => { try { return localStorage.getItem(k) || d; } catch (e) { return d; } };
  const APP = { room: 'home', theme: readPref('meh.theme', 'modern'), custom: DEFAULT_CUSTOM.slice(), master: readPref('meh.master', 'wave'), mode: null };

  // Two halves of the site. Tools and Training each show only their own rooms, so the page is less crowded.
  const MODE_OF = { sound: 'tools', theory: 'tools', midi: 'tools', custom: 'tools', practice: 'training', ear: 'training', profile: 'both', shop: 'both', social: 'both', index: 'both' };
  const MODE_NAME = { tools: 'Tools', training: 'Training' };
  const roomMode = (id) => MODE_OF[id] || 'both';
  // Profile, Shop and Social are not in the house tiles: they have their own buttons at the top right.
  const modeRooms = () => ROOMS.filter((r) => roomMode(r.id) !== 'both' && (!APP.mode || roomMode(r.id) === APP.mode));
  const ICON = { sound: 'ico-sound', theory: 'ico-theory', midi: 'ico-midi', custom: 'ico-custom', practice: 'ico-practice', ear: 'ico-training' };

  const $ = (id) => document.getElementById(id);
  const roomById = (id) => ROOMS.find((r) => r.id === id);

  /* ---------- theme ---------- */
  // Some themes show another MEH face in the top left, so the logo matches the colours.
  const LOGO_BY_THEME = { heat: 'emote-mad.png', mono: 'emote-desaturated.png', aero: 'emote-happy.png', dark: 'emote-happy.png', forest: 'emote-happy.png', xmas: 'emote-happy.png' };
  // Wave or piano is the default instrument. It was never defined before, so changing it threw an error.
  function setMaster(m) {
    const v = m === 'piano' || (m === 'meow' && AT.soundUnlocked('meow')) ? m : 'wave';
    APP.master = v;
    AT.defInstr = v;
    try { localStorage.setItem('meh.master', v); } catch (e) { /* not saved */ }
    const sel = $('masterInstr');
    if (sel && sel.value !== v) sel.value = v;
  }
  function setTheme(t) {
    if (!THEMES.some(([id]) => id === t)) t = 'modern';
    if (AT.isUnlocked && !AT.isUnlocked(t)) {
      AT.toast('Get this theme in the Shop first.');
      const sel = $('themeSel');
      if (sel) sel.value = APP.theme;
      return;
    }
    APP.theme = t;
    try { localStorage.setItem('meh.theme', t); } catch (e) { /* not saved */ }
    document.body.setAttribute('data-theme', t);
    const bl = $('brandLogo');
    if (bl) bl.src = 'img/' + (LOGO_BY_THEME[t] || 'meh-logo.png');
    const sel = $('themeSel');
    if (sel && sel.value !== t) sel.value = t;
    const bubbles = $('bubbles');
    if (bubbles) bubbles.style.display = t === 'aero' ? '' : 'none';
    if (t === 'blossom') makePetals();
    if (t === 'xmas') makeSnow();
    if (t === 'terminal') makeCode();
    AT.readPalette();
    AT.refresh();
  }

  // Settings only lists the themes you can use: the free ones, plus any you bought in the Shop.
  function buildThemeSelect() {
    const sel = $('themeSel');
    const usable = (id) => !AT.isUnlocked || AT.isUnlocked(id);
    sel.innerHTML = THEME_GROUPS.map((g) => {
      const items = g.items.filter(([id]) => usable(id));
      if (!items.length) return '';
      return `<optgroup label="${g.name}">` + items.map(([id, label]) => `<option value="${id}">${label}</option>`).join('') + '</optgroup>';
    }).join('');
    sel.value = APP.theme;
    // Meow is listed in Settings, but greyed out until its level is reached.
    const meow = document.querySelector('#masterInstr option[value="meow"]');
    if (meow) meow.disabled = !(AT.soundUnlocked && AT.soundUnlocked('meow'));
  }
  AT.refreshThemes = buildThemeSelect;

  function makeBubbles() {
    const box = $('bubbles');
    if (!box) return;
    let html = '';
    for (let i = 0; i < 16; i++) {
      const size = 6 + Math.round(Math.random() * 26);
      const left = Math.round(Math.random() * 100);
      const dur = (14 + Math.random() * 18).toFixed(1);
      const delay = (-Math.random() * 20).toFixed(1);
      html += `<span class="bub" style="left:${left}%;width:${size}px;height:${size}px;animation-duration:${dur}s;animation-delay:${delay}s"></span>`;
    }
    box.innerHTML = html;
  }

  // Falling petals for the cherry blossom theme. Built once, then left to fall.
  function makePetals() {
    const box = $('petals');
    if (!box || box.childElementCount) return;
    let html = '';
    for (let i = 0; i < 22; i++) {
      const size = 9 + Math.round(Math.random() * 10);
      const left = Math.round(Math.random() * 100);
      const dur = (12 + Math.random() * 14).toFixed(1);
      const delay = (-Math.random() * 20).toFixed(1);
      html += `<span class="petal" style="left:${left}%;width:${size}px;height:${size}px;animation-duration:${dur}s;animation-delay:${delay}s"></span>`;
    }
    box.innerHTML = html;
  }

  // Code scrolling behind the page for the Terminal theme. Built once: two copies of the lines, so the loop has no gap.
  function makeCode() {
    const box = $('codeRain');
    if (!box || box.childElementCount) return;
    const lines = [
      'const hz = 440 * 2 ** (semitones / 12);', 'if (answer === expected) score += speedFactor(secs);', 'run.times.push(performance.now() - start);',
      'const ratio = 3 / 2;   // a perfect fifth, just tuning', 'while (!done) { listen(); tick(); }', 'function sonuscore(run) { return ceiling * accuracy * speed; }',
      'mic.connect(analyser);  // pitch from the input', 'const avg = times.reduce((a, b) => a + b, 0) / times.length;', 'if (streak.days >= 7) badges.add("week");',
      'await audio.resume();   // browsers ask first', 'let cents = 1200 * Math.log2(f / ref);', 'queue.push({ level: 9, reward: "cat" });',
      'render(frame);  // 60 times a second', 'const brots = Math.floor(xp / 5);', 'OSCILLATOR.type = "sine";  // a pure tone', 'if (!flagged) best = Math.max(best, score);'
    ];
    const block = lines.map((l, i) => `${String(i + 1).padStart(3, '0')}  ${l}`).join('\n');
    // Four copies, so the scroll (-25%) always covers a tall screen with no gap.
    box.innerHTML = `<pre>${block}\n${block}\n${block}\n${block}</pre>`;
  }

  // Falling snow for the Christmas theme. Each flake gets its own size, speed and drift. Built once, then left to fall.
  function makeSnow() {
    const box = $('snow');
    if (!box || box.childElementCount) return;
    let html = '';
    for (let i = 0; i < 70; i++) {
      const size = 2 + Math.round(Math.random() * 4);
      const left = Math.round(Math.random() * 100);
      const dur = (6 + Math.random() * 12).toFixed(1);
      const delay = (-Math.random() * 18).toFixed(1);
      const sway = Math.round(Math.random() * 60 - 30);
      html += `<span class="flake" style="left:${left}%;width:${size}px;height:${size}px;animation-duration:${dur}s;animation-delay:${delay}s;--sway:${sway}px"></span>`;
    }
    box.innerHTML = html;
  }

  /* ---------- navigation ---------- */
  function renderTabs() {
    const tabs = $('tabs');
    const items = [{ id: 'home', name: 'Home' }].concat(modeRooms().map((r) => ({ id: r.id, name: r.name })));
    tabs.innerHTML = items.map((it) => (
      `<button class="tab${it.id === APP.room ? ' on' : ''}" data-room="${it.id}">${it.name}</button>`
    )).join('');
  }

  function renderHome(view) {
    const tiles = modeRooms().map((r) => (
      `<button class="room-tile" data-room="${r.id}" aria-label="${r.name}"><span class="ico ${ICON[r.id] || 'ico-sound'}" aria-hidden="true"></span><b>${r.name}</b></button>`
    )).join('');
    view.innerHTML = `<section class="room-tiles">${tiles}</section>`;
    if (AT.inboxBadgeSync) AT.inboxBadgeSync();
  }

  function pickerHTML() {
    const all = Object.keys(AT.sections);
    return `<div class="picker chips">${all.map((id) => (
      `<button class="chip${APP.custom.includes(id) ? ' on' : ''}" data-act="pick" data-id="${id}">${AT.sections[id].title}</button>`
    )).join('')}</div>`;
  }

  // Browser Back and Forward move between the picker and the rooms you opened.
  // Each room you open (and the picker) is one step in the browser's history; the address stays the same.
  let fromHistory = false;
  function remember(state) {
    if (fromHistory || !window.history || !history.pushState) return;
    const cur = history.state;
    if (cur && cur.meh && cur.v === state.v && cur.room === state.room && cur.mode === state.mode) return;
    try {
      const st = Object.assign({ meh: 1 }, state);
      if (!cur || !cur.meh) history.replaceState(st, ''); else history.pushState(st, '');
    } catch (e) { /* history blocked: Back just leaves the site, as before */ }
  }
  window.addEventListener('popstate', (e) => {
    const st = e.state;
    if (!st || !st.meh) return;
    fromHistory = true;
    try {
      if (st.v === 'gate') { showGate(); return; }
      if (AT.matchLocked && AT.matchLocked()) {   // a challenge run can't be left with Back either
        AT.toast('Finish your challenge run first.');
        history.pushState({ meh: 1, v: 'room', room: APP.room, mode: APP.mode }, '');
        return;
      }
      if (st.mode) APP.mode = st.mode;
      hideGate();
      renderRoom(st.room);
    } finally { fromHistory = false; }
  });

  // Phone bar: Home opens the house picker; Tools and Training go back to the last room you used there.
  APP.lastRoom = { tools: null, training: null };
  function syncBar() {
    const bar = $('mbar');
    if (!bar) return;
    const gateOpen = $('gate') && !$('gate').hidden;
    const on = gateOpen ? 'home' : APP.room === 'social' || APP.room === 'shop' ? APP.room
      : APP.room === 'home' || roomMode(APP.room) === 'tools' || roomMode(APP.room) === 'training' ? APP.mode : '';
    bar.querySelectorAll('[data-mnav]').forEach((b) => b.classList.toggle('on', b.dataset.mnav === on));
  }
  AT.syncBar = syncBar;
  function barGo(where) {
    if (where === 'home') { showGate(); syncBar(); return; }
    hideGate();
    if (where === 'tools' || where === 'training') {
      APP.mode = where;
      const first = APP.lastRoom[where] || (where === 'training' && roomById('ear') ? 'ear' : (modeRooms()[0] || {}).id) || 'home';
      renderRoom(first);
    } else renderRoom(where);
    window.scrollTo(0, 0);
  }

  // One 'room opened' play record per room per visit (Round 35), so the stats show which rooms people use.
  const roomsSeen = new Set();
  function noteRoom(id) { if (roomsSeen.has(id)) return; roomsSeen.add(id); if (AT.trackEvent) AT.trackEvent('room', { room: id }); }
  function renderRoom(id) {
    try { noteRoom(id); } catch (e) { /* stats never break the page */ }
    // A challenge run keeps the player in Ear training until it ends, since its questions need that screen.
    if (AT.matchLocked && AT.matchLocked() && id !== 'match') { AT.toast('Finish your challenge run first.'); return; }
    // The Challenge room only exists while a challenge is on (or its result is still up).
    const matchGame = AT.matchRoom ? AT.matchRoom() : null;
    if (id === 'match' && !matchGame) id = 'social';
    APP.room = id;
    if (roomMode(id) === 'tools' || roomMode(id) === 'training') APP.lastRoom[roomMode(id)] = id;
    remember({ v: 'room', room: id, mode: APP.mode });
    syncBar();
    document.body.classList.toggle('in-match', id === 'match');   // the Challenge room hides the tabs and the sound bar
    AT.readPalette();
    AT.clearMounts();
    const view = $('view');
    view.innerHTML = '';
    if (id === 'home') {
      renderHome(view);
    } else {
      const room = roomById(id);
      if (!room) { renderRoom('home'); return; }
      // Only Custom Build needs a header, for its window picker. Other rooms start straight away.
      if (id === 'custom') {
        const head = document.createElement('section');
        head.className = 'room-head';
        head.innerHTML = `<div><h2 class="room-title">${room.name}</h2><p class="muted">${room.blurb}</p></div>${pickerHTML()}`;
        view.appendChild(head);
      }
      const grid = document.createElement('div');
      grid.className = 'room-grid' + (id === 'social' ? ' room-grid-social' : '') + (id === 'match' ? ' room-grid-match' : '');
      view.appendChild(grid);
      const secs = id === 'custom' ? APP.custom : id === 'match' ? [matchGame === 'aud' ? 'audiate' : 'ear'] : room.sections;
      if (!secs.length) grid.innerHTML = '<p class="muted empty-room">Nothing here yet. Tap a window above to add it.</p>';
      secs.forEach((s) => AT.mount(s, grid));
      // A window whose title only repeats the room's name (Profile in Profile) drops the title bar.
      grid.querySelectorAll(':scope > details.win').forEach((w) => {
        const t = w.querySelector(':scope > summary');
        if (t && t.textContent.trim().toLowerCase() === room.name.toLowerCase()) w.classList.add('win-notitle');
      });
      // The room's info is a small ⓘ at the top right of its first window (the Challenge room has none).
      const first = grid.querySelector(':scope > .win');
      if (room.guide && first) {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'info-btn';
        btn.dataset.act = 'roomInfo';
        btn.setAttribute('aria-label', 'About ' + room.name);
        btn.setAttribute('aria-expanded', 'false');
        btn.textContent = 'i';
        const pop = document.createElement('div');
        pop.className = 'info-pop';
        pop.hidden = true;
        pop.innerHTML = `<p>${room.guide}</p>`;
        first.classList.add('has-info');
        first.appendChild(btn);
        first.querySelector('.body').before(pop);
      }
    }
    $('roomName').textContent = id === 'home' ? 'Home' : roomById(id).name;
    renderTabs();
    AT.refresh();
  }

  function togglePick(id) {
    if (APP.custom.includes(id)) APP.custom = APP.custom.filter((x) => x !== id);
    else APP.custom = APP.custom.concat([id]);
    renderRoom('custom');
  }

  /* ---------- share links ---------- */
  function collectState() {
    const sections = {};
    Object.keys(AT.sections).forEach((id) => {
      const d = AT.sections[id];
      if (d.serialize) sections[id] = AT.safe(() => d.serialize());
    });
    return { v: 1, room: APP.room === 'home' ? 'sound' : APP.room === 'match' ? 'ear' : APP.room, master: APP.master, custom: APP.custom, sections };
  }

  function toHex(obj) {
    const bytes = new TextEncoder().encode(JSON.stringify(obj));
    let out = '';
    bytes.forEach((b) => { out += b.toString(16).padStart(2, '0'); });
    return out;
  }

  function fromHex(hex) {
    if (!/^[0-9a-f]+$/i.test(hex) || hex.length % 2) throw new Error('bad preset');
    const bytes = new Uint8Array(hex.length / 2);
    for (let i = 0; i < bytes.length; i++) bytes[i] = parseInt(hex.substr(i * 2, 2), 16);
    return JSON.parse(new TextDecoder().decode(bytes));
  }

  function shareLink() {
    const base = location.href.split('#')[0];
    return base + '#preset-' + toHex(collectState());
  }

  function openShare() {
    $('shareText').value = shareLink();
    $('shareBox').hidden = false;
    $('shareText').select();
  }

  function applyPreset(o) {
    if (AT.matchLocked && AT.matchLocked()) return;   // a preset would reset the settings a challenge run is using
    if (!o || o.v !== 1) throw new Error('unknown preset version');
    // Links never change the reader's theme, account or profile. They only set up the rooms and tones.
    setMaster(o.master === 'piano' || o.master === 'meow' ? o.master : 'wave');
    AT.haltAll();
    Object.keys(o.sections || {}).forEach((id) => {
      const d = AT.sections[id];
      if (d && d.restore) AT.safe(() => d.restore(o.sections[id]));
    });
    if (Array.isArray(o.custom)) {
      APP.custom = o.custom.filter((id) => AT.sections[id]);
      if (!APP.custom.length) APP.custom = DEFAULT_CUSTOM.slice();
    }
    const room = roomById(o.room) ? o.room : 'sound';
    if (!APP.mode) APP.mode = roomMode(room) === 'both' ? 'tools' : roomMode(room);
    hideGate();
    renderRoom(room);
  }

  function loadFromHash() {
    const h = location.hash || '';
    if (h.indexOf('#preset-') !== 0) return false;
    try {
      applyPreset(fromHex(h.slice('#preset-'.length)));
      AT.toast('Preset loaded');
      return true;
    } catch (e) {
      console.error(e);
      AT.toast("That preset link didn't load");
      return false;
    }
  }

  /* ---------- global controls ---------- */
  function haltAll() {
    if (AT.matchLocked && AT.matchLocked()) { AT.toast('A challenge run cannot be stopped. It ends on its own.'); return; }
    AT.haltAll();
    AT.refresh();
    AT.toast('Everything halted');
  }

  function deleteAll() {
    if (AT.matchLocked && AT.matchLocked()) { AT.toast('Finish your challenge run first.'); return; }
    AT.haltAll();
    Object.keys(AT.sections).forEach((id) => {
      const d = AT.sections[id];
      if (d.reset) AT.safe(() => d.reset());
    });
    APP.custom = DEFAULT_CUSTOM.slice();
    renderRoom(APP.room);
    AT.toast('Cleared');
  }

  /* ---------- settings menu and feedback ---------- */
  function toggleMenu(force) {
    const menu = $('menu');
    const open = typeof force === 'boolean' ? force : menu.hidden;
    if (open) placeMenu();
    menu.hidden = !open;
    $('menuBtn').setAttribute('aria-expanded', String(open));
  }

  // The menu lives at the top of the page and is fixed under the Settings button.
  function placeMenu() {
    const r = $('menuBtn').getBoundingClientRect();
    const m = $('menu');
    m.style.top = (r.bottom + 8) + 'px';
    m.style.right = window.innerWidth > 720 ? Math.max(8, window.innerWidth - r.right) + 'px' : '';
  }

  // Default sound: Wave or Piano for every section. Changing it clears the sections' own switches.
  // Daily streak: how many days in a row you used a tool or training on this device. Just opening the site does not count.
  const dayKey = (d) => d.getFullYear() + '-' + (d.getMonth() + 1) + '-' + d.getDate();
  // Streak rule (same as the server's): it only breaks after 24 hours with no activity. The first activity
  // on a new day, within 24 hours of the last one, adds one. Older saved streaks have no time: they count as
  // last active at the end of their day.
  const STREAK_WINDOW = 24 * 3600 * 1000;
  function streakState() {
    let s = { last: '', count: 0 };
    try { s = Object.assign(s, JSON.parse(localStorage.getItem('tonewright.streak')) || {}); } catch (e) { /* storage blocked */ }
    if (!s.lastAt && s.last) { const [y, m, d] = s.last.split('-').map(Number); s.lastAt = new Date(y, m - 1, d, 23, 59).getTime(); }
    return s;
  }
  function bumpStreak() {
    const s = streakState();
    const now = Date.now(), today = dayKey(new Date());
    if (!s.lastAt || now - s.lastAt > STREAK_WINDOW) s.count = 1;
    else if (s.last !== today) s.count += 1;
    s.last = today; s.lastAt = now; s.expiresAt = now + STREAK_WINDOW;
    try { localStorage.setItem('tonewright.streak', JSON.stringify(s)); } catch (e) { /* not saved, still shown */ }
    return s.count;
  }

  // The streak you have. It stays alive through today, so the splash shows yesterday's count until you use something today.
  function shownStreak() {
    const s = streakState();
    return s.lastAt && Date.now() - s.lastAt <= STREAK_WINDOW ? s.count : 0;
  }
  // Like Snapchat's hourglass: shown when the streak runs out within 6 hours unless you play something.
  function streakAtRisk() {
    const s = streakState();
    const left = s.lastAt ? s.lastAt + STREAK_WINDOW - Date.now() : 0;
    return s.count > 0 && left > 0 && left <= 6 * 3600 * 1000;
  }
  function renderSplashStreak() {
    const line = $('splashStreak');
    if (!line) return;
    const risk = streakAtRisk();
    line.innerHTML = (risk ? '<span class="streak-hourglass" role="img" aria-label="Streak running out" title="Your streak runs out soon. Play anything to keep it.">⏳</span>' : '')
      + `<span class="streak-fire${risk ? ' at-risk' : ''}"><img src="img/icon-streak.png" alt=""><b>${shownStreak()}</b></span>`;
  }
  // Called whenever a tone plays or a mic starts. The first one each day counts the day toward the streak and credits today's XP.
  // Activity is reported at most every 10 minutes (and on each new day), so the 24-hour window always
  // runs from your latest play, not just the first one of the day.
  let usedDay = '', usedAt = 0;
  AT.markUse = () => {
    const today = dayKey(new Date());
    if (usedDay === today && Date.now() - usedAt < 10 * 60 * 1000) return;
    usedDay = today;
    usedAt = Date.now();
    bumpStreak();
    // Signed in: the account's streak (same on every device) replaces this device's count first,
    // so today's XP is credited with the right streak.
    const finish = () => {
      if (AT.creditDay) AT.creditDay();
      renderSplashStreak();
      // The streak and anything it unlocks show on the profile straight away.
      AT.refresh();
    };
    if (AT.syncStreak) AT.syncStreak(true).then(finish, finish); else finish();
  };
  // One-time streak reset (Dec 14, 2026): every player who had a streak starts again at 12, with 24 hours from
  // their next visit. Accounts were reset on the server; this does the same for players without one.
  (function resetTo12() {
    try {
      if (localStorage.getItem('meh.streakReset12')) return;
      localStorage.setItem('meh.streakReset12', '1');
      const s = JSON.parse(localStorage.getItem('tonewright.streak') || 'null');
      if (!s || !(s.count > 0 || s.lastAt || s.last)) return;   // never played: nothing to reset
      const now = Date.now();
      localStorage.setItem('tonewright.streak', JSON.stringify({ ...s, count: 12, longest: Math.max(12, s.longest || 0), last: dayKey(new Date()), lastAt: now, expiresAt: now + STREAK_WINDOW }));
    } catch (e) { /* storage blocked */ }
  })();
  AT.renderSplashStreak = renderSplashStreak;
  AT.streakNow = () => shownStreak();

  // Hard reset (Settings): drop the cached copies of this site's files, then reload. Progress, account and settings stay on this device.
  async function hardReset() {
    toggleMenu(false);
    if (AT.toast) AT.toast('Reloading fresh copies of the site...');
    try {
      if (window.caches) for (const k of await caches.keys()) await caches.delete(k);
      if (navigator.serviceWorker) for (const r of await navigator.serviceWorker.getRegistrations()) await r.unregister();
    } catch (e) { /* not available here: the reload still runs */ }
    const urls = [location.href, ...[...document.querySelectorAll('script[src], link[rel="stylesheet"][href], img[src]')].map((el) => el.src || el.href)];
    await Promise.all([...new Set(urls)].map((u) => fetch(u, { cache: 'reload', credentials: 'same-origin' }).catch(() => {})));
    location.reload();
  }

  // Splash: the streak line. Tapping the logo lifts it, and the picker opens.
  function showSplash() {
    const el = $('splash');
    if (!el) return;
    renderSplashStreak();
    // The hint waits 5 seconds on this screen, unless the logo is pressed first.
    const hint = document.querySelector('.splash-hint');
    if (hint) { hint.classList.remove('on'); setTimeout(() => { if (!el.hidden) hint.classList.add('on'); }, 5000); }
    const logo = $('splashLogo');
    if (logo) logo.addEventListener('click', () => {
      const from = logo.querySelector('img').getBoundingClientRect();
      el.hidden = true;
      openGate(from);
      logo.blur();
    }, { once: true });
  }

  // A copy of the logo that glides from one spot to another, so it looks like it slides into place.
  function flyLogo(from, to, dur) {
    const img = document.createElement('img');
    img.src = 'img/meh-logo.png';
    img.alt = '';
    img.className = 'fly-logo';
    document.body.appendChild(img);
    const box = (r) => ({ left: r.left + 'px', top: r.top + 'px', width: r.width + 'px', height: r.height + 'px' });
    const anim = img.animate([box(from), box(to)], { duration: dur, easing: 'cubic-bezier(.2,.8,.2,1)', fill: 'forwards' });
    anim.onfinish = () => img.remove();
    return anim;
  }

  // The picker: the logo lifts to the top, then Tools and Training rise up and Shop and Profile slide in from the sides.
  function openGate(from) {
    const gate = $('gate');
    const gl = $('gateLogo');
    if (!gate || !gl) return;
    gate.classList.remove('leaving');
    gate.hidden = false;
    gate.classList.add('show');
    remember({ v: 'gate' });
    if (AT.syncBar) AT.syncBar();
    gl.classList.add('hold');
    const to = gl.getBoundingClientRect();
    if (from && from.width) flyLogo(from, to, 720);
    setTimeout(() => gl.classList.remove('hold'), 720);
  }
  function showGate() { openGate($('brandLogo').getBoundingClientRect()); }
  function hideGate() {
    setTimeout(() => { if (AT.syncBar) AT.syncBar(); }, 0);
    const gate = $('gate');
    if (!gate) return;
    gate.hidden = true;
    gate.classList.remove('show', 'leaving');
  }

  // Any choice moves the logo to the top left, where it normally sits, and fades the picker out.
  // Other sections can open a room (for example, the profile's Edit public profile button).
  AT.openRoom = (id) => { if (roomById(id)) renderRoom(id); };
  AT.roomNow = () => APP.room;

  function chooseGate(pick) {
    if (pick === 'tools' || pick === 'training') APP.mode = pick;
    else if (!APP.mode) APP.mode = 'tools';
    renderRoom(pick === 'shop' || pick === 'profile' || pick === 'social' || pick === 'faq' ? pick : 'home');
    const gate = $('gate');
    const brand = $('brandLogo');
    const from = $('gateLogo').getBoundingClientRect();
    const to = brand.getBoundingClientRect();
    // The header logo stays hidden while the copy flies to it, so there is only one face on screen.
    brand.classList.add('fly-hide');
    gate.classList.add('leaving');
    flyLogo(from, to, 650);
    setTimeout(() => { hideGate(); brand.classList.remove('fly-hide'); }, 650);
  }

  // Web3Forms takes the form as a POST. The honeypot checkbox stays hidden, so real people never tick it.
  function sendFeedback(e) {
    e.preventDefault();
    const form = e.currentTarget;
    if (form.botcheck.checked) return;
    if (WEB3FORMS_KEY.indexOf('YOUR_') === 0) { AT.toast('Feedback is not connected yet'); return; }
    const data = new FormData(form);
    data.set('access_key', WEB3FORMS_KEY);
    data.set('subject', 'MEH feedback');
    data.set('from_name', 'MEH');
    AT.toast('Sending…');
    fetch('https://api.web3forms.com/submit', { method: 'POST', body: data })
      .then((r) => r.json())
      .then((j) => {
        if (j && j.success) { form.reset(); AT.toast('Thanks, feedback sent'); }
        else AT.toast('Could not send. Try again in a moment.');
      })
      .catch(() => AT.toast('Could not send. Check your connection.'));
  }

  // Tool windows and other drop-downs slide open and shut from their title bar.
  function initDropdowns() {
    const reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    document.addEventListener('click', (e) => {
      const sum = e.target.closest && e.target.closest('summary');
      if (!sum || !sum.parentElement || sum.parentElement.tagName !== 'DETAILS') return;
      // Tool windows always stay open: their title bar is a heading, not a dropdown.
      if (sum.parentElement.classList.contains('win')) { e.preventDefault(); return; }
      if (reduce) return;
      const d = sum.parentElement;
      e.preventDefault();
      if (d._anim) { d._anim.cancel(); d._anim = null; }
      const closing = d.open;
      const from = d.offsetHeight;
      if (!closing) d.open = true;
      const to = closing ? sum.offsetHeight : d.offsetHeight;
      // overflow: clip with a margin keeps the box shadow whole while the panel slides.
      d.style.overflow = 'clip';
      d.style.overflowClipMargin = '18px';
      const anim = d.animate(
        [{ height: from + 'px', opacity: closing ? 1 : 0.4 }, { height: to + 'px', opacity: closing ? 0.4 : 1 }],
        { duration: 240, easing: 'cubic-bezier(.2,.8,.2,1)' }
      );
      d._anim = anim;
      anim.onfinish = () => { if (closing) d.open = false; d.style.overflow = ''; d.style.overflowClipMargin = ''; d._anim = null; };
      anim.oncancel = () => { d.style.overflow = ''; d.style.overflowClipMargin = ''; };
    });
  }

  /* ---------- keybinds ---------- */
  const KEY_DEFAULTS = { halt: 'Escape', replay: 'r' };
  let keys = Object.assign({}, KEY_DEFAULTS);
  try { keys = Object.assign(keys, JSON.parse(localStorage.getItem('meh.keys')) || {}); } catch (e) { /* storage blocked: defaults */ }
  let listening = null;   // which action is waiting for a new key
  const keyFromEvent = (e) => (e.key.length === 1 ? e.key.toLowerCase() : e.key);
  const keyText = (k) => (!k ? 'Not set' : k === ' ' ? 'Space' : k.length === 1 ? k.toUpperCase() : k);

  // Note, chord and scale keys play from middle C (C4).
  const NOTE_LABELS = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
  const KEY_GROUPS = [
    { name: 'Notes', items: NOTE_LABELS.map((n, i) => ['note:' + i, n]) },
    { name: 'Chords', items: AT.T.CHORDS.map((c) => ['chord:' + c.id, c.name]) },
    { name: 'Scales', items: AT.T.SCALES.map((s) => ['scale:' + s.id, s.name]) }
  ];
  function keyListsHTML() {
    return KEY_GROUPS.map((g) => `<details class="keys-sub"><summary>${g.name}</summary>` +
      g.items.map(([id, label]) => `<div class="keyrow"><span>${label}</span><button class="btn sm" data-key="${id}"></button></div>`).join('') +
      '</details>').join('');
  }

  // Plays the note, chord or scale that a key is bound to.
  function playKey(id) {
    AT.ensureAudio();
    const T = AT.T;
    const t0 = AT.ctx.currentTime + 0.02;
    const [kind, ref] = id.split(':');
    if (kind === 'note') { AT.voice('keys', AT.hzFromMidi(60 + Number(ref)), t0, 1.2, 0.2); return; }
    if (kind === 'chord') {
      const c = T.CHORDS.find((x) => x.id === ref);
      if (c) T.chordHz(AT.hzFromMidi(60), c, false).forEach((hz) => AT.voice('keys', hz, t0, 1.8, 0.12));
      return;
    }
    if (kind === 'scale') {
      const sc = T.SCALES.find((x) => x.id === ref);
      if (sc) T.scaleOffsets(sc.steps).forEach((semi, i) => AT.voice('keys', AT.hzFromMidi(60 + semi), t0 + i * 0.3, 0.3, 0.18));
    }
  }
  function saveKeys() {
    try { localStorage.setItem('meh.keys', JSON.stringify(keys)); } catch (e) { /* not saved */ }
  }
  function renderKeys() {
    document.querySelectorAll('[data-key]').forEach((b) => {
      b.textContent = listening === b.dataset.key ? 'Press a key…' : keyText(keys[b.dataset.key]);
      b.classList.toggle('on', listening === b.dataset.key);
    });
  }
  document.addEventListener('keydown', (e) => {
    if (listening) {
      e.preventDefault();
      if (e.key !== 'Escape') { keys[listening] = keyFromEvent(e); saveKeys(); }
      listening = null;
      renderKeys();
      return;
    }
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.target.closest && e.target.closest('input, textarea, select, [contenteditable]')) return;
    const k = keyFromEvent(e);
    if (k === keys.halt) { e.preventDefault(); $('haltAll').click(); }
    else if (k === keys.replay) {
      const again = document.querySelector('[data-act="replay"]');
      if (again) { e.preventDefault(); again.click(); }
    }
    else {
      const id = Object.keys(keys).find((a) => a.indexOf(':') > 0 && keys[a] === k);
      if (id) { e.preventDefault(); playKey(id); }
    }
  });

  function bind() {
    initDropdowns();
    // Easter egg: tapping the MEH face on the house screen makes it look mad for a second.
    const gateFace = $('gateLogo');
    if (gateFace) {
      let madTimer = null;
      gateFace.addEventListener('click', () => {
        if (!gateFace.dataset.normal) gateFace.dataset.normal = gateFace.getAttribute('src');
        gateFace.setAttribute('src', 'img/emote-mad.png');
        clearTimeout(madTimer);
        madTimer = setTimeout(() => gateFace.setAttribute('src', gateFace.dataset.normal), 1000);
      });
    }
    $('menuBtn').addEventListener('click', (e) => { e.stopPropagation(); toggleMenu(); });
    // FAQ lives in Settings: close the menu and open the FAQ room.
    const faqBtn = $('faqBtn');
    if (faqBtn) faqBtn.addEventListener('click', () => { toggleMenu(false); AT.openRoom('faq'); });
    const hardBtn = $('hardResetBtn');
    if (hardBtn) hardBtn.addEventListener('click', hardReset);
    $('menu').addEventListener('click', (e) => e.stopPropagation());
    document.addEventListener('click', () => toggleMenu(false));
    $('feedbackForm').addEventListener('submit', sendFeedback);

    document.addEventListener('click', (e) => {
      const halt = e.target.closest('[data-halt]');
      if (halt) {
        if (AT.matchLocked && AT.matchLocked()) { AT.toast('A challenge run cannot be stopped. It ends on its own.'); return; }
        AT.halt(halt.dataset.halt); AT.refresh(); return;
      }
      const room = e.target.closest('[data-room]');
      if (room) {
        // Social needs an account. Until you are signed in, it opens your profile, where you make one.
        const needsAccount = room.dataset.room === 'social' && AT.account && !AT.account.state.user;
        renderRoom(needsAccount ? 'profile' : room.dataset.room);
        return;
      }
      const act = e.target.closest('[data-act]');
      if (!act) return;
      const a = act.dataset.act;
      if (a === 'pick') togglePick(act.dataset.id);
      else if (a === 'enable') enableSound(act);
      else if (a === 'gate') showGate();
      else if (a === 'gatePick') chooseGate(act.dataset.pick);
      else if (a === 'haltAllM') { const h = $('haltAll'); if (h) h.click(); }
      else if (a === 'roomInfo') {
        const pop = act.parentElement.querySelector(':scope > .info-pop');
        if (pop) { pop.hidden = !pop.hidden; act.setAttribute('aria-expanded', String(!pop.hidden)); act.classList.toggle('on', !pop.hidden); }
      }
    });

    $('menu').addEventListener('click', (e) => {
      const kb = e.target.closest('[data-key]');
      if (kb) { listening = kb.dataset.key; renderKeys(); return; }
      if (e.target.closest('[data-key-reset]')) { keys = Object.assign({}, KEY_DEFAULTS); saveKeys(); listening = null; renderKeys(); }
    });
    const fc = $('filterChk');
    if (fc) { fc.checked = AT.filterOn(); fc.addEventListener('change', (e) => AT.setFilter(e.target.checked)); }
    const lists = $('keyLists');
    if (lists) lists.innerHTML = keyListsHTML();
    const kb = $('keysBtn');
    if (kb) kb.addEventListener('click', () => {
      const panel = $('keysPanel');
      const open = panel.hidden;
      panel.hidden = !open;
      kb.setAttribute('aria-expanded', String(open));
    });
    renderKeys();
    AT.renderChip();

    const mbar = $('mbar');
    if (mbar) mbar.addEventListener('click', (e) => { const b = e.target.closest('[data-mnav]'); if (b) barGo(b.dataset.mnav); });
    $('enable').addEventListener('click', () => enableSound());
    $('brandLogo').addEventListener('click', () => showGate());
    $('brandLogo').addEventListener('keydown', (e) => { if (e.key === 'Enter') showGate(); });
    $('haltAll').addEventListener('click', haltAll);
    $('deleteAll').addEventListener('click', deleteAll);
    $('shareBtn').addEventListener('click', openShare);
    $('closeShare').addEventListener('click', () => { $('shareBox').hidden = true; });
    $('copyShare').addEventListener('click', () => {
      const text = $('shareText').value;
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(text).then(() => AT.toast('Link copied'), () => { $('shareText').select(); AT.toast('Select the link and copy it'); });
      } else {
        $('shareText').select();
        AT.toast('Select the link and copy it');
      }
    });
    $('shareBox').addEventListener('click', (e) => { if (e.target === $('shareBox')) $('shareBox').hidden = true; });

    const vol = $('vol');
    vol.value = AT.volume;
    AT.paintRange(vol);
    vol.addEventListener('input', () => AT.setVolume(+vol.value));
    $('themeSel').addEventListener('change', (e) => setTheme(e.target.value));
    // The theme font can be switched off. The plain system font shows instead.
    const fontChk = $('fontChk');
    if (fontChk) {
      let fontOn = true;
      try { fontOn = localStorage.getItem('meh.font') !== '0'; } catch (e) { /* storage blocked: font on */ }
      fontChk.checked = fontOn;
      document.body.classList.toggle('plain-font', !fontOn);
      fontChk.addEventListener('change', () => {
        document.body.classList.toggle('plain-font', !fontChk.checked);
        try { localStorage.setItem('meh.font', fontChk.checked ? '1' : '0'); } catch (e) { /* not saved */ }
      });
    }
    $('masterInstr').addEventListener('change', (e) => setMaster(e.target.value));
    AT.preload && AT.preload();

    let resizeTimer = null;
    window.addEventListener('resize', () => {
      clearTimeout(resizeTimer);
      resizeTimer = setTimeout(() => AT.refresh(), 120);
    });
  }

  // One button turns sound on, and the same button turns it off again.
  let soundOn = false;
  function setSound(on) {
    if (on) {
      AT.ensureAudio({ quiet: true });
      if (AT.ctx && AT.ctx.state === 'suspended') AT.ctx.resume();
      AT.preload && AT.preload();   // fetch the piano now, so the first note is never late
    } else {
      AT.haltAll();
      if (AT.ctx && AT.ctx.state === 'running' && !(AT.matchLocked && AT.matchLocked())) AT.ctx.suspend();
    }
    soundOn = on;
    const top = $('enable');
    if (top) top.textContent = on ? 'Disable sound' : 'Enable sound';
    AT.toast(on ? 'Sound is on' : 'Sound is off');
  }
  function enableSound() { setSound(!soundOn); }

  /* ---------- boot ---------- */
  function boot() {
    AT.readyHooks.push(() => AT.refresh());
    makeBubbles();
    buildThemeSelect();
    $('masterInstr').value = APP.master;
    AT.defInstr = APP.master;
    bind();
    showSplash();
    setTheme(APP.theme);
    if (!loadFromHash()) renderRoom('home');
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})();
