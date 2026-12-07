import { json, readJson, currentUser } from '../_lib.js';
import { setVerified } from './_roles.js';

// Removes the saved Discord id and name. Sent as JSON, so another site cannot trigger it.
export async function onRequestPost({ request, env, waitUntil }) {
  const user = await currentUser(request, env);
  if (!user) return json({ error: 'Sign in first.' }, 401);
  if (!(await readJson(request))) return json({ error: 'Bad request.' }, 400);
  const before = await env.DB.prepare('SELECT discord_id FROM users WHERE id = ?').bind(user.id).first();
  await env.DB.prepare('UPDATE users SET discord_id = NULL, discord_name = NULL WHERE id = ?').bind(user.id).run();
  // Back to Unverified in the MEH server.
  if (before && before.discord_id) {
    const roles = setVerified(env, before.discord_id, false).catch(() => 0);
    if (waitUntil) waitUntil(roles); else await roles;
  }
  return json({ ok: true, message: 'Discord unlinked.' });
}
