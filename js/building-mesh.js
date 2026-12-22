// 把一張建物圖磚變成 3D 模型（GLB）。純邏輯，在 Worker 執行
import { VectorTile, PbfReader, classifyRings, earcut } from './vendor/tiles.js';

const RAD = Math.PI / 180;
export const GRID = 128; // 屋頂高度表的格數，一格約 17 公尺
const FLOOR = 3.3;
const SKIRT = 40; // 牆往地下延伸；斜坡與遠處較粗的地形會有落差，這樣才不會懸空

// 沒有顏色資料時用的外牆與屋頂色
const WALLS = [[214, 206, 192], [196, 190, 180], [226, 220, 208], [186, 176, 164], [205, 190, 172], [178, 184, 188], [216, 200, 184]];
const ROOFS = [[150, 148, 142], [168, 164, 156], [132, 134, 134], [158, 146, 132], [124, 142, 132], [160, 112, 94]];
const SMALL = new Set(['garage', 'garages', 'shed', 'roof', 'carport', 'hut', 'kiosk', 'greenhouse', 'outbuilding']);

const hash = (s) => {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
};
const color = (hex, fallback) => {
  const m = /^#([0-9a-f]{6})$/i.exec(hex ?? '');
  // 地圖上標的顏色常是純紅純綠，和一般外牆色混合才自然
  return m ? [0, 2, 4].map((i, j) => parseInt(m[1].slice(i, i + 2), 16) * 0.45 + fallback[j] * 0.55) : fallback;
};

// glTF 的頂點顏色是線性的，不轉換會整片泛白
const linear = (v) => 255 * (Math.min(255, v) / 255) ** 2.2;

/** 資料沒有高度時（台灣大多如此），依用途與占地面積估計 */
export function heightOf(p, area, seed) {
  if (p.height > 0) return p.height;
  if (p.num_floors > 0) return p.num_floors * FLOOR + 1;
  if (SMALL.has(p.class) || area < 30) return 3.2;
  const r = seed % 3;
  if (p.class === 'apartments') return (6 + r * 2) * FLOOR;
  if (area < 60) return (1 + r * 0.5) * FLOOR + 1;
  if (area > 2500) return (2 + r) * FLOOR + 2;
  return (2 + r) * FLOOR + 1;
}

/** 圖磚左上角、中心與公尺換算 */
export function frameOf(z, x, y) {
  const n = 2 ** z;
  const latAt = (t) => Math.atan(Math.sinh(Math.PI * (1 - (2 * (y + t)) / n))) / RAD;
  const lat = latAt(0.5);
  const lon = ((x + 0.5) / n) * 360 - 180;
  const s = Math.sin(lat * RAD);
  const w = 1 - 0.00669437999014 * s * s;
  const perLon = (6378137 / Math.sqrt(w)) * Math.cos(lat * RAD) * RAD;
  const perLat = ((6378137 * (1 - 0.00669437999014)) / w ** 1.5) * RAD;
  return { lat, lon, width: (360 / n) * perLon, height: (latAt(0) - latAt(1)) * perLat, east: (t) => (t - 0.5) * (360 / n) * perLon, north: (t) => (latAt(t) - lat) * perLat };
}

/**
 * bytes：MVT 圖磚；ground(u, v)：圖磚內 0..1 位置的地面高度
 * 回傳 { glb, base, roofs, count }；沒有房子時回傳 null
 */
