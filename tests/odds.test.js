import assert from "node:assert/strict";
import test from "node:test";
import { FISH, fishForSea, isHighWeight, levelDef, pickFish, pickIndex } from "../src/config.js";
import { isCommunityFish, speciesLimit } from "../src/ecology.js";
import { FishingGame } from "../src/game.js";
import { GEAR_DEFS, ITEM_DEFS, emptyProgress } from "../src/progression.js";
import {
  ITEM_ODDS,
  biteOdds,
  catchOdds,
  oddsSummary,
  snapOdds,
  speciesEffects,
  speciesOdds,
  tugEffects,
} from "../src/odds.js";

const saveWith = (gear = {}) => ({ ...emptyProgress(), gear: { ...emptyProgress().gear, ...gear } });

test("咬钩率：海域基础 + 鱼竿，诱鱼剂再加成且永不超过 95%", () => {
  const plain = biteOdds(saveWith(), 1, {});
  assert.equal(plain.base, levelDef(1).biteChance);
  assert.equal(plain.gear, 0);
  assert.equal(plain.fishCount, 9);

  const rod2 = biteOdds(saveWith({ rod: 2 }), 1, {});
  assert.ok(Math.abs(rod2.chance - (plain.base + 0.05)) < 1e-9, "鱼竿每级 +2.5%");
  assert.equal(rod2.gear, 0.05);

  const maxed = biteOdds(saveWith({ rod: 5 }), 1, { attract: true });
  assert.equal(maxed.chance, 0.95, "上限 95%，仍保留空钩可能");
  assert.equal(maxed.waitScale, ITEM_ODDS.attract.waitScale);
  assert.equal(maxed.fishCount, 14);
});

test("鱼种概率：按海域真实权重求和为 1，深海加成只在本海域内生效", () => {
  for (const level of [1, 12, 26, 45, 70, 92]) {
    const odds = speciesOdds(saveWith(), level, {});
    const def = levelDef(level);
    assert.equal(odds.sea, def.sea);
    assert.equal(odds.list.length, fishForSea(def.sea).length, "不跨海域串味");
    const sum = odds.list.reduce((acc, item) => acc + item.chance, 0);
    assert.ok(Math.abs(sum - 1) < 1e-9, `第 ${level} 关概率和应为 1，实际 ${sum}`);
    const tierSum = Object.values(odds.byTier).reduce((a, b) => a + b, 0);
    assert.ok(Math.abs(tierSum - 1) < 1e-9);
  }
  const base = speciesOdds(saveWith(), 1, {});
  const boosted = speciesOdds(saveWith({ rod: 10 }), 1, { liver: true });
  assert.ok(boosted.byTier.legend > base.byTier.legend && boosted.byTier.myth > base.byTier.myth, "装备 + 深海肝饵提高传说/神话出现率");
  assert.ok(boosted.byTier.small < base.byTier.small, "加权只改变相对占比");
  assert.equal(boosted.sea, "shallow");
  // 传说确实能抽出来，概率显示为 0 才是真的钓不到。
  assert.ok(boosted.list.some((item) => isHighWeight(item.fish.tier) && item.chance > 0));
});

test("假饵渔具下架后，老存档残留等级不再改变传说/神话权重", () => {
  const plain = saveWith();
  const legacy = saveWith({ lure: 10 });
  const plainEffects = speciesEffects(plain);
  const legacyEffects = speciesEffects(legacy);
  assert.equal(plainEffects.legendBonus, 0);
  assert.equal(plainEffects.mythBonus, 0);
  assert.deepEqual(legacyEffects, plainEffects, "gear.lure 不再参与鱼种抽取");

  const base = speciesOdds(plain, 1, {});
  const boosted = speciesOdds(legacy, 1, {});
  assert.deepEqual(boosted.byTier, base.byTier, "同一海域下老档假饵等级不改变任何稀有度占比");

  // 传说/神话加权现在只来自深海肝饵，仍然是真实生效的功能。
  const withLiver = speciesEffects(plain, { liver: true });
  assert.ok(withLiver.legendBonus > 0 && withLiver.mythBonus > 0, "肝饵继续提供传说/神话加权");
});

test("深海肝饵的稀有权重只进鱼种抽取，不重复计入收线手感", () => {
  const species = speciesEffects(saveWith({ rod: 2 }), { liver: true });
  const tug = tugEffects(saveWith({ rod: 2 }), { liver: true });
  assert.ok(species.rareBonus > 0.3);
  assert.equal(tug.rareBonus, species.rareBonus - ITEM_ODDS.liver.rareBonus, "收线不需要稀有加权");
  assert.ok(tug.catchBoost > 0, "肝饵仍带一点上鱼加成");
  const locked = tugEffects(saveWith({ rod: 2 }), { corn: true });
  assert.ok(locked.escapeResist > 0, "防滑是甜玉米粒的专属分工");
});

