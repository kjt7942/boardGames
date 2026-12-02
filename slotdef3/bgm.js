/* 슬롯 디펜스 3 배경음악: bgm/<key>.mp3, 소리 설정은 boardGames 공용 bgSnd. */
(function () {
  "use strict";
  const VOL = .4;
  const base = new URL("./bgm/", document.currentScript ? document.currentScript.src : location.href);
  let audio = null, key = null;
  const enabled = () => { try { return localStorage.getItem("bgSnd") !== "0"; } catch (_) { return true; } };
  function sync() {
    if (!audio) return;
    if (!enabled() || document.hidden) audio.pause();
    else if (audio.paused) audio.play().catch(() => {});
  }
  // 자동재생 차단과 소리 켜기/끄기 버튼 모두 다음 입력 때 반영한다.
  ["click", "keydown", "touchend"].forEach(t => document.addEventListener(t, () => setTimeout(sync, 0), true));
  document.addEventListener("visibilitychange", sync);
  window.addEventListener("storage", e => { if (e.key === "bgSnd") sync(); });
  window.S3BGM = {
    play(name) {
      try {
        if (name !== key) {
          if (audio) audio.pause();
          audio = null; key = name || null;
          if (key) {
            audio = new Audio(new URL(key + ".mp3", base).href);
            audio.loop = true;
            audio.volume = VOL;
          }
        }
        sync();
      } catch (_) { /* 오디오를 지원하지 않으면 조용히 넘어간다. */ }
    }
  };
})();
