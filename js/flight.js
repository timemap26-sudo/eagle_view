// 老鷹的飛行狀態。純邏輯，距離單位公尺、角度單位度。

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const ease = (dt, tau) => 1 - Math.exp(-dt / tau);
const EARTH = 6371000;
const RAD = Math.PI / 180;

export const CLEARANCE = 35; // 最低離地高度，放下手臂也不會撞地
export const CEILING = 40000;
export const TURBO = 10; // Turbo 的速度倍率
const GLIDE = 0.08; // 不拍翅時，滑翔速度占最高速度的比例

/** 飛越高速度越快，否則在高空會覺得地面沒在動 */
const topSpeed = (agl) => clamp(45 + agl * 0.26, 45, 3000);

/** 從一點沿方位角走 d 公尺 */
export function move(lat, lon, heading, d) {
  const la = clamp(lat + (d * Math.cos(heading * RAD)) / EARTH / RAD, -85, 85);
  const lo = lon + (d * Math.sin(heading * RAD)) / (EARTH * Math.cos(la * RAD)) / RAD;
  return { lat: la, lon: ((lo + 540) % 360) - 180 };
}

export class Flight {
  constructor({ lat, lon, alt, heading = 0 }) {
    Object.assign(this, { lat, lon, alt, heading });
    this.power = 0; // 拍翅累積的衝力 0..1
    this.speed = 0;
    this.cruise = null; // 定速的速度（還沒乘上 Turbo）；null = 沒有定速
    this.turbo = false;
    this.vs = 0;
    this.roll = 0;
    this.agl = 0;
  }

  /** 鎖定現在的速度；再按一次解除，從同樣的速度慢慢降回滑翔 */
  toggleCruise() {
    if (this.cruise === null) {
      this.cruise = this.speed / (this.turbo ? TURBO : 1);
      this.power = 0;
    } else {
      this.power = clamp((this.cruise / topSpeed(this.agl) - GLIDE) / (1 - GLIDE), 0, 1);
      this.cruise = null;
    }
  }

  toggleTurbo() {
    this.turbo = !this.turbo;
  }

  /**
   * wings：WingTracker 的輸出
   * ground：腳下的地面高度；ahead：前方幾秒內最高的地面
   */
  update(dt, wings, ground, ahead = ground) {
    dt = clamp(dt, 0, 0.1);
    const agl = Math.max(0, this.alt - ground);

    const top = topSpeed(agl);
    if (wings.flap) this.power += 0.26 * wings.flap * (1 - this.power * 0.5);
    this.power = clamp(this.power * Math.exp(-dt / (wings.present ? 7 : 2)), 0, 1);
    const glide = wings.present ? GLIDE : 0; // 有人就慢慢滑翔，離開畫面就停在空中（定速時也一樣）
    let target = top * (glide + (1 - glide) * this.power);
    if (this.cruise !== null && wings.present) target = Math.max(this.cruise, top * this.power); // 拍翅可以暫時超過
    if (this.turbo) target *= TURBO;
    this.speed += (target - this.speed) * ease(dt, 0.5);

    this.roll += (wings.turn * 48 - this.roll) * ease(dt, 0.35);
    this.heading = (this.heading + (this.roll / 48) * 34 * dt + 360) % 360;

    const rate = clamp(16 + agl * 0.15, 16, 1500);
    this.vs += (wings.lift * rate - this.vs) * ease(dt, 0.45);
    // 前方有山就提早爬升，貼著地形飛過去
    const floor = Math.max(ground, ahead) + CLEARANCE;
    if (this.alt < floor) this.vs = Math.max(this.vs, (floor - this.alt) * 1.4);
    if (agl > CEILING) this.vs = Math.min(this.vs, 0);

    this.alt = Math.max(this.alt + this.vs * dt, ground + 12);
    Object.assign(this, move(this.lat, this.lon, this.heading, this.speed * dt));
    this.agl = this.alt - ground;
  }
}
