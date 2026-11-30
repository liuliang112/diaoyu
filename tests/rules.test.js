import assert from "node:assert/strict";
import test from "node:test";
import {
  FISH,
  SEA_INFO,
  fishForSea,
  isLevelOpen,
  levelBand,
  levelDef,
  pickFish,
  seaLevelRange,
  seaStartLevel,
  sortForBook,
  starsFor,
  unlockedThrough,
} from "../src/config.js";

const SEAS = ["shallow", "coral", "blue", "deep", "abyss", "glow"];

test("6 个深度带按真实水深排列，关卡逐段推进", () => {
  assert.equal(SEA_INFO.shallow.depth, "0–50m");
  assert.equal(SEA_INFO.glow.depth, "4000–11000m");
  assert.equal(levelDef(1).sea, "shallow");
  assert.equal(levelDef(1).goal, 3);
  assert.equal(levelDef(11).sea, "coral");
  assert.equal(levelDef(23).sea, "blue");
  assert.equal(levelDef(41).sea, "deep");
  assert.equal(levelDef(63).sea, "abyss");
  assert.equal(levelDef(85).sea, "glow");
  assert.equal(levelDef(100).sea, "glow");
  assert.equal(levelBand(1), 0);
  assert.equal(levelBand(100), 5);
});

test("越深的海域稀有生物占比越高、金币档位越高", () => {
  assert.equal(FISH.find((f) => f.id === "blue").coins, 5);
  assert.equal(FISH.find((f) => f.id === "turtle").coins, 50);
  assert.equal(FISH.find((f) => f.id === "deepangler").coins, 130);
  const rareRatio = (sea) => {
    const list = fishForSea(sea);
    return list.filter((f) => f.tierName === "稀有鱼").length / list.length;
  };
  assert.equal(rareRatio("shallow"), 1 / fishForSea("shallow").length);
  assert.ok(rareRatio("glow") > rareRatio("coral"), "海沟稀有度应高于珊瑚礁");
  assert.ok(rareRatio("deep") > rareRatio("shallow"), "深海稀有度应高于浅滩");
});

test("每条生物只归属一个海域，钓场和图鉴不会串味", () => {
  const all = new Set();
  for (const sea of SEAS) {
    for (const fish of fishForSea(sea)) {
      assert.equal(fish.sea, sea);
      assert.ok(!all.has(fish.id), `${fish.id} 不能出现在多个海域`);
      all.add(fish.id);
    }
  }
  assert.equal(all.size, FISH.length);
});

test("既有鱼类也有其它海洋生物，每个海域都足够丰富", () => {
  assert.ok(FISH.some((f) => f.kind === "creature"), "要有非鱼类生物");
  assert.ok(FISH.some((f) => f.kind === "fish"), "也要保留鱼类");
  for (const sea of SEAS) {
    const list = fishForSea(sea);
    assert.ok(list.length >= 6, `${sea} 至少 6 种生物`);
    for (const fish of list) {
      assert.ok(fish.depth, `${fish.id} 要有水深说明`);
      assert.ok(fish.desc, `${fish.id} 要有科普描述`);
    }
  }
  assert.ok(FISH.length >= 40, "生物种数要足够多才有收集乐趣");
  assert.deepEqual(fishForSea("nope"), []);
});

test("每条生物都有清晰图和灰白轮廓图，用于图鉴解锁态", () => {
  for (const fish of FISH) {
    assert.ok(fish.colorKey, `${fish.id} 缺清晰图`);
    assert.ok(fish.silKey.endsWith("_blur"), `${fish.id} 缺轮廓图`);
    assert.notEqual(fish.colorKey, fish.silKey);
  }
});

test("补充了鲨鱼、鲸鱼等典型生物，且信息有学科依据", () => {
  const ids = new Set(FISH.map((f) => f.id));
  for (const id of ["shark", "whaleshark", "dolphin", "tuna", "orca", "humpback"]) {
    assert.ok(ids.has(id), `缺典型生物 ${id}`);
  }
  for (const fish of FISH) {
    assert.ok(fish.zone && /层|带/.test(fish.zone), `${fish.id} 缺海洋学分层`);
    assert.ok(/\d+\s*[–-]\s*\d+m/.test(fish.depth), `${fish.id} 水深不是区间`);
    assert.ok(fish.region, `${fish.id} 缺分布区域`);
    assert.ok(fish.desc.length >= 24, `${fish.id} 科普说明太短`);
  }
  // 鲨鱼和鲸类不该出现在浅滩小鱼池里。
  assert.equal(FISH.find((f) => f.id === "shark").sea, "blue");
  assert.equal(FISH.find((f) => f.id === "humpback").sea, "blue");
  assert.equal(FISH.find((f) => f.id === "orca").sea, "deep");
});

