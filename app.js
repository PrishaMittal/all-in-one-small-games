/* Adda client: one page, two screens (home, room). Server is the source of truth; we re-render on each 'state'. */
const socket = io();
const $ = (s, el = document) => el.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const S = { room: null, game: null, you: null, offset: 0, meta: { decks: [] }, drafts: {}, local: {} };

const GAME_INFO = {
  atlas: { e: '🌍', t: 'Atlas', d: 'Places only. Start with the last letter of the previous place.' },
  chain: { e: '🔗', t: 'Word Chain', d: 'Any word starting with the last letter of the previous word.' },
  rts: { e: '🚫', t: 'RTS', d: 'Say a related word, but never one starting with R, T or S.' },
  antakshari: { e: '🎶', t: 'Antakshari', d: 'Sing a song starting with the last letter of the previous song.' },
  npat: { e: '📝', t: 'Name Place Animal Thing', d: 'Random letter, fill every category before time runs out.' },
  whisper: { e: '🤫', t: 'Chinese Whisper', d: 'Pass a phrase down the line and watch it get mangled.' },
  headsup: { e: '🙆', t: 'Heads Up', d: 'Teams! Guess the word your teammates describe.', team: true },
};
const COLORS = ['#f4a300', '#e0336f', '#0e8a8c', '#3b6fd8', '#2f9e44', '#9b4dca', '#e8590c', '#c2255c', '#1098ad', '#5c940d'];
const color = (id) => COLORS[[...String(id)].reduce((a, c) => a + c.charCodeAt(0), 0) % COLORS.length];
const nameOf = (id) => S.room?.players.find((p) => p.id === id)?.name || 'Someone';
const isHost = () => S.room && S.room.hostId === S.you;
const now = () => Date.now() + S.offset;

function toast(msg) { const t = $('#toast'); t.textContent = msg; t.classList.add('show'); clearTimeout(t._h); t._h = setTimeout(() => t.classList.remove('show'), 2600); }
const act = (action, data) => new Promise((res) => socket.emit('game:action', { action, data }, (r) => { if (r && r.error) toast(r.error); res(r); }));

/* ---------- HOME ---------- */
const nameInput = $('#name');
nameInput.value = localStorage.getItem('adda:name') || '';
$('#game-strip').innerHTML = Object.values(GAME_INFO).map((g) => `<span>${g.e} ${g.t}</span>`).join('');
fetch('/api/meta').then((r) => r.json()).then((m) => (S.meta = m)).catch(() => {});

function needName() {
  const n = nameInput.value.trim();
  if (!n) { $('#home-error').textContent = 'Enter your name first 🙂'; nameInput.focus(); return null; }
  localStorage.setItem('adda:name', n); return n;
}
document.querySelectorAll('[data-create]').forEach((b) => b.onclick = () => {
  const name = needName(); if (!name) return;
  socket.emit('room:create', { mode: b.dataset.create }, ({ code }) => joinRoom(code, name));
});
document.querySelectorAll('[data-join]').forEach((f) => f.onsubmit = (e) => {
  e.preventDefault();
  const name = needName(); if (!name) return;
  const code = $('input', f).value.trim().toUpperCase();
  if (code.length !== 4) return ($('#home-error').textContent = 'Room codes are 4 letters.');
  joinRoom(code, name);
});
function joinRoom(code, name) {
  const playerId = sessionStorage.getItem('adda:pid:' + code) || undefined;
  socket.emit('room:join', { code, name, playerId }, (r) => {
    if (r.error) { $('#home-error').textContent = r.error; showHome(); return; }
    sessionStorage.setItem('adda:pid:' + code, r.playerId);
    sessionStorage.setItem('adda:last', code);
    history.replaceState(null, '', '/?room=' + code);
    $('#home').classList.add('hidden'); $('#room').classList.remove('hidden');
  });
}
function showHome() { $('#room').classList.add('hidden'); $('#home').classList.remove('hidden'); history.replaceState(null, '', '/'); }
const urlRoom = new URLSearchParams(location.search).get('room');
if (urlRoom) {
  document.querySelectorAll('[data-join] input').forEach((i) => (i.value = urlRoom.toUpperCase()));
  if (nameInput.value) joinRoom(urlRoom.toUpperCase(), nameInput.value);
  else { $('#home-error').textContent = `Enter your name and press Join to enter room ${urlRoom.toUpperCase()}`; nameInput.focus(); }
}
socket.on('connect', () => { // auto-rejoin after a network blip
  const code = S.room?.code; if (code) joinRoom(code, localStorage.getItem('adda:name') || 'Player');
});

