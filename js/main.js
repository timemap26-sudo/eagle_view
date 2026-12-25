import { WingTracker } from './wings.js';
import { Flight } from './flight.js';
import { World, VIEWS } from './world.js';
import { groundHeight } from './terrain.js';
import { WingCamera } from './camera.js';
import { TouchWings } from './touch.js';
import { Tilt } from './tilt.js';
import { Sound } from './sound.js';

const $ = (id) => document.getElementById(id);
const HOME = { lat: 23.7, lon: 121, height: 620000 };
// heading：起飛時面向的方位；back：從目標後方幾公尺出發；agl：起飛高度
const SPOTS = [
  { name: '玉山主峰', lat: 23.47, lon: 120.9573, heading: 60, back: 4200, agl: 900 },
  { name: '太魯閣峽谷', lat: 24.1735, lon: 121.4906, heading: 290, back: 3000, agl: 700 },
  { name: '日月潭', lat: 23.8573, lon: 120.9156, heading: 20, back: 4200, agl: 1200 },
  { name: '龜山島', lat: 24.8433, lon: 121.951, heading: 300, back: 3200, agl: 800 },
  { name: '台北盆地', lat: 25.0339, lon: 121.5645, heading: 330, back: 2600, agl: 900 },
  { name: '富士山', lat: 35.3606, lon: 138.7274, heading: 20, back: 7500, agl: 1200 },
  { name: '馬特洪峰', lat: 45.9763, lon: 7.6586, heading: 215, back: 4800, agl: 700 },
  { name: '大峽谷', lat: 36.0997, lon: -112.1069, heading: 330, back: 4200, agl: 700 },
  { name: '優勝美地', lat: 37.7459, lon: -119.5332, heading: 80, back: 6500, agl: 900 },
  { name: '聖母峰', lat: 27.9881, lon: 86.925, heading: 30, back: 9000, agl: 1200 },
];
const COMPASS = ['北', '東北', '東', '東南', '南', '西南', '西', '西北'];
const HOLD = 1; // 平舉多久算準備好（秒）

let world, camera, touch, flight;
const tracker = new WingTracker();
const sound = new Sound();
const tilt = new Tilt();
let chosen = null;
let session = 0; // 每次換畫面就加一，讓還在等的非同步流程知道自己過期了
let viewIndex = 0;
let wings = tracker.update(null, 0);
let pendingFlap = 0; // 鏡頭結果可能在兩格畫面之間到達，先存起來
let steady = 0;
let lastArmsT = 0; // 影像擷取時間
let arrivedT = 0; // 辨識結果到達時間
let hasFlapped = false;

const stage = (name) => (document.body.dataset.stage = name);
const inputMode = (name) => (document.body.dataset.input = name); // camera、tilt、keyboard、touch
const usingCamera = () => document.body.dataset.input === 'camera';

/* ---------- 選地點 ---------- */

function choose(spot, fly = true) {
  chosen = spot;
  $('place-name').textContent = spot.name ?? '這個地方';
  $('place-coord').textContent = `${spot.lat.toFixed(4)}, ${spot.lon.toFixed(4)}`;
  $('chosen').hidden = false;
  $('spots').hidden = true;
  world.pin(spot);
  groundHeight(spot.lat, spot.lon).then(() => chosen === spot && world.pin(spot), () => {});
  if (fly) world.showMap({ ...spot, height: 26000 }, 2);
}

function unchoose() {
  chosen = null;
  $('chosen').hidden = true;
  $('spots').hidden = false;
  world.pin(null);
}

const getJson = async (url) => {
  const res = await fetch(url);
  if (!res.ok) throw new Error(res.status);
  return res.json();
};

async function nameOf(spot) {
  try {
    const q = new URLSearchParams({ lat: spot.lat, lon: spot.lon, format: 'jsonv2', zoom: 14, 'accept-language': 'zh-TW,zh,en' });
    const a = (await getJson(`https://nominatim.openstreetmap.org/reverse?${q}`)).address ?? {};
    const near = a.suburb ?? a.village ?? a.town ?? a.city_district ?? a.municipality;
    spot.name = [...new Set([a.city ?? a.county ?? a.state ?? a.country, near])].filter(Boolean).join(' ');
  } catch {
    try {
      const q = new URLSearchParams({ location: `${spot.lon},${spot.lat}`, langCode: 'zh-TW', f: 'json' });
      const { address: a = {} } = await getJson(`https://geocode.arcgis.com/arcgis/rest/services/World/GeocodeServer/reverseGeocode?${q}`);
      spot.name = [a.Region, a.City || a.District].filter(Boolean).join(' ');
    } catch { /* 查不到地名不影響起飛 */ }
  }
  if (chosen === spot && spot.name) $('place-name').textContent = spot.name;
}

