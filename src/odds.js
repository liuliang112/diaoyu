/**
 * 钓鱼概率的单一数值出口。
 *
 * 设计原则：
 * 1. 咬钩、鱼种、收线是三段独立判定，装备与道具各管自己那一段，不互相串味；
 * 2. 概率只做「加权」和「小幅增益」，永不保底必咬、必上鱼；
 * 3. 五种买断钩饵由低到高严格递进：越贵咬钩越快、鱼群越密、稀有/传说/神话权重越高、上鱼越稳；
 *    诱鱼剂是限时消耗品，可叠加当前钩饵做短时爆发；
 * 4. 所有数字都能在商店「概率」页看到，避免玩家靠猜。
 */
import { BODY_SIZES, TIER_RANK, effectiveWeight, fishForSea, levelDef } from "./config.js";
import { GEAR_MAX_LEVEL, gearEffects, ITEM_DEFS } from "./progression.js";
import { tugProfile } from "./tug.js";

const clamp = (value, min, max) => Math.max(min, Math.min(max, value));
const round4 = (value) => Math.round(value * 10000) / 10000;

/** 每种鱼饵都填满同一组字段，汇总时无需写 if 链，新增鱼饵也不用改判定函数。 */
const bait = (overrides) => ({
  duration: 20,
  bite: 0,          // 咬钩率加成（可为负，肝饵用"慢咬"换稀有）
  waitScale: 1,     // 咬钩等待倍率，多个同生效时取最小值
  fishAdd: 0,       // 鱼群数量加成
  rareBonus: 0,
  legendBonus: 0,
  mythBonus: 0,
  smallBonus: 0,
  midBonus: 0,
  catchBoost: 0,
  escapeResist: 0,
  ...overrides,
});

/**
 * 鱼饵在三段判定里的真实作用。买断钩饵按价格从低到高，咬钩/等待/鱼群/
 * 稀有权重/上鱼防滑逐档严格递增，不存在"变慢换稀有"或"只加某一项"的取舍；
 * 诱鱼剂是局内限时消耗品，可与当前装备的钩饵叠加。
 */
export const ITEM_ODDS = {
  attract: bait({
    duration: 20, bite: 0.3, waitScale: 0.55, fishAdd: 5,
    rareBonus: 0.26, catchBoost: 0.3, escapeResist: 0.22,
  }),
  // 300 · 入门：小幅提速，开始带一点稀有倾向。
  redworm: bait({
    duration: 18, bite: 0.1, waitScale: 0.84, fishAdd: 1,
    rareBonus: 0.05, legendBonus: 0.01, mythBonus: 0.01,
    catchBoost: 0.06, escapeResist: 0.05,
  }),
  // 500 · 进阶：鱼群更密、咬钩更稳，稀有与高级鱼同步抬升。
  shrimp: bait({
    duration: 20, bite: 0.14, waitScale: 0.78, fishAdd: 4,
    rareBonus: 0.14, legendBonus: 0.05, mythBonus: 0.04,
    catchBoost: 0.12, escapeResist: 0.1,
  }),
  // 700 · 中坚：挂钩更牢，稀有/传说权重明显拉开。
  corn: bait({
    duration: 20, bite: 0.18, waitScale: 0.72, fishAdd: 5,
    rareBonus: 0.24, legendBonus: 0.1, mythBonus: 0.08,
    catchBoost: 0.24, escapeResist: 0.22,
  }),
  // 900 · 高阶：咬钩更快，稀有以上大幅加权。
  liver: bait({
    duration: 18, bite: 0.22, waitScale: 0.66, fishAdd: 6,
    rareBonus: 0.4, legendBonus: 0.18, mythBonus: 0.16,
    catchBoost: 0.3, escapeResist: 0.28,
  }),
  // 1200 · 顶级：全维度最强，传说与神话权重全面领先。
  minnow: bait({
    duration: 20, bite: 0.26, waitScale: 0.6, fishAdd: 7,
    rareBonus: 0.62, legendBonus: 0.34, mythBonus: 0.42,
    catchBoost: 0.38, escapeResist: 0.34,
  }),
};

