/**
 * 金币成长系统：装备升级、消耗道具、外观皮肤、鱼缸摆件、任务成就。
 * 这里只放数据与纯逻辑，不碰 Canvas，也不读取平台存档，方便单测。
 *
 * 设计原则：轻度数值养成，不直接给保底、不秒杀；皮肤纯装饰不加属性；
 * 所有奖励都来自游戏内行为，没有充值入口。
 */

const GEAR_COSTS = [40, 90, 180, 340, 600, 900, 1300, 1800, 2500, 3400];

export const GEAR_MAX_LEVEL = GEAR_COSTS.length;

// 前五级保持原有收益，之后每级只小幅成长：把成长线拉长，但不把数值拉爆。
function gearRamp(level, rate, softLevel = 5, softRate = rate * 0.2) {
  const lv = Math.max(0, Math.min(GEAR_MAX_LEVEL, Math.floor(Number(level) || 0)));
  if (lv <= softLevel) return lv * rate;
  return softLevel * rate + (lv - softLevel) * softRate;
}

/** 装备：四项都是 0~10 级，越往后越贵。 */
export const GEAR_DEFS = [
  {
    id: "rod",
    name: "鱼竿",
    desc: "竿身更结实，大鱼不容易把竿拉断",
    effect: (lv) => `咬钩 +${Math.round(gearRamp(lv, 0.025) * 100)}% · 稀有以上 +${Math.round(gearRamp(lv, 0.06) * 100)}%${lv ? ` · 断竿 -${(gearRamp(lv, 0.012, 5, 0.0024) * 100).toFixed(1)}%` : " · 防断竿"}`,
  },
  {
    id: "hook",
    name: "鱼钩",
    desc: "钩得更牢，鱼挣扎时不容易脱钩",
    effect: (lv) => `挣扎回拽 -${Math.round(gearRamp(lv, 0.07) * 100)}% · 松手宽限 +${gearRamp(lv, 0.24, 5, 0.048).toFixed(1)}秒`,
  },
  {
    id: "line",
    name: "鱼线",
    desc: "线材更耐拉，稀有猛鱼不容易把线绷断",
    effect: (lv) => `收线 +${Math.round(gearRamp(lv, 0.045, 5, 0.009) * 100)}% · 挣扎更稀疏${lv ? ` · 断线 -${(gearRamp(lv, 0.012, 5, 0.0024) * 100).toFixed(1)}%` : " · 防断线"}`,
  },
  {
    id: "lure",
    name: "假饵",
    desc: "专门吸引稀有大鱼上钩",
    effect: (lv) => {
      const legend = lv >= 3 ? Math.round(gearRamp(lv - 2, 0.03, 3, 0.012) * 100) : 0;
      const myth = lv >= 4 ? Math.round(gearRamp(lv - 3, 0.05, 2, 0.015) * 100) : 0;
      // 从低到高排列：中型 → 稀有以上 → 传说 → 神话。
      const parts = [`中型 +${Math.round(gearRamp(lv, 0.05, 5, 0.01) * 100)}%`];
      parts.push(`稀有以上 +${Math.round(gearRamp(lv, 0.12, 5, 0.024) * 100)}%`);
      if (legend) parts.push(`传说 +${legend}%`);
      if (myth) parts.push(`神话 +${myth}%`);
      return parts.join(" · ");
    },
  },
];

/**
 * 一次性鱼饵道具：只在单局海里生效，用完即消耗。
 * 每种饵都有明确分工，分别作用在咬钩、鱼种、收线三段判定上：
 * attract 综合（局内保留按钮手动撒）、redworm 经济快咬、shrimp 聚群刷图鉴、liver 专攻稀有、lockbait 防脱钩。
 * color/short 同时供商店卡片、装备状态和水下余光使用，避免多处各写一套。
 */
