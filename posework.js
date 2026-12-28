// 자세 인식 전용 Worker: 인식이 오래 걸려도 게임 화면이 멈추지 않게 한다 (motionkit.js가 사용)
const CDN = "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14";
const MODEL = k => `https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_${k}/float16/1/pose_landmarker_${k}.task`;
const FAST = 45;   // 1회 인식이 이 시간(ms) 안에 끝나면 충분히 빠르다고 본다
let lm, stamp = 0;

const detect = (m, img) => m.detectForVideo(img, stamp = Math.max(stamp + 1, performance.now())).landmarks;

async function load(numPoses, img) {
  const { FilesetResolver, PoseLandmarker } = await import(CDN + "/vision_bundle.mjs");
  const files = await FilesetResolver.forVisionTasks(CDN + "/wasm");
  const make = async (kind, delegate) => {
    const m = await PoseLandmarker.createFromOptions(files, { baseOptions: { modelAssetPath: MODEL(kind), delegate }, runningMode: "VIDEO", numPoses, ...(delegate === "GPU" && { canvas: new OffscreenCanvas(1, 1) }) });
    for (let i = 0; i < 3; i++) detect(m, img);
    const ms = Array.from({ length: 6 }, () => { const t = performance.now(); detect(m, img); return performance.now() - t; }).sort((a, b) => a - b)[3];
    return { m, ms, name: kind + " " + delegate };
  };
  // 정확한 모델이 느리면 가벼운 모델로 바꾼다. CPU를 먼저 쓰고 GPU는 확실히(30% 이상) 빠를 때만 고른다:
  // 폰 CPU는 처음엔 느린 코어에서 재어지기도 하고(S10: 46ms 또는 88ms), GPU는 게임 화면 그리기와 겹치면 화면까지 느려진다
  let best = await make("full", "GPU").catch(() => make("full", "CPU"));
  if (best.ms > FAST) {
    const cpu = await make("lite", "CPU").catch(() => null);
    if (cpu) { best.m.close(); best = cpu; }
    if (best.ms > FAST) {
      const gpu = await make("lite", "GPU").catch(() => null);
      if (gpu) { const win = gpu.ms < best.ms * .7; (win ? best : gpu).m.close(); if (win) best = gpu; }
    }
  }
  lm = best.m;
  return `${best.name} ${best.ms.toFixed(0)}ms`;
}

onmessage = async ({ data: { load: n, players, img }, ports: [port] }) => {
  try {
    port.postMessage({ r: n ? await load(n, img) : players ? await lm.setOptions({ numPoses: players }) : detect(lm, img) });
  } catch (e) { port.postMessage({ err: e.message || String(e) }); }
  finally { img?.close(); }
};
