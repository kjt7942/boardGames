/* 금지된 섬 — 순수 규칙 엔진 (UI·네트워크 없음, Node 테스트 가능)
 * 상태는 (np, seed, level) 과 "행동 로그"의 순수 함수입니다.
 *   S = setup(np, seed, level);  apply(S, action) -> true/false (거짓이면 상태는 그대로)
 * 모든 클라이언트가 같은 로그를 같은 순서로 적용하므로 같은 상태가 됩니다.
 * 행동 a: {p, t, ...}
 *   move{to} fly{to} nav{who,to} shore{at} give{to,card} capture{} end{}
 *   heli{card,who:[..],to} sand{at} swim{to} discard{card}
 */
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else root.FIE = factory();
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";
  const ROWS = [[2, 3], [1, 2, 3, 4], [0, 1, 2, 3, 4, 5], [0, 1, 2, 3, 4, 5], [1, 2, 3, 4], [2, 3]];
  const CELLS = []; ROWS.forEach((cs, r) => cs.forEach(c => CELLS.push({ r, c })));
  const CELL_AT = {}; CELLS.forEach((x, i) => { CELL_AT[x.r + "," + x.c] = i; });

  const TILES = {
    breakers_bridge: "부서진 다리", bronze_gate: "청동 문", cave_embers: "불씨 동굴", cave_shadows: "그림자 동굴",
    cliffs: "버려진 절벽", copper_gate: "구리 문", coral_palace: "산호 궁전", crimson_forest: "진홍빛 숲",
    dunes: "속임수 사구", fools_landing: "바보의 착륙지", gold_gate: "황금 문", howling_garden: "울부짖는 정원",
    iron_gate: "철문", lost_lagoon: "잃어버린 석호", misty_marsh: "안개 늪", observatory: "관측소",
    phantom_rock: "유령 바위", silver_gate: "은 문", temple_moon: "달의 신전", temple_sun: "태양의 신전",
    tidal_palace: "조수 궁전", twilight_hollow: "황혼의 골짜기", watchtower: "감시탑", whispering_garden: "속삭이는 정원"
  };
  const TREASURES = ["earth", "fire", "wind", "ocean"];
  const TR_NAME = { earth: "대지의 돌", fire: "불의 수정", wind: "바람의 석상", ocean: "대양의 성배" };
  const TR_TILES = { earth: ["temple_moon", "temple_sun"], fire: ["cave_embers", "cave_shadows"], wind: ["howling_garden", "whispering_garden"], ocean: ["coral_palace", "tidal_palace"] };
  const TILE_TR = {}; TREASURES.forEach(t => TR_TILES[t].forEach(id => { TILE_TR[id] = t; }));
  const ROLES = {
    pilot:     { name: "파일럿",   start: "fools_landing", desc: "턴마다 한 번, 행동 1개로 섬의 아무 타일로 날아가요." },
    navigator: { name: "항해사",   start: "gold_gate",     desc: "행동 1개로 다른 플레이어를 최대 2칸 옮겨요." },
    engineer:  { name: "기술자",   start: "bronze_gate",   desc: "행동 1개로 침수 타일 2개를 복구해요." },
    diver:     { name: "잠수부",   start: "iron_gate",     desc: "침수·침몰 타일을 통과해 이동할 수 있어요." },
    messenger: { name: "전령",     start: "silver_gate",   desc: "아무리 멀어도 다른 플레이어에게 카드를 줄 수 있어요." },
    explorer:  { name: "탐험가",   start: "copper_gate",   desc: "대각선으로도 이동하고 복구할 수 있어요." }
  };
  const ROLE_IDS = Object.keys(ROLES);
  const HAND_MAX = 5, LEVEL_MAX = 10;
  const floodCount = lv => lv <= 2 ? 2 : lv <= 5 ? 3 : lv <= 7 ? 4 : 5;

  function rand(S) { // mulberry32, 상태 안에 진행도 저장
    S.rs = (S.rs + 0x6D2B79F5) >>> 0; let t = S.rs;
    t = Math.imul(t ^ t >>> 15, t | 1); t ^= t + Math.imul(t ^ t >>> 7, t | 61);
    return ((t ^ t >>> 14) >>> 0) / 4294967296;
  }
  function shuffle(S, a) { a = a.slice(); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rand(S) * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; }
  const ev = (S, e) => { S.evq.push(e); };

  function setup(np, seed, level) {
    if (np < 1 || np > 4) throw new Error("np");
    const S = { np, rs: seed >>> 0, level: Math.max(1, Math.min(4, level || 1)), easy: level === 0, evq: [], pending: [], over: null, stage: "actions", n: 0, acts: 3, turn: 0, engHalf: false, flown: false, got: [false, false, false, false], turns: 1 };
    const ids = shuffle(S, Object.keys(TILES));
    S.slots = ids.map(id => ({ id, st: 0 }));
    const roles = shuffle(S, ROLE_IDS).slice(0, np);
    S.pawns = roles.map(role => ({ role, at: S.slots.findIndex(s => s.id === ROLES[role].start) }));
    S.fdeck = shuffle(S, Object.keys(TILES)); S.fdisc = [];
    for (let i = 0; i < 6; i++) { const id = S.fdeck.pop(); S.slots.find(s => s.id === id).st = 1; S.fdisc.push(id); }
    let td = [];
    TREASURES.forEach(t => { for (let i = 0; i < 5; i++) td.push(t); });
    td.push("heli", "heli", "heli", "sand", "sand");
    td = shuffle(S, td);
    S.hands = Array.from({ length: np }, () => []);
    for (let p = 0; p < np; p++) { S.hands[p].push(td.pop(), td.pop()); }
    td.push("water", "water", "water");
    S.tdeck = shuffle(S, td); S.tdisc = [];
    return S;
  }

  // ── 지도 도우미 ──
  const cellOf = i => CELLS[i];
  function orth(i) { const { r, c } = CELLS[i], o = []; [[-1, 0], [1, 0], [0, -1], [0, 1]].forEach(([dr, dc]) => { const j = CELL_AT[(r + dr) + "," + (c + dc)]; if (j !== undefined) o.push(j); }); return o; }
  function diag(i) { const { r, c } = CELLS[i], o = []; [[-1, -1], [-1, 1], [1, -1], [1, 1]].forEach(([dr, dc]) => { const j = CELL_AT[(r + dr) + "," + (c + dc)]; if (j !== undefined) o.push(j); }); return o; }
  const live = (S, i) => S.slots[i].st < 2;
  // 이동/수영 가능한 목적지
  function reach(S, p, from) {
    const role = S.pawns[p].role, out = new Set();
    if (role === "diver") {
      const seen = new Set([from]), q = [from];
      while (q.length) {
        const x = q.shift();
        for (const n of orth(x)) {
          if (seen.has(n)) continue; seen.add(n);
          if (live(S, n)) { out.add(n); if (S.slots[n].st >= 1) q.push(n); } else q.push(n);
        }
      }
    } else {
      orth(from).forEach(n => { if (live(S, n)) out.add(n); });
      if (role === "explorer") diag(from).forEach(n => { if (live(S, n)) out.add(n); });
    }
    out.delete(from);
    return [...out];
  }
  const moveTargets = (S, p) => reach(S, p, S.pawns[p].at).filter(i => live(S, i));
  function shoreTargets(S, p) {
    const at = S.pawns[p].at, c = [at, ...orth(at)];
    if (S.pawns[p].role === "explorer") c.push(...diag(at));
    return c.filter(i => S.slots[i].st === 1);
  }
  const flyTargets = (S) => S.slots.map((s, i) => i).filter(i => live(S, i));
  function navTargets(S, who) { // 1~2칸 직교 이동
    const from = S.pawns[who].at, out = new Set();
    orth(from).forEach(a => { if (live(S, a)) { out.add(a); orth(a).forEach(b => { if (live(S, b)) out.add(b); }); } });
    out.delete(from); return [...out];
  }
  const sameTile = (S, p, q) => S.pawns[p].at === S.pawns[q].at;
  function giveTargets(S, p) {
    const msg = S.pawns[p].role === "messenger";
    return S.pawns.map((_, q) => q).filter(q => q !== p && (msg || sameTile(S, p, q)));
  }
  function canCapture(S, p) {
    const id = S.slots[S.pawns[p].at].id, tr = TILE_TR[id];
    if (tr === undefined) return -1;
    const k = TREASURES.indexOf(tr);
    return !S.got[k] && S.hands[p].filter(c => c === tr).length >= 4 ? k : -1;
  }

  // ── 흐름 ──
  function lose(S, why) { if (!S.over) { S.over = { win: false, why }; ev(S, { k: "over", win: false, why }); } }
  function checkLose(S) {
    if (S.over) return;
    const fl = S.slots.find(s => s.id === "fools_landing");
    if (fl.st === 2) return lose(S, "바보의 착륙지가 가라앉았어요");
    for (let k = 0; k < 4; k++) if (!S.got[k] && TR_TILES[TREASURES[k]].every(id => S.slots.find(s => s.id === id).st === 2))
      return lose(S, TR_NAME[TREASURES[k]] + " 타일 두 곳이 모두 가라앉았어요");
    if (S.level >= LEVEL_MAX) return lose(S, "수위가 너무 높아졌어요");
    for (const q of S.pending) if (q.t === "swim" && reach(S, q.p, S.pawns[q.p].at).filter(i => live(S, i)).length === 0) return lose(S, S_NAME(S, q.p) + " 모험가가 헤엄칠 곳이 없어요");
  }
  const S_NAME = (S, p) => ROLES[S.pawns[p].role].name;

  function sinkSlot(S, i) {
    S.slots[i].st = 2; ev(S, { k: "sink", slot: i, id: S.slots[i].id });
    S.pawns.forEach((w, p) => { if (w.at === i && !S.pending.some(q => q.t === "swim" && q.p === p)) S.pending.push({ t: "swim", p }); });
  }
  function floodDraw(S) {
    if (!S.fdeck.length) { S.fdeck = shuffle(S, S.fdisc); S.fdisc = []; }
    if (!S.fdeck.length) return;
    const id = S.fdeck.pop(), i = S.slots.findIndex(s => s.id === id);
    if (S.slots[i].st === 0) { S.slots[i].st = 1; S.fdisc.push(id); ev(S, { k: "flood", slot: i, id }); }
    else if (S.slots[i].st === 1) sinkSlot(S, i);
  }
  function treasureDraw(S, p) {
    if (!S.tdeck.length) { S.tdeck = shuffle(S, S.tdisc); S.tdisc = []; }
    if (!S.tdeck.length) return;
    const c = S.tdeck.pop();
    if (c === "water") {
      S.level++; if (!S.easy) S.tdisc.push(c);
      S.fdeck = S.fdeck.concat(shuffle(S, S.fdisc)); S.fdisc = [];
      ev(S, { k: "water", level: S.level });
    } else { S.hands[p].push(c); ev(S, { k: "draw", p, c }); }
  }
  function cleanPending(S) {
    S.pending = S.pending.filter(q => q.t === "swim" ? S.slots[S.pawns[q.p].at].st === 2 : S.hands[q.p].length > HAND_MAX);
  }
  function pump(S) {
    let guard = 0;
    while (!S.over && guard++ < 200) {
      cleanPending(S); checkLose(S); if (S.over || S.pending.length) return;
      if (S.stage === "tdraw") {
        for (; S.n > 0; S.n--) { treasureDraw(S, S.turn); checkLose(S); if (S.over) return; }
        if (S.hands[S.turn].length > HAND_MAX) { S.pending.push({ t: "discard", p: S.turn }); continue; }
        S.stage = "flood"; S.n = floodCount(S.level); ev(S, { k: "floodstart", n: S.n });
      } else if (S.stage === "flood") {
        if (S.n > 0) { S.n--; floodDraw(S); }
        else {
          S.turn = (S.turn + 1) % S.np; S.acts = 3; S.engHalf = false; S.flown = false; S.stage = "actions"; S.turns++;
          ev(S, { k: "turn", p: S.turn }); return;
        }
      } else return;
    }
  }

  // ── 행동 ──
  const isCard = c => c === "heli" || c === "sand";
  function apply(S, a) {
    if (S.over || !a || typeof a.t !== "string" || !Number.isInteger(a.p) || a.p < 0 || a.p >= S.np) return false;
    S.evq = S.evq.length > 200 ? [] : S.evq;
    const p = a.p, pw = S.pawns[p], head = S.pending[0], inActions = S.stage === "actions" && !S.pending.length && S.turn === p;
    const spend = (n = 1) => { S.acts -= n; };
    const slotOk = i => Number.isInteger(i) && i >= 0 && i < 24;
    const other = () => { S.engHalf = false; };
    switch (a.t) {
      case "move": {
        if (!inActions || S.acts < 1 || !slotOk(a.to) || !moveTargets(S, p).includes(a.to)) return false;
        other(); spend(); pw.at = a.to; ev(S, { k: "move", p, to: a.to }); break;
      }
      case "fly": {
        if (!inActions || S.acts < 1 || pw.role !== "pilot" || S.flown || !slotOk(a.to) || !live(S, a.to) || a.to === pw.at) return false;
        other(); spend(); S.flown = true; pw.at = a.to; ev(S, { k: "move", p, to: a.to, fly: true }); break;
      }
      case "nav": {
        if (!inActions || S.acts < 1 || pw.role !== "navigator" || !Number.isInteger(a.who) || a.who < 0 || a.who >= S.np || a.who === p || !slotOk(a.to) || !navTargets(S, a.who).includes(a.to)) return false;
        other(); spend(); S.pawns[a.who].at = a.to; ev(S, { k: "move", p: a.who, to: a.to, by: p }); break;
      }
      case "shore": {
        if (!inActions || !slotOk(a.at) || !shoreTargets(S, p).includes(a.at)) return false;
        const free = pw.role === "engineer" && S.engHalf;
        if (!free && S.acts < 1) return false;
        if (free) S.engHalf = false; else { spend(); S.engHalf = pw.role === "engineer"; }
        S.slots[a.at].st = 0; S.fdisc = S.fdisc.filter(id => id !== S.slots[a.at].id); ev(S, { k: "shore", slot: a.at, p }); break;
      }
      case "give": {
        if (!inActions || S.acts < 1 || !Number.isInteger(a.to) || !giveTargets(S, p).includes(a.to) || !TREASURES.includes(a.card)) return false;
        const i = S.hands[p].indexOf(a.card); if (i < 0) return false;
        other(); spend(); S.hands[p].splice(i, 1); S.hands[a.to].push(a.card);
        ev(S, { k: "give", p, to: a.to, c: a.card });
        if (S.hands[a.to].length > HAND_MAX) S.pending.push({ t: "discard", p: a.to });
        break;
      }
      case "capture": {
        if (!inActions || S.acts < 1) return false;
        const k = canCapture(S, p); if (k < 0) return false;
        other(); spend(); let n = 4;
        S.hands[p] = S.hands[p].filter(c => { if (c === TREASURES[k] && n > 0) { n--; S.tdisc.push(c); return false; } return true; });
        S.got[k] = true; ev(S, { k: "capture", p, tr: k }); break;
      }
      case "end": {
        if (!inActions) return false;
        other(); S.stage = "tdraw"; S.n = 2; ev(S, { k: "end", p }); break;
      }
      case "swim": {
        if (!head || head.t !== "swim" || head.p !== p || !slotOk(a.to) || !live(S, a.to) || !reach(S, p, pw.at).includes(a.to)) return false;
        pw.at = a.to; ev(S, { k: "move", p, to: a.to, swim: true }); break;
      }
      case "discard": {
        if (!head || head.t !== "discard" || head.p !== p) return false;
        const i = S.hands[p].indexOf(a.card); if (i < 0) return false;
        S.hands[p].splice(i, 1); S.tdisc.push(a.card); ev(S, { k: "discard", p, c: a.card }); break;
      }
      case "sand": {
        const i = S.hands[p].indexOf("sand");
        if (i < 0 || !slotOk(a.at) || S.slots[a.at].st !== 1) return false;
        S.hands[p].splice(i, 1); S.tdisc.push("sand"); S.slots[a.at].st = 0; S.fdisc = S.fdisc.filter(id => id !== S.slots[a.at].id);
        ev(S, { k: "shore", slot: a.at, p, sand: true }); break;
      }
      case "heli": {
        const i = S.hands[p].indexOf("heli");
        const who = Array.isArray(a.who) ? [...new Set(a.who)] : [];
        if (i < 0 || !who.length || !slotOk(a.to) || !live(S, a.to)) return false;
        if (!who.every(q => Number.isInteger(q) && q >= 0 && q < S.np)) return false;
        const from = S.pawns[who[0]].at;
        if (!who.every(q => S.pawns[q].at === from) || from === a.to) {
          // 모두 한 타일 위에 있어야 하고 제자리 이동은 불가
          const winTry = S.got.every(Boolean) && S.pawns.every(w => S.slots[w.at].id === "fools_landing") && who.length === S.np;
          if (!winTry) return false;
        }
        S.hands[p].splice(i, 1); S.tdisc.push("heli");
        if (S.got.every(Boolean) && S.pawns.every(w => S.slots[w.at].id === "fools_landing") && who.length === S.np) {
          S.over = { win: true, why: "모두 헬리콥터로 섬을 탈출했어요!" }; ev(S, { k: "over", win: true, why: S.over.why }); return true;
        }
        who.forEach(q => { S.pawns[q].at = a.to; });
        ev(S, { k: "heli", p, who, to: a.to }); break;
      }
      default: return false;
    }
    pump(S);
    return true;
  }

  /** 지금 이 플레이어가 할 수 있는 일이 있는지 (UI 도우미) */
  function waitingOn(S) { return S.pending.length ? S.pending[0].p : S.turn; }

  // ── 컴퓨터 플레이어 (솔로 모드): 지금 이 플레이어(p)가 해야 할 행동 하나를 돌려줍니다 ──
  const slotOfId = (S, id) => S.slots.findIndex(s => s.id === id);
  function distMap(S, p, from) { // from 에서 p 가 걸어서 닿는 거리 (살아있는 타일만)
    const d = {}; d[from] = 0; const q = [from];
    while (q.length) { const x = q.shift(); for (const n of reach(S, p, x)) if (d[n] === undefined) { d[n] = d[x] + 1; q.push(n); } }
    return d;
  }
  const cnt = (S, p, tr) => S.hands[p].filter(c => c === tr).length;
  function critical(S, i) { // 잃으면 안 되는 타일인가
    const id = S.slots[i].id;
    if (id === "fools_landing") return true;
    const tr = TILE_TR[id]; if (tr === undefined) return false;
    return !S.got[TREASURES.indexOf(tr)];
  }
  function urgent(S, i) { // 지금 당장 지켜야 하는 타일 (바보의 착륙지, 짝 타일이 이미 위험한 보물 타일)
    const id = S.slots[i].id;
    if (id === "fools_landing") return true;
    const tr = TILE_TR[id]; if (tr === undefined || S.got[TREASURES.indexOf(tr)]) return false;
    return true;
  }
  function bot(S, p) {
    if (S.over) return null;
    const head = S.pending[0], pw = S.pawns[p], hand = S.hands[p], A = o => Object.assign({ p }, o);
    const allGot = S.got.every(Boolean), fl = slotOfId(S, "fools_landing");
    const flooded = () => S.slots.map((s, i) => s.st === 1 ? i : -1).filter(i => i >= 0);
    const sandSave = () => { // 모래주머니로 지킬 타일
      if (!hand.includes("sand")) return null;
      const f = flooded().filter(i => critical(S, i) || S.pawns.some(w => w.at === i));
      f.sort((a, b) => (critical(S, b) - critical(S, a)));
      return f.length ? f[0] : null;
    };
    if (head && head.t === "swim") {
      if (head.p !== p) return null;
      const goal = allGot ? fl : S.pawns.findIndex((w, q) => q !== p && S.slots[w.at].st < 2) >= 0 ? S.pawns.find((w, q) => q !== p && S.slots[w.at].st < 2).at : fl;
      const d = S.slots[goal].st < 2 ? distMapStatic(goal) : null;
      function distMapStatic(g) { const m = {}; m[g] = 0; const qq = [g]; while (qq.length) { const x = qq.shift(); for (const n of orth(x)) if (m[n] === undefined) { m[n] = m[x] + 1; qq.push(n); } } return m; }
      const opts = reach(S, p, pw.at).filter(i => live(S, i));
      if (!opts.length) return null;
      opts.sort((a, b) => (S.slots[a].st - S.slots[b].st) * 3 + ((d ? d[a] : 0) - (d ? d[b] : 0)));
      return A({ t: "swim", to: opts[0] });
    }
    if (head && head.t === "discard") {
      if (head.p !== p) return null;
      const sv = sandSave(); if (sv !== null) return A({ t: "sand", at: sv });
      // 쓸모없는 카드부터 버림: 이미 얻은 보물 > 가장 적은 보물 > 모래주머니 > 헬리콥터
      const score = c => {
        if (c === "heli") return 100; if (c === "sand") return 60;
        const k = TREASURES.indexOf(c); if (S.got[k]) return 0;
        const mine = cnt(S, p, c), others = Math.max(0, ...S.pawns.map((_, q) => q === p ? 0 : cnt(S, q, c)));
        return 10 + mine * 5 + others;
      };
      const c = hand.slice().sort((a, b) => score(a) - score(b))[0];
      return A({ t: "discard", card: c });
    }
    if (S.stage !== "actions" || S.turn !== p) return null;
    // 1) 이길 수 있으면 탈출
    if (hand.includes("heli") && allGot && S.pawns.every(w => w.at === fl)) {
      const to = S.slots.findIndex((s, i) => s.st < 2 && i !== fl);
      return A({ t: "heli", card: "heli", who: S.pawns.map((_, q) => q), to });
    }
    // 2) 위험한 침수 타일은 모래주머니로
    const sv = sandSave(); if (sv !== null && critical(S, sv)) return A({ t: "sand", at: sv });
    if (S.acts < 1 && !(pw.role === "engineer" && S.engHalf)) return A({ t: "end" });
    // 3) 보물 획득
    if (S.acts >= 1 && canCapture(S, p) >= 0) return A({ t: "capture" });
    // 4) 카드 건네기: 같은 보물을 더 많이 가진 동료에게 몰아주기
    if (S.acts >= 1) {
      let best = null;
      for (const q of giveTargets(S, p)) for (const tr of TREASURES) {
        if (S.got[TREASURES.indexOf(tr)] || !hand.includes(tr)) continue;
        const gain = cnt(S, q, tr) - cnt(S, p, tr);
        if (gain > 0 || (gain === 0 && cnt(S, q, tr) >= 2 && q < p && false)) { if (!best || gain > best.gain) best = { q, tr, gain }; }
      }
      if (best) return A({ t: "give", to: best.q, card: best.tr });
    }
    // 5) 위험한 타일 보수
    const sh = shoreTargets(S, p);
    const crit = sh.filter(i => critical(S, i));
    const urg = sh.filter(i => urgent(S, i));
    if (urg.length && (S.acts >= 1 || S.engHalf)) return A({ t: "shore", at: urg[0] });
    // 6) 목표 정하기
    let goal = null;
    const dmine = distMap(S, p, pw.at);
    const rescue = () => { // 침수된 중요 타일 중 내가 가장 가까운 곳
      const dms = S.pawns.map((_, q) => q === p ? dmine : distMap(S, q, S.pawns[q].at));
      let pick = null;
      for (const i of flooded()) {
        if (!urgent(S, i)) continue;
        let own = -1, bd = 99; dms.forEach((m, q) => { if (m[i] !== undefined && m[i] < bd) { bd = m[i]; own = q; } });
        if (own === p && (pick === null || bd < pick.d)) pick = { i, d: bd };
      }
      return pick ? pick.i : null;
    };
    const mineMax = Math.max(0, ...TREASURES.map((tr, k) => S.got[k] ? 0 : cnt(S, p, tr)));
    const gather = () => { // 보물 카드를 한 사람에게 모으고, 모은 사람이 보물 타일로 가기
      let bestK = -1, bestT = 1;
      TREASURES.forEach((tr, k) => {
        if (S.got[k]) return;
        if (!TR_TILES[tr].some(id => live(S, slotOfId(S, id)))) return;
        const T = S.hands.reduce((n, h) => n + h.filter(c => c === tr).length, 0);
        const sc = T + (S.hands.some((h, q) => cnt(S, q, tr) >= 4) ? 100 : 0);
        if (T > 1 && sc > bestT) { bestT = sc; bestK = k; }
      });
      if (bestK < 0) return null;
      const tr = TREASURES[bestK], cs = S.hands.map((_, q) => cnt(S, q, tr));
      const col = cs.indexOf(Math.max(...cs));
      if (p === col) {
        if (cs[p] < 4) return null;
        const tiles = TR_TILES[tr].map(id => slotOfId(S, id)).filter(i => live(S, i) && dmine[i] !== undefined);
        return tiles.sort((x, y) => dmine[x] - dmine[y])[0] ?? null;
      }
      return cs[p] > 0 ? S.pawns[col].at : null;
    };
    if (allGot) goal = fl;
    else if (mineMax < 4 && rescue() !== null) goal = rescue();
    else goal = gather();
    // 같은 타일의 동료(보물 4장 보유)를 헬리콥터로 보물 타일까지 태워 주기
    if (hand.includes("heli") && !allGot) {
      const teamHeli0 = S.hands.reduce((n, h) => n + h.filter(c => c === "heli").length, 0);
      if (teamHeli0 >= 2) for (let k = 0; k < 4; k++) {
        if (S.got[k]) continue; const tr = TREASURES[k];
        const col = S.pawns.findIndex((w, q) => w.at === pw.at && cnt(S, q, tr) >= 4);
        if (col < 0) continue;
        const dc = distMap(S, col, pw.at);
        const tiles = TR_TILES[tr].map(id => slotOfId(S, id)).filter(i => live(S, i) && i !== pw.at);
        if (tiles.length && !tiles.some(i => dc[i] !== undefined && dc[i] < 4) && !TR_TILES[tr].some(id => slotOfId(S, id) === pw.at))
          return A({ t: "heli", card: "heli", who: S.pawns.map((w, q) => w.at === pw.at ? q : -1).filter(q => q >= 0), to: tiles[0] });
      }
    }
    // 헬리콥터는 행동을 쓰지 않으니, 멀리 있으면 날아서 이동 (마지막 한 장은 탈출용으로 남김)
    if (goal !== null && goal !== pw.at && hand.includes("heli") && live(S, goal) && (dmine[goal] === undefined || dmine[goal] >= 4)) {
      const teamHeli = S.hands.reduce((n, h) => n + h.filter(c => c === "heli").length, 0);
      if (teamHeli >= 2) return A({ t: "heli", card: "heli", who: S.pawns.map((w, q) => w.at === pw.at ? q : -1).filter(q => q >= 0), to: goal });
    }
    if (goal !== null && S.acts >= 1 && goal !== pw.at) {
      const d = distMap(S, p, pw.at);
      if (d[goal] !== undefined) {
        if (pw.role === "pilot" && !S.flown && d[goal] > 2 && live(S, goal)) return A({ t: "fly", to: goal });
        // 목표에 한 걸음 가까이
        const g = {}; g[goal] = 0; const qq = [goal];
        while (qq.length) { const x = qq.shift(); for (const n of reach(S, p, x)) if (g[n] === undefined) { g[n] = g[x] + 1; qq.push(n); } }
        const step = moveTargets(S, p).filter(i => g[i] !== undefined && g[i] < (g[pw.at] === undefined ? 99 : g[pw.at])).sort((a, b) => g[a] - g[b] || S.slots[a].st - S.slots[b].st)[0];
        if (step !== undefined) return A({ t: "move", to: step });
      }
    }
    // 7) 침수 타일 보수 (중요한 곳 먼저)
    if (crit.length && (S.acts >= 1 || S.engHalf)) return A({ t: "shore", at: crit[0] });
    if (sh.length && (S.acts >= 1 || S.engHalf)) {
      sh.sort((a, b) => (S.pawns.filter(w => w.at === b).length - S.pawns.filter(w => w.at === a).length));
      return A({ t: "shore", at: sh[0] });
    }
    if (S.acts >= 1) { // 가까운 침수 타일 쪽으로
      const fs = flooded().filter(i => dmine[i] !== undefined && i !== pw.at).sort((a, b) => dmine[a] - dmine[b]);
      if (fs.length && !crit.length) {
        const g = {}; g[fs[0]] = 0; const qq = [fs[0]];
        while (qq.length) { const x = qq.shift(); for (const n of reach(S, p, x)) if (g[n] === undefined) { g[n] = g[x] + 1; qq.push(n); } }
        const step = moveTargets(S, p).filter(i => g[i] !== undefined && g[i] < (g[pw.at] === undefined ? 99 : g[pw.at])).sort((a, b) => g[a] - g[b])[0];
        if (step !== undefined && g[step] >= 1) return A({ t: "move", to: step });
      }
    }
    return A({ t: "end" });
  }
  function total4(S, tr) { return S.hands.reduce((n, h) => n + h.filter(c => c === tr).length, 0) >= 4; }
  function replay(np, seed, level, log) { const S = setup(np, seed, level); for (const a of log) apply(S, a); return S; }

  return { ROWS, CELLS, TILES, TREASURES, TR_NAME, TR_TILES, TILE_TR, ROLES, ROLE_IDS, HAND_MAX, LEVEL_MAX, floodCount, setup, apply, replay,
    bot, moveTargets, shoreTargets, flyTargets, navTargets, giveTargets, canCapture, reach, waitingOn, orth, diag, isCard };
});