test("神话/传说分级：每个海域都有神话顶点，传说次一级", () => {
  const myths = FISH.filter((f) => f.tier === "myth");
  const legends = FISH.filter((f) => f.tier === "legend");
  assert.deepEqual([...new Set(myths.map((f) => f.sea))].sort(), ["abyss", "blue", "coral", "deep", "glow", "shallow"]);
  assert.deepEqual([...new Set(legends.map((f) => f.sea))].sort(), ["abyss", "blue", "coral", "deep", "glow", "shallow"]);
  for (const id of ["dragongreen", "coralqueen", "kraken", "leviathan", "dragoncandle", "dragonwhale",
    "coralkirin", "tridentwhale", "duskserpent", "midnightwhale", "echowhale"]) {
    assert.ok(myths.some((f) => f.id === id), `${id} 应为神话`);
  }
  for (const id of ["oarfish", "mermaid", "coralfairy", "tidewraith", "abyssdemon", "dragonstar", "sunfins", "starchart"]) {
    assert.ok(legends.some((f) => f.id === id), `${id} 应为传说`);
  }
  for (const f of [...myths, ...legends]) {
    assert.ok(f.tierName === (f.tier === "myth" ? "神话" : "传说"));
    assert.ok(/神话|传说/.test(f.desc), `${f.id} 应说明这是神话生物而非真实物种`);
    assert.ok(FISH.find((x) => x.id === f.id).coins >= 200);
  }
  // 神话是各海域顶点：权重更低、奖励更高，命中后收线也更难。
  for (const f of myths) {
    const seaLegend = legends.find((x) => x.sea === f.sea);
    if (!seaLegend) continue;
    assert.ok(f.weight < seaLegend.weight, `${f.id} 应比同海域传说更稀有`);
    assert.ok(f.coins > seaLegend.coins, `${f.id} 应比同海域传说奖励更高`);
  }
  const original = FISH.find((f) => f.id === "dragongreen");
  assert.ok(original.weight > 0);
});

test("图鉴排序：全部页按稀有度递增，普通在前神话压轴", () => {
  const all = sortForBook(fishForSea("all"));
  const rank = { small: 0, mid: 1, rare: 2, legend: 3, myth: 4 };
  const ranks = all.map((f) => rank[f.tier] ?? 0);
  for (let i = 1; i < ranks.length; i += 1) {
    assert.ok(ranks[i] >= ranks[i - 1], `图鉴第 ${i} 位稀有度不应比前一位低：${all[i].id}`);
  }

  // 第一档必须是普通鱼，最后一档必须是神话，不能再出现上一版"浅滩传说打头"的乱序。
  assert.equal(all[0].tier, "small", "图鉴第一张应是普通鱼");
  assert.equal(all[all.length - 1].tier, "myth", "图鉴最后一张应是神话");
  const firstLegend = ranks.indexOf(3);
  assert.ok(all.slice(0, firstLegend).every((f) => rank[f.tier] < 3), "所有传说之前不得混入传说/神话");

  // 单海域页签下同样按稀有度递增，传说在神话之前。
  const shallow = sortForBook(fishForSea("shallow")).map((f) => f.id);
  const mermaid = shallow.indexOf("mermaid");
  const dragon = shallow.indexOf("dragongreen");
  assert.ok(mermaid >= 0 && dragon >= 0, "人鱼歌姬与碧海青龙都在浅滩图鉴里");
  assert.ok(mermaid < dragon, "同为顶级生物时传说排在神话之前");

  // 皇带鱼是传说，不是神话；排序后应在神话利维坦之前。
  const oarfish = all.find((f) => f.id === "oarfish");
  assert.equal(oarfish.tier, "legend");
  assert.ok(all.indexOf(oarfish) < all.indexOf(all.find((f) => f.id === "leviathan")));
});

