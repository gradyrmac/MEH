import BAL from '../../js/balance.js';

/* Save guard (Round 32): progress is earned in the browser, so the server checks every save against the account's
   last save before keeping it. A save can only grow as fast as real play allows. Anything past that is held back
   to the most it could honestly be, and the player's device is told to use the checked copy.

   The limits come from how MEH scores, not guesses:
   - A run's Sonuscore is at most 1000, and a run is timed as at least 30 s (js/sonuscore.js MIN_TIMED_MS),
     so the summed Sonuscore can't grow faster than 2000 a minute, however good you are.
   - On top of that, at most DAILY_SCORE a day (about ten hours of very strong play).
   - The daily XP (meh.xp) is at most DAILY_XP a day.
   - The older XP and Brot totals (from earlier versions of MEH) can only go down, never up.
   - Bought themes must be affordable with the most Brots the account could have earned.
   - The level friends see can't be higher than the most XP the account could have.

   Old values are never cut. Only the growth since the last save is checked, so nobody loses progress they had. */

export const LIMIT = {
  SCORE_PER_MIN: 2000,     // 1000 per run ÷ 30 s minimum run
  MAX_GAP_MIN: 240,        // a long gap between saves counts as at most 4 hours of play
  SCORE_SLACK: 3000,       // room for a run that finished right after the last save
  DAILY_SCORE: 120000,     // summed Sonuscore per day (UTC), about ten hours of very strong play
  FIRST_SAVE_SCORE: 150000,// a new account's first save can bring this much play from before signing up
  DAILY_XP: 120,           // the most daily XP a day can give (10 + 1 per week of streak, with room)
  LEGACY_XP: 20000,        // older totals a first save may bring
  LEGACY_BROTS: 4000,
  BEST_SCORE: 1000,
  BADGES: 60               // more than the number of badges, for the most badge XP and Brots possible
};

const num = (v) => (Number.isFinite(Number(v)) ? Number(v) : 0);
const parse = (t) => { try { const v = JSON.parse(t); return v && typeof v === 'object' ? v : null; } catch (e) { return null; } };
const dayOf = (ms) => new Date(ms).toISOString().slice(0, 10);

