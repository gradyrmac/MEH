import { json, readJson, hashPassword, sameText, startSession } from './_lib.js';

export async function onRequestPost({ request, env }) {
  const body = await readJson(request);
  if (!body) return json({ error: 'Something went wrong. Try again.' }, 400);
  const username = String(body.username || '').trim().toLowerCase();
  const password = String(body.password || '');
  const row = await env.DB.prepare('SELECT id, username, display, pass_salt, pass_hash FROM users WHERE username = ?')
    .bind(username).first();
  // Same message whether the username or the password is wrong, so accounts cannot be probed.
  const fail = () => json({ error: 'That username and password do not match.' }, 401);
  if (!row) return fail();
  const check = await hashPassword(password, row.pass_salt);
  if (!sameText(check.hash, row.pass_hash)) return fail();
  const cookie = await startSession(env, row.id);
  return json({ ok: true, user: { username: row.username, display: row.display } }, 200, { 'set-cookie': cookie });
}
