// 真實高程：AWS Open Data 的 Terrarium 圖磚（每個像素是一個高度值）
const TILE = 256;
const MAX_Z = 15;
const GRID = 65;
const GROUND_Z = 12; // 飛行時查地面高度用的層級，約 35 公尺一格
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

/** 整張圖磚的高度，256×256 */
export const tileHeights = (z, x, y) => tile(z, x, y).promise;

/** 雙線性取樣，px/py 為像素座標 */
function sample(h, px, py) {
  const x = Math.min(TILE - 1, Math.max(0, px - 0.5));
  const y = Math.min(TILE - 1, Math.max(0, py - 0.5));
  const x0 = Math.min(TILE - 2, Math.floor(x));
  const y0 = Math.min(TILE - 2, Math.floor(y));
  const fx = x - x0;
  const fy = y - y0;
  const i = y0 * TILE + x0;
  return (h[i] * (1 - fx) + h[i + 1] * fx) * (1 - fy) + (h[i + TILE] * (1 - fx) + h[i + TILE + 1] * fx) * fy;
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
      const h = await tile(z, Math.floor(x / n), Math.floor(y / n)).promise;
      const size = TILE / n;
      const out = new Float32Array(GRID * GRID);
      for (let r = 0; r < GRID; r++)
        for (let c = 0; c < GRID; c++)
          out[r * GRID + c] = sample(h, ((x % n) + c / (GRID - 1)) * size, ((y % n) + r / (GRID - 1)) * size);
      return out;
    },
  });
}

function locate(lat, lon) {
  const n = 2 ** GROUND_Z;
  const fx = ((((lon + 180) / 360) % 1) + 1) % 1 * n;
  const fy = ((1 - Math.asinh(Math.tan((lat * Math.PI) / 180)) / Math.PI) / 2) * n;
  const x = Math.floor(fx);
  const y = Math.min(n - 1, Math.max(0, Math.floor(fy)));
  return { x, y, px: (fx - x) * TILE, py: (fy - y) * TILE };
}

/** 等資料下載完再回傳高度 */
export async function groundHeight(lat, lon) {
  const p = locate(lat, lon);
  return sample(await tile(GROUND_Z, p.x, p.y).promise, p.px, p.py);
}

/** 立即回傳高度；還沒下載好時回傳 undefined，並在背景開始下載 */
export function groundHeightNow(lat, lon) {
  const p = locate(lat, lon);
  const { data } = tile(GROUND_Z, p.x, p.y);
  return data ? sample(data, p.px, p.py) : undefined;
}
