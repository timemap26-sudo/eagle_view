// CesiumJS 場景：衛星圖、地形、老鷹模型、鏡頭
import { createTerrain, groundHeight, groundHeightNow } from './terrain.js';
import { move } from './flight.js';
import { Buildings } from './buildings.js';

const ESRI = 'https://server.arcgisonline.com/ArcGIS/rest/services';
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const rad = (d) => (d * Math.PI) / 180;

/** 三種視角：鏡頭在老鷹後方 back、上方 up 公尺，俯角 pitch，跟著傾斜的比例 roll */
export const VIEWS = [
  { name: '跟隨', back: 4.5, up: 2.5, pitch: -23, roll: 0.5, eagle: true },
  { name: '鷹眼', back: 0, up: 0, pitch: -17, roll: 0.85, eagle: false },
  { name: '俯瞰', back: 2.2, up: 8.5, pitch: -72, roll: 0, eagle: true },
];

export class World {
  constructor(container, credits) {
    const C = (this.C = window.Cesium);
    C.Ion.defaultAccessToken = undefined;
    const layer = (path, opts) =>
      new C.UrlTemplateImageryProvider({ url: `${ESRI}/${path}/MapServer/tile/{z}/{y}/{x}?blankTile=false`, ...opts });

    this.widget = new C.CesiumWidget(container, {
      baseLayer: new C.ImageryLayer(layer('World_Imagery', {
        maximumLevel: 19,
        credit: new C.Credit('衛星影像：Esri, Maxar, Earthstar Geographics, GIS User Community', true),
      }), { brightness: 1.12, gamma: 1.25 }),
      terrainProvider: createTerrain(C),
      creditContainer: credits,
      scene3DOnly: true,
      msaaSamples: 2,
      useBrowserRecommendedResolution: true,
    });
    const { scene } = this.widget;
    this.scene = scene;
    this.labels = scene.imageryLayers.addImageryProvider(
      layer('Reference/World_Boundaries_and_Places', { maximumLevel: 16 }));

    // 高解析螢幕給清楚一點的畫面，跑不動時由 adapt() 自動降低
    this.scale = Math.min(window.devicePixelRatio || 1, 1.5);
    this.widget.resolutionScale = this.scale;
    this.slow = 0;

    scene.globe.tileCacheSize = 160;
    scene.globe.depthTestAgainstTerrain = true;
    this.widget.clock.shouldAnimate = false;

    const ctl = scene.screenSpaceCameraController;
    ctl.enableTilt = false; // 選地點時當成平面地圖用，不要歪掉
    ctl.enableLook = false;
    ctl.minimumZoomDistance = 400;
    ctl.maximumZoomDistance = 2.4e7;

    this.buildings = new Buildings(C, scene);
    this.widget.creditDisplay.addStaticCredit(
      new C.Credit('建物：© OpenStreetMap contributors、Overture Maps Foundation', true));

    this.pins = scene.primitives.add(new C.PointPrimitiveCollection());
    this.wing = { l: 8, r: 8, vl: 0, vr: 0 };
  }

  async loadEagle() {
    const C = this.C;
    this.eagle = await C.Model.fromGltfAsync({ url: 'assets/eagle.glb', show: false, shadows: C.ShadowMode.DISABLED });
    this.scene.primitives.add(this.eagle);
    this.eagle.readyEvent.addEventListener(() => (this.eagleReady = true));
  }

  onPick(fn) {
    const C = this.C;
    new C.ScreenSpaceEventHandler(this.scene.canvas).setInputAction(({ position }) => {
      if (!this.picking) return;
      const ray = this.scene.camera.getPickRay(position);
      const hit = ray && this.scene.globe.pick(ray, this.scene);
      if (!hit) return;
      const g = C.Cartographic.fromCartesian(hit);
      fn({ lat: C.Math.toDegrees(g.latitude), lon: C.Math.toDegrees(g.longitude) });
    }, C.ScreenSpaceEventType.LEFT_CLICK);
  }

  /** 進入選地點模式，像一般地圖一樣由上往下看 */
  showMap({ lat, lon, height }, duration = 0) {
    this.picking = true;
    this.labels.show = true;
    this.buildings.hide();
    if (this.eagle) this.eagle.show = false;
    this.setSun(lon);
    this.scene.screenSpaceCameraController.enableInputs = true;
    const view = {
      destination: this.C.Cartesian3.fromDegrees(lon, lat, height),
      orientation: { heading: 0, pitch: -Math.PI / 2, roll: 0 },
    };
    if (duration) this.scene.camera.flyTo({ ...view, duration });
    else this.scene.camera.setView(view);
  }

  pin(p) {
    const C = this.C;
    this.pins.removeAll();
    if (!p) return;
    this.pins.add({
      position: C.Cartesian3.fromDegrees(p.lon, p.lat, (groundHeightNow(p.lat, p.lon) ?? 0) + 20),
      pixelSize: 18,
      color: C.Color.fromCssColorString('#f2a91e'),
      outlineColor: C.Color.fromCssColorString('#17130f'),
      outlineWidth: 4,
      disableDepthTestDistance: Infinity,
    });
  }

  /** 讓當地大約是上午十點，光線與天空才漂亮 */
  setSun(lon) {
    const d = new Date(Date.UTC(new Date().getUTCFullYear(), 5, 1, 10));
    d.setUTCMinutes(d.getUTCMinutes() - lon * 4);
    this.widget.clock.currentTime = this.C.JulianDate.fromDate(d);
  }