/**
 * 当前生效的鱼饵。
 * - 买断钩饵：设为使用中即永久生效，视觉与数值都不再受局内倒计时影响。
 * - 诱鱼剂是消耗品：撒一次限时生效，仍由 itemT 倒计时控制。
 * 商店概率页可直接传 id→true 预览；`${id}T` 计时字段保留兼容老调用。
 */
export function activeItems(state = {}) {
  const timers = state?.itemT || {};
  const out = {};
  for (const def of ITEM_DEFS) {
    if (def.consumable) {
      const left = timers[def.id] ?? state?.[`${def.id}T`] ?? 0;
      if (left > 0) out[def.id] = true;
      continue;
    }
    const save = state?.save || {};
    const equipped = save.equippedBait === def.id && (save.items?.[def.id] ?? 0) > 0;
    const left = timers[def.id] ?? state?.[`${def.id}T`] ?? 0;
    if (equipped || state?.[def.id] === true || left > 0) out[def.id] = true;
  }
  return out;
}

/** 汇总所有生效鱼饵在某一项上的加成，未填字段按 0 处理。 */
const itemEffectSum = (items, key) => ITEM_DEFS.reduce(
  (sum, def) => sum + (items[def.id] ? Number(ITEM_ODDS[def.id]?.[key]) || 0 : 0), 0);

/** 鱼种抽取用的加成：装备 + 所有生效鱼饵的稀有权重。 */
export function speciesEffects(save, items = {}) {
  const base = gearEffects(save);
  // 归一到 4 位，避免叠加鱼饵后浮点尾差（如 0.28 → 0.2800000000000001）。
  return {
    ...base,
    rareBonus: round4(base.rareBonus + itemEffectSum(items, "rareBonus")),
    legendBonus: round4((base.legendBonus || 0) + itemEffectSum(items, "legendBonus")),
    mythBonus: round4((base.mythBonus || 0) + itemEffectSum(items, "mythBonus")),
    smallBonus: round4(itemEffectSum(items, "smallBonus")),
    midBonus: round4(base.midBonus + itemEffectSum(items, "midBonus")),
  };
}

/** 收线判定用的加成：装备 + 所有生效鱼饵的上鱼/防滑。 */
export function tugEffects(save, items = {}) {
  const base = gearEffects(save);
  return {
    ...base,
    catchBoost: round4(base.catchBoost + itemEffectSum(items, "catchBoost")),
    escapeResist: round4(base.escapeResist + itemEffectSum(items, "escapeResist")),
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

/** 咬钩率：海域基础 + 鱼竿 + 生效鱼饵，上限 95%，仍会空钩。 */
export function biteOdds(save, levelId, items = {}) {
  const def = levelDef(levelId);
  const base = def.biteChance;
  const gear = gearEffects(save).biteBonus;
  const item = round4(itemEffectSum(items, "bite"));
  // 同时吃多种饵时等待倍率取最短的那个，不连乘（避免 0.55×0.68 变得不合理）。
  const scales = ITEM_DEFS.filter((d) => items[d.id])
    .map((d) => ITEM_ODDS[d.id].waitScale)
    .filter((v) => v < 1);
  return {
    base,
    gear,
    item,
    chance: clamp(base + gear + item, 0, 0.95),
    waitScale: scales.length ? Math.min(...scales) : 1,
    fishCount: 9 + itemEffectSum(items, "fishAdd"),
  };
}

/**
 * 当前海域每种生物的实际抽中概率（已含关卡推进、装备与鱼饵加权）。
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
    else if (fish.tier === "small") weight *= 1 + (effects.smallBonus || 0);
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
  const allItems = Object.fromEntries(ITEM_DEFS.map((def) => [def.id, true]));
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
