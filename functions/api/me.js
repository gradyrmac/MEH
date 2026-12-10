import LEGAL from '../../js/legal.js';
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
  let discord = null, discordBonus = false;
  try {
    const d = await env.DB.prepare('SELECT discord_id, discord_name, discord_bonus FROM users WHERE id = ?').bind(user.id).first();
    if (d && d.discord_id) discord = { name: d.discord_name || 'Discord', id: String(d.discord_id) };
    discordBonus = !!(d && d.discord_bonus);   // paid once ever; stays after unlinking
  } catch (e) { /* before the migration */ }
  // Has this account agreed to the current Terms, and told us its age group? If not, the site asks before anything else.
  let needsTerms = false;
  try {
    const t = await env.DB.prepare('SELECT terms_version, age_band FROM users WHERE id = ?').bind(user.id).first();
    needsTerms = !t || t.terms_version !== LEGAL.TERMS_VERSION || !t.age_band;
  } catch (e) { /* before the migration */ }
  return json({
    needsTerms, termsVersion: LEGAL.TERMS_VERSION,
    discord, discordBonus,
    user: { username: user.username, display: user.display, admin: user.username === 'admin', tester: !!row && row.role === 'tester' },
    referral: { referredBy: (row && row.referredBy) || null, referrals: (row && row.referrals) || 0, prelude: (row && row.prelude) || 0 }
  });
}
