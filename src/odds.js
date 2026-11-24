/**
 * 钓鱼概率的单一数值出口。
 *
 * 设计原则：
 * 1. 咬钩、鱼种、收线是三段独立判定，装备与道具各管自己那一段，不互相串味；
 * 2. 概率只做「加权」和「小幅增益」，永不保底必咬、必上鱼；
 * 3. 声呐标记大鱼并提高稀有权重；诱鱼剂通过晶莹诱鱼粉吸引稀有及以上的鱼，并加快咬钩、增加鱼量；
 * 4. 所有数字都能在商店「概率」页看到，避免玩家靠猜。
 */
import { BODY_SIZES, TIER_RANK, effectiveWeight, fishForSea, levelDef } from "./config.js";
import { GEAR_MAX_LEVEL, gearEffects } from "./progression.js";
import { tugProfile } from "./tug.js";

const clamp = (value, min, max) => Math.max(min, Math.min(max, value));

/** 道具在这三段判定里的明确作用。 */
export const ITEM_ODDS = {
  attract: {
    duration: 20,       // 释放后持续 20 秒
    bite: 0.3,          // 咬钩率 +30%
    waitScale: 0.55,    // 咬钩等待时间 ×0.55
    fishAdd: 5,         // 鱼群从 9 条增到 14 条
    rareBonus: 0.26,    // 晶莹诱鱼粉吸引稀有及以上的鱼，权重 +26%
    catchBoost: 0.3,    // 出水区上鱼率权重 +30%
    escapeResist: 0.22, // 出水区脱钩率 -22%
  },
  sonar: {
    duration: 12,       // 释放后持续 12 秒
    rareBonus: 0.24,    // 声呐精准标记，大鱼/神话/传说鱼权重 +24%
    catchBoost: 0.22,
    escapeResist: 0.18,
  },
};

/** 当前生效的道具（局内由倒计时决定；商店预览时可手动传入）。 */
export function activeItems({ attractT = 0, sonarT = 0 } = {}) {
  return { attract: attractT > 0, sonar: sonarT > 0 };
}

/** 鱼种抽取用的加成：装备 + 诱鱼剂 + 声呐的稀有加权（稀有及以上的鱼都受用）。 */
export function speciesEffects(save, items = {}) {
  const base = gearEffects(save);
  const rareBonus = base.rareBonus
    + (items.attract ? ITEM_ODDS.attract.rareBonus : 0)
    + (items.sonar ? ITEM_ODDS.sonar.rareBonus : 0);
  // 归一到 4 位，避免叠加道具后浮点尾差（如 0.28 → 0.2800000000000001）。
  return { ...base, rareBonus: Math.round(rareBonus * 10000) / 10000 };
}

/** 收线判定用的加成：装备 + 两个道具的上鱼/防滑。 */
export function tugEffects(save, items = {}) {
  const base = gearEffects(save);
  return {
    ...base,
    catchBoost: base.catchBoost
      + (items.attract ? ITEM_ODDS.attract.catchBoost : 0)
      + (items.sonar ? ITEM_ODDS.sonar.catchBoost : 0),
    escapeResist: base.escapeResist
      + (items.attract ? ITEM_ODDS.attract.escapeResist : 0)
      + (items.sonar ? ITEM_ODDS.sonar.escapeResist : 0),
  };
}

/**
 * 收线时装备被拉断的概率：只在「大型/超大型」或「稀有及以上」生物上启用。
 * 体型决定竿身负担，稀有度决定线的拉力负担；对应装备等级越高，风险越低。
 * 这是每次挣扎开始时的独立判定，不参与出水区的上鱼/脱钩竞争。
 */
