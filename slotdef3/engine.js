/* 슬롯 디펜스 3 규칙 엔진 (순수 함수 · 시드 고정 · 정수 계산 → 모든 기기에서 같은 결과)
 *  S = setup(np, seed)
 *  웨이브마다: 각자 준비 단계 행동 목록 → resolve(S, actsByPlayer, {frames}) 로 한꺼번에 처리(행동 적용 → 자동 전투 → 보상 → 다음 웨이브 준비)
 *  행동: {t:"spin"} {t:"nudge",col,dir} {t:"absorb",a,b} {t:"fuse",ids,kind} {t:"evo",id,v} {t:"move",id,x,y} {t:"buy",i} {t:"shopRe"} {t:"train",cls} {t:"core",i} {t:"rerollCore"}
 *  슬롯: 3x3 · 같은 심볼 3개가 가로3/세로3/대각2 줄을 이루면 그 클래스 유닛 1기 소환 · 9칸 전부 같으면 잭팟(프리즘 기사)
 */
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else root.SD2 = factory();
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";
  const WAVES_N = 100, LANE = 10000, TICK_MAX = 1050, MAXLV = 5, AWAKEN_MAX = 8, WILD = 6, GAP = 5;
  const ITEM_CAP = 3, TRAIN_MAX = 35;
  const LATE_HP = 50, LATE_ATK = 16;
  const STAR_MAX = 5, STAR_BONUS = 10, PRISM_MAX = 3;
  const EARLY_NORMAL_HP = [1080, 1900, 3200, 3800, 3000, 5600, 6800, 8300, 10500, 8100];
  const OPENING_HP_RATE = [76, 84, 92];
  const OPENING_ATTACK_RATE = [83, 89, 95];
  const EARLY_BOSS_HP = [2350, 3700, 6800, 8300];
  const MAX_NORMAL_ENEMIES = 53, MAX_SUMMONS = 6;
  const CORE_WAVES = [2, 4, 6, 8, 10, 12, 16, 22, 32, 47, 64, 83, 94];
  const STAGES = [
    ["forest", "가을 숲"], ["dungeon", "던전"], ["volcano", "화산"], ["frost", "설원"], ["desert", "사막 유적"],
    ["swamp", "독 늪"], ["storm", "폭풍 하늘 성채"], ["crystal", "수정 동굴"], ["abyss", "심연 지옥"], ["void", "공허의 옥좌"]
  ].map(([key, name], i) => ({ n: i + 1, key, name, from: i * 10, to: i * 10 + 9 }));
  const stageOf = w => Number.isInteger(w) && w >= 0 && w < WAVES_N ? STAGES[Math.floor(w / 10)] : undefined;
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
  const FUSED_PRISM = { ...PRISM, def: 6, rng: 900, spd: 8 };
  const PRISM_RECIPES = {
    knight: { ...FUSED_PRISM, required: ["sw", "sp"], description: "근접 범위 공격 · 균형형" },
    ranger: { ...FUSED_PRISM, name: "프리즘 명궁", required: ["sw", "bw"], description: "원거리 물리 강타 · 화살 관통",
      def: 3, rng: 4100, trait: "pierce", role: "ranged", hpMul: .72, atkMul: 1.8 },
    archmage: { ...FUSED_PRISM, name: "프리즘 대마도사", required: ["bw", "st"], description: "원거리 광역 마법 · 낮은 체력",
      def: 2, rng: 3500, spd: 11, trait: "splash", role: "magic", hpMul: .55, atkMul: .94 },
    saint: { ...FUSED_PRISM, name: "프리즘 성녀", required: ["st", "sh"], description: "주변 부대 회복 · 원거리 지원",
      def: 4, rng: 2800, trait: "heal", role: "support", hpMul: .8, atkMul: .8 },
    guardian: { ...FUSED_PRISM, name: "프리즘 수호자", required: ["sh", "hs"], description: "높은 체력과 방어 · 전열 유지",
      def: 22, rng: 525, spd: 10, trait: "guard", role: "tank", hpMul: 1.37, atkMul: .85, move: 60 },
    dragoon: { ...FUSED_PRISM, name: "프리즘 용기병", required: ["sp", "hs"], description: "빠른 돌격 · 창 관통",
      rng: 1325, spd: 6, trait: "pierce", hpMul: 1.06, atkMul: 1.14, move: 82 }
  };
  const PRISM_KINDS = Object.keys(PRISM_RECIPES);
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
    gemstone: { name: "보석 원석", d: "웨이브를 방어할 때마다 다이아 +1" },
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
  const E_ = (id, name, hp, atk, def, spd, rng, mv, leak, ability) =>
    ({ id, name, hp, atk, def, spd, rng, mv, leak, ...(ability ? { ability } : {}) });
  const ENEMY_ABILITIES = {
    rage: "체력이 절반 이하일 때 공격력 50% 증가",
    shield: "전투 시작 시 최대 체력의 8%만큼 피해를 막는 방어막",
    slow: "18틱마다 주변 아군의 공격 대기 시간을 2틱 늘림. 유닛당 10틱에 한 번까지 적용",
    regen: "12틱마다 최대 체력의 1% 회복",
    summon: "전투에 등장한 뒤 45틱마다 졸개 소환. 적 하나당 최대 2마리, 웨이브당 최대 6마리",
    volley: "세 번째 공격마다 주 대상 근처의 아군 한 명도 공격"
  };
  const ENEMIES = {
    e1: E_("e1", "고블린", 90, 10, 0, 10, 600, 45, 1), e2: E_("e2", "고블린 궁수", 70, 12, 0, 12, 2600, 40, 1),
    e3: E_("e3", "멧돼지", 170, 18, 1, 12, 600, 70, 1), e4: E_("e4", "늑대", 120, 14, 0, 8, 600, 90, 1),
    e5: E_("e5", "오크 전사", 430, 26, 3, 12, 700, 35, 1), e6: E_("e6", "해골병", 210, 16, 2, 10, 700, 40, 1),
    e7: E_("e7", "주술사", 150, 20, 0, 14, 2900, 35, 1), e8: E_("e8", "트롤", 1150, 40, 4, 15, 800, 28, 2),
    j1: E_("j1", "심판관", 3600, 42, 6, 12, 950, 20, 99), b1: E_("b1", "마왕", 9500, 52, 8, 10, 1150, 18, 99),
    d1: E_("d1", "동굴 박쥐", 110, 18, 0, 8, 600, 100, 1), d2: E_("d2", "독 슬라임", 600, 16, 2, 14, 600, 30, 1),
    d3: E_("d3", "해골 기사", 500, 32, 5, 10, 700, 40, 1), d4: E_("d4", "석상 골렘", 1600, 44, 6, 15, 800, 25, 2),
    d5: E_("d5", "암흑 마법사", 180, 32, 0, 13, 2500, 35, 1), j2: E_("j2", "미노타우로스", 6500, 70, 8, 10, 1000, 22, 99),
    b2: E_("b2", "던전 드래곤", 18000, 70, 10, 10, 1500, 18, 99),
    x3a: E_("x3a", "불꽃 도마뱀", 330, 27, 2, 8, 600, 82, 1, "rage"),
    x3b: E_("x3b", "용암 골렘", 1250, 45, 8, 15, 800, 26, 2, "shield"),
    x3m: E_("x3m", "화염 거인", 9600, 72, 9, 11, 1150, 23, 99, "rage"),
    x3k: E_("x3k", "이프리트", 12500, 82, 9, 10, 1450, 21, 99, "rage"),
    x4a: E_("x4a", "서리 늑대", 355, 29, 2, 8, 600, 89, 1),
    x4b: E_("x4b", "얼음 정령", 610, 33, 3, 13, 2300, 34, 1, "slow"),
    x4m: E_("x4m", "설인", 9500, 86, 10, 12, 1150, 22, 99, "slow"),
    x4k: E_("x4k", "서리 여왕", 12200, 82, 9, 11, 1750, 20, 99, "slow"),
    x5a: E_("x5a", "모래 전갈", 410, 38, 5, 9, 650, 67, 1, "volley"),
    x5b: E_("x5b", "미라 전사", 910, 36, 7, 13, 750, 32, 2, "regen"),
    x5m: E_("x5m", "스핑크스 수호자", 10400, 85, 12, 11, 1200, 23, 99, "shield"),
    x5k: E_("x5k", "파라오", 12400, 90, 11, 10, 1550, 21, 99, "summon"),
    x6a: E_("x6a", "독 두꺼비", 375, 38, 2, 13, 2180, 35, 1, "volley"),
    x6b: E_("x6b", "부패 좀비", 910, 37, 5, 12, 700, 30, 2, "regen"),
    x6m: E_("x6m", "썩은 고목", 10400, 92, 13, 13, 1250, 21, 99, "summon"),
    x6k: E_("x6k", "늪 히드라", 12800, 138, 11, 10, 1820, 20, 99, "regen"),
    x7a: E_("x7a", "하피", 365, 39, 2, 8, 700, 86, 1),
    x7b: E_("x7b", "번개 정령", 510, 49, 3, 11, 2650, 39, 1, "volley"),
    x7m: E_("x7m", "천둥 매", 11100, 88, 10, 8, 1300, 28, 99, "volley"),
    x7k: E_("x7k", "폭풍 거인", 12900, 164, 13, 9, 2070, 22, 99, "volley"),
    x8a: E_("x8a", "수정 거미", 340, 46, 6, 9, 680, 74, 1),
    x8b: E_("x8b", "빛의 정령", 820, 51, 8, 14, 2350, 33, 1, "shield"),
    x8m: E_("x8m", "수정 거신", 11200, 150, 15, 10, 2100, 22, 99, "shield"),
    x8k: E_("x8k", "수정 바실리스크", 12800, 111, 14, 10, 1450, 21, 99, "slow"),
    x9a: E_("x9a", "임프", 350, 40, 3, 10, 1520, 56, 1, "summon"),
    x9b: E_("x9b", "지옥견", 685, 46, 7, 8, 680, 78, 1, "rage"),
    x9m: E_("x9m", "악마 기사", 11600, 112, 15, 10, 1250, 25, 99, "rage"),
    x9k: E_("x9k", "심연 군주", 13900, 120, 15, 10, 1450, 22, 99, "summon"),
    x10a: E_("x10a", "공허 감시자", 495, 45, 5, 13, 2220, 43, 1, "volley"),
    x10b: E_("x10b", "타락 천사", 850, 55, 8, 9, 890, 61, 2, "shield"),
    x10m: E_("x10m", "몰락한 대천사", 12200, 124, 16, 10, 1350, 23, 99, "regen"),
    x10k: E_("x10k", "공허의 왕", 15200, 440, 17, 7, 2680, 22, 99, "volley")
  };
  // 정예는 원본 보스의 그림과 사거리를 공유한다. 정예의 체력은 일반 적 예산으로 계산한다.
  const ELITES = {
    j1: [1050, 34], b1: [1250, 38], j2: [1150, 42], b2: [1400, 44],
    x3m: [1200, 43], x3k: [1300, 46], x4m: [1200, 46], x4k: [1350, 47],
    x5m: [1350, 50], x5k: [1300, 51], x6m: [1400, 51], x6k: [1450, 57],
    x7m: [1250, 51], x7k: [1400, 61], x8m: [1450, 62], x8k: [1400, 56],
    x9m: [1350, 58], x9k: [1450, 60]
  };
  for (const [art, [hp, atk]] of Object.entries(ELITES)) {
    const { name, def, spd, rng, mv } = ENEMIES[art], id = art + "v";
    ENEMIES[id] = { ...E_(id, name + " (정예)", hp, atk, Math.floor(def / 2), spd + 2, rng, mv + 6, 2), art, elite: true };
  }
  const LEGACY_WAVES = [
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
    { t: "n", g: [["d3", 11], ["d5", 5], ["e8", 3]] },
    { t: "n", g: [["d4", 5], ["d1", 13], ["d2", 8]] },
    { t: "b", g: [["d3", 8], ["d5", 6], ["d4", 3], ["b2", 1]] }
  ];
  // 업데이트 전에 저장한 행동 로그를 재생할 때 사용하는 편성.
  const LEGACY_SUPPORT = [
    ["e3", "e7"], ["d1", "e6"], ["e4", "d3"], ["d1", "e5"],
    ["e7", "d2"], ["e6", "d5"], ["d1", "d4"], ["e4", "d5"]
  ];
  for (let n = 3; n <= STAGES.length; n++) {
    const a = "x" + n + "a", b = "x" + n + "b", m = "x" + n + "m", k = "x" + n + "k";
    const [fast, heavy] = LEGACY_SUPPORT[n - 3];
    // 두꺼비와 임프의 전장에서는 초반에 전열 적을 먼저 늘린다.
    const rangedOpening = n === 6 || n === 9;
    const fourthA = n === 9 ? 10 : n === 6 ? 14 : 19;
    LEGACY_WAVES.push(
      { t: "n", g: [[a, 14], [b, 7]] },
      { t: "n", g: [[a, rangedOpening ? 11 : 17], [b, rangedOpening ? 12 : 6], [fast, 4]] },
      { t: "n", g: [[a, 12], [b, 10], [heavy, 4]] },
      { t: "n", g: [[a, fourthA], [b, 28 - fourthA], [fast, 5]] },
      { t: "j", g: [[a, 11], [b, 6], [m, 1]] },
      { t: "n", g: [[a, 18], [b, 10], [heavy, 5]] },
      { t: "n", g: [[a, 15], [b, 12], [fast, 7]] },
      { t: "n", g: [[a, 21], [b, 10], [heavy, 5]] },
      { t: "n", g: [[a, 18], [b, 13], [fast, 6], [heavy, 4]] },
      { t: "b", g: [[a, 14], [b, 9], [k, 1]] }
    );
  }
  // 각 전장의 돌격·원거리·전열·지원군과 정예 편성. 정예는 전장 중반부터 합류한다.
  const REINFORCEMENTS = [
    [["e3", "e7", "d3", "e6"], ["j1v", "b1v"]],
    [["d1", "d5", "x3b", "e6"], ["j2v", "b2v"]],
    [["e4", "x4b", "d3", "x3a"], ["x3mv", "x3kv"]],
    [["d1", "e7", "e5", "x5b"], ["x4mv", "x4kv"]],
    [["x4a", "x6a", "d2", "x5a"], ["x5mv", "x5kv"]],
    [["x7a", "d5", "x3b", "e6"], ["x6mv", "x6kv"]],
    [["x7a", "x7b", "d4", "x4b"], ["x7mv", "x7kv"]],
    [["x9b", "x8b", "x9b", "x8b"], ["x8mv", "x8kv", "x9mv", "x9kv"]]
  ];
  const WAVES = LEGACY_WAVES.map((spec, w) => {
    if (w < 20 || spec.t !== "n") return spec;
    const [[fast, ranged, front, support], [eliteA, eliteB, eliteC = eliteA, eliteD = eliteB]] =
      REINFORCEMENTS[Math.floor(w / 10) - 2];
    const additions = [
      [[fast, 2], [ranged, 2]],
      [[front, 3], [support, 2]],
      [[ranged, 3], [eliteA, 1]],
      [[fast, 4], [front, 2], [eliteA, 1]],
      [],
      [[support, 4], [ranged, 3], [eliteB, 1]],
      [[fast, 5], [front, 2], [eliteC, 1]],
      [[front, 4], [ranged, 3], [eliteB, 1], [eliteC, 1]],
      [[fast, 4], [support, 5], [eliteC, 1], [eliteD, 1]]
    ][w % 10];
    const reinforcements = new Map();
    for (const [id, count] of additions) reinforcements.set(id, (reinforcements.get(id) || 0) + count);
    const [[a, countA], [b, countB]] = spec.g;
    const total = spec.g.reduce((sum, [, count]) => sum + count, 0);
    const native = total - additions.reduce((sum, [, count]) => sum + count, 0);
    const aCount = Math.round(native * countA / (countA + countB));
    return { t: spec.t, g: [[a, aCount], [b, native - aCount], ...reinforcements] };
  });
  function waveSpec(w) { return stageOf(w) ? WAVES[w] : undefined; }
  const summonKind = w => w < 80 ? "e6" : "x9a";
  const LINES = [[0, 1, 2], [3, 4, 5], [6, 7, 8], [0, 3, 6], [1, 4, 7], [2, 5, 8], [0, 4, 8], [2, 4, 6]];

  function mix(a) { a = Math.imul(a ^ (a >>> 16), 0x85ebca6b); a = Math.imul(a ^ (a >>> 13), 0xc2b2ae35); return (a ^ (a >>> 16)) >>> 0; }
  function rngOf(seed, a, b, c) { let s = mix((seed ^ Math.imul(a + 1, 0x9e3779b1)) >>> 0); s = mix((s ^ Math.imul(b + 7, 0x85ebca6b)) >>> 0); s = mix((s ^ Math.imul(c + 13, 0xc2b2ae35)) >>> 0); return () => { s = (s + 0x6d2b79f5) >>> 0; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

  function newPlayer() { return { gold: 450, gem: 1, nextUnit: 0, grid: [0, 1, 2, 3, 0, 1, 2, 3, 0], army: [], cores: [], items: [], nudge: 0, spins: 0, last: -1, offer: null, rer: 0, train: Object.fromEntries(CLS.map(c => [c, 0])), srer: 0, shop: [], bought: [], log: [] }; }
  function setup(np, seed) {
    const S = { np, seed, w: 0, turn: 0, tries: 0, lives: 4 + np, maxLives: 4 + np, over: 0, cleared: 0, uid: 1, P: [], hist: [] };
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
  const trainCost = (P, cls) => 100 + 65 * P.train[cls] + 4 * P.train[cls] * P.train[cls];
  const shopReCost = P => 50 + 30 * P.srer + 12 * P.srer * (P.srer - 1);
  const capOf = P => 8 + (hasCore(P, "compass") ? 1 : 0);
  const spinCost = (S, P) => Math.max(10, 26 + 7 * P.spins + Math.floor(S.w / 4) - itemSum(P, "cheap"));
  const freeSpins = P => (hasCore(P, "dice") ? 1 : 0) + itemSum(P, "free");
  const nudgeMax = P => 1 + (hasCore(P, "hourglass") ? 1 : 0);
  function activeCls(w) { return w < 2 ? 4 : w < 4 ? 5 : 6; }
  const prepSeed = S => S.seed ^ Math.imul(S.tries, 0x9e3779b1);

  function startWave(S) {
    const w = S.w, retry = S.tries > 0;
    S.P.forEach((P, p) => {
      P.nudge = 0; P.spins = 0;
      if (!retry && hasCore(P, "skull_coin")) P.gold += 45;
      if (retry) P.grid = rollGrid(S, p, w, 0);
      P.srer = 0; rollShop(S, p);
      // 고르지 않고 지나간 코어 제안(자동 진행)은 다음 웨이브로 넘겨 나중에 고를 수 있게 한다
      const offer = retry ? P.offer : (CORE_WAVES.includes(w + 1) && P.cores.length < CORE_IDS.length) || P.offer;
      P.rer = 0; P.offer = offer ? coreOffer(S, p, 0) : null;
    });
  }
  function rollShop(S, p) {
    const P = S.P[p], r = rngOf(prepSeed(S), 300 + S.w, p, P.srer);
    const pool = ITEM_IDS.filter(id => !itemMaxed(P, id));
    P.shop = []; P.bought = [];
    while (P.shop.length < 5 && pool.length) P.shop.push(pool.splice(Math.floor(r() * pool.length), 1)[0]);
  }
  function coreOffer(S, p, n) {
    const P = S.P[p], r = rngOf(prepSeed(S), 500 + S.w, p, n), pool = CORE_IDS.filter(c => !hasCore(P, c)), o = [];
    while (o.length < 3 && pool.length) o.push(pool.splice(Math.floor(r() * pool.length), 1)[0]);
    return o;
  }
  function rollGrid(S, p, w, n) {
    const P = S.P[p], r = rngOf(prepSeed(S), 100 + w, p, n), ac = activeCls(w), wts = [];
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
  const maxLvOf = u => u.evo || u.cls === "pr" ? AWAKEN_MAX : MAXLV;
  // 별 승급·프리즘 추가 성장은 growFrom 턴부터 적용한다(이전 저장 기록은 옛 규칙으로 재생).
  const grown = S => S.turn >= (S.growFrom || 0);
  const typedFusion = S => S.turn >= (S.fusionFrom || 0);
  const lvCap = (S, u) => u.cls === "pr" && !grown(S) ? MAXLV : maxLvOf(u);
  const canStar = u => u.lv >= maxLvOf(u) && (!!u.evo || u.cls === "pr") && (u.star || 0) < STAR_MAX;
  const starNeed = u => (u.star || 0) + 1;
  // 흡수되는 병사의 경험치: 레벨 + 이미 별에 쌓은 경험치(별이 사라지지 않게)
  const starXpOf = u => u.lv + (u.star || 0) * ((u.star || 0) + 1) / 2 + (u.sxp || 0);
  function addStarXp(u, n) {
    const before = u.star || 0;
    u.star = before; u.sxp = (u.sxp || 0) + n;
    while (u.star < STAR_MAX && u.sxp >= starNeed(u)) { u.sxp -= starNeed(u); u.star++; }
    if (u.star >= STAR_MAX) u.sxp = 0;
    return u.star - before;
  }
  function lvMul(lv) { return 100 + 30 * (lv - 1); }
  function newUnit(S, P, cls, p, idx, prism) {
    const base = prism ? PRISM : CLASSES[cls];
    // 각 좌석은 같은 준비 상태에서 행동을 만들므로 다른 좌석의 소환이 ID에 영향을 주면 안 된다.
    const id = p + 1 + (S.np | 1) * P.nextUnit++;
    S.uid++;
    const u = { id, cls: prism ? "pr" : cls, lv: 1, evo: "", x: base.x - 300 * (idx % 3), y: (p + idx) % 3, tr: [], hpx: hasCore(P, "anvil") ? 120 : 100 };
    return u;
  }
  function addUnit(S, p, cls, prism) {
    const P = S.P[p], cap = capOf(P);
    if (P.army.length >= cap) { // 가득 차면 같은 클래스(없으면 가장 낮은 레벨)에 자동 흡수
      const kind = prism ? "pr" : cls;
      let t = P.army.filter(u => u.cls === kind && u.lv < lvCap(S, u)).sort((a, b) => b.lv - a.lv)[0] || P.army.filter(u => u.lv < lvCap(S, u)).sort((a, b) => a.lv - b.lv)[0];
      if (t) { t.lv = Math.min(lvCap(S, t), t.lv + 1); const got = inherit(t, [traitOf({ cls: kind })]); return { auto: t.id, tr: got }; }
      if (grown(S)) { // 올릴 레벨이 없으면 별 경험치: 같은 클래스 우선, 없으면 별이 가장 적은 병사
        const stars = P.army.filter(canStar).sort((a, b) => (b.cls === kind) - (a.cls === kind) || (a.star || 0) - (b.star || 0) || (b.sxp || 0) - (a.sxp || 0));
        if (stars[0]) { const up = addStarXp(stars[0], 1); return { star: stars[0].id, up }; }
      }
      P.gold += 50; return { full: 1, refund: 50 };
    }
    const idx = P.army.filter(u => u.cls === (prism ? "pr" : cls)).length;
    const u = newUnit(S, P, cls, p, idx, prism); P.army.push(u); return { id: u.id };
  }
  const fusionKindOf = u => u.fused ? u.kind || "knight" : undefined;
  function traitOf(u) { return (u.cls === "pr" ? PRISM_RECIPES[u.kind] || PRISM : CLASSES[u.cls]).trait; }

  // 흡수(직접·자동) 공통: 열린 슬롯에 아직 없는 특성을 채우고, 새로 얻은 것을 돌려준다.
  function inherit(B, traits) {
    const got = [];
    traits.forEach(x => { if (B.tr.length < B.lv - 1 && B.tr.indexOf(x) < 0 && x !== traitOf(B)) { B.tr.push(x); got.push(x); } });
    return got;
  }

  const canFuse = u => u.lv === AWAKEN_MAX && (u.evo === "a" || u.evo === "b") && CLS.includes(u.cls);
  function fusionCandidates(P) { return P.army.filter(canFuse); }
  function fusionLimitReached(P, limit = PRISM_MAX) { return P.army.filter(u => u.fused).length >= limit; }
  function fusionKinds(classes) {
    if (classes.length !== 3 || new Set(classes).size !== 3 || !classes.every(cls => CLS.includes(cls))) return [];
    return PRISM_KINDS.filter(kind => PRISM_RECIPES[kind].required.every(cls => classes.includes(cls)));
  }
  const hasFusionKind = (P, kind) => P.army.some(u => fusionKindOf(u) === kind);
  function readyFusion(S, P, preferredKind) {
    if (P.army.length < 8 || fusionLimitReached(P, 1)) return null;
    const byClass = new Map();
    for (const u of fusionCandidates(P)) if (!byClass.has(u.cls)) byClass.set(u.cls, u);
    const classes = [...byClass.keys()];
    // 두 자리를 다시 채울 수 있는 편성과 훈련을 먼저 갖춘다.
    const trained = materials => materials.reduce((sum, cls) => sum + P.train[cls], 0) >= 18 * 3;
    if (!typedFusion(S)) {
      const materials = classes.slice(0, 3);
      return materials.length === 3 && trained(materials)
        ? { t: "fuse", ids: materials.map(cls => byClass.get(cls).id) } : null;
    }
    for (let i = 0; i < classes.length - 2; i++) {
      for (let j = i + 1; j < classes.length - 1; j++) {
        for (let k = j + 1; k < classes.length; k++) {
          const materials = [classes[i], classes[j], classes[k]];
          if (!trained(materials)) continue;
          const kinds = fusionKinds(materials);
          const kind = preferredKind ? kinds.find(v => v === preferredKind) : kinds[0];
          if (kind) {
            const units = materials.map(cls => byClass.get(cls));
            if (PRISM_RECIPES[kind].rng > 1500) units.sort((a, b) => a.x - b.x);
            return { t: "fuse", ids: units.map(u => u.id), kind };
          }
        }
      }
    }
    return null;
  }
  function botFusionAction(S, p, prepared, preferredKind) {
    // 협동 봇은 한 전열을 먼저 교체하고 나머지 좌석의 기존 편성을 유지한다.
    if (S.np > 1 && (S.P.some(P => fusionLimitReached(P, 1)) ||
      S.P.findIndex(P => readyFusion(S, P, preferredKind)) !== p)) return null;
    return readyFusion(S, prepared, preferredKind);
  }
  function fusionPower(materials, unit) {
    let totalHp = 0, largestHp = 0, damagePerTick = 0;
    for (const u of materials) {
      const base = CLASSES[u.cls], evo = EVO[u.cls][u.evo], level = lvMul(u.lv);
      const traits = [base.trait, ...(u.tr || []), ...evo.tr];
      const hp = base.hp * level * evo.hp / 10000;
      totalHp += hp;
      largestHp = Math.max(largestHp, hp);
      const interval = Math.round(base.spd * evo.spd / 100 * (traits.includes("swift") ? 0.85 : 1)) + 1;
      const crit = traits.includes("crit") ? 1.25 : 1;
      damagePerTick += base.atk * level * evo.atk / 10000 * crit / interval;
    }
    const base = PRISM_RECIPES[unit.kind] || FUSED_PRISM;
    const interval = Math.round(base.spd * (unit.tr.includes("swift") ? 0.85 : 1)) + 1;
    const crit = unit.tr.includes("crit") ? 1.25 : 1;
    const level = lvMul(MAXLV);
    // 재료의 기본 전투력을 합치고, 최종 레벨·장비·훈련은 buildUnits에서 한 번만 적용한다.
    return {
      hp: Math.max(largestHp, totalHp * 60 / 100) * 100 / level * (base.hpMul ?? 1),
      atk: damagePerTick * interval / crit * 35 / 100 * 100 / level * (base.atkMul ?? 1)
    };
  }
  function trainingMultiplier(P, u) {
    if (u.fused) return 100 + u.fused.reduce((sum, cls) => sum + P.train[cls] * 4, 0) / u.fused.length;
    return u.cls === "pr" ? 100 : 100 + P.train[u.cls] * 4;
  }

  function act(S, p, a) {
    const P = S.P[p]; if (S.over || S.cleared) return { err: "over" };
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
        if (B.lv >= lvCap(S, B)) {
          if (!grown(S) || !canStar(B)) return { err: "max" };
          const up = addStarXp(B, starXpOf(A));
          inherit(B, [traitOf(A)].concat(A.tr || []));
          P.army.splice(P.army.indexOf(A), 1);
          return { ok: 1, gain: 0, up };
        }
        const gain = Math.min(A.lv, lvCap(S, B) - B.lv);
        B.lv += gain;
        inherit(B, [traitOf(A)].concat(A.tr || []));
        P.army.splice(P.army.indexOf(A), 1);
        return { ok: 1, gain };
      }
      case "fuse": {
        if (fusionLimitReached(P, grown(S) ? PRISM_MAX : 1)) return { err: "fusionCap" };
        if (!Array.isArray(a.ids) || a.ids.length !== 3 || new Set(a.ids).size !== 3) return { err: "fuse" };
        const materials = Array.from(a.ids, id => P.army.find(u => u.id === id));
        if (!materials.every(u => u && canFuse(u))) return { err: "fuse" };
        const classes = materials.map(u => u.cls);
        if (new Set(classes).size !== 3) return { err: "fuse" };
        const typed = typedFusion(S);
        if (typed && !fusionKinds(classes).includes(a.kind)) return { err: "fusionRecipe" };
        if (typed && hasFusionKind(P, a.kind)) return { err: "fusionOwned" };
        const [first] = materials;
        const unit = newUnit(S, P, "pr", p, 0, true);
        Object.assign(unit, { lv: MAXLV, x: first.x, y: first.y, fused: classes });
        if (typed) unit.kind = a.kind;
        for (const u of materials) inherit(unit, [traitOf(u), ...(u.tr || []), ...EVO[u.cls][u.evo].tr]);
        unit.fusionPower = fusionPower(materials, unit);
        const star = grown(S) ? Math.floor(materials.reduce((sum, u) => sum + (u.star || 0), 0) / 3) : 0;
        if (star) unit.star = star;
        P.army = P.army.flatMap(u => u === first ? [unit] : materials.includes(u) ? [] : [u]);
        return { ok: 1, id: unit.id };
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
  function waveFor(S, legacyWaves = false) {
    const wv = stageOf(S.w) && (legacyWaves ? LEGACY_WAVES : WAVES)[S.w];
    if (!wv) return [];
    const w = S.w, allies = S.np - 1;
    const opening = w % 10;
    const normalBudget = w < 10 ? EARLY_NORMAL_HP[w] : w < 20 ? 10500 + 1450 * (w - 10) : 28500 + 3720 * (w - 20);
    const escortRate = w < 10 ? 100 : wv.t === "j" ? 63 : wv.t === "b" ? 71 : (OPENING_HP_RATE[opening] ?? 100);
    const stageBossBonus = wv.t === "b" ? 9000 + 730 * Math.max(0, 24 - Math.abs(w - 64)) : 0;
    const bossBudget = w < 20 ? EARLY_BOSS_HP[Math.floor(w / 5)] : 22000 + 780 * (w - 20) + stageBossBonus;
    const count = wv.g.reduce((sum, [id, n]) => sum + (ENEMIES[id].leak === 99 ? 0 : n), 0);
    const eliteCount = wv.g.reduce((sum, [id, n]) => sum + (ENEMIES[id].elite ? n : 0), 0);
    const slots = Math.min(MAX_NORMAL_ENEMIES, Math.round(count * (100 + 55 * allies) / 100)) - eliteCount;
    let assigned = 0, seen = 0;
    const groups = wv.g.map(([id, n]) => {
      if (ENEMIES[id].leak === 99) return [id, 1];
      if (ENEMIES[id].elite) return [id, n];
      seen += n;
      const target = Math.round(seen * slots / (count - eliteCount)), cnt = target - assigned;
      assigned = target;
      return [id, cnt];
    });
    const baseHp = groups.reduce((sum, [id, n]) => sum + (ENEMIES[id].leak === 99 ? 0 : ENEMIES[id].hp * n), 0);
    const soloPressure = !legacyWaves && !allies && w >= 20 ? Math.min(18, 3 + Math.floor((w - 20) / 3)) : 0;
    const normalHp = Math.round(normalBudget * escortRate * (100 + soloPressure + (108 + Math.floor(w / 2)) * allies) / (100 * baseHp));
    // 3–4인 초중반에는 훈련과 전직이 갖춰지기 전의 보스 체력 증가를 완화한다.
    const midCoopRelief = Math.floor(Math.max(0, 20 - Math.abs(w - 39)) * Math.max(0, allies - 1) * 5 / 4);
    const bossHp = bossBudget * (100 + (110 + Math.floor(w / 2) - midCoopRelief + Math.max(0, w - 62) * 2) * allies);
    const openingAttack = w < 10 ? 100 : (OPENING_ATTACK_RATE[opening] ?? 100);
    const attackPct = w < 20 ? 48 + Math.floor(w / 3) : Math.min(100, 55 + Math.floor((w - 20) * 9 / 4));
    const attackBonus = Math.floor(Math.max(0, w - 16) * 43 / 100) + Math.floor(allies * Math.max(0, w - 16) / 21);
    // 별 승급·프리즘 성장만큼 후반 적을 강하게 한다(41웨이브부터 35웨이브에 걸쳐 증가).
    const starRamp = grown(S) ? Math.max(0, Math.min(35, w - 39)) : 0;
    const lateHp = 100 + Math.floor(LATE_HP * starRamp / 35), lateAtk = 100 + Math.floor(LATE_ATK * starRamp / 35);
    const out = [];
    groups.forEach(([id, cnt]) => {
      const enemy = ENEMIES[id];
      const boss = enemy.leak === 99;
      const hpm = Math.round((boss ? bossHp / enemy.hp : normalHp) * lateHp / 100);
      const bossAttack = boss ? Math.max(0, w - 39) * allies : 0;
      const royalAttack = boss && w === WAVES_N - 1 ? 325 * allies + 20 * Math.max(0, allies - 1) : 0;
      const pct = Math.floor(attackPct * (boss && w < 20 ? 75 : openingAttack) / 100) + (boss ? 0 : soloPressure);
      const atkPct = Math.floor(pct * lateAtk / 100);
      for (let i = 0; i < cnt; i++) out.push({ id, hpm, attackBonus: attackBonus + bossAttack + royalAttack, attackPct: atkPct });
    });
    // 일반 적 순서만 시드로 섞고 보스는 마지막에 둔다.
    const r = rngOf(S.seed, 700 + S.w, 0, 0);
    const norm = out.filter(e => ENEMIES[e.id].leak !== 99); for (let i = norm.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [norm[i], norm[j]] = [norm[j], norm[i]]; }
    return norm.concat(out.filter(e => ENEMIES[e.id].leak === 99));
  }
  function buildUnits(S) {
    const us = [];
    S.P.forEach((P, p) => {
      const ba = 100 + itemSum(P, "atk") + (hasCore(P, "banner") ? 12 : 0), bh = 100 + itemSum(P, "hp"), bd = itemSum(P, "def"), bs = itemSum(P, "spd");
      P.army.forEach((u, i) => {
        const base = u.fused ? { ...(PRISM_RECIPES[u.kind] || FUSED_PRISM), ...u.fusionPower } : u.cls === "pr" ? PRISM : CLASSES[u.cls], ev = u.evo ? EVO[u.cls][u.evo] : null, m = lvMul(u.lv);
        const tr = [traitOf(u)].concat(u.tr || [], ev ? ev.tr : []);
        let spd = base.spd * (ev ? ev.spd : 100) / 100; spd = spd * (100 - bs) / 100; if (tr.indexOf("swift") >= 0) spd = spd * 85 / 100;
        const tm = trainingMultiplier(P, u) * (100 + STAR_BONUS * (u.star || 0)) / 100;
        const hp = Math.round(base.hp * m / 100 * (ev ? ev.hp : 100) / 100 * bh / 100 * (u.hpx || 100) / 100 * tm / 100);
        us.push({
          id: u.id, p, cls: u.cls, evo: u.evo, lv: u.lv, x: Math.max(300, u.x), y: u.y, hp, mhp: hp, ...(u.fused ? { fused: true } : {}), ...(u.kind ? { kind: u.kind } : {}),
          atk: Math.round(base.atk * m / 100 * (ev ? ev.atk : 100) / 100 * ba / 100 * tm / 100), def: base.def + bd + (tr.indexOf("guard") >= 0 ? 2 * tr.filter(t => t === "guard").length : 0),
          spd: Math.max(2, Math.round(spd)), rng: base.rng + (ev && ev.rng ? Math.round(base.rng * ev.rng / 100) - base.rng : 0), cd: 3 + ((i + p + 1) % 3), tr,
          heal: tr.indexOf("heal") >= 0, aura: tr.indexOf("aura") >= 0, thorns: tr.indexOf("thorns") >= 0, hits: 0, alive: 1
        });
      });
    });
    return us;
  }
  function fight(S, withFrames, legacyWaves) {
    const units = buildUnits(S), wave = waveFor(S, legacyWaves), E = [], frames = [], init = units.map(u => ({ id: u.id, p: u.p, cls: u.cls, evo: u.evo, lv: u.lv, x: u.x, y: u.y, mhp: u.mhp, ...(u.fused ? { fused: true } : {}), ...(u.kind ? { kind: u.kind } : {}) }));
    let spawn = 0, summons = 0, leaks = 0, kills = 0, t = 0, ev = [];
    function captureFrame() {
      const finished = new Set(ev.filter(v => v[0] === 3 || v[0] === 5).map(v => v[1]));
      frames.push({
        t,
        e: E.filter(e => e.alive || finished.has(e.i)).map(e => [e.i, e.id, e.x, Math.max(0, e.hp), e.mhp]),
        u: units.map(u => [u.id, Math.max(0, u.hp), u.alive ? 1 : 0, u.x]),
        ev
      });
      ev = [];
    }
    const dmgOf = (atk, def) => Math.max(1, atk - def);
    function spawnEnemy(w, i, x) {
      const d = ENEMIES[w.id], hp = Math.round(d.hp * w.hpm / 100);
      const ability = i < wave.length ? d.ability : undefined;
      E.push({ i, id: w.id, x, hp, mhp: hp, atk: Math.floor(d.atk * (w.attackPct || 100) / 100) + w.attackBonus, def: d.def, spd: d.spd, rng: d.rng, mv: d.mv,
        cd: 4, alive: 1, ability, shield: ability === "shield" ? Math.floor(hp * 8 / 100) : 0,
        age: 0, hits: 0, summons: 0 });
    }
    function hitEnemy(e, damage) {
      const blocked = Math.min(e.shield, damage);
      e.shield -= blocked;
      e.hp -= damage - blocked;
      return damage - blocked;
    }
    function killEnemy(e, damage) {
      if (e.hp > 0) return;
      e.alive = 0; kills++;
      if (withFrames) ev.push([3, e.i, damage]);
    }
    function enemyAttack(e, u, atk) {
      const damage = dmgOf(atk, u.def);
      u.hp -= damage;
      if (withFrames) ev.push([2, e.i, u.id, damage]);
      if (e.alive && u.thorns && Math.abs(e.x - u.x) <= 1000) {
        const reflected = hitEnemy(e, Math.max(1, Math.round(damage * 4 / 10)));
        killEnemy(e, reflected);
      }
      if (u.hp <= 0) {
        u.alive = 0;
        if (withFrames) ev.push([4, u.id]);
      }
    }
    for (t = 1; t <= TICK_MAX; t++) {
      if (spawn < wave.length && (t - 1) % GAP === 0) {
        const n = spawn++;
        spawnEnemy(wave[n], n, LANE + (n % 3) * 160);
      }
      // 아군 행동
      for (const u of units) {
        if (!u.alive) continue;
        // 이동: 근접은 적에게 붙고, 원거리는 사거리 안쪽까지 전진해서 (근접 뒤에서) 싸운다
        { let ne = null, nd = 1e9; for (const e of E) if (e.alive && e.x > u.x - 200) { const d = e.x - u.x; if (d < nd) { nd = d; ne = e; } }
          const ranged = u.rng > 1500, stop = u.rng - (ranged ? 100 : 50);
          if (ne && nd > (ranged ? u.rng : stop) && u.x < 9500) {
            const moved = Math.min(PRISM_RECIPES[u.kind]?.move || 40, nd - stop);
            u.x += moved;
            if (u.kind === "dragoon") u.charge = Math.min(600, (u.charge || 0) + moved);
          } }
        if (u.cd > 0) { u.cd--; continue; }
        if (u.kind === "saint") {
          let healed = false;
          for (const o of units) {
            if (!o.alive || o.hp >= o.mhp || Math.abs(o.x - u.x) > 3400) continue;
            const am = Math.min(o.mhp - o.hp, Math.round(o.mhp * .015 + u.atk * (o === u ? .2 : .36)));
            o.hp += am;
            healed = true;
            if (withFrames) ev.push([6, u.id, o.id, am]);
          }
          if (healed) { u.cd = u.spd; continue; }
        } else if (u.heal) {
          let tg = null, br = 101;
          for (const o of units) if (o.alive && o.hp < o.mhp && Math.abs(o.x - u.x) <= 3000) { const r = o.hp * 100 / o.mhp; if (r < br) { br = r; tg = o; } }
          if (tg) { const am = Math.max(4, Math.round(u.atk * 1.4)); tg.hp = Math.min(tg.mhp, tg.hp + am); u.cd = u.spd; if (withFrames) ev.push([6, u.id, tg.id, am]); continue; }
        }
        let tg = null, bd = 1e9;
        for (const e of E) if (e.alive && e.x > u.x - 200) { const d = e.x - u.x; if (d <= u.rng && d < bd) { bd = d; tg = e; } }
        if (!tg) continue;
        u.hits++; let dm = dmgOf(u.atk, u.kind === "archmage" ? Math.floor(tg.def / 2) : tg.def), crit = 0; if (u.tr.indexOf("crit") >= 0 && u.hits % 4 === 0) { dm *= 2; crit = 1; }
        if (u.kind === "dragoon" && u.charge) {
          dm += Math.round(dm * u.charge / 1500);
          u.charge = 0;
        }
        const prismPierce = u.kind === "ranger" || u.kind === "dragoon";
        const aoe = u.kind === "archmage" ? 1100 : u.tr.includes("splash") ? (u.tr.filter(x => x === "splash").length > 1 ? 1100 : 700) : 0;
        const hit = [tg];
        if ((prismPierce || !aoe) && u.tr.includes("pierce")) {
          let nx = null, nd = u.kind === "ranger" ? 1900 : 1600;
          for (const e of E) if (e.alive && e.x > tg.x && e.x - tg.x < nd) { nd = e.x - tg.x; nx = e; }
          if (nx) hit.push(nx);
        }
        const pierced = hit.length > 1;
        if (aoe) { for (const e of E) if (e.alive && Math.abs(e.x - tg.x) <= aoe && !hit.includes(e)) hit.push(e); }
        hit.forEach((e, k) => {
          const secondary = prismPierce && (!pierced || k > 1) ? 3 : 6;
          const d = hitEnemy(e, k === 0 ? dm : Math.max(1, Math.round(dm * secondary / 10)));
          if (withFrames) {
            if (k === 0) ev.push([1, u.id, e.i, d, aoe, crit, pierced]); else ev.push([9, e.i, d]);
          }
          killEnemy(e, d);
        });
        u.cd = u.spd;
        if (u.aura) {
          let healed = false;
          for (const o of units) if (o.alive && o !== u && o.hp < o.mhp && Math.abs(o.x - u.x) <= 2000) {
            const am = Math.max(2, Math.round(o.mhp * 3 / 100)); o.hp = Math.min(o.mhp, o.hp + am); healed = true;
          }
          if (withFrames && healed) ev.push([7, u.id]);
        }
      }
      // 적 행동
      for (const e of E) {
        if (!e.alive) continue;
        e.age++;
        if (e.ability === "regen" && e.age % 12 === 0) e.hp = Math.min(e.mhp, e.hp + Math.max(1, Math.floor(e.mhp / 100)));
        if (e.ability === "slow" && e.age % 18 === 0) {
          for (const u of units) if (u.alive && t - (u.slowedAt ?? -10) >= 10 && Math.abs(u.x - e.x) <= 1500) { u.cd += 2; u.slowedAt = t; }
        }
        if (e.ability === "summon" && summons < MAX_SUMMONS && e.summons < 2 && e.age % 45 === 0) {
          spawnEnemy({ id: summonKind(S.w), hpm: 100 + 5 * S.w, attackBonus: Math.floor(S.w / 4) }, wave.length + summons, e.x + 300);
          e.summons++; summons++;
        }
        if (e.cd > 0) e.cd--;
        let tg = null, bd = 1e9;
        for (const u of units) if (u.alive) { const d = Math.abs(e.x - u.x); if (d <= e.rng && d < bd) { bd = d; tg = u; } }
        if (tg) {
          if (e.cd <= 0) {
            const atk = e.ability === "rage" && e.hp * 2 <= e.mhp ? Math.floor(e.atk * 3 / 2) : e.atk;
            e.cd = e.spd;
            if (e.ability === "volley" && ++e.hits % 3 === 0) {
              const other = units.find(u => u.alive && u !== tg && Math.abs(u.x - tg.x) <= 900 && Math.abs(e.x - u.x) <= e.rng);
              enemyAttack(e, tg, atk);
              if (other) enemyAttack(e, other, atk);
            } else {
              enemyAttack(e, tg, atk);
            }
          }
        } else {
          e.x -= e.mv;
          if (e.x <= 0) {
            e.alive = 0; leaks = 1;
            if (withFrames) ev.push([5, e.i]);
            break;
          }
        }
      }
      if (withFrames && t % 2 === 0) captureFrame();
      if (leaks || (spawn >= wave.length && !E.some(e => e.alive))) break;
    }
    if (withFrames && t <= TICK_MAX && t % 2 !== 0) captureFrame();
    const timedOut = t > TICK_MAX;
    return { units: init, win: !leaks && !timedOut, leaks, kills, timedOut, total: wave.length + summons, ticks: wave.length ? Math.min(t, TICK_MAX) : 0, frames, deaths: units.filter(u => !u.alive).length };
  }

  function resolve(S, acts, opts) {
    if (S.over || S.cleared) return null;
    acts = acts || [];
    S.P.forEach((P, p) => { (acts[p] || []).forEach(a => act(S, p, a)); });
    const res = fight(S, opts?.frames, opts?.legacyWaves), wv = waveSpec(S.w);
    res.type = wv.t; res.wave = S.w; res.turn = S.turn;
    S.P.forEach(P => {
      let g = 150 + 30 * Math.min(S.w, 19) + 36 * Math.max(0, S.w - 19); g += Math.floor(g * itemSum(P, "bonus") / 100);
      P.rewardGold = res.win ? g : Math.floor(g / 2);
      P.gold += P.rewardGold;
      if (res.win) {
        if (S.w > 0 && S.w % 2 === 0) P.gem++; if (hasCore(P, "gemstone")) P.gem++;
      }
    });
    S.turn++;
    if (res.win) {
      S.w++;
      S.tries = 0;
      if (S.w === WAVES_N) S.cleared = 1;
    } else {
      S.tries++;
      if (--S.lives === 0) S.over = -1;
    }
    if (!S.over && !S.cleared) startWave(S);
    S.hist.push({ w: res.wave, win: res.win, leaks: res.leaks, kills: res.kills });
    return res;
  }

  // 컴퓨터 플레이어: 합리적으로 스핀 → 흡수/전직 → 코어/상점 → 배치
  function botPlan(S, p, { fuse = false } = {}) {
    if (S.over || S.cleared) return [];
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
    const fusion = fuse && botFusionAction(S, p, P);
    if (fusion) doit(fusion);
    if (S.w < 10) buyGear();
    if (S.w >= 10) {
      const counts = CLS.map(cls => ({ cls, n: P.army.filter(u => u.cls === cls || u.fused?.includes(cls)).length }));
      counts.sort((a, b) => b.n - a.n);
      const target = counts.find(({ cls, n }) => n && P.train[cls] < TRAIN_MAX && P.gold - trainCost(P, cls) >= 120);
      if (target) doit({ t: "train", cls: target.cls });
    }
    return acts;
  }

  return { WAVES_N, STAGES, stageOf, ENEMY_ABILITIES, TICK_MAX, LANE, CLS, CLASSES, EVO, PRISM, TRAITS, CORES, CORE_IDS, ITEMS, ENEMIES, WAVES, LINES, WILD, MAXLV, AWAKEN_MAX, TRAIN_MAX, STAR_MAX, STAR_BONUS, PRISM_MAX, PRISM_RECIPES, PRISM_KINDS, typedFusion, fusionKindOf, fusionKinds, hasFusionKind, traitOf, canStar, starNeed, starXpOf, maxLvOf, setup, clone, act, resolve, fight, waveSpec, waveFor, summonKind, evalGrid, botPlan, spinCost, freeSpins, nudgeMax, capOf, lvMul, hasCore, itemCount, itemMaxed, trainCost, trainingMultiplier, shopReCost, buildUnits, addUnit, activeCls, fusionCandidates, fusionLimitReached, botFusionAction };
});
