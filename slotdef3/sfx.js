/* 슬롯 디펜스 3 효과음: sfx/<name>.mp3 (CC0, sfx/CREDITS.md). 소리 설정은 boardGames 공용 bgSnd. */
(function () {
  "use strict";
  const NAMES = "tap lock ready spin_start spin_stop merge relic coin wave_start boss_roar melee_hit arrow fire_cast fire_boom heal enemy_hit enemy_die enemy_die_big unit_die base_hit ok bad victory defeat".split(" ");
  const base = new URL("./sfx/", document.currentScript ? document.currentScript.src : location.href);
  const buffers = {}, last = {};
  const VOL = .7, MAX_VOICES = 10, COOLDOWN = 40;
  let ctx = null, voices = 0;
  const enabled = () => { try { return localStorage.getItem("bgSnd") !== "0"; } catch (_) { return true; } };
  function init() {
    if (!ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return false;
      ctx = new AC();
      NAMES.forEach(n => fetch(new URL(n + ".mp3", base))
        .then(r => r.ok ? r.arrayBuffer() : Promise.reject())
        .then(d => new Promise((ok, no) => ctx.decodeAudioData(d, ok, no)))
        .then(b => { buffers[n] = b; })
        .catch(() => { }));
    }
    if (ctx.state === "suspended") ctx.resume().catch(() => { });
    return true;
  }
  // 첫 입력에서 오디오를 열고 파일을 미리 읽는다.
  ["pointerdown", "keydown", "touchend"].forEach(t => document.addEventListener(t, () => { try { init(); } catch (_) { } }, true));
  window.S3SFX = {
    // 재생을 맡았으면 true, 파일이 아직 없으면 false(기존 소리로 대체).
    play(name, vol = 1, rate = 1) {
      if (NAMES.indexOf(name) < 0) return false;
      if (!enabled()) return true;
      try {
        if (!init() || !buffers[name]) return false;
        const now = Date.now();
        if ((last[name] || 0) + COOLDOWN > now || voices >= MAX_VOICES) return true;
        const src = ctx.createBufferSource(), gain = ctx.createGain();
        src.buffer = buffers[name];
        src.playbackRate.value = rate * (1 + (Math.random() * .08 - .04));
        gain.gain.value = Math.max(0, Math.min(1, vol)) * VOL;
        src.connect(gain); gain.connect(ctx.destination);
        last[name] = now; voices++;
        src.onended = () => { voices--; };
        src.start();
        return true;
      } catch (_) { return false; }
    }
  };
})();
