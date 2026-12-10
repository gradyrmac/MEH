import LEGAL from '../../js/legal.js';
import { json, readJson, currentUser } from './_lib.js';
import { deleteAccount } from './account/index.js';

// POST { agree: TERMS_VERSION, birthYear, birthMonth }: a signed-in player agrees to the current Terms and Privacy
// Policy and tells us their age group. Someone younger than 13 can't keep an account: it is deleted on the spot,
// as children's privacy law (COPPA) requires once we know. Only the age group is kept, never the birth date.
export async function onRequestPost({ request, env, waitUntil }) {
  const user = await currentUser(request, env);
  if (!user) return json({ error: 'Sign in first.' }, 401);
  const body = await readJson(request);
  if (!body) return json({ error: 'Bad request.' }, 400);
  const band = LEGAL.ageBand(body.birthYear, body.birthMonth);
  if (!band) return json({ error: 'Choose your birth month and year.' }, 400);
  if (band === 'under') {
    await deleteAccount(env, user.id, waitUntil);
    return json({ ok: true, deleted: true, message: 'MEH accounts are for people 13 and older, so this account and its data have been deleted.' }, 200, { 'set-cookie': 'meh_session=; Path=/; Max-Age=0; HttpOnly; Secure; SameSite=Lax' });
  }
  if (body.agree !== LEGAL.TERMS_VERSION) return json({ error: 'Please agree to the Terms of Service and Privacy Policy.' }, 400);
  await env.DB.prepare('UPDATE users SET age_band = ?, terms_version = ?, terms_at = ? WHERE id = ?')
    .bind(band, LEGAL.TERMS_VERSION, Date.now(), user.id).run();
  return json({ ok: true, ageBand: band });
}
