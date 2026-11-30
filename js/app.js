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
    { name: 'More', items: [['blossom', 'Cherry blossom'], ['synth', 'Synthwave'], ['forest', 'Forest'], ['sunflower', 'Sunflower'], ['mono', 'Monochrome']] }
  ];
  const THEMES = THEME_GROUPS.reduce((all, g) => all.concat(g.items), []);

  const ROOMS = [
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
      sections: ['ear'],
      guide: 'Press Start under the answers, then pick the matching answer. Quiz never ends. Speedrun gives you 60 seconds and shows your average answer time. Streak ends on your first miss. Turn on Keyboard mode in Settings to answer with keys, like a rhythm game. Results come with a copy button, and nothing is saved.'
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
      blurb: 'Your stats, badges and friends.',
      sections: ['profile'],
      guide: 'This is a preview. Stats, badges and friends are sample data and nothing is shared yet. Your streak, points and join date are real and stay on this device.'
    },
    {
      id: 'shop', name: 'Shop',
      blurb: 'Spend points on themes.',
      sections: ['shop'],
      guide: 'Points come from your streak and your badges. Buy a theme here, then pick it in Settings. Everything is cosmetic.'
    }
  ];

  const DEFAULT_CUSTOM = [];
  const APP = { room: 'home', theme: 'modern', custom: DEFAULT_CUSTOM.slice(), master: 'wave', mode: null };

  // Two halves of the site. Tools and Training each show only their own rooms, so the page is less crowded.
  const MODE_OF = { sound: 'tools', theory: 'tools', midi: 'tools', custom: 'tools', practice: 'training', ear: 'training', profile: 'both', shop: 'both' };
  const MODE_NAME = { tools: 'Tools', training: 'Training' };
  const roomMode = (id) => MODE_OF[id] || 'both';
  const modeRooms = () => ROOMS.filter((r) => !APP.mode || roomMode(r.id) === 'both' || roomMode(r.id) === APP.mode);

  const $ = (id) => document.getElementById(id);
  const roomById = (id) => ROOMS.find((r) => r.id === id);

  /* ---------- theme ---------- */
  function setTheme(t) {
    if (!THEMES.some(([id]) => id === t)) t = 'modern';
    if (AT.isUnlocked && !AT.isUnlocked(t)) {
      AT.toast('Get this theme in the Shop first.');
      const sel = $('themeSel');
      if (sel) sel.value = APP.theme;
      return;
    }
    APP.theme = t;
    document.body.setAttribute('data-theme', t);
    const sel = $('themeSel');
    if (sel && sel.value !== t) sel.value = t;
    const bubbles = $('bubbles');
    if (bubbles) bubbles.style.display = t === 'aero' ? '' : 'none';
    if (t === 'blossom') makePetals();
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

  /* ---------- navigation ---------- */
  function renderTabs() {
    const tabs = $('tabs');
    const items = [{ id: 'home', name: 'Home' }].concat(modeRooms().map((r) => ({ id: r.id, name: r.name })));
    const switcher = APP.mode ? `<button class="tab switch" data-act="gate">Switch to ${MODE_NAME[APP.mode === 'tools' ? 'training' : 'tools']}</button>` : '';
    tabs.innerHTML = switcher + items.map((it) => (
      `<button class="tab${it.id === APP.room ? ' on' : ''}" data-room="${it.id}">${it.name}</button>`
    )).join('');
  }

  function renderHome(view) {
    const cards = modeRooms().map((r) => {
      return `<button class="room-card" data-room="${r.id}">
        <b>${r.name}</b><span>${r.blurb}</span></button>`;
    }).join('');
    view.innerHTML = `
      <section class="home-hero">
        <h2>Choose a room</h2>
        <p>${APP.mode === 'training' ? 'Start with <b>Ear Training</b>.' : 'New here? Start with <b>Sound Lab</b>.'}</p>
      </section>
      <section class="room-cards">${cards}</section>`;
  }

  function pickerHTML() {
    const all = Object.keys(AT.sections);
    return `<div class="picker chips">${all.map((id) => (
      `<button class="chip${APP.custom.includes(id) ? ' on' : ''}" data-act="pick" data-id="${id}">${AT.sections[id].title}</button>`
    )).join('')}</div>`;
  }

  function renderRoom(id) {
    APP.room = id;
    AT.readPalette();
    AT.clearMounts();
    const view = $('view');
    view.innerHTML = '';
    if (id === 'home') {
      renderHome(view);
    } else {
      const room = roomById(id);
      if (!room) { renderRoom('home'); return; }
      const head = document.createElement('section');
      head.className = 'room-head';
      head.innerHTML = `
        <div>
          <h2 class="room-title">${room.name}</h2>
          <p class="muted">${room.blurb}</p>
        </div>
        ${id === 'custom' ? pickerHTML() : ''}
        <details class="howto"><summary>Info</summary><p>${room.guide}</p></details>`;
      view.appendChild(head);
      const grid = document.createElement('div');
      grid.className = 'room-grid';
      view.appendChild(grid);
      const secs = id === 'custom' ? APP.custom : room.sections;
      if (!secs.length) grid.innerHTML = '<p class="muted empty-room">Nothing here yet. Tap a window above to add it.</p>';
      secs.forEach((s) => AT.mount(s, grid));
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
    return { v: 1, room: APP.room === 'home' ? 'sound' : APP.room, master: APP.master, custom: APP.custom, sections };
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
    if (!o || o.v !== 1) throw new Error('unknown preset version');
    // Links never change the reader's theme, account or profile. They only set up the rooms and tones.
    setMaster(o.master === 'piano' ? 'piano' : 'wave');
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
    $('gate').hidden = true;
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
    AT.haltAll();
    AT.refresh();
    AT.toast('Everything halted');
  }

  function deleteAll() {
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
  // Daily streak: how many days in a row the site was opened on this device.
  const dayKey = (d) => d.getFullYear() + '-' + (d.getMonth() + 1) + '-' + d.getDate();
  function bumpStreak() {
    let s = { last: '', count: 0 };
    try { s = Object.assign(s, JSON.parse(localStorage.getItem('tonewright.streak')) || {}); } catch (e) { /* storage blocked: start fresh */ }
    const today = new Date();
    const yest = new Date(today.getFullYear(), today.getMonth(), today.getDate() - 1);
    if (s.last !== dayKey(today)) s.count = s.last === dayKey(yest) ? s.count + 1 : 1;
    s.last = dayKey(today);
    try { localStorage.setItem('tonewright.streak', JSON.stringify(s)); } catch (e) { /* not saved, still shown */ }
    return s.count;
  }

  // Splash: the logo, the streak, and a tap that fades into the home screen.
  function showSplash() {
    const el = $('splash');
    if (!el) return;
    const n = bumpStreak();
    const line = $('splashStreak');
    if (line) line.textContent = n === 1 ? 'Day 1. Start your streak today.' : n + ' days in a row.';
    const logo = $('splashLogo');
    if (logo) logo.addEventListener('click', () => {
      el.classList.add('out');
      setTimeout(() => { el.hidden = true; if (!APP.mode) showGate(); }, 650);
      logo.blur();
    }, { once: true });
  }

  // Tools or Training. Shown after the splash, and from the Switch button.
  function showGate() { const g = $('gate'); if (g) g.hidden = false; }
  function setMode(m) {
    APP.mode = m === 'training' ? 'training' : 'tools';
    $('gate').hidden = true;
    renderRoom('home');
  }

  function setMaster(v) {
    APP.master = v === 'piano' ? 'piano' : 'wave';
    AT.defInstr = APP.master;
    AT.instr = {};
    $('masterInstr').value = APP.master;
    AT.refresh();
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
      if (!sum || !sum.parentElement || sum.parentElement.tagName !== 'DETAILS' || reduce) return;
      const d = sum.parentElement;
      e.preventDefault();
      if (d._anim) { d._anim.cancel(); d._anim = null; }
      const closing = d.open;
      const from = d.offsetHeight;
      if (!closing) d.open = true;
      const to = closing ? sum.offsetHeight : d.offsetHeight;
      d.style.overflow = 'hidden';
      const anim = d.animate(
        [{ height: from + 'px', opacity: closing ? 1 : 0.4 }, { height: to + 'px', opacity: closing ? 0.4 : 1 }],
        { duration: 240, easing: 'cubic-bezier(.2,.8,.2,1)' }
      );
      d._anim = anim;
      anim.onfinish = () => { if (closing) d.open = false; d.style.overflow = ''; d._anim = null; };
      anim.oncancel = () => { d.style.overflow = ''; };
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
    $('menuBtn').addEventListener('click', (e) => { e.stopPropagation(); toggleMenu(); });
    $('menu').addEventListener('click', (e) => e.stopPropagation());
    document.addEventListener('click', () => toggleMenu(false));
    $('feedbackForm').addEventListener('submit', sendFeedback);

    document.addEventListener('click', (e) => {
      const halt = e.target.closest('[data-halt]');
      if (halt) { AT.halt(halt.dataset.halt); AT.refresh(); return; }
      const room = e.target.closest('[data-room]');
      if (room) { renderRoom(room.dataset.room); return; }
      const act = e.target.closest('[data-act]');
      if (!act) return;
      const a = act.dataset.act;
      if (a === 'pick') togglePick(act.dataset.id);
      else if (a === 'enable') enableSound(act);
      else if (a === 'mode') setMode(act.dataset.mode);
      else if (a === 'gate') showGate();
    });

    $('menu').addEventListener('click', (e) => {
      const kb = e.target.closest('[data-key]');
      if (kb) { listening = kb.dataset.key; renderKeys(); return; }
      if (e.target.closest('[data-key-reset]')) { keys = Object.assign({}, KEY_DEFAULTS); saveKeys(); listening = null; renderKeys(); }
    });
    const lists = $('keyLists');
    if (lists) lists.innerHTML = keyListsHTML();
    renderKeys();
    AT.renderChip();

    $('enable').addEventListener('click', () => enableSound($('enable')));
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
    $('masterInstr').addEventListener('change', (e) => setMaster(e.target.value));
    AT.preload && AT.preload();

    let resizeTimer = null;
    window.addEventListener('resize', () => {
      clearTimeout(resizeTimer);
      resizeTimer = setTimeout(() => AT.refresh(), 120);
    });
  }

  function enableSound(btn) {
    AT.ensureAudio();
    AT.preload && AT.preload();   // fetch the piano now, so the first note is never late
    const el = btn || $('enable');
    if (el) el.textContent = 'Sound on';
    const top = $('enable');
    if (top) top.textContent = 'Sound on';
    AT.toast('Sound is on');
  }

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
