import assert from "node:assert/strict";
import test from "node:test";
import {
  ACHIEVEMENT_DEFS,
  DAILY_DEFS,
  DEX_FRAMES,
  GEAR_DEFS,
  buyDecor,
  buyFrame,
  buyGear,
  buyItem,
  buySkin,
  buyTankBg,
  claimReward,
  claimable,
  emptyProgress,
  equippedSkin,
  gearCost,
  gearEffects,
  mergeProgress,
  recordCatch,
  recordClear,
  rollDaily,
  taskValue,
  unlockedFish,
  useItem,
} from "../src/progression.js";
import { FISH, pickFish } from "../src/config.js";

function fresh(coins = 1000) {
  const save = { coins, selected: 1, caught: {}, cleared: {}, ...emptyProgress() };
  return save;
}

test("新存档带齐装备、道具、皮肤、鱼缸和任务字段", () => {
  const save = fresh();
  assert.equal(save.gear.rod, 0);
  assert.deepEqual(save.items, { attract: 0, sonar: 0 });
  assert.equal(save.skins.equipped.rod, "classic");
  assert.deepEqual(save.tank.bgs, ["sand"]);
  assert.equal(save.dexFrame, "classic");
  for (const def of GEAR_DEFS) assert.equal(gearCost(def.id, 0), 40);
});

test("旧存档缺字段时能迁移，脏数据被夹紧", () => {
  const save = mergeProgress({ coins: 12, caught: { blue: 2 }, cleared: {} }, {
    gear: { rod: 99, hook: -3 },
    items: { attract: 5 },
    skins: { owned: { rod: ["gold", "hack"] }, equipped: { rod: "hack" } },
    tank: { decor: ["coral", "fake"], bg: "nope" },
  });
  assert.equal(save.coins, 12, "金币不受迁移影响");
  assert.equal(save.gear.rod, 10);
  assert.equal(save.gear.hook, 0);
  assert.equal(save.items.attract, 5);
  assert.deepEqual(save.skins.owned.rod, ["classic", "gold"], "非法皮肤被过滤");
  assert.equal(save.skins.equipped.rod, "classic", "未拥有的皮肤不会生效");
  assert.deepEqual(save.tank.decor, ["coral"]);
  assert.equal(save.tank.bg, "sand");
});

test("装备升级扣金币、满级封顶，效果随等级增强", () => {
  const save = fresh(20000);
  const before = save.coins;
  const costs = [40, 90, 180, 340, 600, 900, 1300, 1800, 2500, 3400];
  for (const cost of costs) assert.equal(buyGear(save, "rod").ok, true, `第 ${cost} 金币这级应能升级`);
  assert.equal(save.gear.rod, 10);
  assert.equal(buyGear(save, "rod").ok, false, "满级不能再买");
  assert.equal(save.coins, before - costs.reduce((sum, cost) => sum + cost, 0));

  const base = gearEffects(fresh());
  const oldMax = gearEffects({ gear: { rod: 5, hook: 5, line: 5, lure: 5 } });
  const maxed = gearEffects({ gear: { rod: 10, hook: 10, line: 10, lure: 10 } });
  assert.equal(base.rareBonus, 0);
  assert.equal(base.legendBonus, 0);
  assert.equal(base.mythBonus, 0);
  assert.equal(Math.round(oldMax.rareBonus * 100), 90, "旧存档的 5 级收益不缩水");
  assert.equal(oldMax.legendBonus, 0.09);
  assert.equal(oldMax.mythBonus, 0.1);
  assert.ok(maxed.rareBonus > oldMax.rareBonus, "6~10 级继续小幅成长");
  assert.equal(Math.round(maxed.legendBonus * 1000) / 1000, 0.15, "假饵 10 级追传说 +15%");
  assert.equal(Math.round(maxed.mythBonus * 1000) / 10, 17.5, "假饵 10 级追神话 +17.5%");
  assert.ok(maxed.biteBonus > 0 && maxed.dipFactor < 1 && maxed.rateFactor > 1);

  const poor = { ...fresh(0), gear: { rod: 0 } };
  assert.equal(buyGear(poor, "rod").ok, false, "金币不够不能升级");
});

test("假饵高等级才追加传说/神话权重，文案也如实展示", () => {
  const at = (lure) => gearEffects({ gear: { lure } });
  assert.equal(at(2).legendBonus, 0, "2 级还不追传说");
  assert.equal(at(2).mythBonus, 0, "2 级还不追神话");
  assert.ok(at(3).legendBonus > 0 && at(3).mythBonus === 0, "3 级开始追传说");
  assert.ok(at(4).mythBonus > 0, "4 级开始追神话");
  assert.ok(at(5).mythBonus > at(4).mythBonus);
  assert.ok(at(10).mythBonus > at(5).mythBonus, "6~10 级继续强化神话");

  const lureDef = GEAR_DEFS.find((def) => def.id === "lure");
  const rodDef = GEAR_DEFS.find((def) => def.id === "rod");
  const oldText = lureDef.effect(5);
  const maxText = lureDef.effect(10);
  assert.ok(oldText.includes("稀有以上 +60%") && oldText.includes("传说 +9%") && oldText.includes("神话 +10%"),
    "旧存档的 5 级文案与收益保持一致");
  assert.ok(maxText.includes("稀有以上 +72%") && maxText.includes("传说 +15%") && maxText.includes("神话 +18%"),
    "10 级文案明确列出分档收益");
  for (const text of [oldText, maxText]) {
    const order = ["中型", "稀有以上", "传说", "神话"].map((key) => text.indexOf(key));
    assert.ok(order.every((index) => index >= 0), "四档文案齐全");
    assert.deepEqual(order, [...order].sort((a, b) => a - b), "稀有度按中型→稀有以上→传说→神话从小到大排列");
  }
  assert.ok(rodDef.effect(10).includes("稀有以上 +36%"), "鱼竿 10 级也说明覆盖稀有以上");
});