async function find(text) {
  try {
    const q = new URLSearchParams({ q: text, format: 'jsonv2', limit: 6, 'accept-language': 'zh-TW,zh,en' });
    const list = await getJson(`https://nominatim.openstreetmap.org/search?${q}`);
    if (list.length) return list.map((r) => ({ name: r.name || r.display_name.split(',')[0], detail: r.display_name, lat: +r.lat, lon: +r.lon }));
  } catch { /* 換下一個服務 */ }
  const q = new URLSearchParams({ SingleLine: text, f: 'json', maxLocations: 6 });
  const { candidates = [] } = await getJson(`https://geocode.arcgis.com/arcgis/rest/services/World/GeocodeServer/findAddressCandidates?${q}`);
  return candidates.map((c) => ({ name: c.address, detail: '', lat: c.location.y, lon: c.location.x }));
}

function showResults(content) {
  const list = $('results');
  list.hidden = false;
  if (typeof content === 'string') {
    const p = document.createElement('p');
    p.textContent = content;
    return list.replaceChildren(p);
  }
  list.replaceChildren(...content.map((r) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.textContent = r.detail || r.name;
    b.onclick = () => {
      list.hidden = true;
      choose({ name: r.name, lat: r.lat, lon: r.lon });
    };
    const li = document.createElement('li');
    li.append(b);
    return li;
  }));
}

function setupMap() {
  $('spots').append(...SPOTS.map((s) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.textContent = s.name;
    b.onclick = () => choose(s);
    return b;
  }));
  world.onPick((p) => {
    $('results').hidden = true;
    $('query').blur();
    choose(p, false);
    nameOf(p);
  });
  $('search').onsubmit = async (e) => {
    e.preventDefault();
    const text = $('query').value.trim();
    if (!text) return;
    $('query').blur();
    showResults('搜尋中…');
    try {
      const found = await find(text);
      showResults(found.length ? found : `找不到「${text}」，換個寫法試試`);
    } catch {
      showResults('搜尋服務連不上，可以直接在地圖上點選');
    }
  };
  $('query').oninput = () => ($('results').hidden = true);
  $('clear').onclick = unchoose;
  $('go-camera').onclick = () => launch('camera');
  for (const mode of ['tilt', 'keyboard', 'touch']) $(`go-${mode}`).onclick = () => launch(mode);
}

/* ---------- 準備起飛 ---------- */

const TROUBLE = {
  NotAllowedError: ['需要使用鏡頭', '請到「設定 > App > Safari > 相機」選擇允許，再按「再試一次」。影像只在這台裝置上處理，不會上傳。'],
  NotFoundError: ['找不到鏡頭', '這台裝置沒有可用的鏡頭，可以改用觸控飛行。'],
  NotReadableError: ['鏡頭正被占用', '請關閉其他正在使用鏡頭的 App，再試一次。'],
  model: ['姿勢辨識載入失敗', '請確認網路連線後再試一次，或改用觸控飛行。'],
  unsupported: ['這個瀏覽器不能使用鏡頭', '請用 Safari 開啟這個網頁，或改用觸控飛行。'],
  'motion-denied': ['需要使用動作感測器', '請關掉這個分頁再重新打開，詢問「動作與方向」時選擇允許，或改用觸控飛行。'],
  'motion-none': ['讀不到轉動角度', '這台裝置沒有動作感測器，可以改用觸控飛行。'],
};

function say(title, note, retry = false) {
  $('ready-title').textContent = title;
  $('ready-note').textContent = note;
  $('ready-retry').hidden = !retry;
}

function trouble(e) {
  const [title, note] = TROUBLE[e?.name] ?? TROUBLE[e?.message] ?? ['鏡頭無法啟動', '請再試一次，或改用觸控飛行。'];
  camera.stop();
  $('mirror').classList.remove('live');
  say(title, note, true);
}

async function launch(mode) {
  const mine = ++session;
  sound.unlock();
  keepAwake();
  inputMode(mode);
  stage('ready');
  flight = null;
  if (mode !== 'camera') camera.stop();
  tilt.stop();
  $('steady').style.transform = 'scaleX(0)';
  $('mirror').classList.remove('live');
  const arriving = world.launchPoint(chosen).then(async (start) => {
    if (mine === session) await world.diveTo(start);
    return start;
  });
  if (mode === 'camera') {
    if (!(await prepareCamera(mine))) return;
  } else if (mode === 'tilt') {
    if (!(await prepareTilt(mine))) return;
  } else {
    say('飛往起飛點', '');
  }
  const start = await arriving;
  if (mine !== session) return;
  if (mode === 'tilt') {
    await tilt.calibrate((flat, progress) => {
      if (flat) say('把 iPad 立起來一點', '像握方向盤一樣，用雙手拿在面前。');
      else say('拿穩，保持不動', '正在校準，現在的角度就是直飛。');
      $('steady').style.transform = `scaleX(${progress})`;
    });
    $('steady').style.transform = 'scaleX(0)';
    if (mine !== session) return;
  }
  takeOff(start);
}

