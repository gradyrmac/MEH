import { json, readJson, hashPassword, startSession } from './_lib.js';

export async function onRequestPost({ request, env }) {
  const body = await readJson(request);
  if (!body) return json({ error: 'Something went wrong. Try again.' }, 400);
  const username = String(body.username || '').trim().toLowerCase();
  const display = (String(body.display || '').trim().slice(0, 24)) || username;
  const password = String(body.password || '');
  const email = body.email ? String(body.email).trim().toLowerCase().slice(0, 254) : null;
  if (!/^[a-z0-9_]{3,20}$/.test(username)) return json({ error: 'Username: 3 to 20 letters, numbers or _.' }, 400);
  if (password.length < 8 || password.length > 200) return json({ error: 'Password needs 8 or more characters.' }, 400);
  if (email && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return json({ error: 'That email does not look right.' }, 400);

  const { salt, hash } = await hashPassword(password);
  let id;
  try {
    const res = await env.DB.prepare(
      'INSERT INTO users (username, display, email, pass_salt, pass_hash, created) VALUES (?, ?, ?, ?, ?, ?)'
    ).bind(username, display, email, salt, hash, Date.now()).run();
    id = res.meta.last_row_id;
  } catch (e) {
    const msg = String(e && e.message || '');
    if (email && /email/i.test(msg)) return json({ error: 'That email already has an account. Sign in instead.' }, 409);
    return json({ error: 'That username is taken.' }, 409);
  }
  const cookie = await startSession(env, id);
  return json({ ok: true, user: { username, display } }, 200, { 'set-cookie': cookie });
}
