// MEH bot, always on. One Durable Object ("main") holds the Discord Gateway connection:
// it heartbeats, shows the bot online with a status, and answers "+" commands in chat
// with the same answers as the slash commands (functions/api/discord/_bot.js), read from the same D1 database.
import { answer, PREFIX } from '../../functions/api/discord/_bot.js';
import { onJoin } from '../../functions/api/discord/_roles.js';

const GATEWAY = 'https://gateway.discord.gg/?v=10&encoding=json';
const API = 'https://discord.com/api/v10';
// GUILDS (1) + GUILD_MEMBERS (2, "Server Members Intent" in the Bot tab) + GUILD_MESSAGES (512) + DIRECT_MESSAGES (4096)
// + MESSAGE_CONTENT (32768, "Message Content Intent" in the Bot tab).
export const INTENTS = 1 | 2 | 512 | 4096 | 32768;
const PRESENCE = { since: null, afk: false, status: 'online', activities: [{ name: 'ear training · +help', type: 0 }] };
const COMMANDS = ['stats', 'top', 'link', 'meh', 'help'];

// Turns a chat message into the same shape a slash command has, or null if it is not a "+" command.
export function parseCommand(msg) {
  if (!msg || !msg.author || msg.author.bot || typeof msg.content !== 'string') return null;
  const text = msg.content.trim();
  if (!text.startsWith(PREFIX)) return null;
  const name = text.slice(PREFIX.length).split(/\s+/)[0].toLowerCase();
  if (!COMMANDS.includes(name)) return null;
  const mention = name === 'stats' && Array.isArray(msg.mentions) ? msg.mentions.find((m) => m && m.id && !m.bot) : null;
  return { type: 2, member: { user: { id: msg.author.id } }, user: msg.author,
    data: { name, options: mention ? [{ name: 'member', type: 6, value: mention.id }] : [] } };
}

export class Gateway {
  constructor(state, env) {
    this.state = state; this.env = env;
    this.ws = null; this.seq = null; this.session = null; this.resumeUrl = null;
    this.interval = 41250; this.beat = null; this.lastAck = 0; this.connecting = false;
  }

  // Opens the WebSocket (a Worker opens client sockets with an Upgrade fetch). Tests replace this.
  async openSocket(url) {
    const res = await fetch(url, { headers: { Upgrade: 'websocket' } });
    const ws = res.webSocket;
    if (!ws) throw new Error('Discord did not open the socket (' + res.status + ')');
    ws.accept();
    return ws;
  }
  // Sends a message to Discord's REST API. Tests replace this.
  rest(path, body) {
    return fetch(API + path, { method: 'POST', headers: { 'content-type': 'application/json', authorization: 'Bot ' + this.env.DISCORD_BOT_TOKEN }, body: JSON.stringify(body) });
  }

  alive() { return !!this.ws && (!this.lastAck || Date.now() - this.lastAck < this.interval * 2.5); }

  async ensure() {
    if (!this.env.DISCORD_BOT_TOKEN) return { connected: false, why: 'DISCORD_BOT_TOKEN is not set' };
    if (!this.alive() && !this.connecting) await this.connect(!!this.session);
    return { connected: this.alive(), session: !!this.session };
  }

  async connect(resume) {
    this.connecting = true;
    this.stop();
    try {
      const url = (resume && this.resumeUrl ? this.resumeUrl.replace(/^wss:/, 'https:') + '/?v=10&encoding=json' : GATEWAY);
      const ws = await this.openSocket(url);
      this.ws = ws; this.lastAck = Date.now();
      this.resuming = !!resume && !!this.session;
      ws.addEventListener('message', (e) => { try { this.onPayload(JSON.parse(e.data)); } catch (err) { /* ignore a bad frame */ } });
      ws.addEventListener('close', () => { if (this.ws === ws) { this.stop(); setTimeout(() => this.ensure(), 5000); } });
    } finally { this.connecting = false; }
  }

  stop() {
    if (this.beat) clearInterval(this.beat);
    this.beat = null;
    if (this.ws) { try { this.ws.close(1000); } catch (e) { /* already closed */ } }
    this.ws = null;
  }

  send(op, d) { if (this.ws) this.ws.send(JSON.stringify({ op, d })); }

  onPayload(p) {
    if (p.s != null) this.seq = p.s;
    if (p.op === 10) {                                     // Hello: start heartbeating, then identify or resume
      this.interval = p.d.heartbeat_interval;
      this.beat = setInterval(() => this.send(1, this.seq), this.interval);
      if (this.resuming) this.send(6, { token: this.env.DISCORD_BOT_TOKEN, session_id: this.session, seq: this.seq });
      else this.send(2, { token: this.env.DISCORD_BOT_TOKEN, intents: INTENTS, properties: { os: 'cloudflare', browser: 'meh-bot', device: 'meh-bot' }, presence: PRESENCE });
    } else if (p.op === 11) this.lastAck = Date.now();     // Heartbeat ACK
    else if (p.op === 1) this.send(1, this.seq);           // Discord asked for a heartbeat now
    else if (p.op === 7) this.connect(true);               // Reconnect: resume
    else if (p.op === 9) {                                 // Invalid session: start fresh (or resume if allowed)
      if (!p.d) { this.session = null; this.seq = null; }
      setTimeout(() => this.connect(!!p.d), 2000);
    } else if (p.op === 0) {
      if (p.t === 'READY') { this.session = p.d.session_id; this.resumeUrl = p.d.resume_gateway_url; }
      if (p.t === 'MESSAGE_CREATE') this.later(this.onMessage(p.d));
      // Someone joined: Unverified, or Verified straight away if their Discord is already linked on MEH.
      if (p.t === 'GUILD_MEMBER_ADD' && p.d && p.d.user && !p.d.user.bot) this.later(onJoin(this.env, p.d.guild_id, p.d.user.id).catch(() => null));
    }
  }

  later(promise) { if (this.state.waitUntil) this.state.waitUntil(promise); return promise; }

  async onMessage(msg) {
    const it = parseCommand(msg);
    if (!it) return;
    const out = await answer(this.env, it);
    const data = { ...(out.data || {}) };
    delete data.flags;                                     // "only you can see this" is for slash commands; chat replies are normal
    data.message_reference = { message_id: msg.id, fail_if_not_exists: false };
    await this.rest(`/channels/${msg.channel_id}/messages`, data);
  }

  async fetch() {
    const status = await this.ensure();
    return new Response(JSON.stringify(status), { headers: { 'content-type': 'application/json' } });
  }
}

const main = (env) => env.GATEWAY.get(env.GATEWAY.idFromName('main'));

export default {
  // Visiting the bot's address shows whether it is connected (and connects it if not). No secrets in the answer.
  async fetch(request, env) { return main(env).fetch('https://bot/ensure'); },
  // The every-minute check.
  async scheduled(event, env, ctx) { ctx.waitUntil(main(env).fetch('https://bot/ensure')); }
};
