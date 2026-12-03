#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const { performance } = require("node:perf_hooks");
const E = require("../engine.js");

function weakPlan(S, p) {
  const T = E.clone(S), actions = [];
  for (let i = 0; i < 16; i++) {
    const a = { t: "spin" };
    if (E.act(T, p, a).err) break;
    actions.push(a);
  }
  return actions;
}

const CORE_VALUE = {
  clover: 10, lantern: 9, compass: 8, gemstone: 7, banner: 6, horseshoe: 5,
  anvil: 4, dice: 3, skull_coin: 2, mirror: 1, crown: 0, hourglass: 0
};
const ITEM_VALUE = {
  twin_swords_fire: 12, boots: 11, scroll: 10, charm_fire: 9, sun_amulet: 8,
  potion_blue: 6, potion_red: 5, hood: 4, dice_pair: 3, tome: 2, key: 1
};
const EVO_CHOICE = { sw: "b", bw: "b", sh: "a", st: "a", sp: "b", hs: "a" };
const CLASS_VALUE = { sw: 5, bw: 6, sh: 5, st: 9, sp: 7, hs: 6, pr: 6 };

function strongPlan(S, p, { fuse = true } = {}) {
  const T = E.clone(S), P = T.P[p], actions = [];
  function doit(action) {
    const result = E.act(T, p, action);
    if (!result.err) actions.push(action);
    return result;
  }
  if (P.offer) {
    const i = P.offer.reduce((best, id, i) => CORE_VALUE[id] > CORE_VALUE[P.offer[best]] ? i : best, 0);
    doit({ t: "core", i });
  }
  function evolve() {
    for (const u of P.army) {
      if (u.lv === E.MAXLV && !u.evo && u.cls !== "pr") {
        const healer = u.cls === "st" && P.army.some(v => v.cls === "st" && v.evo === "a") &&
          !P.army.some(v => v.cls === "st" && v.evo === "b");
        doit({ t: "evo", id: u.id, v: healer ? "b" : EVO_CHOICE[u.cls] });
      }
    }
  }
  function absorb() {
    evolve();
    while (P.army.length >= E.capOf(P) - 1) {
      let pair, best = -Infinity;
      for (const dst of P.army) {
        if (dst.cls === "pr" || dst.lv >= E.maxLvOf(dst)) continue;
        for (const src of P.army) {
          if (src === dst || src.lv > 2 || src.cls === "pr") continue;
          const trait = E.CLASSES[src.cls].trait;
          const inherited = !dst.tr.includes(trait) && E.CLASSES[dst.cls].trait !== trait;
          const merit = { splash: 4, crit: 2, swift: 2, guard: 1, thorns: 1, pierce: 0 }[trait];
          const score = CLASS_VALUE[dst.cls] + dst.lv - CLASS_VALUE[src.cls] - 2 * (src.lv - 1) +
            (inherited ? merit : 0) + (dst.lv + src.lv === E.MAXLV ? 2 : 0);
          if (score > best) { best = score; pair = { t: "absorb", a: src.id, b: dst.id }; }
        }
      }
      if (!pair || best < 1) break;
      doit(pair);
      evolve();
    }
  }
  function buyGear(minValue, reserve) {
    const ranked = P.shop.map((id, i) => ({ id, i, value: ITEM_VALUE[id] || 0 }))
      .sort((a, b) => b.value - a.value);
    for (const { id, i, value } of ranked) {
      const it = E.ITEMS[id];
      if (value >= minValue && P.gold >= it.g + reserve && P.gem >= it.m) doit({ t: "buy", i });
    }
  }

  if (S.w >= 8) buyGear(7, P.army.length < E.capOf(P) ? 100 : 35);
  for (let i = 0; i < 16; i++) {
    const full = P.army.length >= E.capOf(P) && P.army.every(u => u.lv >= E.maxLvOf(u) && (u.evo || u.cls === "pr") && !E.canStar(u));
    const free = P.spins < E.freeSpins(P);
    if (!free && (full || P.gold - E.spinCost(S, P) < (S.w < 8 ? 60 : 120))) break;
    if (E.act(T, p, { t: "spin" }).err) break;
    actions.push({ t: "spin" });
    absorb();
    if (P.nudge >= E.nudgeMax(P)) continue;
    const before = E.evalGrid(P.grid).lines.length;
    let best, score = before;
    for (const dir of [1, -1]) {
      for (const col of [0, 1, 2]) {
        const g = P.grid.slice();
        for (let row = 0; row < 3; row++) g[col + 3 * row] = P.grid[col + 3 * ((row - dir + 3) % 3)];
        const ev = E.evalGrid(g), value = ev.lines.length + (ev.jack >= 0 ? 2 : 0);
        if (value > score) { score = value; best = { t: "nudge", dir, col }; }
      }
    }
    if (best) { doit(best); absorb(); }
  }
  absorb();
  const fusion = fuse && E.botFusionAction(S, p, P);
  if (fusion) doit(fusion);
  if (S.w >= 3) buyGear(S.w < 8 ? 8 : 3, S.w < 8 ? 0 : 40);
  if (S.w >= 8) {
    for (let i = 0; i < 12; i++) {
      let best, value = 0;
      for (const cls of E.CLS) {
        const cost = E.trainCost(P, cls);
        if (P.train[cls] >= E.TRAIN_MAX || P.gold < cost) continue;
        const benefit = P.army.reduce((sum, u) => {
          if (u.cls === cls) return sum + E.lvMul(u.lv) * CLASS_VALUE[cls];
          if (u.fused?.includes(cls)) return sum + E.lvMul(u.lv) * CLASS_VALUE.pr / u.fused.length;
          return sum;
        }, 0);
        if (benefit / cost > value) { value = benefit / cost; best = cls; }
      }
      if (!best) break;
      doit({ t: "train", cls: best });
    }
  }
  return actions;
}

