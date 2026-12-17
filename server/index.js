const path = require('path');
const http = require('http');
const express = require('express');
const { Server } = require('socket.io');
const { ChainGame } = require('./games/chain');
const { NpatGame } = require('./games/npat');
const { WhisperGame } = require('./games/whisper');
const { HeadsUpGame, HEADSUP_DECKS } = require('./games/headsup');

const app = express();
const server = http.createServer(app);
const io = new Server(server, { maxHttpBufferSize: 4e6, cors: { origin: false } });
app.use(express.static(path.join(__dirname, '..', 'public')));
app.get('/health', (_, res) => res.json({ ok: true, rooms: rooms.size }));
app.get('/api/meta', (_, res) => res.json({ decks: Object.keys(HEADSUP_DECKS), limits: LIMITS }));

// Player limits. Team games allow more people.
const LIMITS = { text: 15, voice: 10, team: 20 };
const ROOM_CAP = 20;
const GAMES = {
  atlas: { title: 'Atlas', make: (r, s, u) => new ChainGame(r, { ...s, variant: 'atlas' }, u) },
  chain: { title: 'Word Chain', make: (r, s, u) => new ChainGame(r, { ...s, variant: 'chain' }, u) },
  rts: { title: 'RTS', make: (r, s, u) => new ChainGame(r, { ...s, variant: 'rts' }, u) },
  antakshari: { title: 'Antakshari', make: (r, s, u) => new ChainGame(r, { ...s, variant: 'antakshari' }, u) },
  npat: { title: 'Name Place Animal Thing', make: (r, s, u) => new NpatGame(r, s, u) },
  whisper: { title: 'Chinese Whisper', min: 2, make: (r, s, u) => new WhisperGame(r, s, u) },
  headsup: { title: 'Heads Up', team: true, min: 2, make: (r, s, u) => new HeadsUpGame(r, s, u) },
};

const rooms = new Map();
const newCode = () => { let c; do { c = Array.from({ length: 4 }, () => 'ABCDEFGHJKLMNPQRSTUVWXYZ'[Math.floor(Math.random() * 24)]).join(''); } while (rooms.has(c)); return c; };
const newId = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);
const clean = (s, n) => String(s || '').replace(/[<>]/g, '').trim().slice(0, n);

function publicRoom(room) {
  return {
    code: room.code, mode: room.mode, hostId: room.hostId, selected: room.selected,
    players: [...room.players.values()].map((p) => ({ id: p.id, name: p.name, connected: p.connected, inVoice: p.inVoice, team: p.team || null })),
    chat: room.chat.slice(-60), gameActive: !!room.game, limits: LIMITS,
  };
}
function broadcast(room) {
  const pub = publicRoom(room);
  for (const p of room.players.values()) {
    if (!p.connected || !p.socketId) continue;
    let game = null;
    try { game = room.game ? room.game.view(p.id) : null; } catch (e) { console.error('view error', e); }
    io.to(p.socketId).emit('state', { room: pub, game, you: p.id, now: Date.now() });
  }
}
function sysChat(room, text) { room.chat.push({ id: newId(), sys: true, text, at: Date.now() }); }
function setHost(room) {
  const cur = room.players.get(room.hostId);
  if (cur && cur.connected) return;
  const next = [...room.players.values()].find((p) => p.connected);
  if (next && next.id !== room.hostId) { room.hostId = next.id; sysChat(room, `${next.name} is now the host 👑`); }
}
function removePlayer(room, pid) {
  const p = room.players.get(pid);
  if (!p) return;
  room.players.delete(pid);
  sysChat(room, `${p.name} left`);
  if (room.game) room.game.onPlayerLeave(pid);
  setHost(room);
  if (room.players.size === 0) { if (room.game) room.game.destroy(); rooms.delete(room.code); return; }
  broadcast(room);
}

