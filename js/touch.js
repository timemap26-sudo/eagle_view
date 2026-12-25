// 觸控、按鍵、轉動 iPad、鍵盤：產生一對「虛擬手臂」，走和鏡頭完全相同的判斷流程
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const BEAT = 0.55;
const KEYS = {
  ArrowUp: 'up', KeyW: 'up',
  ArrowDown: 'down', KeyS: 'down',
  ArrowLeft: 'left', KeyA: 'left',
  ArrowRight: 'right', KeyD: 'right',
  Space: 'flap',
};

export class TouchWings {
  /** buttons：{ flap, up, down } 三個螢幕按鍵；tilt：提供 x（-1..1）的方向盤 */
  constructor(stick, knob, buttons, tilt) {
    this.x = this.y = 0;
    this.knob = knob;
    this.tilt = tilt;
    this.keys = new Set(); // 按住的實體按鍵
    this.held = new Set(); // 按住的螢幕按鍵
    this.beat = 0; // 剩餘的拍翅時間

    const drag = (e) => {
      const r = stick.getBoundingClientRect();
      const m = r.width / 2;
      const dx = (e.clientX - r.left - m) / m;
      const dy = (e.clientY - r.top - m) / m;
      const len = Math.max(1, Math.hypot(dx, dy));
      this.#stick(dx / len, dy / len);
    };
    stick.addEventListener('pointerdown', (e) => {
      stick.setPointerCapture(e.pointerId);
      drag(e);
    });
    stick.addEventListener('pointermove', (e) => stick.hasPointerCapture(e.pointerId) && drag(e));
    for (const ev of ['pointerup', 'pointercancel']) stick.addEventListener(ev, () => this.#stick(0, 0));

    for (const [name, button] of Object.entries(buttons)) {
      button.addEventListener('pointerdown', () => {
        this.held.add(name);
        if (name === 'flap') this.beat ||= BEAT; // 輕點一下也要拍完一次
      });
      for (const ev of ['pointerup', 'pointercancel', 'pointerleave']) button.addEventListener(ev, () => this.held.delete(name));
    }

    addEventListener('keydown', (e) => {
      // 和 ⌘ 一起按的鍵不會有 keyup，會卡住
      if (!this.active || !KEYS[e.code] || e.metaKey || e.ctrlKey || e.altKey) return;
      e.preventDefault();
      this.keys.add(e.code);
    });
    addEventListener('keyup', (e) => {
      if (e.key === 'Meta') this.keys.clear();
      if (this.keys.delete(e.code)) e.preventDefault(); // 空白鍵不要順便按到剛點過的按鈕
    });
    addEventListener('blur', () => this.reset());
  }

  reset() {
    this.keys.clear();
    this.held.clear();
    this.beat = 0;
    this.#stick(0, 0);
  }

  #stick(x, y) {
    this.x = x;
    this.y = y;
    this.knob.style.transform = `translate(${x * 46}px, ${y * 46}px)`;
  }

  arms(dt) {
    const on = new Set([...this.held, ...[...this.keys].map((code) => KEYS[code])]);
    const x = clamp(this.x + this.tilt.x + on.has('right') - on.has('left'), -1, 1);
    const up = clamp(-this.y + on.has('up') - on.has('down'), -1, 1);
    if (!this.beat && on.has('flap')) this.beat = BEAT;
    let wave = 0;
    if (this.beat) {
      this.beat = Math.max(0, this.beat - dt);
      wave = 40 * Math.sin((1 - this.beat / BEAT) * Math.PI * 2);
    }
    const base = up * 55 + wave;
    return { left: base + x * 40, right: base - x * 40 };
  }
}
