/**
 * 水下生态调度：常驻小鱼群 / 限时大稀客 / 突发小鱼群 / 捕食表演。
 *
 * 这里只放纯决策逻辑（不碰 canvas、不读存档），让"谁出现、什么时候成群、
 * 谁吃谁"可以单独测试。美术表现仍走 game.js 里既有的 drawSwimmer 谱系。
 *
 * 设计约束：
 * - 钓获概率不属于本模块。咬钩品种仍由 config.pickFish 判定，商店概率页与
 *   装备加成保持原样；本模块只决定"水里看得见的鱼"和它们的表演。
 * - 稀有大生物（rare/legend/myth）不做常驻循环，改为游过一次的限时访客，
 *   同屏不堆积；小鱼才是海洋里的常态背景。
 */

/** 大稀客：稀有 + 传说 + 神话。都不进常驻鱼群。 */
export function isBigVisitor(def) {
  const tier = def && def.tier;
  return tier === "rare" || tier === "legend" || tier === "myth";
}

/** 常驻鱼：普通 + 高级，可以一直在水里循环巡游。 */
export function isCommunityFish(def) {
  return !!def && !isBigVisitor(def);
}

/**
 * 常驻鱼的出场权重：按体型而非按稀有度分级。
 * 真实海里个体小、数量多的鱼才是背景常态；乌贼/鲈鱼这类中大型高级鱼
 * 一和密码均匀抽样就会霸屏（蓝海以后常驻池全是 mid，满屏乌贼），
 * 所以小体型偏高、中大型高级鱼降为偶遇。钓获概率不走这里，不受影响。
 *
 * 但"小体型 6 : 中大型 0.5"太极端：蓝海常驻池里只有水母一种小体型，
 * 权重一算就是 80% 水母、整屏白伞。小体型降到 2，配合 game.js 的同物种
 * 限额，让背景多样而不单一霸屏。
 */
/** 头足类是独居猎手，不是成群的背景口粮，贴图再小也不该高频霸屏。 */
const SOLITARY_IDS = new Set(["squid", "octopus", "dumbo", "vampire"]);

export function communityWeight(def) {
  if (!def) return 0;
  if (SOLITARY_IDS.has(def.id)) return 0.5;
  const body = def.bodySize;
  const width = Number(def.displayWidth) || 0;
  // 小体型（迷你/小，贴图不超过 150px）：比中大型常见，但不能一种鱼独占整屏。
  if (body === "mini" || (body === "small" && width <= 150)) return 2;
  // 中大型高级鱼：偶尔有一条游过，不再成群霸屏。
  if (def.tier === "mid") return 0.5;
  return 2;
}

/**
 * 按体型权重挑常驻鱼：返回 null 只在池子为空时。rng 便于测试可复现。
 * used 是"已出场次数"映射；达到 limit 的物种本轮直接排除，避免同一种鱼刷满屏。
 * 全部到上限时退回当前出场最少的那档继续均衡，而不是随机堆叠回水母。
 */
/**
 * 同屏限额：独居猎手/中大型一次一条，小体型最多两条。
 * 旧版小体型给到 3 条，在一个屏幕里三条一模一样的鱼并排游非常显眼
 * （截图里 3 条白鱼、3 条灰鱼就是这么来的）。真正的"成群"交给图鉴外的
 * 40px 饵鱼群去演，图鉴小鱼最多两条，画面才显得多样。
 */
export function speciesLimit(def) {
  if (!def) return 0;
  if (SOLITARY_IDS.has(def.id)) return 1;            // 章鱼/乌贼/吸血乌贼：独居
  if (def.bodySize === "medium" || def.bodySize === "large") return 1;
  if (def.bodySize === "giant" || def.bodySize === "immense" || def.bodySize === "colossal") return 1;
  return 2;                                           // mini/small：两条封顶，群游交给饵鱼
}

export function pickCommunityDef(pool, rng = Math.random, used = null, limit = 2) {
  const list = (pool || []).filter(isCommunityFish);
  if (!list.length) return null;
  let candidates = list;
  if (used) {
    const under = list.filter((def) => (used.get(def.id) || 0) < Math.min(limit, speciesLimit(def)));
    if (under.length) {
      candidates = under;
    } else {
      const least = Math.min(...list.map((def) => used.get(def.id) || 0));
      candidates = list.filter((def) => (used.get(def.id) || 0) === least);
    }
  }
  const weights = candidates.map(communityWeight);
  let total = 0;
  for (const w of weights) total += w;
  let r = rng() * total;
  for (let i = 0; i < candidates.length; i += 1) {
    r -= weights[i];
    if (r <= 0) return candidates[i];
  }
  return candidates[candidates.length - 1];
}

/** 只按稀有度过滤鱼池，不改权重。 */
export function byTier(pool, tier) {
  return (pool || []).filter((def) => def && def.tier === tier);
}