/* ---------- ROOM CHROME ---------- */
$('#leave').onclick = () => { if (Voice.active) Voice.leave(); socket.emit('room:leave'); S.room = null; S.game = null; showHome(); };
$('#copy-link').onclick = () => { const url = location.origin + '/?room=' + S.room.code; navigator.clipboard?.writeText(url).then(() => toast('Invite link copied!'), () => toast(url)); };
$('#chat-form').onsubmit = (e) => {
  e.preventDefault(); const i = $('#chat-input'); const text = i.value.trim(); if (!text) return;
  socket.emit('chat', { text }, (r) => { if (r && r.error) toast(r.error); else i.value = ''; });
};
$('#voice-join').onclick = async () => {
  try { await Voice.join(S.you); renderVoiceBox(); } catch (e) { toast('Microphone blocked. Allow mic access and try again.'); }
};
$('#voice-leave').onclick = () => { Voice.leave(); renderVoiceBox(); };
$('#voice-mute').onclick = () => { Voice.toggleMute(); renderVoiceBox(); };
Voice.init(socket, (lv) => document.querySelectorAll('#players li').forEach((li) => li.classList.toggle('speaking', !!lv[li.dataset.pid])));

function renderVoiceBox() {
  const voice = S.room?.mode === 'voice';
  $('#voice-box').classList.toggle('hidden', !voice);
  if (!voice) return;
  $('#voice-join').classList.toggle('hidden', Voice.active);
  $('#voice-controls').classList.toggle('hidden', !Voice.active);
  $('#voice-mute').textContent = Voice.muted ? '🔇 Unmute' : '🎙️ Mute';
  $('#voice-mute').className = 'btn ' + (Voice.muted ? 'pink' : '');
  $('#voice-note').textContent = Voice.gameMuted ? '🤫 Your mic is paused during Chinese Whisper so nobody overhears.' : Voice.active ? 'You\'re in the voice room.' : 'Join voice to talk with everyone.';
}

/* ---------- STATE ---------- */
socket.on('state', ({ room, game, you, now: serverNow }) => {
  S.offset = serverNow - Date.now();
  const gameChanged = (S.game && S.game.type) !== (game && game.type);
  S.room = room; S.game = game; S.you = you;
  if (gameChanged) S.local = {};
  render();
});

