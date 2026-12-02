/* Section: Tone Deaf. Plays a note, then a second note that is sharp, flat, or exactly the same (tuned).
   You say which. It is a Tools quiz: it does not change Sonuscore, your stats, or Training. Its tally lasts for this visit only. */
(function () {
  'use strict';
  const AT = window.AT;
  const GROUP = 'tonedeaf';

  // How far off the second note can be, in cents (a hundredth of a semitone). Smaller is harder.
  const DIFF = { easy: 40, medium: 20, hard: 8 };
  const LABEL = { easy: 'Easy · 40 cents', medium: 'Medium · 20 cents', hard: 'Hard · 8 cents' };
  const SHAPES = [['sharp', 'Sharp'], ['flat', 'Flat'], ['tuned', 'Tuned']];

  const S = {
    diff: 'easy',
    q: null,           // { root, shape, cents, answered }
    right: 0,
    total: 0,
    el: null
  };

  // Play one question: a reference note, then the second note after a short pause.
  function playQuestion() {
    const shapes = ['sharp', 'flat', 'tuned'];
    const shape = shapes[Math.floor(Math.random() * shapes.length)];
    const dev = DIFF[S.diff];
    const cents = shape === 'tuned' ? 0 : (shape === 'sharp' ? dev : -dev);
    const root = 55 + Math.floor(Math.random() * 18);   // G3 to C5
    S.q = { root, shape, cents, answered: false };
    playNotes();
    render();
  }

  // Plays the same two notes again without changing the question.
  function playNotes() {
    if (!S.q) return;
    AT.silence(GROUP);
    const ctx = AT.ensureAudio();
    const t = ctx.currentTime + 0.05;
    const hz0 = AT.hzFromMidi(S.q.root);
    const hz1 = hz0 * Math.pow(2, S.q.cents / 1200);
    AT.voice(GROUP, hz0, t, 0.9, 0.5);
    AT.voice(GROUP, hz1, t + 1.1, 0.9, 0.5);
  }

  function pick(shape) {
    if (!S.q) { AT.toast && AT.toast('Press Play first.'); return; }
    if (S.q.answered) return;
    S.q.answered = true;
    S.total += 1;
    const ok = shape === S.q.shape;
    if (ok) S.right += 1;
    render(ok ? 'good' : 'bad');
  }

  function feedbackText(ok) {
    const q = S.q;
    const word = q.shape === 'tuned' ? 'tuned, the same as the first note' : q.shape + ' by ' + Math.abs(q.cents) + ' cents';
    return (ok ? 'Right. ' : 'Not quite. ') + 'The second note was ' + word + '.';
  }

  function render(state) {
    const el = S.el;
    if (!el) return;
    const q = S.q;
    el.querySelectorAll('[data-diff]').forEach((b) => b.classList.toggle('on', b.dataset.diff === S.diff));
    el.querySelectorAll('[data-act="td-pick"]').forEach((b) => {
      b.disabled = !q || q.answered;
      b.classList.toggle('on', !!(q && q.answered && b.dataset.v === q.shape));
    });
    el.querySelector('[data-role="td-replay"]').disabled = !q;
    const fb = el.querySelector('[data-role="td-feedback"]');
    if (!q) fb.textContent = 'Press Play. You will hear two notes.';
    else if (!q.answered) fb.textContent = 'Listen, then say whether the second note was sharp, flat, or tuned.';
    else fb.textContent = feedbackText(state === 'good');
    fb.className = 'td-feedback' + (state === 'good' ? ' good' : state === 'bad' ? ' bad' : '');
    el.querySelector('[data-role="td-tally"]').textContent =
      'This visit: ' + S.right + ' right out of ' + S.total + '. Not saved, and it does not count toward anything.';
  }

  AT.define({
    id: 'tonedeaf',
    title: 'Tone Deaf',
    wide: true,
    mount(el) {
      S.el = el;
      el.innerHTML = `
        <div class="tonedeaf">
          <p class="muted">Two notes play, one after the other. Is the second note sharp, flat, or tuned?</p>
          <div class="td-row">
            <div class="seg" role="group" aria-label="Difficulty">
              ${Object.keys(DIFF).map((d) => `<button type="button" data-act="td-diff" data-diff="${d}" class="${d === S.diff ? 'on' : ''}">${d[0].toUpperCase() + d.slice(1)}</button>`).join('')}
            </div>
            <span class="muted td-diff-note" data-role="td-diffnote">${LABEL[S.diff]}</span>
          </div>
          <div class="td-actions">
            <button class="btn go" type="button" data-act="td-play">Play</button>
            <button class="btn" type="button" data-act="td-replay" data-role="td-replay" disabled>Play again</button>
          </div>
          <div class="td-answers">
            ${SHAPES.map(([v, label]) => `<button class="btn td-answer" type="button" data-act="td-pick" data-v="${v}" disabled>${label}</button>`).join('')}
          </div>
          <p class="td-feedback" data-role="td-feedback" aria-live="polite"></p>
          <p class="muted td-tally" data-role="td-tally"></p>
        </div>`;
      el.addEventListener('click', (e) => {
        const b = e.target.closest('[data-act]');
        if (!b) return;
        const act = b.dataset.act;
        if (act === 'td-diff') {
          S.diff = b.dataset.diff;
          el.querySelector('[data-role="td-diffnote"]').textContent = LABEL[S.diff];
          render();
        } else if (act === 'td-play') playQuestion();
        else if (act === 'td-replay') playNotes();
        else if (act === 'td-pick') pick(b.dataset.v);
      });
      render();
    },
    update() { render(); },
    serialize() { return {}; },
    restore() {},
    reset() { S.q = null; render(); }
  });
})();