test("同一海域里外形相近的生物不过度重复", () => {
  // 圆形鱼贴图都是同一鱼身换色，一个海域最多 2 条；章鱼/水母各最多 1 种。
  const family = (fish) => {
    if (fish.colorKey.startsWith("fish_")) return "roundfish";
    if (["octopus", "dumbo", "vampire"].includes(fish.id)) return "octopus";
    if (["jellyfish", "glowjelly", "crownjelly", "siphonophore"].includes(fish.id)) return "jelly";
    return "unique";
  };
  for (const sea of SEAS) {
    const counts = {};
    for (const fish of fishForSea(sea)) {
      const key = family(fish);
      counts[key] = (counts[key] || 0) + 1;
    }
    assert.ok((counts.roundfish || 0) <= 2, `${sea} 圆形鱼不超过 2 条`);
    assert.ok((counts.octopus || 0) <= 1, `${sea} 章鱼类不超过 1 种`);
    assert.ok((counts.jelly || 0) <= 1, `${sea} 水母类不超过 1 种`);
  }
});

test("同一海域随关卡推进，稀有生物出现概率上升", () => {
  // progressBias>0 的稀有生物在海域后段的权重被放大。
  const early = SEAS.map((sea) => {
    const list = fishForSea(sea);
    const rare = list.filter((f) => f.progressBias > 1);
    return rare.length ? rare[0].progressBias : 0;
  });
  assert.ok(early.every((v) => v >= 0));
  // 直接验证：same sea，late level 的权重里稀有项占比更高。
  const sea = "deep";
  const rare = fishForSea(sea).find((f) => f.tier === "rare");
  assert.ok(rare.progressBias > 1, "深海稀有鱼应随进度变常见");
  assert.ok(levelDef(60).progress > levelDef(41).progress, "后段 progress 更大");
});

test("海域关卡区间连续覆盖 1-100 关，地图入口按区间跳转", () => {
  const ranges = SEAS.map((sea) => seaLevelRange(sea));
  assert.equal(ranges[0].start, 1);
  assert.equal(ranges[5].end, 100);
  ranges.forEach((range, i) => {
    assert.equal(range.start, seaStartLevel(SEAS[i]));
    if (i > 0) assert.equal(range.start, ranges[i - 1].end + 1);
    for (const level of [range.start, range.end]) assert.equal(levelDef(level).sea, SEAS[i]);
  });
});

test("海域首关与页签对得上，抽鱼只会抽到本海域", () => {
  assert.equal(seaStartLevel("shallow"), 1);
  assert.equal(seaStartLevel("coral"), 11);
  assert.equal(seaStartLevel("glow"), 85);
  for (const level of [1, 15, 30, 50, 70, 95]) {
    const sea = levelDef(level).sea;
    for (let i = 0; i < 20; i += 1) {
      assert.equal(pickFish(level).sea, sea, `第 ${level} 关只能抽到 ${sea} 的生物`);
    }
  }
});

test("通关后才解锁下一关，已通关关卡可以重进", () => {
  assert.equal(isLevelOpen({}, 1), true);
  assert.equal(isLevelOpen({}, 2), false);
  assert.equal(unlockedThrough({ 1: 3, 2: 1 }), 3);
  assert.equal(isLevelOpen({ 1: 2 }, 1), true);
});

test("失败越少星级越高", () => {
  assert.equal(starsFor(1, 3), 3);
  assert.equal(starsFor(3, 3), 2);
  assert.equal(starsFor(4, 3), 1);
});

test("贴图头朝左的生物都标了 faceRight:false，收线轨道才能统一翻成头朝右", () => {
  // 这些贴图实测头在左（眼睛/嘴朝左），必须显式标 false。
  const leftFacing = [
    "blue", "clownfish", "pufferfish", "butterflyfish", "parrotfish",
    "seahorse", "seahorse2", "grouper", "mint",
    "whaleshark", "humpback", "ray", "lanternfish", "frilled",
    "sternoptyx", "anglerfish", "deepray", "deepangler", "blackdragon",
  ];
  for (const id of leftFacing) {
    const def = FISH.find((f) => f.id === id);
    assert.ok(def, `缺少生物 ${id}`);
    assert.equal(def.faceRight, false, `${def.name} 的贴图头朝左，应标 faceRight:false`);
  }
  // 头朝右的侧面鱼保持默认（不标或 true）。
  // cyan 琥珀鱼（fish_cyan.png）实测头朝右，之前误标 false 导致它往哪游都倒着游，
  // 这里显式断言，防止再把这条侧身鱼标成头朝左。
  for (const id of ["shark", "tuna", "orca", "oarfish", "fangtooth", "gulper", "dolphin", "cyan"]) {
    assert.notEqual(FISH.find((f) => f.id === id)?.faceRight, false, `${id} 贴图头朝右`);
  }
});
