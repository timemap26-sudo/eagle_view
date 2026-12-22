// 在背景執行緒下載建物圖磚並建模
import { PMTiles } from './vendor/tiles.js';
import { buildTile } from './building-mesh.js';

const BUCKET = 'https://overturemaps-extras-us-west-2.s3.us-west-2.amazonaws.com';
const TEXTURE = new URL('../assets/facade.png', import.meta.url).href;
const SIZE = 256;

let archive;
/** Overture 每月換新版並刪掉舊版，所以網址不能寫死，要先查目前有哪些版本 */
function open() {
  archive ??= (async () => {
    const res = await fetch(`${BUCKET}/?list-type=2&delimiter=/&prefix=tiles/`);
    if (!res.ok) throw new Error(`releases ${res.status}`);
    const found = [...(await res.text()).matchAll(/<Prefix>(tiles\/\d[^<]*\/)<\/Prefix>/g)].map((m) => m[1]).sort().reverse();
    for (const path of found) {
      const p = new PMTiles(`${BUCKET}/${path}buildings.pmtiles`);
      // 新版可能還在上傳，讀不到就用前一版
      try { await p.getHeader(); return p; } catch (e) { console.warn('buildings:', path, e); }
    }
    throw new Error('no release');
  })();
  archive.catch(() => (archive = null));
  return archive;
}

onmessage = async ({ data: { key, z, x, y, heights } }) => {
  try {
    const tile = await (await open()).getZxy(z, x, y);
    const ground = (u, v) => heights[Math.min(SIZE - 1, Math.floor(v * SIZE)) * SIZE + Math.min(SIZE - 1, Math.floor(u * SIZE))];
    const made = tile && buildTile(new Uint8Array(tile.data), { z, x, y }, ground, TEXTURE);
    if (!made) return postMessage({ key });
    postMessage({ key, ...made }, [made.glb.buffer, made.roofs.buffer]);
  } catch (e) {
    postMessage({ key, error: String(e?.message ?? e) });
  }
};
