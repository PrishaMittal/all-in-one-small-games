// Name Place Animal Thing: random letter, everyone fills categories, review + vote, score 10 unique / 5 shared.
const { BaseGame, shuffle } = require('./base');
const { NPAT_LETTERS } = require('../data/words');
const { norm } = require('../data/places');

class NpatGame extends BaseGame {
  constructor(room, settings, onUpdate) {
    super(room, settings, onUpdate);
    const cats = Array.isArray(settings.categories) ? settings.categories : String(settings.categories || '').split(',');
    this.categories = cats.map((c) => String(c).trim().slice(0, 20)).filter(Boolean).slice(0, 8);
    if (!this.categories.length) this.categories = ['Name', 'Place', 'Animal', 'Thing'];
    this.rounds = clamp(settings.rounds || 5, 1, 15);
    this.seconds = clamp(settings.seconds || 60, 15, 300);
    this.letters = shuffle(NPAT_LETTERS);
    this.round = 0;
    this.scores = {};
    this.players = this.connectedIds();
    this.players.forEach((id) => (this.scores[id] = 0));
    this.startRound();
  }
  startRound() {
    this.round++;
    this.letter = this.letters[(this.round - 1) % this.letters.length];
    this.answers = {}; // pid -> [..]
    this.rejects = {}; // `${pid}|${ci}` -> Set(voter)
    this.stoppedBy = null;
    this.roundPoints = null;
    this.phase = 'writing';
    this.say(`Round ${this.round}: letter ${this.letter}!`, 'info');
    this.setTimer(this.seconds * 1000, () => this.startReview());
  }
  startReview() {
    this.phase = 'review';
    this.say('Time! Tap any answer you think is wrong. Host scores when ready.', 'info');
    this.setTimer(60000, () => this.score());
  }
  valid(pid, ci) {
    const a = norm((this.answers[pid] || [])[ci] || '');
    if (!a || a[0] !== this.letter.toLowerCase()) return false;
    const rej = this.rejects[`${pid}|${ci}`];
    const voters = this.players.filter((id) => id !== pid && this.room.players.get(id)?.connected).length;
    if (rej && rej.size > 0 && rej.size >= Math.ceil(voters / 2)) return false;
    return true;
  }
  score() {
    this.clearTimer();
    const pts = {};
    this.players.forEach((id) => (pts[id] = []));
    this.categories.forEach((_, ci) => {
      const counts = {};
      this.players.forEach((id) => { if (this.valid(id, ci)) { const a = norm(this.answers[id][ci]); counts[a] = (counts[a] || 0) + 1; } });
      this.players.forEach((id) => {
        let p = 0;
        if (this.valid(id, ci)) p = counts[norm(this.answers[id][ci])] > 1 ? 5 : 10;
        pts[id][ci] = p;
        this.scores[id] = (this.scores[id] || 0) + p;
      });
    });
    this.roundPoints = pts;
    this.phase = this.round >= this.rounds ? 'over' : 'scored';
    if (this.phase === 'over') {
      const best = Math.max(...this.players.map((id) => this.scores[id]));
      const w = this.players.filter((id) => this.scores[id] === best).map((id) => this.name(id));
      this.say(`🏆 ${w.join(' & ')} win${w.length > 1 ? '' : 's'} with ${best} points!`, 'good');
    } else this.say(`Round ${this.round} scored.`, 'good');
  }
  handle(pid, action, data = {}) {
    if (!this.players.includes(pid)) { if (action === 'join-late' && this.phase !== 'over') { this.players.push(pid); this.scores[pid] = 0; } return; }
    if (action === 'answers' && this.phase === 'writing') {
      this.answers[pid] = this.categories.map((_, i) => String((data.answers || [])[i] || '').slice(0, 40));
      return { silent: true };
    }
    if (action === 'stop' && this.phase === 'writing' && !this.stoppedBy) {
      const a = this.answers[pid] || [];
      if (this.categories.some((_, i) => !String(a[i] || '').trim())) return { error: 'Fill every box before calling STOP!' };
      this.stoppedBy = pid;
      this.say(`✋ ${this.name(pid)} called STOP! 5 seconds left…`, 'warn');
      const left = this.deadline - Date.now();
      if (left > 5000) this.setTimer(5000, () => this.startReview());
      return;
    }
    if (action === 'reject' && this.phase === 'review') {
      const key = `${data.pid}|${Number(data.ci)}`;
      if (data.pid === pid) return;
      const s = this.rejects[key] || (this.rejects[key] = new Set());
      s.has(pid) ? s.delete(pid) : s.add(pid);
      return;
    }
    if (action === 'score' && this.phase === 'review' && pid === this.room.hostId) return this.score();
    if (action === 'next' && this.phase === 'scored' && pid === this.room.hostId) return this.startRound();
  }
  view(pid) {
    const showAll = this.phase !== 'writing';
    const table = showAll ? this.players.map((id) => ({
      pid: id,
      answers: this.categories.map((_, ci) => ({
        text: (this.answers[id] || [])[ci] || '',
        rejects: (this.rejects[`${id}|${ci}`] || new Set()).size,
        mine: (this.rejects[`${id}|${ci}`] || new Set()).has(pid),
        valid: this.valid(id, ci),
        pts: this.roundPoints ? this.roundPoints[id][ci] : null,
      })),
    })) : null;
    return {
      ...this.baseView(), type: 'npat', title: 'Name Place Animal Thing', phase: this.phase, round: this.round, rounds: this.rounds,
      letter: this.letter, categories: this.categories, myAnswers: this.answers[pid] || [], stoppedBy: this.stoppedBy,
      scores: this.scores, table, playing: this.players.includes(pid),
    };
  }
}
function clamp(v, a, b) { v = Number(v) || a; return Math.max(a, Math.min(b, v)); }
module.exports = { NpatGame };
