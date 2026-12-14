/* 1v1 challenges, the browser side. Friends challenge each other to an Ear training speedrun or an Auditation run.
   The server keeps the clock, draws the questions from a seed that it only sends when a run begins, checks every answer
   and decides the winner (functions/api/challenge.js). This file shows an invite (a minute to answer), counts a live match
   down, starts a run at the time the server gives, sends the result back and shows the result.
   Rules: an invite left unanswered for a minute counts as a decline. A run in progress can't be halted or left. */
(function () {
  'use strict';
  const AT = window.AT;
  const esc = AT.esc;
  const SEEN_KEY = 'meh.matchSeen';   // ids of results already shown (or recorded on a first visit) on this device
  const IDLE_MS = 5000;               // how often to look while nothing is open
  const BUSY_MS = 2000;               // while an invite, a countdown, a result or a run is on
  const HIDDEN_MS = 20000;            // while the tab is hidden
  const LEAD_MS = 2000;               // a live run is begun this long before its start (the server accepts from 2.5 s early)
  const LATE_MS = 25000;              // a live countdown stops trying to begin this long after its start
  const INVITE_MS = 60000;            // an invite waits a minute (the server's rule)
  const CHALLENGE_NOTES = ['challenge', 'challenge_accepted', 'challenge_declined', 'challenge_expired', 'challenge_turn', 'challenge_result'];
  const PRACTICE_MSG = 'Finish the practice run first. Then play the challenge.';

  // Names as shown: masked by the profanity filter when it is on (see AT.showName in sec-profile.js).
  const show = (t) => (AT.showName ? AT.showName(t) : String(t == null ? '' : t));
  const M = {
    data: null,            // the last state from the server
    offset: 0,             // server clock minus this browser's clock, in ms
    timer: 0,              // the one pending look
    inflight: null,        // the look on its way, shared by everyone who asks meanwhile
    sig: '',               // what the friend rows last showed (they are only redrawn when this changes)
    dismissed: new Set(),  // invites closed without answering (they still count as a decline if they run out)
    overlay: null,         // the element on screen: an invite, a countdown or a result
    overlayKey: '',        // 'invite:7', 'countdown:7' or 'result:7'
    overlayTimer: 0,
    queue: [],             // results waiting to be shown
    showingId: null,       // the result being prepared (its pictures are still loading)
    run: null,             // the run this page is playing
    retryAt: 0,            // no begin attempt before this time
    noBegin: new Set(),    // live matches whose begin failed, so the countdown stops trying
    noteIds: new Set(),    // inbox notes seen on this page
    seenMem: null,         // results shown or recorded on this device (read from storage on first use)
    seenKnown: true        // false only on a device's first visit, when results are recorded silently
  };
  try { M.seenKnown = localStorage.getItem(SEEN_KEY) !== null; } catch (e) { M.seenKnown = true; }
  let bar = null;          // the match bar (a turn to play, or a run to wait on)

  const signedIn = () => !!(AT.friends && AT.friends.signedIn && AT.friends.signedIn());
  const training = () => !!(AT.isTraining && AT.isTraining());
  const now = () => Date.now() + M.offset;
  const pause = (ms) => new Promise((done) => setTimeout(done, ms));

  function seenSet() {
    if (!M.seenMem) {
      let list = [];
      try { const v = JSON.parse(localStorage.getItem(SEEN_KEY)); if (Array.isArray(v)) list = v; } catch (e) { /* none saved */ }
      M.seenMem = new Set(list);
    }
    return M.seenMem;
  }
  function persistSeen() {
    try { localStorage.setItem(SEEN_KEY, JSON.stringify(Array.from(seenSet()).slice(-200))); } catch (e) { /* not saved; kept for this visit */ }
  }
  function markSeen(id) { seenSet().add(id); persistSeen(); }

  /* ---------- the server ---------- */

  // One request to the challenge endpoint. Returns { ok, status, data }. Never throws.
  async function call(method, body) {
    const opts = { method, credentials: 'same-origin', headers: {} };
    if (body !== undefined) { opts.headers['content-type'] = 'application/json'; opts.body = JSON.stringify(body); }
    let res;
    try { res = await fetch('/api/challenge', opts); } catch (e) { return { ok: false, status: 0, data: { error: 'No connection. Try again.' } }; }
    let data = {};
    try { data = await res.json(); } catch (e) { /* no body */ }
    return { ok: res.ok, status: res.status, data };
  }
  const act = (body) => call('POST', body);

  // Gets the state from the server and sets the clock from it (half the trip is allowed for either way).
  function refresh() {
    if (!signedIn()) {
      if (M.data) { M.data = null; M.sig = ''; closeOverlay(); updateBar(); }
      return Promise.resolve(null);
    }
    if (M.inflight) return M.inflight;
    const sent = Date.now();
    M.inflight = call('GET').then((r) => {
      M.inflight = null;
      if (!r.ok || !r.data || r.data.serverNow == null) return null;
      M.offset = r.data.serverNow - (sent + Date.now()) / 2;
      M.data = r.data;
      try { react(); } catch (e) { console.error(e); }
      return r.data;
    });
    return M.inflight;
  }

  function delay() {
    if (document.hidden) return HIDDEN_MS;
    const d = M.data;
    if (M.waiting) return 1000;   // the sender is watching the waiting screen, so the answer shows within a second
    const busy = !!(M.run || M.overlay || M.queue.length || (d && (d.incoming.length || d.outgoing.length || d.active.length)));
    return busy ? BUSY_MS : IDLE_MS;
  }
  // One chain of looks: each look schedules the next, and scheduling replaces the pending one, so chains never double up.
  function schedule(ms) { clearTimeout(M.timer); M.timer = setTimeout(tick, ms); }
  // Signed out, a look costs nothing (no request is sent), so it runs often: the first state arrives soon after sign-in is known.
  function tick() {
    refresh().then(() => schedule(signedIn() ? delay() : 1500), () => schedule(1500));
  }
  document.addEventListener('visibilitychange', () => { if (!document.hidden) schedule(0); });

  /* ---------- reacting to a state ---------- */

  // Looks at a new state: the friend rows, results, the countdown, an invite that ran out, and the bar.
  function react() {
    const d = M.data;
    if (!d) return;
    const sig = stateSig(d);
    if (sig !== M.sig) { M.sig = sig; if (AT.refreshSocial) AT.refreshSocial(); }
    seeResults(d);
    syncCountdown(d);
    if (M.overlayKey.indexOf('invite:') === 0) {
      const id = Number(M.overlayKey.slice(7));
      if (!d.incoming.some((v) => v.id === id)) closeOverlay();
    }
    showNext();
    updateBar();
  }

  function stateSig(d) {
    return [
      d.incoming.map((v) => v.id).join(','),
      d.outgoing.map((v) => v.id).join(','),
      d.active.map((v) => [v.id, v.turn, v.me.started, v.me.score != null, v.them.score != null].join(':')).join(','),
      d.results.map((m) => m.id).join(',')
    ].join('|');
  }

  // Results since the last look are queued. On a device's first visit they are only recorded, so old matches are not celebrated.
  function seeResults(d) {
    if (!M.seenKnown) {
      M.seenKnown = true;
      d.results.forEach((m) => seenSet().add(m.id));
      persistSeen();
      return;
    }
    const seen = seenSet();
    let queued = false;
    d.results.forEach((m) => {
      if (seen.has(m.id) || m.id === M.showingId || M.overlayKey === 'result:' + m.id) return;
      if (M.queue.some((q) => q.id === m.id)) return;
      M.queue.push(m);
      queued = true;
    });
    if (queued && AT.refreshFriends) AT.refreshFriends();   // the friend rows carry the 1v1 record
  }

  // A live match that has not started gets a countdown. It takes priority over an invite or a result on screen (those come back
  // afterwards: a result that is not dismissed stays unseen, so it is queued again), because the match is about to start.
  function syncCountdown(d) {
    if (M.run) {
      if (M.run.begun && M.run.phase === 'arming' && M.run.mode === 'live' && M.overlayKey !== 'countdown:' + M.run.id) {
        showCountdown(M.run.id, M.run.label, M.run.opp);
      }
      return;
    }
    const wait = d.active.find((v) => v.mode === 'live' && !v.me.started);
    if (wait) {
      if (M.overlayKey !== 'countdown:' + wait.id) showCountdown(wait.id, wait.label, wait.opponent.username);
      return;
    }
    if (M.overlayKey.indexOf('countdown:') === 0) closeOverlay();
  }

  // Shows the next thing that waits: an invite first, then a result. Nothing shows over a practice run or a run in progress.
  function showNext() {
    if (M.overlay || M.showingId != null || M.run || training()) return;
    const d = M.data;
    if (!d) return;
    const inv = d.incoming.find((v) => !M.dismissed.has(v.id) && (v.expires == null || v.expires > now()));
    if (inv) { showInvite(inv); return; }
    let res = M.queue.shift();
    while (res && seenSet().has(res.id)) res = M.queue.shift();
    if (res) showResult(res);
  }

  /* ---------- the overlay: one at a time ---------- */

  function put(key, html) {
    if (key.indexOf('waiting:') !== 0) M.waiting = null;   // anything else on screen (the countdown) means the wait is over
    if (AT.popStepAside) AT.popStepAside();   // a level-up or badge pop-up waits until the match screen is gone
    if (!M.overlay) {
      M.overlay = document.createElement('div');
      M.overlay.className = 'cl-live';
      M.overlay.addEventListener('click', onOverlayClick);
      document.body.appendChild(M.overlay);
    }
    M.overlay.innerHTML = html;
    M.overlay.hidden = false;
    M.overlayKey = key;
    clearInterval(M.overlayTimer);
    M.overlayTimer = key.indexOf('result:') === 0 ? 0 : setInterval(overlayTick, 100);
    // Focus the card, not a button: pressing Enter must not accept an invite by accident.
    const target = M.overlay.querySelector('[data-m="ok"]') || M.overlay.querySelector('.cl-card');
    if (target && target.focus) target.focus();
  }

  function closeOverlay() {
    clearInterval(M.overlayTimer);
    M.overlayTimer = 0;
    if (M.overlay) M.overlay.remove();
    M.overlay = null;
    M.overlayKey = '';
  }

  // Runs while an invite or a countdown is on screen: the ring, the number, and the start.
  function overlayTick() {
    if (!M.overlay) return;
    const parts = M.overlayKey.split(':');
    const id = Number(parts[1]);
    if (parts[0] === 'invite') {
      const v = M.data && M.data.incoming.find((x) => x.id === id);
      const left = v ? v.expires - now() : 0;
      if (!v || left <= 0) { M.dismissed.add(id); closeOverlay(); refresh(); return; }   // ran out: the server counts it as a decline
      setRing(left / INVITE_MS, Math.ceil(left / 1000));
    } else if (parts[0] === 'countdown') {
      countdownTick(id);
    } else if (parts[0] === 'waiting') {
      waitingTick(id);
    }
  }

  function setRing(frac, secs) {
    if (!M.overlay) return;
    const arc = M.overlay.querySelector('[data-role="arc"]');
    const num = M.overlay.querySelector('[data-role="secs"]');
    if (arc) arc.style.strokeDashoffset = String(100 * (1 - Math.min(1, Math.max(0, frac))));
    if (num) num.textContent = String(Math.max(0, secs));
  }

  function onOverlayClick(e) {
    const key = M.overlayKey;
    if (e.target === M.overlay) {
      if (key.indexOf('invite:') === 0) dismissInvite();
      else if (key.indexOf('result:') === 0) closeResult();
      else if (key.indexOf('waiting:') === 0) cancelWaiting();   // leaving the waiting screen takes the challenge back
      return;
    }
    const b = e.target.closest('[data-m]');
    if (!b) return;
    const id = Number(key.split(':')[1]);
    switch (b.dataset.m) {
      case 'accept': answer(id, true); break;
      case 'decline': answer(id, false); break;
      case 'ok': closeResult(); break;
      case 'stop': AT.haltAll(); break;            // stops the practice run that is in the way; the countdown then goes on
      case 'close': closeOverlay(); showNext(); break;
      case 'cancelWait': cancelWaiting(); break;
      case 'playNow': closeOverlay(); playTurn(id); break;
    }
  }

  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape' || !M.overlay) return;
    if (M.overlayKey.indexOf('invite:') === 0) dismissInvite();
    else if (M.overlayKey.indexOf('result:') === 0) closeResult();
    else if (M.overlayKey.indexOf('waiting:') === 0) cancelWaiting();
  });

  /* ---------- waiting for an answer (the sender's side) ---------- */

  // After sending a challenge the sender waits here: the MEH logo turns, and the time left to answer counts down.
  // Leaving (Cancel, Escape, a tap outside, or closing the page) takes the challenge back.
  function wait(id, username) {
    M.waiting = { id, user: username, expires: now() + INVITE_MS, seen: false, since: now() };
    if (AT.ensureAudio) AT.ensureAudio();   // the send tap lets the match's sound play later
    put('waiting:' + id, `<div class="cl-card cl-wait" tabindex="-1" role="dialog" aria-modal="true" aria-labelledby="clWaitTitle">
        <p class="cl-kicker">1v1 challenge sent</p>
        <img class="cl-spin" src="img/meh-logo.png" alt="" aria-hidden="true">
        <h2 id="clWaitTitle">Waiting for @${esc(show(username))}</h2>
        <p class="cl-sub" data-role="waitLabel"></p>
        <p class="cl-expire">Expires in <b data-role="waitSecs">60</b> s</p>
        <p class="cl-note">Leaving this screen cancels the challenge.</p>
        <div class="cl-btns"><button class="btn" type="button" data-m="cancelWait">Cancel challenge</button></div>
      </div>`);
    schedule(0);
  }

  function waitingTick(id) {
    const w = M.waiting;
    if (!w || w.id !== id) { closeOverlay(); return; }
    const d = M.data;
    const out = d && d.outgoing.find((x) => x.id === id);
    const live = d && d.active.find((x) => x.id === id);
    if (out) {
      w.seen = true;
      w.expires = out.expires;
      const lab = M.overlay && M.overlay.querySelector('[data-role="waitLabel"]');
      if (lab && !lab.textContent) lab.textContent = out.label;
    }
    if (live) {
      // Accepted. A live match goes to its countdown (react shows it); in a turn match the sender plays first.
      M.waiting = null;
      if (live.mode === 'live') { closeOverlay(); react(); return; }
      put('accepted:' + id, `<div class="cl-card" tabindex="-1" role="dialog" aria-modal="true" aria-labelledby="clAccTitle">
          <p class="cl-kicker">Challenge accepted</p>
          <h2 id="clAccTitle">@${esc(show(w.user))} accepted</h2>
          <p class="cl-sub">${esc(live.label)}</p>
          <p class="cl-note">You go first. Then they play, and the higher Sonuscore wins. Each turn has 24 hours.</p>
          <div class="cl-btns"><button class="btn" type="button" data-m="close">Later</button><button class="btn go" type="button" data-m="playNow">Play now</button></div>
        </div>`);
      updateBar();
      return;
    }
    const left = w.expires - now();
    const gone = (w.seen && !out) || (!w.seen && now() - w.since > 8000) || left <= -3000;
    if (gone) {
      // Declined, or no answer in time (which counts as a decline).
      M.waiting = null;
      closeOverlay();
      AT.toast(left <= 500 ? `@${show(w.user)} did not answer in time.` : `@${show(w.user)} declined.`);
      if (AT.refreshSocial) AT.refreshSocial();
      showNext();
      return;
    }
    const secs = M.overlay && M.overlay.querySelector('[data-role="waitSecs"]');
    if (secs) secs.textContent = String(Math.max(0, Math.ceil(left / 1000)));
  }

  async function cancelWaiting() {
    const w = M.waiting;
    M.waiting = null;
    closeOverlay();
    if (!w) return;
    const r = await act({ action: 'cancel', id: w.id });
    AT.toast(r.ok ? 'Challenge cancelled.' : 'That challenge was already answered.');
    await refresh();
    showNext();
  }

  /* ---------- invites ---------- */

  function showInvite(v) {
    const how = v.mode === 'turn'
      ? 'They go first, then you. You see their score before you play. Each turn has 24 hours.'
      : 'You both start together after a 10-second countdown.';
    put('invite:' + v.id, `<div class="cl-card" tabindex="-1" role="dialog" aria-modal="true" aria-labelledby="clTitle">
        <p class="cl-kicker">1v1 challenge</p>
        <div class="cl-ring"><svg viewBox="0 0 80 80" aria-hidden="true"><circle class="cl-track" cx="40" cy="40" r="34"></circle><circle class="cl-arc" data-role="arc" cx="40" cy="40" r="34" pathLength="100"></circle></svg><b data-role="secs">60</b></div>
        <h2 id="clTitle">@${esc(show(v.opponent.username))} challenges you</h2>
        <p class="cl-sub">${esc(v.label)}</p>
        <p class="cl-note">${esc(how)}</p>
        <div class="cl-btns"><button class="btn" type="button" data-m="decline">Decline</button><button class="btn go" type="button" data-m="accept">Accept</button></div>
      </div>`);
    setRing((v.expires - now()) / INVITE_MS, Math.ceil(Math.max(0, v.expires - now()) / 1000));
  }

  function dismissInvite() {
    M.dismissed.add(Number(M.overlayKey.split(':')[1]));
    closeOverlay();
    showNext();
  }

  // Accepting or declining. A dismissed invite stays in the dismissed set, so a slow look can't show it again.
  async function answer(id, accept) {
    if (accept && training()) { AT.toast(PRACTICE_MSG); return; }
    M.dismissed.add(id);
    closeOverlay();
    if (accept && AT.ensureAudio) AT.ensureAudio();   // this click is what lets the sound play during the match
    const r = await act({ action: 'respond', id, accept });
    if (!r.ok) AT.toast(r.data.error || 'That challenge is no longer open.');
    else AT.toast(accept ? 'Challenge accepted' : 'Challenge declined');
    refresh();
  }

  /* ---------- live countdown and the start of a run ---------- */

  function showCountdown(id, label, who) {
    put('countdown:' + id, `<div class="cl-card" tabindex="-1" role="dialog" aria-modal="true" aria-label="Live match">
        <p class="cl-kicker">Live match</p>
        <h2 class="cl-big" data-role="big">…</h2>
        <p class="cl-sub">vs @${esc(show(who))} · ${esc(label)}</p>
        <p class="cl-note" data-role="note">The run begins the moment the countdown ends.</p>
        <div class="cl-btns"><button class="btn" type="button" data-m="stop" hidden>Stop practice run</button><button class="btn" type="button" data-m="close" hidden>Close</button></div>
      </div>`);
  }

  // Runs every 100 ms while a countdown is up. It begins your run in time for a live match, and starts it at the server's time.
  // If a practice run is on, it says so and offers to stop it: a countdown must not be covered by a run the player can't see.
  function countdownTick(id) {
    if (!M.overlay) return;
    const r = M.run && M.run.id === id ? M.run : null;
    const v = M.data && M.data.active.find((x) => x.id === id);
    const start = r && r.begun ? r.startedAt : v ? v.startAt : null;
    if (start == null) return;
    const left = start - now();
    const busy = training();
    const failed = M.noBegin.has(id) || (!(r && r.begun) && left < -LATE_MS);
    const big = M.overlay.querySelector('[data-role="big"]');
    const note = M.overlay.querySelector('[data-role="note"]');
    const stop = M.overlay.querySelector('[data-m="stop"]');
    const close = M.overlay.querySelector('[data-m="close"]');
    if (big) big.textContent = failed ? '–' : left > 0 ? String(Math.ceil(left / 1000)) : 'Go';
    if (note) {
      note.textContent = failed ? 'This side of the match could not start, so it counts as a forfeit.'
        : busy ? 'A practice run is on. Stop it to start the match.'
        : 'The run begins the moment the countdown ends.';
    }
    if (stop) stop.hidden = !busy || failed;
    if (close) close.hidden = !failed;
    if (failed) return;
    if (r && r.begun && r.phase === 'arming' && left <= 0) { launchRun(); return; }
    if (!r && v && left <= LEAD_MS && left > -LATE_MS && now() >= M.retryAt && !busy) beginRun(v);
  }

  // Asks the server to start your one run. Checks for a practice run and the microphone first, so a run never starts half-ready.
  async function beginRun(v) {
    if (M.run) return;
    const r = {
      id: v.id, game: v.game, mode: v.mode, label: v.label, opp: v.opponent.username,
      banner: 'Challenge vs @' + show(v.opponent.username) + ' · ' + v.label,
      begun: false, phase: 'arming', submitted: false, startedAt: 0, seed: 0, cfg: null
    };
    M.run = r;
    const stop = (msg) => { if (M.run === r) M.run = null; if (msg) AT.toast(msg); updateBar(); };
    const own = v.game === 'ear' ? AT.earMatch.practising() : AT.audMatch.practising();
    if (own || training()) { M.retryAt = now() + 1500; return stop(PRACTICE_MSG); }
    if (v.game === 'aud') {
      const mic = await AT.audMatch.ready();
      if (M.run !== r) return;
      if (!mic) { M.noBegin.add(v.id); return stop('Allow the microphone to play Auditation.'); }
    }
    const res = await act({ action: 'begin', id: v.id });
    if (M.run !== r) return;
    if (res.status === 425 || res.status === 0) { M.run = null; M.retryAt = now() + 400; return; }   // too early, or no connection: try again shortly
    if (!res.ok) { M.noBegin.add(v.id); stop(res.data.error || 'That run could not start.'); refresh(); return; }
    r.begun = true;
    r.seed = res.data.seed;
    r.cfg = res.data.config;
    r.startedAt = res.data.startedAt;
    if (v.mode === 'live' && M.overlayKey !== 'countdown:' + v.id) showCountdown(v.id, v.label, v.opponent.username);
    if (v.mode === 'turn' || now() >= r.startedAt) launchRun();   // a turn run starts at once; a live run that is already late starts now
    updateBar();
  }

  // Starts the run on screen: opens Ear training (Auditation lives there too) and hands the engine the server's settings.
  function launchRun() {
    const r = M.run;
    if (!r || r.phase !== 'arming') return;
    r.phase = 'running';
    closeOverlay();
    const cfg = Object.assign({}, r.cfg);
    const done = (res) => submitRun(res);
    M.roomGame = r.game;
    if (AT.popStepAside) AT.popStepAside();
    AT.openRoom('match');
    if (r.game === 'ear') {
      if (!AT.earMatch.start({ cfg, seed: r.seed, label: r.banner, done })) { abandon(r); return; }
    } else {
      AT.audMatch.start({ cfg, seed: r.seed, label: r.banner, done }).then((ok) => { if (!ok) abandon(r); });
    }
    AT.refresh();
    updateBar();
  }

  // The run could not start on screen after the server began it. It is quit at once, so it counts as a forfeit now.
  function abandon(r) {
    if (M.run === r) M.run = null;
    setTimeout(leaveMatchRoom, 0);
    AT.toast('That run could not start, so it counts as a forfeit.');
    act({ action: 'quit', id: r.id }).then(() => refresh());
    updateBar();
  }

  // Sends the run's log (Ear training) or rounds (Auditation) to the server, which scores it and decides the winner.
  async function submitRun(res) {
    const r = M.run;
    if (!r) return;
    r.phase = 'submitting';
    r.submitted = true;
    const body = r.game === 'ear' ? { action: 'submit', id: r.id, log: res.log } : { action: 'submit', id: r.id, rounds: res.log };
    let out = await act(body);
    if (out.status === 0) { await pause(1500); out = await act(body); }   // one retry on a dropped connection
    if (M.run === r) M.run = null;
    if (!out.ok || !out.data || !out.data.match) {
      AT.toast((out.data && out.data.error) || 'The run did not send.');
      refresh();
      updateBar();
      leaveMatchRoom();
      return;
    }
    const m = out.data.match;
    if (m.status === 'finished' || m.status === 'void') {
      if (!seenSet().has(m.id) && !M.queue.some((q) => q.id === m.id)) M.queue.push(m);
      if (AT.refreshFriends) AT.refreshFriends();
    } else {
      AT.toast('Run sent. Waiting for @' + show(m.opponent.username) + '.');
    }
    await refresh();
    showNext();
    leaveMatchRoom();   // stays while the result is up; closes after it, or now when the other player is still to play
  }

  // Turn runs: the player taps Play on their turn.
  function playTurn(id) {
    const v = M.data && M.data.active.find((x) => x.id === id);
    if (!v) { refresh(); return; }
    if (v.turn !== 'me') { AT.toast('Waiting for the other player to finish their turn.'); return; }
    if (AT.ensureAudio) AT.ensureAudio();   // this tap is what lets the sound play during the run
    beginRun(v);
  }

  /* ---------- the match bar ---------- */

  function updateBar() {
    if (!bar) {
      bar = document.createElement('div');
      bar.className = 'match-bar';
      bar.setAttribute('role', 'status');
      bar.addEventListener('click', (e) => {
        const b = e.target.closest('[data-m="play"]');
        if (b) playTurn(Number(b.dataset.id));
      });
      document.body.appendChild(bar);
    }
    let html = '';
    const d = M.data;
    if (d && !(M.run && M.run.phase === 'running')) {
      const turn = d.active.find((v) => v.mode === 'turn' && v.turn === 'me');
      const waiting = d.active.find((v) => v.me.score != null);
      if (turn) {
        const beat = turn.them.score != null ? ' · beat ' + Number(turn.them.score).toFixed(1) : '';
        html = `<span>Turn to play vs @${esc(show(turn.opponent.username))}${beat}</span><button class="btn sm go" type="button" data-m="play" data-id="${turn.id}">Play</button>`;
      } else if (waiting) {
        html = `<span>Waiting for @${esc(show(waiting.opponent.username))} ${waiting.mode === 'turn' ? 'to play their turn' : 'to finish'}</span>`;
      }
    }
    bar.innerHTML = html;
    bar.hidden = !html;
  }

  /* ---------- friend rows ---------- */

  // What a 1v1 with this friend is doing (or null). Used by the friend rows in Social.
  function challengeFor(user) {
    const d = M.data;
    if (!d) return null;
    const inc = d.incoming.find((v) => v.opponent.username === user);
    if (inc) return { kind: 'answer', id: inc.id, text: 'Challenged you' };
    const out = d.outgoing.find((v) => v.opponent.username === user);
    if (out) return { kind: 'sent', id: out.id, text: 'Challenge sent' };
    const v = d.active.find((x) => x.opponent.username === user);
    if (!v) return null;
    if (v.mode === 'turn') return v.turn === 'me' ? { kind: 'play', id: v.id, text: 'Play turn' } : { kind: 'wait', id: v.id, text: 'Their turn' };
    if (v.me.score != null) return { kind: 'wait', id: v.id, text: 'Waiting for their run' };
    if (v.me.started) return { kind: 'wait', id: v.id, text: 'Live match running' };
    return { kind: 'wait', id: v.id, text: 'Live match starts soon' };
  }

  /* ---------- results ---------- */

  // The opponent's picture and level, from the friends list (only shared once you are friends).
  async function friendInfo(username) {
    try {
      const r = await AT.friends.list();
      const f = r && r.ok && r.data && Array.isArray(r.data.friends) ? r.data.friends.find((x) => x.username === username) : null;
      // The friend's card theme (from level 10, once picked). With none, their side uses the viewer's own theme.
      return f ? { pfp: f.pfp || null, level: f.level || 1, theme: (AT.cardThemeOf && AT.cardThemeOf(f.card, f.level)) || '' } : {};
    } catch (e) { return {}; }
  }

  const statLines = (game, s) => (game === 'ear'
    ? [`${s.correct} right of ${s.trials}`, `${Math.round((s.accuracy || 0) * 100)}% accuracy`, `${(s.bitsPerMin || 0).toFixed(1)} bits a minute`, `Difficulty ${(s.difficulty || 1).toFixed(2)}×`]
    : [`Found ${s.found} of 10`, `${Math.round(s.average || 0)} average a round`, `Ceiling ${s.ceiling}`]);

  // A player's colours, from their public profile theme. The winner shows the theme's primary colour and the loser its
  // secondary, so each side carries that player's own look. Text on each colour is picked for contrast.
  function themeColors(theme) {
    const probe = document.createElement('div');
    probe.setAttribute('data-theme', theme || document.body.getAttribute('data-theme') || 'modern');
    probe.style.cssText = 'position:absolute;width:0;height:0;overflow:hidden;visibility:hidden';
    document.body.appendChild(probe);
    const read = (v, fb) => {
      probe.style.color = '';
      probe.style.color = getComputedStyle(probe).getPropertyValue(v).trim() || fb;
      return getComputedStyle(probe).color;
    };
    const out = { primary: read('--accent', '#2563eb'), secondary: read('--accent2', '#93c5fd') };
    probe.remove();
    const lum = (rgb) => {
      const n = (rgb.match(/[\d.]+/g) || [0, 0, 0]).slice(0, 3).map((x) => { const c = Number(x) / 255; return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4); });
      return 0.2126 * n[0] + 0.7152 * n[1] + 0.0722 * n[2];
    };
    // White text when it reads well enough (at least 3:1, the floor for large text). Otherwise a deep shade of the
    // panel's own colour, darkened until it reaches 7:1, so light panels get dark text that still matches them.
    const ratio = (l1, l2) => (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
    const ink = (rgb) => {
      const L = lum(rgb);
      if (ratio(1, L) >= 3) return '#ffffff';
      const ch = (rgb.match(/[\d.]+/g) || [0, 0, 0]).slice(0, 3).map(Number);
      for (let k = 0.4; k >= 0; k -= 0.05) {
        const dark = 'rgb(' + ch.map((c) => Math.round(c * k)).join(', ') + ')';
        if (ratio(L, lum(dark)) >= 7) return dark;
      }
      return '#000000';
    };
    out.onPrimary = ink(out.primary);
    out.onSecondary = ink(out.secondary);
    return out;
  }

  // Scores count up from 0 when the result opens.
  function countUp(root) {
    if (!root || (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches)) return;
    root.querySelectorAll('[data-count]').forEach((el) => {
      const to = Number(el.dataset.count);
      if (!Number.isFinite(to)) return;
      const t0 = performance.now(), dur = 1100;
      const step = (t) => {
        const k = Math.min(1, (t - t0) / dur);
        el.textContent = (to * (1 - Math.pow(1 - k, 3))).toFixed(1);
        if (k < 1 && el.isConnected) requestAnimationFrame(step);
      };
      el.textContent = '0.0';
      requestAnimationFrame(step);
    });
  }

  // The result graphic, made to be screenshotted. The winner stands on the right, bigger, in their theme's primary colour.
  // The loser is on the left in their theme's secondary colour, cracked, with shards breaking off. The match settings sit at the bottom. A draw shows both sides the same, in their primaries.
  function resultHTML(m, me, opp) {
    const tie = m.winner === 'draw';
    const iWon = m.winner === 'me';
    const mine = { who: me, score: m.me.score, stats: m.me.stats, forfeited: !!m.me.forfeited, you: true };
    const theirs = { who: opp, score: m.them.score, stats: m.them.stats, forfeited: !!m.them.forfeited, you: false };
    const rnd = (a, b) => a + Math.random() * (b - a);
    const side = (s, role) => {
      const c = themeColors(s.who.theme);
      const bg = role === 'loser' ? c.secondary : c.primary;
      const fg = role === 'loser' ? c.onSecondary : c.onPrimary;
      const pic = s.who.pfp ? `<img src="${esc(s.who.pfp)}" alt="">` : esc((Array.from(show(s.who.display || s.who.username || '?'))[0] || '?').toUpperCase());
      const score = s.score == null ? null : Number(s.score);
      const lines = s.forfeited || !s.stats ? ['No run'] : statLines(m.game, s.stats);
      const extra = role === 'loser'
          ? `<svg class="mr-cracks" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true"><path d="M8 0 L22 18 L16 31 L30 47 L24 60"/><path d="M22 18 L40 22 L52 15"/><path d="M100 38 L82 44 L76 58 L86 71 L80 100"/><path d="M76 58 L60 62"/><path d="M30 47 L44 52"/></svg>`
          : '';
      // White text on a mid-bright panel gets a faint shadow so the small stat lines stay crisp.
      const shade = fg === '#ffffff' ? '0 1px 2px rgba(0, 0, 0, .35)' : 'none';
      return `<div class="mr-side ${role}" style="--side:${bg};--ink:${fg};--glow:${c.primary};--edge:${c.secondary};text-shadow:${shade}">
          ${extra}
          <div class="mr-pfp">${pic}</div>
          <b class="mr-name">${esc(show(s.who.display || s.who.username))}</b>
          <small class="mr-handle">@${esc(show(s.who.username))} · Level ${Number(s.who.level) || 1}</small>
          <span class="mr-label">Sonuscore</span>
          <div class="mr-score"${score == null ? '' : ` data-count="${score}"`}>${score == null ? '—' : score.toFixed(1)}</div>
          <ul class="mr-stats">${lines.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>
          <p class="mr-tag">${s.you ? 'You' : 'Them'}${s.forfeited ? ' · forfeited' : ''}</p>
        </div>`;
    };
    let stage, fx = '', winC = null, loseC = null;
    if (tie) {
      stage = side(mine, 'tie') + side(theirs, 'tie');
    } else {
      const loser = iWon ? theirs : mine;
      const winner = iWon ? mine : theirs;
      winC = themeColors(winner.who.theme);
      loseC = themeColors(loser.who.theme);
      stage = side(loser, 'loser') + side(winner, 'winner');
      // Shards break off the loser's side and fly left, in the loser's colour.
      const shards = Array.from({ length: 22 }, () => {
        const pts = [0, 1, 2].map(() => `${Math.round(Math.random() * 100)}% ${Math.round(Math.random() * 100)}%`).join(', ');
        return `<i class="mr-shard" style="--sx:${rnd(2, 36).toFixed(1)}%;--sy:${rnd(12, 82).toFixed(1)}%;--x:${(-rnd(60, 220)).toFixed(0)}px;--y:${rnd(-140, 140).toFixed(0)}px;--r:${rnd(-360, 360).toFixed(0)}deg;--d:${Math.round(rnd(0, 260))}ms;--z:${rnd(8, 20).toFixed(0)}px;clip-path:polygon(${pts})"></i>`;
      }).join('');
      fx = shards;
    }
    const title = tie ? 'Draw' : iWon ? 'Victory' : 'Defeat';
    const diff = !tie && m.me.score != null && m.them.score != null ? Math.abs(m.me.score - m.them.score).toFixed(1) : null;
    const sub = tie ? 'The same Sonuscore. Nobody takes the win.'
      : iWon ? (theirs.forfeited ? `@${esc(show(opp.username))} forfeited.` : `You beat @${esc(show(opp.username))}${diff ? ` by ${diff}` : ''}.`)
      : (mine.forfeited ? 'You forfeited.' : `@${esc(show(opp.username))} beat you${diff ? ` by ${diff}` : ''}.`);
    const when = new Date(m.finished || Date.now()).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
    // --me: your own theme's primary, for the Victory / Defeat / Draw title.
    const meC = themeColors(me.theme);
    const vars = (winC ? `--win:${winC.primary};--lose:${loseC.secondary}` : `--win:${meC.primary};--lose:${themeColors(opp.theme).primary}`) + `;--me:${meC.primary}`;
    return `<div class="mr-card ${tie ? 'is-tie' : iWon ? 'is-win' : 'is-lose'}" style="${vars}" tabindex="-1" role="dialog" aria-modal="true" aria-labelledby="mrTitle">
      <h2 class="mr-title" id="mrTitle" data-text="${title}">${title}</h2>
      <p class="mr-sub">${sub}</p>
      <div class="mr-stage">${stage}${fx}</div>
      <p class="mr-kicker">1v1 · ${esc(m.label)}</p>
      <div class="mr-foot"><span class="mr-brand">MEH · myearhertz.com</span><span>${esc(when)}</span></div>
      <div class="cl-btns"><button class="btn go" type="button" data-m="ok">Nice</button></div>
    </div>`;
  }

  async function showResult(m) {
    M.showingId = m.id;
    let shown = false;
    try {
      if (m.winner === 'void') {
        markSeen(m.id);
        AT.toast('Nobody started that match, so there is no result.');
        return;
      }
      const fr = await friendInfo(m.opponent.username);
      if (M.overlay) { M.queue.unshift(m); return; }   // something opened while the pictures loaded: wait for it
      const me =(AT.profileIdentity && AT.profileIdentity()) || { display: 'You', username: '', pfp: null, level: 1 };
      const opp = { display: m.opponent.display || m.opponent.username, username: m.opponent.username, pfp: fr.pfp || null, level: fr.level || 1, theme: fr.theme || '' };
      put('result:' + m.id, resultHTML(m, me, opp));
      countUp(M.overlay);
      shown = true;
    } finally {
      M.showingId = null;
      if (!shown) showNext();
    }
  }

  // A result counts as seen once it is dismissed. Until then (even across a reload) it can be shown again.
  function closeResult() {
    const id = Number(M.overlayKey.split(':')[1]);
    if (id) markSeen(id);
    closeOverlay();
    leaveMatchRoom();
    showNext();
  }

  // The Challenge room closes once its run is over and nothing about it is on screen. Friends is where the record is.
  function leaveMatchRoom() {
    if (M.run || M.overlay) return;
    M.roomGame = null;
    if (AT.roomNow && AT.roomNow() === 'match') AT.openRoom('social');
  }

  /* ---------- leaving in the middle of a run ---------- */

  // Leaving the page during a run forfeits it, so the other player is not kept waiting. keepalive lets the request finish.
  window.addEventListener('pagehide', () => {
    if (M.waiting) {   // closing the page while waiting takes the challenge back
      try {
        fetch('/api/challenge', { method: 'POST', credentials: 'same-origin', keepalive: true, headers: { 'content-type': 'application/json' }, body: JSON.stringify({ action: 'cancel', id: M.waiting.id }) });
      } catch (e) { /* the page is closing */ }
    }
    const r = M.run;
    if (!r || !r.begun || r.submitted) return;
    try {
      fetch('/api/challenge', {
        method: 'POST', credentials: 'same-origin', keepalive: true,
        headers: { 'content-type': 'application/json' }, body: JSON.stringify({ action: 'quit', id: r.id })
      });
    } catch (e) { /* the page is closing */ }
  });

  /* ---------- hooks for the rest of the page ---------- */

  AT.matchLocked = () => !!(M.run && M.run.phase === 'running');
  AT.matchRoom = () => (M.run && M.run.phase === 'running' ? M.run.game : M.roomGame || null);
  AT.matchBusy = () => !!(M.overlay || M.run);            // an invite, countdown or result is up, or a run is going: pop-ups wait
  AT.challengeFor = challengeFor;
  AT.challenge = { act, refresh, wait, state: () => M.data };
  AT.challengeOpen = (id) => {
    if (training()) { AT.toast(PRACTICE_MSG); return; }
    const v = M.data && M.data.incoming.find((x) => x.id === id);
    if (!v) { refresh(); return; }
    M.dismissed.delete(id);
    closeOverlay();
    showInvite(v);
  };
  AT.challengePlay = playTurn;

  // The inbox brings challenge notes too. A new one means the state may have changed, so look now.
  const prevInbox = AT.onInbox;
  AT.onInbox = (d) => {
    if (prevInbox) prevInbox(d);
    if (!d || !d.notes) return;
    let fresh = false;
    d.notes.forEach((n) => {
      if (CHALLENGE_NOTES.indexOf(n.kind) !== -1 && !M.noteIds.has(n.id)) { M.noteIds.add(n.id); fresh = true; }
    });
    if (fresh) refresh();
  };

  schedule(0);
})();