function render() {
  const r = S.room;
  $('#room-code').textContent = r.code;
  const mb = $('#mode-badge'); mb.textContent = r.mode === 'voice' ? '🎙️ Voice room' : '💬 Text room'; mb.className = 'badge ' + r.mode;
  const online = r.players.filter((p) => p.connected);
  $('#pcount').textContent = `(${online.length})`;
  patch($('#players'), r.players.map((p) => `<li data-pid="${p.id}" class="${p.id === S.you ? 'me' : ''} ${p.connected ? '' : 'off'}">
      <span class="avatar" style="background:${color(p.id)}">${esc(p.name[0]?.toUpperCase())}</span>
      <span>${esc(p.name)}${p.id === r.hostId ? ' 👑' : ''}</span>
      ${p.inVoice ? '<span class="tagmini">🎧</span>' : ''}${p.team && S.room.selected.game === 'headsup' && !S.game ? `<span class="tagmini">${p.team}</span>` : ''}
    </li>`).join(''));
  renderChat();
  if (r.mode === 'voice') {
    Voice.sync(r.players, S.you);
    Voice.setGameMute(!!(S.game && S.game.type === 'whisper' && S.game.phase !== 'reveal'));
  }
  renderVoiceBox();
  const html = S.game ? renderGame(S.game) : renderLobby();
  patch($('#game'), html);
  bindGame();
  tick();
}
function renderChat() {
  const log = $('#chat-log');
  const atBottom = log.scrollHeight - log.scrollTop - log.clientHeight < 40;
  patch(log, S.room.chat.map((m) => m.sys ? `<div class="msg sys">${esc(m.text)}</div>`
    : `<div class="msg"><b style="color:${color(m.pid)}">${esc(m.name)}</b>${esc(m.text)}</div>`).join(''));
  if (atBottom) log.scrollTop = log.scrollHeight;
}
// Replace innerHTML only when changed, keeping focus + caret in inputs that have an id.
function patch(el, html) {
  if (el._html === html) return;
  const a = document.activeElement; const fid = a && el.contains(a) && a.id; const sel = fid && 'selectionStart' in a ? [a.selectionStart, a.selectionEnd] : null;
  const vals = {}; el.querySelectorAll('input[id]').forEach((i) => (vals[i.id] = i.value));
  el.innerHTML = html; el._html = html;
  el.querySelectorAll('input[id]').forEach((i) => { if (vals[i.id] !== undefined) i.value = vals[i.id]; });
  if (fid) { const n = document.getElementById(fid); if (n) { n.focus(); if (sel) try { n.setSelectionRange(...sel); } catch {} } }
}
// Countdown timers
function tick() {
  document.querySelectorAll('[data-deadline]').forEach((el) => {
    const left = Math.max(0, Math.ceil((+el.dataset.deadline - now()) / 1000));
    el.textContent = left + 's'; el.classList.toggle('low', left <= 5);
  });
  document.querySelectorAll('[data-showuntil]').forEach((el) => {
    if (now() > +el.dataset.showuntil) { el.textContent = '🙈 Gone! Type what you remember.'; el.removeAttribute('data-showuntil'); }
  });
}
setInterval(tick, 250);
const timerEl = (g) => g.deadline ? `<div class="timer" data-deadline="${g.deadline}"></div>` : '';
const noticeEl = (g) => g.notice ? `<div class="notice ${g.notice.kind}">${esc(g.notice.text)}</div>` : '';
const endBtn = () => isHost() ? `<button class="btn ghost small" data-act="end">⬅ Back to lobby</button>` : '';

/* ---------- LOBBY ---------- */
function renderLobby() {
  const r = S.room, sel = r.selected, host = isHost(), n = r.players.filter((p) => p.connected).length;
  const lim = (k) => GAME_INFO[k].team ? r.limits.team : r.limits[r.mode];
  const cards = Object.entries(GAME_INFO).map(([k, g]) => `<button class="gcard ${sel.game === k ? 'sel' : ''}" data-select="${k}" ${host ? '' : 'disabled'}>
      <div class="e">${g.e}</div><h3>${g.t}</h3><p>${g.d}</p><div class="lim">${g.team ? '👥 Teams · ' : ''}up to ${lim(k)} players</div></button>`).join('');
  const s = sel.settings || {}; const dis = host ? '' : 'disabled';
  let settings = '';
  if (['atlas', 'chain', 'rts', 'antakshari'].includes(sel.game)) settings = `
    <label>Seconds per turn<input type="number" min="5" max="120" data-set="turnSeconds" value="${s.turnSeconds || (sel.game === 'antakshari' ? 30 : 20)}" ${dis}></label>
    <label>Lives<input type="number" min="1" max="5" data-set="lives" value="${s.lives || 3}" ${dis}></label>`;
  if (sel.game === 'npat') settings = `
    <label style="grid-column:span 2">Categories (comma separated)<input data-set="categories" value="${esc(s.categories || 'Name, Place, Animal, Thing')}" ${dis}></label>
    <label>Rounds<input type="number" min="1" max="15" data-set="rounds" value="${s.rounds || 5}" ${dis}></label>
    <label>Seconds per round<input type="number" min="15" max="300" data-set="seconds" value="${s.seconds || 60}" ${dis}></label>`;
  if (sel.game === 'headsup') settings = `
    <label>Deck<select data-set="deck" ${dis}>${(S.meta.decks || []).map((d) => `<option ${s.deck === d ? 'selected' : ''}>${esc(d)}</option>`).join('')}</select></label>
    <label>Seconds per turn<input type="number" min="20" max="180" data-set="seconds" value="${s.seconds || 60}" ${dis}></label>
    <label>Turns each<input type="number" min="1" max="5" data-set="turnsEach" value="${s.turnsEach || 1}" ${dis}></label>`;
  const me = r.players.find((p) => p.id === S.you);
  const teamPick = sel.game === 'headsup' ? `<div class="card"><b>Pick your team</b> (unpicked players get balanced automatically)
      <div class="row" style="margin-top:8px">${['A', 'B'].map((t) => `<button class="btn ${me?.team === t ? (t === 'A' ? '' : 'teal') : 'ghost'} small" data-team="${t}">Team ${t}: ${r.players.filter((p) => p.team === t).map((p) => esc(p.name)).join(', ') || '—'}</button>`).join('')}</div></div>` : '';
  const over = n > lim(sel.game);
  return `<div class="g-head"><div><h1>Pick a game</h1><p class="hint">${host ? 'You\'re the host: choose a game and hit start.' : `Waiting for ${esc(nameOf(r.hostId))} to start a game…`}</p></div></div>
    ${n < 2 ? `<div class="notice warn">Share the invite link (top bar) to get friends in. Room code <b>${r.code}</b>.</div>` : ''}
    <div class="games-grid">${cards}</div>
    ${settings ? `<div class="settings">${settings}</div>` : ''}
    ${teamPick}
    ${over ? `<div class="notice bad">${GAME_INFO[sel.game].t} supports up to ${lim(sel.game)} players in a ${r.mode} room.</div>` : ''}
    ${host ? `<button class="btn big" data-act="start" ${over ? 'disabled' : ''}>▶ Start ${GAME_INFO[sel.game].t}</button>` : ''}`;
}

