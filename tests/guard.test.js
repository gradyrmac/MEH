// The save guard (functions/api/_guard.js): honest play always passes; edited numbers are held back.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import BAL from '../js/balance.js';
import { guardSave, maxLevel, LIMIT } from '../functions/api/_guard.js';

const MIN = 60000, now = Date.UTC(2026, 11, 10, 18);
const S = (econ, xp, extra = {}) => ({ 'meh.econ': JSON.stringify(econ), 'meh.xp': JSON.stringify(xp), ...extra });
const ctx = (o = {}) => ({ now, admin: false, referrals: 0, discordBonus: false, gainDay: null, gainSoFar: 0, ...o });
const econ = (s) => JSON.parse(s['meh.econ']);

test('honest play passes untouched: a strong run every minute, daily XP, a level-up reward, buying an affordable theme', () => {
  const old = S({ score: 50000, runXp: 300, runBrots: 60 }, { xp: 400, day: '2026-12-09', brots: 200, top: 10, paid: {} }, { 'meh.unlocks': '[]' });
  const next = S({ score: 50000 + 10 * 900, runXp: 300, runBrots: 60 }, { xp: 412, day: '2026-12-10', brots: 260, top: 11, paid: { mono: 2500 } }, { 'meh.unlocks': '["mono"]' });
  const g = guardSave(old, next, now - 10 * MIN, ctx());
  assert.deepEqual(g.clamped, []);
  assert.deepEqual(g.save, next);
});

test('an edited score is held to what the time since the last save allows', () => {
  const old = S({ score: 1000, runXp: 0, runBrots: 0 }, { xp: 0 });
  const g = guardSave(old, S({ score: 9999999, runXp: 0, runBrots: 0 }, { xp: 0 }), now - 2 * MIN, ctx());
  assert.deepEqual(g.clamped, ['score']);
  assert.equal(econ(g.save).score, 1000 + 2 * LIMIT.SCORE_PER_MIN + LIMIT.SCORE_SLACK);
});

test('a daily ceiling on top, even when saving every minute all day', () => {
  let save = S({ score: 0 }, { xp: 0 }), at = now, gain = 0, day = null;
  for (let i = 0; i < 24 * 60; i++) {
    const want = S({ score: econ(save).score + 2000 }, { xp: 0 });
    const g = guardSave(save, want, at, ctx({ now: at + MIN, gainDay: day, gainSoFar: gain }));
    save = g.save; at += MIN; gain = g.gainSoFar; day = g.gainDay;
  }
  assert.ok(econ(save).score <= 2 * LIMIT.DAILY_SCORE, 'at most two days of the daily limit (the clock crossed midnight UTC)');
});

test('older totals never grow; best Sonuscore never above 1000; theme prices cannot be zeroed', () => {
  const old = S({ score: 0, runXp: 100, runBrots: 20 }, { xp: 0, paid: { galaxy: 20000 } }, { 'meh.runxp': '50', 'meh.unlocks': '["galaxy"]' });
  const next = S({ score: 0, runXp: 90000, runBrots: 90000 }, { xp: 0, paid: { galaxy: 0 } }, { 'meh.runxp': '99999', 'meh.unlocks': '["galaxy"]', 'meh.stats': JSON.stringify({ bestScore: 5000 }) });
  const g = guardSave(old, next, now - MIN, ctx());
  assert.equal(econ(g.save).runXp, 100); assert.equal(econ(g.save).runBrots, 20);
  assert.equal(g.save['meh.runxp'], '50');
  assert.equal(JSON.parse(g.save['meh.stats']).bestScore, 1000);
  assert.equal(JSON.parse(g.save['meh.xp']).paid.galaxy, 20000);
});

test('themes the account could never afford are taken back; owned ones stay', () => {
  const old = S({ score: 0 }, { xp: 0, paid: {} }, { 'meh.unlocks': '["heat"]' });
  const next = S({ score: 0 }, { xp: 0, paid: {} }, { 'meh.unlocks': '["heat","galaxy","royalty","gameboy","synth"]' });
  const g = guardSave(old, next, now - MIN, ctx());
  assert.deepEqual(JSON.parse(g.save['meh.unlocks']), ['heat']);
  assert.ok(g.clamped.includes('unlock:galaxy'));
});

test('a first save can bring guest play, within limits; the admin is never limited', () => {
  const g = guardSave(null, S({ score: 80000, runXp: 500, runBrots: 100 }, { xp: 300, brots: 900, top: 20 }), null, ctx());
  assert.deepEqual(g.clamped, []);
  const big = guardSave(null, S({ score: 9e9 }, { xp: 0 }), null, ctx());
  assert.equal(econ(big.save).score, LIMIT.FIRST_SAVE_SCORE);
  const admin = guardSave(null, S({ score: 9e9, runXp: 9e9 }, { xp: 9e9 }), null, ctx({ admin: true }));
  assert.deepEqual(admin.clamped, []);
});

test('the level friends see is limited by the checked XP', () => {
  const save = S({ score: 10000 }, { xp: 100 });
  const L = maxLevel(save, ctx());
  const xp = 1000 + 100 + LIMIT.BADGES * BAL.BADGE_XP;
  assert.ok(xp >= BAL.LEVEL_START[L] && (L === BAL.MAX_LEVEL || xp < BAL.LEVEL_START[L + 1]));
  assert.equal(maxLevel(save, ctx({ admin: true })), BAL.MAX_LEVEL);
});

test('the highest level reached keeps what it had, but can not be pushed past what the progress allows', () => {
  const old = S({ score: 118399 }, { xp: 70, top: 27, brots: 12 });
  assert.deepEqual(guardSave(old, old, now - MIN, ctx({ referrals: 1 })).clamped, [], 'an older, higher top stays');
  const g = guardSave(old, S({ score: 118399 }, { xp: 70, top: 100, brots: 12 }), now - MIN, ctx({ referrals: 1 }));
  assert.ok(g.clamped.includes('top'));
  const top = JSON.parse(g.save['meh.xp']).top;
  assert.ok(top >= 27 && top < 50, 'held to what the older, cheaper level curve allows: ' + top);
});