test("装备只改变本海域内稀有鱼权重，不会串味", () => {
  const plain = fresh(0);
  const stacked = fresh(0);
  stacked.gear = { rod: 10, hook: 0, line: 0, lure: 10 };
  for (const level of [1, 30, 95]) {
    const sea = pickFish(level).sea;
    for (let i = 0; i < 30; i += 1) {
      assert.equal(pickFish(level, gearEffects(plain)).sea, sea);
      assert.equal(pickFish(level, gearEffects(stacked)).sea, sea);
    }
  }
  void FISH;
});

test("道具购买扣金币，使用扣数量", () => {
  const save = fresh(200);
  assert.equal(buyItem(save, "attract").ok, true);
  assert.equal(save.items.attract, 1);
  assert.equal(save.coins, 170);
  assert.equal(useItem(save, "attract").ok, true);
  assert.equal(save.items.attract, 0);
  assert.equal(useItem(save, "attract").ok, false);
  assert.equal(buyItem(save, "unknown").ok, false);
});

test("皮肤购买即装备，重复点击只是切换，未拥有不能装备", () => {
  const save = fresh(1000);
  const bought = buySkin(save, "line", "sky");
  assert.equal(bought.ok, true);
  assert.equal(save.skins.equipped.line, "sky");
  assert.equal(save.coins, 900);
  assert.equal(buySkin(save, "line", "sky").ok, true, "已拥有则切换，不重复扣钱");
  assert.equal(save.coins, 900);
  assert.equal(buySkin(save, "line", "gold").ok, true);
  assert.equal(buySkin(save, "line", "classic").ok, true);
  assert.equal(equippedSkin(save, "line").id, "classic");
  assert.equal(buySkin(save, "rod", "not-exist").ok, false);
});

test("鱼饵外观可购买切换，并自动兼容老存档", () => {
  const save = fresh(1000);
  assert.equal(equippedSkin(save, "bait").id, "classic", "新存档默认红虫");
  assert.equal(buySkin(save, "bait", "gold").ok, true);
  assert.equal(save.skins.equipped.bait, "gold");
  assert.equal(save.coins, 780);
  assert.equal(buySkin(save, "bait", "classic").ok, true, "已拥有外观免费切换");
  assert.equal(save.coins, 780);
  const migrated = mergeProgress(fresh(0), { skins: { equipped: { bait: "star" } } });
  assert.equal(migrated.skins.equipped.bait, "classic", "未拥有的鱼饵外观不会生效");
});

test("鱼缸摆件、背景和图鉴边框都能购买切换", () => {
  const save = fresh(1000);
  assert.equal(buyDecor(save, "coral").ok, true);
  assert.equal(buyDecor(save, "coral").ok, false, "同一摆件不能重复买");
  assert.equal(buyTankBg(save, "deep").ok, true);
  assert.equal(save.tank.bg, "deep");
  assert.equal(buyTankBg(save, "deep").ok, true, "已拥有背景免费切换");
  assert.equal(buyFrame(save, "jade").ok, true);
  assert.equal(save.dexFrame, "jade");
  assert.equal(buyFrame(save, "jade").ok, false);
  assert.equal(DEX_FRAMES.some((f) => f.id === save.dexFrame), true);
});

test("每日任务跨天重置，成就只领一次", () => {
  const save = fresh();
  save.tasks.date = "2000-01-01";
  save.tasks.daily.catch3 = 3;
  save.tasks.claimed.catch3 = true;
  assert.equal(rollDaily(save), true);
  assert.deepEqual(save.tasks.daily, {});
  assert.deepEqual(save.tasks.claimed, {});

  recordCatch(save, FISH[0], true, 5);
  assert.equal(taskValue(save, DAILY_DEFS[0], FISH), 1);
  for (let i = 0; i < 2; i += 1) recordCatch(save, FISH[0], false, 5);
  assert.equal(taskValue(save, DAILY_DEFS[0], FISH), 3);
  assert.equal(claimable(save, FISH).some((r) => r.key === "catch3"), true);

  const coins = save.coins;
  assert.equal(claimReward(save, "catch3", FISH).ok, true);
  assert.equal(save.coins, coins + 30);
  assert.equal(claimReward(save, "catch3", FISH).ok, false, "不能重复领");
});

test("钓获与通关会推进成就，解锁数按图鉴统计", () => {
  const save = fresh();
  for (let i = 0; i < 20; i += 1) recordCatch(save, FISH[i % FISH.length], i === 0, 10);
  recordClear(save, 45);
  assert.equal(save.stats.totalCaught, 20);
  assert.equal(save.stats.totalEarned, 200);
  assert.equal(save.stats.maxLevel, 45);
  const keys = claimable(save, FISH).map((r) => r.key);
  assert.ok(keys.includes("catch20"));
  assert.ok(keys.includes("deepsea"));
  assert.ok(!keys.includes("dex10"), "只钓了一条新鱼，不该解锁 10 种成就");

  for (const fish of FISH.slice(0, 10)) save.caught[fish.id] = 1;
  assert.equal(claimable(save, FISH).some((r) => r.key === "dex10"), true);
  assert.equal(unlockedFish(save, FISH).length, 10);
  assert.equal(ACHIEVEMENT_DEFS.length, 4);
});
