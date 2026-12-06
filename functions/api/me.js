import { json, currentUser } from './_lib.js';

// Launch event: referrals made before the end of Friday, December 11, 2026 (Central) count toward the Prelude badge.
// The same moment is PRELUDE_ENDS in js/balance.js. Referrals from before referred_at existed count (they came first).
export const PRELUDE_ENDS = Date.UTC(2026, 11, 12, 6, 0, 0);

// Returns the signed-in player, plus their referral details for the profile and the Brots total.
// The admin account gets the preview unlocks on the client. Nothing on the server depends on it.
export async function onRequestGet({ request, env }) {
  const user = await currentUser(request, env);
  if (!user) return json({ user: null });
  let row;
  try {
    row = await env.DB.prepare(
      `SELECT u.role AS role,
              (SELECT username FROM users WHERE id = u.referred_by) AS referredBy,
              (SELECT COUNT(*) FROM users WHERE referred_by = u.id) AS referrals,
              (SELECT COUNT(*) FROM users WHERE referred_by = u.id AND (referred_at IS NULL OR referred_at < ?)) AS prelude
         FROM users u WHERE u.id = ?`
    ).bind(PRELUDE_ENDS, user.id).first();
  } catch (e) {
    // Before the referred_at column exists every referral is from before the deadline.
    row = await env.DB.prepare(
      `SELECT u.role AS role,
              (SELECT username FROM users WHERE id = u.referred_by) AS referredBy,
              (SELECT COUNT(*) FROM users WHERE referred_by = u.id) AS referrals
         FROM users u WHERE u.id = ?`
    ).bind(user.id).first();
    if (row) row.prelude = row.referrals;
  }
  // The linked Discord name, if any (the columns arrive with the Discord migration; before that, nothing is linked).
  let discord = null;
  try {
    const d = await env.DB.prepare('SELECT discord_name FROM users WHERE id = ? AND discord_id IS NOT NULL').bind(user.id).first();
    if (d) discord = { name: d.discord_name || 'Discord' };
  } catch (e) { /* before the migration */ }
  return json({
    discord,
    user: { username: user.username, display: user.display, admin: user.username === 'admin', tester: !!row && row.role === 'tester' },
    referral: { referredBy: (row && row.referredBy) || null, referrals: (row && row.referrals) || 0, prelude: (row && row.prelude) || 0 }
  });
}
