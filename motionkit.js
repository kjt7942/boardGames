// 몸동작 게임 공용 모듈: 카메라 + 자세 인식(MediaPipe) + 메뉴/소리. 영상은 기기 안에서만 처리하고 전송하지 않는다.
const CDN = "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14";
const MODEL = "https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_lite/float16/1/pose_landmarker_lite.task";
const CSS = `html,body{margin:0;height:100%;background:#111;color:#fff;font-family:sans-serif;overflow:hidden}
canvas{width:100%;height:100%;object-fit:contain;display:block}
#menu{position:fixed;inset:0;display:flex;flex-direction:column;gap:14px;align-items:center;justify-content:center;background:#000b;text-align:center;padding:16px;box-sizing:border-box;overflow:auto}
#menu h2{margin:0;font-size:30px}#msg{font-size:18px;line-height:1.5}
#menu button{font-size:22px;padding:14px 30px;border:0;border-radius:40px;background:#fc3;color:#222}
#menu a{color:#cde;margin:0 8px}
#quit{position:fixed;right:12px;bottom:12px;width:48px;height:48px;border:0;border-radius:50%;background:#0008;color:#fff;font-size:22px;display:none}`;

let ac;
export function beep(freqs, len = .1, type = "triangle", vol = .2) {
  if (!ac) return;
  [].concat(freqs).forEach((f, i) => {
    const o = ac.createOscillator(), g = ac.createGain(), t = ac.currentTime + i * len;
    o.type = type; o.frequency.value = f;
    g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(.001, t + len);
    o.connect(g).connect(ac.destination); o.start(t); o.stop(t + len);
  });
}

// 외곽선 있는 글자
export function label(g, s, x, y, size, color = "#fff", align = "center") {
  g.font = `bold ${size}px sans-serif`; g.textAlign = align; g.textBaseline = "middle";
  g.lineJoin = "round"; g.lineWidth = size * .18; g.strokeStyle = "#000c";
  g.strokeText(s, x, y); g.fillStyle = color; g.fillText(s, x, y);
}

/* game: { title, help, start(players, now, W, H), draw(g, W, H, slots, now, dt) -> 끝나면 결과 문구 }
   slots[i] = i번 참가자의 관절 33개 [{x,y,v}] (거울 좌표, 픽셀) 또는 null */
