import { json, readJson, currentUser, SAVE_KEYS, SAVE_MAX } from './_lib.js';

// GET returns the saved progress. POST replaces it. Only the MEH progress keys are accepted.
export async function onRequestGet({ request, env }) {
  const user = await currentUser(request, env);
  if (!user) return json({ error: 'Sign in first.' }, 401);
  const row = await env.DB.prepare('SELECT save_json, saved_at FROM users WHERE id = ?').bind(user.id).first();
  return json({ save: row && row.save_json ? JSON.parse(row.save_json) : null, savedAt: row ? row.saved_at : null });
}

export async function onRequestPost({ request, env }) {
  const user = await currentUser(request, env);
  if (!user) return json({ error: 'Sign in first.' }, 401);
  const body = await readJson(request);
  if (!body || !body.save || typeof body.save !== 'object') return json({ error: 'Nothing to save.' }, 400);
  const clean = {};
  for (const k of SAVE_KEYS) {
    if (typeof body.save[k] === 'string') clean[k] = body.save[k];
  }
  const text = JSON.stringify(clean);
  if (text.length > SAVE_MAX) return json({ error: 'Saved progress is too big. Remove a profile MIDI and try again.' }, 413);
  const now = Date.now();
  await env.DB.prepare('UPDATE users SET save_json = ?, saved_at = ? WHERE id = ?').bind(text, now, user.id).run();
  return json({ ok: true, savedAt: now });
}
