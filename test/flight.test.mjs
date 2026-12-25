import test from 'node:test';
import assert from 'node:assert/strict';
import { armAngles, WingTracker } from '../js/wings.js';
import { Flight, CLEARANCE, CEILING, TURBO } from '../js/flight.js';
import { Wheel } from '../js/tilt.js';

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

/** 拿法：recline 立起幾度、grip 裝置在手中逆時針轉了幾度（90 = 橫拿）、roll 方向盤往右打幾度 → 感測器的 beta、gamma */
function pose(recline, grip, roll) {
  const R = Math.PI / 180;
  const a = (grip - roll) * R; // 「上」在螢幕平面內的方向；往右打時，它相對裝置往左轉
  const up = [Math.sin(a), Math.cos(a)].map((v) => v * Math.sin(recline * R));
  const z = Math.cos(recline * R);
  return [Math.asin(up[1]) / R, Math.atan2(-up[0], z) / R];
}
const hold = (w, p, screen = 0, seconds = 1.5) => {
  for (let i = 0; i < seconds * 60; i++) w.update(...p, screen, 1 / 60);
  return w.turn;
};

test('轉動 iPad：怎麼拿都以校準的角度為直飛，瀏覽器回報的螢幕角度錯了也沒關係', () => {
  for (const recline of [30, 60, 90]) for (const grip of [0, 90, 180, -90]) for (const screen of [0, 90, -90, 270]) for (const skew of [0, 12, -12]) {
    const w = new Wheel();
    const at = `${recline} ${grip} ${screen} ${skew}`;
    assert.equal(hold(w, pose(recline, grip, skew), screen), 0, `校準前 ${at}`);
    assert.ok(w.still >= 1, at);
    w.center();
    assert.ok(Math.abs(hold(w, pose(recline, grip, skew), screen)) < 0.01, `直飛 ${at}`);
    assert.ok(hold(w, pose(recline, grip, skew + 25), screen) > 0.35, `右轉 ${at}`);
    assert.ok(hold(w, pose(recline, grip, skew - 25), screen) < -0.35, `左轉 ${at}`);
  }
});

test('轉動 iPad：平放或晃動時不會校準', () => {
  const w = new Wheel();
  hold(w, pose(5, 0, 0));
  assert.ok(w.flat && w.still === 0);
  for (let i = 0; i < 120; i++) w.update(...pose(70, 0, 15 * Math.sin(i / 5)), 0, 1 / 60);
  assert.ok(w.still < 1);
});

test('轉太多讓畫面自動旋轉時不會反向；真的換拿法才重新校準', () => {
  const w = new Wheel();
  hold(w, pose(80, 90, 0), 90);
  w.center();
  assert.equal(hold(w, pose(80, 90, 60), 90), 1);
  assert.equal(hold(w, pose(80, 90, 60), 0), 1); // 畫面跟著轉了，仍然是右轉
  assert.ok(Math.abs(hold(w, pose(80, 0, 0), 0)) < 0.01); // 改成直拿
  assert.ok(hold(w, pose(80, 0, 25), 0) > 0.5);
});

test('按鍵、鍵盤、轉動 iPad 都走同一套動作判斷', async () => {
  const page = new EventTarget();
  globalThis.addEventListener = page.addEventListener.bind(page);
  const { TouchWings } = await import('../js/touch.js');
  const el = () => Object.assign(new EventTarget(), { style: {} });
  const buttons = { flap: el(), up: el(), down: el() };
  const tilt = { x: 0 };
  const touch = new TouchWings(el(), el(), buttons, tilt);
  touch.active = true;
  const key = (type, code, more) => page.dispatchEvent(Object.assign(new Event(type, { cancelable: true }), { code, ...more }));
  const go = (seconds = 4) => fly(() => touch.arms(1 / FPS), seconds);

  key('keydown', 'Space');
  const flap = go();
  assert.ok(flap.flaps >= 6 && flap.f.speed > 100 && Math.abs(flap.f.alt - 600) < 60, `${flap.flaps} ${flap.f.speed} ${flap.f.alt}`);
  key('keyup', 'Space');
  touch.reset();

  for (const code of ['KeyD', 'ArrowRight']) {
    key('keydown', code);
    const { heading } = go(3).f;
    assert.ok(heading > 30 && heading < 180, `${code} ${heading}`);
    key('keyup', code);
  }
  key('keydown', 'KeyA', { metaKey: true }); // ⌘A 不是左轉
  assert.ok(Math.abs(go(3).f.heading) < 1);

  buttons.up.dispatchEvent(new Event('pointerdown'));
  assert.ok(go().f.alt > 800);
  buttons.up.dispatchEvent(new Event('pointerup'));
  buttons.down.dispatchEvent(new Event('pointerdown'));
  assert.ok(go().f.alt < 480);
  buttons.down.dispatchEvent(new Event('pointerup'));

  tilt.x = -1;
  const left = go(3).f;
  assert.ok(left.heading > 180 && Math.abs(left.alt - 600) < 5);
});

const calm = { present: true, flap: 0, lift: 0, turn: 0 };
const run = (f, seconds, wings = calm, ground = () => 0) => {
  for (let i = 0; i < seconds * 60; i++) f.update(1 / 60, wings, ground(f));
  return f.speed;
};

test('定速：不拍翅也維持速度，改變高度也不變；解除後慢慢降速', () => {
  const f = new Flight({ lat: 23.5, lon: 121, alt: 1000 });
  for (let i = 0; i < 6; i++) { f.update(1 / 60, { ...calm, flap: 1 }, 0); run(f, 0.5); }
  const v = f.speed;
  f.toggleCruise();
  assert.ok(Math.abs(run(f, 60) - v) < 0.5, `${f.speed} vs ${v}`);
  assert.ok(Math.abs(run(f, 10, { ...calm, lift: 1 }) - v) < 0.5 && f.alt > 2000);
  assert.ok(run(f, 5, { ...calm, present: false }) < 1); // 離開鏡頭仍會停下來
  assert.ok(Math.abs(run(f, 5) - v) < 0.5); // 回來後恢復
  f.toggleCruise();
  const soon = run(f, 1);
  assert.ok(soon < v && soon > v * 0.6, `${soon} vs ${v}`);
  assert.ok(run(f, 60) < v * 0.5);
});

test('Turbo：十倍速，可以和定速一起用', () => {
  const f = new Flight({ lat: 23.5, lon: 121, alt: 1000 });
  const v = run(f, 5);
  f.toggleTurbo();
  assert.ok(Math.abs(run(f, 5) / v - TURBO) < 0.01);
  f.toggleCruise();
  assert.ok(Math.abs(run(f, 30) / v - TURBO) < 0.01);
  f.toggleTurbo();
  assert.ok(Math.abs(run(f, 5) / v - 1) < 0.01);
});