export function snapOdds(fish, save = {}) {
  const tierRank = TIER_RANK[fish?.tier] ?? 0;
  const sizeKeys = Object.keys(BODY_SIZES);
  const bodyIndex = Math.max(0, sizeKeys.indexOf(fish?.bodySize));
  const bodyLoad = bodyIndex / Math.max(1, sizeKeys.length - 1);
  const rareLoad = tierRank / 4;
  const rodLevel = clamp(Math.floor(Number(save?.gear?.rod) || 0), 0, GEAR_MAX_LEVEL);
  const lineLevel = clamp(Math.floor(Number(save?.gear?.line) || 0), 0, GEAR_MAX_LEVEL);
  const isThreat = tierRank >= 2 || bodyIndex >= 4;
  if (!isThreat) {
    return { chance: 0, part: "line", partName: "鱼线", rodLevel, lineLevel };
  }
  // 谁更吃力就断谁：体型压制鱼竿，稀有度/爆发力压制鱼线；等级差也会改变判断。
  const rodScore = 1 + bodyLoad * 2.2 - rodLevel * 0.25;
  const lineScore = 1 + rareLoad * 1.8 - lineLevel * 0.25;
  const part = rodScore >= lineScore ? "rod" : "line";
  const guard = part === "rod"
    ? rodLevel * 0.012 + lineLevel * 0.004
    : lineLevel * 0.012 + rodLevel * 0.004;
  const chance = clamp(rareLoad * 0.035 + bodyLoad * 0.055 - guard, 0, 0.12);
  return {
    chance: Math.round(chance * 10000) / 10000,
    part,
    partName: part === "rod" ? "鱼竿" : "鱼线",
    rodLevel,
    lineLevel,
  };
}

/** 咬钩率：海域基础 + 鱼竿 + 诱鱼剂，上限 95%，仍会空钩。 */
export function biteOdds(save, levelId, items = {}) {
  const def = levelDef(levelId);
  const base = def.biteChance;
  const gear = gearEffects(save).biteBonus;
  const item = items.attract ? ITEM_ODDS.attract.bite : 0;
  return {
    base,
    gear,
    item,
    chance: clamp(base + gear + item, 0, 0.95),
    waitScale: items.attract ? ITEM_ODDS.attract.waitScale : 1,
    fishCount: 9 + (items.attract ? ITEM_ODDS.attract.fishAdd : 0),
  };
}

/**
 * 当前海域每种生物的实际抽中概率（已含关卡推进、装备与声呐加权）。
 * 和 config.pickFish 用同一套权重公式，保证显示出来的数字就是真实概率。
 */
export function speciesOdds(save, levelId, items = {}) {
  const def = levelDef(levelId);
  const effects = speciesEffects(save, items);
  const list = fishForSea(def.sea).map((fish) => {
    let weight = effectiveWeight(fish, def.progress);
    if (fish.tier === "rare") weight *= 1 + effects.rareBonus;
    else if (fish.tier === "legend") weight *= 1 + effects.rareBonus + (effects.legendBonus || 0);
    else if (fish.tier === "myth") weight *= 1 + effects.rareBonus + (effects.mythBonus || 0);
    else if (fish.tier === "mid") weight *= 1 + effects.midBonus;
    return { fish, weight };
  });
  const total = list.reduce((sum, item) => sum + item.weight, 0) || 1;
  const byTier = { small: 0, mid: 0, rare: 0, legend: 0, myth: 0 };
  for (const item of list) {
    item.chance = item.weight / total;
    byTier[item.fish.tier] += item.chance;
  }
  return { sea: def.sea, seaName: def.seaName, progress: def.progress, list, byTier, total };
}

/**
 * 出水区的每秒风险。land 越高越容易上鱼，unhook 越高越容易脱钩；
 * 挣扎时脱钩概率再乘以 struggleUnhook。
 */
export function catchOdds(save, levelId, items = {}) {
  const effects = tugEffects(save, items);
  const profile = tugProfile({ tierName: "小鱼" }, levelId, effects);
  return {
    land: profile.land,
    unhook: profile.unhook,
    struggleUnhook: profile.unhook * profile.struggleUnhook,
    catchBoost: effects.catchBoost,
    escapeResist: effects.escapeResist,
  };
}

/** 商店「概率」页用的一组可读数据：基础值与带道具值并列。 */
export function oddsSummary(save, levelId) {
  const plainItems = {};
  const allItems = { attract: true, sonar: true };
  const bite = biteOdds(save, levelId, plainItems);
  const biteWithItems = biteOdds(save, levelId, allItems);
  const species = speciesOdds(save, levelId, plainItems);
  const speciesWithItems = speciesOdds(save, levelId, allItems);
  const catchPlain = catchOdds(save, levelId, plainItems);
  const catchWithItems = catchOdds(save, levelId, allItems);
  return {
    seaName: species.seaName,
    bite: bite.chance,
    biteWithItems: biteWithItems.chance,
    waitScale: biteWithItems.waitScale,
    fishCount: bite.fishCount,
    fishCountWithItems: biteWithItems.fishCount,
    tiers: species.byTier,
    tiersWithItems: speciesWithItems.byTier,
    catch: catchPlain,
    catchWithItems,
  };
}
