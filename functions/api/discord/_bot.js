// The MEH Discord bot: slash commands, answered by this site (no always-on server).
// Discord sends each command to /api/discord/interactions, signed with the app's key; we check the signature,
// read the data from D1 and answer with a message. Only what a player chose to publish on their card is shown.
import { CLIENT_ID } from './_discord.js';

export const SITE = 'https://myearhertz.com';
const BLURPLE = 0x5865f2;
// Stat labels, as on the published card (js/sec-profile.js PUB_STATS).
const STAT_LABEL = { wl: 'W / L (1v1)', best: 'Best Sonuscore', speed: 'Total runs', fastest: 'Fastest average answer', days: 'Days since joined',
  quizzes: 'Quizzes', answers: 'Answers', accuracy: 'Accuracy', longest: 'Longest answer streak', friends: 'Friends', streak: 'Day streak', referrals: 'Referrals' };

// The commands, as Discord registers them. integration_types 0/1 = usable in servers and (if they add the app) anywhere;
// contexts 0/1/2 = servers, DMs with the bot, and group DMs.
export const COMMANDS = [
  { name: 'stats', description: 'Show a MEH card: yours, or a member\'s', integration_types: [0, 1], contexts: [0, 1, 2],
    options: [{ type: 6, name: 'member', description: 'Whose card (they must have linked Discord on MEH)', required: false }] },
  { name: 'top', description: 'Top 10 published Best Sonuscores on MEH', integration_types: [0, 1], contexts: [0, 1, 2] },
  { name: 'link', description: 'How to link your Discord to MEH', integration_types: [0, 1], contexts: [0, 1, 2] },
  { name: 'meh', description: 'What MEH is, with a link', integration_types: [0, 1], contexts: [0, 1, 2] },
  { name: 'help', description: 'Every MEH bot command', integration_types: [0, 1], contexts: [0, 1, 2] }
];
// Typed commands in chat start with this (the always-on bot in bot/ reads them). Slash commands work too.
export const PREFIX = '+';

