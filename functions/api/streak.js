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

async function load(env, uid) {
  const r = await env.DB.prepare('SELECT day FROM streak_days WHERE user_id = ? ORDER BY day DESC LIMIT 2000').bind(uid).all();
  return (r.results || []).map((x) => x.day);
}

// GET /api/streak?day=YYYY-MM-DD: the current streak without counting a new day.
export async function onRequestGet({ request, env }) {
  const user = await currentUser(request, env);
  if (!user) return json({ error: 'Sign in first.' }, 401);
  const day = new URL(request.url).searchParams.get('day');
  if (!plausibleDay(day)) return json({ error: 'Bad day.' }, 400);
  return json(streakFrom(await load(env, user.id), day));
}

// POST { day }: today counts. Safe to send again: a day is only stored once.
export async function onRequestPost({ request, env }) {
  const user = await currentUser(request, env);
  if (!user) return json({ error: 'Sign in first.' }, 401);
  const body = await readJson(request);
  if (!body || !plausibleDay(body.day)) return json({ error: 'Bad day.' }, 400);
  await env.DB.prepare('INSERT OR IGNORE INTO streak_days (user_id, day) VALUES (?, ?)').bind(user.id, body.day).run();
  return json(streakFrom(await load(env, user.id), body.day));
}
