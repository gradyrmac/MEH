import { sentryEvent, sendSentry } from './_sentry.js';

// Any server error in /api is reported to Sentry (Round 35) and the visitor gets a plain error instead of a crash page.
export async function onRequest(ctx) {
  try {
    return await ctx.next();
  } catch (e) {
    const path = new URL(ctx.request.url).pathname;
    sendSentry(ctx.env, ctx.waitUntil, sentryEvent({ type: (e && e.name) || 'Error', message: String((e && e.message) || e), stack: e && e.stack, path, where: 'server' }));
    return new Response(JSON.stringify({ error: 'Something went wrong on our side. Try again.' }), { status: 500, headers: { 'content-type': 'application/json; charset=utf-8' } });
  }
}