const PLANS = { weak: weakPlan, basic: (S, p) => E.botPlan(S, p), strong: strongPlan };
const parseList = (value, allowed) => {
  const list = [...new Set(value.split(","))];
  if (list.some(x => !allowed.includes(x))) throw new Error("잘못된 옵션 값 " + value);
  return list;
};

function options(argv) {
  const o = { seeds: 30, start: 1, np: [1, 2, 4], bots: Object.keys(PLANS), summary: false, verify: true, fuse: true };
  for (let i = 0; i < argv.length; i++) {
    switch (argv[i]) {
      case "--seeds": o.seeds = Number(argv[++i]); break;
      case "--start": o.start = Number(argv[++i]); break;
      case "--np": o.np = parseList(argv[++i], ["1", "2", "3", "4"]).map(Number); break;
      case "--bots": o.bots = parseList(argv[++i], Object.keys(PLANS)); break;
      case "--summary": o.summary = true; break;
      case "--no-verify": o.verify = false; break;
      case "--no-fuse": o.fuse = false; break;
      case "--help":
        console.log("node slotdef3/tools/sim.js [--seeds 30] [--start 1] [--np 1,2,4] [--bots weak,basic,strong] [--summary] [--no-verify] [--no-fuse]");
        return null;
      default: throw new Error("알 수 없는 옵션 " + argv[i]);
    }
  }
  if (!Number.isSafeInteger(o.seeds) || o.seeds < 1 || !Number.isSafeInteger(o.start) ||
    o.start < 0 || o.start + o.seeds - 1 > 0xffffffff) throw new Error("시드 범위 오류");
  return o;
}

function play(np, seed, plan, stats, opts, captures) {
  const S = E.setup(np, seed), log = [];
  let reached = 0, firstFusion = 0;
  while (!S.over && !S.cleared) {
    const w = S.w, retry = S.tries > 0, actions = S.P.map((_, p) => plan(S, p, opts));
    if (!firstFusion && actions.some(as => as.some(a => a.t === "fuse"))) firstFusion = w + 1;
    if (captures) log.push(actions);
    const lives = S.lives, start = performance.now();
    const result = E.resolve(S, actions);
    stats.times.push(performance.now() - start);
    const row = stats.waves[w];
    row.entered++;
    row.wins += Number(result.win);
    row.retries += Number(retry);
    row.loss += lives - S.lives;
    row.timedOut += Number(result.timedOut);
    stats.maxEnemies = Math.max(stats.maxEnemies, result.total);
    reached = w + 1;
  }
  stats.reached.push(reached);
  if (firstFusion) stats.firstFusions.push([seed, firstFusion]);
  stats.cleared += S.cleared;
  if (captures) return { S, log };
}

