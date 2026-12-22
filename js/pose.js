// 姿勢辨識本體。平常在 Worker 執行；Worker 不能用時（例如 iPadOS 16）由 camera.js 直接在主執行緒執行
const BASE = 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@1.5.0';
const MODEL = 'https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_lite/float16/1/pose_landmarker_lite.task';

const IN_WORKER = typeof document === 'undefined';

/** 開始載入模型；回傳 detect({ bitmap, t })。post 會收到 ready、error、pose 三種訊息 */
export function startPose(post) {
  let mp, files, factory, model, landmarker;
  let delegate = 'GPU';
  let misses = 0;
  let found = false;

  async function create() {
    // MediaPipe 每次建立後都會清掉 ModuleFactory，而 import() 有快取不會重跑，
    // 不放回去的話，GPU 失敗後改用 CPU 一定會出現「ModuleFactory not set」
    if (IN_WORKER) self.ModuleFactory = factory;
    landmarker = await mp.PoseLandmarker.createFromOptions(files, {
      baseOptions: { modelAssetBuffer: model.slice(), delegate },
      runningMode: 'VIDEO',
      numPoses: 1,
      // 自己給畫布：iPad 版 Chrome 和舊版 Safari 會被誤判成不支援 OffscreenCanvas，
      // MediaPipe 便改用 document，但 Worker 裡沒有 document
      canvas: IN_WORKER ? new OffscreenCanvas(1, 1) : document.createElement('canvas'),
    });
  }

  async function useCpu() {
    delegate = 'CPU';
    try { landmarker?.close(); } catch { /* 已經壞掉的就算了 */ }
    landmarker = null;
    await create();
  }

  async function init() {
    // MediaPipe 連 CPU 模式都要靠 WebGL 讀影像，沒有就不必下載
    if (IN_WORKER && !new OffscreenCanvas(1, 1).getContext('webgl2')) throw new Error('no WebGL in worker');
    mp = await import(`${BASE}/vision_bundle.mjs`);
    const [f, res] = await Promise.all([mp.FilesetResolver.forVisionTasks(`${BASE}/wasm`, IN_WORKER), fetch(MODEL)]);
    if (!res.ok) throw new Error(`model ${res.status}`);
    files = f;
    if (IN_WORKER) factory = (await import(files.wasmLoaderPath)).default;
    model = new Uint8Array(await res.arrayBuffer());
    try { await create(); } catch (e) {
      console.warn('pose: GPU 無法使用，改用 CPU', e);
      await useCpu();
    }
    post({ type: 'ready', delegate });
  }

  const ready = init().catch((e) => {
    post({ type: 'error', message: String(e?.message ?? e) });
    throw e;
  });
  ready.catch(() => {});

  return async ({ bitmap, t }) => {
    let points = null;
    try {
      await ready;
      points = landmarker.detectForVideo(bitmap, t).landmarks[0] ?? null;
      if (points) found = true;
      // 有些裝置的 GPU 不會報錯、只是永遠偵測不到，改用 CPU 再試一次
      else if (!found && delegate === 'GPU' && ++misses > 150) await useCpu();
    } catch (e) {
      if (delegate === 'GPU' && mp) await useCpu().catch((err) => post({ type: 'error', message: String(err) }));
      else post({ type: 'error', message: String(e?.message ?? e) });
    }
    bitmap.close();
    post({ type: 'pose', points, t });
  };
}
