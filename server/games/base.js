// Shared plumbing for all games: timers, notices, player helpers.
class BaseGame {
  constructor(room, settings, onUpdate) {
    this.room = room;
    this.settings = settings || {};
    this.onUpdate = onUpdate; // call to broadcast fresh state
    this.timer = null;
    this.deadline = null; // epoch ms, sent to clients for countdowns
    this.notice = null; // { text, kind, at }
    this.ended = false;
  }
  get mode() { return this.room.mode; }
  name(pid) { const p = this.room.players.get(pid); return p ? p.name : 'Someone'; }
  connectedIds() { return [...this.room.players.values()].filter((p) => p.connected).map((p) => p.id); }
  setTimer(ms, fn) {
    this.clearTimer();
    this.deadline = Date.now() + ms;
    this.timer = setTimeout(() => { this.timer = null; this.deadline = null; if (!this.ended) { fn(); this.update(); } }, ms);
  }
  clearTimer() { if (this.timer) clearTimeout(this.timer); this.timer = null; this.deadline = null; }
  say(text, kind = 'info') { this.notice = { text, kind, at: Date.now() }; }
  update() { this.onUpdate(); }
  destroy() { this.ended = true; this.clearTimer(); }
  // override
  handle() {}
  view() { return {}; }
  onPlayerLeave() {}
  baseView() { return { deadline: this.deadline, notice: this.notice }; }
}
const shuffle = (a) => { a = [...a]; for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
const pick = (a) => a[Math.floor(Math.random() * a.length)];
module.exports = { BaseGame, shuffle, pick };