/* ---------- GAMES ---------- */
function renderGame(g) {
  if (g.type === 'chain') return renderChain(g);
  if (g.type === 'npat') return renderNpat(g);
  if (g.type === 'whisper') return renderWhisper(g);
  if (g.type === 'headsup') return renderHeadsUp(g);
  return '';
}
const head = (g, extra = '') => `<div class="g-head"><div><h1>${GAME_INFO[S.room.selected.game]?.e || '🎮'} ${esc(g.title)}</h1>${extra}</div><div class="row">${timerEl(g)}${endBtn()}</div></div>${noticeEl(g)}`;

function renderChain(g) {
  const mine = g.current === S.you && g.phase === 'turn';
  const pills = g.order.map((id) => `<span class="pill ${id === g.current && g.phase !== 'over' ? 'cur' : ''} ${g.lives[id] <= 0 ? 'out' : ''}">${esc(nameOf(id))} ${'♥'.repeat(Math.max(0, g.lives[id]))}</span>`).join(' ');
  let main = '';
  if (g.phase === 'over') {
    main = `<div class="turn-banner mine">${g.winner ? `🏆 ${esc(nameOf(g.winner))} wins!` : 'Game over!'}</div>${isHost() ? '<button class="btn big" data-act="end">Back to lobby</button>' : ''}`;
  } else if (g.phase === 'review') {
    const p = g.pending; const judge = p.pid !== S.you;
    main = `<div class="turn-banner">${esc(nameOf(p.pid))} ${p.spoken ? 'said' : 'played'}: <b>${p.text ? esc(p.text) : '🎤 (out loud)'}</b></div>
      ${judge ? (p.myVote === undefined ? `<div class="row" style="justify-content:center"><button class="btn green" data-vote="1">👍 Valid</button><button class="btn pink" data-vote="0">👎 Not valid</button></div>`
        : `<p class="center muted">You voted ${p.myVote ? '👍' : '👎'}. Waiting for others…</p>`) : '<p class="center muted">Others are checking your answer…</p>'}`;
  } else if (mine) {
    main = g.voice
      ? `<div class="turn-banner mine">Your turn! ${g.variant === 'antakshari' ? 'Sing it 🎤' : 'Say it out loud 🎤'}</div>
         <div class="row"><input id="chain-in" placeholder="(optional) type what you said so the next letter is tracked" autocomplete="off"><button class="btn" data-act="chain-submit">✅ Done</button><button class="btn ghost" data-act="chain-skip">Pass</button></div>`
      : `<div class="turn-banner mine">Your turn!</div>
         <form class="row" data-form="chain"><input id="chain-in" placeholder="${g.variant === 'antakshari' ? 'Song title or first line…' : g.variant === 'atlas' ? 'A place…' : 'Your word…'}" autocomplete="off" autofocus><button class="btn">Send</button><button type="button" class="btn ghost" data-act="chain-skip">Pass</button></form>`;
  } else {
    main = `<div class="turn-banner">${esc(nameOf(g.current))}'s turn ${g.voice ? '🎤' : '⌨️'}</div>${isHost() ? '<p class="center"><button class="btn ghost small" data-act="kick-turn">Skip this player</button></p>' : ''}`;
  }
  const letter = g.required ? `<div class="big-letter">${g.required.toUpperCase()}</div>` : '';
  const prev = g.variant === 'rts' && g.prevWord ? `<div class="whisper-msg">Previous word: ${esc(g.prevWord)}</div>` : '';
  const hist = g.history.map((h) => `<div class="h ${h.ok ? '' : 'bad'} ${h.starter ? 'start' : ''}">${h.starter ? '🎲 Starter word' : esc(nameOf(h.pid))}: <b>${esc(h.text)}</b></div>`).join('');
  return `${head(g, `<p class="hint">${esc(g.hint)}</p>`)}
    <div class="row" style="margin-bottom:14px">${pills}</div>
    ${letter}${prev}${main}
    <h3 style="margin:20px 0 8px">History</h3><div class="history">${hist || '<p class="muted">Nothing yet. First player can start with anything!</p>'}</div>`;
}

