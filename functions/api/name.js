// Changing your display name or @username. Both are saved with the account, so friends, challenges and the inbox
// show the new name. The rules live in js/names.js (shared with the browser).
//   POST { display?, username? } -> { ok, user: { username, display } }
// An @username can be changed once every 14 days. Display names can change any time.
import NAMES from '../../js/names.js';
import { json, readJson, currentUser } from './_lib.js';

const USERNAME_EVERY_MS = 14 * 24 * 60 * 60 * 1000;

export async function onRequestPost({ request, env }) {
  const me = await currentUser(request, env);
  if (!me) return json({ error: 'Sign in first.' }, 401);
  const body = await readJson(request);
  if (!body) return json({ error: 'Something went wrong. Try again.' }, 400);
  const t = Date.now();
  let display = me.display;
  let username = me.username;

  if (body.display != null) {
    const shown = NAMES.checkDisplay(body.display);
    if (!shown.ok) return json({ error: shown.error }, 400);
    display = shown.name;
  }
  if (body.username != null) {
    const u = String(body.username).trim().replace(/^@/, '').toLowerCase();
    if (!NAMES.checkUsername(u)) return json({ error: 'Usernames use 3 to 20 letters, numbers or _.' }, 400);
    if (u !== me.username) {
      let last = 0;
      try {
        const row = await env.DB.prepare('SELECT name_changed FROM users WHERE id = ?').bind(me.id).first();
        last = (row && row.name_changed) || 0;
      } catch (e) { last = 0; }   // before the migration adds the column: no limit yet
      if (last && t - last < USERNAME_EVERY_MS) {
        return json({ error: 'You can change your username again on ' + new Date(last + USERNAME_EVERY_MS).toISOString().slice(0, 10) + '.' }, 429);
      }
      const taken = NAMES.reserved(u) || await env.DB.prepare('SELECT id FROM users WHERE username = ?').bind(u).first();
      if (taken) return json({ error: 'That username is taken.' }, 409);
      username = u;
    }
  }

  try {
    if (username !== me.username) {
      try {
        await env.DB.prepare('UPDATE users SET username = ?, display = ?, name_changed = ? WHERE id = ?').bind(username, display, t, me.id).run();
      } catch (e) {
        if (/UNIQUE/i.test(String(e && e.message))) throw e;
        await env.DB.prepare('UPDATE users SET username = ?, display = ? WHERE id = ?').bind(username, display, me.id).run();   // no name_changed column yet
      }
    } else {
      await env.DB.prepare('UPDATE users SET display = ? WHERE id = ?').bind(display, me.id).run();
    }
  } catch (e) {
    if (/UNIQUE/i.test(String(e && e.message))) return json({ error: 'That username is taken.' }, 409);
    throw e;
  }
  return json({ ok: true, user: { username, display } });
}
