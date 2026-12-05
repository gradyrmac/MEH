import { json, readJson, currentUser } from './_lib.js';

// One-time referral: a player can say who referred them, once. Both sides get 250 Brots (counted on the client from /api/me).
export async function onRequestPost({ request, env }) {
  const me = await currentUser(request, env);
  if (!me) return json({ error: 'Sign in first.' }, 401);
  const body = await readJson(request);
  if (!body) return json({ error: 'Something went wrong. Try again.' }, 400);

  const name = String(body.username || '').trim().replace(/^@/, '').toLowerCase();
  if (!/^[a-z0-9_]{3,20}$/.test(name)) return json({ error: 'Enter a valid @username.' }, 400);
  if (name === me.username) return json({ error: 'You cannot refer yourself.' }, 400);

  const mine = await env.DB.prepare('SELECT referred_by FROM users WHERE id = ?').bind(me.id).first();
  if (mine && mine.referred_by) return json({ error: 'You have already been referred.' }, 409);

  const them = await env.DB.prepare('SELECT id, username, referred_by FROM users WHERE username = ?').bind(name).first();
  if (!them) return json({ error: 'No account has that username.' }, 404);
  if (them.referred_by === me.id) return json({ error: 'That account was referred by you, so it cannot refer you back.' }, 400);

  // The WHERE clause stops a second referral if two requests race.
  // referred_at dates the referral (the Prelude launch event counts referrals before a deadline).
  try {
    await env.DB.prepare('UPDATE users SET referred_by = ?, referred_at = ? WHERE id = ? AND referred_by IS NULL').bind(them.id, Date.now(), me.id).run();
  } catch (e) {
    await env.DB.prepare('UPDATE users SET referred_by = ? WHERE id = ? AND referred_by IS NULL').bind(them.id, me.id).run();   // before the migration
  }
  return json({ referredBy: them.username });
}
