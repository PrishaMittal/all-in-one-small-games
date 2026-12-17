// Heads Up (team game, up to 20). Guesser can't see the word; teammates give clues.
// Text: teammates type clues (word is blocked), guesser types guesses (auto-matched).
// Voice: teammates talk; any teammate taps Correct/Pass.
const { BaseGame, shuffle } = require('./base');
const { HEADSUP_DECKS } = require('../data/words');
const { norm } = require('../data/places');

class HeadsUpGame extends BaseGame {
  constructor(room, settings, onUpdate) {
    super(room, settings, onUpdate);
    this.deckName = HEADSUP_DECKS[settings.deck] ? settings.deck : Object.keys(HEADSUP_DECKS)[0];
    this.deck = shuffle(HEADSUP_DECKS[this.deckName]);
    this.seconds = clamp(settings.seconds || 60, 20, 180);
    this.turnsEach = clamp(settings.turnsEach || 1, 1, 5);
    const ids = shuffle(this.connectedIds());
    this.teams = { A: [], B: [] };
    // keep team picks made in lobby if present
    ids.forEach((id) => { const t = this.room.players.get(id).team; if (t === 'A' || t === 'B') this.teams[t].push(id); });
    ids.filter((id) => !this.teams.A.includes(id) && !this.teams.B.includes(id)).forEach((id) => (this.teams.A.length <= this.teams.B.length ? this.teams.A : this.teams.B).push(id));
    if (!this.teams.B.length && this.teams.A.length > 1) this.teams.B.push(this.teams.A.pop());
    if (!this.teams.A.length && this.teams.B.length > 1) this.teams.A.push(this.teams.B.pop());
    this.score = { A: 0, B: 0 };
    this.turnIdx = { A: 0, B: 0 };
    this.turnTeam = 'A';
    this.turnsDone = 0;
    const maxTeam = Math.max(this.teams.A.length, this.teams.B.length);
    this.totalTurns = maxTeam * 2 * this.turnsEach;
    if (!this.teams.B.length) this.totalTurns = this.teams.A.length * this.turnsEach;
    this.clues = [];
    this.results = [];
    this.setupTurn();
  }
  teamOf(pid) { return this.teams.A.includes(pid) ? 'A' : this.teams.B.includes(pid) ? 'B' : null; }
  setupTurn() {
    const t = this.teams[this.turnTeam];
    if (!t.length) { this.turnTeam = this.turnTeam === 'A' ? 'B' : 'A'; }
    const team = this.teams[this.turnTeam];
    if (!team.length) return this.finish();
    this.guesser = team[this.turnIdx[this.turnTeam] % team.length];
    this.phase = 'ready';
    this.word = null;
    this.clues = [];
    this.results = [];
    this.say(`${this.name(this.guesser)} (Team ${this.turnTeam}) is up! Press start when ready.`, 'info');
    this.setTimer(30000, () => this.startPlaying());
  }
  nextWord() { if (!this.deck.length) this.deck = shuffle(HEADSUP_DECKS[this.deckName]); this.word = this.deck.pop(); this.clues = []; }
  startPlaying() { this.phase = 'playing'; this.nextWord(); this.say('Go go go! 🔥', 'good'); this.setTimer(this.seconds * 1000, () => this.endTurn()); }
  endTurn() {
    this.clearTimer();
    if (this.word) this.results.push({ word: this.word, got: false, timeout: true });
    this.word = null;
    this.phase = 'turnEnd';
    const got = this.results.filter((r) => r.got).length;
    this.say(`Time! Team ${this.turnTeam} got ${got} 🎯`, 'good');
    this.turnsDone++;
    this.turnIdx[this.turnTeam]++;
    if (this.turnsDone >= this.totalTurns) return this.finish();
    this.setTimer(8000, () => { this.turnTeam = this.teams.B.length ? (this.turnTeam === 'A' ? 'B' : 'A') : 'A'; this.setupTurn(); });
  }
  finish() {
    this.clearTimer();
    this.phase = 'over';
    const { A, B } = this.score;
    this.say(A === B ? `It's a tie at ${A}!` : `🏆 Team ${A > B ? 'A' : 'B'} wins ${Math.max(A, B)}–${Math.min(A, B)}!`, 'good');
  }
  correct() { this.score[this.turnTeam]++; this.results.push({ word: this.word, got: true }); this.say(`✅ ${this.word}!`, 'good'); this.nextWord(); }
  pass() { this.results.push({ word: this.word, got: false }); this.say(`⏭️ Passed: ${this.word}`, 'warn'); this.nextWord(); }
  leaks(text) {
    const t = norm(text);
    return norm(this.word).length > 0 && (t.includes(norm(this.word)) || this.word.split(/\s+/).some((w) => norm(w).length >= 4 && t.includes(norm(w))));
  }
  handle(pid, action, data = {}) {
    if (this.phase === 'over') return;
    const myTeam = this.teamOf(pid);
    if (action === 'switch-team' && (this.phase === 'ready' || this.phase === 'turnEnd') && pid !== this.guesser) {
      const from = myTeam, to = from === 'A' ? 'B' : 'A';
      if (from) this.teams[from] = this.teams[from].filter((x) => x !== pid);
      this.teams[to].push(pid);
      return;
    }
    if (action === 'start' && this.phase === 'ready' && (pid === this.guesser || pid === this.room.hostId)) return this.startPlaying();
    if (this.phase !== 'playing') return;
    const isClueGiver = myTeam === this.turnTeam && pid !== this.guesser;
    if (action === 'guess' && pid === this.guesser) {
      const g = String(data.text || '').slice(0, 60);
      if (norm(g) && norm(g) === norm(this.word)) return this.correct();
      this.clues.push({ pid, text: g, guess: true });
      return;
    }
    if (action === 'clue' && isClueGiver) {
      const c = String(data.text || '').trim().slice(0, 100);
      if (!c) return;
      if (this.leaks(c)) return { error: "Can't use the word itself in a clue!" };
      this.clues.push({ pid, text: c });
      return;
    }
    if (action === 'correct' && (isClueGiver || (this.mode === 'voice' && pid === this.guesser && !this.teams[this.turnTeam].some((x) => x !== this.guesser)))) return this.correct();
    if (action === 'pass' && (isClueGiver || pid === this.guesser)) return this.pass();
  }
  // used by server to block chat leaks during play
  chatBlocked(text) { return this.phase === 'playing' && this.word && this.leaks(text); }
  onPlayerLeave(pid) {
    for (const k of ['A', 'B']) this.teams[k] = this.teams[k].filter((x) => x !== pid);
    if (pid === this.guesser && (this.phase === 'playing' || this.phase === 'ready')) { this.word = null; this.endTurn(); }
  }
  view(pid) {
    const seeWord = this.phase === 'playing' && pid !== this.guesser;
    return {
      ...this.baseView(), type: 'headsup', title: 'Heads Up', deck: this.deckName, phase: this.phase, teams: this.teams, score: this.score,
      turnTeam: this.turnTeam, guesser: this.guesser, myTeam: this.teamOf(pid), word: seeWord ? this.word : null,
      clues: this.clues.slice(-20), results: this.results, voice: this.mode === 'voice', turnsDone: this.turnsDone, totalTurns: this.totalTurns,
    };
  }
}
function clamp(v, a, b) { v = Number(v) || a; return Math.max(a, Math.min(b, v)); }
module.exports = { HeadsUpGame, HEADSUP_DECKS };
