/* Accounts: sign up, sign in, sign out, and saving your progress to the server. Talks to /api/*. */
(function () {
  'use strict';
  const AT = window.AT;
  const B = window.MEH_BALANCE;   // rewards and referral amounts, see js/balance.js
  const esc = AT.esc;
  // The day streak is not here: the account keeps it on the server (AT.syncStreak), so devices can't overwrite each other.
  const KEYS = ['meh.profile', 'meh.joined', 'meh.unlocks', 'meh.xp', 'meh.runxp', 'meh.econ', 'meh.stats', 'meh.theme', 'meh.master', 'meh.keys', 'meh.font'];
  const SAVE_EVERY = 60 * 1000;

  const state = { user: null, mode: 'signup', open: false, busy: false, lastSaved: '', timer: null, root: null, msg: '', referral: null, referOpen: false };

  async function api(path, method, body) {
    const opts = { method: method || 'GET', credentials: 'same-origin', headers: {} };
    if (body !== undefined) { opts.headers['content-type'] = 'application/json'; opts.body = JSON.stringify(body); }
    let res;
    try { res = await fetch('/api/' + path, opts); } catch (e) { return { ok: false, data: { error: 'No connection. Try again.' } }; }
    let data = {};
    try { data = await res.json(); } catch (e) { /* no body */ }
    return { ok: res.ok, status: res.status, data };
  }

  function snapshot() {
    const out = {};
    KEYS.forEach((k) => { try { const v = localStorage.getItem(k); if (v !== null) out[k] = v; } catch (e) { /* blocked */ } });
    return out;
  }

  function writeSnapshot(save) {
    KEYS.forEach((k) => {
      try { if (typeof save[k] === 'string') localStorage.setItem(k, save[k]); } catch (e) { /* blocked */ }
    });
  }

  // Keeps this device and the account in step. Each key is merged on its own: a key this device has changed keeps its
  // new value, and a key it has not changed takes the account's value. So a picture changed on your phone reaches your desktop.
  const BASE_KEY = 'meh.syncBase';   // the progress this device last agreed with the account
  const canon = (o) => JSON.stringify(Object.keys(o).sort().map((k) => [k, o[k]]));
  function syncBase() { try { return JSON.parse(localStorage.getItem(BASE_KEY)) || {}; } catch (e) { return {}; } }
  function mergeSave(server) {
    const local = snapshot(), base = syncBase(), out = {};
    const keys = new Set([...Object.keys(server || {}), ...Object.keys(local), ...Object.keys(base)]);
    keys.forEach((k) => {
      const v = local[k] !== base[k] ? local[k] : (server ? server[k] : undefined);
      if (typeof v === 'string') out[k] = v;
    });
    return out;
  }
  function applySave(data) {
    KEYS.forEach((k) => {
      try { if (typeof data[k] === 'string') localStorage.setItem(k, data[k]); else localStorage.removeItem(k); } catch (e) { /* blocked */ }
    });
  }
  // reload: true on page load. It adopts the merged progress and reloads if anything changed, so every part of the page shows it.
  // The part of your profile other players see: picture, level and published card. The server keeps it so friends can load it.
  function publicSnapshot() {
    try {
      const p = JSON.parse(localStorage.getItem('meh.profile') || '{}');
      return { name: p.display || '', pfp: p.avatarUrl || null, level: AT.myLevel ? AT.myLevel() : 1, published: !!p.published, card: p.published ? (p.pub || null) : null, values: AT.publicValues ? AT.publicValues() : {}, badgeNames: p.published && AT.publicBadges ? AT.publicBadges() : [], joined: AT.memberSince ? AT.memberSince() : '', theme: localStorage.getItem('meh.theme') || '' };
    } catch (e) { return null; }
  }
  async function sync(reload) {
    if (!state.user) return false;
    const got = await api('save');
    if (!got.ok) return false;
    const server = got.data.save || null;
    const merged = mergeSave(server);
    const localChanged = canon(merged) !== canon(snapshot());
    // Send when the progress changed, or when the public snapshot differs from the last one the server got (for example after a picture was set before friends could see it).
    const pub = publicSnapshot();
    const pubJson = JSON.stringify(pub);
    const pubChanged = pubJson !== (localStorage.getItem('meh.pubSent') || '');
    if (canon(merged) !== canon(server || {}) || pubChanged) {
      const r = await api('save', 'POST', { save: merged, pub });
      if (!r.ok) return false;
      // The server held back progress that grew faster than play allows: use its checked copy here too.
      if (r.data.clamped && r.data.save) {
        applySave(r.data.save);
        try { localStorage.setItem(BASE_KEY, JSON.stringify(r.data.save)); } catch (e) { /* blocked */ }
        state.lastSaved = JSON.stringify(r.data.save);
        localStorage.setItem('meh.pubSent', pubJson);
        // Reload once so every part of the page shows the checked numbers (never twice in one visit, so a mismatch can't loop).
        if (!sessionStorage.getItem('meh.clampReload')) { sessionStorage.setItem('meh.clampReload', '1'); location.reload(); }
        return true;
      }
      state.lastSaved = JSON.stringify(merged);
      localStorage.setItem('meh.pubSent', pubJson);
    }
    if (reload) {
      applySave(merged);
      try { localStorage.setItem(BASE_KEY, JSON.stringify(merged)); } catch (e) { /* blocked */ }
      if (localChanged) { sessionStorage.setItem('meh.syncReload', '1'); location.reload(); }
    }
    return true;
  }
  // Uploads progress (merged with the account) every minute and when the page is hidden. Quiet on failure.
  async function push() {
    if (!state.user) return false;
    return sync(false);
  }

  function startAutoSave() {
    stopAutoSave();
    api('heartbeat', 'POST', {});   // friends see a green dot while this is recent
    state.timer = setInterval(() => { push(); refreshInbox(); api('heartbeat', 'POST', {}); }, SAVE_EVERY);
  }
  function stopAutoSave() {
    if (state.timer) clearInterval(state.timer);
    state.timer = null;
  }

  function setLocalName(username, display) {
    try {
      const p = JSON.parse(localStorage.getItem('meh.profile')) || {};
      p.username = username;
      p.display = display || username;
      p.userSet = true;
      localStorage.setItem('meh.profile', JSON.stringify(p));
    } catch (e) { /* storage blocked */ }
  }

  // Sync and sign-out live at the bottom of the profile, out of the sign-in box.
  function renderTools() {
    const box = document.querySelector('[data-role="accountTools"]');
    if (!box) return;
    box.innerHTML = state.user ? `<div class="pf-account-tools-box"><b>Account</b><span class="muted">Your progress saves to your account every minute and when you leave the page.</span><div class="pf-account-btns"><button class="btn sm go" data-act="syncNow" ${state.busy ? 'disabled' : ''}>Sync now</button><button class="btn sm" data-act="signOut" ${state.busy ? 'disabled' : ''}>Sign out</button></div></div>` : '';
  }
  // The one-time referral: once set, it can't be changed.
  function referralHTML() {
    const ref = state.referral || {};
    if (ref.referredBy) return '';
    if (!state.referOpen) return `<div class="pf-account-btns"><button class="btn sm go" data-act="openRefer">Who referred you?</button></div>`;
    return `<form class="refer-form" data-role="referForm">
      <label class="field">Username of the person who referred you<input name="referrer" maxlength="21" placeholder="@username" required autocomplete="off"></label>
      <div class="pf-account-btns"><button class="btn sm go" type="submit" ${state.busy ? 'disabled' : ''}>Submit referral</button><button class="btn sm" type="button" data-act="closeRefer">Cancel</button></div>
    </form>`;
  }
  async function submitRefer(form) {
    state.busy = true; state.msg = 'Working...'; render();
    const name = String(new FormData(form).get('referrer') || '').trim();
    const r = await api('refer', 'POST', { username: name });
    state.busy = false;
    if (r.ok) {
      const refs = (state.referral && state.referral.referrals) || 0;
      state.referral = Object.assign({}, state.referral, { referredBy: r.data.referredBy, referrals: refs });
      state.referOpen = false;
      AT.refXp = B.REFERRAL_XP + refs * B.REFERRAL_XP;
      AT.refBrots = B.REFERRAL_BROTS + refs * B.REFERRAL_BROTS;
      if (AT.renderChip) AT.renderChip();
      state.msg = `Referral saved. You both get ${B.REFERRAL_BROTS} Brots and ${B.REFERRAL_XP} XP.`;
      if (AT.toast) AT.toast(state.msg);
    } else {
      state.msg = (r.data && r.data.error) || 'That did not work. Try again.';
    }
    render();
  }

  function render() {
    renderTools();
    const root = state.root;
    if (!root) return;
    root.hidden = false;
    document.body.classList.toggle('signed-in', !!state.user);
    if (state.user) {
      // Signed in and referred: the box goes, and the profile card is the top of the page.
      if ((state.referral || {}).referredBy) { root.hidden = true; root.innerHTML = ''; return; }
      root.innerHTML = `
        <b>Signed in as @${esc(show(state.user.username))}</b>
        <span>Sign in on a new device to load your saved progress.</span>
        ${referralHTML()}
        ${state.msg ? `<p class="muted" role="status">${esc(state.msg)}</p>` : ''}`;
      return;
    }
    if (!state.open) {
      root.innerHTML = `
        <b>You are using MEH without an account.</b>
        <span>Your streak, XP, Brots and unlocks are saved on this device only. We strongly suggest making an account, so your progress follows you.</span>
        <div class="pf-account-btns">
          <button class="btn sm go" data-act="mode" data-mode="signup">Create account</button>
          <button class="btn sm" data-act="mode" data-mode="login">Sign in</button>
        </div>`;
      return;
    }
    const isSignup = state.mode === 'signup';
    root.innerHTML = `
      <div class="pf-auth-head">
        <b>${isSignup ? 'Create your account' : 'Welcome back'}</b>
        <span>${isSignup
          ? 'Your progress follows you to any device. Your username is public. Your email is optional and is only used for sign-in help.'
          : 'Sign in to load your saved progress on this device.'}</span>
      </div>
      <div class="authseg" role="group" aria-label="Account">
        <button class="authseg-btn${isSignup ? ' on' : ''}" data-act="mode" data-mode="signup" aria-pressed="${isSignup}">Create account</button>
        <button class="authseg-btn${isSignup ? '' : ' on'}" data-act="mode" data-mode="login" aria-pressed="${!isSignup}">Sign in</button>
      </div>
      <form class="pf-auth" data-role="authForm" autocomplete="on">
        <label class="field">@username <input name="username" maxlength="20" required autocomplete="username" placeholder="letters, numbers or _"></label>
        ${isSignup ? '<label class="field">Display name <input name="display" maxlength="64" placeholder="How your name shows (up to 20 characters)"></label>' : '<span></span>'}
        <label class="field">Password <input name="password" type="password" minlength="8" maxlength="200" required autocomplete="${isSignup ? 'new-password' : 'current-password'}" placeholder="${isSignup ? 'At least 8 characters' : ''}"></label>
        ${isSignup ? '<label class="field">Email (optional) <input name="email" type="email" maxlength="254" autocomplete="email"></label>' : '<span></span>'}
        ${isSignup ? birthFields() + agreeBox() : ''}
        <button class="btn go pf-submit" type="submit" ${state.busy ? 'disabled' : ''}>${isSignup ? 'Create account' : 'Sign in'}</button>
      </form>
      ${state.msg ? `<p class="muted" role="status">${esc(state.msg)}</p>` : ''}`;
  }

  // ---- Age and agreement (Round 31; rules in js/legal.js). A neutral question: nothing hints at the right answer.
  const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  function birthFields() {
    const y = new Date().getFullYear();
    let years = '<option value="">Year</option>';
    for (let v = y; v >= y - 100; v--) years += `<option value="${v}">${v}</option>`;
    return `<fieldset class="field birth"><legend>Birth month and year</legend>
      <select name="birthMonth" required aria-label="Birth month"><option value="">Month</option>${MONTHS.map((m, i) => `<option value="${i + 1}">${m}</option>`).join('')}</select>
      <select name="birthYear" required aria-label="Birth year">${years}</select></fieldset>`;
  }
  function agreeBox() {
    return `<label class="chk agree"><input type="checkbox" name="agree" required><span>I agree to the <a href="terms.html" target="_blank" rel="noopener">Terms of Service</a> and have read the <a href="privacy.html" target="_blank" rel="noopener">Privacy Policy</a>. If I am under 18, a parent or guardian has agreed too.</span></label>`;
  }
  // Someone who answered younger than 13 can't simply try again with another year for a day, and nothing more is
  // recorded from this device (COPPA).
  const AGE_BLOCK = 'meh.ageBlock';
  function ageBlocked() { try { return Date.now() - Number(localStorage.getItem(AGE_BLOCK) || 0) < 864e5; } catch (e) { return false; } }
  function markUnder13() {
    try { localStorage.setItem(AGE_BLOCK, String(Date.now())); } catch (e) { /* storage blocked */ }
    if (AT.setStatsOptOut) AT.setStatsOptOut(true);
  }

  async function signUp(form) {
    if (ageBlocked()) return "Sorry, you can't make a MEH account right now.";
    const f = new FormData(form);
    const username = String(f.get('username') || '').trim().toLowerCase();
    const display = String(f.get('display') || '').trim() || username;
    const r = await api('signup', 'POST', {
      username, display, password: String(f.get('password') || ''), email: String(f.get('email') || '').trim(),
      birthMonth: Number(f.get('birthMonth')), birthYear: Number(f.get('birthYear')), agree: f.get('agree') ? AT.legal.TERMS_VERSION : ''
    });
    if (r.data && r.data.under) markUnder13();
    if (!r.ok) return r.data.error || 'Could not create the account.';
    state.user = r.data.user;
    setLocalName(state.user.username, state.user.display);
    state.lastSaved = '';
    await push();      // keep the progress already on this device
    sessionStorage.setItem('meh.afterLogin', '1');
    location.reload(); // the profile module reads the new name on load
    return 'Account created. Your progress is saved.';
  }

  async function signIn(form) {
    const f = new FormData(form);
    const r = await api('login', 'POST', {
      username: String(f.get('username') || '').trim().toLowerCase(), password: String(f.get('password') || '')
    });
    if (!r.ok) return r.data.error || 'Could not sign in.';
    state.user = r.data.user;
    // A password that is now too common: ask for a new one once the page settles (it may reload first).
    try { if (r.data.weakPassword) sessionStorage.setItem('meh.weakPw', '1'); } catch (e) { /* blocked */ }
    const got = await api('save');
    const saved = got.ok && got.data.save;
    if (saved) {
      const same = JSON.stringify(snapshot()) === JSON.stringify(saved);
      if (!same && !window.confirm('Load the saved progress from this account? It replaces the progress on this device.')) {
        await api('logout', 'POST');
        state.user = null;
        return 'Signed out. Your saved progress is untouched.';
      }
      writeSnapshot(saved);
      setLocalName(state.user.username, state.user.display);
      sessionStorage.setItem('meh.afterLogin', '1');
      location.reload();
      return 'Loading your progress.';
    }
    state.lastSaved = '';
    await push();
    startAutoSave();
    return 'Signed in. Your progress is saved to this account.';
  }

  async function signOut() {
    await push();
    await api('logout', 'POST');
    const wasAdmin = previewFlag();
    state.user = null;
    state.lastSaved = '';
    stopAutoSave();
    setBadge(0);
    try { localStorage.removeItem('meh.tester'); } catch (e) { /* blocked */ }
    if (wasAdmin) { try { localStorage.removeItem(PREVIEW_KEY); } catch (e) { /* blocked */ } location.reload(); }
    return 'Signed out. Progress stays on this device.';
  }

  // Coming back from Discord: /?discord=linked (or why it did not work). Say so once, then tidy the address.
  function discordReturn() {
    let q;
    try { q = new URLSearchParams(location.search).get('discord'); } catch (e) { return; }
    if (!q) return;
    const say = {
      linked: 'Discord linked.', cancelled: 'Discord linking was cancelled.', expired: 'That Discord link timed out. Try again.',
      taken: 'That Discord is already linked to another MEH account.', signin: 'Sign in first, then link Discord.',
      off: 'Discord linking is not switched on yet.', failed: 'Discord did not answer. Try again in a minute.'
    }[q];
    try { history.replaceState(null, '', location.pathname + location.hash); } catch (e) { /* old browser */ }
    if (!say) return;
    setTimeout(() => { if (AT.toast) AT.toast(say); if (q === 'linked' && AT.openRoom) AT.openRoom('profile'); }, 600);
  }
  discordReturn();

  async function refresh() {
    const r = await api('me');
    if (!r.ok && r.status !== 401) return;   // network trouble: keep what we had
    state.user = r.ok && r.data.user ? r.data.user : null;
    const ref = (r.ok && r.data.referral) || {};
    state.referral = state.user ? ref : null;
    // Referral XP and Brots: one share for being referred, and one share for each person you referred.
    AT.refXp = state.user ? (ref.referredBy ? B.REFERRAL_XP : 0) + (Number(ref.referrals) || 0) * B.REFERRAL_XP : 0;
    AT.refBrots = state.user ? (ref.referredBy ? B.REFERRAL_BROTS : 0) + (Number(ref.referrals) || 0) * B.REFERRAL_BROTS : 0;
    // How many people you referred. The Leader badge and the Referrals stat read this.
    AT.refCount = state.user ? (Number(ref.referrals) || 0) : 0;
    // Referrals made before the launch event ended. The Prelude badge reads this.
    AT.preludeCount = state.user ? (Number(ref.prelude) || 0) : 0;
    // The one-time Discord bonus. Kept after unlinking, never paid twice (the server records it).
    AT.discordBrots = state.user && r.data.discordBonus ? B.DISCORD_BROTS : 0;
    // The account's day streak replaces this device's copy (signed in only).
    if (state.user) AT.syncStreak(false).then(() => { if (AT.renderChip) AT.renderChip(); }, () => {});
    // Linked Discord (the server is the only source, so the Discord Linked badge can't be faked).
    if (AT.setDiscord) AT.setDiscord(state.user ? r.data.discord || null : null);
    // Tester is a role the server gives. The Tester badge reads this flag.
    try { if (state.user && state.user.tester) localStorage.setItem('meh.tester', '1'); else localStorage.removeItem('meh.tester'); } catch (e) { /* storage blocked */ }
    if (AT.renderChip) AT.renderChip();
    const isAdmin = !!(state.user && state.user.admin);
    const wasAdmin = previewFlag();
    try { if (isAdmin) localStorage.setItem(PREVIEW_KEY, '1'); else localStorage.removeItem(PREVIEW_KEY); } catch (e) { /* storage blocked */ }
    if (wasAdmin !== isAdmin) { location.reload(); return; }
    if (state.user) { startAutoSave(); refreshInbox(); }
    if (state.user && r.data.needsTerms) termsPrompt();
    if (state.user) { let w = null; try { w = sessionStorage.getItem('meh.weakPw'); } catch (e) { /* blocked */ } if (w) passwordPrompt(); }
    renderDataTools();
    render();
  }

  // ---- Existing accounts agree to the current Terms and give an age group (Round 31). It can't be skipped: the
  // other way out is signing out, and the site keeps working without an account.
  function termsPrompt() {
    if (document.querySelector('.legal-backdrop')) return;
    const wrap = document.createElement('div');
    wrap.className = 'legal-backdrop';
    wrap.innerHTML = `<form class="legal-card" role="dialog" aria-modal="true" aria-labelledby="legalTitle">
      <h2 id="legalTitle">Before you keep going</h2>
      <p>We've put our Terms of Service and Privacy Policy in place. Please read them, tell us your birth month and year (we keep only your age group, never the date), and agree to keep using your account.</p>
      ${birthFields()}${agreeBox()}
      <p class="muted" data-role="legalMsg" role="status"></p>
      <div class="legal-btns"><button class="btn go" type="submit">Agree and continue</button><button class="btn" type="button" data-act="legalOut">Sign out instead</button></div>
    </form>`;
    document.body.appendChild(wrap);
    const form = wrap.querySelector('form');
    const msg = wrap.querySelector('[data-role="legalMsg"]');
    wrap.querySelector('[data-act="legalOut"]').addEventListener('click', async () => { wrap.remove(); await signOut(); render(); renderDataTools(); });
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const f = new FormData(form);
      msg.textContent = 'Saving...';
      const r = await api('agree', 'POST', { birthMonth: Number(f.get('birthMonth')), birthYear: Number(f.get('birthYear')), agree: f.get('agree') ? AT.legal.TERMS_VERSION : '' });
      if (r.ok && r.data.deleted) { markUnder13(); wrap.remove(); state.user = null; alert(r.data.message); location.reload(); return; }
      if (!r.ok) { msg.textContent = r.data.error || 'Could not save. Try again.'; return; }
      wrap.remove();
      AT.toast('Thanks. You are all set.');
    });
    const first = form.querySelector('select'); if (first) first.focus();
  }

  // ---- Change password. The form is shared by Settings and the weak-password prompt.
  function passwordForm(note) {
    return `<form class="pw-form" data-role="pwForm">
      ${note ? `<p>${note}</p>` : ''}
      <label class="field">Current password <input name="current" type="password" required autocomplete="current-password"></label>
      <label class="field">New password <input name="next" type="password" minlength="8" maxlength="200" required autocomplete="new-password" placeholder="At least 8 characters, not a common one"></label>
      <div class="legal-btns"><button class="btn go" type="submit">Change password</button>${note ? '<button class="btn" type="button" data-act="pwLater">Later</button>' : ''}</div>
      <p class="muted" data-role="pwMsg" role="status"></p>
    </form>`;
  }
  function wirePasswordForm(form, done) {
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const f = new FormData(form);
      const m = form.querySelector('[data-role="pwMsg"]');
      m.textContent = 'Saving...';
      const r = await api('account/password', 'POST', { current: String(f.get('current') || ''), next: String(f.get('next') || '') });
      if (!r.ok) { m.textContent = r.data.error || 'Could not change it. Try again.'; return; }
      try { sessionStorage.removeItem('meh.weakPw'); } catch (err) { /* blocked */ }
      form.reset();
      m.textContent = 'Password changed. Other devices were signed out.';
      if (done) done();
    });
  }
  function passwordPrompt() {
    if (document.querySelector('.legal-backdrop')) { setTimeout(passwordPrompt, 800); return; }
    const wrap = document.createElement('div');
    wrap.className = 'legal-backdrop';
    wrap.innerHTML = `<div class="legal-card" role="dialog" aria-modal="true" aria-labelledby="pwTitle"><h2 id="pwTitle">Time for a stronger password</h2>
      ${passwordForm('Your password is one of the most common passwords, so it is easy for others to guess. Please pick a new one.')}</div>`;
    document.body.appendChild(wrap);
    const form = wrap.querySelector('form');
    const close = () => { try { sessionStorage.removeItem('meh.weakPw'); } catch (e) { /* blocked */ } wrap.remove(); };
    wrap.querySelector('[data-act="pwLater"]').addEventListener('click', close);
    wirePasswordForm(form, () => { setTimeout(() => { wrap.remove(); AT.toast('Password changed.'); }, 900); });
    form.querySelector('input').focus();
  }

  // ---- Your data: download it, or delete the account (Settings, under Privacy).
  function renderDataTools() {
    const box = document.getElementById('acctData');
    if (!box) return;
    if (!state.user) { box.innerHTML = '<p class="muted">Signed in, you can download or delete your account data here. Without an account, everything is in this browser: clear the site data or use Delete all.</p>'; return; }
    box.innerHTML = `<p><b>Your account data</b></p>
      <div class="legal-btns"><a class="btn sm" href="/api/account" download>Download my data</a><button class="btn sm" type="button" data-act="pwAcct">Change password</button><button class="btn sm warn" type="button" data-act="delAcct">Delete my account</button></div>
      <div data-role="pwBox" hidden>${passwordForm('')}</div>
      <form class="del-acct" data-role="delForm" hidden>
        <p>This deletes your account, progress saved to it, friends, challenges, inbox and the records linked to it. It can't be undone.</p>
        <label class="field">Password <input name="password" type="password" required autocomplete="current-password"></label>
        <label class="field">Type DELETE <input name="confirm" required autocomplete="off"></label>
        <button class="btn warn" type="submit">Delete forever</button>
        <p class="muted" data-role="delMsg" role="status"></p>
      </form>`;
    box.querySelector('[data-act="pwAcct"]').addEventListener('click', () => { const b = box.querySelector('[data-role="pwBox"]'); b.hidden = !b.hidden; });
    wirePasswordForm(box.querySelector('[data-role="pwForm"]'));
    box.querySelector('[data-act="delAcct"]').addEventListener('click', () => { const f = box.querySelector('[data-role="delForm"]'); f.hidden = !f.hidden; });
    box.querySelector('[data-role="delForm"]').addEventListener('submit', async (e) => {
      e.preventDefault();
      const f = new FormData(e.target);
      const m = box.querySelector('[data-role="delMsg"]');
      m.textContent = 'Deleting...';
      const r = await api('account/delete', 'POST', { password: String(f.get('password') || ''), confirm: String(f.get('confirm') || '').trim() });
      if (!r.ok) { m.textContent = r.data.error || 'Could not delete. Try again.'; return; }
      state.user = null;
      alert('Your account is deleted. Progress on this device stays until you clear it (Delete all).');
      location.reload();
    });
  }
  function previewFlag() {
    try { return localStorage.getItem(PREVIEW_KEY) === '1'; } catch (e) { return false; }
  }

  /* ---------- inbox ---------- */
  const PREVIEW_KEY = 'meh.admin';   // '1' only for the admin account: turns on the preview unlocks
  const inbox = { data: null, unread: 0 };
  // Names as shown: masked by the profanity filter when it is on (see AT.showName in sec-profile.js).
  const show = (t) => (AT.showName ? AT.showName(t) : String(t == null ? '' : t));
  let panel = null;

  function setBadge(n) {
    inbox.unread = n;
    document.querySelectorAll('[data-role="inboxBadge"]').forEach((b) => {
      b.textContent = n > 99 ? '99+' : String(n);
      b.hidden = !n;
    });
  }

  async function refreshInbox() {
    if (!state.user) { inbox.data = null; setBadge(0); return; }
    const r = await api('inbox');
    if (!r.ok) return;
    inbox.data = r.data;
    if (AT.onInbox) AT.onInbox(r.data);
    setBadge(r.data.unread);
    if (panel) renderPanel();
  }

  // How the notes are listed. The sort button steps through these; the choice is kept on this device.
  const SORTS = [['new', 'Newest'], ['old', 'Oldest'], ['type', 'Type'], ['from', 'From A to Z']];
  let sortBy = (() => { try { return localStorage.getItem('meh.inboxSort') || 'new'; } catch (e) { return 'new'; } })();
  if (!SORTS.some(([k]) => k === sortBy)) sortBy = 'new';
  // Which notes to show. Also inside the filter button, and kept on this device.
  const SHOWS = [['all', 'All'], ['challenge', 'Challenges'], ['friend', 'Friends']];
  let showOnly = (() => { try { return localStorage.getItem('meh.inboxShow') || 'all'; } catch (e) { return 'all'; } })();
  if (!SHOWS.some(([k]) => k === showOnly)) showOnly = 'all';
  let filterOpen = false;
  const isChallenge = (kind) => String(kind).indexOf('challenge') === 0;
  const KIND_ORDER = ['challenge', 'challenge_turn', 'challenge_result', 'challenge_accepted', 'challenge_declined', 'challenge_expired', 'friend_accepted'];
  function sortNotes(list) {
    const byNew = (a, b) => b.created - a.created;
    const out = list.slice();
    if (sortBy === 'old') out.sort((a, b) => a.created - b.created);
    else if (sortBy === 'type') out.sort((a, b) => ((KIND_ORDER.indexOf(a.kind) + 99) % 99) - ((KIND_ORDER.indexOf(b.kind) + 99) % 99) || byNew(a, b));
    else if (sortBy === 'from') out.sort((a, b) => String(a.from || '').localeCompare(String(b.from || ''), undefined, { sensitivity: 'base' }) || byNew(a, b));
    else out.sort(byNew);
    return out;
  }

  function panelHTML() {
    const filtering = sortBy !== 'new' || showOnly !== 'all';
    const opt = (key, list, cur) => `<div class="seg filter-seg">${list.map(([k, l]) => `<button class="${k === cur ? 'on' : ''}" data-act="${key}" data-v="${k}" aria-pressed="${k === cur}">${esc(l)}</button>`).join('')}</div>`;
    const filter = state.user ? `<div class="filter-wrap">
        <button class="filter-btn${filtering ? ' active' : ''}" type="button" data-act="inboxFilter" aria-expanded="${filterOpen}" aria-label="Sort and filter" title="Sort and filter"><span class="ico ico-filter" aria-hidden="true"></span></button>
        ${filterOpen ? `<div class="filter-pop" role="dialog" aria-label="Sort and filter"><p class="filter-h">Sort</p>${opt('inboxSort', SORTS, sortBy)}<p class="filter-h">Show</p>${opt('inboxShow', SHOWS, showOnly)}</div>` : ''}
      </div>` : '';
    const head = `<div class="inbox-head"><b>Inbox</b><span class="inbox-tools">${filter}<button class="btn sm" data-act="closeInbox">Close</button></span></div>`;
    if (!state.user) return head + '<div class="inbox-scroll"><p class="muted">Sign in to get friend requests and messages here. Use the sign-in box in your Profile room.</p></div>';
    const d = inbox.data;
    if (!d) return head + '<div class="inbox-scroll"><p class="muted">Loading...</p></div>';
    const icon = (kind) => `<span class="ico ${isChallenge(kind) ? 'ico-challenge is-ch' : 'ico-social'} inbox-ico" aria-hidden="true"></span>`;
    const requests = d.requests.length
      ? d.requests.map((r) => `<div class="inbox-row">${icon('friend_request')}<span class="inbox-text"><b>${esc(show(r.display))}</b><small>@${esc(show(r.username))} wants to be friends</small></span><span class="inbox-acts"><button class="btn sm go" data-act="inboxAccept" data-user="${esc(r.username)}">Accept</button><button class="btn sm" data-act="inboxDecline" data-user="${esc(r.username)}">Decline</button></span></div>`).join('')
      : '<p class="muted">No friend requests waiting.</p>';
    const notes = sortNotes(d.notes.filter((n) => n.kind !== 'friend_request'
      && (showOnly === 'all' || (showOnly === 'challenge') === isChallenge(n.kind))));
    const text = (n) => {
      const who = '@' + esc(show(n.from || 'someone'));
      if (n.kind === 'friend_accepted') return `${who} accepted your friend request.`;
      if (n.kind === 'challenge') return `${who} challenged you to a 1v1.`;
      if (n.kind === 'challenge_accepted') return `${who} accepted your 1v1 challenge.`;
      if (n.kind === 'challenge_declined') return `${who} declined your 1v1 challenge.`;
      if (n.kind === 'challenge_expired') return `Your 1v1 challenge to ${who} ran out of time, which counts as a decline.`;
      if (n.kind === 'challenge_turn') return `It is your turn in a 1v1 against ${who}.`;
      if (n.kind === 'challenge_result') return `Your 1v1 with ${who} is over. The result is in Social.`;
      return 'New message.';
    };
    const noteList = notes.length
      ? notes.map((n) => `<div class="inbox-note${n.read ? '' : ' new'}">${icon(n.kind)}<span class="inbox-text">${text(n)} <small>${new Date(n.created).toLocaleDateString()}</small></span></div>`).join('')
      : `<p class="muted">${showOnly === 'all' ? 'Nothing else yet. Challenges and messages will show up here.' : 'Nothing here with this filter.'}</p>`;
    const reqBlock = showOnly === 'challenge' ? '' : `<h4>Friend requests</h4>${requests}`;
    return `${head}<div class="inbox-scroll">${reqBlock}<h4>Notes</h4>${noteList}</div>`;
  }

  function renderPanel() {
    if (!panel) return;
    panel.querySelector('[data-role="inboxBody"]').innerHTML = panelHTML();
  }

  function openInbox() {
    if (panel) return;
    panel = document.createElement('div');
    panel.className = 'ch-backdrop';
    panel.innerHTML = '<div class="ch-box inbox-box" role="dialog" aria-label="Inbox" data-role="inboxBody"></div>';
    panel.addEventListener('click', (e) => {
      if (e.target === panel) { closeInbox(); return; }
      if (filterOpen && !e.target.closest('.filter-wrap')) { filterOpen = false; renderPanel(); }
    });
    panel.addEventListener('keydown', (e) => {
      if (e.key !== 'Escape') return;
      if (filterOpen) { filterOpen = false; renderPanel(); const fb = panel.querySelector('[data-act="inboxFilter"]'); if (fb) fb.focus(); }
      else closeInbox();
    });
    document.body.appendChild(panel);
    renderPanel();
    const box = panel.querySelector('.inbox-box'); if (box) { box.tabIndex = -1; box.focus(); }   // so Escape reaches it
    if (state.user) {
      refreshInbox().then(() => api('inbox', 'POST', { action: 'readAll' })).then(() => refreshInbox());
    }
  }
  function closeInbox() {
    filterOpen = false;
    if (panel) panel.remove();
    panel = null;
  }

  document.addEventListener('click', async (e) => {
    const b = e.target.closest('[data-act]');
    if (!b) return;
    const act = b.dataset.act;
    if (act === 'inbox') {
      // Before sign-in the inbox has nothing to show yet, so it opens the profile instead.
      if (!state.user) {
        const gate = document.getElementById('gate');
        const pick = document.querySelector('.gate-btn[data-pick="profile"]');
        if (pick && gate && !gate.hidden) pick.click();
        else { const hb = document.getElementById('profileBtn'); if (hb) hb.click(); }
        return;
      }
      openInbox(); return;
    }
    if (act === 'closeInbox') { closeInbox(); return; }
    if (act === 'inboxFilter') { filterOpen = !filterOpen; renderPanel(); return; }
    if (act === 'inboxSort' || act === 'inboxShow') {
      if (act === 'inboxSort') sortBy = b.dataset.v; else showOnly = b.dataset.v;
      try { localStorage.setItem('meh.inboxSort', sortBy); localStorage.setItem('meh.inboxShow', showOnly); } catch (err) { /* private mode: kept until reload */ }
      renderPanel();
      return;
    }
    if (act !== 'inboxAccept' && act !== 'inboxDecline') return;
    if (!panel || !panel.contains(b)) return;
    const r = await AT.friends.act(act === 'inboxAccept' ? 'accept' : 'remove', b.dataset.user);
    AT.toast(r.ok ? (r.data.message || 'Done.') : (r.data.error || 'Could not do that.'));
    await refreshInbox();
    if (AT.refreshFriends) AT.refreshFriends();
  });

  // Saves a new display name and, if given, a new @username to the account. Resolves { ok, user } or { ok: false, error }.
  const accountApi = {
    async saveName(display, username) {
      const body = { display };
      if (username) body.username = username;
      const r = await api('name', 'POST', body);
      if (!r.ok) return { ok: false, error: (r.data && r.data.error) || 'That did not save. Try again.' };
      state.user = Object.assign({}, state.user, r.data.user);
      setLocalName(r.data.user.username, r.data.user.display);
      render();
      return { ok: true, user: r.data.user };
    }
  };

  // Called by the profile room after it draws itself.
  AT.renderAccount = (root) => {
    state.root = root;
    render();
  };

  document.addEventListener('click', async (e) => {
    const root = state.root;
    if (!root || (!root.contains(e.target) && !e.target.closest('[data-role="accountTools"]'))) return;
    const rb = e.target.closest('[data-act="openRefer"],[data-act="closeRefer"]');
    if (rb) { state.referOpen = rb.dataset.act === 'openRefer'; render(); return; }
    const b = e.target.closest('[data-act]');
    if (!b) return;
    if (b.dataset.act === 'mode') { state.mode = b.dataset.mode; state.open = true; state.msg = ''; render(); }
    else if (b.dataset.act === 'syncNow') {
      state.busy = true; render();
      state.msg = (await push()) ? 'Synced just now.' : 'Could not sync. Try again.';
      state.busy = false; render();
    } else if (b.dataset.act === 'signOut') {
      state.busy = true; render();
      state.msg = await signOut();
      state.busy = false; render();
    }
  });

  document.addEventListener('submit', async (e) => {
    const form = e.target;
    if (form.dataset && form.dataset.role === 'referForm' && state.root && state.root.contains(form)) { e.preventDefault(); submitRefer(form); return; }
    if (!state.root || !state.root.contains(form) || form.dataset.role !== 'authForm') return;
    e.preventDefault();
    state.busy = true; state.msg = 'Working...'; render();
    state.msg = state.mode === 'signup' ? await signUp(form) : await signIn(form);
    state.busy = false;
    render();
    if (state.user) AT.toast(state.msg);
  });

  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden' && state.user) push();
  });

  refresh().then(() => {
    // On page load, bring this device up to date with the account first. The flag stops a second reload from the same visit.
    if (state.user) { const was = sessionStorage.getItem('meh.syncReload'); sessionStorage.removeItem('meh.syncReload'); sync(!was); }
    if (sessionStorage.getItem('meh.afterLogin')) {
      sessionStorage.removeItem('meh.afterLogin');
      AT.toast('Signed in. Your saved progress is loaded.');
    }
  });
  AT.account = { state, push, saveName: accountApi.saveName };

  // Day streak from the account (the same on every device). count: true also marks today as active.
  // Writes the result into this device's streak, which the splash, XP and badges read.
  const isoDay = (d = new Date()) => d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
  const plainDay = (iso) => { const [y, m, d] = iso.split('-').map(Number); return y + '-' + m + '-' + d; };   // this device's format
  AT.syncStreak = async (count) => {
    if (!state.user) return null;
    const today = isoDay();
    const r = count ? await api('streak', 'POST', { day: today }) : await api('streak?day=' + today);
    if (!r.ok || !r.data || typeof r.data.count !== 'number') return null;
    // The account's streak (24-hour rule) becomes this device's copy: count, last activity and when it runs out.
    const s = { last: r.data.activeToday ? plainDay(today) : '', count: r.data.count, longest: r.data.longest || 0, lastAt: r.data.lastAt || 0, expiresAt: r.data.expiresAt || 0 };
    try { localStorage.setItem('tonewright.streak', JSON.stringify(s)); } catch (e) { /* blocked */ }
    if (AT.renderSplashStreak) AT.renderSplashStreak();
    return r.data;
  };
  AT.inboxBadgeSync = () => setBadge(inbox.unread);
  AT.refreshInbox = refreshInbox;
  AT.friends = {
    signedIn: () => !!state.user,
    list: () => api('friends'),
    act: (action, username) => api('friends', 'POST', { action, username })
  };
})();
