/* Pop-ups for level ups, new badges, invites and accepted friend requests.
   They queue up (see sec-profile.js) and show one at a time. Nothing shows while a training run is on,
   and nothing shows until the screen has been quiet for a moment, so a run's result can be read first. */
(function () {
  'use strict';
  const AT = window.AT;
  const BAL = window.MEH_BALANCE;
  const esc = AT.esc;
  const QUIET_MS = 900;   // how long training must be over before a pop-up appears

  let layer = null;
  let open = false;
  let quietSince = 0;

  // Something on the page that the pop-up should wait behind: the splash, the sign-in gate, a training run or a 1v1 match
  // (an invite, a countdown, a result, or a run in progress). A pop-up never covers a match screen.
  function busy() {
    const splash = document.getElementById('splash');
    if (splash && !splash.hidden && !splash.classList.contains('out')) return true;
    const gate = document.getElementById('gate');
    if (gate && !gate.hidden) return true;
    if (AT.matchBusy && AT.matchBusy()) return true;
    // An open dialog (the challenge form, the picture cropper, the inbox, Settings) is never covered.
    if (document.querySelector('.ch-backdrop, .crop-backdrop, .legal-backdrop, .inbox-panel, .menu:not([hidden])')) return true;
    return !!(AT.isTraining && AT.isTraining());
  }

  // The words and extras for one queued item. Returns null when there is nothing to show for it.
  function describe(item) {
    if (item.kind === 'level') {
      const from = item.from;
      const to = item.level;
      const rewards = BAL.LEVEL_REWARDS.filter((r) => r.level > from && r.level <= to).map((r) => r.text);
      let brots = 0;
      for (let L = from + 1; L <= to; L++) brots += BAL.levelBrots(L) || 0;
      return {
        kicker: 'Level up',
        title: 'Level ' + to,
        sub: to - from > 1 ? `You went from level ${from} to level ${to}.` : `You were level ${from}.`,
        list: rewards,
        brots,
        ok: 'Nice'
      };
    }
    if (item.kind === 'badge') {
      const b = AT.indexBadges().find((x) => x.id === item.id);
      if (!b) return null;
      return { kicker: 'Badge unlocked', title: b.name, sub: b.how, list: [], brots: b.status ? 0 : b.brots, ok: 'Nice' };
    }
    if (item.kind === 'invite') {
      return { kicker: 'Friend request', title: item.name, sub: 'wants to be your friend.', list: [], brots: 0, action: 'See requests', ok: 'Later' };
    }
    if (item.kind === 'accepted') {
      return { kicker: 'Friend', title: item.name, sub: 'accepted your friend request.', list: [], brots: 0, ok: 'Nice' };
    }
    return null;
  }

  function ensureLayer() {
    if (layer) return layer;
    layer = document.createElement('div');
    layer.id = 'popLayer';
    layer.className = 'pop';
    layer.hidden = true;
    layer.innerHTML = '<div class="pop-card" role="dialog" aria-modal="true" aria-live="assertive"></div>';
    document.body.appendChild(layer);
    layer.addEventListener('click', (e) => {
      if (e.target === layer) return dismiss();
      const b = e.target.closest('[data-pop]');
      if (!b) return;
      if (b.dataset.pop === 'go') {
        const inbox = document.getElementById('inboxBtn');
        if (inbox) inbox.click();
      }
      dismiss();
    });
    document.addEventListener('keydown', (e) => { if (open && e.key === 'Escape') dismiss(); });
    return layer;
  }

  function show(item, d) {
    ensureLayer();
    const card = layer.querySelector('.pop-card');
    card.className = 'pop-card pop-' + item.kind;
    const burst = Array.from({ length: 14 }, (_, i) => `<i style="--a:${Math.round(i * 360 / 14)}deg"></i>`).join('');
    card.innerHTML = `<div class="pop-burst" aria-hidden="true">${burst}</div>
      <p class="pop-kicker">${esc(d.kicker)}</p>
      <h2 class="pop-title">${esc(d.title)}</h2>
      ${d.sub ? `<p class="pop-sub">${esc(d.sub)}</p>` : ''}
      ${d.list.length ? `<ul class="pop-list">${d.list.map((t) => `<li>${esc(t)}</li>`).join('')}</ul>` : ''}
      ${d.brots ? `<p class="pop-brots">+${esc(String(d.brots))} Brots</p>` : ''}
      <div class="pop-actions">${d.action ? `<button class="pop-btn pop-alt" data-pop="go">${esc(d.action)}</button>` : ''}<button class="pop-btn" data-pop="ok">${esc(d.ok)}</button></div>`;
    layer.hidden = false;
    open = true;
    const ok = card.querySelector('[data-pop="ok"]');
    if (ok) ok.focus();
  }

  // Closes the pop-up on screen and takes it off the queue.
  function dismiss() {
    if (!open) return;
    open = false;
    if (layer) layer.hidden = true;
    if (AT.popDone) AT.popDone();
    quietSince = 0;
  }

  // A match screen is opening: the pop-up on screen goes away but stays queued, and shows again once the match is over.
  AT.popStepAside = () => {
    if (!open) return;
    open = false;
    if (layer) layer.hidden = true;
    quietSince = 0;
  };

  // Runs every so often. Shows the next queued item once the page has been quiet for a moment.
  function tick() {
    if (open || !AT.popQueue) return;
    if (busy()) { quietSince = 0; return; }
    const now = Date.now();
    if (!quietSince) quietSince = now;
    if (now - quietSince < QUIET_MS) return;
    let queue = AT.popQueue();
    // Anything that has nothing to show is dropped rather than blocking the queue.
    while (queue.length) {
      const d = describe(queue[0]);
      if (d) { show(queue[0], d); return; }
      AT.popDone();
      queue = AT.popQueue();
    }
  }

  setInterval(tick, 300);
  AT.popupTick = tick;
})();
