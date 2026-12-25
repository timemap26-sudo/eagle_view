// 把 iPad 當方向盤：由裝置方向感測器算出左右傾斜。bank() 和 Wheel 是純邏輯，可直接用 node 測試。

const RAD = Math.PI / 180;
const FULL = 30; // 轉到幾度算打到底；再大 iPad 的畫面就會自動旋轉
const SETTLED = 10; // 相對新的螢幕方向小於這個角度，才算真的換了拿法

/**
 * 螢幕右側比左側低幾度（正 = 右轉）。beta、gamma 是 deviceorientation 的角度，screen 是畫面旋轉角度。
 * 只看重力方向，所以站著、坐著、躺著拿都一樣，也不受羅盤影響。
 */
export function bank(beta, gamma, screen) {
  // 「上」在裝置座標的方向，再轉成目前畫面的左右方向
  const x = -Math.cos(beta * RAD) * Math.sin(gamma * RAD);
  const y = Math.sin(beta * RAD);
  const right = x * Math.cos(screen * RAD) - y * Math.sin(screen * RAD);
  return -Math.asin(Math.min(1, Math.max(-1, right))) / RAD;
}

export class Wheel {
  base = null;

  /** 回傳 -1..1。轉太多讓畫面跟著旋轉時，仍以原本的拿法為準，才不會突然反向 */
  turn(beta, gamma, screen) {
    if (this.base === null || Math.abs(bank(beta, gamma, screen)) < SETTLED) this.base = screen;
    return Math.min(1, Math.max(-1, bank(beta, gamma, this.base) / FULL));
  }
}

// window.orientation 和感測器用同一個基準；沒有它的瀏覽器才用標準寫法
const screenAngle = () => window.orientation ?? screen.orientation?.angle ?? 0;

export class Tilt {
  x = 0;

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
    const wheel = new Wheel();
    await new Promise((ok, fail) => {
      const timer = setTimeout(() => {
        this.stop();
        fail(new Error('motion-none'));
      }, 2000);
      this.listener = ({ beta, gamma }) => {
        if (beta === null || gamma === null) return; // 沒有感測器的電腦會送出空資料
        clearTimeout(timer);
        this.x = wheel.turn(beta, gamma, screenAngle());
        ok();
      };
      addEventListener('deviceorientation', this.listener);
    });
  }

  stop() {
    if (this.listener) removeEventListener('deviceorientation', this.listener);
    this.listener = null;
    this.x = 0;
  }
}