// 鱼饵为商店买断制：价格一次性偏高，买下即永久拥有、不再消耗；
// 买了哪种就默认挂哪种，随时可在商店切换。数值只描述生效时的加成，不写"秒数消耗"。
export const ITEM_DEFS = [
  { id: "attract",  name: "诱鱼剂",   cost: 400, desc: "鱼群变多、咬钩更快", short: "诱鱼", color: "#7ee0a8", toast: "诱鱼剂生效：鱼群变多，稀有更易上钩！", reaction: "撒把晶莹诱鱼粉！" },
  { id: "redworm",  name: "红虫活饵", cost: 260, desc: "咬钩大幅提速", short: "红虫", color: "#ff7a5c", toast: "红虫活饵：咬钩大幅提速！", reaction: "挂上鲜活红虫！" },
  { id: "shrimp",   name: "磷虾香饵", cost: 380, desc: "鱼群+6，小鱼更聚拢", short: "磷虾", color: "#ffb37a", toast: "磷虾香饵：鱼群+6，小鱼更聚拢！", reaction: "撒一把磷虾碎！" },
  { id: "liver",    name: "深海肝饵", cost: 560, desc: "专攻稀有，但咬钩变慢", short: "肝饵", color: "#b08cff", toast: "深海肝饵：稀有以上权重提升！", reaction: "换上深海肝饵！" },
  { id: "lockbait", name: "锁钩饵",   cost: 460, desc: "上鱼更稳、脱钩更少", short: "锁钩", color: "#ffd15c", toast: "锁钩饵：上鱼更稳，不易脱钩！", reaction: "钩紧了，别想跑！" },
];

/** 旧版声呐已下架，老存档里的存量按原价折现，避免玩家资产凭空蒸发。 */
export const REMOVED_ITEM_REFUND = { sonar: 25 };

/** 外观皮肤：纯装饰，不影响任何数值。 */
export const SKIN_SETS = {
  rod: {
    name: "鱼竿",
    // length/width 决定水面场景里鱼竿的长短粗细，换款式一眼能看出来。
    skins: [
      { id: "classic", name: "原木", cost: 0, color: "#b8793c", accent: "#7a4c22", length: 1, width: 1 },
      { id: "bamboo", name: "青竹", cost: 90, color: "#7dc46b", accent: "#3f7a38", length: 1.08, width: 0.86 },
      { id: "coral", name: "珊瑚", cost: 160, color: "#ff8d86", accent: "#c94f63", length: 1.04, width: 1.12 },
      { id: "abyss", name: "深海", cost: 280, color: "#5b83ef", accent: "#24356f", length: 1.14, width: 0.94 },
      { id: "gold", name: "鎏金", cost: 460, color: "#ffd15c", accent: "#c88b1a", length: 1.1, width: 1.06 },
      { id: "star", name: "星河", cost: 680, color: "#b89bff", accent: "#5c3fa8", length: 1.2, width: 0.9 },
    ],
  },
  line: {
    name: "鱼线",
    skins: [
      { id: "classic", name: "透明白", cost: 0, color: "rgba(248,253,255,0.95)", dark: "rgba(18,74,108,0.55)" },
      { id: "sky", name: "晴空蓝", cost: 100, color: "rgba(140,225,255,0.95)", dark: "rgba(16,88,140,0.55)" },
      { id: "gold", name: "金丝", cost: 240, color: "rgba(255,222,130,0.98)", dark: "rgba(150,96,18,0.55)" },
      { id: "star", name: "星紫", cost: 360, color: "rgba(214,178,255,0.98)", dark: "rgba(88,50,150,0.55)" },
    ],
  },
  float: {
    name: "浮漂",
    skins: [
      { id: "classic", name: "银白", cost: 0, color: "#ffffff", accent: "#ff7a5c" },
      { id: "glow", name: "荧光绿", cost: 140, color: "#a5ff9c", accent: "#2f9a55" },
      { id: "pearl", name: "珍珠粉", cost: 220, color: "#ffd3e2", accent: "#c94f63" },
      { id: "star", name: "星光", cost: 320, color: "#fff2a6", accent: "#d9a92e" },
    ],
  },
  bait: {
    // 道具页现在就叫「鱼饵」（消耗品），这里改成「饵外观」避免两个页面同名混淆。
    name: "饵外观",
    skins: [
      { id: "classic", name: "红虫", cost: 0, color: "#ff7a5c", accent: "#b8402f", glow: "rgba(255,170,140,0.5)" },
      { id: "lime", name: "荧光青", cost: 120, color: "#7fe08a", accent: "#2f9a55", glow: "rgba(150,255,180,0.62)" },
      { id: "gold", name: "金亮片", cost: 220, color: "#ffd15c", accent: "#c88b1a", glow: "rgba(255,224,130,0.72)" },
      { id: "violet", name: "幻紫", cost: 340, color: "#c79bff", accent: "#7a4ab8", glow: "rgba(200,160,255,0.78)" },
      { id: "star", name: "星辰", cost: 480, color: "#fff0a6", accent: "#d9a92e", glow: "rgba(255,240,166,0.9)" },
    ],
  },
  splash: {
    name: "水花",
    skins: [
      { id: "classic", name: "清水", cost: 0, color: "#eafaff" },
      { id: "coral", name: "珊瑚粉", cost: 160, color: "#ffc3d0" },
      { id: "aurora", name: "极光", cost: 300, color: "#b9f8e8" },
    ],
  },
};