function quantile(values, fraction) {
  return values.slice().sort((a, b) => a - b)[Math.ceil(values.length * fraction) - 1];
}

function checkReplay({ S, log }) {
  const states = Array.from({ length: 3 }, () => E.setup(S.np, S.seed));
  let lastPrep;
  for (const [i, actions] of log.entries()) {
    const prep = E.clone(states[0]);
    const w = prep.w;
    assert.equal(prep.turn, i);
    actions.forEach((as, p) => as.forEach(a => assert.ok(!E.act(prep, p, a).err, JSON.stringify({ turn: i, w: w + 1, p, a }))));
    if (i === log.length - 1) lastPrep = prep;
    const first = E.resolve(states[0], actions, { frames: true });
    assert.equal(first.turn, i);
    assert.equal(first.wave, w);
    assert.equal(states[0].w, w + Number(first.win));
    assert.equal(states[0].lives, prep.lives - Number(!first.win));
    assert.equal(!!states[0].over, states[0].lives === 0);
    const lastFrame = first.frames.at(-1);
    if (lastFrame) {
      for (const [type, id] of lastFrame.ev) {
        if (type === 3 || type === 5) assert.ok(lastFrame.e.some(enemy => enemy[0] === id), JSON.stringify({ turn: i, w: w + 1, type, id }));
      }
    }
    assert.deepEqual(E.resolve(states[1], actions, { frames: true }), first);
    assert.deepEqual(E.resolve(states[2], actions), { ...first, frames: [] });
  }
  for (const state of states) assert.deepEqual(state, S);
  const stopped = E.clone(S);
  assert.equal(E.resolve(stopped, []), null);
  assert.deepEqual(E.act(stopped, 0, { t: "spin" }), { err: "over" });
  assert.deepEqual(stopped, S);
  assert.equal(S.turn, log.length);
  assert.equal(S.w, S.hist.filter(result => result.win).length);
  assert.equal(S.turn - S.w, S.maxLives - S.lives);
  return lastPrep;
}

function checkStages() {
  assert.equal(E.WAVES.length, E.WAVES_N);
  for (let w = 0; w < E.WAVES_N; w++) {
    const stage = E.stageOf(w), spec = E.waveSpec(w), slot = w % 10;
    assert.ok(stage.from <= w && stage.to >= w);
    const suffix = slot === 4 ? "m" : slot === 9 ? "k" : "";
    const bosses = spec.g.map(([id]) => E.ENEMIES[id]).filter(e => e.leak === 99);
    assert.equal(bosses.length, Number(Boolean(suffix)));
    if (suffix && stage.n >= 3) assert.equal(bosses[0].id, "x" + stage.n + suffix);
    if (stage.n >= 3 && !suffix) {
      const native = ["x" + stage.n + "a", "x" + stage.n + "b"];
      const groups = spec.g.map(([id]) => id);
      assert.deepEqual(groups.slice(0, 2), native);
      assert.ok(groups.length >= 3);
      assert.equal(new Set(groups).size, groups.length);
      assert.ok(spec.g[0][1] + spec.g[1][1] > spec.g.slice(2).reduce((total, [, n]) => total + n, 0));
      for (const id of groups.slice(2)) {
        const enemy = E.ENEMIES[id], art = enemy.art || id;
        assert.ok(E.WAVES.slice(0, stage.from).some(spec => spec.g.some(([id]) => id === art)));
        if (enemy.elite) {
          const boss = E.ENEMIES[enemy.art];
          assert.equal(boss.leak, 99);
          assert.equal(enemy.leak, 2);
          assert.ok(enemy.hp < boss.hp && enemy.atk < boss.atk);
          assert.equal(enemy.ability, undefined);
        }
      }
    }
    for (const np of [1, 2, 3, 4]) {
      for (const seed of [0, 1, 0xffffffff]) {
        const wave = E.waveFor({ w, np, seed });
        assert.ok(wave.length > 0 && wave.length <= 54, JSON.stringify({ w: w + 1, np, seed }));
        assert.ok(wave.every(enemy => E.ENEMIES[enemy.id]));
        const elites = wave.filter(enemy => E.ENEMIES[enemy.id].elite).length;
        assert.ok(elites <= 2);
        assert.equal(elites > 0, stage.n >= 3 && !suffix && slot >= 2);
        if (suffix) assert.equal(wave.at(-1).id, bosses[0].id);
        if (w < 20) assert.deepEqual(wave, E.waveFor({ w, np, seed }, true));
      }
    }
  }
  for (const { n, from, to } of E.STAGES.slice(2)) {
    const waves = E.WAVES.slice(from, to + 1).filter(spec => spec.t === "n");
    const variants = new Set(waves.flatMap(spec => spec.g.map(([id]) => id)));
    assert.ok(variants.size >= 6 && variants.size <= 8, JSON.stringify({ n, variants: [...variants] }));
  }
  const abilities = new Set();
  for (const enemy of Object.values(E.ENEMIES)) {
    if (enemy.ability) {
      assert.equal(typeof E.ENEMY_ABILITIES[enemy.ability], "string");
      abilities.add(enemy.ability);
    }
  }
  assert.deepEqual([...abilities].sort(), Object.keys(E.ENEMY_ABILITIES).sort());
  assert.equal(E.waveSpec(-1), undefined);
  assert.equal(E.waveSpec(E.WAVES_N), undefined);
}