/** 取得動作感測器；使用者拒絕、裝置沒有感測器或中途取消時回傳 false */
async function prepareTilt(mine) {
  say('雙手拿起 iPad，像握方向盤', '第一次請允許使用「動作與方向」。先在控制中心鎖定螢幕方向，畫面就不會跟著轉。');
  try {
    await tilt.start();
  } catch (e) {
    if (mine === session) trouble(e);
    return false;
  }
  return mine === session;
}

/** 啟動鏡頭並等使用者平舉雙臂；中途取消或失敗時回傳 false */
async function prepareCamera(mine) {
  say('啟動鏡頭', '請允許使用鏡頭。影像只在這台裝置上處理，不會上傳。');
  try {
    const starting = camera.start();
    camera.video.onplaying = () => {
      if (mine !== session) return;
      $('mirror').classList.add('live');
      say('準備辨識動作', '第一次需要下載辨識模型，請稍等一下。先把 iPad 立好，退後約兩公尺。');
    };
    await starting;
  } catch (e) {
    if (mine === session) trouble(e);
    return false;
  }
  if (mine !== session) return false;
  steady = 0;
  tracker.reset();
  await new Promise((ok) => (onSteady = ok));
  return mine === session;
}
let onSteady = null;

function checkReady(arms, t) {
  const dt = Math.min(0.2, t - lastArmsT);
  const level = arms && Math.abs(arms.left) < 28 && Math.abs(arms.right) < 28;
  steady = level ? steady + dt : Math.max(0, steady - dt * 2);
  $('hold').style.transform = `scaleX(${Math.min(1, steady / HOLD)})`;
  if (!arms) say('退後一點，讓兩隻手臂都入鏡', '把 iPad 立在桌上，站在約兩公尺外。');
  else if (!level) say('把雙臂往兩側平舉', '像老鷹張開翅膀一樣。');
  else say('很好，保持住', '');
  if (steady < HOLD) return;
  tracker.calibrate(arms);
  const done = onSteady;
  onSteady = null;
  done();
}

function onArms(arms, t) {
  if (onSteady) checkReady(arms, t);
  else if (flight) {
    wings = tracker.update(arms, t);
    pendingFlap = Math.max(pendingFlap, wings.flap);
  }
  lastArmsT = t;
  arrivedT = performance.now() / 1000;
}

/* ---------- 飛行 ---------- */

function takeOff(start) {
  tracker.reset();
  if (!usingCamera()) tracker.neutral = 0;
  touch.reset();
  flight = new Flight(start);
  hasFlapped = false;
  pendingFlap = 0;
  arrivedT = performance.now() / 1000;
  $('mirror').classList.remove('live');
  $('hold').style.transform = 'scaleX(0)';
  stage('fly');
}

function leave() {
  session++;
  const at = flight ?? chosen;
  flight = null;
  onSteady = null;
  camera.stop();
  tilt.stop();
  $('mirror').classList.remove('live');
  wakeLock?.release().catch(() => {});
  wakeLock = null;
  stage('map');
  unchoose();
  world.showMap({ lat: at.lat, lon: at.lon, height: 60000 }, 1.6);
}

const HOW_TO_FLAP = { camera: '拍動雙臂往前飛', keyboard: '按空白鍵往前飛' };

function describe(w) {
  if (!w.present) return ['看不到翅膀，請站回鏡頭前', true];
  if (!hasFlapped && flight.cruise === null) return [HOW_TO_FLAP[document.body.dataset.input] ?? '按「拍翅」往前飛', false];
  const words = [];
  if (flight.turbo) words.push('Turbo');
  if (w.flapping) words.push('拍翅前進');
  else if (flight.cruise !== null) words.push('定速');
  if (w.lift > 0.05) words.push('上升');
  if (w.lift < -0.05) words.push(w.lift < -0.95 ? '俯衝' : '下降');
  if (Math.abs(w.turn) > 0.08) words.push(w.turn > 0 ? '右轉' : '左轉');
  return [words.join('　') || '滑翔', false];
}

const setText = (el, s) => el.textContent !== s && (el.textContent = s);

function showSwitch(name, on) {
  const value = String(on);
  for (const el of document.querySelectorAll(`[data-switch=${name}]`))
    if (el.getAttribute('aria-pressed') !== value) el.setAttribute('aria-pressed', value);
}

