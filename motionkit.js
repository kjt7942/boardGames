// 몸동작 게임 공용 모듈: 카메라 + 자세 인식(MediaPipe) + 메뉴/소리. 영상은 기기 안에서만 처리하고 전송하지 않는다.
const CSS = `html,body{margin:0;height:100%;background:#111;color:#fff;font-family:sans-serif;overflow:hidden}
canvas{width:100%;height:100%;object-fit:contain;display:block}
#menu{position:fixed;inset:0;display:flex;flex-direction:column;gap:14px;align-items:center;justify-content:center;background:#000b;text-align:center;padding:16px;box-sizing:border-box;overflow:auto}
#menu h2{margin:0;font-size:30px}#msg{font-size:18px;line-height:1.5}
#menu button{font-size:22px;padding:14px 30px;border:0;border-radius:40px;background:#fc3;color:#222}
#menu a{color:#cde;margin:0 8px}
#quit{position:fixed;right:12px;bottom:12px;width:48px;height:48px;border:0;border-radius:50%;background:#0008;color:#fff;font-size:22px;display:none}`;

// 흔들림 보정(One Euro 필터): 가만히 있으면 강하게 눌러 주고, 빠르게 움직이면 바로 따라간다
export function smooth(old, p, dt, unit, base) {
  const k = hz => 1 / (1 + 1 / (2 * Math.PI * hz * dt));
  return p.map((q, i) => {
    const o = old?.[i]; if (!o) return { ...q, dx: 0, dy: 0 };
    const sure = q.v < .5 ? .7 : 1, kd = k(5);       // 잘 안 보이는 관절은 덜 믿는다
    const dx = o.dx + kd * ((q.x - o.x) / unit / dt - o.dx), dy = o.dy + kd * ((q.y - o.y) / unit / dt - o.dy);
    const a = k((base + 60 * Math.max(0, Math.hypot(dx, dy) - .15)) * sure);
    return { x: o.x + a * (q.x - o.x), y: o.y + a * (q.y - o.y), v: o.v + .5 * (q.v - o.v), dx, dy };
  });
}