/**
 * 限时访客的稀有度抽样：稀有最常见、神话最罕见。
 * 数值是"访客出场"的分配，不影响钓获概率（那部分在 pickFish）。
 */
export function rollVisitorTier(rng = Math.random) {
  const r = rng();
  if (r < 0.62) return "rare";
  if (r < 0.9) return "legend";
  return "myth";
}

/** 从池子里按稀有度挑一条；该档为空时退回整池。 */
export function pickVisitorDef(pool, tier, rng = Math.random) {
  const list = byTier(pool, tier);
  const use = list.length ? list : pool;
  if (!use || !use.length) return null;
  return use[Math.min(use.length - 1, Math.floor(rng() * use.length))];
}

/**
 * 背景饵鱼：只做鱼群和捕食演出的"口粮"，独立在 FISH / 图鉴 / 钓获池之外。
 * 图鉴里最小的鱼也有 108~136px，在 750 屏上一条占近 1/5，凑在一起是"一堆普通鱼"，
 * 大鱼冲进来也没有体型差。饵鱼压到 36~48px，一群 12~20 条才像真实饵鱼群。
 * 绘制走 game.js 的 drawBaitfish()（程序化剪影），不新增贴图、不占微信包体。
 */
const BAIT = (id, sea, displayWidth, palette, speed) => ({
  id: `bait_${id}`,
  name: "饵鱼",
  baitfish: true,
  tier: "small",
  bodySize: "mini",
  sea,
  displayWidth,
  speed,
  colorKey: `bait_${id}`,
  faceRight: true,
  ...palette,
});

export const BAITFISH_BY_SEA = {
  shallow: [
    BAIT("silver", "shallow", 44, { body: "#cfe6ea", back: "#7fa8b4", belly: "#f7fcff" }, 132),
    BAIT("blue",   "shallow", 40, { body: "#8fc3e6", back: "#3f7fae", belly: "#e6f6ff" }, 138),
  ],
  coral: [
    BAIT("silver", "coral", 44, { body: "#cfe6ea", back: "#7fa8b4", belly: "#f7fcff" }, 132),
    BAIT("gold",   "coral", 42, { body: "#ecc974", back: "#a97e2f", belly: "#fff3cd" }, 136),
  ],
  blue: [
    BAIT("silver", "blue", 44, { body: "#cfe6ea", back: "#7fa8b4", belly: "#f7fcff" }, 132),
    BAIT("steel",  "blue", 40, { body: "#9fb8c8", back: "#58778c", belly: "#eef7fb" }, 142),
  ],
  deep: [
    BAIT("lantern", "deep", 40, { body: "#86b8c9", back: "#3b6b83", belly: "#d9f3ff", glow: "#8ff5ff" }, 142),
  ],
  abyss: [
    BAIT("glow", "abyss", 38, { body: "#9289c8", back: "#4b4480", belly: "#ded8ff", glow: "#b7a4ff" }, 138),
  ],
  glow: [
    BAIT("starlight", "glow", 38, { body: "#a6c9e8", back: "#4f6fa8", belly: "#f0f7ff", glow: "#9ad8ff" }, 140),
  ],
};

export function isBaitfish(def) {
  return !!(def && def.baitfish);
}

export function baitfishForSea(sea) {
  return BAITFISH_BY_SEA[sea] || BAITFISH_BY_SEA.shallow;
}

/** 每个海域随机抽一种饵鱼；同一群始终用同一个 def，颜色和体型才统一。 */
export function pickBaitfish(sea, rng = Math.random) {
  const list = baitfishForSea(sea);
  return list[Math.min(list.length - 1, Math.floor(rng() * list.length))];
}

/**
 * 群游物种：只放真正的小型群游鱼。
 * 乌贼/章鱼、紫纹鲈、鹦嘴鱼这类中大型生物不进鱼群——它们混在小鱼群里，
 * 配上随机游向就成了"大鱼倒着从屏幕闪过"。深海没有 tier="small" 的鱼，
 * 但灯笼鱼、褶胸鱼、发光水母确实是小型群游生物，照样能成群。
 * 注意：这里约束的是"图鉴里可当小体型背景的物种"，实际鱼群已改用上面的饵鱼。
 */
export const SCHOOLER_IDS = new Set([
  "blue", "clownfish", "pink", "butterflyfish", // 浅滩/礁盘小鱼
  "jellyfish",                                  // 陆架水母群（体型 small，真实会成群）
  "lanternfish", "sternoptyx",                  // 暮光带灯笼鱼群
  "fangtooth",                                  // 午夜带小型鱼
  "glowjelly",                                  // 海沟发光水母
]);

/** 鱼群硬约束：迷你/小体型，且贴图不超过 150px；中大型与头足类一律不进群。 */
export function isShoalSized(def) {
  if (!def || !def.id) return false;
  const small = def.bodySize === "mini" || def.bodySize === "small";
  return small && (Number(def.displayWidth) || Infinity) <= 150;
}

