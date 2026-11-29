/* 슬롯 디펜스 sound layer; shares the boardGames bgSnd preference. */
(function () {
  "use strict";
  const base = new URL("./sfx/", document.currentScript ? document.currentScript.src : location.href);
  const cache = new Map(), lastPlay = new Map(), voices = new Set();
  const voiceCap = 10, cooldownMs = 40;
  const available = new Set(("spin_start spin_tick spin_stop lock merge coin relic ready wave_start boss_roar melee_hit arrow fire_cast fire_boom frost_cast frost_hit heal enemy_hit enemy_die enemy_die_big unit_die base_hit victory defeat battle_loop prep_loop").split(" "));
  let musicAudio = null, wantedMusic = null;
  function enabled() {
    try { return localStorage.getItem("bgSnd") !== "0"; } catch (_) { return true; }
  }
  function unlock() {
    if (musicAudio && musicAudio.paused && wantedMusic && enabled()) musicAudio.play().catch(() => {});
  }
  ["pointerdown", "keydown", "touchstart"].forEach(type => window.addEventListener(type, unlock, { once: true, passive: true }));
  function get(name) {
    if (typeof name !== "string" || !/^[a-z_]+$/.test(name)) return null;
    if (!cache.has(name)) {
      const a = new Audio(new URL(name + ".wav", base).href);
      a.preload = "none";
      cache.set(name, a);
    }
    return cache.get(name);
  }
  function syncMute() {
    if (musicAudio) {
      musicAudio.muted = !enabled();
      if (!enabled()) musicAudio.pause();
      else if (wantedMusic) musicAudio.play().catch(() => {});
    }
  }
  window.addEventListener("storage", e => { if (e.key === "bgSnd") syncMute(); });
  window.SDAudio = {
    has(name) { return available.has(name); },
    play(name, vol = 1, rate = 1) {
      if (!enabled()) return;
      const now = Date.now();
      if ((lastPlay.get(name) || 0) + cooldownMs > now || voices.size >= voiceCap) return;
      try {
        const original = get(name);
        if (!original) return;
        const a = original.cloneNode();
        a.volume = Math.max(0, Math.min(1, Number(vol) || 0));
        const baseRate = Math.max(.25, Math.min(4, Number(rate) || 1));
        a.playbackRate = baseRate * (1 + (Math.random() * .12 - .06));
        lastPlay.set(name, now);
        voices.add(a);
        const release = () => voices.delete(a);
        a.addEventListener("ended", release, { once: true });
        a.addEventListener("error", release, { once: true });
        a.play().catch(release);
      } catch (_) { /* Silent fallback for browsers without media support. */ }
    },
    music(name) {
      try {
        if (!name) {
          wantedMusic = null;
          if (musicAudio) { musicAudio.pause(); musicAudio.currentTime = 0; }
          return;
        }
        if (!/^[a-z_]+$/.test(name)) return;
        if (!musicAudio || wantedMusic !== name) {
          if (musicAudio) { musicAudio.pause(); musicAudio.currentTime = 0; }
          musicAudio = new Audio(new URL(name + ".wav", base).href);
          musicAudio.loop = true;
          musicAudio.preload = "none";
          musicAudio.volume = .32;
          wantedMusic = name;
        }
        musicAudio.muted = !enabled();
        if (enabled()) musicAudio.play().catch(() => {});
      } catch (_) { /* No-op if media is blocked or unavailable. */ }
    }
  };
})();