function renderNpat(g) {
  const extra = `<p class="hint">Round ${g.round} of ${g.rounds}</p>`;
  const scores = `<div class="score-row">${Object.entries(g.scores).sort((a, b) => b[1] - a[1]).map(([id, s]) => `<span class="pill">${esc(nameOf(id))}: <b>${s}</b></span>`).join('')}</div>`;
  if (g.phase === 'writing') {
    if (!g.playing) return `${head(g, extra)}<div class="big-letter">${g.letter}</div><p class="center">You'll join from the next round 🙂</p>`;
    const d = S.drafts.npat?.round === g.round ? S.drafts.npat.vals : (S.drafts.npat = { round: g.round, vals: g.myAnswers.length ? g.myAnswers : g.categories.map(() => '') }).vals;
    return `${head(g, extra)}<div class="big-letter">${g.letter}</div>
      <div class="npat-form">${g.categories.map((c, i) => `<label>${esc(c)}<input id="np-${g.round}-${i}" data-np="${i}" value="${esc(d[i] || '')}" placeholder="${g.letter}…" autocomplete="off"></label>`).join('')}</div>
      <button class="btn big pink" data-act="np-stop" ${g.stoppedBy ? 'disabled' : ''}>✋ STOP!</button>${scores}`;
  }
  const scored = g.phase !== 'review';
  const rows = g.table.map((row) => `<tr><th>${esc(nameOf(row.pid))}</th>${row.answers.map((a, ci) => `<td><span class="ans ${a.valid ? '' : 'invalid'} ${a.mine ? 'mine-rej' : ''}" ${!scored && row.pid !== S.you ? `data-rej="${row.pid}|${ci}"` : ''} title="${scored ? '' : 'Click to vote this answer invalid'}">${esc(a.text) || '—'}${a.rejects ? ` 👎${a.rejects}` : ''}${a.pts !== null ? `<span class="pts">+${a.pts}</span>` : ''}</span></td>`).join('')}</tr>`).join('');
  const hostBtns = isHost() ? (g.phase === 'review' ? '<button class="btn big" data-act="np-score">🧮 Score this round</button>' : g.phase === 'scored' ? '<button class="btn big" data-act="np-next">▶ Next round</button>' : '<button class="btn big" data-act="end">Back to lobby</button>') : '';
  return `${head(g, extra)}<p><b>Letter ${g.letter}.</b> ${g.phase === 'review' ? 'Click answers you think are wrong (👎). Majority vote strikes them out.' : '10 points for a unique answer, 5 if someone else had it too.'}</p>
    <div class="tbl-wrap card"><table class="npat"><tr><th></th>${g.categories.map((c) => `<th>${esc(c)}</th>`).join('')}</tr>${rows}</table></div>
    ${scores}${hostBtns}`;
}

