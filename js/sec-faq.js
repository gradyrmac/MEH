/* Section: FAQ. How XP, Brots, Sonuscore, streaks and badges work, plus what MEH records and how to opt out.
   The numbers come from window.MEH_BALANCE (js/balance.js) and AT.badgeList (set in sec-profile.js), so this page always matches the code.
   Also holds AT.track, which sends anonymous visit and run records (see the privacy policy). */
(function () {
  'use strict';
  const AT = window.AT;

  /* ---------- anonymous records ---------- */
  const OPT_OUT = 'meh.noStats';
  // A browser sending Global Privacy Control counts as opted out, whatever the box says.
  const gpc = () => { try { return navigator.globalPrivacyControl === true; } catch (e) { return false; } };
  const optedOut = () => { if (gpc()) return true; try { return localStorage.getItem(OPT_OUT) === '1'; } catch (e) { return false; } };
  AT.setStatsOptOut = (off) => { try { localStorage.setItem(OPT_OUT, off ? '1' : '0'); } catch (e) { /* not saved */ } };

  // A random ID kept on this device. It is not your name, email or IP address.
  function visitorId() {
    try {
      let v = localStorage.getItem('meh.visitor');
      if (!v) {
        v = (window.crypto && crypto.randomUUID) ? crypto.randomUUID() : Math.random().toString(36).slice(2) + Date.now().toString(36);
        localStorage.setItem('meh.visitor', v);
      }
      return v;
    } catch (e) { return ''; }
  }

  // Where this device first came from: a ?src= tag on the link, else the site host that linked to MEH, else direct.
  function sourceOf() {
    try {
      let s = localStorage.getItem('meh.src');
      if (s === null) {
        const tag = new URLSearchParams(location.search).get('src');
        let host = '';
        try { host = document.referrer ? new URL(document.referrer).hostname : ''; } catch (e) { host = ''; }
        s = tag ? 'tag:' + tag.slice(0, 40) : (host && host !== location.hostname ? 'site:' + host.slice(0, 80) : 'direct');
        localStorage.setItem('meh.src', s);
      }
      return s;
    } catch (e) { return ''; }
  }

  AT.trackEvent = (kind, data) => {
    if (optedOut()) return;
    const body = JSON.stringify({ kind, data: data || {}, visitor: visitorId(), src: sourceOf() });
    try { fetch('/api/event', { method: 'POST', headers: { 'content-type': 'application/json' }, body, keepalive: true }).catch(() => {}); } catch (e) { /* offline or blocked */ }
  };

  // One visit record per day.
  (function trackVisit() {
    const today = new Date().toDateString();
    try {
      if (localStorage.getItem('meh.visitDay') === today) return;
      localStorage.setItem('meh.visitDay', today);
    } catch (e) { return; }
    AT.trackEvent('visit');
  })();

  /* ---------- the FAQ page ---------- */
  const esc = (t) => String(t).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const n = (x) => Number(x).toLocaleString();

  function badgeRows() {
    const list = AT.badgeList ? AT.badgeList() : [];
    return list.map((b) => {
      const reward = b.status ? 'Status badge, no extra reward' : (b.brots ? '+' + n(b.brots) + ' Brots' : 'No Brots') + ' and ' + n(window.MEH_BALANCE.BADGE_XP) + ' XP';
      return `<tr><th scope="row">${esc(b.name)}</th><td>${esc(b.desc)}</td><td>${esc(reward)}</td></tr>`;
    }).join('');
  }

  function faqHTML() {
    const R = AT.balance || window.MEH_BALANCE;
    return `
    <div class="faq">
      <p class="faq-lead">Short answers first, then the detail. Every number here is the number the site uses.</p>

      <details class="faq-item" open>
        <summary>What is the difference between XP and Brots?</summary>
        <p><b>XP</b> decides your level. Going from level L to L + 1 costs ${R.LEVEL_BASE_XP} + ${R.LEVEL_STEP_XP} × L² XP, so each step costs more than the last. That is ${n(AT.levelCost(1))} XP for level 2, ${n(AT.levelCost(99))} XP for the step to level ${R.MAX_LEVEL}, and ${n(AT.xpForLevel(R.MAX_LEVEL))} XP in total to reach level ${R.MAX_LEVEL}.</p>
        <p><b>Brots</b> are the Shop currency. From play they come at ${R.BROT_SHARE_TEXT} of your XP: a run with Sonuscore 500 gives ${n(500 / R.RUN_XP_DIVISOR)} XP and ${n(500 / R.RUN_BROTS_DIVISOR)} Brots. Levels on the track with no named reward pay Brots too: ${R.BROT_TIERS.map((t) => n(t.brots) + ' from level ' + t.from).join(', ')}. Badges pay what the badge list says, and each referral pays both people ${n(R.REFERRAL_XP)} XP and ${n(R.REFERRAL_BROTS)} Brots. Buying a theme spends Brots, and spending never lowers your XP or your level.</p>
      </details>

      <details class="faq-item">
        <summary>How do I get XP?</summary>
        <ul>
          <li><b>Opening MEH:</b> ${n(R.DAILY_XP_BASE)} XP a day on your streak, plus ${n(R.DAILY_XP_PER_WEEK)} more for each full week of streak. There is no cap.</li>
          <li><b>Speedruns, quizzes and streaks:</b> your Sonuscore ÷ ${R.RUN_XP_DIVISOR}. Endless training gives none.</li>
          <li><b>Badges:</b> ${n(R.BADGE_XP)} XP for each badge you hold.</li>
          <li><b>Referrals:</b> ${n(R.REFERRAL_XP)} XP when you refer someone, and ${n(R.REFERRAL_XP)} XP when someone refers you.</li>
        </ul>
      </details>

      <details class="faq-item">
        <summary>How do I get Brots?</summary>
        <ul>
          <li><b>Opening MEH:</b> ${R.BROT_SHARE_TEXT} of your daily XP, so ${n(R.DAILY_XP_BASE / R.BROT_DIVISOR)} Brots a day at first. There is no cap.</li>
          <li><b>Speedruns, quizzes and streaks:</b> your Sonuscore ÷ ${R.RUN_BROTS_DIVISOR}, added up over all your runs, so short runs count too.</li>
          <li><b>Badges:</b> each badge pays ${n(R.BADGE_BROTS)} Brots once. Discord Linked pays ${n(R.DISCORD_BROTS)} Brots instead, once ever: unlinking keeps them, and relinking never pays again. The full list is below.</li>
          <li><b>Referrals:</b> ${n(R.REFERRAL_BROTS)} Brots when you refer someone, and ${n(R.REFERRAL_BROTS)} Brots when someone refers you.</li>
        </ul>
        <p>There is no daily cap. Every run and every day adds to your totals, so playing more always pays more, but progress still takes time. Referrals pay Brots and XP to both people.</p>
      </details>

      <details class="faq-item">
        <summary>What is Sonuscore?</summary>
        <p>Sonuscore measures how much you can hear and tell apart, and how fast. It runs from 0 toward 1000:</p>
        <p><b>Sonuscore = 1000 × (1 − e^(−bits per minute × difficulty ÷ 220))</b></p>
        <ul>
          <li><b>Bits per answer:</b> how much one answer tells you. More options in the pool is worth more. Misses lower it, and guessing at chance is worth nothing.</li>
          <li><b>Answers per minute:</b> only the time you spend answering counts. Playback and the gap between questions do not.</li>
          <li><b>Difficulty:</b> from 1× to 2.5×, set by the harder settings below. In Tuning, fewer cents multiply it further.</li>
        </ul>
        <p>Skips, timeouts and answers given before the question has finished count as misses. The card says "Too early" for those.</p>
      </details>

      <details class="faq-item">
        <summary>How are quizzes and streaks scored?</summary>
        <p>The same way as a speedrun, by how long the run took. A speedrun's time is its length. A quiz or streak's time is the time you spent answering.</p>
        <ul>
          <li>A run with under 30 seconds of answering is timed as 30 seconds, so a few quick answers can't spike the score.</li>
          <li>A quiz has to be finished to score. Stopping early leaves it unranked.</li>
          <li>A streak ends on your first miss. If you stop it yourself, the stop counts as that miss at your average answer time, so stopping never scores better than missing.</li>
          <li>Endless training has no Sonuscore.</li>
        </ul>
        <p>Quizzes still give a letter grade from your accuracy, next to the Sonuscore.</p>
      </details>

      <details class="faq-item">
        <summary>How do I get a higher Sonuscore?</summary>
        <p>Each harder interval setting raises difficulty:</p>
        <ol>
          <li>Any ninth or above in the pool.</li>
          <li>Notes together, or 0.15 seconds apart.</li>
          <li>Just tuning.</li>
          <li>Instant next question.</li>
        </ol>
        <p>A bigger pool raises the bits per answer, and answering right and fast raises the rest. The default setup scores about 500 with every answer right in 2 seconds. With all four settings, all 20 intervals and every answer right in 1 second, a run scores about 950. Master is above ${R.BADGE_GOALS.masterScore}, which on that setup takes every answer right in about 1.25 seconds or less.</p>
      </details>

      <details class="faq-item">
        <summary>How is Tuning scored?</summary>
        <p>Two notes play, and you say whether the second is flat, tuned (the same) or sharp. With only three answers, each one carries little information, so Tuning also counts how hard the notes are to tell apart.</p>
        <ul>
          <li><b>Cents:</b> how far off a flat or sharp note is. The difficulty is multiplied by 1× at 40 cents, 1.39× at 20, 1.94× at 10 and 2.71× at 5.</li>
          <li><b>Hard settings:</b> octave 2 in the pool (pitch differences are harder to hear that low), notes 0.8 seconds or more apart (the first note fades from memory) and instant next question.</li>
        </ul>
        <p>The hardest Tuning setup scores the same as the hardest interval setup for the same perfect pace, so Master is just as hard to reach in either.</p>
      </details>

      <details class="faq-item">
        <summary>What does locking the root do?</summary>
        <p>Locked, every question starts on the same note, the one you pick (Settings, Root). It's great for practice. But with the same reference every time, you match one changing note against a note you've memorised instead of hearing a fresh relationship, which is much easier. So a locked root halves the difficulty. On the default interval setup, two-second perfect answers drop from about 500 to about 290.</p>
      </details>

      <details class="faq-item">
        <summary>When does the clock start?</summary>
        <p>When the question can first be answered. You can't answer before then, so that time never counts against you.</p>
        <ul>
          <li><b>Intervals:</b> when the second note plays (or both, played together).</li>
          <li><b>Scales and arpeggiated chords:</b> at the first note that tells the answer apart from everything else in your pool. Major and minor differ at the 3rd note, but dorian and natural minor only at the 6th, so a bigger pool can mean a later start.</li>
          <li><b>Block chords and perfect pitch:</b> when the sound starts.</li>
          <li><b>Tuning:</b> when the second note starts.</li>
        </ul>
        <p>Answering before the clock starts counts as "Too early", a miss.</p>
      </details>

      <details class="faq-item">
        <summary>What is the bot check?</summary>
        <p>If 10 or more of your correct answers in one run all land within 0.05 seconds of each other, MEH asks you to confirm you are a person. Passing earns the Verified Human badge. Until you pass, that run's score does not count toward your best Sonuscore.</p>
      </details>

      <details class="faq-item">
        <summary>What do streaks count?</summary>
        <p>Your streak is how many days in a row you have opened MEH on this device. Miss a day and it starts again at 1. Longest answer streak is different: it is the longest run of correct answers you have had inside one run.</p>
      </details>

      <details class="faq-item">
        <summary>What do W and L mean?</summary>
        <p>Wins and losses only count in 1v1 matches against other players. They do not count solo runs. A draw or a void match counts for neither. Signed out, the stat shows a dash.</p>
      </details>

      <details class="faq-item">
        <summary>How do levels and the Shop work?</summary>
        <p>Your level goes up as your total XP passes each level's cost, up to level ${R.MAX_LEVEL}. Open the Shop from the gate, and buy a theme with Brots. Once bought, it stays yours, and you pick it under Use this theme.</p>
      </details>

      <details class="faq-item">
        <summary>How do referrals work?</summary>
        <p>Under Profile, use Who referred you? and enter the @username of the person who referred you. You can do this once. It pays ${n(R.REFERRAL_XP)} XP and ${n(R.REFERRAL_BROTS)} Brots to both of you.</p>
      </details>

      <details class="faq-item">
        <summary>What are the badges, and what do they pay?</summary>
        <table class="faq-table">
          <thead><tr><th scope="col">Badge</th><th scope="col">How to earn it</th><th scope="col">Reward</th></tr></thead>
          <tbody>${badgeRows()}</tbody>
        </table>
        <p>Bread, Bakery and I'm Better are status badges. They come from your totals, so they do not pay extra.</p>
      </details>

      <details class="faq-item">
        <summary>What does MEH record about me?</summary>
        <ul>
          <li><b>Once a day:</b> a visit record, with where you came from (a link tag, the site that linked to MEH, or direct).</li>
          <li><b>Each finished run:</b> its mode, category, length, number of questions, score, accuracy, average answer time, and whether a bot check or a jump happened.</li>
          <li><b>Linked to:</b> a random ID kept on this device, and your account ID if you are signed in. We do not store your name, email or IP address in these records.</li>
        </ul>
        <p>These records feed the statistics in the <a href="privacy.html">privacy policy</a>. You can turn them off in Settings, under Privacy. Your own stats and progress stay on this device either way.</p>
      </details>
    </div>`;
  }

  AT.define({
    id: 'faq',
    title: 'FAQ',
    wide: true,
    mount(el) {
      el.innerHTML = faqHTML();
    }
  });

  // The opt-out lives in Settings, under Privacy.
  const optBox = document.getElementById('statsOptChk');
  if (optBox) {
    optBox.checked = optedOut();
    if (gpc()) { optBox.disabled = true; optBox.parentElement.insertAdjacentHTML('afterend', '<p class="muted">Your browser sends Global Privacy Control, so nothing is recorded from it.</p>'); }
    else optBox.addEventListener('change', () => AT.setStatsOptOut(optBox.checked));
  }
})();