test("出水区：道具提高上鱼率、降低脱钩率，脱钩永不为负", () => {
  const plain = catchOdds(saveWith(), 70, {});
  const withItems = catchOdds(saveWith(), 70, { attract: true, corn: true });
  assert.ok(withItems.land > plain.land);
  assert.ok(withItems.unhook < plain.unhook);
  assert.ok(withItems.struggleUnhook < plain.struggleUnhook);
  const maxed = catchOdds(saveWith({ rod: 10, hook: 10, line: 10, lure: 10 }), 100, { attract: true, corn: true });
  assert.ok(maxed.unhook >= 0, "脱钩率不能为负");
  assert.ok(maxed.land > 1, "上鱼权重可以大于 1，但最终仍是概率判定");
});

test("概率页读数与运行时使用同一套公式", () => {
  const save = saveWith({ rod: 3, hook: 2, line: 1, lure: 2 });
  const summary = oddsSummary(save, 12);
  assert.equal(summary.seaName, "珊瑚花园");
  assert.equal(summary.bite, biteOdds(save, 12, {}).chance);
  const allItems = Object.fromEntries(ITEM_DEFS.map((def) => [def.id, true]));
  assert.equal(summary.biteWithItems, biteOdds(save, 12, allItems).chance);
  assert.equal(summary.fishCountWithItems, 9 + ITEM_DEFS.reduce((sum, def) => sum + ITEM_ODDS[def.id].fishAdd, 0));
  assert.ok(summary.tiers.myth > 0 && summary.tiersWithItems.myth > summary.tiers.myth);
  assert.equal(summary.catch.land, catchOdds(save, 12, {}).land);
});

test("神话名单覆盖各海域，且每条都能被图鉴概率表索引", () => {
  const myths = FISH.filter((f) => f.tier === "myth");
  assert.ok(myths.length >= 6);
  assert.deepEqual([...new Set(myths.map((f) => f.sea))].sort(), ["abyss", "blue", "coral", "deep", "glow", "shallow"]);
  for (const level of [1, 12, 26, 45, 70, 92]) {
    const seaMyths = fishForSea(levelDef(level).sea).filter((f) => f.tier === "myth");
    assert.ok(seaMyths.length >= 1, `第 ${level} 关所在海域应有神话可追`);
  }
  // pickIndex 对权重表始终返回合法下标，显示的概率不会指向不存在的生物。
  const weights = speciesOdds(saveWith(), 92, {}).list.map((item) => item.weight);
  const index = pickIndex(weights);
  assert.ok(index >= 0 && index < weights.length);
});

test("每种鱼饵都有明确配置，供商店卡片与自动生效链路使用", () => {
  for (const def of ITEM_DEFS) {
    const odds = ITEM_ODDS[def.id];
    assert.ok(odds && odds.duration > 0, `${def.name} 配了持续时间`);
    assert.ok(def.cost > 0 && def.desc && def.color && def.short, `${def.name} 的商店/图标信息齐全`);
  }
  assert.equal(ITEM_ODDS.attract.duration, 20);
  assert.equal(ITEM_DEFS.length, 6, "道具页有六种定位不同的鱼饵");
});

test("买断钩饵由低到高严格递进：越贵咬钩越快、鱼群越密、高级鱼权重越高", () => {
  const order = ["redworm", "shrimp", "corn", "liver", "minnow"];
  const keys = ["bite", "fishAdd", "rareBonus", "legendBonus", "mythBonus", "catchBoost", "escapeResist"];
  for (const key of keys) {
    for (let i = 1; i < order.length; i += 1) {
      const prev = ITEM_ODDS[order[i - 1]][key];
      const cur = ITEM_ODDS[order[i]][key];
      assert.ok(cur > prev, `${order[i]} 的 ${key} 高于 ${order[i - 1]}：${prev} → ${cur}`);
    }
    assert.ok(ITEM_ODDS[order[0]][key] >= 0, `${key} 不设负加成`);
  }
  for (let i = 1; i < order.length; i += 1) {
    assert.ok(ITEM_ODDS[order[i]].waitScale < ITEM_ODDS[order[i - 1]].waitScale,
      `${order[i]} 的咬钩等待比 ${order[i - 1]} 更短`);
  }
  // 真实生效链路：咬钩率、鱼群、稀有权重、上鱼速度都随价格单调抬升，覆盖全部关卡。
  const save = saveWith();
  for (let level = 1; level <= 100; level += 1) {
    const rows = order.map((id) => ({
      bite: biteOdds(save, level, { [id]: true }),
      species: speciesOdds(save, level, { [id]: true }).byTier,
      catch: catchOdds(save, level, { [id]: true }),
    }));
    for (let i = 1; i < rows.length; i += 1) {
      assert.ok(rows[i].bite.chance > rows[i - 1].bite.chance, `第 ${level} 关咬钩率随饵价递增`);
      assert.ok(rows[i].bite.fishCount > rows[i - 1].bite.fishCount, `第 ${level} 关鱼群随饵价递增`);
      for (const tier of ["rare", "legend", "myth"]) {
        assert.ok(rows[i].species[tier] >= rows[i - 1].species[tier] - 1e-9,
          `第 ${level} 关 ${tier} 概率随饵价不降`);
      }
      const high = (s) => s.rare + s.legend + s.myth;
      assert.ok(high(rows[i].species) >= high(rows[i - 1].species) - 1e-9,
        `第 ${level} 关高级鱼合计概率随饵价不降`);
      assert.ok(rows[i].catch.land > rows[i - 1].catch.land, `第 ${level} 关上鱼速度随饵价递增`);
    }
  }
});

