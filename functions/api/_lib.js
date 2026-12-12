// Shared helpers for the MEH server (Cloudflare Pages Functions). Not a route: it exports no request handlers.
const enc = new TextEncoder();
const ITER = 100000; // Cloudflare Workers allow at most 100,000 PBKDF2 iterations

export const SAVE_KEYS = ['meh.profile', 'meh.joined', 'meh.unlocks', 'tonewright.streak', 'meh.xp', 'meh.runxp', 'meh.econ', 'meh.stats', 'meh.theme', 'meh.master', 'meh.keys', 'meh.font'];
export const SAVE_MAX = 600000; // characters in one saved snapshot
const SESSION_DAYS = 30;

export function json(data, status = 200, extra = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'content-type': 'application/json', 'cache-control': 'no-store', ...extra }
  });
}

export function b64(buf) {
  let s = '';
  const bytes = new Uint8Array(buf);
  for (let i = 0; i < bytes.length; i++) s += String.fromCharCode(bytes[i]);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function unb64(text) {
  const s = atob(text.replace(/-/g, '+').replace(/_/g, '/'));
  return Uint8Array.from(s, (c) => c.charCodeAt(0));
}

export async function sha256(text) {
  return b64(await crypto.subtle.digest('SHA-256', enc.encode(text)));
}

export async function hashPassword(password, saltText) {
  const salt = saltText ? unb64(saltText) : crypto.getRandomValues(new Uint8Array(16));
  const key = await crypto.subtle.importKey('raw', enc.encode(password), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', salt, iterations: ITER, hash: 'SHA-256' }, key, 256);
  return { salt: b64(salt), hash: b64(bits) };
}

export function sameText(a, b) {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

export async function currentUser(request, env) {
  const m = (request.headers.get('cookie') || '').match(/(?:^|;\s*)meh_session=([^;]+)/);
  if (!m) return null;
  const row = await env.DB.prepare(
    'SELECT u.id, u.username, u.display FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token_hash = ? AND s.expires > ?'
  ).bind(await sha256(m[1]), Date.now()).first();
  return row || null;
}

export async function startSession(env, userId) {
  const token = b64(crypto.getRandomValues(new Uint8Array(32)));
  await env.DB.prepare('INSERT INTO sessions (token_hash, user_id, expires) VALUES (?, ?, ?)')
    .bind(await sha256(token), userId, Date.now() + SESSION_DAYS * 864e5).run();
  return `meh_session=${token}; Path=/; Max-Age=${SESSION_DAYS * 86400}; HttpOnly; Secure; SameSite=Lax`;
}

export function clearSessionCookie() {
  return 'meh_session=; Path=/; Max-Age=0; HttpOnly; Secure; SameSite=Lax';
}

// Only accept requests sent as JSON. A plain cross-site form cannot do that without a preflight.
export async function readJson(request) {
  if (!(request.headers.get('content-type') || '').includes('application/json')) return null;
  try { return await request.json(); } catch (e) { return null; }
}

// Adds a note to someone's inbox. Used by friends and 1v1 challenges.
export async function notify(env, userId, kind, fromId) {
  await env.DB.prepare('INSERT INTO notifications (user_id, kind, from_id, created, read) VALUES (?, ?, ?, ?, 0)')
    .bind(userId, kind, fromId, Date.now()).run();
}

/* ---------- attempt limits (sign-in and sign-up) ---------- */
// Failed sign-ins and new accounts are counted per key (a username, or the visitor's network address) in a short window.
// Every check is best effort: if the attempts table is missing or D1 errors, nothing is blocked, so sign-in never breaks.
export const LIMITS = {
  LOGIN_USER: { max: 5, windowMs: 15 * 60 * 1000 },     // wrong passwords for one username: 5 tries, then a 15-minute wait
  LOGIN_IP: { max: 30, windowMs: 15 * 60 * 1000 },      // wrong passwords from one address, across usernames
  SIGNUP_IP: { max: 5, windowMs: 60 * 60 * 1000 },      // new accounts from one address
  EVENT_IP: { max: 300, windowMs: 60 * 60 * 1000 },     // anonymous analytics records from one address
  ERR_IP: { max: 40, windowMs: 60 * 60 * 1000 }         // crash reports from one address
};
const rawIp = (request) => request.headers.get('CF-Connecting-IP') || request.headers.get('x-forwarded-for') || 'unknown';
// The address is never stored as it is: only a one-way scramble that changes every day, kept at most a day.
export const clientIp = async (request) => (await sha256('meh-limits|' + new Date(Date.now()).toISOString().slice(0, 10) + '|' + rawIp(request))).slice(0, 24);

// True when any [key, limit] has reached its limit within its window.
export async function tooMany(env, checks) {
  try {
    const t = Date.now();
    for (const [key, lim] of checks) {
      const row = await env.DB.prepare('SELECT COUNT(*) AS n FROM attempts WHERE key = ? AND created > ?').bind(key, t - lim.windowMs).first();
      if (row && row.n >= lim.max) return true;
    }
  } catch (e) { /* no attempts table yet: allow */ }
  return false;
}

// Records one attempt for each key, and clears rows older than a day now and then.
export async function noteAttempt(env, keys) {
  try {
    const t = Date.now();
    for (const key of keys) await env.DB.prepare('INSERT INTO attempts (key, created) VALUES (?, ?)').bind(key, t).run();
    if (Math.random() < 0.05) await env.DB.prepare('DELETE FROM attempts WHERE created < ?').bind(t - 24 * 60 * 60 * 1000).run();
  } catch (e) { /* no attempts table yet */ }
}