function renderWhisper(g) {
  const mine = g.current === S.you;
  const prog = `<p class="hint">Whisper ${Math.min(g.step, g.total)} of ${g.total} · ${g.voice ? 'voice clips' : 'typed'}</p>`;
  if (g.phase === 'reveal') {
    return `${head(g, prog)}<div class="chain-list">${g.chain.map((c, i) => `<div class="chain-item"><span class="n">${i + 1}</span><b>${esc(nameOf(c.pid))}</b>
      ${c.clip ? `<audio controls src="${c.clip}"></audio>` : ''}${c.text ? `<span>${i === 0 ? '📜 ' : ''}${esc(c.text)}</span>` : ''}</div>`).join('')}</div>
      ${g.voice ? '<p class="muted">Tip: play them in order, out loud, for maximum chaos.</p>' : ''}${isHost() ? '<p><button class="btn big" data-act="end">Back to lobby</button></p>' : ''}`;
  }
  if (!mine) {
    const who = g.order.map((id, i) => `<span class="pill ${i === g.step - 1 ? 'cur' : ''}">${i + 1}. ${esc(nameOf(id))}</span>`).join(' ');
    return `${head(g, prog)}<div class="turn-banner">🤫 ${esc(nameOf(g.current))} is ${g.phase === 'compose' ? 'thinking of a phrase' : 'listening'}…</div><div class="row">${who}</div>`;
  }
  const rec = S.local.clip ? `<p class="center">✅ Recorded. <audio controls src="${S.local.clip}"></audio> <button class="btn ghost small" data-act="w-rerec">Redo</button></p>`
    : `<button class="btn rec ${S.local.recording ? 'on' : ''}" data-act="w-rec">${S.local.recording ? '⏹' : '🎙️'}</button><p class="center muted">${S.local.recording ? 'Recording… tap to stop (max 10s)' : 'Tap to record'}</p>`;
  if (g.phase === 'compose') {
    return `${head(g, prog)}<div class="turn-banner mine">You start the whisper!</div>
      <div class="row"><input id="w-text" value="${esc(g.suggestion)}" placeholder="Starting phrase"></div>
      ${g.voice ? `<p>Now record yourself saying it. Only the next player will hear it.</p>${rec}` : ''}
      <button class="btn big" data-act="w-compose" style="margin-top:12px">Whisper it ➜</button>`;
  }
  if (g.voice) {
    const inc = g.incoming;
    const listen = inc.clip ? (S.local.played ? '<p class="center muted">You\'ve heard it. No replays! 😈</p>' : '<button class="btn big teal" data-act="w-play">▶ Listen (once!)</button>')
      : `<div class="whisper-msg">${esc(inc.fallbackText)}</div>`;
    return `${head(g, prog)}<div class="turn-banner mine">Someone whispered to you 👂</div>${listen}
      ${S.local.played || !inc.clip ? `<p>Now say what you heard:</p>${rec}<button class="btn big" data-act="w-pass" ${S.local.clip ? '' : 'disabled'}>Pass it on ➜</button>` : ''}`;
  }
  return `${head(g, prog)}<div class="turn-banner mine">Read it fast, then type it from memory!</div>
    <div class="whisper-msg" data-showuntil="${g.incoming.showUntil}">${esc(g.incoming.text)}</div>
    <form class="row" data-form="w-pass"><input id="w-text" placeholder="What did it say?" autocomplete="off"><button class="btn">Pass it on ➜</button></form>`;
}

