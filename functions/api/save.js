import { json, readJson, currentUser, SAVE_KEYS, SAVE_MAX } from './_lib.js';
import { guardSave, maxLevel } from './_guard.js';

// GET returns the saved progress. POST replaces it. Only the MEH progress keys are accepted.
export async function onRequestGet({ request, env }) {
  const user = await currentUser(request, env);
  if (!user) return json({ error: 'Sign in first.' }, 401);
  const row = await env.DB.prepare('SELECT save_json, saved_at FROM users WHERE id = ?').bind(user.id).first();
  return json({ save: row && row.save_json ? JSON.parse(row.save_json) : null, savedAt: row ? row.saved_at : null });
}

export async function onRequestPost({ request, env }) {
  const user = await currentUser(request, env);
  if (!user) return json({ error: 'Sign in first.' }, 401);
  const body = await readJson(request);
  if (!body || !body.save || typeof body.save !== 'object') return json({ error: 'Nothing to save.' }, 400);
  const clean = {};
  for (const k of SAVE_KEYS) {
    if (typeof body.save[k] === 'string') clean[k] = body.save[k];
  }
  if (JSON.stringify(clean).length > SAVE_MAX) return json({ error: 'Saved progress is too big. Remove a profile MIDI and try again.' }, 413);
  const now = Date.now();
  // Check the growth since the last save (functions/api/_guard.js) before keeping it.
  const row = await env.DB.prepare('SELECT save_json, saved_at, econ_day, econ_gain, discord_bonus FROM users WHERE id = ?').bind(user.id).first();
  const refs = await env.DB.prepare('SELECT (SELECT COUNT(*) FROM users WHERE referred_by = ?) + (SELECT COUNT(*) FROM users WHERE id = ? AND referred_by IS NOT NULL) AS n').bind(user.id, user.id).first();
  const ctx = { now, admin: user.username === 'admin', referrals: refs ? refs.n : 0, discordBonus: !!(row && row.discord_bonus), gainDay: row && row.econ_day, gainSoFar: row && row.econ_gain };
  const old = row && row.save_json ? JSON.parse(row.save_json) : null;
  const g = guardSave(old, clean, row ? row.saved_at : null, ctx);
  const text = JSON.stringify(g.save);
  await env.DB.prepare('UPDATE users SET save_json = ?, saved_at = ?, econ_day = ?, econ_gain = ? WHERE id = ?').bind(text, now, g.gainDay, g.gainSoFar, user.id).run();
  if (body.pub && typeof body.pub === 'object') {
    const pub = cleanPublic(body.pub);
    pub.level = Math.min(pub.level, maxLevel(g.save, ctx));   // friends never see a level the checked progress can't reach
    await env.DB.prepare('UPDATE users SET public_json = ? WHERE id = ?').bind(JSON.stringify(pub), user.id).run();
  }
  // When something was held back, send the checked copy so the device uses it too.
  return json(g.clamped.length ? { ok: true, savedAt: now, clamped: g.clamped, save: g.save } : { ok: true, savedAt: now });
}

// What friends may see: a picture, a level, a name, and the card only when it is published. Anything else is dropped.
function cleanPublic(p) {
  const pfp = typeof p.pfp === 'string' && p.pfp.startsWith('data:image/') && p.pfp.length < 60000 ? p.pfp : null;
  const card = p.published && p.card && typeof p.card === 'object' ? p.card : null;
  const values = {};
  if (p.values && typeof p.values === 'object') {
    Object.keys(p.values).slice(0, 6).forEach((k) => { if (k.length <= 20) values[k] = String(p.values[k]).slice(0, 24); });
  }
  const joined = typeof p.joined === 'string' ? p.joined.slice(0, 60) : '';
  const theme = typeof p.theme === 'string' ? p.theme.slice(0, 30) : '';
  const badgeNames = card && Array.isArray(p.badgeNames) ? p.badgeNames.slice(0, 6).map((n) => String(n).slice(0, 40)) : [];
  const out = { name: typeof p.name === 'string' ? p.name.slice(0, 60) : '', pfp, level: Math.max(1, Math.min(100, Number(p.level) || 1)), card, values, joined, theme, badgeNames };
  return JSON.stringify(out).length > 150000 ? { name: '', pfp: null, level: 1, card: null, values: {}, joined: '', theme: '' } : out;
}