  /** 算出起飛點：在目標後方一段距離、面向目標 */
  async launchPoint({ lat, lon, heading = 0, back = 1700, agl = 800 }) {
    const start = move(lat, lon, heading + 180, back);
    const heights = await Promise.all([groundHeight(lat, lon), groundHeight(start.lat, start.lon)].map((p) => p.catch(() => 0)));
    return { ...start, heading, alt: Math.max(...heights) + agl };
  }

  /** 從地圖俯衝到起飛點 */
  diveTo(start) {
    this.picking = false;
    this.pin(null);
    this.labels.show = false;
    this.setSun(start.lon);
    this.scene.screenSpaceCameraController.enableInputs = false;
    const { C, scene } = this;
    return new Promise((done) => {
      scene.camera.flyTo({
        destination: C.Cartesian3.fromDegrees(start.lon, start.lat, start.alt),
        orientation: { heading: rad(start.heading), pitch: rad(VIEWS[0].pitch), roll: 0 },
        duration: 3.2,
        complete: done,
        cancel: done,
      });
    });
  }

  /** 腳下的地面、前方三秒內最高的地面或屋頂 */
  probe(f) {
    const here = this.#surface(f.lat, f.lon) ?? this.lastGround ?? 0;
    this.lastGround = here;
    let ahead = Math.max(here, this.buildings.roof(f.lat, f.lon));
    for (const s of [0.35, 0.7, 1.1, 1.5, 2.2, 3]) {
      const p = move(f.lat, f.lon, f.heading, Math.max(f.speed, 20) * s);
      ahead = Math.max(ahead, this.#surface(p.lat, p.lon) ?? 0, this.buildings.roof(p.lat, p.lon));
    }
    return { here, ahead };
  }

  #surface(lat, lon) {
    const drawn = this.scene.globe.getHeight(this.C.Cartographic.fromDegrees(lon, lat));
    const data = groundHeightNow(lat, lon);
    return drawn === undefined ? data : data === undefined ? drawn : Math.max(drawn, data);
  }

  follow(f, wings, view, dt) {
    const { C, scene } = this;
    this.buildings.update(f, dt);
    const pos = C.Cartesian3.fromDegrees(f.lon, f.lat, f.alt);
    const heading = rad(f.heading);
    const enu = C.Transforms.eastNorthUpToFixedFrame(pos);
    const back = new C.Cartesian3(-Math.sin(heading) * view.back, -Math.cos(heading) * view.back, view.up);
    const tilt = clamp(f.vs / 25, -6, 6); // 上升時微微抬頭
    scene.camera.setView({
      destination: C.Matrix4.multiplyByPoint(enu, back, new C.Cartesian3()),
      orientation: { heading, pitch: rad(view.pitch + (view.roll ? tilt : 0)), roll: rad(f.roll * view.roll) },
    });

    if (!this.eagle) return;
    this.eagle.show = view.eagle;
    if (!view.eagle || !this.eagleReady) return;
    const hpr = new C.HeadingPitchRoll(heading - Math.PI / 2, rad(clamp(f.vs / 6, -28, 22)), rad(f.roll));
    C.Transforms.headingPitchRollToFixedFrame(pos, hpr, undefined, undefined, this.eagle.modelMatrix);
    this.#flapWings(wings, dt);
  }

  /** 翅膀直接跟著使用者的手臂；外段慢半拍，看起來比較像羽毛在推空氣 */
  #flapWings(wings, dt) {
    const w = this.wing;
    const k = 1 - Math.exp(-dt / 0.05);
    const lag = 1 - Math.exp(-dt / 0.11);
    for (const [side, key, s] of [['left', 'l', 1], ['right', 'r', -1]]) {
      const goal = wings.present ? wings[side] : 8;
      w[key] += (goal - w[key]) * k;
      w[`v${key}`] += (w[key] - w[`v${key}`]) * lag;
      const a = clamp(w[key], -50, 58);
      const bend = clamp((w[`v${key}`] - w[key]) * 1.1, -38, 38);
      const fold = clamp((-w[key] - 45) / 30, 0, 1); // 手完全放下就收翅俯衝
      this.#node(`${side}Inner`, [s * 0.09, 0.05, 0.02], s * (a * 0.8 * (1 - fold * 0.6)), s * fold * 38);
      this.#node(`${side}Outer`, [s * 0.58, 0, 0], s * (a * 0.22 + bend), s * fold * 42);
    }
  }

  #node(name, t, flap, sweep) {
    const C = this.C;
    const r = C.Matrix3.multiply(C.Matrix3.fromRotationZ(rad(flap)), C.Matrix3.fromRotationY(rad(sweep)), new C.Matrix3());
    this.eagle.getNode(name).matrix = C.Matrix4.fromRotationTranslation(r, new C.Cartesian3(...t));
  }

  /** 連續幾秒低於 26fps 就降低解析度，讓舊 iPad 也順 */
  adapt(dt) {
    this.slow = clamp(this.slow + (dt > 1 / 26 ? dt : -dt), 0, 4);
    if (this.slow < 3 || this.scale <= 0.8) return;
    this.slow = 0;
    this.buildings.limit = 5;
    this.scale = Math.max(0.8, this.scale - 0.25);
    this.widget.resolutionScale = this.scale;
    this.scene.globe.maximumScreenSpaceError = 2.6;
  }
}