/* First-visit notice (Round 31): what is stored, the play stats, hearing safety, and links to the Terms and Privacy
   Policy. Shown once per browser. "Turn off play stats" is the same switch as in Settings. */
(function () {
  'use strict';
  const AT = window.AT;
  const SEEN = 'meh.noticeSeen';
  const box = document.getElementById('firstNotice');
  if (!box) return;
  let seen = false;
  try { seen = !!localStorage.getItem(SEEN); } catch (e) { seen = true; }
  if (seen) return;
  const close = () => { box.hidden = true; try { localStorage.setItem(SEEN, String(Date.now())); } catch (e) { /* storage blocked */ } };
  box.addEventListener('click', (e) => {
    const b = e.target.closest('[data-act]');
    if (!b) return;
    if (b.dataset.act === 'noticeStats') {
      if (AT.setStatsOptOut) AT.setStatsOptOut(true);
      const chk = document.getElementById('statsOptChk'); if (chk) chk.checked = true;
      if (AT.toast) AT.toast('Play stats are off on this device. You can change it in Settings.');
    }
    close();
  });
  // Wait until the welcome splash is gone, so the notice is never hidden behind it.
  const splashUp = () => { const sp = document.getElementById('splash'); return !!sp && !sp.hidden && !sp.classList.contains('out'); };
  const show = () => { if (splashUp()) { setTimeout(show, 400); return; } box.hidden = false; };
  show();
})();
