import { json, currentUser } from './_lib.js';

// Sent about once a minute while a player is signed in. Friends see a green dot while this is recent.
export async function onRequestPost({ request, env }) {
  const me = await currentUser(request, env);
  if (!me) return json({ error: 'Sign in first.' }, 401);
  await env.DB.prepare('UPDATE users SET last_seen = ? WHERE id = ?').bind(Date.now(), me.id).run();
  return json({ ok: true });
}
