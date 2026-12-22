// 產生 assets/eagle.glb：低多邊形白頭海鵰，翅膀分兩節，可由程式控制拍動。
// 座標（glTF）：+X 左、+Y 上、+Z 前，單位公尺。用法：node tools/build-eagle.mjs
import { writeFileSync } from 'node:fs';

const hex = (h) => [1, 3, 5].map((i) => (parseInt(h.slice(i, i + 2), 16) / 255) ** 2.2);
const C = {
  back: hex('#7d5b41'), belly: hex('#513a2a'), covert: hex('#a07850'), mid: hex('#775538'),
  flight: hex('#4d3727'), tip: hex('#2a1e17'), white: hex('#f4efe6'), shade: hex('#d9d1c2'),
  beak: hex('#f2a91e'), eye: hex('#17130f'),
};

class Mesh {
  p = []; n = []; c = [];
  tri(a, b, c, col) {
    const u = b.map((v, i) => v - a[i]);
    const v = c.map((x, i) => x - a[i]);
    const n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
    const l = Math.hypot(...n) || 1;
    for (const q of [a, b, c]) {
      this.p.push(...q);
      this.n.push(...n.map((x) => x / l));
      this.c.push(...col);
    }
  }
  quad(a, b, c, d, col) { this.tri(a, b, c, col); this.tri(a, c, d, col); }
}

/** 沿 z 軸的一圈圈截面 [z, 中心y, 半寬, 半高] */
function tube(m, rings, colour, sides = 10) {
  const at = ([z, y, rx, ry], k) => {
    const a = (k / sides) * Math.PI * 2;
    return [Math.cos(a) * rx, y + Math.sin(a) * ry, z];
  };
  for (let i = 0; i + 1 < rings.length; i++)
    for (let k = 0; k < sides; k++)
      m.quad(at(rings[i], k), at(rings[i], k + 1), at(rings[i + 1], k + 1), at(rings[i + 1], k),
        colour(i, Math.sin(((k + 0.5) / sides) * Math.PI * 2)));
}

function body() {
  const m = new Mesh();
  tube(m, [[-0.5, 0.02, 0.03, 0.02], [-0.36, 0.01, 0.085, 0.06], [-0.12, 0, 0.13, 0.115],
    [0.12, 0, 0.14, 0.13], [0.28, 0.025, 0.105, 0.1]], (_, up) => (up > 0 ? C.back : C.belly));
  tube(m, [[0.28, 0.025, 0.105, 0.1], [0.36, 0.05, 0.08, 0.08], [0.45, 0.065, 0.075, 0.075],
    [0.53, 0.06, 0.05, 0.05], [0.56, 0.055, 0.025, 0.028]], (i, up) => (up > -0.3 ? C.white : C.shade));
  tube(m, [[0.55, 0.055, 0.026, 0.03], [0.61, 0.05, 0.02, 0.026], [0.655, 0.02, 0.004, 0.006]], () => C.beak, 6);
  for (const s of [1, -1]) {
    const x = s * 0.068;
    m.tri([x, 0.085, 0.47], [x * 0.92, 0.1, 0.495], [x * 0.88, 0.075, 0.505], C.eye);
  }
  // 扇形尾羽
  const N = 7;
  for (let i = 0; i < N; i++) {
    const f = (k, r) => {
      const a = ((k / N) - 0.5) * 1.05;
      return [Math.sin(a) * r, 0.02 - Math.abs(a) * 0.03, -0.38 - Math.cos(a) * r];
    };
    const col = i % 2 ? C.white : C.shade;
    m.quad(f(i, 0.06), f(i + 1, 0.06), f(i + 0.94, 0.46), f(i + 0.06, 0.46), col);
  }
  return m;
}

/** 翼面：stations 為 [展向x, 前緣z, 後緣z]，弦向分成三條色帶並帶一點拱度 */
function panel(m, s, stations, y0 = 0) {
  const bands = [[0, 0.3, C.covert], [0.3, 0.55, C.mid], [0.55, 1, C.flight]];
  const at = ([x, lead, trail], k) =>
    [s * x, y0 + 0.035 * Math.sin(Math.PI * Math.min(1, k * 1.15 + 0.1)), lead + (trail - lead) * k];
  for (let i = 0; i + 1 < stations.length; i++)
    for (const [a, b, col] of bands) {
      const q = [at(stations[i], a), at(stations[i + 1], a), at(stations[i + 1], b), at(stations[i], b)];
      m.quad(...(s > 0 ? q : q.reverse()), col);
    }
}

