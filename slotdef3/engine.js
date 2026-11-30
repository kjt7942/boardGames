/* 슬롯 디펜스 3 규칙 엔진 (순수 함수 · 시드 고정 · 정수 계산 → 모든 기기에서 같은 결과)
 *  S = setup(np, seed)
 *  웨이브마다: 각자 준비 단계 행동 목록 → resolve(S, actsByPlayer, {frames}) 로 한꺼번에 처리(행동 적용 → 자동 전투 → 보상 → 다음 웨이브 준비)
 *  행동: {t:"spin"} {t:"nudge",col,dir} {t:"absorb",a,b} {t:"evo",id,v} {t:"move",id,x,y} {t:"buy",i} {t:"shopRe"} {t:"train",cls} {t:"core",i} {t:"rerollCore"}
 *  슬롯: 3x3 · 같은 심볼 3개가 가로3/세로3/대각2 줄을 이루면 그 클래스 유닛 1기 소환 · 9칸 전부 같으면 잭팟(프리즘 기사)
 */
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else root.SD2 = factory();
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";
  const WAVES_N = 20, LANE = 10000, TICK_MAX = 900, MAXLV = 5, AWAKEN_MAX = 8, WILD = 6, GAP = 5;
  const ITEM_CAP = 3, TRAIN_MAX = 10;
  const CLS = ["sw", "bw", "sh", "st", "sp", "hs"];
  const CLASSES = {
    sw: { name: "전사", hp: 230, atk: 20, def: 2, spd: 8, rng: 700, x: 3300, trait: "crit", role: "melee" },
    bw: { name: "궁수", hp: 120, atk: 17, def: 0, spd: 7, rng: 3600, x: 1600, trait: "pierce", role: "ranged" },
    sh: { name: "수호병", hp: 520, atk: 9, def: 6, spd: 10, rng: 700, x: 3700, trait: "guard", role: "tank" },
    st: { name: "마법사", hp: 110, atk: 20, def: 0, spd: 12, rng: 3000, x: 900, trait: "splash", role: "magic" },
    sp: { name: "창병", hp: 270, atk: 17, def: 1, spd: 9, rng: 1400, x: 2800, trait: "thorns", role: "melee" },
    hs: { name: "기병", hp: 320, atk: 22, def: 2, spd: 7, rng: 700, x: 4200, trait: "swift", role: "melee" }
  };
  // 전직 (LV5): 능력치 배율(%) + 특성
  const EVO = {
    sw: { a: { name: "검성", hp: 120, atk: 150, spd: 100, tr: ["crit"] }, b: { name: "광전사", hp: 90, atk: 135, spd: 75, tr: ["swift"] } },
    bw: { a: { name: "석궁수", hp: 120, atk: 135, spd: 110, tr: ["pierce", "pierce"] }, b: { name: "순찰자", hp: 110, atk: 105, spd: 65, tr: ["swift"] } },
    sh: { a: { name: "성기사", hp: 130, atk: 140, spd: 100, tr: ["aura"] }, b: { name: "방벽수", hp: 190, atk: 100, spd: 100, tr: ["guard", "guard"] } },
    st: { a: { name: "화염술사", hp: 120, atk: 150, spd: 100, tr: ["splash", "splash"] }, b: { name: "성직자", hp: 150, atk: 100, spd: 100, tr: ["heal"] } },
    sp: { a: { name: "파이크병", hp: 130, atk: 130, spd: 100, tr: ["pierce"], rng: 160 }, b: { name: "투창병", hp: 100, atk: 130, spd: 90, tr: [], rng: 230 } },
    hs: { a: { name: "중기병", hp: 175, atk: 125, spd: 100, tr: ["guard"] }, b: { name: "경기병", hp: 110, atk: 120, spd: 70, tr: ["swift"] } }
  };
  const PRISM = { name: "프리즘 기사", hp: 700, atk: 40, def: 5, spd: 6, rng: 1600, x: 3000, trait: "splash", role: "melee" };
  const TRAITS = {
    crit: "4번째 공격마다 치명타(×2)", pierce: "뒤의 적도 함께 관통", guard: "방어력 +2", splash: "주변 적에게 범위 피해",
    thorns: "맞을 때 반사 피해", swift: "공격 속도 +15%", aura: "아군을 천천히 회복", heal: "가장 다친 아군을 치료"
  };
  const CORES = {
    lantern: { name: "매의 등불", d: "직전 당첨과 같은 심볼로 다시 당첨되면 해당 유닛을 한 명 더 소환" },
    mirror: { name: "달빛 거울", d: "당첨에 실패해도 같은 심볼이 4개 이상이면 다이아 1개 획득" },
    crown: { name: "낡은 왕관", d: "가장 많이 가진 클래스의 등장 확률 크게 증가" },
    clover: { name: "네잎클로버", d: "와일드(만능) 심볼이 더 자주 나와요" },
    dice: { name: "은빛 주사위", d: "웨이브마다 첫 스핀이 무료" },
    hourglass: { name: "모래시계", d: "넛지를 웨이브마다 한 번 더 쓸 수 있어요" },
    horseshoe: { name: "편자", d: "줄이 맞을 때마다 골드 +30" },
    banner: { name: "군기", d: "내 모든 유닛 공격력 +12%" },
    anvil: { name: "모루", d: "새로 소환된 유닛 체력 +20%" },
    gemstone: { name: "보석 원석", d: "웨이브가 끝날 때마다 다이아 +1" },
    skull_coin: { name: "해골 금화", d: "웨이브 시작마다 골드 +45" },
    compass: { name: "나침반", d: "유닛 보유 한도 +1" }
  };
  const CORE_IDS = Object.keys(CORES);
  const ITEMS = {
    charm_fire: { name: "화염 부적", d: "아군 전체 공격력 +10%", g: 120, m: 0, atk: 10 },
    sun_amulet: { name: "태양 목걸이", d: "아군 전체 체력 +15%", g: 0, m: 2, hp: 15 },
    hood: { name: "수호 두건", d: "아군 전체 방어력 +1", g: 90, m: 0, def: 1 },
    twin_swords_fire: { name: "불꽃 쌍검", d: "아군 전체 공격력 +18%", g: 0, m: 1, atk: 18 },
    dice_pair: { name: "상아 주사위", d: "웨이브마다 무료 스핀 +1", g: 75, m: 0, free: 1 },
    potion_red: { name: "붉은 물약", d: "아군 전체 체력 +8%", g: 60, m: 0, hp: 8 },
    scroll: { name: "봉인 두루마리", d: "소지 중 웨이브 보상 골드 +25%", g: 100, m: 0, bonus: 25 },
    key: { name: "황금 열쇠", d: "다이아 즉시 +2", g: 150, m: 0, gem: 2 },
    purse: { name: "금화 주머니", d: "골드 즉시 +160", g: 0, m: 1, gold: 160 },
    tome: { name: "마도서", d: "스핀 비용 -10", g: 130, m: 0, cheap: 10 },
    boots: { name: "날개 장화", d: "아군 전체 공격 속도 +10%", g: 110, m: 0, spd: 10 },
    potion_blue: { name: "푸른 물약", d: "아군 전체 방어력 +2", g: 0, m: 1, def: 2 }
  };
  const ITEM_IDS = Object.keys(ITEMS);
  // 적: hp, atk, def, spd(공격 간격 tick), rng, mv(tick당 이동), leak(요새 통과 시 생명 피해, 99=즉시 패배)
  const E_ = (id, name, hp, atk, def, spd, rng, mv, leak) => ({ id, name, hp, atk, def, spd, rng, mv, leak });
  const ENEMIES = {
    e1: E_("e1", "고블린", 90, 10, 0, 10, 600, 45, 1), e2: E_("e2", "고블린 궁수", 70, 12, 0, 12, 2600, 40, 1),
    e3: E_("e3", "멧돼지", 170, 18, 1, 12, 600, 70, 1), e4: E_("e4", "늑대", 120, 14, 0, 8, 600, 90, 1),
    e5: E_("e5", "오크 전사", 430, 26, 3, 12, 700, 35, 1), e6: E_("e6", "해골병", 210, 16, 2, 10, 700, 40, 1),
    e7: E_("e7", "주술사", 150, 20, 0, 14, 2900, 35, 1), e8: E_("e8", "트롤", 1150, 40, 4, 15, 800, 28, 2),
    j1: E_("j1", "심판관", 3600, 50, 6, 12, 1000, 20, 99), b1: E_("b1", "마왕", 9500, 70, 8, 10, 1600, 18, 99),
    d1: E_("d1", "동굴 박쥐", 110, 18, 0, 8, 600, 100, 1), d2: E_("d2", "독 슬라임", 600, 16, 2, 14, 600, 30, 1),
    d3: E_("d3", "해골 기사", 500, 32, 5, 10, 700, 40, 1), d4: E_("d4", "석상 골렘", 1600, 50, 6, 15, 800, 25, 2),
    d5: E_("d5", "암흑 마법사", 180, 40, 0, 12, 3000, 35, 1), j2: E_("j2", "미노타우로스", 6500, 70, 8, 10, 1000, 22, 99),
    b2: E_("b2", "던전 드래곤", 18000, 100, 10, 9, 1700, 18, 99)
  };
  const WAVES = [
    { t: "n", g: [["e1", 4]] }, { t: "n", g: [["e1", 5], ["e2", 2]] }, { t: "n", g: [["e3", 6], ["e1", 6]] },
    { t: "n", g: [["e4", 8], ["e2", 4]] }, { t: "j", g: [["e1", 8], ["e5", 2], ["j1", 1]] },
    { t: "n", g: [["e5", 4], ["e2", 6], ["e6", 4]] }, { t: "n", g: [["e6", 8], ["e7", 3], ["e4", 6]] },
    { t: "n", g: [["e5", 6], ["e7", 4], ["e3", 8]] }, { t: "n", g: [["e8", 3], ["e5", 6], ["e6", 8]] },
    { t: "b", g: [["e5", 6], ["e8", 2], ["b1", 1]] },
    { t: "n", g: [["d1", 8], ["d2", 4], ["e5", 4]] },
    { t: "n", g: [["d3", 5], ["d1", 8], ["e7", 4]] },
    { t: "n", g: [["d2", 6], ["d5", 4], ["e8", 2]] },
    { t: "n", g: [["d4", 3], ["d3", 6], ["d1", 6]] },
    { t: "j", g: [["d2", 5], ["d5", 4], ["j2", 1]] },
    { t: "n", g: [["d1", 12], ["d3", 7], ["d5", 5]] },
    { t: "n", g: [["d4", 4], ["d2", 8], ["e7", 5]] },
    { t: "n", g: [["d3", 9], ["d5", 7], ["e8", 3]] },
    { t: "n", g: [["d4", 5], ["d1", 13], ["d2", 8]] },
    { t: "b", g: [["d3", 8], ["d5", 6], ["d4", 3], ["b2", 1]] }
  ];
  const DUNGEON_PATTERNS = WAVES.slice(10, 19).map(w => w.g.filter(([id]) => ENEMIES[id].leak !== 99));
  const ENDLESS_BOSSES = ["j1", "b1", "j2", "b2"];
  function waveSpec(w) {
    if (w < WAVES_N) return WAVES[w];
    const offset = w - WAVES_N, g = DUNGEON_PATTERNS[offset % DUNGEON_PATTERNS.length];
    if (w % 5 !== 4) return { t: "n", g };
    const boss = ENDLESS_BOSSES[Math.floor(offset / 5) % ENDLESS_BOSSES.length];
    return { t: boss.startsWith("j") ? "j" : "b", g: [...g, [boss, 1]] };
  }
  const LINES = [[0, 1, 2], [3, 4, 5], [6, 7, 8], [0, 3, 6], [1, 4, 7], [2, 5, 8], [0, 4, 8], [2, 4, 6]];

  function mix(a) { a = Math.imul(a ^ (a >>> 16), 0x85ebca6b); a = Math.imul(a ^ (a >>> 13), 0xc2b2ae35); return (a ^ (a >>> 16)) >>> 0; }
  function rngOf(seed, a, b, c) { let s = mix((seed ^ Math.imul(a + 1, 0x9e3779b1)) >>> 0); s = mix((s ^ Math.imul(b + 7, 0x85ebca6b)) >>> 0); s = mix((s ^ Math.imul(c + 13, 0xc2b2ae35)) >>> 0); return () => { s = (s + 0x6d2b79f5) >>> 0; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

  function newPlayer() { return { gold: 360, gem: 1, grid: [0, 1, 2, 3, 0, 1, 2, 3, 0], army: [], cores: [], items: [], nudge: 0, spins: 0, last: -1, offer: null, rer: 0, train: Object.fromEntries(CLS.map(c => [c, 0])), srer: 0, shop: [], bought: [], log: [] }; }
  function setup(np, seed) {
    const S = { np, seed, w: 0, lives: 4 + np, maxLives: 4 + np, over: 0, cleared: 0, uid: 1, P: [], hist: [] };
    for (let p = 0; p < np; p++) S.P.push(newPlayer());
    for (let p = 0; p < np; p++) { S.P[p].grid = rollGrid(S, p, 0, 0); addUnit(S, p, "sw"); addUnit(S, p, "bw"); }
    startWave(S);
    return S;
  }
  function clone(S) { return JSON.parse(JSON.stringify(S)); }
  const hasCore = (P, id) => P.cores.indexOf(id) >= 0;
  const consumable = it => !!(it.gold || it.gem);
  const itemCount = (P, id) => P.items.filter(i => i === id).length;
  const itemMaxed = (P, id) => !consumable(ITEMS[id]) && itemCount(P, id) >= ITEM_CAP;
  const itemSum = (P, k) => ITEM_IDS.reduce((sum, id) => sum + (ITEMS[id][k] || 0) * Math.min(ITEM_CAP, itemCount(P, id)), 0);
  const trainCost = (P, cls) => 100 + 80 * P.train[cls];
  const shopReCost = P => 50 + 30 * P.srer;
  const capOf = P => 8 + (hasCore(P, "compass") ? 1 : 0);
  const spinCost = (S, P) => Math.max(10, 30 + 8 * P.spins - itemSum(P, "cheap"));
  const freeSpins = P => (hasCore(P, "dice") ? 1 : 0) + itemSum(P, "free");
  const nudgeMax = P => 1 + (hasCore(P, "hourglass") ? 1 : 0);
  function activeCls(w) { return w < 2 ? 4 : w < 4 ? 5 : 6; }

  function startWave(S) {
    const w = S.w;
    S.P.forEach((P, p) => {
      P.nudge = 0; P.spins = 0;
      if (hasCore(P, "skull_coin")) P.gold += 45;
      P.srer = 0; rollShop(S, p);
      P.rer = 0; P.offer = w % 2 === 1 && P.cores.length < CORE_IDS.length ? coreOffer(S, p, 0) : null;
    });
  }
  function rollShop(S, p) {
    const P = S.P[p], r = rngOf(S.seed, 300 + S.w, p, P.srer);
    const pool = ITEM_IDS.filter(id => !itemMaxed(P, id));
    P.shop = []; P.bought = [];
    while (P.shop.length < 5 && pool.length) P.shop.push(pool.splice(Math.floor(r() * pool.length), 1)[0]);
  }
  function coreOffer(S, p, n) {
    const P = S.P[p], r = rngOf(S.seed, 500 + S.w, p, n), pool = CORE_IDS.filter(c => !hasCore(P, c)), o = [];
    while (o.length < 3 && pool.length) o.push(pool.splice(Math.floor(r() * pool.length), 1)[0]);
    return o;
  }
  function rollGrid(S, p, w, n) {
    const P = S.P[p], r = rngOf(S.seed, 100 + w, p, n), ac = activeCls(w), wts = [];
    for (let c = 0; c < ac; c++) wts.push(10);
    if (hasCore(P, "crown")) { const cnt = {}; P.army.forEach(u => { cnt[u.cls] = (cnt[u.cls] || 0) + 1; }); let best = -1, bc = 0; for (let c = 0; c < ac; c++) { const k = cnt[CLS[c]] || 0; if (k > bc) { bc = k; best = c; } } if (best >= 0) wts[best] += 8; }
    wts[WILD] = 2 + (hasCore(P, "clover") ? 4 : 0);
    const tot = wts.reduce((a, b) => a + (b || 0), 0), g = [];
    for (let i = 0; i < 9; i++) { let x = r() * tot, k = 0; for (let c = 0; c <= WILD; c++) { if (!wts[c]) continue; if (x < wts[c]) { k = c; break; } x -= wts[c]; k = c; } g.push(k); }
    return g;
  }
  // 줄 판정: 같은 클래스(와일드 포함) 3개. 9칸 전부 같은 클래스면 잭팟.
  function evalGrid(g) {
    const lines = [];
    for (let li = 0; li < 8; li++) {
      const L = LINES[li], cs = L.map(i => g[i]).filter(v => v !== WILD);
      if (!cs.length) continue;
      if (cs.every(v => v === cs[0])) lines.push({ li, cls: cs[0] });
    }
    let jack = -1; const cs9 = g.filter(v => v !== WILD);
    if (cs9.length && cs9.every(v => v === cs9[0]) && cs9.length >= 5) jack = cs9[0];
    return { lines, jack };
  }
  const maxLvOf = u => u.evo && u.cls !== "pr" ? AWAKEN_MAX : MAXLV;
  function lvMul(lv) { return 100 + 30 * (lv - 1); }
  function newUnit(S, P, cls, p, idx, prism) {
    const base = prism ? PRISM : CLASSES[cls];
    const u = { id: S.uid++, cls: prism ? "pr" : cls, lv: 1, evo: "", x: base.x - 300 * (idx % 3), y: (p + idx) % 3, tr: [], hpx: hasCore(P, "anvil") ? 120 : 100 };
    return u;
  }
  function addUnit(S, p, cls, prism) {
    const P = S.P[p], cap = capOf(P);
    if (P.army.length >= cap) { // 가득 차면 같은 클래스(없으면 가장 낮은 레벨)에 자동 흡수
      let t = P.army.filter(u => u.cls === (prism ? "pr" : cls) && u.lv < maxLvOf(u)).sort((a, b) => b.lv - a.lv)[0] || P.army.filter(u => u.lv < maxLvOf(u)).sort((a, b) => a.lv - b.lv)[0];
      if (t) { t.lv = Math.min(maxLvOf(t), t.lv + 1); return { auto: t.id }; }
      P.gold += 50; return { full: 1, refund: 50 };
    }
    const idx = P.army.filter(u => u.cls === (prism ? "pr" : cls)).length;
    const u = newUnit(S, P, cls, p, idx, prism); P.army.push(u); return { id: u.id };
  }
  function traitOf(u) { return (u.cls === "pr" ? PRISM : CLASSES[u.cls]).trait; }

  function act(S, p, a) {
    const P = S.P[p]; if (S.over) return { err: "over" };
    switch (a.t) {
      case "spin": {
        const free = P.spins < freeSpins(P), cost = free ? 0 : spinCost(S, P);
        if (P.gold < cost) return { err: "gold" };
        P.gold -= cost; P.spins++;
        P.grid = rollGrid(S, p, S.w, P.spins);
        return payout(S, p);
      }
      case "nudge": {
        if (P.nudge >= nudgeMax(P)) return { err: "nudge" };
        const c = a.col | 0; if (c < 0 || c > 2) return { err: "col" };
        const g = P.grid, col = [g[c], g[c + 3], g[c + 6]];
        const d = a.dir > 0 ? 1 : -1, n = col.map((_, i) => col[(i - d + 3) % 3]);
        g[c] = n[0]; g[c + 3] = n[1]; g[c + 6] = n[2]; P.nudge++;
        return payout(S, p);
      }
      case "absorb": {
        const A = P.army.find(u => u.id === a.a), B = P.army.find(u => u.id === a.b);
        if (!A || !B || A === B) return { err: "unit" };
        if (B.lv >= maxLvOf(B)) return { err: "max" };
        const gain = Math.min(A.lv, maxLvOf(B) - B.lv);
        B.lv += gain;
        [traitOf(A)].concat(A.tr || []).forEach(x => { if (B.tr.length < B.lv - 1 && B.tr.indexOf(x) < 0 && x !== traitOf(B)) B.tr.push(x); });
        P.army.splice(P.army.indexOf(A), 1);
        return { ok: 1, gain };
      }
      case "evo": {
        const u = P.army.find(x => x.id === a.id); if (!u || u.lv < MAXLV || u.evo || u.cls === "pr") return { err: "evo" };
        if (a.v !== "a" && a.v !== "b") return { err: "v" };
        u.evo = a.v; return { ok: 1 };
      }
      case "move": {
        const u = P.army.find(x => x.id === a.id); if (!u) return { err: "unit" };
        u.x = Math.max(300, Math.min(5500, a.x | 0)); u.y = Math.max(0, Math.min(2, a.y | 0)); return { ok: 1 };
      }
      case "buy": {
        const id = P.shop[a.i | 0]; if (!id) return { err: "item" };
        if (itemMaxed(P, id)) return { err: "maxitem" };
        if (P.bought.indexOf(a.i | 0) >= 0) return { err: "item" };
        const it = ITEMS[id];
        if (P.gold < it.g || P.gem < it.m) return { err: "cost" };
        P.gold -= it.g; P.gem -= it.m; P.bought.push(a.i | 0);
        P.gold += it.gold || 0; P.gem += it.gem || 0;
        if (!consumable(it)) P.items.push(id);
        return { ok: 1, id };
      }
      case "train": {
        if (!CLS.includes(a.cls)) return { err: "cls" };
        if (P.train[a.cls] >= TRAIN_MAX) return { err: "max" };
        const cost = trainCost(P, a.cls);
        if (P.gold < cost) return { err: "gold" };
        P.gold -= cost; P.train[a.cls]++;
        return { ok: 1 };
      }
      case "shopRe": {
        const cost = shopReCost(P);
        if (P.gold < cost) return { err: "gold" };
        P.gold -= cost; P.srer++; rollShop(S, p);
        return { ok: 1 };
      }
      case "core": {
        if (!P.offer) return { err: "core" };
        const i = a.i | 0; if (i >= 0 && i < P.offer.length) P.cores.push(P.offer[i]);
        P.offer = null; return { ok: 1 };
      }
      case "rerollCore": {
        if (!P.offer || P.gem < 1) return { err: "gem" };
        P.gem--; P.rer++; P.offer = coreOffer(S, p, P.rer); return { ok: 1 };
      }
    }
    return { err: "act" };
  }
  function payout(S, p) {
    const P = S.P[p], ev = evalGrid(P.grid), got = [];
    let wins = ev.lines.slice();
    if (ev.jack >= 0) { const r = addUnit(S, p, "pr", true); got.push({ cls: "pr", r }); }
    wins.forEach(l => {
      const r = addUnit(S, p, CLS[l.cls]); got.push({ cls: CLS[l.cls], r, li: l.li });
      if (hasCore(P, "horseshoe")) P.gold += 30;
      if (hasCore(P, "lantern") && P.last === l.cls) { const r2 = addUnit(S, p, CLS[l.cls]); got.push({ cls: CLS[l.cls], r: r2, bonus: 1 }); }
      P.last = l.cls;
    });
    if (!wins.length && hasCore(P, "mirror")) { const cnt = {}; P.grid.forEach(v => { cnt[v] = (cnt[v] || 0) + 1; }); if (Object.keys(cnt).some(k => cnt[k] >= 4)) { P.gem++; got.push({ gem: 1 }); } }
    return { ok: 1, lines: ev.lines, jack: ev.jack, got };
  }

  // ───────── 전투 ─────────
  function waveFor(S) {
    const wv = waveSpec(S.w), k = Math.max(0, S.w - WAVES_N + 1);
    const cm = (100 + 120 * (S.np - 1)) * (1 + 0.08 * k);
    const dungeon = S.w >= 10 ? 1.55 : 1;
    const coop = k ? 1 + 0.06 * (S.np - 1) : 1;
    const hm = Math.round((300 + 180 * (S.np - 1) + 12 * S.w) * dungeon * (1 + 0.16 * k) * coop);
    const bossHm = Math.round((100 + 70 * (S.np - 1)) * (S.w >= 10 ? 1.5 : 1) * (1 + 0.28 * k) * coop);
    const out = [];
    wv.g.forEach(([id, n]) => {
      const big = ENEMIES[id].leak === 99, cnt = big ? 1 : Math.max(1, Math.round(n * cm / 100));
      for (let i = 0; i < cnt; i++) out.push({ id, hpm: big ? bossHm : hm });
    });
    // 섞기 (결정적): 약한 적 먼저, 보스는 마지막
    const r = rngOf(S.seed, 700 + S.w, 0, 0);
    const norm = out.filter(e => ENEMIES[e.id].leak !== 99); for (let i = norm.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [norm[i], norm[j]] = [norm[j], norm[i]]; }
    return norm.concat(out.filter(e => ENEMIES[e.id].leak === 99));
  }
  function buildUnits(S) {
    const us = [];
    S.P.forEach((P, p) => {
      const ba = 100 + itemSum(P, "atk") + (hasCore(P, "banner") ? 12 : 0), bh = 100 + itemSum(P, "hp"), bd = itemSum(P, "def"), bs = itemSum(P, "spd");
      P.army.forEach(u => {
        const base = u.cls === "pr" ? PRISM : CLASSES[u.cls], ev = u.evo ? EVO[u.cls][u.evo] : null, m = lvMul(u.lv);
        const tr = [traitOf(u)].concat(u.tr || [], ev ? ev.tr : []);
        let spd = base.spd * (ev ? ev.spd : 100) / 100; spd = spd * (100 - bs) / 100; if (tr.indexOf("swift") >= 0) spd = spd * 85 / 100;
        const tm = 100 + (u.cls === "pr" ? 0 : P.train[u.cls] * 4);
        const hp = Math.round(base.hp * m / 100 * (ev ? ev.hp : 100) / 100 * bh / 100 * (u.hpx || 100) / 100 * tm / 100);
        us.push({
          id: u.id, p, cls: u.cls, evo: u.evo, lv: u.lv, x: Math.max(300, u.x), y: u.y, hp, mhp: hp,
          atk: Math.round(base.atk * m / 100 * (ev ? ev.atk : 100) / 100 * ba / 100 * tm / 100), def: base.def + bd + (tr.indexOf("guard") >= 0 ? 2 * tr.filter(t => t === "guard").length : 0),
          spd: Math.max(2, Math.round(spd)), rng: base.rng + (ev && ev.rng ? Math.round(base.rng * ev.rng / 100) - base.rng : 0), cd: 3 + (u.id % 3), tr,
          heal: tr.indexOf("heal") >= 0, aura: tr.indexOf("aura") >= 0, thorns: tr.indexOf("thorns") >= 0, hits: 0, alive: 1
        });
      });
    });
    return us;
  }
  function fight(S, withFrames) {
    const units = buildUnits(S), wave = waveFor(S), E = [], frames = [], init = units.map(u => ({ id: u.id, p: u.p, cls: u.cls, evo: u.evo, lv: u.lv, x: u.x, y: u.y, mhp: u.mhp }));
    let spawn = 0, leaks = 0, instant = 0, kills = 0, t = 0, ev = [];
    const dmgOf = (atk, def) => Math.max(1, atk - def);
    const tickLimit = S.w < WAVES_N ? TICK_MAX : Math.max(TICK_MAX, (wave.length - 1) * GAP + 600);
    for (t = 1; t <= tickLimit; t++) {
      if (spawn < wave.length && (t - 1) % GAP === 0) {
        const w = wave[spawn], d = ENEMIES[w.id], n = spawn++;
        const hp = Math.round(d.hp * w.hpm / 100);
        E.push({ i: n, id: w.id, x: LANE + (n % 3) * 160, hp, mhp: hp, atk: d.atk + Math.floor(S.w * 1.2), def: d.def, spd: d.spd, rng: d.rng, mv: d.mv, cd: 4, alive: 1, leak: d.leak });
      }
      // 아군 행동
      for (const u of units) {
        if (!u.alive) continue;
        // 이동: 근접은 적에게 붙고, 원거리는 사거리 안쪽까지 전진해서 (근접 뒤에서) 싸운다
        { let ne = null, nd = 1e9; for (const e of E) if (e.alive && e.x > u.x - 200) { const d = e.x - u.x; if (d < nd) { nd = d; ne = e; } }
          const stop = u.rng <= 1500 ? u.rng - 50 : Math.min(u.rng - 300, 2100);
          if (ne && nd > stop && u.x < 9500) u.x += Math.min(40, nd - stop); }
        if (u.cd > 0) { u.cd--; continue; }
        if (u.heal) {
          let tg = null, br = 101;
          for (const o of units) if (o.alive && o.hp < o.mhp && Math.abs(o.x - u.x) <= 3000) { const r = o.hp * 100 / o.mhp; if (r < br) { br = r; tg = o; } }
          if (tg) { const am = Math.max(4, Math.round(u.atk * 1.4)); tg.hp = Math.min(tg.mhp, tg.hp + am); u.cd = u.spd; ev.push([6, u.id, tg.id, am]); continue; }
        }
        let tg = null, bd = 1e9;
        for (const e of E) if (e.alive && e.x > u.x - 200) { const d = e.x - u.x; if (d <= u.rng && d < bd) { bd = d; tg = e; } }
        if (!tg) continue;
        u.hits++; let dm = dmgOf(u.atk, tg.def), crit = 0; if (u.tr.indexOf("crit") >= 0 && u.hits % 4 === 0) { dm *= 2; crit = 1; }
        const aoe = u.tr.indexOf("splash") >= 0 ? (u.tr.filter(x => x === "splash").length > 1 ? 1100 : 700) : 0, hit = [tg];
        if (aoe) { for (const e of E) if (e.alive && e !== tg && Math.abs(e.x - tg.x) <= aoe) hit.push(e); }
        else if (u.tr.indexOf("pierce") >= 0) { let nx = null, nd = 1e9; for (const e of E) if (e.alive && e !== tg && e.x > tg.x && e.x - tg.x < 1600 && e.x - tg.x < nd) { nd = e.x - tg.x; nx = e; } if (nx) hit.push(nx); }
        hit.forEach((e, k) => {
          const d = k === 0 ? dm : Math.max(1, Math.round(dm * 6 / 10)); e.hp -= d;
          if (k === 0) ev.push([1, u.id, e.i, d, aoe ? 1 : 0, crit]); else ev.push([9, e.i, d]);
          if (e.hp <= 0 && e.alive) { e.alive = 0; kills++; ev.push([3, e.i, d]); }
        });
        u.cd = u.spd;
        if (u.aura) { for (const o of units) if (o.alive && o !== u && o.hp < o.mhp && Math.abs(o.x - u.x) <= 2000) { const am = Math.max(2, Math.round(o.mhp * 3 / 100)); o.hp = Math.min(o.mhp, o.hp + am); } }
      }
      // 적 행동
      for (const e of E) {
        if (!e.alive) continue;
        if (e.cd > 0) e.cd--;
        let tg = null, bd = 1e9;
        for (const u of units) if (u.alive) { const d = Math.abs(e.x - u.x); if (d <= e.rng && d < bd) { bd = d; tg = u; } }
        if (tg) {
          if (e.cd <= 0) {
            const d = dmgOf(e.atk, tg.def); tg.hp -= d; e.cd = e.spd; ev.push([2, e.i, tg.id, d]);
            if (tg.thorns && Math.abs(e.x - tg.x) <= 1000) { const rd = Math.max(1, Math.round(d * 4 / 10)); e.hp -= rd; if (e.hp <= 0 && e.alive) { e.alive = 0; kills++; ev.push([3, e.i, rd]); } }
            if (tg.hp <= 0) { tg.alive = 0; ev.push([4, tg.id]); }
          }
        } else {
          e.x -= e.mv;
          if (e.x <= 0) { e.alive = 0; if (e.leak >= 99) instant = 1; else leaks += e.leak; ev.push([5, e.i, e.leak]); }
        }
      }
      if (withFrames && (t % 2 === 0)) {
        frames.push({ t, e: E.filter(e => e.alive || ev.some(v => (v[0] === 3 || v[0] === 5) && v[1] === e.i)).map(e => [e.i, e.id, e.x, Math.max(0, e.hp), e.mhp]), u: units.map(u => [u.id, Math.max(0, u.hp), u.alive ? 1 : 0, u.x]), ev });
        ev = [];
      }
      if (!withFrames) ev.length = 0;
      if (spawn >= wave.length && !E.some(e => e.alive)) break;
      if (instant) break;
    }
    const left = E.filter(e => e.alive); left.forEach(e => { if (e.leak >= 99) instant = 1; else leaks += e.leak; });
    if (withFrames && ev.length) frames.push({ t, e: [], u: units.map(u => [u.id, Math.max(0, u.hp), u.alive ? 1 : 0, u.x]), ev });
    return { units: init, leaks, instant, kills, total: wave.length, ticks: t, frames, deaths: units.filter(u => !u.alive).length };
  }

  function resolve(S, acts, opts) {
    acts = acts || [];
    S.P.forEach((P, p) => { (acts[p] || []).forEach(a => act(S, p, a)); });
    const res = fight(S, opts && opts.frames), wv = waveSpec(S.w);
    S.lives -= res.leaks;
    res.type = wv.t; res.wave = S.w;
    if (res.instant || S.lives <= 0) { S.over = -1; S.lives = Math.max(0, S.lives); }
    else if (S.w === WAVES_N - 1) S.cleared = 1;
    if (!S.over) {
      S.P.forEach(P => {
        let g = 110 + 30 * S.w; g += Math.floor(g * itemSum(P, "bonus") / 100); P.gold += g;
        if (S.w > 0 && S.w % 2 === 0) P.gem++; if (hasCore(P, "gemstone")) P.gem++;
        P.rewardGold = g;
      });
      S.w++; startWave(S);
    }
    S.hist.push({ w: res.wave, leaks: res.leaks, kills: res.kills });
    return res;
  }

  // 컴퓨터 플레이어: 합리적으로 스핀 → 흡수/전직 → 코어/상점 → 배치
  function botPlan(S, p) {
    const T = clone(S), acts = [], P = T.P[p];
    const doit = a => { const r = act(T, p, a); if (!r.err) acts.push(a); return r; };
    if (P.offer) doit({ t: "core", i: 0 });
    const buyGear = () => {
      for (let i = 0; i < P.shop.length; i++) {
        const it = ITEMS[P.shop[i]];
        if (P.gold - it.g >= 70 && (it.atk || it.hp || it.def || it.spd || (S.w >= 10 && (it.free || it.bonus)))) doit({ t: "buy", i });
      }
    };
    if (S.w >= 10) buyGear();
    for (let it = 0; it < 12; it++) {
      const reserve = S.w >= 6 ? 120 : 60;
      if (P.gold - spinCost(T, P) < reserve && P.spins >= freeSpins(P)) break;
      doit({ t: "spin" });
      if (P.nudge < nudgeMax(P) && !evalGrid(P.grid).lines.length) {
        const dirs = S.w >= 10 ? [1, -1] : [1];
        const nudges = dirs.flatMap(dir => [0, 1, 2].map(col => ({ t: "nudge", col, dir })));
        const nudge = nudges.find(a => {
          const trial = clone(T);
          act(trial, p, a);
          return evalGrid(trial.P[p].grid).lines.length > 0;
        });
        if (nudge) doit(nudge);
      }
    }
    // 흡수: 같은 클래스 우선으로 약한 유닛을 강한 유닛에게
    for (let k = 0; k < 20; k++) {
      P.army.forEach(u => { if (u.lv >= MAXLV && !u.evo && u.cls !== "pr") doit({ t: "evo", id: u.id, v: (u.id % 2) ? "a" : "b" }); });
      const army = P.army.slice().sort((a, b) => b.lv - a.lv), top = army.find(u => u.lv < maxLvOf(u) && u.cls !== "pr");
      const over = P.army.length > 5; if (!top || !over) break;
      const src = P.army.filter(u => u !== top && u.cls === top.cls).sort((a, b) => a.lv - b.lv)[0] || P.army.filter(u => u !== top && u.cls !== "pr").sort((a, b) => a.lv - b.lv)[0];
      if (!src) break; doit({ t: "absorb", a: src.id, b: top.id });
    }
    P.army.forEach(u => { if (u.lv >= MAXLV && !u.evo && u.cls !== "pr") doit({ t: "evo", id: u.id, v: (u.id % 2) ? "a" : "b" }); });
    if (S.w < 10) buyGear();
    if (S.w >= 10) {
      const counts = CLS.map(cls => ({ cls, n: P.army.filter(u => u.cls === cls).length }));
      counts.sort((a, b) => b.n - a.n);
      const target = counts.find(({ cls, n }) => n && P.train[cls] < TRAIN_MAX && P.gold - trainCost(P, cls) >= 120);
      if (target) doit({ t: "train", cls: target.cls });
    }
    return acts;
  }

  return { WAVES_N, LANE, CLS, CLASSES, EVO, PRISM, TRAITS, CORES, CORE_IDS, ITEMS, ENEMIES, WAVES, LINES, WILD, MAXLV, AWAKEN_MAX, TRAIN_MAX, maxLvOf, setup, clone, act, resolve, fight, waveSpec, waveFor, evalGrid, botPlan, spinCost, freeSpins, nudgeMax, capOf, lvMul, hasCore, itemCount, itemMaxed, trainCost, shopReCost, buildUnits, addUnit, activeCls };
});