function checkStagger() {
  for (const np of [1, 2, 3, 4]) {
    const S = E.setup(np, 1);
    S.P.forEach((P, p) => {
      E.addUnit(S, p, "sw");
      const cooldowns = () => E.buildUnits(S).filter(u => u.p === p).map(u => u.cd);
      const initial = cooldowns();
      assert.deepEqual(initial.slice().sort(), [3, 4, 5]);
      for (const u of P.army) u.id += 101;
      assert.deepEqual(cooldowns(), initial);
    });
  }
}

function checkRetries() {
  const S = E.setup(1, 1), P = S.P[0];
  assert.equal(E.resolve(S, [strongPlan(S, 0)]).win, true);
  assert.deepEqual([S.w, S.turn, S.tries, S.lives], [1, 1, 0, S.maxLives]);
  assert.ok(P.offer);
  P.army = [];
  P.cores.push("dice", "skull_coin", "gemstone");
  const { grid, shop, offer, gold, gem } = P;
  P.spins = P.nudge = P.srer = 1;

  const loss = E.resolve(S, [[]], { frames: true });
  assert.deepEqual([loss.win, loss.leaks, loss.timedOut], [false, 1, false]);
  assert.equal(loss.frames.flatMap(frame => frame.ev).filter(([type]) => type === 5).length, 1);
  assert.deepEqual([S.w, S.turn, S.tries, S.lives], [1, 2, 1, S.maxLives - 1]);
  assert.deepEqual([P.spins, P.nudge, P.srer, P.gold, P.gem], [0, 0, 0, gold + 90, gem]);
  assert.notDeepEqual(P.grid, grid);
  assert.notDeepEqual(P.shop, shop);
  assert.notDeepEqual(P.offer, offer);
  assert.equal(E.freeSpins(P), 1);
  assert.ok(E.botPlan(S, 0).length);

  E.resolve(S, [[{ t: "core", i: 0 }]]);
  assert.equal(P.offer, null);
  while (!S.over) E.resolve(S, [[]]);
  assert.deepEqual([S.w, S.turn, S.lives, S.over], [1, S.maxLives + 1, 0, -1]);

  const boss = E.setup(1, 1);
  while (boss.w < E.WAVES_N - 1 && !boss.over) E.resolve(boss, [strongPlan(boss, 0)]);
  assert.equal(boss.w, E.WAVES_N - 1);
  // 패배 처리를 확인하는 시험이므로 별 승급분은 빼고 싸운다.
  boss.growFrom = Infinity;
  boss.P[0].army.forEach(u => delete u.star);
  const oldWave = E.waveFor(boss);
  const bossLives = boss.lives, bossLoss = E.resolve(boss, [strongPlan(boss, 0)], { frames: true });
  const lastFrame = bossLoss.frames.at(-1), [, breachedId] = lastFrame.ev.find(([type]) => type === 5);
  assert.equal(E.ENEMIES[lastFrame.e.find(([id]) => id === breachedId)[1]].leak, 99);
  assert.equal(bossLoss.win, false);
  assert.equal(boss.lives, bossLives - 1);
  assert.deepEqual(E.waveFor(boss), oldWave);
}