export function run(game) {
  document.head.insertAdjacentHTML("beforeend", `<style>${CSS}</style>`);
  document.body.innerHTML = `<canvas></canvas><video playsinline muted hidden></video><button id="quit" aria-label="그만하기">✕</button>
<div id="menu"><h2>${game.title}</h2><div id="msg">${game.help}</div>
<button data-n="1">1인</button><button data-n="2">2인 대결 (왼쪽 vs 오른쪽)</button>
<div><a href="../balloon/">🎈 풍선</a><a href="../wallfit/">🧱 벽 통과</a><a href="../fruit/">🍎 과일</a></div></div>`;
  const $ = s => document.querySelector(s), c = $("canvas"), v = $("video"), g = c.getContext("2d");
  const menu = $("#menu"), msg = $("#msg"), quit = $("#quit");
  let lm, busy = false, playing = false, players = 1, people = [], lastV = -1, lastDet = 0, fps = 0, prev = 0, ready = 0, tick = 0;

  async function setup() {
    if (!v.srcObject) {
      msg.textContent = "카메라 켜는 중…";
      if (!navigator.mediaDevices) throw Error("이 브라우저에서는 카메라를 쓸 수 없어요. Chrome으로 열어주세요.");
      v.srcObject = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "user", width: { ideal: 1280 }, height: { ideal: 720 } } });
      await v.play();
    }
    if (!lm) {
      msg.textContent = "동작 인식 불러오는 중… (처음엔 조금 걸려요)";
      const { FilesetResolver, PoseLandmarker } = await import(CDN + "/vision_bundle.mjs");
      const files = await FilesetResolver.forVisionTasks(CDN + "/wasm");
      const make = delegate => PoseLandmarker.createFromOptions(files, { baseOptions: { modelAssetPath: MODEL, delegate }, runningMode: "VIDEO", numPoses: 2 });
      lm = await make("GPU").catch(() => make("CPU"));
    }
  }
  function stop(text) {
    playing = false; menu.style.display = "flex"; quit.style.display = "none"; msg.textContent = text;
  }
  quit.onclick = () => stop("그만했어요. 다시 해볼까요?");
  menu.querySelectorAll("button").forEach(b => b.onclick = async () => {
    if (busy) return; busy = true;
    try {
      ac ??= new AudioContext(); ac.resume();
      document.documentElement.requestFullscreen?.().catch(() => {});
      await setup();
      navigator.wakeLock?.request("screen").catch(() => {});
      players = +b.dataset.n; menu.style.display = "none"; quit.style.display = "block";
      ready = 0; playing = "ready";
    } catch (e) {
      msg.textContent = e.name === "NotAllowedError" ? "카메라 권한이 필요해요. 주소창 왼쪽 아이콘에서 카메라를 허용해 주세요." : "시작 실패: " + e.message;
    } finally { busy = false; }
  });

  // 참가자 배정: 1인은 가장 크게 잡힌 사람, 2인은 화면 왼쪽/오른쪽 절반
  function slots(W) {
    const size = p => Math.hypot(p[11].x - p[12].x, p[11].y - p[12].y);
    const big = [...people].sort((a, b) => size(b) - size(a));
    if (players === 1) return [big[0] || null];
    const left = p => (p[11].x + p[12].x) / 2 < W / 2;
    return [big.find(left) || null, big.find(p => !left(p)) || null];
  }
  function frame(now) {
    requestAnimationFrame(frame);
    if (!lm || v.readyState < 2) return;
    const W = v.videoWidth, H = v.videoHeight, dt = Math.min((now - prev) / 1000, .05); prev = now;
    if (c.width !== W || c.height !== H) { c.width = W; c.height = H; }
    if (v.currentTime !== lastV) {
      lastV = v.currentTime;
      people = lm.detectForVideo(v, now).landmarks.map(p => p.map(q => ({ x: (1 - q.x) * W, y: q.y * H, v: q.visibility ?? 1 })));
      fps = fps * .9 + 100 / Math.max(now - lastDet, 1); lastDet = now;
    }
    g.save(); g.translate(W, 0); g.scale(-1, 1); g.drawImage(v, 0, 0, W, H); g.restore();
    if (playing === "ready") {               // 모두 자리를 잡으면 3초 센 뒤 시작
      const s = slots(W), U = Math.min(W, H), ok = s.every(p => p && p[11].v > .5 && p[12].v > .5);
      if (players === 2) { g.fillStyle = "#fff8"; g.fillRect(W / 2 - 2, 0, 4, H); }
      if (!ok) {
        ready = 0;
        s.forEach((p, i) => label(g, p ? "준비 완료 👍" : "여기에 서주세요", (i + .5) * W / players, H * .5, Math.min(U * .08, W / players * .09), p ? "#8f8" : "#fff"));
      } else {
        if (!ready) { ready = now; tick = 4; }
        const left = 3 - Math.floor((now - ready) / 1000);
        if (left < tick) { tick = left; beep(left > 0 ? 440 : 880, .15); }
        if (left > 0) { label(g, "뒤로 물러나 준비하세요", W / 2, H * .2, Math.min(U * .07, W * .06)); label(g, left, W / 2, H * .5, U * .3, "#fe5"); }
        else { playing = true; game.start(players, now, W, H); }
      }
    }
    if (playing === true) {
      const end = game.draw(g, W, H, slots(W), now, dt);
      if (end) { beep([523, 659, 784, 1047], .14); stop(end); }
    }
    label(g, `인식 ${Math.round(fps)}fps · ${people.length}명`, W / 2, H * .975, Math.min(W, H) * .028);
  }
  requestAnimationFrame(frame);
}
export const versus = s => s.length === 1 ? `점수: ${s[0]}점`
  : `왼쪽 ${s[0]} : ${s[1]} 오른쪽 — ${s[0] === s[1] ? "무승부!" : s[0] > s[1] ? "왼쪽 승리! 🎉" : "오른쪽 승리! 🎉"}`;
