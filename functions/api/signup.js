import NAMES from '../../js/names.js';
import LEGAL from '../../js/legal.js';
import { passwordProblem } from './_password.js';
import { json, readJson, hashPassword, startSession, LIMITS, clientIp, tooMany, noteAttempt } from './_lib.js';

export async function onRequestPost({ request, env }) {
  const body = await readJson(request);
  if (!body) return json({ error: 'Something went wrong. Try again.' }, 400);
  const username = String(body.username || '').trim().toLowerCase();
  // Display names follow js/names.js (shared with the browser). An empty one becomes the username.
  const shown = NAMES.checkDisplay(body.display || username);
  if (!shown.ok) return json({ error: shown.error }, 400);
  const display = shown.name;
  const password = String(body.password || '');
  const email = body.email ? String(body.email).trim().toLowerCase().slice(0, 254) : null;
  if (!NAMES.checkUsername(username)) return json({ error: 'Username: 3 to 20 letters, numbers or _.' }, 400);
  if (NAMES.reserved(username)) return json({ error: 'That username is taken.' }, 409);
  const weak = passwordProblem(password, username);
  if (weak) return json({ error: weak }, 400);
  if (email && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return json({ error: 'That email does not look right.' }, 400);
  // Age and agreement (Terms of Service, Privacy Policy). Only the age group is kept, never the birth date.
  const band = LEGAL.ageBand(body.birthYear, body.birthMonth);
  if (!band) return json({ error: 'Choose your birth month and year.' }, 400);
  if (band === 'under') return json({ error: "Sorry, you can't make a MEH account right now.", under: true }, 403);
  if (body.agree !== LEGAL.TERMS_VERSION) return json({ error: 'Please agree to the Terms of Service and Privacy Policy.' }, 400);

  // At most a few new accounts an hour from one address, so nobody can script thousands of them.
  const ipKey = 'signup:' + (await clientIp(request));
  if (await tooMany(env, [[ipKey, LIMITS.SIGNUP_IP]])) return json({ error: 'Too many new accounts from here. Try again in an hour.' }, 429);
  const { salt, hash } = await hashPassword(password);
  let id;
  try {
    const res = await env.DB.prepare(
      'INSERT INTO users (username, display, email, pass_salt, pass_hash, created, age_band, terms_version, terms_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)'
    ).bind(username, display, email, salt, hash, Date.now(), band, LEGAL.TERMS_VERSION, Date.now()).run();
    id = res.meta.last_row_id;
  } catch (e) {
    const msg = String(e && e.message || '');
    if (email && /email/i.test(msg)) return json({ error: 'That email already has an account. Sign in instead.' }, 409);
    return json({ error: 'That username is taken.' }, 409);
  }
  await noteAttempt(env, [ipKey]);
  const cookie = await startSession(env, id);
  return json({ ok: true, user: { username, display } }, 200, { 'set-cookie': cookie });
}
