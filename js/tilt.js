// 把 iPad 當方向盤：由裝置方向感測器算出左右傾斜。Wheel 是純邏輯，可直接用 node 測試。

const RAD = Math.PI / 180;
const FULL = 30; // 比校準時多轉幾度算打到底；再大 iPad 的畫面就會自動旋轉
const FLAT = 0.25; // 幾乎平放（立起不到 15 度）時，分不出哪一邊是上面
const STILL = 6; // 晃動小於這個角度算拿穩
const HOLD = 1; // 拿穩多久就校準（秒）

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

/** 「上」在裝置座標中的方向。只看重力，不受羅盤影響 */
const upward = (beta, gamma) => [
  -Math.cos(beta * RAD) * Math.sin(gamma * RAD),
  Math.sin(beta * RAD),
  Math.cos(beta * RAD) * Math.cos(gamma * RAD),
];

/**
 * 以校準當下的拿法當作「直飛」，之後右側壓低就是右轉。
 * 各瀏覽器回報的螢幕旋轉角度基準不一，所以 screen 只用來判斷「有沒有變」，不拿來算角度。
 */
export class Wheel {
  up = null;
  right = null; // 使用者右手邊在裝置座標中的方向；null = 還沒校準
  offset = 0;
  still = 0;

  get flat() {
    return !this.up || Math.hypot(this.up[0], this.up[1]) < FLAT;
  }

  update(beta, gamma, screen, dt) {
    const now = upward(beta, gamma);
    const k = this.up ? 1 - Math.exp(-dt / 0.08) : 1;
    this.up = now.map((v, i) => (this.up ? this.up[i] + (v - this.up[i]) * k : v));
    this.screen = screen;

    if (!this.anchor || dot(now, this.anchor) < Math.cos(STILL * RAD) || this.flat) {
      this.anchor = now;
      this.still = 0;
    } else this.still += dt;

    if (this.right && screen !== this.centeredScreen) this.#regrip();
  }

  /** 把目前的拿法當作直飛 */
  center() {
    if (!this.up) return;
    if (!this.flat) {
      const [x, y] = this.up;
      const m = Math.hypot(x, y);
      this.right = [y / m, -x / m, 0];
      this.offset = 0;
    } else if (this.right) this.offset = this.#bank();
    this.centeredScreen = this.screen;
  }

  /** 飛行中真的從橫拿換成直拿才重新校準；只是轉太多讓畫面跟著旋轉的話，維持原本的方向，才不會突然反向 */
  #regrip() {
    if (this.flat || this.still < 0.5) return;
    const [x, y] = this.up;
    const turned = Math.atan2(-(x * this.right[0] + y * this.right[1]), -x * this.right[1] + y * this.right[0]) / RAD;
    if (Math.abs(Math.abs(turned) - 90) < 10 || Math.abs(turned) > 170) this.center();
    else if (Math.abs(turned) < 10) this.centeredScreen = this.screen;
  }

  #bank() {
    return -Math.asin(clamp(dot(this.up, this.right), -1, 1)) / RAD;
  }

  /** -1（左轉到底）..1（右轉到底） */
  get turn() {
    return this.right ? clamp((this.#bank() - this.offset) / FULL, -1, 1) : 0;
  }
}

const screenAngle = () => screen.orientation?.angle ?? window.orientation ?? 0;

export class Tilt {
  wheel = new Wheel();

  get x() {
    return this.wheel.turn;
  }

  /** 必須在使用者點擊時呼叫，iPad 才會詢問權限。收到第一筆資料才算成功 */
  async start() {
    this.stop();
    const Sensor = window.DeviceOrientationEvent;
    if (!Sensor) throw new Error('motion-none');
    if (Sensor.requestPermission) {
      const answer = await Sensor.requestPermission().catch(() => 'denied');
      if (answer !== 'granted') throw new Error('motion-denied');
    }
    this.stop(); // 等待授權時可能又按了一次
    await new Promise((ok, fail) => {
      const timer = setTimeout(() => {
        this.stop();
        fail(new Error('motion-none'));
      }, 2000);
      let last = null;
      this.listener = ({ beta, gamma }) => {
        if (beta === null || gamma === null) return; // 沒有感測器的電腦會送出空資料
        clearTimeout(timer);
        const now = performance.now() / 1000;
        this.wheel.update(beta, gamma, screenAngle(), last === null ? 0 : Math.min(0.2, now - last));
        last = now;
        this.onUpdate?.(this.wheel);
        ok();
      };
      addEventListener('deviceorientation', this.listener);
    });
  }

  /** 等使用者拿穩，把那個角度當作直飛。onWait(是否太平, 進度 0..1) */
  calibrate(onWait) {
    return new Promise((ok) => {
      this.wheel.still = 0;
      this.onUpdate = (wheel) => {
        onWait(wheel.flat, Math.min(1, wheel.still / HOLD));
        if (wheel.still < HOLD) return;
        this.onUpdate = null;
        wheel.center();
        ok();
      };
    });
  }

  stop() {
    if (this.listener) removeEventListener('deviceorientation', this.listener);
    this.listener = this.onUpdate = null;
    this.wheel = new Wheel();
  }
}