test("精灵小鱼是顶级全能饵：稀有/传说/神话权重全面领先肝饵，咬钩也更快", () => {
  const minnow = speciesEffects(saveWith(), { minnow: true });
  const liver = speciesEffects(saveWith(), { liver: true });
  assert.ok(minnow.rareBonus > liver.rareBonus, "小鱼稀有加成高于肝饵");
  assert.ok(minnow.legendBonus > liver.legendBonus, "小鱼传说加成高于肝饵");
  assert.ok(minnow.mythBonus > liver.mythBonus, "小鱼神话加成高于肝饵");
  assert.ok(biteOdds(saveWith(), 1, { minnow: true }).chance
    > biteOdds(saveWith(), 1, { liver: true }).chance, "小鱼咬钩率高于肝饵，没有慢咬代价");
  const minnowOdds = speciesOdds(saveWith(), 1, { minnow: true });
  const liverOdds = speciesOdds(saveWith(), 1, { liver: true });
  assert.ok(minnowOdds.byTier.myth > liverOdds.byTier.myth, "海域里小鱼神话概率高于肝饵");
});

test("钩饵买断制高单价、诱鱼剂消耗品低价，均无秒数消耗文案", () => {
  for (const def of ITEM_DEFS) {
    if (!def.consumable) assert.ok(def.cost >= 200, `${def.name} 买断价格足够高`);
    assert.ok(!/\d+秒/.test(def.desc), `${def.name} 文案不再承诺秒数消耗`);
    assert.ok(ITEM_ODDS[def.id], `${def.name} 仍有真实生效的概率配置`);
  }
  const attract = ITEM_DEFS.find((d) => d.id === "attract");
  assert.equal(attract.consumable, true, "诱鱼剂标记为消耗品");
  assert.ok(attract.cost < 200, "诱鱼剂按个买，单价远低于买断钩饵");
});

test("五种买断钩饵价格按功效优先级递增，诱鱼剂是消耗品不参与排序", () => {
  // 意图上的强弱：基础快咬 < 聚群刷图鉴 < 上鱼防滑 < 专攻稀有 < 稀有神话专精。
  const order = ["redworm", "shrimp", "corn", "liver", "minnow"];
  assert.deepEqual(ITEM_DEFS.slice(0, 5).map((def) => def.id), order, "买断钩饵顺序与功效强弱同序");
  for (let i = 1; i < order.length; i += 1) {
    const prev = ITEM_DEFS.find((def) => def.id === order[i - 1]);
    const cur = ITEM_DEFS.find((def) => def.id === order[i]);
    assert.ok(cur.cost > prev.cost, `${cur.name} 比 ${prev.name} 更贵`);
  }
  const costOf = (id) => ITEM_DEFS.find((def) => def.id === id).cost;
  assert.equal(costOf("redworm"), 300);
  assert.equal(costOf("shrimp"), 500);
  assert.equal(costOf("corn"), 700);
  assert.equal(costOf("liver"), 900);
  assert.equal(costOf("minnow"), 1200, "精灵小鱼是最强的稀有神话专精饵，单价最高");
  assert.equal(costOf("attract"), 60, "诱鱼剂按个买，单价最低");
  // 诱鱼剂六边形综合收益仍是全场最高，只是改成按次购买而非买断。
  const strength = (id) => {
    const o = ITEM_ODDS[id];
    return o.bite + o.fishAdd * 0.05 + o.rareBonus + o.catchBoost + o.escapeResist;
  };
  assert.ok(strength("attract") > strength("redworm"), "诱鱼剂综合收益高于基础饵");
  assert.ok(strength("liver") > strength("shrimp"), "稀有专精收益高于聚群");
});

