// 在背景執行緒跑姿勢辨識，畫面才不會卡
const BASE = 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@1.5.0';
const MODEL = 'https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_lite/float16/1/pose_landmarker_lite.task';

let mp, files, model, landmarker;
let delegate = 'GPU';
let misses = 0;
let found = false;

async function create() {
  landmarker = await mp.PoseLandmarker.createFromOptions(files, {
    baseOptions: { modelAssetBuffer: model.slice(), delegate },
    runningMode: 'VIDEO',
    numPoses: 1,
  });
}

async function useCpu() {
  delegate = 'CPU';
  try { landmarker?.close(); } catch { /* 已經壞掉的就算了 */ }
  landmarker = null;
  await create();
}

async function init() {
  mp = await import(`${BASE}/vision_bundle.mjs`);
  const [f, res] = await Promise.all([mp.FilesetResolver.forVisionTasks(`${BASE}/wasm`, true), fetch(MODEL)]);
  if (!res.ok) throw new Error(`model ${res.status}`);
  files = f;
  model = new Uint8Array(await res.arrayBuffer());
  try { await create(); } catch { await useCpu(); }
  postMessage({ type: 'ready', delegate });
}

const ready = init().catch((e) => {
  postMessage({ type: 'error', message: String(e?.message ?? e) });
  throw e;
});
ready.catch(() => {});

onmessage = async ({ data: { bitmap, t } }) => {
  let points = null;
  try {
    await ready;
    points = landmarker.detectForVideo(bitmap, t).landmarks[0] ?? null;
    if (points) found = true;
    // 有些裝置的 GPU 不會報錯、只是永遠偵測不到，改用 CPU 再試一次
    else if (!found && delegate === 'GPU' && ++misses > 150) await useCpu();
  } catch (e) {
    if (delegate === 'GPU' && mp) await useCpu().catch((err) => postMessage({ type: 'error', message: String(err) }));
    else postMessage({ type: 'error', message: String(e?.message ?? e) });
  }
  bitmap.close();
  postMessage({ type: 'pose', points, t });
};
