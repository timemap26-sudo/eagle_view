// 把「兩隻手臂的角度」變成「老鷹的動作」。純邏輯，沒有 DOM，可直接用 node 測試。
// 角度單位：度。0 = 手臂水平，正 = 往上舉，負 = 往下放。

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const ease = (dt, tau) => 1 - Math.exp(-dt / tau);

/** 扣掉死區後，把角度換成 -1..1 */
function axis(deg, dead, full) {
  const m = Math.abs(deg);
  return m <= dead ? 0 : Math.sign(deg) * clamp((m - dead) / (full - dead), 0, 1);
}

// MediaPipe Pose 的關節編號，left/right 是以「本人」的左右為準
const ARMS = { left: [11, 13, 15], right: [12, 14, 16] };

/** 由姿勢關節算出左右手臂角度；看不清楚肩膀或手臂時回傳 null */
export function armAngles(points, aspect) {
  if (!points) return null;
  const out = {};
  for (const [side, [s, e, w]] of Object.entries(ARMS)) {
    const seen = (i) => points[i].visibility ?? 1;
    if (seen(s) < 0.5) return null;
    // 手腕出鏡時退而求其次用手肘
    const tip = seen(w) >= 0.35 ? w : seen(e) >= 0.35 ? e : -1;
    if (tip < 0) return null;
    const dx = Math.abs(points[tip].x - points[s].x) * aspect;
    const dy = points[s].y - points[tip].y; // 影像 y 軸向下
    if (Math.hypot(dx, dy) < 0.02) return null;
    out[side] = (Math.atan2(dy, dx) * 180) / Math.PI;
  }
  return out;
}

const REVERSAL = 10; // 反向超過這個角度才算換方向，濾掉手抖
const STROKE = 28; // 往下拍超過這個角度算一次拍翅
const STROKE_TIME = 0.7; // 而且要在這個時間內完成；慢慢放下手是「下降」不是「拍翅」
const LOST_AFTER = 0.6; // 短暫漏偵測不算離開

export class WingTracker {
  constructor() {
    this.neutral = 0;
    this.reset();
  }

  reset() {
    this.t = null;
    this.lastSeen = -Infinity;
    this.left = this.right = 8;
    this.fast = this.slow = this.diff = 0;
    this.dir = 'up';
    this.hi = this.lo = 0;
    this.hiT = 0;
    this.fired = false;
    this.flaps = [];
  }

  /** 以使用者自然平舉的角度當作水平，抵銷 iPad 擺放高低造成的偏差 */
  calibrate(arms) {
    this.neutral = clamp((arms.left + arms.right) / 2, -12, 12);
  }

  update(arms, t) {
    const dt = this.t === null ? 1 / 30 : clamp(t - this.t, 0.001, 0.2);
    this.t = t;
    let flap = 0;

    if (arms) {
      const l = arms.left - this.neutral;
      const r = arms.right - this.neutral;
      const mean = (l + r) / 2;
      if (t - this.lastSeen > LOST_AFTER) {
        // 剛出現：從目前姿勢開始，避免把「進入畫面」誤判成拍翅
        this.fast = this.slow = this.hi = this.lo = mean;
        this.diff = (l - r) / 2;
        this.hiT = t;
        this.dir = 'up';
        this.fired = false;
      }
      this.lastSeen = t;
      this.left += (l - this.left) * ease(dt, 0.05);
      this.right += (r - this.right) * ease(dt, 0.05);
      this.fast += (mean - this.fast) * ease(dt, 0.22);
      this.slow += (mean - this.slow) * ease(dt, 0.9);
      this.diff += ((l - r) / 2 - this.diff) * ease(dt, 0.16);
      flap = this.#stroke(mean, t);
    }

    const present = t - this.lastSeen <= LOST_AFTER;
    this.flaps = this.flaps.filter((f) => t - f < 2.6);
    const since = this.flaps.length ? t - this.flaps.at(-1) : Infinity;
    const flapping = since < 0.35 || (since < 1.2 && this.flaps.length >= 2);

    // 拍翅時手臂本來就上上下下，改看較長時間的平均，才不會跟著忽高忽低
    const lift = flapping ? axis(this.slow, 26, 60) : axis(this.fast, 14, 52);
    return {
      present,
      left: this.left,
      right: this.right,
      flap,
      flapping: present && flapping,
      lift: present ? lift : 0,
      turn: present ? axis(this.diff, 7, 38) : 0,
    };
  }

  /** 偵測一次往下拍，回傳力道 0（沒有）或 0.4..1 */
  #stroke(e, t) {
    if (this.dir === 'up') {
      this.hi = Math.max(this.hi, e);
      if (e >= this.hi - 4) this.hiT = t;
      if (e < this.hi - REVERSAL) {
        this.dir = 'down';
        this.lo = e;
        this.fired = false;
      }
    }
    if (this.dir === 'down') {
      this.lo = Math.min(this.lo, e);
      const took = Math.max(t - this.hiT, 0.03);
      if (!this.fired && this.hi - e >= STROKE && took <= STROKE_TIME) {
        this.fired = true;
        this.flaps.push(t);
        return clamp((this.hi - e) / took / 260, 0.4, 1);
      }
      if (e > this.lo + REVERSAL) {
        this.dir = 'up';
        this.hi = e;
        this.hiT = t;
      }
    }
    return 0;
  }
}