function frame(dt, t) {
  if (!flight) return;
  if (!usingCamera()) {
    wings = tracker.update(touch.arms(dt), t);
    pendingFlap = wings.flap;
  } else if (t - arrivedT > 1) {
    // 鏡頭停住了。用「結果到達」的時間判斷，辨識慢的裝置才不會被當成沒有人
    wings = { ...wings, present: false, flapping: false, flap: 0, lift: 0, turn: 0 };
  }
  if (pendingFlap) {
    hasFlapped = true;
    sound.flap(pendingFlap);
  }
  const { here, ahead } = world.probe(flight);
  flight.update(dt, { ...wings, flap: pendingFlap }, here, ahead);
  pendingFlap = 0;
  world.follow(flight, wings, VIEWS[viewIndex], dt);
  world.adapt(dt);

  setText($('agl'), Math.round(flight.agl).toLocaleString('en'));
  setText($('speed'), Math.round(flight.speed * 3.6).toLocaleString('en'));
  showSwitch('cruise', flight.cruise !== null);
  showSwitch('turbo', flight.turbo);
  setText($('heading'), COMPASS[Math.round(flight.heading / 45) % 8]);
  setText($('degrees'), `${Math.round(flight.heading) % 360}°`);
  const [text, warn] = describe(wings);
  setText($('action'), text);
  $('action').classList.toggle('warn', warn);
}

/* ---------- 其他 ---------- */

let wakeLock = null;
async function keepAwake() {
  // 飛行時不會碰螢幕，要避免 iPad 自動鎖定
  try { wakeLock = await navigator.wakeLock?.request('screen'); } catch { /* 低電量模式可能拒絕 */ }
}
document.addEventListener('visibilitychange', () => {
  if (document.hidden) return;
  if (document.body.dataset.stage === 'map') return;
  keepAwake();
  sound.unlock();
  if (camera.running) camera.video.play().catch(() => {});
});

function fatal(text) {
  $('fatal').textContent = text;
  $('fatal').hidden = false;
}

async function main() {
  if (!window.Cesium) return fatal('3D 引擎載入失敗，請檢查網路後重新整理。');
  try {
    world = new World($('world'), $('credits'));
  } catch (e) {
    console.error(e);
    return fatal('這個瀏覽器無法顯示 3D 畫面，請更新 iPadOS 後用 Safari 開啟。');
  }
  camera = new WingCamera($('video'), $('wings'), {
    onArms,
    onError: (code) => {
      if (document.body.dataset.stage === 'map') return;
      session++;
      flight = null;
      onSteady = null;
      stage('ready');
      trouble(new Error(code));
    },
  });
  touch = new TouchWings($('stick'), $('knob'), { flap: $('flap'), up: $('up'), down: $('down') }, tilt);
  setupMap();
  world.showMap(HOME);

  $('view').onclick = () => {
    viewIndex = (viewIndex + 1) % VIEWS.length;
    $('view').textContent = `視角：${VIEWS[viewIndex].name}`;
  };
  $('cruise').onclick = () => flight?.toggleCruise();
  $('turbo').onclick = () => flight?.toggleTurbo();
  $('center').onclick = () => tilt.wheel.center();
  $('sound').onclick = () => ($('sound').textContent = `聲音：${sound.toggle() ? '關' : '開'}`);
  $('leave').onclick = $('ready-back').onclick = leave;
  $('ready-touch').onclick = () => launch('touch');
  $('ready-retry').onclick = () => launch(document.body.dataset.input);
  addEventListener('keydown', (e) => {
    const { stage: now } = document.body.dataset;
    if (now === 'map' || e.repeat || e.metaKey || e.ctrlKey || e.altKey) return;
    if (e.code === 'Escape') leave();
    else if (now === 'fly' && e.code === 'KeyC') $('cruise').click();
    else if (now === 'fly' && e.code === 'KeyT') $('turbo').click();
    else if (now === 'fly' && e.code === 'KeyV') $('view').click();
    else if (now === 'fly' && e.code === 'KeyM') $('sound').click();
  });
  new MutationObserver(() => {
    touch.active = document.body.dataset.stage === 'fly' && !usingCamera();
  }).observe(document.body, { attributes: true });

  let last = performance.now();
  world.scene.preUpdate.addEventListener(() => {
    const now = performance.now();
    frame(Math.min(0.1, (now - last) / 1000), now / 1000);
    last = now;
  });
  world.loadEagle().catch((e) => console.warn('eagle model', e)); // 沒有模型也能飛
}

if (document.readyState === 'complete') main();
else addEventListener('load', main);
