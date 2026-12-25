// 把城市整平。高程資料是從空中量的，會把大樓當成地形，市區因此坑坑疤疤。
// 純邏輯：從較粗的高程圖找出大範圍平坦的地方，算出平滑的地面；山區維持原樣。

export const PAD = 16; // 計算時需要往鄰近圖磚多拿幾個像素，接縫才會連續
const BLOCK = 5; // 比這個半徑（約 700 公尺）窄的凸起當成大樓群削掉
const FLAT = 35; // 周圍約一公里內高低差在這以下算平地（公尺）
const HILLY = 90; // 超過這個算山區，完全不動

/** 先橫後直各掃一次；line(來源, 起點, 間隔, 輸出) 負責處理一列或一行 */
function sweep(a, n, line) {
  const b = new Float32Array(n * n);
  const c = new Float32Array(n * n);
  for (let i = 0; i < n; i++) line(a, i * n, 1, b);
  for (let i = 0; i < n; i++) line(b, i, n, c);
  return c;
}

/** 半徑 r 的平均，邊緣只算範圍內的格子 */
const blur = (a, n, r) => sweep(a, n, (src, at, d, out) => {
  let sum = 0;
  let count = 0;
  for (let j = 0; j < r; j++, count++) sum += src[at + j * d];
  for (let j = 0; j < n; j++) {
    if (j + r < n) { sum += src[at + (j + r) * d]; count++; }
    if (j - r > 0) { sum -= src[at + (j - r - 1) * d]; count--; }
    out[at + j * d] = sum / count;
  }
});

/** 半徑 r 內的最低值 */
const lowest = (a, n, r) => sweep(a, n, (src, at, d, out) => {
  for (let j = 0; j < n; j++) {
    let v = Infinity;
    for (let k = Math.max(0, j - r), last = Math.min(n - 1, j + r); k <= last; k++) {
      const h = src[at + k * d];
      if (h < v) v = h;
    }
    out[at + j * d] = v;
  }
});

/** 半徑 r 內的最高值 */
const highest = (a, n, r) => lowest(a.map((h) => -h), n, r).map((h) => -h);

/** heights：邊長 n 的正方形高程。回傳平滑地面 level，以及該整平多少 amount（0..1） */
export function findPlain(heights, n) {
  const soft = blur(heights, n, 1);
  const hi = highest(soft, n, 3);
  const lo = lowest(soft, n, 3);
  const amount = hi.map((h, i) => {
    const t = Math.min(1, Math.max(0, (HILLY - (h - lo[i])) / (HILLY - FLAT)));
    return t * t * (3 - 2 * t);
  });
  const ground = highest(lowest(heights, n, BLOCK), n, BLOCK);
  return { level: blur(blur(ground, n, 2), n, 2), amount };
}
