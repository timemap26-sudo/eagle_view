// 觸控／鍵盤備援：產生一對「虛擬手臂」，走和鏡頭完全相同的判斷流程
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const BEAT = 0.55;

export class TouchWings {
  constructor(stick, knob, flapButton) {
    this.x = this.y = 0;
    this.keys = new Set();
    this.beat = 0; // 剩餘的拍翅時間
    this.now = 0;

    const drag = (e) => {
      const r = stick.getBoundingClientRect();
      const m = r.width / 2;
      const dx = (e.clientX - r.left - m) / m;
      const dy = (e.clientY - r.top - m) / m;
      const len = Math.max(1, Math.hypot(dx, dy));
      this.#stick(knob, dx / len, dy / len);
    };
    stick.addEventListener('pointerdown', (e) => {
      stick.setPointerCapture(e.pointerId);
      drag(e);
    });
    stick.addEventListener('pointermove', (e) => stick.hasPointerCapture(e.pointerId) && drag(e));
    for (const ev of ['pointerup', 'pointercancel']) stick.addEventListener(ev, () => this.#stick(knob, 0, 0));
    flapButton.addEventListener('pointerdown', () => (this.held = true));
    for (const ev of ['pointerup', 'pointercancel', 'pointerleave']) flapButton.addEventListener(ev, () => (this.held = false));
    flapButton.addEventListener('pointerdown', () => (this.beat ||= BEAT));

    const nav = ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'];
    addEventListener('keydown', (e) => {
      if (!this.active || !nav.includes(e.code)) return;
      e.preventDefault();
      this.keys.add(e.code);
    });
    addEventListener('keyup', (e) => this.keys.delete(e.code));
    addEventListener('blur', () => this.keys.clear());
  }

  #stick(knob, x, y) {
    this.x = x;
    this.y = y;
    knob.style.transform = `translate(${x * 46}px, ${y * 46}px)`;
  }

  arms(dt) {
    const k = this.keys;
    const x = clamp(this.x + k.has('ArrowRight') - k.has('ArrowLeft'), -1, 1);
    const up = clamp(-this.y + k.has('ArrowUp') - k.has('ArrowDown'), -1, 1);
    if (!this.beat && (this.held || k.has('Space'))) this.beat = BEAT;
    let wave = 0;
    if (this.beat) {
      this.beat = Math.max(0, this.beat - dt);
      wave = 40 * Math.sin((1 - this.beat / BEAT) * Math.PI * 2);
    }
    const base = up * 55 + wave;
    return { left: base + x * 40, right: base - x * 40 };
  }
}
