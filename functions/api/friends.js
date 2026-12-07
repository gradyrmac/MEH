import { json, readJson, currentUser, notify } from './_lib.js';

// Friendships are stored once per pair, with the smaller user id in user_lo.
// status is 'pending' until the other person accepts, then 'accepted'. requested_by says who asked.

export async function onRequestGet({ request, env }) {
  const me = await currentUser(request, env);
  if (!me) return json({ error: 'Sign in first.' }, 401);
  const rows = await env.DB.prepare(
    `SELECT u.id AS uid, u.username, u.display, u.last_seen, u.public_json, u.discord_name, u.discord_id, f.status, f.requested_by
       FROM friendships f
       JOIN users u ON u.id = (CASE WHEN f.user_lo = ? THEN f.user_hi ELSE f.user_lo END)
      WHERE (f.user_lo = ? OR f.user_hi = ?)   -- two index lookups (the key and friendships_hi), not a scan
      ORDER BY u.username`
  ).bind(me.id, me.id, me.id).all();
  const records = await recordsWith(env, me.id);
  const friends = (rows.results || []).map((r) => {
    const accepted = r.status === 'accepted';
    // The picture, level and card are only shared once the friendship is accepted.
    const pub = accepted ? publicOf(r.public_json) : {};
    const rec = records.get(r.uid) || { wins: 0, losses: 0 };
    return {
      username: r.username,
      display: r.display,
      online: !!r.last_seen && Date.now() - r.last_seen < 120000,
      status: accepted ? 'accepted' : (r.requested_by === me.id ? 'outgoing' : 'incoming'),
      pfp: pub.pfp || null,
      level: pub.level || 1,
      card: pub.card || null,
      values: pub.values || {},
      joined: pub.joined || '',
      theme: pub.theme || '',
      // Their Discord name, only when it is linked and they switched "Show my linked Discord" on.
      discord: accepted && r.discord_id && pub.card && pub.card.discord ? { name: r.discord_name || 'Discord', id: String(r.discord_id) } : null,
      // 1v1 record against this friend, from finished challenges. Draws and void matches count for neither.
      wins: accepted ? rec.wins : 0,
      losses: accepted ? rec.losses : 0
    };
  });
  return json({ friends });
}

function publicOf(text) {
  try { return JSON.parse(text) || {}; } catch (e) { return {}; }
}

// Wins and losses against each opponent, keyed by user id.
async function recordsWith(env, meId) {
  const rows = await env.DB.prepare(
    // One lookup per side, so each uses its player index (not a read of every finished match on the site).
    `SELECT challenger_id, challenged_id, winner_id FROM challenges WHERE challenger_id = ? AND status = 'finished'
     UNION ALL
     SELECT challenger_id, challenged_id, winner_id FROM challenges WHERE challenged_id = ? AND status = 'finished'`
  ).bind(meId, meId).all();
  const out = new Map();
  for (const c of rows.results || []) {
    if (c.winner_id == null) continue;   // a draw counts for neither
    const other = c.challenger_id === meId ? c.challenged_id : c.challenger_id;
    const rec = out.get(other) || { wins: 0, losses: 0 };
    if (c.winner_id === meId) rec.wins += 1; else rec.losses += 1;
    out.set(other, rec);
  }
  return out;
}

// Once a request is answered, its note is marked read so the badge goes down.
async function clearRequestNote(env, userId, fromId) {
  await env.DB.prepare("UPDATE notifications SET read = 1 WHERE user_id = ? AND from_id = ? AND kind = 'friend_request'")
    .bind(userId, fromId).run();
}

export async function onRequestPost({ request, env }) {
  const me = await currentUser(request, env);
  if (!me) return json({ error: 'Sign in first.' }, 401);
  const body = await readJson(request);
  if (!body) return json({ error: 'Something went wrong. Try again.' }, 400);
  const action = String(body.action || '');
  const username = String(body.username || '').trim().replace(/^@/, '').toLowerCase();
  if (!/^[a-z0-9_]{3,20}$/.test(username)) return json({ error: 'That username does not look right.' }, 400);
  if (username === me.username) return json({ error: 'That is you.' }, 400);

  const other = await env.DB.prepare('SELECT id, username, display FROM users WHERE username = ?').bind(username).first();
  if (!other) return json({ error: 'No account has that username.' }, 404);
  const lo = Math.min(me.id, other.id);
  const hi = Math.max(me.id, other.id);
  const row = await env.DB.prepare('SELECT status, requested_by FROM friendships WHERE user_lo = ? AND user_hi = ?').bind(lo, hi).first();

  if (action === 'request') {
    if (row && row.status === 'accepted') return json({ error: 'You are already friends.' }, 409);
    if (row && row.requested_by === me.id) return json({ error: 'Request already sent. Waiting for them.' }, 409);
    if (row) {
      // They already asked you, so asking back means yes.
      await env.DB.prepare("UPDATE friendships SET status = 'accepted' WHERE user_lo = ? AND user_hi = ?").bind(lo, hi).run();
      return json({ ok: true, message: `You are now friends with @${other.username}.` });
    }
    await env.DB.prepare(
      "INSERT INTO friendships (user_lo, user_hi, status, requested_by, created) VALUES (?, ?, 'pending', ?, ?)"
    ).bind(lo, hi, me.id, Date.now()).run();
    await notify(env, other.id, 'friend_request', me.id);
    return json({ ok: true, message: `Request sent to @${other.username}.` });
  }

  if (action === 'accept') {
    if (!row || row.status !== 'pending' || row.requested_by === me.id) return json({ error: 'No request from them to accept.' }, 404);
    await env.DB.prepare("UPDATE friendships SET status = 'accepted' WHERE user_lo = ? AND user_hi = ?").bind(lo, hi).run();
    await clearRequestNote(env, me.id, other.id);
    await notify(env, other.id, 'friend_accepted', me.id);
    return json({ ok: true, message: `You are now friends with @${other.username}.` });
  }

  if (action === 'remove') {
    if (row && row.status === 'pending' && row.requested_by !== me.id) await clearRequestNote(env, me.id, other.id);
    // Unfriend, cancel your request, or decline theirs. All remove the same row.
    await env.DB.prepare('DELETE FROM friendships WHERE user_lo = ? AND user_hi = ?').bind(lo, hi).run();
    return json({ ok: true });
  }

  return json({ error: 'Unknown action.' }, 400);
}
