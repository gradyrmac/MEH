// PostHog (Round 35): MEH's own server forwards play records to PostHog, so visitors' browsers never contact it.
// PostHog never sees an IP address (the request comes from Cloudflare and location lookup is switched off), a name,
// an email or a username: only the random device ID, or "u" + account number for a signed-in player, and the
// record itself. PostHog keeps the data for MEH and doesn't sell it (see privacy.html).
export const POSTHOG = {
  host: 'https://us.i.posthog.com',
  key: 'phc_wsmQwTSrzRGvJipTEwpUMNZfvbNJdCsHn8tQoWS8V3oM'   // a project key, public by design: it can only send events
};

export function posthogEvent({ event, distinctId, props = {}, at = Date.now() }) {
  return {
    api_key: POSTHOG.key,
    event,
    distinct_id: String(distinctId || 'anonymous').slice(0, 80),
    timestamp: new Date(at).toISOString(),
    properties: { ...props, $geoip_disable: true, $ip: null, $lib: 'meh-server' }
  };
}

// Sends without slowing the reply down (waitUntil), and never throws: analytics must not break the site.
export function sendPosthog(env, waitUntil, ev) {
  if (env && env.POSTHOG_OFF) return;
  const p = fetch(`${POSTHOG.host}/i/v0/e/`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(ev) }).catch(() => {});
  if (waitUntil) waitUntil(p);
}
