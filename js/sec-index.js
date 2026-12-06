/* Index room: every badge, theme, ring and sound as a block, with how to get it.
   Owned blocks are normal; ones you don't have yet are dark grey.
   The data comes from sec-profile.js (AT.index*). Nothing here decides what unlocks. */
(function () {
  'use strict';
  const AT = window.AT;
  const esc = AT.esc;

  const PARTS = [['badges', 'Badges'], ['themes', 'Themes'], ['rings', 'Rings'], ['sounds', 'Sounds']];
  let part = 'badges';

  // Sorting in two steps: first owned or not, then by name. Both are kept on this device.
  const OWN_SORTS = [['mix', 'Any order'], ['own', 'Owned first'], ['todo', 'Not owned first']];
  const NAME_SORTS = [['none', 'Default'], ['az', 'A to Z'], ['za', 'Z to A']];
  const readPref = (k, list) => { try { const v = localStorage.getItem(k); return list.some(([id]) => id === v) ? v : list[0][0]; } catch (e) { return list[0][0]; } };
  let ownSort = readPref('meh.ixOwn', OWN_SORTS);
  let nameSort = readPref('meh.ixName', NAME_SORTS);
  // items: [{ name, ok, ... }]. The default order is kept wherever a step is left off.
  function arrange(items) {
    const out = items.map((it, i) => ({ it, i }));
    out.sort((a, b) => {
      if (ownSort !== 'mix' && a.it.ok !== b.it.ok) return (a.it.ok ? -1 : 1) * (ownSort === 'own' ? 1 : -1);
      if (nameSort !== 'none') {
        const c = String(a.it.name).localeCompare(String(b.it.name), undefined, { sensitivity: 'base', numeric: true });
        if (c) return nameSort === 'az' ? c : -c;
      }
      return a.i - b.i;
    });
    return out.map((x) => x.it);
  }
  const sorting = () => ownSort !== 'mix' || nameSort !== 'none';
  let filterOpen = false;
  let rootEl = null, docBound = false;

  // One block: the name and how to get it together, then what it gives (or costs) at the bottom.
  // Owned blocks are normal; the rest are dark grey.
  const brots = (n) => `${Number(n).toLocaleString('en-US')} ${AT.brotIcon ? AT.brotIcon() : 'Brots'}`;
  const tile = (name, own, how, foot = '', note = '') => `<div class="ix-tile ${own ? 'own' : 'todo'}">
      ${note ? `<span class="ix-note">${esc(note)}</span>` : ''}<b>${esc(name)}</b>
      ${how ? `<small>${esc(how)}</small>` : ''}
      ${foot ? `<span class="ix-foot">${foot}</span>` : ''}
    </div>`;

  function badgesHTML() {
    const list = AT.indexBadges();
    const got = list.filter((b) => b.ok).length;
    return `<p class="muted ix-count">${got} of ${list.length} badges earned.</p>
      <div class="ix-grid">${arrange(list).map((b) => tile(b.name, b.ok, b.how,
        b.status ? 'Level badge' : '+' + brots(b.brots))).join('')}</div>`;
  }

  function themesHTML() {
    const groups = AT.indexSkins();
    const all = groups.reduce((n, g) => n + g.items.length, 0);
    const got = groups.reduce((n, g) => n + g.items.filter((i) => i.ok).length, 0);
    const head = `<p class="muted ix-count">${got} of ${all} themes owned. Buy themes in the Shop. The rest are earned, as the notes say.</p>`;
    const foot = (i) => i.price ? brots(i.price) : '';
    // Sorted: one list across the groups, each block noting its group. Unsorted: the groups as they are.
    if (sorting()) {
      const flat = arrange(groups.reduce((acc, g) => acc.concat(g.items.map((i) => Object.assign({ group: g.name }, i))), []));
      return head + `<div class="ix-grid">${flat.map((i) => tile(i.name, i.ok, i.how, foot(i), i.group)).join('')}</div>`;
    }
    return head + groups.map((g) => `<h4 class="ix-group">${esc(g.name)}</h4><div class="ix-grid">${g.items.map((i) => tile(i.name, i.ok, i.how, foot(i))).join('')}</div>`).join('');
  }

  function ringsHTML() {
    const list = AT.indexRings();
    return `<p class="muted ix-count">Rings sit around your picture on your card.</p>
      <div class="ix-grid">${arrange(list).map((r) => tile(r.name, r.ok, r.how)).join('')}</div>`;
  }

  function soundsHTML() {
    const list = AT.indexSounds();
    return `<p class="muted ix-count">Pick a sound with the Wave, Piano and Meow switch in each section, or as the default in Settings.</p>
      <div class="ix-grid">${arrange(list).map((s) => tile(s.name, s.ok, s.how)).join('')}</div>`;
  }

  const BODY = { badges: badgesHTML, themes: themesHTML, rings: ringsHTML, sounds: soundsHTML };
  function html() {
    const tabs = `<div class="chips ix-tabs" role="tablist">${PARTS.map(([id, label]) =>
      `<button class="chip${part === id ? ' on' : ''}" role="tab" aria-selected="${part === id}" data-act="ixPart" data-id="${id}">${label}</button>`).join('')}</div>`;
    // The sort options sit inside the filter button, in two steps: owned or not, then by name.
    const seg = (key, list, cur) => `<div class="seg ix-seg">${list.map(([id, label]) => `<button class="${id === cur ? 'on' : ''}" data-act="${key}" data-id="${id}" aria-pressed="${id === cur}">${label}</button>`).join('')}</div>`;
    const filter = `<div class="filter-wrap">
        <button class="filter-btn${sorting() ? ' active' : ''}" type="button" data-act="ixFilter" aria-expanded="${filterOpen}" aria-label="Sort" title="Sort"><span class="ico ico-filter" aria-hidden="true"></span></button>
        ${filterOpen ? `<div class="filter-pop" role="dialog" aria-label="Sort">
          <p class="filter-h">First</p>${seg('ixOwn', OWN_SORTS, ownSort)}
          <p class="filter-h">Then</p>${seg('ixName', NAME_SORTS, nameSort)}
        </div>` : ''}
      </div>`;
    return `<div class="ix-top">${tabs}${filter}</div><div class="ix-body">${BODY[part]()}</div>`;
  }

  AT.define({
    id: 'indexroom',
    title: 'Index',
    wide: true,
    mount(el) {
      el.addEventListener('click', (e) => {
        const b = e.target.closest('[data-act="ixPart"], [data-act="ixOwn"], [data-act="ixName"], [data-act="ixFilter"]');
        if (!b) return;
        const act = b.dataset.act;
        if (act === 'ixFilter') filterOpen = !filterOpen;
        else if (act === 'ixPart') { part = b.dataset.id; filterOpen = false; }
        else if (act === 'ixOwn') { ownSort = b.dataset.id; try { localStorage.setItem('meh.ixOwn', ownSort); } catch (err) { /* kept until reload */ } }
        else { nameSort = b.dataset.id; try { localStorage.setItem('meh.ixName', nameSort); } catch (err) { /* kept until reload */ } }
        el.innerHTML = html();
      });
      el.innerHTML = html();
      rootEl = el;
      filterOpen = false;
      if (!docBound) {
        docBound = true;
        // A tap anywhere else, or Escape, closes the sort options. Attached once, for whichever Index is on screen.
        document.addEventListener('click', (e) => {
          // A tap on something the Index just redrew (its own buttons) is not a tap outside.
          if (!filterOpen || !rootEl || !rootEl.isConnected || !e.target.isConnected || rootEl.contains(e.target)) return;
          filterOpen = false; rootEl.innerHTML = html();
        });
        document.addEventListener('keydown', (e) => {
          if (e.key !== 'Escape' || !filterOpen || !rootEl || !rootEl.isConnected) return;
          filterOpen = false; rootEl.innerHTML = html();
          const fb = rootEl.querySelector('[data-act="ixFilter"]'); if (fb) fb.focus();
        });
      }
    },
    update(el) { if (el) el.innerHTML = html(); },
    serialize() { return {}; },
    restore() {},
    reset() {}
  });
})();
