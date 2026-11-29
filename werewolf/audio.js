/* Small, lazy-loaded sound layer for One Night Ultimate Werewolf. */
(function () {
  "use strict";
  const base = new URL("./sfx/", document.currentScript ? document.currentScript.src : location.href);
  const cache = new Map();
  let ambientAudio = null;
  function enabled() {
    try { return localStorage.getItem("bgSnd") !== "0"; } catch (_) { return true; }
  }
  function unlock() {
    // Calling play from a user gesture lets mobile browsers unlock media playback.
    if (ambientAudio && ambientAudio.paused && ambientAudio.dataset.wantPlay === "1" && enabled()) {
      ambientAudio.play().catch(() => {});
    }
  }
  ["pointerdown", "keydown", "touchstart"].forEach(type =>
    window.addEventListener(type, unlock, { once: true, passive: true }));
  function source(name) {
    if (!/^[a-z_]+$/.test(name)) return null;
    if (!cache.has(name)) {
      const audio = new Audio(new URL(name + ".wav", base).href);
      audio.preload = "none";
      cache.set(name, audio);
    }
    return cache.get(name);
  }
  window.WWAudio = {
    play(name, vol = 1) {
      if (!enabled()) return;
      try {
        const original = source(name);
        if (!original) return;
        const a = original.cloneNode();
        a.volume = Math.max(0, Math.min(1, Number(vol) || 0));
        a.play().catch(() => {});
      } catch (_) { /* Audio is optional; continue silently on unsupported browsers. */ }
    },
    ambient(on) {
      try {
        if (!ambientAudio) {
          ambientAudio = new Audio(new URL("night_ambient.wav", base).href);
          ambientAudio.loop = true;
          ambientAudio.volume = 0.16;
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
      } catch (_) { /* Safe no-op where audio playback is unavailable. */ }
    }
  };
})();
