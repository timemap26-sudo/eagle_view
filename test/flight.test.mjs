import test from 'node:test';
import assert from 'node:assert/strict';
import { armAngles, WingTracker } from '../js/wings.js';
import { Flight, CLEARANCE, CEILING } from '../js/flight.js';

const FPS = 30;
/** 依照 pose(t) 飛 seconds 秒，回傳結果 */
function fly(pose, seconds, { ground = () => 0, alt = 600, warmup = 1 } = {}) {
  const w = new WingTracker();
  const f = new Flight({ lat: 23.5, lon: 121, alt, heading: 0 });
  let flaps = 0;
  for (let i = 0; i < warmup * FPS; i++) w.update({ left: 0, right: 0 }, i / FPS);
  let minClear = Infinity;
  for (let i = 0; i < seconds * FPS; i++) {
    const s = w.update(pose(i / FPS), warmup + i / FPS);
    if (s.flap) flaps++;
    f.update(1 / FPS, s, ground(f), ground({ lat: f.lat + (f.speed * 2) / 111000 }));
    minClear = Math.min(minClear, f.alt - ground(f));
  }
  return { f, flaps, minClear };
}
const both = (fn) => (t) => ({ left: fn(t), right: fn(t) });
const jitter = (t) => 4 * Math.sin(t * 23);

test('平舉：慢慢滑翔、維持高度、不轉彎', () => {
  const { f, flaps } = fly(both(jitter), 8);
  assert.equal(flaps, 0);
  assert.ok(Math.abs(f.alt - 600) < 10, `alt ${f.alt}`);
  assert.ok(Math.abs(f.heading) < 1);
});

test('拍動翅膀會往前加速，且高度不亂飄', () => {
  const glide = fly(both(() => 0), 8).f;
  for (const hz of [0.7, 1, 1.6]) {
    const { f, flaps } = fly(both((t) => -8 + 42 * Math.sin(2 * Math.PI * hz * t)), 8);
    assert.ok(Math.abs(flaps - 8 * hz) <= 1.6, `${hz}Hz 偵測到 ${flaps} 次`);
    assert.ok(f.speed > glide.speed * 2.5, `${hz}Hz ${f.speed} vs ${glide.speed}`);
    assert.ok(Math.abs(f.alt - 600) < 130, `${hz}Hz alt ${f.alt}`);
  }
});

test('翅膀往上會上升、往下會下降', () => {
  assert.ok(fly(both(() => 50), 5).f.alt > 900);
  assert.ok(fly(both(() => -50), 5).f.alt < 420);
});

test('慢慢放下手是下降，不是拍翅', () => {
  assert.equal(fly(both((t) => Math.max(-60, -30 * t)), 4).flaps, 0);
});

test('左手高右手低往右轉，反之往左轉', () => {
  const r = fly(() => ({ left: 35, right: -35 }), 3).f;
  assert.ok(r.heading > 30 && r.heading < 180);
  assert.ok(Math.abs(r.alt - 600) < 5);
  assert.ok(fly(() => ({ left: -35, right: 35 }), 3).f.heading > 180);
});

test('離開畫面會停在空中', () => {
  const { f } = fly(() => null, 14);
  assert.ok(f.speed < 1 && Math.abs(f.alt - 600) < 5);
});

test('一直往下飛也不會撞地或撞山', () => {
  const flat = fly(both(() => -80), 60);
  assert.ok(flat.minClear > CLEARANCE * 0.6, `${flat.minClear}`);
  const hill = (p) => 800 * Math.exp(-(((p.lat - 23.52) / 0.006) ** 2));
  const h = fly((t) => both(() => -20 + 40 * Math.sin(7 * t))(t), 90, { ground: hill, alt: 200 });
  assert.ok(h.f.lat > 23.53 && h.minClear >= 11, `${h.f.lat} ${h.minClear}`);
});

test('關節座標換算角度；看不到時回傳 null', () => {
  const p = Array.from({ length: 33 }, () => ({ x: 0, y: 0, visibility: 1 }));
  Object.assign(p[11], { x: 0.6, y: 0.4 }); Object.assign(p[15], { x: 0.8, y: 0.2 });
  Object.assign(p[12], { x: 0.4, y: 0.4 }); Object.assign(p[16], { x: 0.2, y: 0.4 });
  const a = armAngles(p, 1);
  assert.ok(Math.abs(a.left - 45) < 0.01 && Math.abs(a.right) < 0.01);
  p[12].visibility = 0.1;
  assert.equal(armAngles(p, 1), null);
  assert.equal(armAngles(null, 1), null);
});

test('一直舉高：能飛到高空，並停在上限附近', () => {
  const { f } = fly(both(() => 40), 90);
  assert.ok(f.agl > CEILING * 0.95 && f.agl < CEILING * 1.05, `agl ${f.agl}`);
});
