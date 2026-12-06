// Shared bits for linking a Discord account. Not a route.
// The Client ID is public. The Client Secret lives only in Cloudflare as DISCORD_CLIENT_SECRET.
export const CLIENT_ID = '1577210367850053765';
export const redirectUri = (request) => new URL('/api/discord/callback', request.url).origin + '/api/discord/callback';
export const STATE_COOKIE = 'meh_dstate';

export function back(request, result, extra = {}) {
  return new Response(null, { status: 302, headers: { location: new URL('/?discord=' + result, request.url).toString(), 'cache-control': 'no-store', ...extra } });
}
