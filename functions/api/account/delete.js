import { json, readJson, currentUser, hashPassword, sameText, clearSessionCookie, LIMITS, tooMany, noteAttempt, deleteAccount } from './index.js';

// POST { password, confirm: 'DELETE' }: deletes your account for good. Needs your password, so a borrowed signed-in
// phone can't do it, and sent as JSON, so another site can't trigger it.
export async function onRequestPost({ request, env, waitUntil }) {
  const user = await currentUser(request, env);
  if (!user) return json({ error: 'Sign in first.' }, 401);
  const body = await readJson(request);
  if (!body || body.confirm !== 'DELETE') return json({ error: 'Type DELETE to confirm.' }, 400);
  const keys = [['login:' + user.username, LIMITS.LOGIN_USER]];
  if (await tooMany(env, keys)) return json({ error: 'Too many tries. Wait 15 minutes, then try again.' }, 429);
  const row = await env.DB.prepare('SELECT pass_salt, pass_hash FROM users WHERE id = ?').bind(user.id).first();
  const check = await hashPassword(String(body.password || ''), row.pass_salt);
  if (!sameText(check.hash, row.pass_hash)) { await noteAttempt(env, keys.map(([k]) => k)); return json({ error: 'That password is not right.' }, 401); }
  await deleteAccount(env, user.id, waitUntil);
  return json({ ok: true, message: 'Your account and its data are deleted.' }, 200, { 'set-cookie': clearSessionCookie() });
}
