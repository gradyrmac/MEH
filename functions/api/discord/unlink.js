import { json, readJson, currentUser } from '../_lib.js';

// Removes the saved Discord id and name. Sent as JSON, so another site cannot trigger it.
export async function onRequestPost({ request, env }) {
  const user = await currentUser(request, env);
  if (!user) return json({ error: 'Sign in first.' }, 401);
  if (!(await readJson(request))) return json({ error: 'Bad request.' }, 400);
  await env.DB.prepare('UPDATE users SET discord_id = NULL, discord_name = NULL WHERE id = ?').bind(user.id).run();
  return json({ ok: true, message: 'Discord unlinked.' });
}