/** 图鉴边框：同样是金币买来的装饰。 */
export const DEX_FRAMES = [
  { id: "classic", name: "海蓝", cost: 0, color: "rgba(255,255,255,0.98)" },
  { id: "sand", name: "暖沙", cost: 150, color: "#fff1d2" },
  { id: "jade", name: "碧玉", cost: 280, color: "#d9f6e8" },
  { id: "star", name: "星夜", cost: 420, color: "#e2e0ff" },
];

/** 鱼缸摆件与背景：钓到的鱼会放进缸里展示。 */
export const DECOR_DEFS = [
  { id: "kelp", name: "海藻", cost: 60, color: "#4fbf86" },
  { id: "shell", name: "贝壳堆", cost: 70, color: "#ffd2b0" },
  { id: "coral", name: "珊瑚丛", cost: 80, color: "#ff8d86" },
  { id: "rock", name: "海底岩石", cost: 90, color: "#7d93a8" },
  { id: "lamp", name: "珍珠灯", cost: 150, color: "#fff0ae" },
  { id: "wreck", name: "小沉船", cost: 180, color: "#a5794f" },
];

export const TANK_BGS = [
  { id: "sand", name: "浅海沙地", cost: 0, top: "#8fd8ff", bottom: "#e9d6a8" },
  { id: "coral", name: "珊瑚海", cost: 120, top: "#63c8e8", bottom: "#f3b79c" },
  { id: "deep", name: "深海夜", cost: 220, top: "#1d3f6e", bottom: "#123052" },
];

/** 每日任务：按本地日期刷新。 */
export const DAILY_DEFS = [
  { id: "catch3", name: "今日钓获 3 条", target: 3, coins: 30 },
  { id: "new1", name: "今日解锁 1 种新生物", target: 1, coins: 40 },
  { id: "goal1", name: "今日通关 1 次", target: 1, coins: 50 },
];

/** 成就：一次性奖励。 */
export const ACHIEVEMENT_DEFS = [
  { id: "catch20", name: "累计钓获 20 条", target: 20, coins: 120 },
  { id: "dex10", name: "解锁 10 种生物", target: 10, coins: 180 },
  { id: "deepsea", name: "抵达暮光深海", target: 41, coins: 220 },
  { id: "rich", name: "累计赚取 2000 金币", target: 2000, coins: 300 },
];

const clampInt = (value, min, max) => Math.max(min, Math.min(max, Math.floor(Number(value) || 0)));

