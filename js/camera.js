// 前鏡頭 + 姿勢辨識，並在鏡中影像上畫出翅膀
import { armAngles } from './wings.js';

const AMBER = '#f2a91e';

/** Worker 不能用時的備援：介面和 Worker 一樣，但直接在主執行緒辨識，比較慢 */
function mainThreadPose(receive) {
  let alive = true;
  const post = (data) => alive && receive(data);
  const detect = import('./pose.js').then(({ startPose }) => startPose(post));
  detect.catch((e) => post({ type: 'error', message: String(e) }));
  return {
    postMessage: (data) => detect.then((run) => run(data), () => {}),
    terminate: () => (alive = false),
  };
}

export class WingCamera {
  /** onArms(arms|null, 秒)；onError(錯誤代碼) */
  constructor(video, canvas, { onArms, onError }) {
    Object.assign(this, { video, canvas, onArms, onError });
    this.busy = false;
    this.lastFrame = -1;
    this.running = false;
  }

  async start() {
    if (!navigator.mediaDevices?.getUserMedia) throw new Error('unsupported');
    this.#boot();
    this.stream = await navigator.mediaDevices.getUserMedia({
      audio: false,
      video: { facingMode: 'user', width: { ideal: 640 }, height: { ideal: 480 }, frameRate: { ideal: 30 } },
    });
    this.video.srcObject = this.stream;
    await this.video.play();
    this.running = true;
    this.#loop();
    await this.model;
  }

  #boot() {
    if (this.worker) return;
    this.model = new Promise((ok, fail) => {
      const receive = (data) => {
        if (data.type === 'ready') ok();
        else if (data.type === 'error') die(data.message);
        else this.#result(data);
      };
      let onMain = false;
      const die = (message) => {
        console.warn('pose:', message);
        this.worker?.terminate();
        this.worker = null;
        this.busy = false;
        if (!onMain) {
          onMain = true;
          this.worker = mainThreadPose(receive);
          return;
        }
        fail(new Error('model'));
        if (this.running) this.onError('model');
      };
      this.worker = new Worker(new URL('./pose-worker.js', import.meta.url), { type: 'module' });
      this.worker.onerror = (e) => die(e.message);
      this.worker.onmessage = ({ data }) => receive(data);
    });
    this.model.catch(() => {});
  }

  stop() {
    this.running = false;
    this.stream?.getTracks().forEach((t) => t.stop());
    this.stream = null;
    this.video.srcObject = null;
  }

  #loop() {
    if (!this.running) return;
    requestAnimationFrame(() => this.#loop());
    const v = this.video;
    if (this.busy || !this.worker || v.readyState < 2 || v.currentTime === this.lastFrame) return;
    this.lastFrame = v.currentTime;
    this.busy = true;
    const t = performance.now();
    createImageBitmap(v).then(
      (bitmap) => (this.worker ? this.worker.postMessage({ bitmap, t }, [bitmap]) : bitmap.close()),
      () => (this.busy = false),
    );
  }

  #result({ points, t }) {
    this.busy = false;
    if (!this.running) return;
    const { videoWidth: w, videoHeight: h } = this.video;
    if (!w) return;
    const arms = armAngles(points, w / h);
    this.#draw(arms && points, w, h);
    this.onArms(arms, t / 1000);
  }

  /** 沿著手臂畫一排羽毛 */
  #draw(points, w, h) {
    const cv = this.canvas;
    if (cv.width !== w) cv.width = w;
    if (cv.height !== h) cv.height = h;
    const g = cv.getContext('2d');
    g.clearRect(0, 0, w, h);
    if (!points) return;
    g.strokeStyle = AMBER;
    g.lineCap = g.lineJoin = 'round';
    for (const ids of [[11, 13, 15], [12, 14, 16]]) {
      const p = ids.map((i) => [points[i].x * w, points[i].y * h]);
      const span = Math.hypot(p[2][0] - p[0][0], p[2][1] - p[0][1]);
      g.lineWidth = w / 90;
      g.beginPath();
      p.forEach(([x, y]) => g.lineTo(x, y));
      g.stroke();
      g.lineWidth = w / 170;
      for (let i = 1; i <= 9; i++) {
        const u = (i / 9) * 2;
        const [a, b] = u <= 1 ? [p[0], p[1]] : [p[1], p[2]];
        const k = u <= 1 ? u : u - 1;
        const x = a[0] + (b[0] - a[0]) * k;
        const y = a[1] + (b[1] - a[1]) * k;
        g.beginPath();
        g.moveTo(x, y);
        g.lineTo(x + ((p[2][0] - p[0][0]) * 0.12 * i) / 9, y + span * (0.2 + 0.018 * i));
        g.stroke();
      }
    }
  }
}
