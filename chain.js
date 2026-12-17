// Turn-based chain games: Atlas, Word Chain, RTS, Antakshari.
// Text mode: player types, rules auto-checked, then others get a short window to reject.
// Voice mode: player says it aloud (optionally types it), others vote.
const { BaseGame, shuffle, pick } = require('./base');
const { PLACES, norm } = require('../data/places');
const { RTS_STARTERS } = require('../data/words');

const VARIANTS = {
  atlas: { title: 'Atlas', lastLetter: true, hint: 'Name a place starting with the last letter of the previous place.' },
  chain: { title: 'Word Chain', lastLetter: true, hint: 'Say any word starting with the last letter of the previous word.' },
  rts: { title: 'RTS', lastLetter: false, hint: 'Say a word related to the previous word. It must NOT start with R, T or S!' },
  antakshari: { title: 'Antakshari', lastLetter: true, hint: 'Sing a song starting with the last letter of the previous song. Type its first line or title.' },
};

class ChainGame extends BaseGame {
  constructor(room, settings, onUpdate) {
    super(room, settings, onUpdate);
    this.variant = VARIANTS[settings.variant] ? settings.variant : 'chain';
    this.cfg = VARIANTS[this.variant];
    this.turnSeconds = clamp(settings.turnSeconds || (this.variant === 'antakshari' ? 30 : 20), 5, 120);
    this.reviewSeconds = this.mode === 'voice' ? 10 : 6;
    this.maxLives = clamp(settings.lives || 3, 1, 5);
    this.order = shuffle(this.connectedIds());
    this.lives = Object.fromEntries(this.order.map((id) => [id, this.maxLives]));
    this.turn = 0;
    this.history = []; // { pid, text, ok, spoken }
    this.used = new Set();
    this.required = null; // letter
    this.prevWord = null;
    this.phase = 'turn';
    this.pending = null; // { pid, text, votes: {pid: true/false} }
    this.winner = null;
    if (this.variant === 'rts') {
      this.prevWord = pick(RTS_STARTERS);
      this.history.push({ pid: null, text: this.prevWord, ok: true, starter: true });
      this.used.add(norm(this.prevWord));
    }
    if (this.variant === 'antakshari') this.required = pick('abdghjkmnpstyz'.split('')); // random opening letter
    this.startTurn();
  }
  alive() { return this.order.filter((id) => this.lives[id] > 0 && this.room.players.get(id)); }
  current() { return this.order[this.turn]; }
  startTurn() {
    const alive = this.alive();
    if ((this.order.length > 1 && alive.length <= 1) || alive.length === 0) return this.finish();
    // advance to next alive player
    let guard = 0;
    while (!(this.lives[this.current()] > 0 && this.room.players.get(this.current())) && guard++ < 50) this.turn = (this.turn + 1) % this.order.length;
    this.phase = 'turn';
    this.pending = null;
    this.setTimer(this.turnSeconds * 1000, () => this.fail(this.current(), 'ran out of time ⏰'));
  }
  nextTurn() { this.turn = (this.turn + 1) % this.order.length; this.startTurn(); }
  fail(pid, why) {
    this.lives[pid] = Math.max(0, (this.lives[pid] || 0) - 1);
    this.history.push({ pid, text: why, ok: false });
    this.say(`${this.name(pid)} ${why}${this.lives[pid] === 0 ? ' — OUT!' : ` (${this.lives[pid]} ♥ left)`}`, 'bad');
    this.nextTurn();
  }
  finish() {
    this.clearTimer();
    this.phase = 'over';
    const alive = this.alive();
    this.winner = alive.length === 1 && this.order.length > 1 ? alive[0] : null;
    this.say(this.winner ? `🏆 ${this.name(this.winner)} wins!` : 'Game over!', 'good');
  }
  ruleCheck(text) {
    const n = norm(text);
    if (!n) return 'Type a word using letters.';
    if (this.used.has(n)) return 'Already used! Try another.';
    if (this.required && n[0] !== this.required) return `It must start with "${this.required.toUpperCase()}".`;
    if (this.variant === 'rts' && /^[rts]/.test(n)) return 'No words starting with R, T or S!';
    if (this.variant === 'chain' && text.trim().split(/\s+/).length > 2) return 'One word please.';
    return null;
  }
  handle(pid, action, data = {}) {
    if (this.phase === 'over') return;
    if (action === 'submit' && this.phase === 'turn' && pid === this.current()) {
      const text = String(data.text || '').trim().slice(0, 80);
      const spoken = this.mode === 'voice';
      if (!spoken || text) {
        const err = this.ruleCheck(text);
        if (err) return { error: err };
      }
      const auto = this.variant === 'atlas' && PLACES.has(norm(text));
      if (auto) return this.accept(pid, text, false);
      this.phase = 'review';
      this.pending = { pid, text, spoken, votes: {} };
      this.setTimer(this.reviewSeconds * 1000, () => this.resolve());
      return;
    }
    if (action === 'vote' && this.phase === 'review' && this.pending && pid !== this.pending.pid) {
      this.pending.votes[pid] = !!data.ok;
      const voters = this.alive().filter((id) => id !== this.pending.pid && this.room.players.get(id)?.connected);
      const others = this.connectedIds().filter((id) => id !== this.pending.pid);
      if (others.every((id) => id in this.pending.votes) || voters.every((id) => id in this.pending.votes)) this.resolve();
      return;
    }
    if (action === 'skip' && this.phase === 'turn' && pid === this.current()) return this.fail(pid, 'passed');
    if (action === 'kick-turn' && pid === this.room.hostId && this.phase === 'turn') return this.fail(this.current(), 'was skipped by host');
  }
  resolve() {
    const p = this.pending; if (!p) return;
    const v = Object.values(p.votes);
    const no = v.filter((x) => !x).length, yes = v.length - no;
    if (no > yes) return this.fail(p.pid, `"${p.text || '🎤'}" was rejected 👎`);
    this.accept(p.pid, p.text, p.spoken);
  }
  accept(pid, text, spoken) {
    this.history.push({ pid, text: text || '(said aloud 🎤)', ok: true, spoken });
    if (text) {
      const n = norm(text);
      this.used.add(n);
      this.prevWord = text;
      if (this.cfg.lastLetter) this.required = n[n.length - 1];
    } else if (this.cfg.lastLetter) this.required = null; // unknown when spoken without typing
    this.say(`✅ ${this.name(pid)}: ${text || 'said it aloud'}`, 'good');
    this.nextTurn();
  }
  onPlayerLeave(pid) {
    if (this.phase === 'over') return;
    if (this.pending && this.pending.pid === pid) { this.pending = null; }
    if (pid === this.current() && this.phase !== 'over') { this.lives[pid] = 0; this.nextTurn(); }
    else if (this.alive().length <= 1 && this.order.length > 1) this.finish();
  }
  view(pid) {
    return {
      ...this.baseView(), type: 'chain', variant: this.variant, title: this.cfg.title, hint: this.cfg.hint,
      phase: this.phase, current: this.current(), order: this.order, lives: this.lives, maxLives: this.maxLives,
      required: this.required, prevWord: this.prevWord, history: this.history.slice(-30), winner: this.winner,
      pending: this.pending && { pid: this.pending.pid, text: this.pending.text, spoken: this.pending.spoken, myVote: this.pending.votes[pid], votes: Object.keys(this.pending.votes).length },
      voice: this.mode === 'voice',
    };
  }
}
function clamp(v, a, b) { v = Number(v) || a; return Math.max(a, Math.min(b, v)); }
module.exports = { ChainGame, VARIANTS };