io.on('connection', (socket) => {
  let room = null, me = null;
  const ok = (cb, v) => typeof cb === 'function' && cb(v);

  socket.on('room:create', ({ mode } = {}, cb) => {
    const code = newCode();
    rooms.set(code, { code, mode: mode === 'voice' ? 'voice' : 'text', hostId: null, players: new Map(), chat: [], game: null, selected: { game: 'atlas', settings: {} }, createdAt: Date.now() });
    ok(cb, { code });
  });

  socket.on('room:join', ({ code, name, playerId } = {}, cb) => {
    const r = rooms.get(String(code || '').toUpperCase());
    if (!r) return ok(cb, { error: 'Room not found. Check the code?' });
    name = clean(name, 20) || 'Player';
    let p = playerId && r.players.get(playerId);
    if (p) { // reconnect
      clearTimeout(p.leaveTimer);
      p.connected = true; p.socketId = socket.id; p.name = name;
    } else {
      if (r.players.size >= ROOM_CAP) return ok(cb, { error: `Room is full (${ROOM_CAP} max).` });
      p = { id: newId(), name, socketId: socket.id, connected: true, inVoice: false, team: null };
      r.players.set(p.id, p);
      sysChat(r, `${name} joined 👋`);
      if (r.game && r.game.handle) r.game.handle(p.id, 'join-late');
    }
    if (!r.hostId || !r.players.get(r.hostId)) r.hostId = p.id;
    setHost(r);
    room = r; me = p;
    socket.join(r.code);
    ok(cb, { ok: true, playerId: p.id, mode: r.mode });
    broadcast(r);
  });

  const guard = (fn) => (...args) => { if (!room || !me || !rooms.has(room.code)) return; try { fn(...args); } catch (e) { console.error(e); } };

  socket.on('chat', guard(({ text } = {}, cb) => {
    text = clean(text, 300);
    if (!text) return;
    if (room.game && room.game.chatBlocked && room.game.chatBlocked(text)) return ok(cb, { error: 'Nice try 😏 that gives away the word!' });
    room.chat.push({ id: newId(), pid: me.id, name: me.name, text, at: Date.now() });
    if (room.chat.length > 200) room.chat.splice(0, 100);
    broadcast(room);
    ok(cb, { ok: true });
  }));

  socket.on('lobby:select', guard(({ game, settings } = {}, cb) => {
    ok(cb, { ok: true });
    if (me.id !== room.hostId || !GAMES[game]) return;
    room.selected = { game, settings: settings && typeof settings === 'object' ? settings : {} };
    broadcast(room);
  }));

  socket.on('team:set', guard(({ team } = {}, cb) => { ok(cb, { ok: true }); me.team = team === 'A' || team === 'B' ? team : null; broadcast(room); }));

  socket.on('game:start', guard((_, cb) => {
    if (me.id !== room.hostId) return ok(cb, { error: 'Only the host can start.' });
    const g = GAMES[room.selected.game];
    if (!g) return ok(cb, { error: 'Pick a game.' });
    const n = [...room.players.values()].filter((p) => p.connected).length;
    const limit = g.team ? LIMITS.team : LIMITS[room.mode];
    if (n > limit) return ok(cb, { error: `${g.title} supports up to ${limit} players in a ${room.mode} room (you have ${n}).` });
    if (g.min && n < g.min) return ok(cb, { error: `${g.title} needs at least ${g.min} players.` });
    if (room.game) room.game.destroy();
    room.game = g.make(room, room.selected.settings, () => broadcast(room));
    room.game.key = room.selected.game;
    sysChat(room, `🎮 ${g.title} started!`);
    broadcast(room);
    ok(cb, { ok: true });
  }));

  socket.on('game:end', guard((_, cb) => {
    ok(cb, { ok: true });
    if (me.id !== room.hostId || !room.game) return;
    room.game.destroy(); room.game = null; sysChat(room, 'Back to the lobby'); broadcast(room);
  }));

  socket.on('game:action', guard(({ action, data } = {}, cb) => {
    if (!room.game) return;
    const res = room.game.handle(me.id, String(action), data || {});
    if (res && res.error) return ok(cb, { error: res.error });
    ok(cb, { ok: true });
    if (!(res && res.silent)) broadcast(room);
  }));

  // Voice: mesh WebRTC, server only relays signaling.
  socket.on('voice:join', guard(() => { if (room.mode !== 'voice') return; me.inVoice = true; broadcast(room); }));
  socket.on('voice:leave', guard(() => { me.inVoice = false; broadcast(room); }));
  socket.on('rtc:signal', guard(({ to, data } = {}) => {
    const t = room.players.get(to);
    if (t && t.connected && t.socketId) io.to(t.socketId).emit('rtc:signal', { from: me.id, data });
  }));

  socket.on('room:leave', guard(() => { const r = room; const id = me.id; room = null; me = null; socket.leave(r.code); removePlayer(r, id); }));

  socket.on('disconnect', () => {
    if (!room || !me) return;
    const r = room, p = me;
    if (p.socketId !== socket.id) return; // already reconnected elsewhere
    p.connected = false; p.inVoice = false;
    setHost(r);
    broadcast(r);
    p.leaveTimer = setTimeout(() => { if (!p.connected) removePlayer(r, p.id); }, 45000);
  });
});

// Clean up rooms nobody is using.
setInterval(() => {
  for (const r of rooms.values()) {
    const anyone = [...r.players.values()].some((p) => p.connected);
    if (!anyone && Date.now() - r.createdAt > 10 * 60 * 1000) { if (r.game) r.game.destroy(); rooms.delete(r.code); }
  }
}, 60000).unref();

const PORT = process.env.PORT || 3000;
if (require.main === module) server.listen(PORT, () => console.log(`Adda running on http://localhost:${PORT}`));
module.exports = { server, rooms, HEADSUP_DECKS };
