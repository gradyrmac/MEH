import { json, currentUser } from './_lib.js';

// Returns the signed-in player, plus their referral details for the profile and the Brots total.
// The admin account gets the preview unlocks on the client. Nothing on the server depends on it.
export async function onRequestGet({ request, env }) {
  const user = await currentUser(request, env);
  if (!user) return json({ user: null });
  const row = await env.DB.prepare(
    `SELECT u.role AS role,
            (SELECT username FROM users WHERE id = u.referred_by) AS referredBy,
            (SELECT COUNT(*) FROM users WHERE referred_by = u.id) AS referrals
       FROM users u WHERE u.id = ?`
  ).bind(user.id).first();
  return json({
    user: { username: user.username, display: user.display, admin: user.username === 'admin', tester: !!row && row.role === 'tester' },
    referral: { referredBy: (row && row.referredBy) || null, referrals: (row && row.referrals) || 0 }
  });
}
