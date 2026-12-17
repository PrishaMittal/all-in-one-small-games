// Simulates players over real sockets and plays a bit of every game.
const { io } = require('socket.io-client');
const { server } = require('../server/index');
const assert = require('assert');
const PORT = 3999;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function client(name) {
  const s = io(`http://localhost:${PORT}`, { transports: ['websocket'], forceNew: true });
  const c = { s, name, state: null, id: null };
  s.on('state', (st) => (c.state = st));
  c.emit = (ev, data) => new Promise((r) => s.emit(ev, data, r));
  c.act = (action, data) => c.emit('game:action', { action, data });
  return c;
}
async function main() {
  await new Promise((r) => server.listen(PORT, r));
  const host = client('Asha');
  const { code } = await host.emit('room:create', { mode: 'text' });
  const players = [host, client('Bunty'), client('Chintu'), client('Dolly')];
  for (const p of players) { const r = await p.emit('room:join', { code, name: p.name }); assert(r.ok, r.error); p.id = r.playerId; }
  await sleep(100);
  assert.equal(host.state.room.players.length, 4);
  const byId = (id) => players.find((p) => p.id === id);

  // ---- Atlas
  await host.emit('lobby:select', { game: 'atlas', settings: { turnSeconds: 10 } });
  let r = await host.emit('game:start'); assert(r.ok, r && r.error); await sleep(50);
  let g = host.state.game; assert.equal(g.type, 'chain');
  let cur = byId(g.current);
  r = await cur.act('submit', { text: 'India' }); assert(r.ok); await sleep(50);
  g = host.state.game; assert.equal(g.required, 'a', 'next letter A');
  cur = byId(g.current);
  r = await cur.act('submit', { text: 'Bhutan' }); assert.ok(r.error, 'wrong letter rejected');
  r = await cur.act('submit', { text: 'India' }); assert.ok(r.error);
  r = await cur.act('submit', { text: 'Agra' }); assert(r.ok); await sleep(50);
  cur = byId(host.state.game.current);
  r = await cur.act('submit', { text: 'Atlantisville' }); await sleep(50); // unknown -> vote
  assert.equal(host.state.game.phase, 'review');
  for (const p of players) if (p !== cur) await p.act('vote', { ok: false });
  await sleep(50);
  g = host.state.game; assert.equal(g.lives[cur.id], 2, 'lost a life after rejection');
  console.log('✓ Atlas: letters, repeats, voting, lives');

  // ---- RTS
  await host.emit('game:end'); await host.emit('lobby:select', { game: 'rts', settings: {} });
  await host.emit('game:start'); await sleep(50);
  g = host.state.game; cur = byId(g.current);
  r = await cur.act('submit', { text: 'Sun' }); assert.ok(r.error, 'S blocked');
  r = await cur.act('submit', { text: 'Tree' }); assert.ok(r.error, 'T blocked');
  r = await cur.act('submit', { text: 'yellow' }); assert(r.ok); await sleep(30);
  for (const p of players) if (p !== cur) await p.act('vote', { ok: true });
  await sleep(50); assert.equal(host.state.game.prevWord, 'yellow');
  console.log('✓ RTS: R/T/S blocked, related word accepted by vote');

  // ---- NPAT
  await host.emit('game:end'); await host.emit('lobby:select', { game: 'npat', settings: { rounds: 1, seconds: 30 } });
  await host.emit('game:start'); await sleep(50);
  const L = host.state.game.letter;
  await players[0].act('answers', { answers: [L + 'ohan', L + 'una', L + 'at', L + 'ox'] });
  await players[1].act('answers', { answers: [L + 'ohan', L + 'una', '', 'zzz'] });
  await players[2].act('answers', { answers: [L + 'eema', L + 'ombay', L + 'abbit', L + 'all'] });
  r = await players[1].act('stop'); assert.ok(r.error, 'cannot stop with blanks');
  r = await players[0].act('stop'); assert(r.ok); await sleep(50);
  assert.equal(host.state.game.stoppedBy, players[0].id);
  // force review now instead of waiting 5s
  await sleep(5200); assert.equal(host.state.game.phase, 'review');
  await players[0].act('reject', { pid: players[2].id, ci: 3 });
  await players[1].act('reject', { pid: players[2].id, ci: 3 });
  await host.act('score'); await sleep(50);
  g = host.state.game; assert.equal(g.phase, 'over');
  // P0: name dup 5, place dup 5, animal unique 10, thing unique 10 = 30 ; P1: 5+5 = 10 ; P2: 10+10+10+0 = 30
  assert.deepEqual([g.scores[players[0].id], g.scores[players[1].id], g.scores[players[2].id]], [30, 10, 30]);
  console.log('✓ NPAT: stop, review votes, scoring 10/5');

  // ---- Whisper (text)
  await host.emit('game:end'); await host.emit('lobby:select', { game: 'whisper', settings: {} });
  await host.emit('game:start'); await sleep(50);
  g = host.state.game; cur = byId(g.current);
  assert.ok(cur.state.game.suggestion);
  await cur.act('compose', { text: 'The purple elephant danced' }); await sleep(50);
  for (let i = 0; i < 3; i++) {
    cur = byId(host.state.game.current);
    assert.ok(cur.state.game.incoming.text, 'incoming visible only to current');
    const other = players.find((p) => p !== cur);
    assert.ok(!other.state.game.incoming, 'others cannot see');
    await cur.act('pass', { text: cur.state.game.incoming.text.replace('purple', 'purple-ish') }); await sleep(50);
  }
  g = host.state.game; assert.equal(g.phase, 'reveal'); assert.equal(g.chain.length, 4);
  console.log('✓ Chinese Whisper: private passing, reveal chain of', g.chain.length);

  // ---- Heads Up
  await host.emit('game:end'); await host.emit('lobby:select', { game: 'headsup', settings: { seconds: 20 } });
  await host.emit('game:start'); await sleep(50);
  g = host.state.game; assert.equal(g.teams.A.length + g.teams.B.length, 4);
  const guesser = byId(g.guesser);
  await guesser.act('start'); await sleep(50);
  assert.equal(guesser.state.game.word, null, 'guesser cannot see word');
  const mate = byId(g.teams[g.turnTeam].find((id) => id !== guesser.id));
  const word = mate.state.game.word; assert.ok(word);
  r = await mate.act('clue', { text: `it is ${word}` }); assert.ok(r.error, 'leaky clue blocked');
  r = await mate.emit('chat', { text: word }); assert.ok(r.error, 'chat leak blocked');
  r = await mate.act('clue', { text: 'hmm think hard' }); assert(r.ok);
  await guesser.act('guess', { text: word.toLowerCase() }); await sleep(50);
  assert.equal(host.state.game.score[g.turnTeam], 1);
  console.log('✓ Heads Up: hidden word, clue/chat leak blocking, correct guess scores');

  // ---- limits: voice room with 11 players can't start atlas but can start heads up
  const vh = client('V0'); const { code: vc } = await vh.emit('room:create', { mode: 'voice' });
  const vps = [vh, ...Array.from({ length: 10 }, (_, i) => client('V' + (i + 1)))];
  for (const p of vps) await p.emit('room:join', { code: vc, name: p.name });
  await vh.emit('lobby:select', { game: 'atlas', settings: {} });
  r = await vh.emit('game:start'); assert.ok(r.error && r.error.includes('10'), 'voice limit 10');
  await vh.emit('lobby:select', { game: 'headsup', settings: {} });
  r = await vh.emit('game:start'); assert(r.ok, 'team game allowed with 11');
  console.log('✓ Limits: voice 10 for normal games, team games allowed beyond');

  // reconnect keeps identity
  const old = players[3]; old.s.disconnect(); await sleep(50);
  const back = client('Dolly'); r = await back.emit('room:join', { code, name: 'Dolly', playerId: old.id });
  assert.equal(r.playerId, old.id); console.log('✓ Reconnect keeps the same player');

  [...players, ...vps, back].forEach((p) => p.s.close());
  server.close(); console.log('\nAll tests passed'); process.exit(0);
}
main().catch((e) => { console.error('FAIL', e); process.exit(1); });