// 인식 기록(시간순 [{t, people}])에서 시각 t의 관절 위치를 앞뒤 기록 사이로 계산한다. 사람마다 from = 직전 기록의 같은 사람
export function poseAt(log, t) {
  const i = log.findIndex(s => s.t >= t);
  if (i < 0) return log.at(-1)?.people || [];
  const b = log[i], a = log[i - 1], u = a ? Math.max(0, (t - a.t) / (b.t - a.t)) : 1;
  return b.people.map(p => a && p.from ? p.map((q, k) => { const o = p.from[k]; return { ...q, x: o.x + (q.x - o.x) * u, y: o.y + (q.y - o.y) * u }; }) : p);
}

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
<div><a href="../">🏠 보드게임즈</a><a href="../balloon/">🎈 풍선</a><a href="../wallfit/">🧱 벽 통과</a><a href="../fruit/">🍎 과일</a></div></div>`;
  const $ = s => document.querySelector(s), c = $("canvas"), v = $("video"), g = c.getContext("2d");
  const menu = $("#menu"), msg = $("#msg"), quit = $("#quit");
  let worker, loaded = false, pending = false, busy = false, playing = false, players = 1, people = [], lastV = -1, lastDet = 0, live = [], frames = [], log = [], pool = [], lag = 100, fps = 0, prev = 0, ready = 0, tick = 0;

  // 인식은 posework.js(Worker)에 맡기고 답을 기다린다
  const ask = (m, img) => new Promise((ok, no) => {
    const { port1, port2 } = new MessageChannel();
    port1.onmessage = ({ data }) => { port1.close(); data.err ? no(Error(data.err)) : ok(data.r); };
    worker.postMessage({ ...m, img }, img ? [port2, img] : [port2]);
  });
  async function detect(now, W, H) {          // now = 이 장면이 찍힌 시각
    pending = true;
    try {
      const found = await ask({}, await createImageBitmap(v));
      if (v.videoWidth !== W) return;           // 기다리는 동안 화면이 회전했으면 버린다
      people = track(found.map(p => p.map(q => ({ x: (1 - q.x) * W, y: q.y * H, v: q.visibility ?? 1 }))), W, H, (now - lastDet) / 1000);
      fps = fps * .9 + 100 / Math.max(now - lastDet, 1); lastDet = now;
      // 화면 지연 = 직전 장면이 찍힌 뒤 이번 결과가 나올 때까지. 그래야 두 결과 사이의 위치를 계산할 수 있다
      if (log.length) { const need = Math.min(performance.now() - log.at(-1).t, 350); lag += (need - lag) * (need > lag ? .5 : .05); }
      log.push({ t: now, people });
    } catch (e) { console.error("자세 인식 실패", e); }
    finally { pending = false; }
  }
  // 같은 사람을 이어서 추적하며 보정
  function track(found, W, H, dt) {
    const c = p => ({ x: (p[11].x + p[12].x) / 2, y: (p[11].y + p[12].y) / 2 }), U = Math.min(W, H), rest = [...people];
    return found.map(p => {
      const a = c(p), d = rest.map(o => { const b = c(o); return Math.hypot(a.x - b.x, a.y - b.y); }), i = d.indexOf(Math.min(...d));
      const old = i >= 0 && d[i] < U * .35 && dt < .5 ? rest.splice(i, 1)[0] : null;
      const q = smooth(old, p, Math.max(dt, .005), U, players === 1 ? 1.4 : 1);
      q.from = old;
      return q;
    });
  }
  const full = () => document.fullscreenElement || document.documentElement.requestFullscreen?.().catch(() => {});
  c.onclick = full;      // 전체 화면이 풀렸으면 화면을 눌러 다시 켠다
  const release = () => { v.srcObject?.getTracks().forEach(t => t.stop()); v.srcObject = null; };
  // 화면을 벗어나면 카메라를 끈다: 안 그러면 뒤에 남은 탭이 카메라를 잡고 있어 다른 게임에서 켜지지 않는다
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden || !v.srcObject) return;
    release(); if (playing) stop("화면을 벗어나서 멈췄어요. 다시 해볼까요?");
  });
  async function setup() {
    if (!v.srcObject) {
      msg.textContent = "카메라 켜는 중…";
      if (!navigator.mediaDevices) throw Error("이 브라우저에서는 카메라를 쓸 수 없어요. Chrome으로 열어주세요.");
      v.srcObject = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "user", width: { ideal: 1280 }, height: { ideal: 720 } } });
      // 다른 탭이 카메라를 잡고 있으면 허가는 나도 영상이 안 들어온다
      const slow = new Promise((_, no) => setTimeout(() => no(Error("카메라가 응답하지 않아요. 카메라를 쓰는 다른 탭이나 앱을 닫고 다시 눌러주세요.")), 8000));
      try { await Promise.race([v.play(), slow]); } catch (e) { release(); throw e; }
    }
    full();              // 카메라 권한 창이 전체 화면을 풀 수 있고 터치 한 번에 한 번만 켤 수 있어서, 카메라가 켜진 뒤에 요청한다
    if (!loaded) {
      msg.textContent = "동작 인식 불러오는 중… (처음엔 조금 걸려요)";
      worker?.terminate(); worker = new Worker(new URL("posework.js", import.meta.url));
      const broken = new Promise((_, no) => worker.onerror = () => no(Error("동작 인식을 불러오지 못했어요.")));
      console.info("자세 인식:", await Promise.race([ask({ load: players }, await createImageBitmap(v)), broken]));
      loaded = true;
    }
    await ask({ players });   // 1명일 때만 엔진 자체 흔들림 보정이 켜진다
  }
  function stop(text) {
    playing = false; menu.style.display = "flex"; quit.style.display = "none"; msg.textContent = text;
  }
  quit.onclick = () => stop("그만했어요. 다시 해볼까요?");
  menu.querySelectorAll("button").forEach(b => b.onclick = async () => {
    if (busy) return; busy = true;
    try {
      ac ??= new AudioContext(); ac.resume();
      players = +b.dataset.n; people = []; reset();
      await setup();
      navigator.wakeLock?.request("screen").catch(() => {});
      menu.style.display = "none"; quit.style.display = "block";
      ready = 0; playing = "ready";
    } catch (e) {
      msg.textContent = e.name === "NotAllowedError" ? "카메라 권한이 필요해요. 주소창 왼쪽 아이콘에서 카메라를 허용해 주세요." : "시작 실패: " + e.message;
    } finally { busy = false; }
  });

  // 참가자 배정: 1인은 가장 크게 잡힌 사람, 2인은 화면 왼쪽/오른쪽 절반
  function slots(W) {
    const size = p => Math.hypot(p[11].x - p[12].x, p[11].y - p[12].y);
    const big = [...live].sort((a, b) => size(b) - size(a));
    if (players === 1) return [big[0] || null];
    const left = p => (p[11].x + p[12].x) / 2 < W / 2;
    return [big.find(left) || null, big.find(p => !left(p)) || null];
  }
  function reset() { pool.push(...frames.map(f => f.c)); frames = []; log = []; }
  // 카메라 장면을 잠깐 모아 두었다가, 그 장면의 관절 위치를 알게 되면 함께 보여준다(점이 손에 붙어 있게)
  function show(now, W, H) {
    if (v.currentTime !== lastV) {
      lastV = v.currentTime;
      const s = pool.pop() || document.createElement("canvas");
      if (s.width !== W || s.height !== H) { s.width = W; s.height = H; }
      s.getContext("2d").drawImage(v, 0, 0, W, H); frames.push({ t: now, c: s });
      if (!pending) detect(now, W, H);
    }
    const last = log.at(-1)?.t ?? 0, T = now - last < 500 ? Math.min(now - lag, last) : now - lag;   // 인식이 끊기면 영상만이라도 계속
    while (frames.length > 1 && (frames[1].t <= T || frames.length > 20)) pool.push(frames.shift().c);
    if (!frames.length) return;
    while (log.length > 1 && log[1].t < frames[0].t) { log.shift(); log[0].people.forEach(p => p.from = null); }   // 지난 기록은 버린다
    live = poseAt(log, frames[0].t);
    g.save(); g.translate(W, 0); g.scale(-1, 1); g.drawImage(frames[0].c, 0, 0, W, H); g.restore();
  }
  function frame(now) {
    requestAnimationFrame(frame);
    if (!loaded || busy || v.readyState < 2) return;
    const W = v.videoWidth, H = v.videoHeight, dt = Math.min((now - prev) / 1000, .05); prev = now;
    if (c.width !== W || c.height !== H) { c.width = W; c.height = H; people = []; reset(); }
    show(now, W, H);
    if (playing === "ready") {               // 모두 자리를 잡으면 3초 센 뒤 시작
      if (document.fullscreenEnabled && !document.fullscreenElement) label(g, "화면을 누르면 전체 화면", W / 2, H * .88, Math.min(W, H) * .05, "#8cf");
      const s = slots(W), U = Math.min(W, H), ok = s.every(p => p && p[11].v > .5 && p[12].v > .5);
      if (players === 2) { g.fillStyle = "#fff8"; g.fillRect(W / 2 - 2, 0, 4, H); }
      if (!ok) {
        ready = 0;
        s.forEach((p, i) => label(g, p ? "준비 완료 👍" : "여기에 서주세요", (i + .5) * W / players, H * .5, Math.min(U * .08, W / players * .09), p ? "#8f8" : "#fff"));
      } else {
        if (!ready) { ready = now; tick = 4; }
        const left = 3 - Math.floor((now - ready) / 1000);
        if (left < tick) { tick = left; beep(left > 0 ? 440 : 880, .15); }
        if (left > 0) { label(g, H > W ? "가로로 돌리면 더 넓어요" : "뒤로 물러나 준비하세요", W / 2, H * .2, Math.min(U * .07, W * .06)); label(g, left, W / 2, H * .5, U * .3, "#fe5"); }
        else { playing = true; game.start(players, now, W, H); }
      }
    }
    if (playing === true) {
      const end = game.draw(g, W, H, slots(W), now, dt);
      if (end) { beep([523, 659, 784, 1047], .14); stop(end); }
    }
    label(g, `인식 ${Math.round(fps)}fps · ${live.length}명`, W / 2, H * .975, Math.min(W, H) * .028);
  }
  requestAnimationFrame(frame);
}
export const versus = s => s.length === 1 ? `점수: ${s[0]}점`
  : `왼쪽 ${s[0]} : ${s[1]} 오른쪽 — ${s[0] === s[1] ? "무승부!" : s[0] > s[1] ? "왼쪽 승리! 🎉" : "오른쪽 승리! 🎉"}`;
