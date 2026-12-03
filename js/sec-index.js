/* Index room: every stat, badge, theme, ring and sound, with its state and how to get it.
   The data comes from sec-profile.js (AT.index*). Nothing here decides what unlocks. */
(function () {
  'use strict';
  const AT = window.AT;
  const esc = AT.esc;

  const PARTS = [['stats', 'Stats'], ['badges', 'Badges'], ['themes', 'Themes'], ['rings', 'Rings'], ['sounds', 'Sounds']];
  let part = 'stats';

  // One row: a name, its state, and what it takes.
  const row = (name, ok, how, note = '') => `<div class="ix-row${ok ? ' ok' : ''}">
      <div class="ix-name"><b>${esc(name)}</b>${note ? `<span class="ix-note">${esc(note)}</span>` : ''}</div>
      <span class="ix-state">${ok ? 'Unlocked' : 'Not yet'}</span>
      <small>${esc(how)}</small>
    </div>`;

  function badgesHTML() {
    const list = AT.indexBadges();
    const got = list.filter((b) => b.ok).length;
    return `<p class="muted ix-count">${got} of ${list.length} badges unlocked.</p>
      <div class="ix-list">${list.map((b) => row(b.name, b.ok, b.how,
        b.status ? 'Level badge' : `${b.brots} Brots once`)).join('')}</div>`;
  }

  function themesHTML() {
    const groups = AT.indexSkins();
    const all = groups.reduce((n, g) => n + g.items.length, 0);
    const got = groups.reduce((n, g) => n + g.items.filter((i) => i.ok).length, 0);
    return `<p class="muted ix-count">${got} of ${all} unlocked. Buy themes in the Shop. The rest are earned, as the notes say.</p>` +
      groups.map((g) => `<h4 class="ix-group">${esc(g.name)}</h4><div class="ix-list">${g.items.map((i) => row(i.name, i.ok, i.how)).join('')}</div>`).join('');
  }

  function ringsHTML() {
    const list = AT.indexRings();
    return `<p class="muted ix-count">Rings sit around your picture on your card.</p>
      <div class="ix-list">${list.map((r) => row(r.name, r.ok, r.how)).join('')}</div>`;
  }

  function soundsHTML() {
    const list = AT.indexSounds();
    return `<p class="muted ix-count">Pick a sound with the Wave, Piano and Meow switch in each section, or as the default in Settings.</p>
      <div class="ix-list">${list.map((s) => row(s.name, s.ok, s.how)).join('')}</div>`;
  }

  function statsHTML() {
    return `<p class="muted ix-count">Every stat on your profile, what it counts, and your number now.</p>
      <div class="ix-list">${AT.indexStats().map((s) => `<div class="ix-row ok">
          <div class="ix-name"><b>${esc(s.label)}</b></div>
          <span class="ix-state">${esc(s.value)}</span>
          <small>${esc(s.how)}</small>
        </div>`).join('')}</div>`;
  }

  const BODY = { stats: statsHTML, badges: badgesHTML, themes: themesHTML, rings: ringsHTML, sounds: soundsHTML };
  function html() {
    const tabs = `<div class="chips ix-tabs" role="tablist">${PARTS.map(([id, label]) =>
      `<button class="chip${part === id ? ' on' : ''}" role="tab" aria-selected="${part === id}" data-act="ixPart" data-id="${id}">${label}</button>`).join('')}</div>`;
    return tabs + `<div class="ix-body">${BODY[part]()}</div>`;
  }

  AT.define({
    id: 'indexroom',
    title: 'Index',
    wide: true,
    mount(el) {
      el.addEventListener('click', (e) => {
        const b = e.target.closest('[data-act="ixPart"]');
        if (!b) return;
        part = b.dataset.id;
        el.innerHTML = html();
      });
      el.innerHTML = html();
    },
    update(el) { if (el) el.innerHTML = html(); },
    serialize() { return {}; },
    restore() {},
    reset() {}
  });
})();
