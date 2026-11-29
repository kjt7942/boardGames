/* 한밤의 늑대인간 — 순수 규칙 엔진 (UI·네트워크 없음, Node 테스트 가능)
 *
 * 상태는 "시드 + 쓰기 한 번짜리 데이터 키들"의 순수 함수입니다.
 *   replay(np, seed, data) -> 현재 상태
 * data 키 규칙 (모든 값은 JSON):
 *   a{step}_{p}  : p 번 플레이어가 step 단계에서 한 행동
 *   adv{step}    : 방장이 step 단계를 마감 (다음 단계로)
 *   r{p}         : p 번이 "투표하러 가기" 준비
 *   vote         : 방장이 투표 시작 선언
 *   v{p}         : p 번의 투표 대상(번호) / -1 기권
 *   end          : 방장이 개표 선언
 *   g{p}         : p 번이 떠남(자동 패스)
 * 같은 키 집합이면 어느 클라이언트에서든 같은 상태가 나오므로 도착 순서에 영향받지 않습니다.
 */
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else root.WWE = factory();
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  const TEAM = { VILLAGE: "village", WOLF: "wolf", TANNER: "tanner" };
  // order: 밤에 깨어나는 순서 (0 = 행동 없음)
  const ROLES = {
    werewolf:     { name: "늑대인간", team: TEAM.WOLF,    order: 1, icon: "🐺", desc: "동료 늑대인간을 확인해요. 혼자라면 가운데 카드 한 장을 볼 수 있어요." },
    minion:       { name: "하수인",   team: TEAM.WOLF,    order: 2, icon: "🦇", desc: "늑대인간이 누구인지 알아요. 늑대인간은 하수인이 누군지 몰라요." },
    mason:        { name: "프리메이슨", team: TEAM.VILLAGE, order: 3, icon: "🤝", desc: "서로 알아보는 시민 팀 동료예요." },
    seer:         { name: "예언자",   team: TEAM.VILLAGE, order: 4, icon: "🔮", desc: "다른 플레이어 카드 한 장, 또는 가운데 카드 두 장을 봐요." },
    robber:       { name: "강도",     team: TEAM.VILLAGE, order: 5, icon: "🦝", desc: "다른 플레이어와 카드를 바꾸고 새 카드를 확인해요." },
    troublemaker: { name: "말썽쟁이", team: TEAM.VILLAGE, order: 6, icon: "🃏", desc: "다른 두 플레이어의 카드를 서로 바꿔요(내용은 못 봐요)." },
    drunk:        { name: "주정뱅이", team: TEAM.VILLAGE, order: 7, icon: "🍺", desc: "가운데 카드 한 장과 내 카드를 바꿔요(새 카드는 못 봐요)." },
    insomniac:    { name: "불면증환자", team: TEAM.VILLAGE, order: 8, icon: "👁️", desc: "밤이 끝날 때 내 카드가 무엇으로 바뀌었는지 확인해요." },
    hunter:       { name: "사냥꾼",   team: TEAM.VILLAGE, order: 0, icon: "🏹", desc: "처형되면 내가 투표한 사람도 함께 죽어요." },
    tanner:       { name: "무두장이", team: TEAM.TANNER,  order: 0, icon: "💀", desc: "자신이 처형되어야 혼자 승리해요." },
    villager:     { name: "마을 사람", team: TEAM.VILLAGE, order: 0, icon: "🧑‍🌾", desc: "능력은 없지만 토론과 투표가 무기예요." }
  };
  // 인원수 + 3장을 이 순서대로 사용
  const DECK_ORDER = ["werewolf", "werewolf", "seer", "robber", "troublemaker", "villager", "drunk", "insomniac",
    "hunter", "tanner", "minion", "villager", "villager", "mason", "mason"];
  const MIN_PLAYERS = 3, MAX_PLAYERS = 12;
  const NIGHT_ORDER = Object.keys(ROLES).filter(r => ROLES[r].order).sort((a, b) => ROLES[a].order - ROLES[b].order);

  function rng(seed) { // mulberry32
    let a = seed >>> 0;
    return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ t >>> 15, t | 1); t ^= t + Math.imul(t ^ t >>> 7, t | 61); return ((t ^ t >>> 14) >>> 0) / 4294967296; };
  }
  const deckFor = np => DECK_ORDER.slice(0, np + 3);

  function build(np, seed) {
    if (np < MIN_PLAYERS || np > MAX_PLAYERS) throw new Error("np out of range");
    const r = rng(seed), deck = deckFor(np), cards = deck.slice();
    for (let i = cards.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [cards[i], cards[j]] = [cards[j], cards[i]]; }
    return {
      np, deck, cards, orig: cards.slice(0, np), // cards: 0..np-1 플레이어, np..np+2 가운데
      steps: NIGHT_ORDER.filter(role => deck.includes(role)),
      info: Array.from({ length: np }, () => []), step: 0, phase: "night"
    };
  }

  const awake = (S, role) => { const l = []; S.orig.forEach((r, p) => { if (r === role) l.push(p); }); return l; };
  const isPlayer = (S, p) => Number.isInteger(p) && p >= 0 && p < S.np;
  const isCenter = (S, c) => Number.isInteger(c) && c >= 0 && c < 3;

  // 단계 진입: 자동으로 알게 되는 정보
  function enter(S, i) {
    const role = S.steps[i]; if (!role) return;
    const who = awake(S, role);
    if (role === "werewolf") who.forEach(p => S.info[p].push({ k: "wolves", list: who.filter(q => q !== p), lone: who.length === 1 }));
    if (role === "minion") { const w = S.cards.map((c, p) => c === "werewolf" && p < S.np ? p : -1).filter(p => p >= 0); who.forEach(p => S.info[p].push({ k: "wolves", list: w, minion: true })); }
    if (role === "mason") who.forEach(p => S.info[p].push({ k: "masons", list: who.filter(q => q !== p) }));
    if (role === "insomniac") who.forEach(p => S.info[p].push({ k: "final", role: S.cards[p] }));
  }
  // 이 단계에서 p 가 해야 하는 선택이 있나? (UI 용)
  function needsAction(S, role, p) {
    if (S.orig[p] !== role) return false;
    if (role === "werewolf") return awake(S, role).length === 1;
    return ["seer", "robber", "troublemaker", "drunk"].includes(role);
  }
  // 행동 적용. 유효하지 않으면 false
  function act(S, i, p, a) {
    const role = S.steps[i];
    if (!role || !isPlayer(S, p) || S.orig[p] !== role || !a || typeof a !== "object") return false;
    const I = S.info[p];
    if (I.some(x => x.k === "done")) return false;
    if (a.skip) { skip(S, i, p); return true; }
    const done = () => { I.push({ k: "done" }); return true; };
    if (role === "werewolf") {
      if (awake(S, role).length !== 1 || !isCenter(S, a.c)) return false;
      I.push({ k: "center", idx: a.c, role: S.cards[S.np + a.c] }); return done();
    }
    if (role === "seer") {
      if (isPlayer(S, a.t) && a.t !== p) { I.push({ k: "player", t: a.t, role: S.cards[a.t] }); return done(); }
      if (Array.isArray(a.c) && a.c.length === 2 && a.c[0] !== a.c[1] && a.c.every(c => isCenter(S, c))) {
        a.c.forEach(c => I.push({ k: "center", idx: c, role: S.cards[S.np + c] })); return done();
      }
      return false;
    }
    if (role === "robber") {
      if (!isPlayer(S, a.t) || a.t === p) return false;
      [S.cards[p], S.cards[a.t]] = [S.cards[a.t], S.cards[p]];
      I.push({ k: "robbed", t: a.t, role: S.cards[p] }); return done();
    }
    if (role === "troublemaker") {
      if (!isPlayer(S, a.a) || !isPlayer(S, a.b) || a.a === a.b || a.a === p || a.b === p) return false;
      [S.cards[a.a], S.cards[a.b]] = [S.cards[a.b], S.cards[a.a]];
      I.push({ k: "swapped", a: a.a, b: a.b }); return done();
    }
    if (role === "drunk") {
      if (!isCenter(S, a.c)) return false;
      const ci = S.np + a.c;
      [S.cards[p], S.cards[ci]] = [S.cards[ci], S.cards[p]];
      I.push({ k: "drunk", idx: a.c }); return done();
    }
    return false;
  }
  // 건너뛰기(선택 안 함)도 기록해서 중복 행동 방지
  const skip = (S, i, p) => { const I = S.info[p]; if (!I.some(x => x.k === "done")) I.push({ k: "done", skipped: true }); };

  // ── 개표 / 승패 ──
  function tally(S, votes) { // votes[p] = 대상 or -1
    const n = Array(S.np).fill(0);
    votes.forEach((v, p) => { if (isPlayer(S, v) && v !== p) n[v]++; });
    return n;
  }
  function resolve(S, votes) {
    const np = S.np, count = tally(S, votes), max = Math.max(0, ...count);
    let dead = [];
    if (max > 1) count.forEach((c, p) => { if (c === max) dead.push(p); });
    else if (max === 1 && count.every(c => c === 1)) dead = []; // 모두 1표씩이면 아무도 죽지 않음
    else if (max === 1) count.forEach((c, p) => { if (c === max) dead.push(p); });
    const hunterKills = [];
    dead.slice().forEach(p => { if (S.cards[p] === "hunter" && isPlayer(S, votes[p]) && !dead.includes(votes[p])) { dead.push(votes[p]); hunterKills.push(votes[p]); } });
    dead.sort((a, b) => a - b);
    const fin = S.cards.slice(0, np);
    const has = r => fin.some(c => c === r), deadHas = r => dead.some(p => fin[p] === r);
    const wolves = has("werewolf"), minion = has("minion");
    const tannerDied = deadHas("tanner");
    let village, wolf;
    if (wolves) { village = deadHas("werewolf"); wolf = !village && !tannerDied; }
    else if (minion) { village = deadHas("minion") || dead.length === 0; wolf = !village && !tannerDied; }
    else { village = dead.length === 0; wolf = false; }
    const players = fin.map((role, p) => {
      const team = ROLES[role].team;
      const win = team === TEAM.TANNER ? tannerDied : team === TEAM.WOLF ? wolf : village;
      return { p, role, orig: S.orig[p], vote: isPlayer(S, votes[p]) ? votes[p] : -1, votes: count[p], dead: dead.includes(p), win };
    });
    const headline = tannerDied ? "tanner" : village ? "village" : wolf ? "wolf" : "none";
    return { dead, hunterKills, count, players, headline, noWolf: !wolves, center: S.cards.slice(np) };
  }

  /** 시드와 데이터 키들로 현재 상태를 만든다. */
  function replay(np, seed, data) {
    data = data || {};
    const S = build(np, seed), gone = p => !!data["g" + p];
    S.step = 0;
    for (let i = 0; i < S.steps.length; i++) {
      S.step = i; enter(S, i);
      for (let p = 0; p < np; p++) { const a = data["a" + i + "_" + p]; if (a) act(S, i, p, a); }
      if (!data["adv" + i]) { S.phase = "night"; S.gone = Array.from({ length: np }, (_, p) => gone(p)); return S; }
    }
    S.step = S.steps.length;
    S.gone = Array.from({ length: np }, (_, p) => gone(p));
    S.ready = Array.from({ length: np }, (_, p) => !!data["r" + p]);
    S.votes = Array.from({ length: np }, (_, p) => (data["v" + p] === undefined || data["v" + p] === null) ? null : data["v" + p]);
    S.phase = data.end ? "over" : data.vote ? "vote" : "day";
    if (S.phase === "over") S.result = resolve(S, S.votes.map(v => v === null ? -1 : v));
    return S;
  }


  // ── 컴퓨터 플레이어(혼자 연습용) ──
  const pickOne = (r, a) => a.length ? a[Math.floor(r() * a.length)] : -1;
  const others = (S, p) => [...Array(S.np).keys()].filter(q => q !== p);
  function botAction(S, i, p, r) {
    const role = S.steps[i];
    if (role === "werewolf") return { c: Math.floor(r() * 3) };
    if (role === "seer") return r() < 0.7 ? { t: pickOne(r, others(S, p)) } : (() => { const a = Math.floor(r() * 3), b = (a + 1 + Math.floor(r() * 2)) % 3; return { c: [a, b] }; })();
    if (role === "robber") return { t: pickOne(r, others(S, p)) };
    if (role === "troublemaker") { const o = others(S, p), a = pickOne(r, o); return { a, b: pickOne(r, o.filter(q => q !== a)) }; }
    if (role === "drunk") return { c: Math.floor(r() * 3) };
    return { skip: 1 };
  }
  // 이 플레이어가 아는 정보로 본 "현재 역할"과 확실히 아는 늑대/동료
  function botKnowledge(S, p) {
    let cur = S.orig[p]; const wolves = new Set(), friends = new Set();
    S.info[p].forEach(x => {
      if (x.k === "wolves") x.list.forEach(q => wolves.add(q));
      if (x.k === "masons") x.list.forEach(q => friends.add(q));
      if (x.k === "player" && x.role === "werewolf") wolves.add(x.t);
      if (x.k === "robbed") { cur = x.role; if (x.role === "werewolf") wolves.add(x.t); }
      if (x.k === "final") cur = x.role;
    });
    const wolfTeam = cur === "werewolf" || cur === "minion";
    if (wolfTeam) { wolves.forEach(q => friends.add(q)); }
    return { cur, wolves, friends, wolfTeam };
  }
  function botVote(S, p, r) {
    const K = botKnowledge(S, p), o = others(S, p);
    if (K.wolfTeam) { const c = o.filter(q => !K.friends.has(q) && !K.wolves.has(q)); return pickOne(r, c.length ? c : o); }
    const known = o.filter(q => K.wolves.has(q)); if (known.length) return known[0];
    const c = o.filter(q => !K.friends.has(q)); return pickOne(r, c.length ? c : o);
  }
  // 낮에 하는 말(진실 또는 거짓)
  function botClaim(S, p, r) {
    const K = botKnowledge(S, p), orig = S.orig[p], liar = K.wolfTeam || orig === "tanner" && r() < 0.5;
    if (liar) {
      const pool = ["villager", "seer", "robber", "troublemaker", "insomniac", "drunk"].filter(x => S.deck.includes(x));
      const role = pickOne2(r, pool.length ? pool : ["villager"]);
      const o = others(S, p);
      if (role === "seer") return { role, d: { k: "player", t: pickOne(r, o), role: "villager" } };
      if (role === "robber") return { role, d: { k: "robbed", t: pickOne(r, o), role: "villager" } };
      return { role, d: role === "troublemaker" ? { k: "swapped", a: pickOne(r, o), b: pickOne(r, o) } : null };
    }
    const info = S.info[p].filter(x => x.k !== "done");
    const d = info.find(x => ["player", "robbed", "swapped", "final", "center", "drunk"].includes(x.k)) || null;
    return { role: orig, d };
  }
  function pickOne2(r, a) { return a[Math.floor(r() * a.length)]; }

  /** 지금 이 단계에서 아직 행동을 안 한(기다려야 할) 플레이어 */
  function pendingActors(S) {
    if (S.phase !== "night") return [];
    const role = S.steps[S.step];
    return awake(S, role).filter(p => needsAction(S, role, p) && !S.info[p].some(x => x.k === "done") && !S.gone[p]);
  }

  return { ROLES, TEAM, DECK_ORDER, MIN_PLAYERS, MAX_PLAYERS, NIGHT_ORDER, deckFor, build, enter, act, skip, needsAction, awake, tally, resolve, replay, pendingActors, rng, botAction, botVote, botClaim };
});