const parse = (t) => { try { return JSON.parse(t) || {}; } catch (e) { return {}; } };
const reply = (data, ephemeral = false) => ({ type: 4, data: { ...data, flags: ephemeral ? 64 : 0, allowed_mentions: { parse: [] } } });
const linkButton = (label, url) => ({ type: 1, components: [{ type: 2, style: 5, label, url }] });
// Discord markdown: escape characters a name could use to format text.
const md = (s) => String(s || '').replace(/[\\*_~`|>#\[\]()-]/g, '\\$&');

async function record(env, uid) {
  const r = await env.DB.prepare(
    `SELECT SUM(CASE WHEN winner_id = ? THEN 1 ELSE 0 END) AS w, SUM(CASE WHEN winner_id IS NOT NULL AND winner_id != ? THEN 1 ELSE 0 END) AS l FROM (
       SELECT winner_id FROM challenges WHERE challenger_id = ? AND status = 'finished'
       UNION ALL SELECT winner_id FROM challenges WHERE challenged_id = ? AND status = 'finished')`
  ).bind(uid, uid, uid, uid).first();
  return { wins: Number(r && r.w) || 0, losses: Number(r && r.l) || 0 };
}

async function statsCard(env, discordId, isSelf, mention) {
  const u = await env.DB.prepare('SELECT id, username, display, public_json FROM users WHERE discord_id = ?').bind(discordId).first();
  if (!u) {
    return reply({ content: isSelf
      ? 'Your Discord is not linked to MEH yet. Use **/link** to see how (it takes a few seconds).'
      : `${mention} has not linked their Discord to MEH.`, components: isSelf ? [linkButton('Open MEH', SITE)] : [] }, true);
  }
  const pub = parse(u.public_json);
  const rec = await record(env, u.id);
  const fields = [{ name: 'Level', value: String(pub.level || 1), inline: true }, { name: '1v1', value: `${rec.wins} won · ${rec.losses} lost`, inline: true }];
  const values = pub.card && pub.values ? pub.values : {};
  for (const [k, v] of Object.entries(values)) if (STAT_LABEL[k] && k !== 'wl') fields.push({ name: STAT_LABEL[k], value: md(v) || '—', inline: true });
  const badges = Array.isArray(pub.badgeNames) ? pub.badgeNames.filter(Boolean) : [];
  if (badges.length) fields.push({ name: 'Badges', value: badges.map(md).join(' · '), inline: false });
  const embed = {
    title: `${md(pub.name || u.display || u.username)}`,
    description: `@${md(u.username)} on MEH${pub.joined ? ' · ' + md(pub.joined) : ''}`,
    color: BLURPLE, fields,
    footer: { text: pub.card ? 'Only what they published on their MEH card is shown.' : 'No published card yet. Publish one in Social on MEH.' }
  };
  return reply({ embeds: [embed], components: [linkButton('Train on MEH', SITE)] });
}

async function top(env) {
  const rows = await env.DB.prepare(
    `SELECT username, display, json_extract(public_json, '$.values.best') AS best FROM users
     WHERE json_extract(public_json, '$.card') IS NOT NULL AND json_extract(public_json, '$.values.best') IS NOT NULL`
  ).all();
  const list = (rows.results || []).map((r) => ({ ...r, n: parseFloat(r.best) })).filter((r) => isFinite(r.n))
    .sort((a, b) => b.n - a.n).slice(0, 10);
  if (!list.length) return reply({ content: 'Nobody has published a Best Sonuscore yet.' }, true);
  const lines = list.map((r, i) => `**${i + 1}.** ${md(r.display || r.username)} (@${md(r.username)}): **${r.n.toFixed(1)}**`);
  return reply({ embeds: [{ title: 'Top Best Sonuscores', description: lines.join('\n'), color: BLURPLE,
    footer: { text: 'From published MEH cards. Publish yours in Social.' } }], components: [linkButton('Beat them on MEH', SITE)] });
}

// Answers one interaction (already signature-checked).
export async function answer(env, it) {
  if (it.type === 1) return { type: 1 };                    // Discord's PING
  if (it.type !== 2) return reply({ content: 'Unknown action.' }, true);
  const user = (it.member && it.member.user) || it.user || {};
  const name = it.data && it.data.name;
  if (name === 'stats') {
    const opt = ((it.data.options) || []).find((o) => o.name === 'member');
    const target = opt ? String(opt.value) : String(user.id || '');
    return statsCard(env, target, !opt || target === String(user.id), `<@${target}>`);
  }
  if (name === 'top') return top(env);
  if (name === 'link') {
    return reply({ content: 'Link Discord on MEH: sign in, open **Profile**, and tap **Link Discord**. You get the Discord Linked badge and 500 Brots (once). Then **/stats** shows your card here.',
      components: [linkButton('Open MEH', SITE)] }, true);
  }
  if (name === 'meh') {
    return reply({ embeds: [{ title: 'MEH · MyEarHertz', url: SITE, color: BLURPLE,
      description: 'Free ear training and music theory in your browser: intervals, chords, scales, tuning and perfect pitch, timed and scored with the Sonuscore. Plus 1v1 challenges with friends, a tuner, a metronome and a MIDI player.' }],
      components: [linkButton('Open MEH', SITE)] });
  }
  if (name === 'help') {
    return reply({ embeds: [{ title: 'MEH bot commands', color: BLURPLE,
      description: [
        '**/stats** or **+stats**: your MEH card. Add a member (**+stats @name**) for theirs.',
        '**/top** or **+top**: top 10 published Best Sonuscores.',
        '**/link** or **+link**: how to link Discord (500 Brots, once).',
        '**/meh** or **+meh**: what MEH is.',
        '**/help** or **+help**: this list.'
      ].join('\n') }], components: [linkButton('Open MEH', SITE)] });
  }
  return reply({ content: 'That command is not on MEH yet. Try **+help**.' }, true);
}

// Checks Discord's Ed25519 signature on the request body.
export async function verify(request, body, publicKeyHex) {
  const sig = request.headers.get('x-signature-ed25519') || '';
  const ts = request.headers.get('x-signature-timestamp') || '';
  if (!/^[0-9a-f]{128}$/i.test(sig) || !ts || !/^[0-9a-f]{64}$/i.test(publicKeyHex || '')) return false;
  const hex = (h) => new Uint8Array(h.match(/../g).map((x) => parseInt(x, 16)));
  try {
    const key = await crypto.subtle.importKey('raw', hex(publicKeyHex), { name: 'Ed25519' }, false, ['verify']);
    return await crypto.subtle.verify({ name: 'Ed25519' }, key, hex(sig), new TextEncoder().encode(ts + body));
  } catch (e) {
    // Older Workers runtimes name it NODE-ED25519.
    try {
      const key = await crypto.subtle.importKey('raw', hex(publicKeyHex), { name: 'NODE-ED25519', namedCurve: 'NODE-ED25519' }, false, ['verify']);
      return await crypto.subtle.verify('NODE-ED25519', key, hex(sig), new TextEncoder().encode(ts + body));
    } catch (e2) { return false; }
  }
}

export { CLIENT_ID };
