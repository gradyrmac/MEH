import { currentUser, b64 } from '../_lib.js';
import { CLIENT_ID, redirectUri, STATE_COOKIE, back } from './_discord.js';

// Step 1: send a signed-in player to Discord's "Authorize MEH?" page.
// We only ask for "identify" (their Discord name and id), never messages, servers or email.
// A random state, kept in a short-lived cookie, proves the answer that comes back is from this same visit.
export async function onRequestGet({ request, env }) {
  const user = await currentUser(request, env);
  if (!user) return back(request, 'signin');
  if (!env.DISCORD_CLIENT_SECRET) return back(request, 'off');
  const state = b64(crypto.getRandomValues(new Uint8Array(24)));
  const url = new URL('https://discord.com/oauth2/authorize');
  url.searchParams.set('client_id', CLIENT_ID);
  url.searchParams.set('response_type', 'code');
  url.searchParams.set('redirect_uri', redirectUri(request));
  url.searchParams.set('scope', 'identify');
  url.searchParams.set('state', state);
  return new Response(null, { status: 302, headers: {
    location: url.toString(), 'cache-control': 'no-store',
    'set-cookie': `${STATE_COOKIE}=${state}; Path=/api/discord; Max-Age=600; HttpOnly; Secure; SameSite=Lax`
  } });
}