// old, next: the saves as stored ({ 'meh.econ': '{...}', ... }); oldAt: when the old one was saved (ms) or null.
// ctx: { now, admin, referrals, discordBonus, gainDay, gainSoFar }.
// Returns { save, clamped: [what was held back], gainDay, gainSoFar } where gainSoFar is today's summed score growth.
export function guardSave(old, next, oldAt, ctx) {
  const out = { ...next };
  const clamped = [];
  const now = ctx.now || Date.now();
  const first = !old || !Object.keys(old).length;
  old = old || {};
  const today = dayOf(now);
  let gainSoFar = ctx.gainDay === today ? num(ctx.gainSoFar) : 0;

  // ---- Summed Sonuscore and the older run totals (meh.econ, meh.runxp)
  const oe = parse(old['meh.econ']) || {}, ne = parse(next['meh.econ']);
  if (ne) {
    const before = num(oe.score);
    let after = Math.max(0, num(ne.score));
    if (!ctx.admin && after > before) {
      const gapMin = oldAt ? Math.min(LIMIT.MAX_GAP_MIN, Math.max(0, (now - oldAt) / 60000)) : LIMIT.MAX_GAP_MIN;
      let room = first ? LIMIT.FIRST_SAVE_SCORE : LIMIT.SCORE_PER_MIN * gapMin + LIMIT.SCORE_SLACK;
      if (!first) room = Math.min(room, Math.max(0, LIMIT.DAILY_SCORE - gainSoFar));
      if (after - before > room) { after = before + room; clamped.push('score'); }
      if (!first) gainSoFar += after - before;
    }
    ne.score = Math.round(after * 10) / 10;
    for (const [k, cap] of [['runXp', LIMIT.LEGACY_XP], ['runBrots', LIMIT.LEGACY_BROTS]]) {
      const was = num(oe[k]), want = Math.max(0, num(ne[k]));
      const ok = ctx.admin ? want : first ? Math.min(want, cap) : Math.min(want, was);
      if (ok !== want) clamped.push(k);
      ne[k] = ok;
    }
    out['meh.econ'] = JSON.stringify(ne);
  }
  if (typeof next['meh.runxp'] === 'string') {
    const was = num(old['meh.runxp']), want = Math.max(0, num(next['meh.runxp']));
    const ok = ctx.admin ? want : first ? Math.min(want, LIMIT.LEGACY_XP) : Math.min(want, was);
    if (ok !== want) clamped.push('runxp');
    out['meh.runxp'] = String(ok);
  }

  // ---- Daily XP and the ledger (meh.xp: { xp, day, brots, paid })
  const ol = parse(old['meh.xp']) || {}, nl = parse(next['meh.xp']);
  if (nl) {
    if (!ctx.admin) {
      const days = oldAt ? Math.max(1, Math.ceil((now - oldAt) / 864e5) + 1) : 365;
      const xpRoom = first ? LIMIT.DAILY_XP * 365 : LIMIT.DAILY_XP * days;
      if (num(nl.xp) - num(ol.xp) > xpRoom) { nl.xp = num(ol.xp) + xpRoom; clamped.push('dailyXp'); }
      // Ledger Brots come from level-up rewards and the daily streak reward. They can grow by the rewards for the
      // levels this save could newly reach, plus the daily reward for each day, plus the school-email pack.
      out['meh.xp'] = JSON.stringify(nl);   // so the level below counts the checked daily XP
      const reach = maxLevel(out, ctx);
      const fromTop = first ? 1 : Math.max(1, num(ol.top) || 1);
      let levelRoom = 0;
      for (let n = fromTop + 1; n <= reach; n++) levelRoom += num(BAL.levelBrots(n));
      const brotRoom = levelRoom + Math.floor(LIMIT.DAILY_XP / BAL.BROT_DIVISOR) * (first ? 365 : days) + BAL.FRUTIGER_PACK_BROTS;
      if (num(nl.brots) - num(ol.brots) > brotRoom) { nl.brots = num(ol.brots) + brotRoom; clamped.push('ledgerBrots'); }
      // The highest level reached (it opens level rewards) can't pass what was already recorded or what this save
      // could reach, on the current curve or the older one.
      const topCap = Math.max(first ? 1 : num(ol.top), reach, BAL.legacyLevel(maxXp(out, ctx)));
      if (nl.top != null && num(nl.top) > topCap) { nl.top = topCap; clamped.push('top'); }
      // What you paid for themes can't be lowered below what they cost.
      const paid = nl.paid && typeof nl.paid === 'object' ? nl.paid : {};
      const oldPaid = ol.paid && typeof ol.paid === 'object' ? ol.paid : {};
      for (const id of Object.keys(paid)) {
        const floor = oldPaid[id] != null ? num(oldPaid[id]) : Math.min(num(BAL.PRICE[id]), BAL.LEGACY_PRICE[id] != null ? num(BAL.LEGACY_PRICE[id]) : num(BAL.PRICE[id]));
        if (num(paid[id]) < floor) { paid[id] = floor; clamped.push('paid'); }
      }
      nl.paid = paid;
    }
    out['meh.xp'] = JSON.stringify(nl);
  }

  // ---- Best Sonuscore can't be above the maximum
  const ns = parse(next['meh.stats']);
  if (ns) {
    for (const k of ['bestScore', 'pendingBest']) {
      if (num(ns[k]) > LIMIT.BEST_SCORE) { ns[k] = LIMIT.BEST_SCORE; clamped.push(k); }
    }
    out['meh.stats'] = JSON.stringify(ns);
  }

  // ---- Bought themes must be affordable with the most Brots this account could have earned
  const ce = parse(out['meh.econ']) || {}, cl = parse(out['meh.xp']) || {};
  const maxBrots = Math.floor(num(ce.score) / BAL.RUN_BROTS_DIVISOR) + num(ce.runBrots) + num(cl.brots)
    + LIMIT.BADGES * BAL.BADGE_BROTS + num(ctx.referrals) * BAL.REFERRAL_BROTS
    + (ctx.discordBonus ? BAL.DISCORD_BROTS : 0) + BAL.FRUTIGER_PACK_BROTS;
  const priceOf = (id) => {
    const p = cl.paid && cl.paid[id] != null ? num(cl.paid[id]) : BAL.LEGACY_PRICE[id] != null ? num(BAL.LEGACY_PRICE[id]) : num(BAL.PRICE[id]);
    return p;
  };
  const nu = (() => { try { const v = JSON.parse(next['meh.unlocks']); return Array.isArray(v) ? v : null; } catch (e) { return null; } })();
  if (nu && !ctx.admin) {
    const ou = (() => { try { const v = JSON.parse(old['meh.unlocks']); return Array.isArray(v) ? v : []; } catch (e) { return []; } })();
    const keep = nu.filter((id) => ou.includes(id) || !(id in BAL.PRICE));   // owned before, or not a priced theme
    let spent = keep.reduce((s, id) => s + (id in BAL.PRICE ? priceOf(id) : 0), 0);
    // A newly bought theme costs today's price (the older, lower prices only apply to themes owned before).
    const newPrice = (id) => Math.max(num(BAL.PRICE[id]), cl.paid && cl.paid[id] != null ? num(cl.paid[id]) : 0);
    for (const id of nu) {
      if (keep.includes(id)) continue;
      if (spent + newPrice(id) <= maxBrots) { keep.push(id); spent += newPrice(id); } else clamped.push('unlock:' + id);
    }
    out['meh.unlocks'] = JSON.stringify(nu.filter((id) => keep.includes(id)));
  }

  return { save: out, clamped: [...new Set(clamped)], gainDay: today, gainSoFar };
}

// The highest level this account's checked progress could reach (for the level friends see).
// The most XP this save could hold: every source at its highest.
function maxXp(save, ctx) {
  const e = parse(save['meh.econ']) || {}, l = parse(save['meh.xp']) || {};
  return Math.floor(num(e.score) / BAL.RUN_XP_DIVISOR) + num(e.runXp) + num(save['meh.runxp']) + num(l.xp)
    + LIMIT.BADGES * BAL.BADGE_XP + num(ctx.referrals) * BAL.REFERRAL_XP;
}
export function maxLevel(save, ctx) {
  if (ctx.admin) return BAL.MAX_LEVEL;
  const xp = maxXp(save, ctx);
  let L = 1;
  while (L < BAL.MAX_LEVEL && xp >= BAL.LEVEL_START[L + 1]) L++;
  return L;
}
