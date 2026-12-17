// Chinese Whisper.
// Text: each player sees the previous message briefly, then retypes it from memory.
// Voice: each player hears the previous player's recorded clip once, then records their own version.
const { BaseGame, shuffle, pick } = require('./base');
const { WHISPER_PHRASES } = require('../data/words');

class WhisperGame extends BaseGame {
  constructor(room, settings, onUpdate) {
    super(room, settings, onUpdate);
    this.order = shuffle(this.connectedIds());
    this.idx = 0;
    this.chain = []; // { pid, text?, clip? (base64 dataURL) }
    this.original = null;
    this.suggestion = pick(WHISPER_PHRASES);
    this.phase = 'compose';
    this.voice = this.mode === 'voice';
    this.setTimer(90000, () => this.autoCompose());
  }
  cur() { return this.order[this.idx]; }
  autoCompose() {
    this.original = this.suggestion;
    if (!this.voice) { this.chain.push({ pid: this.cur(), text: this.suggestion }); this.advance(); }
    else { this.chain.push({ pid: this.cur(), text: this.suggestion, clip: null }); this.advance(); }
  }
  advance() {
    this.idx++;
    // skip players who left
    while (this.idx < this.order.length && !this.room.players.get(this.order[this.idx])?.connected) this.idx++;
    if (this.idx >= this.order.length) return this.reveal();
    this.phase = 'pass';
    this.showUntil = Date.now() + (this.voice ? 0 : Math.min(10000, 3000 + this.lastText().length * 120));
    this.say(`${this.name(this.chain[this.chain.length - 1].pid)} is whispering to ${this.name(this.cur())}…`, 'info');
    this.setTimer(this.voice ? 60000 : 50000, () => {
      this.chain.push({ pid: this.cur(), text: '(forgot everything 🤷)', clip: null });
      this.advance();
    });
  }
  lastText() { return this.chain.length ? this.chain[this.chain.length - 1].text || '' : ''; }
  reveal() { this.clearTimer(); this.phase = 'reveal'; this.say('🎉 The big reveal!', 'good'); }
  handle(pid, action, data = {}) {
    if (this.phase === 'reveal' || pid !== this.cur()) return;
    const text = String(data.text || '').trim().slice(0, 200);
    const clip = typeof data.clip === 'string' && data.clip.startsWith('data:audio') && data.clip.length < 3_000_000 ? data.clip : null;
    if (action === 'compose' && this.phase === 'compose') {
      if (!text) return { error: 'Write the starting phrase first.' };
      if (this.voice && !clip) return { error: 'Record yourself saying it.' };
      this.original = text;
      this.chain.push({ pid, text, clip });
      return this.advance();
    }
    if (action === 'pass' && this.phase === 'pass') {
      if (!this.voice && !text) return { error: 'Type what you remember!' };
      if (this.voice && !clip) return { error: 'Record what you heard.' };
      this.chain.push({ pid, text: this.voice ? (text || null) : text, clip });
      return this.advance();
    }
  }
  onPlayerLeave(pid) { if (pid === this.cur() && this.phase !== 'reveal') { this.chain.push({ pid, text: '(left the game)', clip: null }); this.advance(); } }
  view(pid) {
    const v = { ...this.baseView(), type: 'whisper', title: 'Chinese Whisper', phase: this.phase, order: this.order, current: this.cur(), voice: this.voice, step: this.idx + 1, total: this.order.length };
    if (this.phase === 'compose' && pid === this.cur()) v.suggestion = this.suggestion;
    if (this.phase === 'pass' && pid === this.cur()) {
      const last = this.chain[this.chain.length - 1];
      v.incoming = this.voice ? { clip: last.clip, fallbackText: last.clip ? null : last.text } : { text: last.text, showUntil: this.showUntil };
    }
    if (this.phase === 'reveal') v.chain = this.chain.map((c) => ({ pid: c.pid, text: c.text, clip: c.clip }));
    return v;
  }
}
module.exports = { WhisperGame };
