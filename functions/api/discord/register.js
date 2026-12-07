import { json, currentUser } from '../_lib.js';
import { COMMANDS, CLIENT_ID } from './_bot.js';

// Puts the slash commands on Discord. Admin only: sign in as admin and open /api/discord/register.
// Uses the app's own Client ID and Secret (no bot token needed for commands). Safe to run again after changes.
export async function onRequestGet({ request, env }) {
  const user = await currentUser(request, env);
  if (!user || user.username !== 'admin') return json({ error: 'Admin only.' }, 403);
  if (!env.DISCORD_CLIENT_SECRET) return json({ error: 'DISCORD_CLIENT_SECRET is not set in Cloudflare.' }, 500);
  const tok = await fetch('https://discord.com/api/oauth2/token', {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded', authorization: 'Basic ' + btoa(CLIENT_ID + ':' + env.DISCORD_CLIENT_SECRET) },
    body: new URLSearchParams({ grant_type: 'client_credentials', scope: 'applications.commands.update' })
  });
  if (!tok.ok) return json({ error: 'Discord refused the app credentials.', status: tok.status, detail: (await tok.text()).slice(0, 300) }, 502);
  const { access_token: access } = await tok.json();
  const put = await fetch(`https://discord.com/api/v10/applications/${CLIENT_ID}/commands`, {
    method: 'PUT', headers: { 'content-type': 'application/json', authorization: 'Bearer ' + access }, body: JSON.stringify(COMMANDS)
  });
  const detail = await put.text();
  if (!put.ok) return json({ error: 'Discord did not take the commands.', status: put.status, detail: detail.slice(0, 500) }, 502);
  return json({ ok: true, commands: COMMANDS.map((c) => '/' + c.name) });
}
