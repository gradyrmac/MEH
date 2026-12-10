import { json, readJson, currentUser, hashPassword, sameText, LIMITS, tooMany, noteAttempt, sha256 } from '../_lib.js';
import { passwordProblem } from '../_password.js';

// POST { current, next }: change your password (Round 32). Needs the current one. Every other signed-in device is
// signed out, so if someone else had your password, they lose access too.
export async function onRequestPost({ request, env }) {
  const user = await currentUser(request, env);
  if (!user) return json({ error: 'Sign in first.' }, 401);
  const body = await readJson(request);
  if (!body) return json({ error: 'Bad request.' }, 400);
  const keys = [['login:' + user.username, LIMITS.LOGIN_USER]];
  if (await tooMany(env, keys)) return json({ error: 'Too many tries. Wait 15 minutes, then try again.' }, 429);
  const row = await env.DB.prepare('SELECT pass_salt, pass_hash FROM users WHERE id = ?').bind(user.id).first();
  const check = await hashPassword(String(body.current || ''), row.pass_salt);
  if (!sameText(check.hash, row.pass_hash)) { await noteAttempt(env, keys.map(([k]) => k)); return json({ error: 'Your current password is not right.' }, 401); }
  const next = String(body.next || '');
  const weak = passwordProblem(next, user.username);
  if (weak) return json({ error: weak }, 400);
  if (next === String(body.current || '')) return json({ error: 'Pick a password different from your current one.' }, 400);
  const { salt, hash } = await hashPassword(next);
  const mine = (request.headers.get('cookie') || '').match(/(?:^|;\s*)meh_session=([^;]+)/);
  const keep = mine ? await sha256(mine[1]) : '';
  await env.DB.batch([
    env.DB.prepare('UPDATE users SET pass_salt = ?, pass_hash = ? WHERE id = ?').bind(salt, hash, user.id),
    env.DB.prepare('DELETE FROM sessions WHERE user_id = ? AND token_hash != ?').bind(user.id, keep)
  ]);
  return json({ ok: true });
}
