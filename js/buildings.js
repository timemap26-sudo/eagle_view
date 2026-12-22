// 飛行時在老鷹附近載入 3D 房子，離開就釋放
import { tileHeights } from './terrain.js';
import { frameOf, GRID } from './building-mesh.js';
import { move } from './flight.js';

const Z = 14; // 有高度資料的唯一層級，台灣一塊約 2.2 公里
const MAX_AGL = 4000; // 再高就看不清楚房子，不下載
const RISE = 0.9; // 房子從地面長出來的秒數

const place = (lat, lon) => {
  const n = 2 ** Z;
  return [((lon + 180) / 360) * n, ((1 - Math.asinh(Math.tan((lat * Math.PI) / 180)) / Math.PI) / 2) * n];
};

export class Buildings {
  constructor(C, scene) {
    Object.assign(this, { C, scene });
    this.tiles = new Map(); // key -> { model, roofs, matrix, age }
    this.waiting = new Map(); // key -> 等 Worker 回覆
    this.limit = 9;
    this.show = false;
  }

  #start() {
    this.worker = new Worker(new URL('./building-worker.js', import.meta.url), { type: 'module' });
    this.worker.onmessage = ({ data }) => {
      this.waiting.get(data.key)?.(data);
      this.waiting.delete(data.key);
    };
    // 沒有房子也能飛，壞了就不再嘗試
    this.worker.onerror = (e) => {
      console.warn('buildings:', e.message);
      this.broken = true;
    };
  }

  hide() {
    this.show = false;
    for (const t of this.tiles.values()) if (t.model) t.model.show = false;
  }

  /** 每一格畫面呼叫一次 */
  update(f, dt) {
    if (!this.show) {
      this.show = true;
      for (const t of this.tiles.values()) if (t.model) t.model.show = true;
    }
    for (const t of this.tiles.values()) if (t.model && t.age < RISE) this.#rise(t, dt);
    this.clock = (this.clock ?? 1) + dt;
    if (this.broken || this.clock < 0.25) return;
    this.clock = 0;

    // 以前方不遠處為中心，挑最近的幾塊
    const c = move(f.lat, f.lon, f.heading, 900);
    const [cx, cy] = place(c.lat, c.lon);
    const n = 2 ** Z;
    const near = [];
    for (let y = Math.floor(cy) - 2; y <= Math.floor(cy) + 2; y++)
      for (let x = Math.floor(cx) - 2; x <= Math.floor(cx) + 2; x++)
        if (y >= 0 && y < n) near.push({ x: (x + n) % n, y, d: Math.hypot(x + 0.5 - cx, y + 0.5 - cy) });
    near.sort((a, b) => a.d - b.d);

    const keep = new Set(near.slice(0, this.limit + 4).map((t) => `${t.x}/${t.y}`));
    for (const [key, t] of this.tiles) if (!keep.has(key)) this.#drop(key, t);

    if (f.agl > MAX_AGL) return;
    const now = performance.now();
    for (const t of near.slice(0, this.limit)) {
      if ([...this.tiles.values()].filter((e) => e.loading).length >= 2) return;
      const old = this.tiles.get(`${t.x}/${t.y}`);
      if (!old || now > old.retry) this.#load(t.x, t.y);
    }
  }

  #drop(key, t) {
    if (t.model) this.scene.primitives.remove(t.model);
    this.tiles.delete(key);
  }

  async #load(x, y) {
    const { C } = this;
    const key = `${x}/${y}`;
    const t = { loading: true, retry: Infinity };
    this.tiles.set(key, t);
    const current = () => this.tiles.get(key) === t;
    try {
      const heights = await tileHeights(Z, x, y);
      if (!current()) return;
      if (!this.worker) this.#start();
      const id = `${key}#${(this.serial = (this.serial ?? 0) + 1)}`;
      const made = await new Promise((ok) => {
        this.waiting.set(id, ok);
        this.worker.postMessage({ key: id, z: Z, x, y, heights });
      });
      if (made.error) throw new Error(made.error);
      if (!made.glb || !current()) return;
      const { lat, lon } = frameOf(Z, x, y);
      t.matrix = C.Transforms.eastNorthUpToFixedFrame(C.Cartesian3.fromDegrees(lon, lat, made.base));
      const model = await C.Model.fromGltfAsync({
        gltf: made.glb,
        basePath: new URL(`buildings/${id.replace('#', '-')}/`, document.baseURI).href, // Cesium 用它區分快取，不會真的去抓
        upAxis: C.Axis.Z,
        forwardAxis: C.Axis.X,
        allowPicking: false,
        shadows: C.ShadowMode.DISABLED,
        show: this.show,
      });
      if (!current()) return model.destroy();
      Object.assign(t, { model, roofs: made.roofs, age: 0 });
      this.#rise(t, 0);
      this.scene.primitives.add(model);
    } catch (e) {
      console.warn('buildings:', key, e);
      t.retry = performance.now() + 8000;
    } finally {
      t.loading = false;
    }
  }

  #rise(t, dt) {
    const { C } = this;
    t.age += dt;
    const k = Math.min(1, t.age / RISE);
    const up = Math.max(0.01, 1 - (1 - k) ** 3);
    t.model.modelMatrix = C.Matrix4.multiplyByScale(t.matrix, new C.Cartesian3(1, 1, up), new C.Matrix4());
  }

  /** 這個位置的屋頂海拔；沒有房子時回傳 0 */
  roof(lat, lon) {
    const [px, py] = place(lat, lon);
    const [x, y] = [Math.floor(px), Math.floor(py)];
    const { roofs } = this.tiles.get(`${x}/${y}`) ?? {};
    return roofs ? roofs[Math.floor((py - y) * GRID) * GRID + Math.floor((px - x) * GRID)] : 0;
  }
}
