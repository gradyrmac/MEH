/* Accounts: sign up, sign in, sign out, and saving your progress to the server. Talks to /api/*. */
(function () {
  'use strict';
  const AT = window.AT;
  const esc = AT.esc;
  const KEYS = ['meh.profile', 'meh.joined', 'meh.unlocks', 'tonewright.streak', 'meh.xp', 'meh.runxp'];
  const SAVE_EVERY = 60 * 1000;

  const state = { user: null, mode: 'signup', busy: false, lastSaved: '', timer: null, root: null, msg: '' };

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

  // Uploads progress if it changed since the last upload. Quiet on failure; the next try will send it again.
  async function push() {
    if (!state.user) return false;
    const data = snapshot();
    const text = JSON.stringify(data);
    if (text === state.lastSaved) return true;
    const r = await api('save', 'POST', { save: data });
    if (r.ok) state.lastSaved = text;
    return r.ok;
  }

  function startAutoSave() {
    stopAutoSave();
    state.timer = setInterval(push, SAVE_EVERY);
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

  function render() {
    const root = state.root;
    if (!root) return;
    const social = AT.socialRowHTML ? AT.socialRowHTML() : '';
    if (state.user) {
      root.innerHTML = `
        <b>Signed in as @${esc(state.user.username)}</b>
        <span>Your progress saves to your account every minute and when you leave the page. Sign-in on a new device loads it.</span>
        <div class="pf-account-btns">
          <button class="btn sm go" data-act="syncNow" ${state.busy ? 'disabled' : ''}>Sync now</button>
          <button class="btn sm" data-act="signOut" ${state.busy ? 'disabled' : ''}>Sign out</button>
        </div>
        ${state.msg ? `<p class="muted" role="status">${esc(state.msg)}</p>` : ''}
        ${social}`;
      return;
    }
    const isSignup = state.mode === 'signup';
    root.innerHTML = `
      <b>${isSignup ? 'Create an account' : 'Sign in'}</b>
      <span>${isSignup
        ? 'Your progress follows you to any device. Your username is public. Your email is optional, and is only used for sign-in help.'
        : 'Sign in to load your saved progress on this device.'}</span>
      <div class="pf-account-btns">
        <button class="btn sm ${isSignup ? 'go' : ''}" data-act="mode" data-mode="signup">Create account</button>
        <button class="btn sm ${isSignup ? '' : 'go'}" data-act="mode" data-mode="login">Sign in</button>
      </div>
      <form class="pf-auth" data-role="authForm" autocomplete="on">
        <label class="field">@username <input name="username" maxlength="20" required autocomplete="username" placeholder="letters, numbers or _"></label>
        ${isSignup ? '<label class="field">Display name <input name="display" maxlength="24" placeholder="How your name shows"></label>' : ''}
        <label class="field">Password <input name="password" type="password" minlength="8" maxlength="200" required autocomplete="${isSignup ? 'new-password' : 'current-password'}" placeholder="${isSignup ? 'At least 8 characters' : ''}"></label>
        ${isSignup ? '<label class="field">Email (optional) <input name="email" type="email" maxlength="254" autocomplete="email"></label>' : ''}
        <div class="pf-account-btns"><button class="btn sm go" type="submit" ${state.busy ? 'disabled' : ''}>${isSignup ? 'Create account' : 'Sign in'}</button></div>
      </form>
      ${state.msg ? `<p class="muted" role="status">${esc(state.msg)}</p>` : ''}
      ${social}`;
  }

  async function signUp(form) {
    const f = new FormData(form);
    const username = String(f.get('username') || '').trim().toLowerCase();
    const display = String(f.get('display') || '').trim() || username;
    const r = await api('signup', 'POST', {
      username, display, password: String(f.get('password') || ''), email: String(f.get('email') || '').trim()
    });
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
    state.user = null;
    state.lastSaved = '';
    stopAutoSave();
    return 'Signed out. Progress stays on this device.';
  }

  async function refresh() {
    const r = await api('me');
    state.user = r.ok && r.data.user ? r.data.user : null;
    if (state.user) startAutoSave();
    render();
  }

  // Called by the profile room after it draws itself.
  AT.renderAccount = (root) => {
    state.root = root;
    render();
  };

  document.addEventListener('click', async (e) => {
    const root = state.root;
    if (!root || !root.contains(e.target)) return;
    const b = e.target.closest('[data-act]');
    if (!b) return;
    if (b.dataset.act === 'mode') { state.mode = b.dataset.mode; state.msg = ''; render(); }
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
    if (sessionStorage.getItem('meh.afterLogin')) {
      sessionStorage.removeItem('meh.afterLogin');
      AT.toast('Signed in. Your saved progress is loaded.');
    }
  });
  AT.account = { state, push };
  AT.friends = {
    signedIn: () => !!state.user,
    list: () => api('friends'),
    act: (action, username) => api('friends', 'POST', { action, username })
  };
})();
