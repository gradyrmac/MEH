import { json, readJson, currentUser } from './_lib.js';

// The inbox has two parts. Requests are friend requests still waiting for an answer.
// Notes are everything else (requests, acceptances, later challenges). Notes stay until you clear them.
export async function onRequestGet({ request, env }) {
  const me = await currentUser(request, env);
  if (!me) return json({ error: 'Sign in first.' }, 401);
  const requests = await env.DB.prepare(
    `SELECT u.username, u.display FROM friendships f
       JOIN users u ON u.id = (CASE WHEN f.user_lo = ? THEN f.user_hi ELSE f.user_lo END)
      WHERE (f.user_lo = ? OR f.user_hi = ?) AND f.status = 'pending' AND f.requested_by != ?
      ORDER BY f.created DESC`
  ).bind(me.id, me.id, me.id, me.id).all();
  const notes = await env.DB.prepare(
    `SELECT n.id, n.kind, n.created, n.read, u.username AS from_user, u.display AS from_display
       FROM notifications n LEFT JOIN users u ON u.id = n.from_id
      WHERE n.user_id = ? ORDER BY n.created DESC LIMIT 60`
  ).bind(me.id).all();
  const unread = await env.DB.prepare('SELECT COUNT(*) AS n FROM notifications WHERE user_id = ? AND read = 0').bind(me.id).first();
  return json({
    requests: requests.results || [],
    notes: (notes.results || []).map((n) => ({ id: n.id, kind: n.kind, created: n.created, read: !!n.read, from: n.from_user, display: n.from_display })),
    unread: unread ? unread.n : 0
  });
}

export async function onRequestPost({ request, env }) {
  const me = await currentUser(request, env);
  if (!me) return json({ error: 'Sign in first.' }, 401);
  const body = await readJson(request);
  if (!body || body.action !== 'readAll') return json({ error: 'Unknown action.' }, 400);
  await env.DB.prepare('UPDATE notifications SET read = 1 WHERE user_id = ? AND read = 0').bind(me.id).run();
  return json({ ok: true });
}
