// 風聲與拍翅聲，全部即時合成，不需要音檔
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
    [this.windFilter, this.windGain] = this.#voice(true);
    this.windGain.gain.value = 0;
  }

  #voice(loop) {
    const src = this.ctx.createBufferSource();
    src.buffer = this.noise;
    src.loop = loop;
    const f = this.ctx.createBiquadFilter();
    f.type = 'bandpass';
    f.Q.value = 0.6;
    const g = this.ctx.createGain();
    src.connect(f).connect(g).connect(this.out);
    src.start(0, loop ? 0 : Math.random() * 2);
    if (!loop) src.stop(this.ctx.currentTime + 0.5);
    return [f, g];
  }

  wind(level) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    this.windFilter.frequency.setTargetAtTime(220 + level * 700, t, 0.3);
    this.windGain.gain.setTargetAtTime(0.03 + level * 0.22, t, 0.3);
  }

  flap(strength) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    const [f, g] = this.#voice(false);
    f.frequency.setValueAtTime(520, t);
    f.frequency.exponentialRampToValueAtTime(110, t + 0.32);
    g.gain.setValueAtTime(0.001, t);
    g.gain.exponentialRampToValueAtTime(0.55 * strength, t + 0.07);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.42);
  }

  silence() {
    if (this.ctx) this.windGain.gain.setTargetAtTime(0, this.ctx.currentTime, 0.2);
  }

  toggle() {
    this.muted = !this.muted;
    if (this.out) this.out.gain.value = this.muted ? 0 : 1;
    return this.muted;
  }
}