function checkRangeAndSupport() {
  const S = E.setup(1, 1);
  S.P[0].army = [];
  for (const [cls, evo, lv, x] of [["sh", "a", 5, 3600], ["st", "b", 5, 2200], ["bw", null, 3, 2500], ["sw", null, 3, 3500]]) {
    E.addUnit(S, 0, cls);
    Object.assign(S.P[0].army.at(-1), { evo, lv, x });
  }
  S.w = 5;
  const fight = E.fight(S, true), events = fight.frames.flatMap(frame => frame.ev);
  const archer = E.buildUnits(S).find(unit => unit.cls === "bw");
  const index = fight.frames.findIndex(frame => frame.ev.some(([type, id]) => type === 1 && id === archer.id));
  assert.ok(index > 0);
  const current = fight.frames[index], next = fight.frames[index + 1];
  const x = current.u.find(([id]) => id === archer.id)[3];
  assert.ok(current.e.some(([, , enemyX, hp]) => hp > 0 && enemyX - x <= archer.rng && enemyX - x >= archer.rng - 150));
  assert.equal(next.u.find(([id]) => id === archer.id)[3], x);
  assert.ok(events.some(([type]) => type === 6));
  assert.ok(events.some(([type]) => type === 7));

  S.w = 9;
  const timeout = E.resolve(S, [[]], { frames: true });
  assert.deepEqual([timeout.win, timeout.leaks, timeout.timedOut, S.w, S.lives], [false, 0, true, 9, S.maxLives - 1]);
}