function renderHeadsUp(g) {
  const teamBox = (t) => `<div class="team ${t} ${g.turnTeam === t && g.phase !== 'over' ? 'active' : ''}"><h3><span>Team ${t}</span><span>${g.score[t]}</span></h3>
    ${g.teams[t].map((id) => `<div>${id === g.guesser && g.turnTeam === t ? '🙆 ' : ''}${esc(nameOf(id))}${id === S.you ? ' (you)' : ''}</div>`).join('')}</div>`;
  const switchBtn = (g.phase === 'ready' || g.phase === 'turnEnd') && S.you !== g.guesser ? '<button class="btn ghost small" data-act="hu-switch">Switch team</button>' : '';
  const amGuesser = S.you === g.guesser; const myTurnTeam = g.myTeam === g.turnTeam;
  let main = '';
  if (g.phase === 'over') main = `<div class="turn-banner mine">${esc(g.notice?.text || 'Game over')}</div>${isHost() ? '<button class="btn big" data-act="end">Back to lobby</button>' : ''}`;
  else if (g.phase === 'ready') main = `<div class="turn-banner ${amGuesser ? 'mine' : ''}">${amGuesser ? 'You\'re guessing! Don\'t peek 🙈' : `${esc(nameOf(g.guesser))} is guessing for Team ${g.turnTeam}`}</div>
      ${amGuesser || isHost() ? '<button class="btn big" data-act="hu-start">▶ Start the clock</button>' : ''}`;
  else if (g.phase === 'turnEnd') main = `<div class="card">${g.results.map((r) => `<div>${r.got ? '✅' : '❌'} ${esc(r.word)}</div>`).join('') || 'No words this turn.'}</div><p class="muted center">Next turn in a few seconds…</p>`;
  else {
    const clues = `<div class="clues">${g.clues.map((c) => `<div class="clue ${c.guess ? 'guess' : ''}"><b>${esc(nameOf(c.pid))}${c.guess ? ' guessed' : ''}:</b> ${esc(c.text)}</div>`).join('')}</div>`;
    if (amGuesser) {
      main = `<div class="word-card hidden-word">❓ ❓ ❓</div>` + (g.voice
        ? `<p class="center">Listen to your team and shout your guess! They'll mark it.</p><div class="row" style="justify-content:center">${g.teams[g.turnTeam].length === 1 ? '<button class="btn green" data-act="hu-correct">✅ Got it</button>' : ''}<button class="btn ghost" data-act="hu-pass">⏭ Pass</button></div>`
        : `<form class="row" data-form="hu-guess"><input id="hu-in" placeholder="Your guess…" autocomplete="off"><button class="btn">Guess</button><button type="button" class="btn ghost" data-act="hu-pass">⏭ Pass</button></form>`) + clues;
    } else {
      main = `<div class="word-card">${esc(g.word)}</div>` + (myTurnTeam
        ? (g.voice ? `<p class="center">Describe it without saying it! Mark when ${esc(nameOf(g.guesser))} gets it.</p><div class="row" style="justify-content:center"><button class="btn green big" style="width:auto" data-act="hu-correct">✅ Correct</button><button class="btn ghost" data-act="hu-pass">⏭ Pass</button></div>`
          : `<form class="row" data-form="hu-clue"><input id="hu-in" placeholder="Type a clue (no saying the word!)" autocomplete="off"><button class="btn">Send clue</button><button type="button" class="btn ghost" data-act="hu-pass">⏭ Pass</button></form>`)
        : '<p class="center muted">The other team is playing. No helping! 🤐</p>') + clues;
    }
  }
  return `${head(g, `<p class="hint">${esc(g.deck)} · turn ${Math.min(g.turnsDone + 1, g.totalTurns)} of ${g.totalTurns}</p>`)}
    <div class="teams">${teamBox('A')}${teamBox('B')}</div>${switchBtn}${main}`;
}

