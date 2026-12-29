'use strict';
const crypto = require('crypto');
const Sim = require('../shared/sim');
const Bot = require('../shared/bot');

const FILL_ORDER = [0, 2, 1, 3];          // alternate teams as people join
const EMPTY_ROOM_MS = 120000;
const MAX_ROOMS = 50;
const rooms = new Map();

const send = (ws, obj) => { if (ws.readyState === 1) ws.send(JSON.stringify(obj)); };

class Room {
  constructor(code, links) {
    this.code = code; this.links = links;
    this.mode = '2v2'; this.map = 'classic'; this.teams = ['Team A', 'Team B']; this.level = 1; this.goal = 11; this.powerups = true;
    this.phase = 'lobby';                     // lobby | match | over
    this.seats = [null, null, null, null];    // {token, name, local}; null means bot
    this.clients = new Map();                 // token -> {ws, name, mask:[2], latch:[2]}
    this.creator = null; this.match = null; this.events = []; this.emptySince = Date.now();
  }
  get hostToken() {
    return this.clients.has(this.creator) ? this.creator : this.clients.keys().next().value;
  }
  freeSlot() {
    return FILL_ORDER.find(s => Sim.ACTIVE[this.mode].includes(s) && !this.seats[s]);
  }
  freeChar(preferred) {
    const used = this.seats.filter(Boolean).map(s => s.char);
    return [preferred, 0, 1, 2, 3].find(c => !used.includes(c));
  }
  chars() { return Sim.resolveChars(this.seats.map(s => (s ? s.char : null))); }
  seatsOf(token) {
    return this.seats.map((s, i) => (s && s.token === token ? i : -1)).filter(i => i >= 0);
  }
  join(ws, { token, name }) {
    const known = typeof token === 'string' && !this.clients.has(token) && this.seats.some(s => s && s.token === token);
    if (!known) {
      let slot = this.freeSlot();
      if (slot === undefined && this.phase !== 'match') {      // lobby: drop a seat held for someone who left
        slot = this.seats.findIndex(s => s && !this.clients.has(s.token));
        if (slot >= 0) this.seats[slot] = null; else slot = undefined;
      }
      if (slot === undefined) return null;
      token = crypto.randomBytes(12).toString('hex');
      this.seats[slot] = { token, name: Sim.cleanName(name, 'Roach ' + crypto.randomInt(10, 99)), local: 0, char: this.freeChar(slot) };
      if (this.match) this.match.players[slot] && (this.match.players[slot].held = null);
    }
    const seat = this.seats[this.seatsOf(token)[0]];
    this.clients.set(token, { ws, name: seat.name, mask: [0, 0], latch: [0, 0] });
    if (!this.creator) this.creator = token;
    this.emptySince = 0;
    this.syncBots();
    send(ws, { t: 'welcome', token, code: this.code });
    this.broadcastRoom(known ? seat.name + ' is back' : '');
    if (this.phase === 'over') send(ws, this.overMessage());
    return token;
  }
  leave(token, ws, intentional) {
    const c = this.clients.get(token);
    if (!c || c.ws !== ws) return;
    this.clients.delete(token);
    // Deliberate leave frees the seat. A dropped link keeps it reserved for a rejoin.
    if (intentional || this.phase === 'lobby') for (const i of this.seatsOf(token)) this.seats[i] = null;
    if (!this.clients.size) this.emptySince = Date.now();
    this.syncBots();
    this.broadcastRoom(c.name + (intentional ? ' left' : ' disconnected. A bot is covering'));
  }
  syncBots() {
    if (!this.match) return;
    this.match.bots = this.seats.map(s => !(s && this.clients.has(s.token)));
  }
  roomState(token, notice) {
    const chars = this.chars();
    return {
      t: 'room', code: this.code, phase: this.phase, mode: this.mode, map: this.map, teams: this.teams, level: this.level, goal: this.goal,
      powerups: this.powerups, links: this.links(this.code), notice,
      host: token === this.hostToken, you: this.seatsOf(token),
      slots: this.seats.map((s, i) => {
        if (!Sim.ACTIVE[this.mode].includes(i)) return { kind: 'off' };
        if (!s) return { kind: 'bot', name: 'Bot', char: chars[i] };
        return { kind: this.clients.has(s.token) ? 'human' : 'away', name: s.name, char: chars[i] };
      })
    };
  }
  broadcastRoom(notice = '') {
    for (const [token, c] of this.clients) send(c.ws, this.roomState(token, notice));
  }
  overMessage() {
    return { t: 'over', score: this.match.score, stats: this.match.stats, mvp: Sim.mvp(this.match.stats, this.mode, this.match.score) };
  }
  start() {
    this.match = Sim.createMatch({ mode: this.mode, level: this.level, goal: this.goal, powerups: this.powerups });
    for (const i of [0, 1, 2, 3]) if (this.seats[i] && !this.clients.has(this.seats[i].token)) this.seats[i] = null;
    for (const c of this.clients.values()) { c.mask = [0, 0]; c.latch = [0, 0]; }
    this.phase = 'match'; this.events = [];
    this.syncBots();
    this.broadcastRoom();
  }
  handle(token, msg) {
    const c = this.clients.get(token);
    if (!c) return;
    if (msg.t === 'in') {
      for (const i of [0, 1]) {
        const v = (msg.k && msg.k[i]) & 63;
        c.mask[i] = v; c.latch[i] |= v;       // latch so a tap between two ticks is never lost
      }
      return;
    }
    const isHost = token === this.hostToken, lobby = this.phase === 'lobby';
    const slot = Number.isInteger(msg.slot) && Sim.ACTIVE[this.mode].includes(msg.slot) ? msg.slot : -1;
    switch (msg.t) {
      case 'move': {                          // move yourself to a bot slot
        const from = this.seatsOf(token).find(i => this.seats[i].local === 0);
        if (!lobby || slot < 0 || this.seats[slot] || from === undefined) return;
        this.seats[slot] = this.seats[from]; this.seats[from] = null;
        break;
      }
      case 'swap': {                          // host swaps any two slots
        const b = msg.other;
        if (!lobby || !isHost || slot < 0 || !Sim.ACTIVE[this.mode].includes(b)) return;
        [this.seats[slot], this.seats[b]] = [this.seats[b], this.seats[slot]];
        break;
      }
      case 'local2': {                        // second player on the same keyboard
        if (!lobby) return;
        const mine = this.seatsOf(token), second = mine.find(i => this.seats[i].local === 1);
        if (second !== undefined) this.seats[second] = null;
        else {
          const s = this.freeSlot();
          if (s === undefined) return;
          this.seats[s] = { token, name: c.name.slice(0, 8) + ' (2)', local: 1, char: this.freeChar(s) };
        }
        break;
      }
      case 'team': {                          // rename your own team; the host may rename both
        const i = msg.team === 1 ? 1 : 0;
        if (!lobby || (!isHost && !this.seatsOf(token).some(s => Sim.teamOf(s) === i))) return;
        this.teams[i] = Sim.cleanName(msg.name, i ? 'Team B' : 'Team A', 24);
        break;
      }
      case 'char': {                          // cycle to the next character nobody else is using
        const mine = this.seatsOf(token).find(i => this.seats[i].local === (msg.local === 1 ? 1 : 0));
        if (!lobby || mine === undefined) return;
        const used = this.seats.filter(Boolean).map(s => s.char);
        const next = [1, 2, 3].map(n => (this.seats[mine].char + n) % 4).find(c => !used.includes(c));
        if (next === undefined) return send(c.ws, { t: 'notice', text: 'All four characters are taken.' });
        this.seats[mine].char = next;
        break;
      }
      case 'config': {
        if (!lobby || !isHost) return;
        if (msg.mode === '2v2') this.mode = '2v2';
        if (msg.mode === '1v1' && this.mode !== '1v1') {
          const people = this.seats.filter(Boolean);
          if (people.length > 2) return send(c.ws, { t: 'notice', text: '1v1 needs 2 players or fewer.' });
          this.seats = [people[0] || null, null, people[1] || null, null];
          this.mode = '1v1';
        }
        if (Sim.MAPS.some(m => m[0] === msg.map)) this.map = msg.map;
        if ([0, 1, 2].includes(msg.level)) this.level = msg.level;
        if ([7, 11, 21].includes(msg.goal)) this.goal = msg.goal;
        if (typeof msg.powerups === 'boolean') this.powerups = msg.powerups;
        break;
      }
      case 'start': if (isHost && lobby) this.start(); return;
      case 'rematch': if (isHost && this.phase === 'over') this.start(); return;
      case 'lobby': {
        if (!isHost) return;
        this.phase = 'lobby'; this.match = null;
        this.seats = this.seats.map(s => (s && this.clients.has(s.token) ? s : null));
        break;
      }
      default: return;
    }
    this.broadcastRoom();
  }
  tick() {
    if (this.phase !== 'match' || !this.clients.size) return;    // nobody connected: pause
    const inputs = [0, 0, 0, 0];
    this.seats.forEach((s, i) => {
      const c = s && this.clients.get(s.token);
      if (!c) return;
      inputs[i] = c.mask[s.local] | c.latch[s.local];
      c.latch[s.local] = 0;
    });
    Sim.step(this.match, inputs, Bot.think);
    this.events.push(...this.match.events.splice(0));
  }
  snapshot() {
    if (this.phase !== 'match' || !this.clients.size) return;
    const data = JSON.stringify({ t: 's', ...Sim.pack(this.match), e: this.events });
    this.events = [];
    for (const { ws } of this.clients.values()) {
      if (ws.readyState === 1 && ws.bufferedAmount < 32768) ws.send(data);   // skip stale frames on a slow link
    }
    if (this.match.state === 'over') {
      this.phase = 'over';
      this.broadcastRoom();
      for (const { ws } of this.clients.values()) send(ws, this.overMessage());
    }
  }
}

function createRoom(links) {
  if (rooms.size >= MAX_ROOMS) return null;
  let code;
  do code = Array.from({ length: 4 }, () => 'ABCDEFGHJKMNPQRSTUVWXYZ'[crypto.randomInt(23)]).join('');
  while (rooms.has(code));
  const room = new Room(code, links);
  rooms.set(code, room);
  return room;
}

/* Fixed 60 Hz loop with an accumulator, so coarse OS timers (Windows) don't change game speed. */
function startLoop() {
  let last = process.hrtime.bigint(), acc = 0;
  setInterval(() => {
    const now = process.hrtime.bigint();
    acc = Math.min(0.25, acc + Number(now - last) / 1e9);
    last = now;
    let ran = 0;
    for (; acc >= Sim.TICK; acc -= Sim.TICK, ran++) for (const r of rooms.values()) r.tick();
    if (ran) for (const r of rooms.values()) r.snapshot();
  }, 8);
  setInterval(() => {
    for (const [code, r] of rooms) if (r.emptySince && Date.now() - r.emptySince > EMPTY_ROOM_MS) rooms.delete(code);
  }, 10000);
}

module.exports = { rooms, createRoom, startLoop };