function checkFusion() {
  const S = E.setup(2, 3), [P, mate] = S.P;
  const add = (p, cls, evo = "a", lv = E.AWAKEN_MAX) => {
    const { id } = E.addUnit(S, p, cls, cls === "pr");
    return Object.assign(S.P[p].army.find(u => u.id === id), { evo, lv });
  };
  P.army = [];
  const sh = add(0, "sh"), st = add(0, "st", "b"), sw = add(0, "sw", "b");
  const otherSh = add(0, "sh", "b"), noEvo = add(0, "sp", ""), lowerLv = add(0, "bw", "a", 7);
  const prism = add(0, "pr", "", E.MAXLV), foreign = add(1, "hs");
  sh.tr = ["swift", "splash"];
  Object.assign(sh, { x: 1870, y: 2 });
  Object.assign(P.train, { sh: 12, st: 18, sw: 30 });
  const ids = [sh.id, st.id, sw.id];
  const action = { t: "fuse", ids };
  const snapshot = E.clone(S);

  for (const rejected of [null, ids.slice(1), [...ids, otherSh.id], [sh.id, , st.id],
    [sh.id, st.id, st.id], [sh.id, st.id, otherSh.id], [sh.id, st.id, foreign.id],
    [sh.id, st.id, noEvo.id], [sh.id, st.id, lowerLv.id], [sh.id, st.id, prism.id], [sh.id, st.id, 999]]) {
    assert.deepEqual(E.act(S, 0, { t: "fuse", ids: rejected }), { err: "fuse" });
    assert.deepEqual(S, snapshot);
  }
  assert.equal(E.botFusionAction(S, 0, P), null);
  const ready = E.clone(S);
  E.addUnit(ready, 0, "sw");
  assert.deepEqual(E.botFusionAction(ready, 0, ready.P[0]), action);
  assert.equal(E.botPlan(ready, 0).some(a => a.t === "fuse"), false);
  assert.equal(strongPlan(ready, 0).some(a => a.t === "fuse"), true);
  assert.equal(strongPlan(ready, 0, { fuse: false }).some(a => a.t === "fuse"), false);
  const party = E.clone(ready), ally = party.P[1];
  ally.army = [];
  ally.train = { ...party.P[0].train };
  for (const unit of party.P[0].army) {
    const { id } = E.addUnit(party, 1, unit.cls, unit.cls === "pr");
    Object.assign(ally.army.at(-1), unit, { id });
  }
  assert.equal(E.botFusionAction(party, 1, ally), null);
  assert.ok(E.act(party, 0, action).id);
  assert.equal(E.botFusionAction(party, 1, ally), null);
  assert.ok(E.act(party, 1, { t: "fuse", ids: ally.army.slice(0, 3).map(u => u.id) }).id);
  ready.P[0].train.sh = 0;
  assert.equal(E.botFusionAction(ready, 0, ready.P[0]), null);

  const roster = E.buildUnits(S);
  const { id } = E.act(S, 0, action);
  const knight = P.army.find(u => u.id === id);
  assert.deepEqual([P.army.length, knight.lv, knight.x, knight.y, E.maxLvOf(knight)], [5, 5, 1870, 2, 8]);
  assert.deepEqual(knight.fused, ["sh", "st", "sw"]);
  assert.deepEqual(knight.tr, ["guard", "swift", "aura", "heal"]);
  const stats = E.buildUnits(S).find(u => u.id === id);
  assert.deepEqual([E.trainingMultiplier(P, knight), stats.atk, stats.hp], [180, 132, 3772]);
  const materials = roster.filter(u => ids.includes(u.id));
  assert.ok(stats.hp > Math.max(...materials.map(u => u.hp)));
  assert.ok(stats.hp < materials.reduce((hp, u) => hp + u.hp, 0));
  assert.equal(E.trainingMultiplier(P, prism), 100);
  const order = [sw.id, st.id, sh.id];
  const reverse = E.clone(snapshot), reverseResult = E.act(reverse, 0, { t: "fuse", ids: order });
  assert.deepEqual(reverse.P[0].army.find(u => u.id === reverseResult.id).tr, ["crit", "swift", "heal", "guard"]);

  const replay = JSON.parse(JSON.stringify({ state: snapshot, actions: [[action], [{ t: "move", id: foreign.id, x: 1300, y: 1 }]] }));
  const after = E.clone(snapshot);
  assert.deepEqual(E.resolve(replay.state, replay.actions, { frames: true }), E.resolve(after, replay.actions, { frames: true }));
  assert.deepEqual(replay.state, after);
  assert.deepEqual(E.buildUnits(E.clone(S)), E.buildUnits(S));
  P.train.sh += 3;
  assert.equal(E.trainingMultiplier(P, knight), 184);

  // 재료는 각 좌석의 카운터로 생성되므로 다른 좌석이 먼저 소환해도 합성 ID가 같다.
  const seatCheck = E.clone(snapshot);
  E.addUnit(seatCheck, 1, "sp");
  assert.equal(E.act(seatCheck, 0, action).id, id);
  assert.ok(mate.army.some(u => u.id === foreign.id));

  const recruit = add(0, "sp"), rider = add(0, "hs");
  const secondFusion = { t: "fuse", ids: [otherSh.id, recruit.id, rider.id] };
  // 업데이트 전 턴의 기록은 옛 규칙(프리즘 1명·LV5, 별 없음)으로 재생한다.
  const old = Object.assign(E.clone(S), { growFrom: 999 }), oldBefore = E.clone(old);
  assert.deepEqual(E.act(old, 0, secondFusion), { err: "fusionCap" });
  assert.deepEqual(old, oldBefore);
  assert.deepEqual(E.act(old, 0, { t: "absorb", a: sh.id, b: knight.id }), { err: "unit" });
  assert.deepEqual(E.act(old, 0, { t: "absorb", a: rider.id, b: knight.id }), { err: "max" });
  assert.equal(E.fusionLimitReached(mate), false);
  assert.ok(E.act(S, 0, secondFusion).id);
  assert.equal(P.army.filter(u => u.fused).length, 2);
  assert.equal(E.fusionLimitReached(P), false);

  // 별 승급: 만렙 병사만 대상, 다음 별에는 별 번호만큼의 경험치가 필요하다.
  P.army = [];
  const star = add(0, "sw"), food = add(0, "bw", "", 3);
  const plain = E.buildUnits(S).find(u => u.id === star.id);
  assert.deepEqual(E.act(S, 0, { t: "absorb", a: food.id, b: star.id }), { ok: 1, gain: 0, up: 2 });
  assert.deepEqual([star.star, star.sxp, star.lv], [2, 0, 8]);
  assert.ok(E.buildUnits(S).find(u => u.id === star.id).atk > plain.atk);
  while (P.army.length < E.capOf(P)) add(0, "st");
  assert.equal(E.addUnit(S, 0, "sw").star, star.id);
  assert.equal(star.sxp, 1);
  for (const u of P.army) u.star = E.STAR_MAX;
  const gold = P.gold;
  assert.equal(E.addUnit(S, 0, "sw").full, 1);
  assert.equal(P.gold, gold + 50);
}

