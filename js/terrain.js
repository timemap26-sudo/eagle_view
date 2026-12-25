// 真實高程：AWS Open Data 的 Terrarium 圖磚（每個像素是一個高度值）
import { findPlain, PAD } from './plain.js';

const TILE = 256;
const MAX_Z = 15;
const GRID = 65;
const GROUND_Z = 12; // 飛行時查地面高度用的層級，約 35 公尺一格
const PLAIN_Z = 10; // 判斷平地用的層級，約 140 公尺一格；更粗的層級看不出大樓，不用整平
const url = (z, x, y) => `https://s3.amazonaws.com/elevation-tiles-prod/terrarium/${z}/${x}/${y}.png`;

const cache = new Map(); // key -> { promise, data }，依使用順序淘汰
const CACHE_MAX = 90;

async function decode(z, x, y) {
  const res = await fetch(url(z, x, y));
  if (!res.ok) throw new Error(`terrain ${res.status}`);
  const bmp = await createImageBitmap(await res.blob());
  const cv = document.createElement('canvas');
  cv.width = cv.height = TILE;
  const ctx = cv.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(bmp, 0, 0);
  bmp.close();
  const px = ctx.getImageData(0, 0, TILE, TILE).data;
  const h = new Float32Array(TILE * TILE);
  for (let i = 0; i < h.length; i++) {
    // 海底地形會讓海面凹下去，所以低於海平面一律當作 0
    h[i] = Math.max(0, px[i * 4] * 256 + px[i * 4 + 1] + px[i * 4 + 2] / 256 - 32768);
  }
  return h;
}

function tile(z, x, y) {
  const key = `${z}/${x}/${y}`;
  let e = cache.get(key);
  if (e) {
    cache.delete(key);
  } else {
    e = { data: null };
    e.promise = decode(z, x, y).then((d) => (e.data = d));
    e.promise.catch(() => cache.delete(key)); // 失敗的下次再試
  }
  cache.set(key, e);
  if (cache.size > CACHE_MAX) cache.delete(cache.keys().next().value);
  return e;
}

/** 雙線性取樣，px/py 為像素座標，n 為邊長 */
function sample(h, px, py, n = TILE) {
  const x = Math.min(n - 1, Math.max(0, px - 0.5));
  const y = Math.min(n - 1, Math.max(0, py - 0.5));
  const x0 = Math.min(n - 2, Math.floor(x));
  const y0 = Math.min(n - 2, Math.floor(y));
  const fx = x - x0;
  const fy = y - y0;
  const i = y0 * n + x0;
  return (h[i] * (1 - fx) + h[i + 1] * fx) * (1 - fy) + (h[i + n] * (1 - fx) + h[i + n + 1] * fx) * fy;
}

const plains = new Map(); // key -> { promise, data }
const PLAINS_MAX = 16;
const WIDE = TILE + 2 * PAD;

/** 連同周圍八張圖磚的邊緣一起算，相鄰的平地才接得起來 */
async function buildPlain(x, y) {
  const n = 2 ** PLAIN_Z;
  const own = tile(PLAIN_Z, x, y).promise;
  const near = await Promise.all([-1, 0, 1].flatMap((dy) => [-1, 0, 1].map((dx) =>
    y + dy < 0 || y + dy >= n ? null : tile(PLAIN_Z, (x + dx + n) % n, y + dy).promise.catch(() => null))));
  const center = await own;
  const wide = new Float32Array(WIDE * WIDE);
  for (let r = 0; r < WIDE; r++)
    for (let c = 0; c < WIDE; c++) {
      const ty = Math.floor((r - PAD) / TILE);
      const tx = Math.floor((c - PAD) / TILE);
      const h = near[(ty + 1) * 3 + tx + 1];
      const edge = (v) => Math.min(TILE - 1, Math.max(0, v - PAD)); // 鄰居沒載到就延伸自己的邊緣
      wide[r * WIDE + c] = h ? h[(r - PAD - ty * TILE) * TILE + c - PAD - tx * TILE] : center[edge(r) * TILE + edge(c)];
    }
  return findPlain(wide, WIDE);
}

function plain(x, y) {
  const key = `${x}/${y}`;
  let e = plains.get(key);
  if (e) plains.delete(key);
  else {
    e = { data: null };
    e.promise = buildPlain(x, y).then((d) => (e.data = d));
    e.promise.catch(() => plains.delete(key));
  }
  plains.set(key, e);
  if (plains.size > PLAINS_MAX) plains.delete(plains.keys().next().value);
  return e;
}

/** px/py 為 PLAIN_Z 圖磚內的像素座標 */
function flatten(height, { level, amount }, px, py) {
  const k = sample(amount, px + PAD, py + PAD, WIDE);
  return k ? height + (sample(level, px + PAD, py + PAD, WIDE) - height) * k : height;
}

export function createTerrain(Cesium) {
  return new Cesium.CustomHeightmapTerrainProvider({
    width: GRID,
    height: GRID,
    tilingScheme: new Cesium.WebMercatorTilingScheme(),
    credit: new Cesium.Credit('地形：Mapzen Terrain Tiles / AWS Open Data', true),
    async callback(x, y, level) {
      // 一張 256px 高程圖剛好供應 4×4 塊 65 格的地形，大幅減少下載量
      const z = Math.min(MAX_Z, Math.max(0, level - 2));
      const n = 2 ** (level - z);
      const m = 2 ** (level - PLAIN_Z);
      const [h, flat] = await Promise.all([
        tile(z, Math.floor(x / n), Math.floor(y / n)).promise,
        z < PLAIN_Z ? null : plain(Math.floor(x / m), Math.floor(y / m)).promise.catch(() => null),
      ]);
      const size = TILE / n;
      const out = new Float32Array(GRID * GRID);
      for (let r = 0; r < GRID; r++)
        for (let c = 0; c < GRID; c++) {
          const u = c / (GRID - 1);
          const v = r / (GRID - 1);
          const height = sample(h, ((x % n) + u) * size, ((y % n) + v) * size);
          out[r * GRID + c] = flat ? flatten(height, flat, (((x % m) + u) / m) * TILE, (((y % m) + v) / m) * TILE) : height;
        }
      return out;
    },
  });
}

function locate(lat, lon, z) {
  const n = 2 ** z;
  const fx = ((((lon + 180) / 360) % 1) + 1) % 1 * n;
  const fy = ((1 - Math.asinh(Math.tan((lat * Math.PI) / 180)) / Math.PI) / 2) * n;
  const x = Math.floor(fx);
  const y = Math.min(n - 1, Math.max(0, Math.floor(fy)));
  return { x, y, px: (fx - x) * TILE, py: (fy - y) * TILE };
}

/** 等資料下載完再回傳高度 */
export async function groundHeight(lat, lon) {
  const p = locate(lat, lon, GROUND_Z);
  const q = locate(lat, lon, PLAIN_Z);
  const [h, flat] = await Promise.all([tile(GROUND_Z, p.x, p.y).promise, plain(q.x, q.y).promise.catch(() => null)]);
  const height = sample(h, p.px, p.py);
  return flat ? flatten(height, flat, q.px, q.py) : height;
}

/** 立即回傳高度；還沒下載好時回傳 undefined，並在背景開始下載 */
export function groundHeightNow(lat, lon) {
  const p = locate(lat, lon, GROUND_Z);
  const q = locate(lat, lon, PLAIN_Z);
  const { data } = tile(GROUND_Z, p.x, p.y);
  const { data: flat } = plain(q.x, q.y);
  if (!data) return undefined;
  const height = sample(data, p.px, p.py);
  return flat ? flatten(height, flat, q.px, q.py) : height;
}