/* ---------- EVENTS ---------- */
let npTimer = null;
function bindGame() {
  const root = $('#game');
  root.onclick = async (e) => {
    const t = e.target.closest('[data-act],[data-select],[data-vote],[data-rej],[data-team]'); if (!t) return;
    if (t.dataset.select) return socket.emit('lobby:select', { game: t.dataset.select, settings: {} });
    if (t.dataset.team) return socket.emit('team:set', { team: t.dataset.team });
    if (t.dataset.vote) return act('vote', { ok: t.dataset.vote === '1' });
    if (t.dataset.rej) { const [pid, ci] = t.dataset.rej.split('|'); return act('reject', { pid, ci: +ci }); }
    const a = t.dataset.act;
    if (a === 'start') return socket.emit('game:start', {}, (r) => r && r.error && toast(r.error));
    if (a === 'end') return socket.emit('game:end');
    if (a === 'chain-submit') return act('submit', { text: $('#chain-in')?.value || '' });
    if (a === 'chain-skip') return act('skip');
    if (a === 'kick-turn') return act('kick-turn');
    if (a === 'np-stop') { await sendNpat(); return act('stop'); }
    if (a === 'np-score') return act('score');
    if (a === 'np-next') return act('next');
    if (a === 'hu-start') return act('start');
    if (a === 'hu-pass') return act('pass');
    if (a === 'hu-correct') return act('correct');
    if (a === 'hu-switch') return act('switch-team');
    if (a === 'w-rec') return S.local.recording ? stopRec() : startRec();
    if (a === 'w-rerec') { S.local.clip = null; return rerender(); }
    if (a === 'w-play') { S.local.played = true; const au = new Audio(S.game.incoming.clip); au.play(); return rerender(); }
    if (a === 'w-compose') { const r = await act('compose', { text: $('#w-text').value, clip: S.local.clip }); if (r && r.ok) S.local = {}; return; }
    if (a === 'w-pass') { const r = await act('pass', { text: '', clip: S.local.clip }); if (r && r.ok) S.local = {}; return; }
  };
  root.onsubmit = async (e) => {
    e.preventDefault();
    const f = e.target.dataset.form;
    if (f === 'chain') { const i = $('#chain-in'); const r = await act('submit', { text: i.value }); if (r && r.ok) i.value = ''; }
    if (f === 'hu-guess') { const i = $('#hu-in'); act('guess', { text: i.value }); i.value = ''; }
    if (f === 'hu-clue') { const i = $('#hu-in'); const r = await act('clue', { text: i.value }); if (r && r.ok) i.value = ''; }
    if (f === 'w-pass') { const r = await act('pass', { text: $('#w-text').value }); if (r && r.ok) S.local = {}; }
  };
  root.oninput = (e) => {
    const t = e.target;
    if (t.dataset.np !== undefined) { S.drafts.npat.vals[+t.dataset.np] = t.value; clearTimeout(npTimer); npTimer = setTimeout(sendNpat, 300); }
  };
  root.onchange = (e) => {
    const t = e.target; if (!t.dataset.set || !isHost()) return;
    const sel = S.room.selected; const settings = { ...(sel.settings || {}), [t.dataset.set]: t.type === 'number' ? +t.value : t.value };
    socket.emit('lobby:select', { game: sel.game, settings });
  };
}
function sendNpat() { clearTimeout(npTimer); return act('answers', { answers: S.drafts.npat?.vals || [] }); }
function rerender() { $('#game')._html = null; render(); }

/* Voice clips for Chinese Whisper */
let recorder = null, recStream = null, recTimeout = null;
async function startRec() {
  try { recStream = await Voice.micStream(); } catch { return toast('Microphone blocked. Allow mic access to record.'); }
  const chunks = [];
  recorder = new MediaRecorder(recStream, { audioBitsPerSecond: 32000 });
  recorder.ondataavailable = (e) => e.data.size && chunks.push(e.data);
  recorder.onstop = () => {
    recStream.getTracks().forEach((t) => t.stop());
    const fr = new FileReader(); fr.onload = () => { S.local.clip = fr.result; S.local.recording = false; rerender(); };
    fr.readAsDataURL(new Blob(chunks, { type: recorder.mimeType || 'audio/webm' }));
  };
  recorder.start(); S.local.recording = true; rerender();
  recTimeout = setTimeout(stopRec, 10000);
}
function stopRec() { clearTimeout(recTimeout); if (recorder && recorder.state !== 'inactive') recorder.stop(); }
