import { answer, verify } from './_bot.js';

// The app's Public Key from the Discord Developer Portal (General Information). Public by design: it only checks signatures.
const PUBLIC_KEY = '226e440750025a23e10c608f35fd0250e711b237f2693ef6af0d1f3076e06af4';

// Discord's Interactions Endpoint URL: https://myearhertz.com/api/discord/interactions
// Every request must carry a valid signature from Discord (DISCORD_PUBLIC_KEY), or it is refused.
export async function onRequestPost({ request, env }) {
  const body = await request.text();
  if (!(await verify(request, body, env.DISCORD_PUBLIC_KEY || PUBLIC_KEY))) return new Response('Bad signature', { status: 401 });
  let it;
  try { it = JSON.parse(body); } catch (e) { return new Response('Bad request', { status: 400 }); }
  const out = await answer(env, it);
  return new Response(JSON.stringify(out), { headers: { 'content-type': 'application/json' } });
}
