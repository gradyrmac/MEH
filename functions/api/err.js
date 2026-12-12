import { json, LIMITS, clientIp, tooMany, noteAttempt } from './_lib.js';
import { sentryEvent, sendSentry } from './_sentry.js';

// POST { type, message, stack, path, browser }: a crash in a visitor's browser, passed on to Sentry (Round 35).
// Kept small, and at most a few dozen an hour from one address so a broken page can't flood it.
export async function onRequestPost({ request, env, waitUntil }) {
  let b;
  try { b = await request.json(); } catch (e) { return json({ ok: false }, 400); }
  if (!b || typeof b.message !== 'string') return json({ ok: false }, 400);
  const key = 'err:' + (await clientIp(request));
  if (await tooMany(env, [[key, LIMITS.ERR_IP]])) return json({ ok: true, kept: false });
  await noteAttempt(env, [key]);
  sendSentry(env, waitUntil, sentryEvent({ type: b.type, message: b.message, stack: b.stack, path: b.path, browser: b.browser, where: 'browser' }));
  return json({ ok: true });
}