test("真实抽鱼函数里越贵的饵越容易出高级鱼，不只是概率页显示", () => {
  const order = ["redworm", "shrimp", "corn", "liver", "minnow"];
  const N = 50000;
  const rates = order.map((id) => {
    const bonus = speciesEffects(saveWith(), { [id]: true });
    let high = 0;
    for (let i = 0; i < N; i += 1) {
      if (["rare", "legend", "myth"].includes(pickFish(1, bonus).tier)) high += 1;
    }
    return high / N;
  });
  for (let i = 1; i < rates.length; i += 1) {
    assert.ok(rates[i] > rates[i - 1],
      `${order[i]} 实际高级鱼抽中率高于 ${order[i - 1]}：${(rates[i - 1] * 100).toFixed(2)}% → ${(rates[i] * 100).toFixed(2)}%`);
  }
});

test("商店写的鱼群加成在水下停钩区同样兑现，不再被写死的 4/6 卡掉", () => {
  const g = Object.create(FishingGame.prototype);
  // 无饵基线：买断钩饵走装备，默认红虫会永久生效，这里显式清空再逐个测。
  g.save = { ...saveWith(), equippedBait: null };
  g.levelDef = levelDef(1);
  g.view = "under";
  g.phase = "waiting";
  g.activeFishLayer = 1;
  g.itemT = {};
  const capacity = fishForSea(g.levelDef.sea).filter(isCommunityFish)
    .reduce((sum, def) => sum + speciesLimit(def), 0);
  const plain = g.communityTarget();
  for (const id of ["attract", "redworm", "shrimp"]) {
    if (id === "attract") {
      g.itemT = { attract: ITEM_ODDS.attract.duration }; // 消耗品仍走倒计时
    } else {
      g.save.equippedBait = id; // 买断钩饵按装备永久生效
      g.save.items[id] = 1;
    }
    assert.equal(g.communityTarget() - plain, Math.min(ITEM_ODDS[id].fishAdd, capacity - plain),
      `${ITEM_DEFS.find((def) => def.id === id).name} 的鱼群加成真的多出鱼`);
    g.itemT = {};
    g.save.equippedBait = null;
  }
});

test("断竿断线只威胁大体型或高稀有生物，且升级装备能降低风险", () => {
  const byId = (id) => FISH.find((f) => f.id === id);
  const small = snapOdds(byId("blue"), saveWith());
  const rareBig = snapOdds(byId("shark"), saveWith());
  const mythHuge = snapOdds(byId("kraken"), saveWith());
  assert.equal(small.chance, 0, "普通小鱼不会拉断装备");
  assert.ok(rareBig.chance > 0 && mythHuge.chance > rareBig.chance, "体型/稀有度越高越容易断");
  assert.ok(mythHuge.chance <= 0.12, "断装备不该变成常态");
  const geared = snapOdds(byId("kraken"), saveWith({ rod: 10, line: 10 }));
  assert.ok(geared.chance < mythHuge.chance, "满级装备应显著降低风险");
  // 谁弱先断谁：鱼竿满级而鱼线没升，威胁会落到鱼线上。
  const weakLine = snapOdds(byId("shark"), saveWith({ rod: 10, line: 0 }));
  const weakRod = snapOdds(byId("shark"), saveWith({ rod: 0, line: 10 }));
  assert.equal(weakLine.part, "line");
  assert.equal(weakRod.part, "rod");
  for (const id of ["rod", "line"]) {
    const def = GEAR_DEFS.find((gear) => gear.id === id);
    assert.match(def.effect(3), /断/);
  }
});

test("神话生物概率上调：各海域空钩都在 1% 以上、顶级饵 2.5% 以上，仍比传说稀有", () => {
  const save = saveWith();
  let minPlain = 1;
  let minTop = 1;
  for (let level = 1; level <= 100; level += 1) {
    const def = levelDef(level);
    const plain = speciesOdds(save, level, {}).byTier.myth;
    const top = speciesOdds(save, level, { minnow: true }).byTier.myth;
    assert.ok(plain >= 0.01, `第 ${level} 关(${def.seaName})空钩神话概率应≥1%，实际 ${(plain * 100).toFixed(2)}%`);
    assert.ok(top >= 0.025, `第 ${level} 关顶级饵神话概率应≥2.5%，实际 ${(top * 100).toFixed(2)}%`);
    minPlain = Math.min(minPlain, plain);
    minTop = Math.min(minTop, top);
  }
  // 单条神话仍比同海域传说更稀有、奖励更高（与 rules.test 同一梯度）。
  const myths = FISH.filter((f) => f.tier === "myth");
  const legends = FISH.filter((f) => f.tier === "legend");
  for (const f of myths) {
    const seaLegend = legends.find((x) => x.sea === f.sea);
    if (seaLegend) assert.ok(f.weight < seaLegend.weight, `${f.id} 单条权重仍低于同海域传说`);
  }
});
