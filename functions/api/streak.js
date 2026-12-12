import { json, readJson, currentUser } from './_lib.js';

// Day streaks, kept on the server so every device sees the same count (like Snapchat streaks).
// A day counts once you play or record anything that day (the page calls POST with your local date).
// The streak is how many days in a row you were active, ending today, or ending yesterday if you have
// not been active yet today (it is still alive until your midnight). Miss a whole day and it starts again.

const DAY = /^\d{4}-\d{2}-\d{2}$/;
const toUtc = (d) => Date.UTC(+d.slice(0, 4), +d.slice(5, 7) - 1, +d.slice(8, 10));
const iso = (t) => new Date(t).toISOString().slice(0, 10);

// Players are anywhere from UTC-12 to UTC+14, so a real local date is within a day or so of the server's date.
export function plausibleDay(day, now = Date.now()) {
  if (typeof day !== 'string' || !DAY.test(day)) return false;
  const t = toUtc(day);
  return iso(t) === day && Math.abs(t - toUtc(iso(now))) <= 2 * 864e5;
}

// days: the player's active days (any order). today: their local date.
export function streakFrom(days, today) {
  const set = new Set(days);
  const back = (d, n) => iso(toUtc(d) - n * 864e5);
  let end = set.has(today) ? today : set.has(back(today, 1)) ? back(today, 1) : null;
  let count = 0;
  while (end && set.has(end)) { count++; end = back(end, 1); }
  // Longest ever.
  const sorted = [...set].sort();
  let longest = 0, run = 0, prev = null;
  for (const d of sorted) { run = prev && back(d, 1) === prev ? run + 1 : 1; longest = Math.max(longest, run); prev = d; }
  return { count, activeToday: set.has(today), longest };
}

// The streak itself (since Round 30): it only breaks after 24 hours with no activity, wherever midnight falls.
// It goes up by one the first time you are active on a new local day, as long as that is within 24 hours
// of your last activity. streak_days keeps the history of active days (for Longest and for rebuilding).
export const WINDOW = 24 * 3600 * 1000;
export function advance(st, day, now) {
  if (!st || !st.last_at || now - st.last_at > WINDOW) return { count: 1, last_day: day, last_at: now, longest: Math.max(1, (st && st.longest) || 0) };
  const count = day > st.last_day ? st.count + 1 : st.count;   // only a later day adds one (a device a time zone behind can't)
  if (day < st.last_day) day = st.last_day;
  return { count, last_day: day, last_at: now, longest: Math.max(count, st.longest || 0) };
}
export function view(st, day, now) {
  const alive = !!(st && st.last_at && now - st.last_at <= WINDOW);
  return { count: alive ? st.count : 0, activeToday: alive && st.last_day === day, longest: (st && st.longest) || 0,
    lastAt: st ? st.last_at : 0, expiresAt: alive ? st.last_at + WINDOW : 0 };
}
const getState = (env, uid) => env.DB.prepare('SELECT count, last_day, last_at, longest FROM streak_state WHERE user_id = ?').bind(uid).first();

// GET /api/streak?day=YYYY-MM-DD: the current streak without counting activity.
export async function onRequestGet({ request, env }) {
  const user = await currentUser(request, env);
  if (!user) return json({ error: 'Sign in first.' }, 401);
  const day = new URL(request.url).searchParams.get('day');
  if (!plausibleDay(day)) return json({ error: 'Bad day.' }, 400);
  return json(view(await getState(env, user.id), day, Date.now()));
}

// POST { day }: you were active just now. Safe to send again.
export async function onRequestPost({ request, env }) {
  const user = await currentUser(request, env);
  if (!user) return json({ error: 'Sign in first.' }, 401);
  const body = await readJson(request);
  if (!body || !plausibleDay(body.day)) return json({ error: 'Bad day.' }, 400);
  const now = Date.now();
  const next = advance(await getState(env, user.id), body.day, now);
  await env.DB.prepare(`INSERT INTO streak_state (user_id, count, last_day, last_at, longest) VALUES (?, ?, ?, ?, ?)
    ON CONFLICT(user_id) DO UPDATE SET count = excluded.count, last_day = excluded.last_day, last_at = excluded.last_at, longest = excluded.longest`)
    .bind(user.id, next.count, next.last_day, next.last_at, next.longest).run();
  await env.DB.prepare('INSERT OR IGNORE INTO streak_days (user_id, day) VALUES (?, ?)').bind(user.id, body.day).run();
  return json(view(next, body.day, now));
}