/** 鱼群只抽图鉴外的饵鱼；图鉴小鱼太大，凑在一起是"一堆普通鱼"而不是饵鱼群。 */
export function pickShoalDef(sea, rng = Math.random) {
  return pickBaitfish(sea, rng);
}

/** 小鱼群编队间距按体型微调，避免几条小水母叠成一坨。 */
export function shoalSpread(def) {
  const w = Number(def && def.displayWidth) || 120;
  return Math.max(0.9, Math.min(1.35, w / 120));
}

/**
 * 小鱼群编队偏移：松散的菱形鱼群，头鱼在中间靠前，两翼依次落后。
 * 返回相对头鱼的 (dx, dy)，dx<0 表示拖在游动方向的后方。
 */
export function shoalOffset(index, count, def) {
  if (count <= 1) return { dx: 0, dy: 0 };
  const mid = (count - 1) / 2;
  const row = index - mid;
  const wing = Math.abs(row) / Math.max(1, mid);
  // 编队尺度跟着鱼身走：原来按 120px 定死间距，换成 40px 饵鱼会散成一条长线。
  const scale = Math.max(0.32, Math.min(1.35, (Number(def && def.displayWidth) || 120) / 120));
  return {
    dx: (-14 - wing * 58 - (index % 2) * 10) * scale,
    dy: (row * 20 + Math.sin(index * 2.1) * 5) * scale,
  };
}

/**
 * 捕食者只挑"现实中真的会追猎小鱼"的物种。神话/传说精灵不吃小鱼——
 * 那是生态演出，不是神话登场；把它们当猎手会让浅海第一关出现青龙吞小鱼的违和感。
 * 找不到真实猎手时返回 null，宁可不演，也不乱凑。
 */
export const PREDATOR_IDS = new Set([
  "shark", "tuna", "orca", "dolphin", "whaleshark", "frilled", "grouper", "mint",
  "anglerfish", "deepangler", "blackdragon", "gulper",
]);

/** 顶级掠食者：冲进鱼群的画面主体，体型和攻击性一眼看得出"谁在吃谁"。 */
export const APEX_PREDATOR_IDS = new Set(["shark", "tuna", "orca", "dolphin", "whaleshark", "frilled"]);

export function pickPredatorDef(pool, rng = Math.random) {
  const hunters = (pool || []).filter((def) => def && PREDATOR_IDS.has(def.id));
  if (!hunters.length) return null;
  // 优先大型掠食者；只有海域里全是小型机会主义者时才退而求其次。
  // 旧版会把紫纹鲈当猎手，冲入鱼群时和群游小鱼颜色几乎一样，看不出捕食。
  const apex = hunters.filter((def) => APEX_PREDATOR_IDS.has(def.id));
  const use = apex.length ? apex : hunters;
  return use[Math.min(use.length - 1, Math.floor(rng() * use.length))];
}

/**
 * 捕食表演的时间轴（0..1）：
 * approach 0~0.45 追近 / strike 0.45~0.62 冲入鱼群 / scatter 0.62~1 四散逃开。
 */
export function predationStage(t) {
  if (t < 0.45) return "approach";
  if (t < 0.62) return "strike";
  return "scatter";
}

/** 捕食冲刺的推进曲线：先慢后快再放缓，避免匀速直线像贴图平移。 */
export function predationEase(t) {
  const x = Math.max(0, Math.min(1, t));
  return x < 0.5 ? 2 * x * x : 1 - Math.pow(-2 * x + 2, 2) / 2;
}

/** 受惊小鱼的逃逸方向：以捕食者为圆心向外散开，带个体差异。 */
export function panicVector(index, count) {
  const angle = ((index + 0.5) / Math.max(1, count)) * Math.PI * 2;
  return { x: Math.cos(angle), y: Math.sin(angle) * 0.55 };
}

/** 生态节奏参数（秒 / 条），集中放这里便于调平衡。 */
export const ECOLOGY = {
  // 常驻鱼群：只从普通+高级里抽，数量在 game.js 里压低（旧版水下 22 条太挤）。
  shoalInterval: [8, 14],    // 小鱼群出现间隔：拉开到不会同屏堆两三波水母群
  shoalCount: [12, 20],      // 饵鱼只有图鉴小鱼 1/3 大，一群要十几条才像真实饵鱼群
  shoalLife: [10, 14],       // 给足穿屏时间，但不至于几波叠加占满画面
  shoalPredationChance: 0.72, // 多数鱼群引来捕食者，才有机会看到大鱼吃小鱼
  visitorCooldown: {
    rare: [26, 40],          // 大稀客明显降频，从"隔十几秒一条"变成偶遇
    legend: [44, 62],
    myth: [72, 100],
  },
  predationDur: [2.8, 3.8],  // 一次捕食表演的时长，稍长一点看得清三段
};
