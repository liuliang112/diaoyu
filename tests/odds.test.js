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
  const boosted = speciesOdds(saveWith({ rod: 10, lure: 10 }), 1, { liver: true });
  assert.ok(boosted.byTier.legend > base.byTier.legend && boosted.byTier.myth > base.byTier.myth, "装备 + 深海肝饵提高传说/神话出现率");
  assert.ok(boosted.byTier.small < base.byTier.small, "加权只改变相对占比");
  assert.equal(boosted.sea, "shallow");
  // 传说确实能抽出来，概率显示为 0 才是真的钓不到。
  assert.ok(boosted.list.some((item) => isHighWeight(item.fish.tier) && item.chance > 0));
});

test("假饵满级对传说/神话单独加权，稀有以上文案不再名不副实", () => {
  const mid = saveWith({ lure: 2 });
  const max = saveWith({ lure: 10 });
  const midEffects = speciesEffects(mid);
  const maxEffects = speciesEffects(max);
  assert.equal(midEffects.legendBonus, 0);
  assert.equal(midEffects.mythBonus, 0);
  assert.ok(maxEffects.legendBonus > 0 && maxEffects.mythBonus > 0);

  const base = speciesOdds(mid, 1, {});
  const boosted = speciesOdds(max, 1, {});
  assert.ok(boosted.byTier.rare > base.byTier.rare, "稀有基础权重也随假饵提升");
  assert.ok(boosted.byTier.legend > base.byTier.legend, "传说满级额外受用");
  assert.ok(boosted.byTier.myth > base.byTier.myth, "神话满级额外受用");
  const rareGain = boosted.byTier.rare / base.byTier.rare;
  const mythGain = boosted.byTier.myth / base.byTier.myth;
  assert.ok(mythGain > rareGain, "神话的满级增幅高于普通稀有，升级收益明确");
});

test("深海肝饵的稀有权重只进鱼种抽取，不重复计入收线手感", () => {
  const species = speciesEffects(saveWith({ rod: 2, lure: 1 }), { liver: true });
  const tug = tugEffects(saveWith({ rod: 2, lure: 1 }), { liver: true });
  assert.ok(species.rareBonus > 0.3);
  assert.equal(tug.rareBonus, species.rareBonus - ITEM_ODDS.liver.rareBonus, "收线不需要稀有加权");
  assert.ok(tug.catchBoost > 0, "肝饵仍带一点上鱼加成");
  const locked = tugEffects(saveWith({ rod: 2, lure: 1 }), { lockbait: true });
  assert.ok(locked.escapeResist > 0, "防滑是锁钩饵的专属分工");
});

test("出水区：道具提高上鱼率、降低脱钩率，脱钩永不为负", () => {
  const plain = catchOdds(saveWith(), 70, {});
  const withItems = catchOdds(saveWith(), 70, { attract: true, lockbait: true });
  assert.ok(withItems.land > plain.land);
  assert.ok(withItems.unhook < plain.unhook);
  assert.ok(withItems.struggleUnhook < plain.struggleUnhook);
  const maxed = catchOdds(saveWith({ rod: 10, hook: 10, line: 10, lure: 10 }), 100, { attract: true, lockbait: true });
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
  assert.equal(ITEM_DEFS.length, 5, "道具页有五种定位不同的鱼饵");
});

test("五种鱼饵各管一段：红虫快咬、磷虾聚群、肝饵搏稀有、锁钩防滑", () => {
  const redworm = biteOdds(saveWith(), 1, { redworm: true });
  const shrimp = biteOdds(saveWith(), 1, { shrimp: true });
  const plain = biteOdds(saveWith(), 1, {});
  assert.ok(redworm.chance > plain.chance && redworm.waitScale < 1, "红虫主打咬钩提速");
  assert.equal(shrimp.fishCount, 15, "磷虾把鱼群从 9 条增到 15 条");

  const shrimpSpecies = speciesEffects(saveWith(), { shrimp: true });
  assert.ok(shrimpSpecies.smallBonus > 0 && shrimpSpecies.midBonus > 0, "磷虾提升小鱼/中型权重");
  const liverSpecies = speciesEffects(saveWith(), { liver: true });
  assert.ok(liverSpecies.rareBonus > shrimpSpecies.rareBonus, "肝饵专攻稀有");
  assert.ok(biteOdds(saveWith(), 1, { liver: true }).chance < plain.chance, "肝饵用慢咬换稀有");

  const locked = tugEffects(saveWith(), { lockbait: true });
  assert.equal(locked.escapeResist, ITEM_ODDS.lockbait.escapeResist, "锁钩饵只管防滑");
  assert.ok(locked.catchBoost > tugEffects(saveWith(), {}).catchBoost);
});

test("商店鱼饵价格是买断制高单价，文案不再写每秒消耗", () => {
  for (const def of ITEM_DEFS) {
    assert.ok(def.cost >= 200, `${def.name} 买断价格足够高`);
    assert.ok(!/\d+秒/.test(def.desc), `${def.name} 文案不再承诺秒数消耗`);
    assert.ok(ITEM_ODDS[def.id], `${def.name} 仍有真实生效的概率配置`);
  }
});

test("磷虾的小鱼加成真的进抽鱼函数，不是只在概率页显示", () => {
  assert.ok(fishForSea(levelDef(1).sea).some((f) => f.tier === "small"), "测试海域有小鱼");
  let plainSmall = 0;
  let withShrimp = 0;
  // 浅滩池本就以小鱼为主，+30% 权重的绝对提升有限；6000 次抽样噪声会盖过 2% 阈值，
  // 放大到 5 万次让这次"加成真的进抽鱼函数"的统计校验稳定，不再随机飘红。
  for (let i = 0; i < 50000; i += 1) {
    if (pickFish(1).tier === "small") plainSmall += 1;
    if (pickFish(1, { smallBonus: ITEM_ODDS.shrimp.smallBonus }).tier === "small") withShrimp += 1;
  }
  assert.ok(withShrimp > plainSmall * 1.02,
    `小鱼实际抽中率随磷虾提升（${plainSmall} → ${withShrimp}）`);
});

test("商店写的鱼群加成在水下停钩区同样兑现，不再被写死的 4/6 卡掉", () => {
  const g = Object.create(FishingGame.prototype);
  g.save = saveWith();
  g.levelDef = levelDef(1);
  g.view = "under";
  g.phase = "waiting";
  g.activeFishLayer = 1;
  g.itemT = {};
  const capacity = fishForSea(g.levelDef.sea).filter(isCommunityFish)
    .reduce((sum, def) => sum + speciesLimit(def), 0);
  const plain = g.communityTarget();
  for (const id of ["attract", "redworm", "shrimp"]) {
    g.itemT = { [id]: ITEM_ODDS[id].duration };
    assert.equal(g.communityTarget() - plain, Math.min(ITEM_ODDS[id].fishAdd, capacity - plain),
      `${ITEM_DEFS.find((def) => def.id === id).name} 的鱼群加成真的多出鱼`);
    g.itemT = {};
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
