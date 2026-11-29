/* 슬롯 디펜스 규칙 엔진 (순수 함수 · 시드 고정 · 정수 계산 → 모든 기기에서 같은 결과)
 *   S = setup(np, seed)
 *   라운드마다: 각자 준비 단계 행동 목록(actions)을 정하고 → resolve(S, actionsByPlayer, {frames}) 로 한꺼번에 처리
 *   준비 단계 화면용: spin/swap/sell/pickRelic/gift 를 S 복사본에 그대로 써서 미리 보여줄 수 있어요.
 * 행동: {t:"spin",lock:[칸번호...]} {t:"swap",a,b} {t:"sell",i} {t:"relic",i} {t:"gift",to,i} {t:"gold",to,n} {t:"rerollRelic"}
 */
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else root.SDE = factory();
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";
  const ROUNDS = 12, FREE_SPINS = 3, SPIN_COST = 2, RELIC_REROLL = 3, LANE = 10000, TICK_MAX = 700;

  const FACTIONS = {
    forest: { name: "숲", color: "#4fbf5a", desc: "줄을 이으면 체력 +25%" },
    flame: { name: "화염", color: "#ff6a3d", desc: "줄을 이으면 공격력 +25%" },
    frost: { name: "서리", color: "#5cc7ff", desc: "줄을 이으면 공격 속도 +20%" }
  };
  // hp, atk, def, spd(공격 간격 tick), rng(사거리, 1000=전장 길이 1/10), 나머지는 능력
  const U = (id, name, fac, tier, role, hp, atk, def, spd, rng, x, desc) => Object.assign({ id, name, fac, tier, role, hp, atk, def, spd, rng, desc }, x || {});
  const UNITS = {
    f1: U("f1", "도토리 병사", "forest", 1, "melee", 120, 12, 0, 8, 450, 0, "창을 든 기본 근접 병사"),
    f2: U("f2", "풀잎 궁수", "forest", 1, "ranged", 80, 11, 0, 9, 2300, 0, "멀리서 활을 쏴요"),
    f3: U("f3", "가시 멧돼지", "forest", 2, "tank", 320, 10, 4, 10, 450, 0, "튼튼한 방패 역할"),
    f4: U("f4", "숲의 치유사", "forest", 2, "healer", 100, 4, 0, 10, 2000, { heal: 18, healEvery: 12, healRange: 2600 }, "다친 동료를 치료해요"),
    f5: U("f5", "고목 정령", "forest", 3, "tank", 700, 22, 8, 12, 500, { auraDef: 2, auraRange: 2400 }, "주변 동료의 방어력을 올려요"),
    f6: U("f6", "숲의 여왕", "forest", 4, "ranged", 520, 26, 2, 10, 2200, { healAllPct: 6, healAllEvery: 30 }, "모든 동료를 주기적으로 치료해요"),
    r1: U("r1", "불씨 꼬마", "flame", 1, "melee", 90, 17, 0, 7, 450, 0, "빠르고 아픈 근접 공격"),
    r2: U("r2", "화염 투척병", "flame", 1, "ranged", 85, 15, 0, 9, 2100, 0, "불덩이를 던져요"),
    r3: U("r3", "용암 거북", "flame", 2, "tank", 300, 12, 6, 10, 450, 0, "단단한 용암 등딱지"),
    r4: U("r4", "도깨비 불꽃술사", "flame", 2, "caster", 110, 18, 0, 13, 2000, { aoe: 900 }, "범위 공격"),
    r5: U("r5", "화염 대포차", "flame", 3, "ranged", 220, 70, 0, 22, 3400, { aoe: 700 }, "멀리서 큰 한 방"),
    r6: U("r6", "불사조", "flame", 4, "caster", 450, 40, 0, 12, 2500, { aoe: 600, revive: 1 }, "쓰러져도 한 번 되살아나요"),
    b1: U("b1", "눈덩이 병사", "frost", 1, "melee", 130, 11, 0, 8, 450, 0, "튼튼한 기본 근접 병사"),
    b2: U("b2", "얼음 활 토끼", "frost", 1, "ranged", 75, 12, 0, 7, 2400, 0, "빠르게 활을 쏴요"),
    b3: U("b3", "빙하 곰", "frost", 2, "tank", 360, 14, 5, 11, 480, 0, "얼음 같은 방어"),
    b4: U("b4", "눈보라 마법사", "frost", 2, "caster", 95, 10, 0, 12, 2200, { aoe: 1000, slow: 30 }, "적을 느리게 만들어요"),
    b5: U("b5", "서리 수호 갑옷", "frost", 3, "tank", 800, 18, 12, 12, 500, { auraDef: 3, auraRange: 3000 }, "넓은 범위의 방어 오라"),
    b6: U("b6", "얼음 용", "frost", 4, "caster", 480, 34, 0, 14, 2600, { aoe: 1300, slow: 30 }, "얼음 숨결로 적을 얼려요")
  };
  const UNIT_IDS = Object.keys(UNITS);
  const BYTIER = [[], [], [], [], []];
  UNIT_IDS.forEach(id => BYTIER[UNITS[id].tier].push(id));

  const E_ = (id, name, hp, atk, def, spd, rng, mv, leak, x) => Object.assign({ id, name, hp, atk, def, spd, rng, mv, leak }, x || {});
  const ENEMIES = {
    e1: E_("e1", "그림자 슬라임", 90, 8, 0, 10, 400, 40, 1),
    e2: E_("e2", "박쥐떼", 45, 6, 0, 7, 350, 90, 1),
    e3: E_("e3", "해골 병사", 150, 12, 2, 9, 400, 40, 1),
    e4: E_("e4", "해골 궁수", 90, 10, 0, 10, 2000, 35, 1),
    e5: E_("e5", "석상 거인", 600, 24, 8, 14, 450, 25, 3),
    e6: E_("e6", "유령", 110, 14, 0, 9, 400, 50, 1, { resist: 30 }),
    e7: E_("e7", "독 두꺼비", 200, 9, 0, 10, 400, 35, 1, { poison: 4 }),
    e8: E_("e8", "어둠 기사", 420, 30, 6, 11, 450, 38, 3),
    boss1: E_("boss1", "안개의 수문장", 4200, 45, 8, 12, 600, 20, 10, { boss: 1, summon: ["e1", 2, 150] }),
    boss2: E_("boss2", "심연의 군주", 9500, 70, 10, 12, 800, 20, 20, { boss: 1, summon: ["e3", 3, 150] })
  };
  const WAVES = [
    [["e1", 6]], [["e1", 6], ["e2", 4]], [["e3", 6], ["e1", 4]], [["e3", 6], ["e4", 4], ["e2", 4]],
    [["e7", 5], ["e3", 6], ["e4", 4]], [["boss1", 1], ["e1", 6]], [["e6", 6], ["e3", 6], ["e4", 4]],
    [["e5", 2], ["e7", 6], ["e2", 8]], [["e8", 2], ["e6", 6], ["e4", 6], ["e3", 6]],
    [["e5", 3], ["e8", 2], ["e7", 6], ["e4", 6]], [["e8", 4], ["e5", 3], ["e6", 8], ["e2", 10]],
    [["boss2", 1], ["e8", 2], ["e5", 2]]
  ];
  const RELICS = {
    atk: { name: "전투의 깃발", desc: "내 병사 공격력 +12%" },
    hp: { name: "수호의 방패", desc: "내 병사 체력 +18%" },
    spd: { name: "질풍의 장화", desc: "내 병사 공격 속도 +12%" },
    gold: { name: "행운의 주머니", desc: "라운드마다 골드 +2" },
    spin: { name: "여분의 손잡이", desc: "무료 스핀 +1" },
    line: { name: "룬의 공명", desc: "줄 보너스 2배" },
    base: { name: "등불 기름", desc: "요새 체력 +3 (모두에게)" },
    regen: { name: "생명의 이슬", desc: "내 병사가 3초마다 체력 5% 회복" },
    boss: { name: "사냥꾼의 표식", desc: "보스·정예에게 +25% 피해" },
    front: { name: "선봉의 투구", desc: "맨 앞줄 병사 체력 +25%" }
  };
  const RELIC_IDS = Object.keys(RELICS);
  const STAR_MULT = [0, 100, 220, 500];

  // ───── 난수 ─────
  function mix(a) { a = Math.imul(a ^ (a >>> 16), 0x85ebca6b); a = Math.imul(a ^ (a >>> 13), 0xc2b2ae35); return (a ^ (a >>> 16)) >>> 0; }
  function rngOf(seed, a, b, c) { let s = mix((seed ^ Math.imul(a + 1, 0x9e3779b1)) >>> 0); s = mix((s ^ Math.imul(b + 7, 0x85ebca6b)) >>> 0); s = mix((s ^ Math.imul(c + 13, 0xc2b2ae35)) >>> 0); return () => { s = (s + 0x6d2b79f5) >>> 0; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

  // ───── 상태 ─────
  function setup(np, seed) {
    if (np < 1 || np > 4) throw new Error("np");
    return {
      np, seed: seed >>> 0, round: 1, hp: 20 + 4 * (np - 1), maxhp: 20 + 4 * (np - 1), over: null,
      grids: Array.from({ length: np }, () => Array(9).fill(null)), // {id, star}
      gold: Array(np).fill(5), spins: Array(np).fill(0), relics: Array.from({ length: np }, () => []),
      offer: Array(np).fill(null), rr: Array(np).fill(0), kills: 0, last: null
    };
  }
  const clone = S => JSON.parse(JSON.stringify(S));
  const freeSpins = (S, p) => FREE_SPINS + (S.relics[p].includes("spin") ? 1 : 0);
  const spinCost = (S, p) => S.spins[p] < freeSpins(S, p) ? 0 : SPIN_COST;
  const tierWeights = r => r <= 3 ? [0, 70, 30, 0, 0] : r <= 6 ? [0, 45, 40, 15, 0] : r <= 9 ? [0, 25, 40, 28, 7] : [0, 10, 30, 40, 20];
  function pickUnit(rnd, round) {
    const w = tierWeights(round); let x = rnd() * 100, t = 1;
    for (let i = 1; i <= 4; i++) { if (x < w[i]) { t = i; break; } x -= w[i]; t = i; }
    const pool = BYTIER[t]; return pool[Math.floor(rnd() * pool.length) % pool.length];
  }
  function merge(grid) {
    let again = true, n = 0;
    while (again && n++ < 20) {
      again = false;
      const seen = {};
      grid.forEach((c, i) => { if (c && c.star < 3) { const k = c.id + c.star; (seen[k] = seen[k] || []).push(i); } });
      for (const k in seen) if (seen[k].length >= 3) {
        const [a, b, c] = seen[k]; grid[a] = { id: grid[a].id, star: grid[a].star + 1 }; grid[b] = null; grid[c] = null; again = true; break;
      }
    }
  }
  function offerFor(S, p) { // 이번 라운드 유물 후보 3개 (결정적)
    const rnd = rngOf(S.seed, 900 + S.round, p, S.rr[p]); const own = new Set(S.relics[p]);
    const pool = RELIC_IDS.filter(r => !own.has(r)), out = [];
    while (out.length < 3 && pool.length) out.push(pool.splice(Math.floor(rnd() * pool.length), 1)[0]);
    return out;
  }

  // ───── 준비 단계 행동 ─────
  function act(S, p, a) {
    if (S.over || !a || p < 0 || p >= S.np) return false;
    const g = S.grids[p];
    switch (a.t) {
      case "spin": {
        const lock = new Set(Array.isArray(a.lock) ? a.lock.filter(i => Number.isInteger(i) && i >= 0 && i < 9 && g[i]) : []);
        const cost = spinCost(S, p); if (S.gold[p] < cost) return false;
        S.gold[p] -= cost;
        const rnd = rngOf(S.seed, S.round, p, S.spins[p]); S.spins[p]++;
        for (let i = 0; i < 9; i++) if (!lock.has(i)) g[i] = { id: pickUnit(rnd, S.round), star: 1 };
        merge(g); return true;
      }
      case "swap": { if (!(a.a >= 0 && a.a < 9 && a.b >= 0 && a.b < 9) || a.a === a.b) return false; const t = g[a.a]; g[a.a] = g[a.b]; g[a.b] = t; return true; }
      case "sell": { if (!(a.i >= 0 && a.i < 9) || !g[a.i]) return false; S.gold[p] += UNITS[g[a.i].id].tier * g[a.i].star; g[a.i] = null; return true; }
      case "relic": {
        const o = S.offer[p]; if (!o || !Number.isInteger(a.i) || !o[a.i]) return false;
        const id = o[a.i]; S.relics[p].push(id); S.offer[p] = null;
        if (id === "base") { S.maxhp += 3; S.hp += 3; } return true;
      }
      case "rerollRelic": { if (!S.offer[p] || S.gold[p] < RELIC_REROLL) return false; S.gold[p] -= RELIC_REROLL; S.rr[p]++; S.offer[p] = offerFor(S, p); return true; }
      case "gift": {
        if (!Number.isInteger(a.to) || a.to === p || a.to < 0 || a.to >= S.np || !(a.i >= 0 && a.i < 9) || !g[a.i]) return false;
        const tg = S.grids[a.to], e = tg.indexOf(null); if (e < 0) return false;
        tg[e] = g[a.i]; g[a.i] = null; merge(tg); return true;
      }
      case "gold": { if (!Number.isInteger(a.to) || a.to === p || a.to < 0 || a.to >= S.np || !Number.isInteger(a.n) || a.n < 1 || a.n > S.gold[p]) return false; S.gold[p] -= a.n; S.gold[a.to] += a.n; return true; }
    }
    return false;
  }

  // ───── 줄 보너스 ─────
  const LINES = [[0, 1, 2], [3, 4, 5], [6, 7, 8], [0, 3, 6], [1, 4, 7], [2, 5, 8], [0, 4, 8], [2, 4, 6]];
  function lineBonus(S, p) { // 칸별 {hp, atk, spd} 퍼센트
    const g = S.grids[p], b = Array.from({ length: 9 }, () => ({ hp: 0, atk: 0, spd: 0 })), dbl = S.relics[p].includes("line") ? 2 : 1, lines = [];
    LINES.forEach(L => {
      const c = L.map(i => g[i]); if (c.some(x => !x)) return;
      const f = UNITS[c[0].id].fac; if (!c.every(x => UNITS[x.id].fac === f)) return;
      lines.push({ L, f });
      L.forEach(i => { if (f === "forest") b[i].hp += 25 * dbl; else if (f === "flame") b[i].atk += 25 * dbl; else b[i].spd += 20 * dbl; });
    });
    b.forEach(x => { x.hp = Math.min(x.hp, 100); x.atk = Math.min(x.atk, 100); x.spd = Math.min(x.spd, 60); });
    return { b, lines };
  }

  // ───── 전투 ─────
  const waveFor = (S) => {
    const w = WAVES[Math.min(S.round, ROUNDS) - 1], hpm = 100 + 20 * (S.round - 1), atkm = 100 + 9 * (S.round - 1), cm = 100 + 85 * (S.np - 1), dn = [0, 48, 66, 90, 100][S.np];
    const list = [];
    w.forEach(([id, n]) => { const cnt = ENEMIES[id].boss ? n : Math.ceil(n * cm / 100); for (let i = 0; i < cnt; i++) list.push(id); });
    // 섞어서 순서대로 등장 (결정적)
    const rnd = rngOf(S.seed, 500 + S.round, 0, 0);
    for (let i = list.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [list[i], list[j]] = [list[j], list[i]]; }
    if (w[0] && ENEMIES[w[0][0]].boss) { const k = list.indexOf(w[0][0]); list.splice(k, 1); list.push(w[0][0]); }
    const bossHpScale = 100 + 40 * (S.np - 1);
    return { list, hpm: Math.floor(hpm * dn / 100), atkm: Math.floor(atkm * dn / 100), bossHpScale };
  };
  function buildUnits(S) {
    const us = [];
    for (let p = 0; p < S.np; p++) {
      const lb = lineBonus(S, p), R = S.relics[p];
      S.grids[p].forEach((c, i) => {
        if (!c) return;
        const d = UNITS[c.id], m = STAR_MULT[c.star], col = i % 3, row = Math.floor(i / 3);
        let hp = d.hp * m / 100, atk = d.atk * m / 100;
        hp = hp * (100 + lb.b[i].hp + (R.includes("hp") ? 18 : 0) + (R.includes("front") && col === 0 ? 25 : 0)) / 100;
        atk = atk * (100 + lb.b[i].atk + (R.includes("atk") ? 12 : 0)) / 100;
        const spdPct = lb.b[i].spd + (R.includes("spd") ? 12 : 0);
        us.push({ id: c.id, star: c.star, p, cell: i, d, x: 3200 - col * 800 + p * 120 + row * 60, hp: Math.floor(hp), maxhp: Math.floor(hp), atk: Math.floor(atk),
          def: d.def, spd: Math.max(2, Math.floor(d.spd * 100 / (100 + spdPct))), cd: 2 + ((p * 3 + i) % 4), alive: true, revived: 0, slow: 0, regen: R.includes("regen"), boss: R.includes("boss"), hcd: d.healEvery || 0, hacd: d.healAllEvery || 0, rcd: 30 });
      });
    }
    return us;
  }
  function fight(S, withFrames) {
    const us = buildUnits(S), W = waveFor(S), en = [], frames = [];
    let spawnI = 0, leaked = 0, kills = 0;
    const mkEnemy = (id, x) => {
      const d = ENEMIES[id], hp = Math.floor(d.hp * W.hpm / 100 * (d.boss ? W.bossHpScale / 100 : 1));
      return { id, d, x, hp, maxhp: hp, atk: Math.floor(d.atk * W.atkm / 100), def: d.def, cd: 3, alive: true, slow: 0, slowT: 0, poisonT: 0, sc: 0 };
    };
    const live = a => { for (let i = 0; i < a.length; i++) if (a[i].alive) return true; return false; };
    let evAcc = [];
    const dealU = (e, u, n) => { // 적 → 병사
      let dmg = Math.max(1, n - u.def - u.auraDef);
      u.hp -= dmg; if (u.hp <= 0) { if (u.d.revive && !u.revived) { u.revived = 1; u.hp = Math.floor(u.maxhp / 2); evAcc.push([7, us.indexOf(u), 0]); } else { u.hp = 0; u.alive = false; evAcc.push([4, us.indexOf(u), 0]); } }
      return dmg;
    };
    const dealE = (e, n, boss) => {
      let dmg = Math.max(1, n - e.def); if (e.d.resist) dmg = Math.max(1, Math.floor(dmg * (100 - e.d.resist) / 100));
      if (boss && (e.d.boss || e.id === "e8" || e.id === "e5")) dmg = Math.floor(dmg * 125 / 100);
      e.hp -= dmg; if (e.hp <= 0) { e.alive = false; kills++; evAcc.push([3, en.indexOf(e), dmg]); }
      return dmg;
    };
    for (let t = 0; t < TICK_MAX; t++) {
      // 등장
      if (spawnI < W.list.length && t % 5 === 0) { en.push(mkEnemy(W.list[spawnI], LANE + (spawnI % 3) * 40)); spawnI++; }
      const ev = evAcc;
      // 오라 계산
      us.forEach(u => { u.auraDef = 0; });
      us.forEach(a => { if (a.alive && a.d.auraDef) us.forEach(b => { if (b.alive && Math.abs(b.x - a.x) <= a.d.auraRange && b.auraDef < a.d.auraDef) b.auraDef = a.d.auraDef; }); });
      // 병사 행동
      us.forEach((u, ui) => {
        if (!u.alive) return;
        if (u.regen && t % 30 === 15) u.hp = Math.min(u.maxhp, u.hp + Math.floor(u.maxhp * 5 / 100));
        if (u.d.healAllPct && --u.hacd <= 0) { u.hacd = u.d.healAllEvery; us.forEach(b => { if (b.alive) b.hp = Math.min(b.maxhp, b.hp + Math.floor(b.maxhp * u.d.healAllPct / 100)); }); ev.push([0, ui, -1]); }
        if (u.d.heal && --u.hcd <= 0) {
          let best = null; us.forEach(b => { if (b.alive && b.hp < b.maxhp && Math.abs(b.x - u.x) <= u.d.healRange && (!best || b.hp / b.maxhp < best.hp / best.maxhp)) best = b; });
          if (best) { u.hcd = u.d.healEvery; best.hp = Math.min(best.maxhp, best.hp + Math.floor(u.d.heal * STAR_MULT[u.star] / 100)); ev.push([6, ui, us.indexOf(best), Math.floor(u.d.heal * STAR_MULT[u.star] / 100)]); } else u.hcd = 2;
        }
        if (--u.cd > 0) return;
        let tg = null, td = 1e9; en.forEach(e => { if (e.alive && e.x <= LANE) { const dx = e.x - u.x; if (dx <= u.d.rng && dx > -200 && Math.abs(dx) < td) { td = Math.abs(dx); tg = e; } } });
        if (!tg) { u.cd = 1; return; }
        u.cd = u.slow > 0 ? Math.ceil(u.spd * 1.3) : u.spd;
        const ti = en.indexOf(tg);
        let main = 0;
        if (u.d.aoe) en.forEach(e => { if (e.alive && Math.abs(e.x - tg.x) <= u.d.aoe) { const dd = dealE(e, u.atk, u.boss); if (e === tg) main = dd; else ev.push([9, en.indexOf(e), dd]); if (u.d.slow) { e.slowT = 15; e.slow = u.d.slow; } } });
        else main = dealE(tg, u.atk, u.boss);
        ev.push([1, ui, ti, main, u.d.aoe ? 1 : 0]);
      });
      // 적 행동
      en.forEach((e, ei) => {
        if (!e.alive) return;
        if (e.poisonT > 0 && t % 10 === 0) { /* 독은 병사에게만 */ }
        if (e.slowT > 0) e.slowT--; else e.slow = 0;
        if (e.d.summon && t > 0 && t % e.d.summon[2] === 0) { for (let k = 0; k < e.d.summon[1]; k++) en.push(mkEnemy(e.d.summon[0], e.x + 60 + k * 40)); ev.push([8, ei, 0]); }
        let tg = null, td = 1e9; us.forEach(u => { if (u.alive) { const dx = e.x - u.x; if (dx >= -100 && dx <= e.d.rng && dx < td) { td = dx; tg = u; } } });
        if (tg) {
          if (--e.cd <= 0) { e.cd = e.d.spd; const dd = dealU(e, tg, e.atk); if (e.d.poison) tg.poison = 30, tg.pdmg = e.d.poison; ev.push([2, ei, us.indexOf(tg), dd]); }
        } else {
          e.x -= Math.max(5, Math.floor(e.d.mv * (100 - e.slow) / 100));
          if (e.x <= 400) { e.alive = false; leaked += e.d.leak; ev.push([5, ei, e.d.leak]); }
        }
      });
      us.forEach(u => { if (u.alive && u.poison > 0) { u.poison--; if (t % 10 === 0) { u.hp -= u.pdmg; if (u.hp <= 0) u.alive = false; } } });
      if (withFrames && t % 2 === 1) { frames.push({ t, u: us.map(u => u.alive ? Math.max(1, Math.round(u.hp * 100 / u.maxhp)) : 0), e: en.filter(e => e.alive).map(e => [e.id, e.x, Math.max(1, Math.round(e.hp * 100 / e.maxhp)), en.indexOf(e)]), ev }); evAcc = []; } else if (!withFrames) evAcc = [];
      if (spawnI >= W.list.length && !live(en)) break;
    }
    en.forEach(e => { if (e.alive) { leaked += e.d.leak; e.alive = false; } });
    return { leaked, kills, frames, units: us.map(u => ({ id: u.id, star: u.star, p: u.p, cell: u.cell, x: u.x })), total: W.list.length };
  }

  // ───── 라운드 처리 ─────
  function startRound(S) {
    for (let p = 0; p < S.np; p++) { S.spins[p] = 0; S.rr[p] = 0; S.offer[p] = offerFor(S, p); }
  }
  /** acts: [플레이어별 행동 배열], 모든 행동을 순서대로 적용하고 전투를 돌려요. */
  function resolve(S, acts, opts) {
    if (S.over) return null;
    for (let p = 0; p < S.np; p++) (acts[p] || []).forEach(a => act(S, p, a));
    const res = fight(S, opts && opts.frames);
    S.hp -= res.leaked; S.kills += res.kills; S.last = { round: S.round, leaked: res.leaked, kills: res.kills, total: res.total };
    if (S.hp <= 0) { S.hp = 0; S.over = { win: false, why: S.round + "라운드에서 요새가 무너졌어요" }; return res; }
    if (S.round >= ROUNDS) { S.over = { win: true, why: "모든 웨이브를 막아냈어요!" }; return res; }
    S.round++;
    for (let p = 0; p < S.np; p++) { S.gold[p] += 4 + Math.floor(S.round / 2) + (S.relics[p].includes("gold") ? 2 : 0); }
    startRound(S); return res;
  }

  // ───── 컴퓨터 플레이어 ─────
  function cellScore(g, i) {
    const c = g[i]; if (!c) return 0; const d = UNITS[c.id];
    const same = g.filter(x => x && x.id === c.id && x.star === c.star).length;
    const fac = g.filter(x => x && UNITS[x.id].fac === d.fac).length;
    return d.tier * 10 + c.star * 18 + (same >= 2 ? 22 : 0) + fac * 2 + (d.role === "tank" ? 3 : 0);
  }
  function botPlan(S, p) {
    const W = clone(S), plan = []; const g = () => W.grids[p];
    if (W.offer[p]) { // 유물: 점수 높은 순
      const pri = ["atk", "hp", "line", "boss", "gold", "spin", "front", "spd", "regen", "base"], o = W.offer[p];
      let best = 0; o.forEach((r, i) => { if (pri.indexOf(r) < pri.indexOf(o[best])) best = i; });
      const a = { t: "relic", i: best }; act(W, p, a); plan.push(a);
    }
    const target = 9; let tries = 0;
    while (tries++ < 8) {
      const cost = spinCost(W, p); if (cost > W.gold[p] || (cost > 0 && W.gold[p] < 3 + (tries > 4 ? 99 : 0))) break;
      if (tries > freeSpins(W, p) + 1 && g().every(Boolean) && g().filter((c, i) => cellScore(g(), i) >= 28).length >= 6) break;
      const sc = g().map((c, i) => ({ i, s: cellScore(g(), i) })).sort((a, b) => b.s - a.s);
      const keep = sc.filter(x => x.s >= 24 + tries * 2 && g()[x.i]).slice(0, Math.min(8, 2 + tries * 2)).map(x => x.i);
      const a = { t: "spin", lock: tries === 1 && !g().some(Boolean) ? [] : keep };
      if (!act(W, p, a)) break; plan.push(a);
      if (plan.filter(x => x.t === "spin").length >= freeSpins(W, p) + 1 + (W.gold[p] >= 6 ? 1 : 0)) break;
    }
    // 정렬: 탱커는 앞줄(열 0), 원거리/마법/치유는 뒷줄
    const want = c => { const r = UNITS[c.id].role; return r === "tank" || r === "melee" ? 0 : r === "healer" ? 2 : 1; };
    for (let k = 0; k < 6; k++) { let moved = false; for (let i = 0; i < 9 && !moved; i++) for (let j = i + 1; j < 9; j++) { const a = g()[i], b = g()[j]; if (a && b && (i % 3) !== (j % 3)) { const ci = i % 3, cj = j % 3; const cur = Math.abs(ci - want(a)) + Math.abs(cj - want(b)), alt = Math.abs(cj - want(a)) + Math.abs(ci - want(b)); if (alt < cur) { const s = { t: "swap", a: i, b: j }; act(W, p, s); plan.push(s); moved = true; break; } } } if (!moved) break; }
    return plan;
  }

  return { ROUNDS, FREE_SPINS, SPIN_COST, RELIC_REROLL, FACTIONS, UNITS, UNIT_IDS, ENEMIES, WAVES, RELICS, STAR_MULT, LINES, setup, clone, startRound, act, resolve, fight, lineBonus, freeSpins, spinCost, waveFor, offerFor, botPlan, cellScore, merge };
});