export function buildTile(bytes, { z, x, y }, ground, texture) {
  const { layers } = new VectorTile(new PbfReader(bytes));
  const f = frameOf(z, x, y);
  const pos = [];
  const uv = [];
  const rgb = [];
  const idx = [];
  const roofs = new Float32Array(GRID * GRID);
  let base = Infinity;
  let count = 0;

  const vertex = (e, n, h, u, v, c, k) => {
    pos.push(e, n, h);
    uv.push(u, v);
    rgb.push(linear(c[0] * k), linear(c[1] * k), linear(c[2] * k), 255);
    return pos.length / 3 - 1;
  };

  for (const name of ['building', 'building_part']) {
    const layer = layers[name];
    for (let i = 0; i < (layer?.length ?? 0); i++) {
      const feature = layer.feature(i);
      const p = feature.properties;
      if (feature.type !== 3 || p.is_underground || (name === 'building' && p.has_parts)) continue;
      const ext = layer.extent;
      for (const rings of classifyRings(feature.loadGeometry())) {
        let [x0, y0, x1, y1] = [Infinity, Infinity, -Infinity, -Infinity];
        for (const q of rings[0]) {
          x0 = Math.min(x0, q.x); y0 = Math.min(y0, q.y);
          x1 = Math.max(x1, q.x); y1 = Math.max(y1, q.y);
        }
        const cu = (x0 + x1) / 2 / ext;
        const cv = (y0 + y1) / 2 / ext;
        if (!(cu >= 0 && cu < 1 && cv >= 0 && cv < 1)) continue; // 跨界的房子只由中心所在的圖磚畫

        // 轉成公尺；外圈逆時針、內圈順時針，牆面才會朝外
        const outline = rings.map((ring, r) => {
          const pts = ring.map((q) => [f.east(q.x / ext), f.north(q.y / ext)]);
          const [a, b] = [pts[0], pts.at(-1)];
          if (a[0] === b[0] && a[1] === b[1]) pts.pop();
          let area = 0;
          pts.forEach((q, j) => { const t = pts[(j + 1) % pts.length]; area += q[0] * t[1] - t[0] * q[1]; });
          if (area > 0 !== (r === 0)) pts.reverse();
          pts.area = Math.abs(area) / 2;
          return pts;
        }).filter((pts) => pts.length > 2);
        if (!outline.length || outline[0].area < 12) continue;

        const seed = hash(String(p.building_id ?? p.id ?? i));
        const g = ground(cu, cv);
        const top = heightOf(p, outline[0].area, seed);
        const low = p.min_height > 0 ? p.min_height : p.min_floor > 0 ? p.min_floor * FLOOR : 0;
        if (top <= low) continue;
        const bottom = low || -SKIRT;
        const wall = color(p.facade_color, WALLS[seed % WALLS.length]);
        const roof = color(p.roof_color, ROOFS[(seed >>> 8) % ROOFS.length]);
        const floors = Math.max(1, Math.round((top - low) / FLOOR));
        base = Math.min(base, g);
        count++;

        for (const pts of outline)
          for (let j = 0; j < pts.length; j++) {
            const a = pts[j];
            const b = pts[(j + 1) % pts.length];
            const [de, dn] = [b[0] - a[0], b[1] - a[1]];
            const len = Math.hypot(de, dn);
            if (len < 0.05) continue;
            // 陽光從東南方來，把明暗直接烘進顏色，不必即時打光
            const k = 0.78 + 0.24 * ((dn / len) * 0.75 + (de / len) * 0.66);
            const u = len < 2 ? 0 : Math.max(1, Math.round(len / 3.6)) / 4;
            const v = (h) => (-(h - low) / (top - low)) * (floors / 4);
            const s = vertex(a[0], a[1], g + bottom, 0, v(bottom), wall, k * 0.86);
            vertex(b[0], b[1], g + bottom, u, v(bottom), wall, k * 0.86);
            vertex(b[0], b[1], g + top, u, v(top), wall, k);
            vertex(a[0], a[1], g + top, 0, v(top), wall, k);
            idx.push(s, s + 1, s + 2, s, s + 2, s + 3);
          }

        const flat = [];
        const holes = [];
        outline.forEach((pts, r) => {
          if (r) holes.push(flat.length / 2);
          for (const q of pts) flat.push(q[0], q[1]);
        });
        const start = pos.length / 3;
        for (let j = 0; j < flat.length; j += 2) vertex(flat[j], flat[j + 1], g + top, 0, 0, roof, 1.08);
        const tri = earcut(flat, holes);
        for (let j = 0; j < tri.length; j += 3) {
          const [a, b, c] = [tri[j], tri[j + 1], tri[j + 2]];
          const cross = (flat[b * 2] - flat[a * 2]) * (flat[c * 2 + 1] - flat[a * 2 + 1]) - (flat[c * 2] - flat[a * 2]) * (flat[b * 2 + 1] - flat[a * 2 + 1]);
          idx.push(start + a, start + (cross > 0 ? b : c), start + (cross > 0 ? c : b));
        }

        const cell = (t) => Math.min(GRID - 1, Math.max(0, Math.floor((t / ext) * GRID)));
        for (let r = cell(y0); r <= cell(y1); r++)
          for (let c = cell(x0); c <= cell(x1); c++) roofs[r * GRID + c] = Math.max(roofs[r * GRID + c], g + top);
      }
    }
  }
  if (!count) return null;
  for (let i = 2; i < pos.length; i += 3) pos[i] -= base;
  return { glb: glb(pos, uv, rgb, idx, texture), base, roofs, count };
}

