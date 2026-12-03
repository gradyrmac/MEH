/* Index room: every badge, theme, ring and sound as a block, with how to get it.
   Owned blocks are normal; ones you don't have yet are dark grey.
   The data comes from sec-profile.js (AT.index*). Nothing here decides what unlocks. */
(function () {
  'use strict';
  const AT = window.AT;
  const esc = AT.esc;

  const PARTS = [['badges', 'Badges'], ['themes', 'Themes'], ['rings', 'Rings'], ['sounds', 'Sounds']];
  let part = 'badges';

  // One block: a name, an optional note, and what it takes. Owned blocks are normal; the rest are dark grey.
  const tile = (name, own, how, note = '') => `<div class="ix-tile ${own ? 'own' : 'todo'}">
      <b>${esc(name)}</b>${note ? `<span class="ix-note">${esc(note)}</span>` : ''}
      <small>${esc(how)}</small>
    </div>`;

  function badgesHTML() {
    const list = AT.indexBadges();
    const got = list.filter((b) => b.ok).length;
    return `<p class="muted ix-count">${got} of ${list.length} badges earned.</p>
      <div class="ix-grid">${list.map((b) => tile(b.name, b.ok, b.how,
        b.status ? 'Level badge' : `${b.brots} Brots once`)).join('')}</div>`;
  }

  function themesHTML() {
    const groups = AT.indexSkins();
    const all = groups.reduce((n, g) => n + g.items.length, 0);
    const got = groups.reduce((n, g) => n + g.items.filter((i) => i.ok).length, 0);
    return `<p class="muted ix-count">${got} of ${all} themes owned. Buy themes in the Shop. The rest are earned, as the notes say.</p>` +
      groups.map((g) => `<h4 class="ix-group">${esc(g.name)}</h4><div class="ix-grid">${g.items.map((i) => tile(i.name, i.ok, i.how)).join('')}</div>`).join('');
  }

  function ringsHTML() {
    const list = AT.indexRings();
    return `<p class="muted ix-count">Rings sit around your picture on your card.</p>
      <div class="ix-grid">${list.map((r) => tile(r.name, r.ok, r.how)).join('')}</div>`;
  }

  function soundsHTML() {
    const list = AT.indexSounds();
    return `<p class="muted ix-count">Pick a sound with the Wave, Piano and Meow switch in each section, or as the default in Settings.</p>
      <div class="ix-grid">${list.map((s) => tile(s.name, s.ok, s.how)).join('')}</div>`;
  }

  const BODY = { badges: badgesHTML, themes: themesHTML, rings: ringsHTML, sounds: soundsHTML };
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
