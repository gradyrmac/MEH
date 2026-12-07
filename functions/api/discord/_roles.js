// Verified / Unverified roles in the MEH Discord server(s). Not a route.
// New members get "Unverified". Linking Discord on MEH swaps it for "Verified"; unlinking swaps it back.
// Roles are found by name (any capitalisation), so renaming them in Discord's order stays fine as long as the names stay.
// Needs DISCORD_BOT_TOKEN. The bot's own role must sit above both roles in Server Settings → Roles.
const API = 'https://discord.com/api/v10';
let cache = { at: 0, guilds: null };

async function call(env, method, path, fetcher = fetch) {
  return fetcher(API + path, { method, headers: { authorization: 'Bot ' + env.DISCORD_BOT_TOKEN, 'x-audit-log-reason': 'MEH verification' } });
}

// The servers the bot is in, each with its Verified and Unverified role ids (cached 10 minutes).
export async function guildRoles(env, fetcher = fetch) {
  if (cache.guilds && Date.now() - cache.at < 600000) return cache.guilds;
  const g = await call(env, 'GET', '/users/@me/guilds', fetcher);
  if (!g.ok) return [];
  const out = [];
  for (const guild of await g.json()) {
    const r = await call(env, 'GET', `/guilds/${guild.id}/roles`, fetcher);
    if (!r.ok) continue;
    const roles = await r.json();
    const find = (name) => (roles.find((x) => String(x.name).trim().toLowerCase() === name) || {}).id || null;
    const verified = find('verified'), unverified = find('unverified');
    if (verified || unverified) out.push({ id: guild.id, verified, unverified });
  }
  cache = { at: Date.now(), guilds: out };
  return out;
}
export function clearRoleCache() { cache = { at: 0, guilds: null }; }

// Gives a member the right role for their link status in every server the bot shares with them.
// Members who are not in a server are skipped (Discord answers 404).
export async function setVerified(env, discordId, linked, fetcher = fetch) {
  if (!env.DISCORD_BOT_TOKEN || !/^\d{5,25}$/.test(String(discordId || ''))) return 0;
  let changed = 0;
  for (const g of await guildRoles(env, fetcher)) {
    const add = linked ? g.verified : g.unverified;
    const drop = linked ? g.unverified : g.verified;
    if (add) { const r = await call(env, 'PUT', `/guilds/${g.id}/members/${discordId}/roles/${add}`, fetcher); if (r.ok) changed++; }
    if (drop) await call(env, 'DELETE', `/guilds/${g.id}/members/${discordId}/roles/${drop}`, fetcher);
  }
  return changed;
}

// A new member joined one server: Verified if their Discord is already linked on MEH, otherwise Unverified.
export async function onJoin(env, guildId, discordId, fetcher = fetch) {
  const linked = !!(await env.DB.prepare('SELECT 1 AS x FROM users WHERE discord_id = ?').bind(String(discordId)).first());
  const g = (await guildRoles(env, fetcher)).find((x) => x.id === String(guildId));
  if (!g) return null;
  const role = linked ? g.verified : g.unverified;
  if (role) await call(env, 'PUT', `/guilds/${g.id}/members/${discordId}/roles/${role}`, fetcher);
  return linked ? 'verified' : 'unverified';
}
