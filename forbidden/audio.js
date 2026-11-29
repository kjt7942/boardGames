/* Lazy sound layer for 금지된 섬; shares the boardGames bgSnd preference. */
(function () {
  "use strict";
  const base = new URL("./sfx/", document.currentScript ? document.currentScript.src : location.href);
  const cache = new Map();
  let ambientAudio = null;
  function enabled() {
    try { return localStorage.getItem("bgSnd") !== "0"; } catch (_) { return true; }
  }
  function unlock() {
    if (ambientAudio && ambientAudio.paused && ambientAudio.dataset.wantPlay === "1" && enabled()) ambientAudio.play().catch(() => {});
  }
  ["pointerdown", "keydown", "touchstart"].forEach(type => window.addEventListener(type, unlock, { once: true, passive: true }));
  function get(name) {
    if (!/^[a-z_]+$/.test(name)) return null;
    if (!cache.has(name)) {
      const a = new Audio(new URL(name + ".wav", base).href);
      a.preload = "none";
      cache.set(name, a);
    }
    return cache.get(name);
  }
  window.FIAudio = {
    play(name, vol = 1) {
      if (!enabled()) return;
      try {
        const original = get(name);
        if (!original) return;
        const a = original.cloneNode();
        a.volume = Math.max(0, Math.min(1, Number(vol) || 0));
        a.play().catch(() => {});
      } catch (_) { /* Silent fallback for browsers without media support. */ }
    },
    ambient(on) {
      try {
        if (!ambientAudio) {
          ambientAudio = new Audio(new URL("ambient.wav", base).href);
          ambientAudio.loop = true;
          ambientAudio.volume = 0.15;
          ambientAudio.preload = "none";
        }
        if (on && enabled()) {
          ambientAudio.dataset.wantPlay = "1";
          ambientAudio.play().catch(() => {});
        } else {
          ambientAudio.dataset.wantPlay = "0";
          ambientAudio.pause();
          ambientAudio.currentTime = 0;
        }
      } catch (_) { /* No-op if media is blocked or unavailable. */ }
    }
  };
})();
