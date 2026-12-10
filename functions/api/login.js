import { json, readJson, hashPassword, sameText, startSession, LIMITS, clientIp, tooMany, noteAttempt } from './_lib.js';
import { passwordProblem } from './_password.js';

export async function onRequestPost({ request, env }) {
  const body = await readJson(request);
  if (!body) return json({ error: 'Something went wrong. Try again.' }, 400);
  const username = String(body.username || '').trim().toLowerCase();
  const password = String(body.password || '');
  // Too many wrong passwords for this name, or from this address, in the last 15 minutes: wait before trying again.
  const ip = await clientIp(request);
  const keys = [['login:' + username, LIMITS.LOGIN_USER], ['loginip:' + ip, LIMITS.LOGIN_IP]];
  if (await tooMany(env, keys)) return json({ error: 'Too many tries. Wait 15 minutes, then try again.' }, 429);
  const row = await env.DB.prepare('SELECT id, username, display, pass_salt, pass_hash FROM users WHERE username = ?')
    .bind(username).first();
  // Same message whether the username or the password is wrong, so accounts cannot be probed.
  const fail = async () => { await noteAttempt(env, keys.map(([k]) => k)); return json({ error: 'That username and password do not match.' }, 401); };
  // A missing account still does the slow password work, so response times don't reveal which usernames exist.
  if (!row) { await hashPassword(password, 'AAAAAAAAAAAAAAAAAAAAAA=='); return await fail(); }
  const check = await hashPassword(password, row.pass_salt);
  if (!sameText(check.hash, row.pass_hash)) return await fail();
  const cookie = await startSession(env, row.id);
  // Older accounts may have a password that is now refused: tell the page so it can ask for a new one.
  const weakPassword = !!passwordProblem(password, row.username);
  return json({ ok: true, weakPassword, user: { username: row.username, display: row.display } }, 200, { 'set-cookie': cookie });
}
