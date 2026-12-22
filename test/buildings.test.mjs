import test from 'node:test';
import assert from 'node:assert/strict';
import { frameOf, heightOf } from '../js/building-mesh.js';

test('有高度就用高度，其次樓層，最後才估計', () => {
  assert.equal(heightOf({ height: 508, num_floors: 101 }, 2000, 1), 508);
  assert.ok(Math.abs(heightOf({ num_floors: 10 }, 200, 1) - 34) < 0.01);
  for (const area of [15, 50, 200, 5000]) for (const seed of [0, 1, 2]) {
    const h = heightOf({}, area, seed);
    assert.ok(h >= 3 && h <= 20, `${area} ${h}`);
  }
});

test('圖磚公尺座標：台北 z14 約 2.2 公里寬，中心在原點，北邊為正', () => {
  const f = frameOf(14, 13724, 7015);
  assert.ok(Math.abs(f.lat - 25.03) < 0.03 && Math.abs(f.lon - 121.56) < 0.03, `${f.lat},${f.lon}`);
  assert.ok(f.width > 2150 && f.width < 2250, `${f.width}`);
  assert.ok(Math.abs(f.east(0.5)) < 1e-6 && Math.abs(f.north(0.5)) < 1e-6);
  assert.ok(f.north(0) > 1000 && f.east(1) > 1000);
});
