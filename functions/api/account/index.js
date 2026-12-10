import { json, readJson, currentUser, hashPassword, sameText, clearSessionCookie, LIMITS, clientIp, tooMany, noteAttempt } from '../_lib.js';
import { setVerified } from '../discord/_roles.js';

// Your data, yours to take or delete (Round 31).
//   GET  /api/account          a copy of everything MEH's server keeps about your account, as a JSON download.
//   POST /api/account/delete   (see delete.js) deletes the account for good, after your password.

const parse = (t) => { try { return t ? JSON.parse(t) : null; } catch (e) { return t; } };

export async function onRequestGet({ request, env }) {
  const user = await currentUser(request, env);
  if (!user) return json({ error: 'Sign in first.' }, 401);
  const id = user.id;
  const all = async (sql, ...b) => (await env.DB.prepare(sql).bind(...b).all()).results || [];
  const one = (sql, ...b) => env.DB.prepare(sql).bind(...b).first();
  const safe = async (f, fallback) => { try { return await f(); } catch (e) { return fallback; } };
  const u = await one('SELECT * FROM users WHERE id = ?', id);
  delete u.pass_salt; delete u.pass_hash;   // never sent, even to you: a scrambled password is useless to you and risky to hold
  u.save_json = parse(u.save_json);
  u.public_json = parse(u.public_json);
  const out = {
    exported: new Date().toISOString(),
    note: 'Everything MEH keeps on its server about this account. Progress kept only in your browser is in its local storage.',
    account: u,
    referredBy: u.referred_by ? (await one('SELECT username FROM users WHERE id = ?', u.referred_by) || {}).username || null : null,
    friends: await all(`SELECT CASE WHEN f.user_lo = ? THEN hi.username ELSE lo.username END AS username, f.status, f.created,
                          CASE WHEN f.requested_by = ? THEN 'you' ELSE 'them' END AS requestedBy
                          FROM friendships f JOIN users lo ON lo.id = f.user_lo JOIN users hi ON hi.id = f.user_hi
                          WHERE f.user_lo = ? OR f.user_hi = ?`, id, id, id, id),
    inbox: await all('SELECT n.kind, n.created, n.read, u.username AS fromUser FROM notifications n LEFT JOIN users u ON u.id = n.from_id WHERE n.user_id = ?', id),
    challenges: (await all('SELECT * FROM challenges WHERE challenger_id = ? OR challenged_id = ?', id, id))
      .map((c) => ({ ...c, config: parse(c.config), c_stats: parse(c.c_stats), d_stats: parse(c.d_stats), c_log: parse(c.c_log), d_log: parse(c.d_log) })),
    streak: await safe(() => one('SELECT count, last_day, last_at, longest FROM streak_state WHERE user_id = ?', id), null),
    streakDays: (await safe(() => all('SELECT day FROM streak_days WHERE user_id = ? ORDER BY day', id), [])).map((r) => r.day),
    records: (await all('SELECT created, kind, src, data FROM events WHERE user_id = ?', id)).map((e) => ({ ...e, data: parse(e.data) }))
  };
  return new Response(JSON.stringify(out, null, 2), { headers: {
    'content-type': 'application/json; charset=utf-8',
    'content-disposition': `attachment; filename="meh-data-${u.username}.json"`,
    'cache-control': 'no-store'
  } });
}

// Removes the account and everything tied to it. Anonymous statistics already combined into totals can't be pulled
// back out, but every record linked to the account is deleted. The Discord bonus record (Discord id and when) stays
// so the one-time bonus can't be claimed again with a new account; it holds no MEH account data.
export async function deleteAccount(env, id, waitUntil) {
  const d = await env.DB.prepare('SELECT discord_id FROM users WHERE id = ?').bind(id).first();
  const run = (sql, ...b) => env.DB.prepare(sql).bind(...b);
  const optional = ['DELETE FROM streak_days WHERE user_id = ?', 'DELETE FROM streak_state WHERE user_id = ?'];
  for (const sql of optional) { try { await run(sql, id).run(); } catch (e) { /* table missing */ } }
  try { await run('UPDATE discord_rewarded SET user_id = 0 WHERE user_id = ?', id).run(); } catch (e) { /* table missing */ }
  await env.DB.batch([
    run('DELETE FROM sessions WHERE user_id = ?', id),
    run('DELETE FROM friendships WHERE user_lo = ? OR user_hi = ?', id, id),
    run('DELETE FROM notifications WHERE user_id = ? OR from_id = ?', id, id),
    run('DELETE FROM challenges WHERE challenger_id = ? OR challenged_id = ?', id, id),
    run('DELETE FROM events WHERE user_id = ?', id),
    run('UPDATE users SET referred_by = NULL WHERE referred_by = ?', id),
    run('DELETE FROM users WHERE id = ?', id)
  ]);
  if (d && d.discord_id) {
    const roles = setVerified(env, d.discord_id, false).catch(() => 0);
    if (waitUntil) waitUntil(roles); else await roles;
  }
}

export { json, readJson, currentUser, hashPassword, sameText, clearSessionCookie, LIMITS, clientIp, tooMany, noteAttempt };