function glb(pos, uv, rgb, idx, texture) {
  const parts = [new Float32Array(pos), new Float32Array(uv), new Uint8Array(rgb), new Uint32Array(idx)];
  const n = pos.length / 3;
  const min = [Infinity, Infinity, Infinity];
  const max = [-Infinity, -Infinity, -Infinity];
  parts[0].forEach((v, i) => {
    min[i % 3] = Math.min(min[i % 3], v);
    max[i % 3] = Math.max(max[i % 3], v);
  });
  let size = 0;
  const bufferViews = parts.map((p, i) => {
    const v = { buffer: 0, byteOffset: size, byteLength: p.byteLength, target: i === 3 ? 34963 : 34962 };
    size += p.byteLength;
    return v;
  });
  const json = {
    asset: { version: '2.0' },
    extensionsUsed: ['KHR_materials_unlit'],
    scene: 0,
    scenes: [{ nodes: [0] }],
    nodes: [{ mesh: 0 }],
    meshes: [{ primitives: [{ attributes: { POSITION: 0, TEXCOORD_0: 1, COLOR_0: 2 }, indices: 3, material: 0 }] }],
    materials: [{ pbrMetallicRoughness: { baseColorTexture: { index: 0 }, metallicFactor: 0 }, extensions: { KHR_materials_unlit: {} } }],
    textures: [{ source: 0, sampler: 0 }],
    images: [{ uri: texture }],
    samplers: [{ magFilter: 9729, minFilter: 9987, wrapS: 10497, wrapT: 10497 }],
    accessors: [
      { bufferView: 0, componentType: 5126, count: n, type: 'VEC3', min, max },
      { bufferView: 1, componentType: 5126, count: n, type: 'VEC2' },
      { bufferView: 2, componentType: 5121, normalized: true, count: n, type: 'VEC4' },
      { bufferView: 3, componentType: 5125, count: idx.length, type: 'SCALAR' },
    ],
    bufferViews,
    buffers: [{ byteLength: size }],
  };
  let text = JSON.stringify(json);
  while (new TextEncoder().encode(text).length % 4) text += ' ';
  const head = new TextEncoder().encode(text);
  const out = new Uint8Array(28 + head.length + size);
  const dv = new DataView(out.buffer);
  [0x46546c67, 2, out.length, head.length, 0x4e4f534a].forEach((v, i) => dv.setUint32(i * 4, v, true));
  out.set(head, 20);
  dv.setUint32(20 + head.length, size, true);
  dv.setUint32(24 + head.length, 0x004e4942, true);
  let at = 28 + head.length;
  for (const p of parts) {
    out.set(new Uint8Array(p.buffer), at);
    at += p.byteLength;
  }
  return out;
}
