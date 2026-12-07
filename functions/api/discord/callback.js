import { currentUser, sameText } from '../_lib.js';
import { CLIENT_ID, redirectUri, STATE_COOKIE, back } from './_discord.js';
import { setVerified } from './_roles.js';

const CLEAR = `${STATE_COOKIE}=; Path=/api/discord; Max-Age=0; HttpOnly; Secure; SameSite=Lax`;

// Step 2: Discord sends the player back here with a one-time code.
// We swap the code for a token, read their Discord id and name once, save those two, and forget the token.
export async function onRequestGet({ request, env, waitUntil }) {
  const url = new URL(request.url);
  const done = (result) => back(request, result, { 'set-cookie': CLEAR });
  if (url.searchParams.get('error')) return done('cancelled');
  const code = url.searchParams.get('code') || '';
  const state = url.searchParams.get('state') || '';
  const m = (request.headers.get('cookie') || '').match(new RegExp('(?:^|;\\s*)' + STATE_COOKIE + '=([^;]+)'));
  if (!code || !state || !m || !sameText(m[1], state)) return done('expired');
  const user = await currentUser(request, env);
  if (!user) return done('signin');
  if (!env.DISCORD_CLIENT_SECRET) return done('off');

  let profile;
  try {
    const tok = await fetch('https://discord.com/api/oauth2/token', {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ client_id: CLIENT_ID, client_secret: env.DISCORD_CLIENT_SECRET, grant_type: 'authorization_code', code, redirect_uri: redirectUri(request) })
    });
    if (!tok.ok) return done('failed');
    const { access_token: access } = await tok.json();
    const me = await fetch('https://discord.com/api/users/@me', { headers: { authorization: 'Bearer ' + access } });
    if (!me.ok) return done('failed');
    profile = await me.json();
  } catch (e) { return done('failed'); }
  const id = String(profile.id || '');
  const name = String(profile.global_name || profile.username || '').slice(0, 40);
  if (!/^\d{5,25}$/.test(id)) return done('failed');

  // One Discord account links to one MEH account.
  const taken = await env.DB.prepare('SELECT id FROM users WHERE discord_id = ? AND id != ?').bind(id, user.id).first();
  if (taken) return done('taken');
  await env.DB.prepare('UPDATE users SET discord_id = ?, discord_name = ? WHERE id = ?').bind(id, name, user.id).run();
  // The 500 Brot bonus, once ever: only if this account never had it AND this Discord account never paid out before
  // (so unlinking and relinking, or moving one Discord between MEH accounts, never pays twice).
  const fresh = await env.DB.prepare('INSERT OR IGNORE INTO discord_rewarded (discord_id, user_id, at) VALUES (?, ?, ?)').bind(id, user.id, Date.now()).run();
  if (fresh.meta && fresh.meta.changes === 1) {
    await env.DB.prepare('UPDATE users SET discord_bonus = ? WHERE id = ? AND discord_bonus IS NULL').bind(Date.now(), user.id).run();
  }
  // In the MEH server: Unverified → Verified. Never holds up the redirect, and a Discord hiccup never breaks linking.
  const roles = setVerified(env, id, true).catch(() => 0);
  if (waitUntil) waitUntil(roles); else await roles;
  return done('linked');
}