function main() {
  const opts = options(process.argv.slice(2));
  if (!opts) return;
  if (opts.verify) {
    checkStages();
    checkStagger();
    checkRetries();
    checkRangeAndSupport();
    checkFusion();
  }
  const summaries = [], details = [], replay = new Map();
  for (const [bot, plan] of Object.entries(PLANS)) {
    if (!opts.bots.includes(bot)) continue;
    for (const np of opts.np) {
      const stats = { waves: Array.from({ length: E.WAVES_N }, () => ({ entered: 0, wins: 0, retries: 0, loss: 0, timedOut: 0 })),
        times: [], reached: [], firstFusions: [], cleared: 0, maxEnemies: 0 };
      let best;
      for (let seed = opts.start; seed < opts.start + opts.seeds; seed++) {
        const capture = play(np, seed, plan, stats, opts, opts.verify && bot === opts.bots.at(-1));
        if (capture && (!best || capture.S.w > best.S.w ||
          (capture.S.w === best.S.w && capture.S.turn > best.S.turn))) best = capture;
      }
      if (best) replay.set(np, best);
      const { reached, times, waves } = stats;
      const defeated = type => waves.reduce((sum, row, w) =>
        sum + (E.waveSpec(w).t === type ? row.entered - row.wins : 0), 0);
      summaries.push({ 봇: bot, np, 클리어: `${stats.cleared}/${opts.seeds}`,
        합성_판수: stats.firstFusions.length,
        도달_최소: Math.min(...reached), 도달_P50: quantile(reached, 0.5), 도달_P90: quantile(reached, 0.9),
        도달_최대: Math.max(...reached), 재도전: waves.reduce((sum, w) => sum + w.retries, 0), 보스_패배: defeated("j") + defeated("b"), 일반_패배: defeated("n"), 적_최대: stats.maxEnemies, 타임아웃: waves.reduce((sum, w) => sum + w.timedOut, 0),
        처리_P95_ms: quantile(times, 0.95).toFixed(2), 처리_최대_ms: times.reduce((a, b) => Math.max(a, b), 0).toFixed(2) });
      if (stats.firstFusions.length) console.log(`${bot}, np=${np} 첫 합성 (시드:웨이브) ${stats.firstFusions.map(pair => pair.join(":")).join(", ")}`);
      if (!opts.summary) {
        const distribution = Object.fromEntries([...new Set(reached)].sort((a, b) => a - b).map(w => [w, reached.filter(x => x === w).length]));
        console.log(`\n${bot}, np=${np} — 마지막으로 진입한 웨이브별 횟수 ${JSON.stringify(distribution)}`);
        details.push({ bot, np, rows: waves.map(({ entered, wins, retries, loss }, i) => ({
          웨이브: i + 1, 시도: entered, 재도전: retries,
          방어율_전체: (100 * wins / opts.seeds).toFixed(1) + "%",
          방어율_시도: entered ? (100 * wins / entered).toFixed(1) + "%" : "—",
          평균_생명손실: entered ? (loss / entered).toFixed(2) : "—"
        })) });
      }
    }
  }
  console.log(`시드 ${opts.start}–${opts.start + opts.seeds - 1}`);
  console.table(summaries);
  for (const { bot, np, rows } of details) {
    console.log(`\n${bot}, np=${np}`);
    console.table(rows);
  }
  for (const run of replay.values()) run.lastPrep = checkReplay(run);
  if (replay.size) console.log(`같은 시드·행동 로그 재생 및 프레임 유무 결과 일치 (인원별 ${replay.size}건)`);
  if (replay.has(4)) {
    const { lastPrep } = replay.get(4), times = [];
    let maxEnemies = 0, maxTicks = 0;
    for (let w = 0; w < E.WAVES_N; w++) {
      lastPrep.w = w;
      const t = performance.now(), result = E.fight(lastPrep, true);
      times.push(performance.now() - t);
      maxEnemies = Math.max(maxEnemies, result.total);
      maxTicks = Math.max(maxTicks, result.ticks);
    }
    assert.ok(maxEnemies <= 60);
    console.log(`np=4 최장 생존 런의 최종 편성으로 프레임 포함 100웨이브 개별 전투: P95 ${quantile(times, 0.95).toFixed(2)} ms, 최대 ${Math.max(...times).toFixed(2)} ms, 최대 적 ${maxEnemies}, 최대 ${maxTicks}틱`);
  }
}

if (require.main === module) main();
module.exports = { weakPlan, strongPlan };
