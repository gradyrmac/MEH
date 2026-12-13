/* Accessibility helper (Round 36): every slider, box and menu gets a name a screen reader can read out. Many of MEH's
   sliders sit next to a number box with the label on the row, so the label isn't tied to the slider itself. This
   names any unlabeled control from its row's label, its placeholder, or what it controls. */
(function () {
  'use strict';
  const named = (el) => el.getAttribute('aria-label') || el.getAttribute('aria-labelledby') || el.closest('label') || (el.id && document.querySelector(`label[for="${CSS.escape(el.id)}"]`));
  function nameFor(el) {
    const row = el.closest('.row, .field, .sx-row, li, tr, .set-row, div');
    let text = '';
    if (row) {
      const lab = row.querySelector('label, .lbl, .sx-label, b, strong, span');
      if (lab && !lab.contains(el)) text = lab.textContent;
      if (!text) text = [...row.childNodes].filter((n) => n.nodeType === 3).map((n) => n.textContent).join(' ');
    }
    text = (text || el.placeholder || el.title || el.dataset.pair || el.dataset.role || el.name || el.type || '').replace(/\s+/g, ' ').trim();
    if (el.type === 'range' && text && !/slider/i.test(text)) text += ' slider';
    return text.slice(0, 80) || 'Setting';
  }
  function fix(root) {
    if (!root || !root.querySelectorAll) return;
    for (const el of root.querySelectorAll('input:not([type=hidden]), select, textarea')) if (!named(el)) el.setAttribute('aria-label', nameFor(el));
  }
  const start = () => {
    fix(document.body);
    let queued = false;
    new MutationObserver(() => { if (queued) return; queued = true; requestAnimationFrame(() => { queued = false; fix(document.body); }); })
      .observe(document.body, { childList: true, subtree: true });
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start); else start();
})();
