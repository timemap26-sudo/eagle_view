// 拍翅聲，即時合成，不需要音檔
export class Sound {
  muted = false;

  /** 必須在使用者點擊時呼叫，iPad 才允許播放 */
  unlock() {
    const AC = window.AudioContext ?? window.webkitAudioContext;
    if (!AC) return;
    if (this.ctx) return void this.ctx.resume();
    const ctx = (this.ctx = new AC());
    const buf = ctx.createBuffer(1, ctx.sampleRate * 3, ctx.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    this.noise = buf;
    this.out = ctx.createGain();
    this.out.gain.value = this.muted ? 0 : 1;
    this.out.connect(ctx.destination);
  }

  flap(strength) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noise;
    // 只留低頻，聽起來是悶悶的「呼」，不會有沙沙聲
    const f = this.ctx.createBiquadFilter();
    f.type = 'lowpass';
    f.frequency.setValueAtTime(260, t);
    f.frequency.exponentialRampToValueAtTime(80, t + 0.32);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.001, t);
    g.gain.exponentialRampToValueAtTime(0.5 * strength, t + 0.08);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.42);
    src.connect(f).connect(g).connect(this.out);
    src.start(0, Math.random() * 2);
    src.stop(t + 0.5);
  }

  toggle() {
    this.muted = !this.muted;
    if (this.out) this.out.gain.value = this.muted ? 0 : 1;
    return this.muted;
  }
}