const ELBOW = 0.58;
function inner(s) {
  const m = new Mesh();
  panel(m, s, [[0, 0.17, -0.24], [0.2, 0.21, -0.27], [0.4, 0.245, -0.29], [ELBOW, 0.25, -0.29]]);
  return m;
}
function outer(s) {
  const m = new Mesh();
  panel(m, s, [[0, 0.25, -0.29], [0.18, 0.225, -0.27], [0.32, 0.17, -0.2]]);
  // 展開的初級飛羽，像手指一樣
  const N = 7;
  for (let i = 0; i < N; i++) {
    const k = i / (N - 1);
    const root = [0.3 - k * 0.07, 0.03, 0.165 - k * 0.38];
    const a = 0.16 - k * 1.25;
    const len = 0.42 - 0.17 * k * k;
    const w = 0.034;
    const pt = (r, side) => [
      s * (root[0] + Math.cos(a) * r - Math.sin(a) * side), root[1] + r * 0.06, root[2] + Math.sin(a) * r + Math.cos(a) * side];
    const q = [pt(0, w), pt(len * 0.8, w * 0.8), pt(len * 0.8, -w * 0.8), pt(0, -w)];
    m.quad(...(s > 0 ? q : q.reverse()), C.flight);
    m.tri(pt(len * 0.8, w * 0.8), pt(len, 0), pt(len * 0.8, -w * 0.8), C.tip);
  }
  return m;
}

const meshes = [body(), inner(1), outer(1), inner(-1), outer(-1)];
const nodes = [
  { name: 'body', mesh: 0, children: [1, 3] },
  { name: 'leftInner', mesh: 1, translation: [0.09, 0.05, 0.02], children: [2] },
  { name: 'leftOuter', mesh: 2, translation: [ELBOW, 0, 0] },
  { name: 'rightInner', mesh: 3, translation: [-0.09, 0.05, 0.02], children: [4] },
  { name: 'rightOuter', mesh: 4, translation: [-ELBOW, 0, 0] },
];

const chunks = []; const bufferViews = []; const accessors = [];
let offset = 0;
function accessor(data, minmax) {
  const f = new Float32Array(data);
  bufferViews.push({ buffer: 0, byteOffset: offset, byteLength: f.byteLength, target: 34962 });
  chunks.push(Buffer.from(f.buffer));
  offset += f.byteLength;
  const acc = { bufferView: bufferViews.length - 1, componentType: 5126, count: f.length / 3, type: 'VEC3' };
  if (minmax) {
    const col = (i) => Array.from(f).filter((_, k) => k % 3 === i);
    acc.min = [0, 1, 2].map((i) => Math.min(...col(i)));
    acc.max = [0, 1, 2].map((i) => Math.max(...col(i)));
  }
  return accessors.push(acc) - 1;
}
const gltf = {
  asset: { version: '2.0', generator: 'eagle_view' },
  scene: 0, scenes: [{ nodes: [0] }], nodes,
  materials: [{ doubleSided: true, pbrMetallicRoughness: { metallicFactor: 0, roughnessFactor: 0.85 } }],
  meshes: meshes.map((m) => ({ primitives: [{ material: 0,
    attributes: { POSITION: accessor(m.p, true), NORMAL: accessor(m.n), COLOR_0: accessor(m.c) } }] })),
  bufferViews, accessors, buffers: [{ byteLength: offset }],
};
let json = Buffer.from(JSON.stringify(gltf));
json = Buffer.concat([json, Buffer.alloc((4 - (json.length % 4)) % 4, 0x20)]);
const bin = Buffer.concat(chunks);
const head = (len, type) => { const b = Buffer.alloc(8); b.writeUInt32LE(len, 0); b.writeUInt32LE(type, 4); return b; };
const file = Buffer.alloc(12);
file.writeUInt32LE(0x46546c67, 0); file.writeUInt32LE(2, 4); file.writeUInt32LE(28 + json.length + bin.length, 8);
const out = new URL('../assets/eagle.glb', import.meta.url);
writeFileSync(out, Buffer.concat([file, head(json.length, 0x4e4f534a), json, head(bin.length, 0x004e4942), bin]));
console.log(`eagle.glb ${28 + json.length + bin.length} bytes`);