export function today() {
  const d = new Date();
  const pad = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/** 新存档里成长相关的默认值。 */
export function emptyProgress() {
  const equipped = {};
  const owned = {};
  for (const key of Object.keys(SKIN_SETS)) {
    equipped[key] = SKIN_SETS[key].skins[0].id;
    owned[key] = [SKIN_SETS[key].skins[0].id];
  }
  return {
    gear: { rod: 0, hook: 0, line: 0, lure: 0 },
    // 鱼饵买断制：items 里的值只表示"是否已永久拥有"(1/0)，不再代表数量。
    // 新玩家默认永久拥有红虫并挂上，开局就有饵可用。
    items: { ...Object.fromEntries(ITEM_DEFS.map((def) => [def.id, 0])), redworm: 1 },
    equippedBait: "redworm",
    // 老标记保留兼容；永久制下不再有"补发消耗品"的概念。
    starterBaitV2: true,
    skins: { owned, equipped },
    dexFrame: "classic",
    dexOwned: ["classic"],
    waterView: "under",
    tank: { decor: [], bgs: ["sand"], bg: "sand" },
    tasks: { date: today(), daily: {}, claimed: {} },
    stats: { totalCaught: 0, totalEarned: 0, maxLevel: 1 },
  };
}

/** 兼容旧存档：缺字段补默认，脏数据夹紧到合法范围。 */
export function mergeProgress(save, raw) {
  const out = { ...save, ...emptyProgress() };
  const src = raw && typeof raw === "object" ? raw : {};
  const gear = src.gear && typeof src.gear === "object" ? src.gear : {};
  for (const def of GEAR_DEFS) out.gear[def.id] = clampInt(gear[def.id], 0, GEAR_COSTS.length);
  const items = src.items && typeof src.items === "object" ? src.items : {};
  // 下架道具折现：只认旧存档里的数量，折算后不再出现在 items 里。
  let refund = 0;
  for (const [id, price] of Object.entries(REMOVED_ITEM_REFUND)) {
    refund += clampInt(items[id], 0, 999) * price;
  }
  if (refund > 0) out.coins = Math.max(0, Number(out.coins) || 0) + refund;
  // 买断制：老存档里数量 > 0 的饵一律视为"已永久拥有"(1)，不再保留消耗数量。
  const hasItems = !!(src.items && typeof src.items === "object");
  if (hasItems) {
    out.items = Object.fromEntries(ITEM_DEFS.map((def) => [def.id, clampInt(items[def.id], 0, 999) > 0 ? 1 : 0]));
  }
  // 当前装备：只认已拥有的饵；旧档挂在诱鱼剂上的"假装备"也保留为合法装备
  // （买断制下诱鱼剂同样可以挂上自动生效），不再像消耗制那样清掉。
  const ownedIds = ITEM_DEFS.filter((def) => out.items[def.id] > 0).map((def) => def.id);
  out.equippedBait = hasItems
    ? (src.equippedBait && ownedIds.includes(src.equippedBait) ? src.equippedBait : (ownedIds[0] || null))
    : out.equippedBait;
  if (out.equippedBait && !(out.items[out.equippedBait] > 0)) out.equippedBait = null;
  // 老存档一种饵都没有：一次性送红虫永久拥有，避免开局空钩。
  const starterGranted = src.starterBaitV2 === true;
  if (!starterGranted && ownedIds.length === 0) {
    out.items.redworm = 1;
    out.equippedBait = "redworm";
  }
  out.starterBaitV2 = true;

  const skinSrc = src.skins && typeof src.skins === "object" ? src.skins : {};
  const ownedSrc = skinSrc.owned && typeof skinSrc.owned === "object" ? skinSrc.owned : {};
  const equipSrc = skinSrc.equipped && typeof skinSrc.equipped === "object" ? skinSrc.equipped : {};
  for (const key of Object.keys(SKIN_SETS)) {
    const free = SKIN_SETS[key].skins[0].id;
    const valid = new Set(SKIN_SETS[key].skins.map((skin) => skin.id));
    const list = Array.isArray(ownedSrc[key]) ? ownedSrc[key].filter((id) => valid.has(id)) : [];
    out.skins.owned[key] = [...new Set([free, ...list])];
    out.skins.equipped[key] = valid.has(equipSrc[key]) && out.skins.owned[key].includes(equipSrc[key])
      ? equipSrc[key]
      : free;
  }

  const frameValid = new Set(DEX_FRAMES.map((f) => f.id));
  out.dexOwned = Array.isArray(src.dexOwned)
    ? [...new Set(["classic", ...src.dexOwned.filter((id) => frameValid.has(id))])]
    : ["classic"];
  out.dexFrame = frameValid.has(src.dexFrame) && out.dexOwned.includes(src.dexFrame) ? src.dexFrame : "classic";

  out.waterView = src.waterView === "above" ? "above" : "under";

  const tankSrc = src.tank && typeof src.tank === "object" ? src.tank : {};
  const decorValid = new Set(DECOR_DEFS.map((d) => d.id));
  out.tank.decor = Array.isArray(tankSrc.decor)
    ? [...new Set(tankSrc.decor.filter((id) => decorValid.has(id)))]
    : [];
  const bgValid = new Set(TANK_BGS.map((b) => b.id));
  out.tank.bgs = Array.isArray(tankSrc.bgs)
    ? [...new Set(["sand", ...tankSrc.bgs.filter((id) => bgValid.has(id))])]
    : ["sand"];
  out.tank.bg = bgValid.has(tankSrc.bg) && out.tank.bgs.includes(tankSrc.bg) ? tankSrc.bg : "sand";

  const taskSrc = src.tasks && typeof src.tasks === "object" ? src.tasks : {};
  out.tasks.date = taskSrc.date === today() ? taskSrc.date : today();
  out.tasks.daily = out.tasks.date === taskSrc.date && taskSrc.daily && typeof taskSrc.daily === "object"
    ? { ...taskSrc.daily }
    : {};
  out.tasks.claimed = out.tasks.date === taskSrc.date && taskSrc.claimed && typeof taskSrc.claimed === "object"
    ? { ...taskSrc.claimed }
    : {};

  const statSrc = src.stats && typeof src.stats === "object" ? src.stats : {};
  out.stats.totalCaught = clampInt(statSrc.totalCaught, 0, 1e9);
  out.stats.totalEarned = clampInt(statSrc.totalEarned, 0, 1e9);
  out.stats.maxLevel = clampInt(statSrc.maxLevel, 1, 100);
  return out;
}

/** 每次开局前调用：跨天则清空每日任务进度。 */
export function rollDaily(save) {
  if (save.tasks.date !== today()) {
    save.tasks.date = today();
    save.tasks.daily = {};
    save.tasks.claimed = {};
    return true;
  }
  return false;
}

export function gearCost(id, level) {
  if (!GEAR_DEFS.some((def) => def.id === id)) return null;
  return GEAR_COSTS[level] ?? null;
}

export function buyGear(save, id) {
  const def = GEAR_DEFS.find((item) => item.id === id);
  if (!def) return { ok: false, msg: "没有这件装备" };
  const level = save.gear[id] || 0;
  const cost = gearCost(id, level);
  if (cost == null) return { ok: false, msg: "已经升到满级" };
  if (save.coins < cost) return { ok: false, msg: "金币不够" };
  save.coins -= cost;
  save.gear[id] = level + 1;
  return { ok: true, msg: `${def.name} 升到 ${level + 1} 级` };
}

/**
 * 装备折算出的游戏内加成。
 * 都是轻度数值：稀有鱼加权、咬钩率小幅提升、挣扎回拽减少、收线略快。
 */
export function gearEffects(save) {
  const rod = save?.gear?.rod || 0;
  const hook = save?.gear?.hook || 0;
  const line = save?.gear?.line || 0;
  const lure = save?.gear?.lure || 0;
  // 假饵前两级只抬稀有整体权重；3 级开始单独追传说，4 级开始追神话。
  // 5 级后成长放缓：等级上限拉到 10，但老存档的 5 级收益原样保留。
  const legendBonus = lure >= 3 ? gearRamp(lure - 2, 0.03, 3, 0.012) : 0;
  const mythBonus = lure >= 4 ? gearRamp(lure - 3, 0.05, 2, 0.015) : 0;
  return {
    rareBonus: gearRamp(rod, 0.06) + gearRamp(lure, 0.12, 5, 0.024),
    legendBonus,
    mythBonus,
    midBonus: gearRamp(lure, 0.05, 5, 0.01),
    biteBonus: gearRamp(rod, 0.025, 5, 0.005),
    slackBonus: gearRamp(hook, 0.24, 5, 0.048),
    dipFactor: 1 - gearRamp(hook, 0.07, 5, 0.014),
    rateFactor: 1 + gearRamp(line, 0.045, 5, 0.009),
    struggleFactor: 1 + gearRamp(line, 0.04, 5, 0.008),
    // 收线出水区：鱼钩/鱼线防滑脱、鱼竿控鱼、鱼饵提升上鱼率。
    escapeResist: gearRamp(hook, 0.09, 5, 0.018)
      + gearRamp(line, 0.06, 5, 0.012)
      + gearRamp(rod, 0.05, 5, 0.01),
    catchBoost: gearRamp(lure, 0.14, 5, 0.028) + gearRamp(rod, 0.05, 5, 0.01),
  };
}

/**
 * 商店买断：一次付款永久拥有，不再有数量/补货。
 * 买了哪种就默认挂哪种出海——用户明确要求"买了谁就默认用哪种"，
 * 想换再在商店点对应饵的「使用」。已拥有的不允许重复付款。
 */
export function buyItem(save, id) {
  const def = ITEM_DEFS.find((item) => item.id === id);
  if (!def) return { ok: false, msg: "没有这个道具" };
  if (save.items[id] > 0) return { ok: false, msg: `${def.name}已经永久拥有了` };
  if (save.coins < def.cost) return { ok: false, msg: "金币不够" };
  save.coins -= def.cost;
  save.items[id] = 1;
  save.equippedBait = id;
  return { ok: true, msg: `${def.name}已永久拥有，出海默认使用`, autoEquipped: true };
}

/** 商店里切换出海默认使用的鱼饵；只有已永久拥有的饵可以切换。 */
export function equipItem(save, id) {
  const def = ITEM_DEFS.find((item) => item.id === id);
  if (!def) return { ok: false, msg: "没有这个鱼饵" };
  if (!(save.items[id] > 0)) return { ok: false, msg: "先在商店买下这个饵" };
  save.equippedBait = id;
  return { ok: true, msg: `已换上${def.name}，出海默认使用` };
}

/**
 * 买断制下鱼饵不再消耗：这里只校验是否已拥有，不改库存。
 * 保留函数签名供局内生效链路调用，语义从"扣一枚"变成"确认可用"。
 */
export function useItem(save, id) {
  if (!(save.items[id] > 0)) return { ok: false, msg: "还没买这个饵，去商店买" };
  return { ok: true, msg: ITEM_DEFS.find((d) => d.id === id)?.name || "道具" };
}

export function skinById(setId, skinId) {
  return SKIN_SETS[setId]?.skins.find((skin) => skin.id === skinId) || null;
}

export function buySkin(save, setId, skinId) {
  const set = SKIN_SETS[setId];
  const skin = skinById(setId, skinId);
  if (!set || !skin) return { ok: false, msg: "没有这款皮肤" };
  if (save.skins.owned[setId].includes(skinId)) return equipSkin(save, setId, skinId);
  if (save.coins < skin.cost) return { ok: false, msg: "金币不够" };
  save.coins -= skin.cost;
  save.skins.owned[setId].push(skinId);
  save.skins.equipped[setId] = skinId;
  return { ok: true, msg: `已换上${skin.name}` };
}

export function equipSkin(save, setId, skinId) {
  if (!save.skins.owned[setId]?.includes(skinId)) return { ok: false, msg: "还没拥有这款" };
  save.skins.equipped[setId] = skinId;
  return { ok: true, msg: "已更换" };
}

export function equippedSkin(save, setId) {
  const set = SKIN_SETS[setId];
  if (!set) return null;
  return skinById(setId, save?.skins?.equipped?.[setId]) || set.skins[0];
}

export function buyFrame(save, id) {
  const frame = DEX_FRAMES.find((f) => f.id === id);
  if (!frame) return { ok: false, msg: "没有这款边框" };
  if (save.dexFrame === id) return { ok: false, msg: "正在使用" };
  if (save.coins < frame.cost) return { ok: false, msg: "金币不够" };
  // 边框买下即永久拥有，这里用 dexOwned 记录；旧存档没有就按当前款算已拥有。
  save.dexOwned = Array.isArray(save.dexOwned) ? save.dexOwned : [save.dexFrame];
  if (!save.dexOwned.includes(id)) {
    save.coins -= frame.cost;
    save.dexOwned.push(id);
  }
  save.dexFrame = id;
  return { ok: true, msg: `已换上${frame.name}边框` };
}

export function buyDecor(save, id) {
  const def = DECOR_DEFS.find((d) => d.id === id);
  if (!def) return { ok: false, msg: "没有这个摆件" };
  if (save.tank.decor.includes(id)) return { ok: false, msg: "鱼缸里已经有啦" };
  if (save.coins < def.cost) return { ok: false, msg: "金币不够" };
  save.coins -= def.cost;
  save.tank.decor.push(id);
  return { ok: true, msg: `${def.name} 放进鱼缸了` };
}

export function buyTankBg(save, id) {
  const def = TANK_BGS.find((b) => b.id === id);
  if (!def) return { ok: false, msg: "没有这个背景" };
  if (!save.tank.bgs.includes(id)) {
    if (save.coins < def.cost) return { ok: false, msg: "金币不够" };
    save.coins -= def.cost;
    save.tank.bgs.push(id);
  }
  save.tank.bg = id;
  return { ok: true, msg: `鱼缸换成${def.name}` };
}

/** 每日任务与成就的当前值。 */
export function taskValue(save, def, allFish) {
  if (def.id === "dex10") return Object.keys(save.caught || {}).filter((id) => (save.caught[id] || 0) > 0).length;
  if (def.id === "deepsea") return save.stats.maxLevel;
  if (def.id === "rich") return save.stats.totalEarned;
  if (def.id === "catch20") return save.stats.totalCaught;
  if (save.tasks.date !== today()) return 0;
  if (def.id === "new1") {
    // 当日新解锁数靠 daily.new1 记录，在 recordCatch 里累加。
    return clampInt(save.tasks.daily[def.id], 0, 999);
  }
  return clampInt(save.tasks.daily[def.id], 0, 999);
}

export function bumpDaily(save, id, amount = 1) {
  if (save.tasks.date !== today()) rollDaily(save);
  save.tasks.daily[id] = (save.tasks.daily[id] || 0) + amount;
}

/** 钓到一条鱼时统一记账：总览统计 + 每日任务进度。 */
export function recordCatch(save, fish, first, coinsEarned) {
  rollDaily(save);
  save.stats.totalCaught += 1;
  save.stats.totalEarned += coinsEarned;
  bumpDaily(save, "catch3", 1);
  if (first) bumpDaily(save, "new1", 1);
}

export function recordClear(save, level) {
  rollDaily(save);
  bumpDaily(save, "goal1", 1);
  save.stats.maxLevel = Math.max(save.stats.maxLevel, level);
}

/** 当前可领取的奖励列表（每日 + 成就）。 */
export function claimable(save, allFish = []) {
  const out = [];
  for (const def of DAILY_DEFS) {
    if (save.tasks.claimed[def.id]) continue;
    if (taskValue(save, def, allFish) >= def.target) {
      out.push({ key: def.id, name: def.name, coins: def.coins, kind: "daily" });
    }
  }
  for (const def of ACHIEVEMENT_DEFS) {
    if (save.tasks.claimed[def.id]) continue;
    if (taskValue(save, def, allFish) >= def.target) {
      out.push({ key: def.id, name: def.name, coins: def.coins, kind: "achievement" });
    }
  }
  return out;
}

export function claimReward(save, key, allFish = []) {
  const reward = claimable(save, allFish).find((item) => item.key === key);
  if (!reward) return { ok: false, msg: "还不能领取" };
  save.tasks.claimed[key] = true;
  save.coins += reward.coins;
  return { ok: true, msg: `领取 +${reward.coins} 金币`, coins: reward.coins };
}

/** 图鉴里已解锁的鱼，用于鱼缸展示。 */
export function unlockedFish(save, allFish) {
  return allFish.filter((fish) => (save.caught?.[fish.id] || 0) > 0);
}
