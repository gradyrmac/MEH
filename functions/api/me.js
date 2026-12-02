import { json, currentUser } from './_lib.js';

// The admin account gets the preview unlocks on the client. Nothing on the server depends on it.
export async function onRequestGet({ request, env }) {
  const user = await currentUser(request, env);
  if (!user) return json({ user: null });
  return json({ user: { username: user.username, display: user.display, admin: user.username === 'admin' } });
}
