import { json, currentUser, LIMITS, clientIp, tooMany, noteAttempt } from './_lib.js';
import { posthogEvent, sendPosthog } from './_posthog.js';

// Anonymous visit and run records, described in the privacy policy. Stores no name, email or IP address.
// A signed-in player is linked by account id only. Players who opted out never send these (see sec-faq.js).
const KINDS = new Set(['visit', 'run', 'room']);
// Rooms a 'room' record may name (one record per room per visit, Round 35).
const ROOMS = new Set(['home', 'sound', 'theory', 'practice', 'ear', 'midi', 'custom', 'profile', 'social', 'shop', 'index', 'faq', 'match', 'daw']);
// hard and ceiling are from runs before the Sonuscore v2 rules. The rest are sent by every run now.
const RUN_FIELDS = ['mode', 'cat', 'len', 'count', 'score', 'correct', 'total', 'hard', 'ceiling', 'accuracy', 'avgSecs', 'jumps', 'flagged',
  'skips', 'timeouts', 'ranked', 'difficulty', 'bitsMin'];

export async function onRequestPost({ request, env, waitUntil }) {
  let body;
  try { body = await request.json(); } catch (e) { return json({ error: 'Bad data.' }, 400); }
  const kind = String((body && body.kind) || '');
  if (!KINDS.has(kind)) return json({ error: 'Unknown kind.' }, 400);
  const visitor = String((body && body.visitor) || '').slice(0, 64);
  const src = String((body && body.src) || '').slice(0, 120);
  const data = {};
  if (kind === 'run' && body.data && typeof body.data === 'object') {
    for (const k of RUN_FIELDS) {
      const v = body.data[k];
      if (typeof v === 'number' && Number.isFinite(v)) data[k] = Math.round(v * 100) / 100;
      else if (typeof v === 'string') data[k] = v.slice(0, 20);
      else if (typeof v === 'boolean') data[k] = v;
    }
  }
  if (kind === 'room') {
    const room = String((body.data && body.data.room) || '');
    if (!ROOMS.has(room)) return json({ error: 'Unknown room.' }, 400);
    data.room = room;
  }
  // A script can't flood the records: at most a few hundred an hour from one address. Extra ones are dropped quietly.
  const key = 'event:' + (await clientIp(request));
  if (await tooMany(env, [[key, LIMITS.EVENT_IP]])) return json({ ok: true, kept: false });
  await noteAttempt(env, [key]);
  const me = await currentUser(request, env);
  await env.DB.prepare('INSERT INTO events (created, kind, user_id, visitor, src, data) VALUES (?, ?, ?, ?, ?, ?)')
    .bind(Date.now(), kind, me ? me.id : null, visitor, src, JSON.stringify(data)).run();
  // The same record goes to PostHog for charts (functions/api/_posthog.js): no IP, name, email or username.
  const props = kind === 'visit' ? { source: src || 'direct', signed_in: !!me } : { ...data, signed_in: !!me };
  sendPosthog(env, waitUntil, posthogEvent({ event: kind === 'visit' ? 'visit' : kind === 'run' ? 'run_finished' : 'room_opened', distinctId: me ? 'u' + me.id : visitor, props }));
  return json({ ok: true });
}
