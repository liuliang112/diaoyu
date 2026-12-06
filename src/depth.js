/**
 * 水深分层：把图鉴里的 depth 文字（如 "200–700m"）变成可用于钓鱼演出的比例。
 * 海域自身的 depth 决定 0~1 的标尺，鱼类自己的 depth 决定它在这条标尺上的位置。
 * 这样下钩能停在「目标鱼所属的水层」，下沉途中也能看到上下分层的鱼在游。
 */
import { SEA_INFO } from "./config.js";

/** 钩到达目标水层后的停留时长（秒）。空钩也会停留这么久才自动重抛。 */
export const HOOK_DWELL = 30;
/** 默认下沉时长（秒），仅在拿不到海域信息时兜底。实际用 dropDuration 按海域分级。 */
export const HOOK_DROP_DUR = 1.9;

/**
 * 按海域深度分级的下沉时长（秒）。钩从水面一路沉到本海域最底层，
 * 中途完整经过浅/中/深三层生态。
 *
 * 梯度是【越深越快】：浅水海域水浅、看得清，慢慢沉下来欣赏浅/中层生态；
 * 深海/海沟若按深度加时，玩家要干等近十秒才到底——用户明确反馈"浪费时间"。
 * 海的深度感不靠"钩沉得久"，而靠背景放大（descentZoom）与滚动距离
 * （GLOBAL_SCROLL_RATE）：同样从水面滚到沟底，海沟画面掠过的像素远多于浅海，
 * 观感是"下降速度这么快，却还在往下掉"的极深水柱，而不是干等。
 *
 * 钩的屏幕位移六个海域相同，所以视觉速度 ≈ 位移/时长：
 * 浅海 3.4s 慢悠悠下沉，海沟 1.9s 快速掠过——深水反而更快，不浪费时间。
 */
const SEA_DROP_SECONDS = {
  shallow: 3.4,
  coral: 3.1,
  blue: 2.8,
  deep: 2.5,
  abyss: 2.2,
  glow: 1.9,
};

export function dropDuration(sea, ratio = 1) {
  const base = SEA_DROP_SECONDS[sea] ?? 3;
  // 目标固定贴底，ratio 只保留极小的个体差异（几乎不改变时长）。
  return base * (0.97 + 0.03 * clamp(ratio, 0, 1));
}

const clamp = (v, min, max) => Math.max(min, Math.min(max, v));

/** 解析 "1–12m" / "0-50m" / "4000m"，返回 [最小米, 最大米]。 */
export function parseDepth(value) {
  const nums = String(value || "").match(/\d+(?:\.\d+)?/g);
  if (!nums?.length) return [0, 1];
  const first = Number(nums[0]);
  const last = nums.length > 1 ? Number(nums[1]) : first;
  return last >= first ? [first, last] : [last, first];
}

/** 海域可钓水层的米数范围。 */
export function seaDepth(sea) {
  return parseDepth(SEA_INFO[sea]?.depth || "0–50m");
}

/**
 * 鱼在所属海域里的水层比例 0（表层）~1（该海域最深处）。
 * 图鉴里写的是常见水深，而不是每条鱼固定死在一个点，所以取区间中点；
 * 跨海域的物种（如 0–200m 的大白鲨落在 50–200m 海域）会被夹到本海域范围。
 */
export function fishDepthRatio(fish) {
  if (!fish) return 0.5;
  const [seaMin, seaMax] = seaDepth(fish.sea);
  const [lo, hi] = parseDepth(fish.depth);
  const mid = (lo + hi) / 2;
  return clamp((mid - seaMin) / Math.max(1, seaMax - seaMin), 0.02, 0.98);
}

/** 水层比例 → 当前海域可钓鱼群活动的 y 区间。 */
export function depthToY(ratio, top, bottom) {
  return top + clamp(ratio, 0, 1) * Math.max(1, bottom - top);
}

/** 水层比例 → 米数，给深度尺显示。 */
export function depthMeters(sea, ratio) {
  const [lo, hi] = seaDepth(sea);
  return Math.round(lo + clamp(ratio, 0, 1) * (hi - lo));
}

/**
 * 下潜生态分层：把水层比例切成浅/中/深三档（0/1/2）。
 * 同一海域不同深度看到的鱼种不同——浅层是透光带的鱼、中层暮光带、深层是发光/耐压物种。
 */
export const DEPTH_LAYERS = 3;

const SEA_ORDER = ["shallow", "coral", "blue", "deep", "abyss", "glow"];

/**
 * 下潜时某一层该出现哪个深度带的鱼。
 * 钩从水面一路沉到底，玩家看到的是完整的海洋垂直生态，而不是整条水柱
 * 都塞当前海域的鱼。最上面一段永远是阳光浅海带（小丑鱼、海星、海龟、河豚），
 * 而不是把当前海域往浅挪两档变成鲨鱼、海豚、石斑这类外海/深水大鱼；
 * 中段是暮光带、底层才是本海域的深海鱼。
 * 注意只影响"观众"生态鱼，钓获判定仍走本海域的 pickFish 概率。
 */
export function bandSeaForLayer(sea, layer) {
  const idx = Math.max(0, SEA_ORDER.indexOf(sea));
  if (layer <= 0) return "shallow";
  if (layer === 1) return idx <= 2 ? sea : SEA_ORDER[idx - 1];
  return SEA_ORDER[idx];
}

/**
 * 下潜背景必须和鱼群走同一套分层：返回每一层该显示哪个海域的水下全景。
 * 此前背景固定画本海域全景（幽暗海沟），浅水鱼群退场后背景直接就是沟底，
 * 鱼和景脱节。现在浅/中/深三层分别用 bandSeaForLayer 的海域贴图，
 * 于是下潜能看到浅海→暮光/深渊→本海域的完整换景。
 * 例：glow → [shallow, abyss, glow]；abyss → [shallow, deep, abyss]。
 */
export function panoramaForLayers(sea) {
  return Array.from({ length: DEPTH_LAYERS }, (_, layer) => bandSeaForLayer(sea, layer));
}

/**
 * 下潜背景分段：相邻相同海域的层合并成一段（如珊瑚的中/深层都是珊瑚），
 * 避免把同一张图在两个不同滚动位置交叉淡入产生重影。每段给出海域、深度区间、
 * 当前绘制权重和段内滚动进度；相邻不同海域的段在边界附近 smoothstep 交叉淡入，
 * 权重和恒为 1。这样浅/中/深三层换景平滑，段内各自滚一遍完整峡谷。
 */
export function backgroundSegments(sea, ratio, band = 0.09) {
  const seas = panoramaForLayers(sea);
  const merged = [];
  for (let i = 0; i < seas.length; i += 1) {
    const last = merged[merged.length - 1];
    if (last && last.sea === seas[i]) last.hi = (i + 1) / DEPTH_LAYERS;
    else merged.push({ sea: seas[i], lo: i / DEPTH_LAYERS, hi: (i + 1) / DEPTH_LAYERS });
  }
  const r = clamp(ratio, 0, 1);
  const ease = (x) => { const t = clamp(x, 0, 1); return t * t * (3 - 2 * t); };
  const lastIdx = merged.length - 1;
  return merged.map((seg, i) => {
    let weight = 1;
    if (i > 0) weight *= ease((r - (seg.lo - band)) / (2 * band));
    if (i < lastIdx) weight *= 1 - ease((r - (seg.hi - band)) / (2 * band));
    const local = clamp((r - seg.lo) / Math.max(1e-6, seg.hi - seg.lo), 0, 1);
    // 全局连续的滚动深度：所有段共用同一条斜率恒定的曲线，而不是各段用段内 local。
    // 旧实现浅/中段 scrollDepth = local*0.42、末段 = local*1.0，换段那一刻新段
    // 从 0 重新开始、旧段已滚到 0.42/1.0，背景位置瞬间跳回顶部；再加上末段跨度
    // 是浅段的 2.4 倍（叠加 zoom 3.15 后像素速度差 3.8 倍），玩家看到的就是
    // "鱼钩跨区域时卡顿一瞬间然后加速下降"——钩子本身一直是匀速的。
    // 改成 r*RATE 后：斜率全程恒定、换段无跳变；浅/中段到 0.33 时不露海床，
    // 末段到 0.5 时（zoom 放大后画面覆盖图 50%~82%）才露出沟底，符合"只有沟底露海床"。
    const scrollDepth = r * GLOBAL_SCROLL_RATE;
    return { ...seg, weight, local, scrollDepth, toFloor: i === lastIdx };
  });
}

/**
 * 全局背景滚动斜率：任意深度 scrollDepth = ratio * RATE，全程恒定。
 * 0.5 让浅/中段（ratio<0.67）最大只滚到 0.33，全景底部白沙/礁石（75% 以下）不入画；
 * 沉到沟底 ratio=1 时滚到 0.5，配合末段 zoom 3.15 画面覆盖图 50%~82%，露出沟底海床。
 */
export const GLOBAL_SCROLL_RATE = 0.5;

export function layerOfRatio(ratio) {
  return clamp(Math.floor(clamp(ratio, 0, 0.999) * DEPTH_LAYERS), 0, DEPTH_LAYERS - 1);
}

/**
 * 某条鱼的唯一生态层（0 浅 / 1 中 / 2 深）。
 * 用 depth 中点归层；但能触及海域底部的广布物种（如 1000–4000m 的鮟鱇）
 * 直接归到深层——它们是深海的标志物种。这样三层鱼种不重叠，下潜时肉眼可见地换生态。
 */
export function fishLayer(def, sea = def?.sea) {
  if (!def) return 0;
  const [seaMin, seaMax] = seaDepth(sea);
  const [lo, hi] = parseDepth(def.depth);
  const span = Math.max(1, seaMax - seaMin);
  if (hi >= seaMax - Math.max(1, span * 0.02)) return DEPTH_LAYERS - 1;
  const mid = (lo + hi) / 2;
  return layerOfRatio((mid - seaMin) / span);
}

/**
 * 某条鱼能出现的水层集合。真实海洋里广布物种（如 1000–4000m 的鮟鱇）
 * 横跨多层，用 depth 区间与各层区间求交，深层才不会空掉。
 * 返回类似 [0,1,2] 的数组。
 */
export function fishLayers(def, sea = def?.sea) {
  if (!def) return [];
  const [seaMin, seaMax] = seaDepth(sea);
  const [lo, hi] = parseDepth(def.depth);
  const span = Math.max(1, seaMax - seaMin);
  const a = clamp((lo - seaMin) / span, 0, 0.999);
  const b = clamp((hi - seaMin) / span, 0, 0.999);
  const layers = [];
  for (let l = 0; l < DEPTH_LAYERS; l += 1) {
    const layerLo = l / DEPTH_LAYERS;
    const layerHi = (l + 1) / DEPTH_LAYERS;
    if (a < layerHi && b >= layerLo) layers.push(l);
  }
  return layers.length ? layers : [fishLayer(def, sea)];
}

/**
 * 指定海域、指定水层档里可当常驻生态鱼的物种池。
 * 用鱼 depth 区间与层区间求交，广布物种可出现在多层；排除传说/神话（走独立演出）。
 */
export function fishForLayer(sea, layer, list) {
  const pool = list || [];
  // 用真实深度区间与层区间求交，而不是只看 fishLayer 算出的"唯一主层"：
  // 旧版把 0–50m 浅海所有广布物种（如 5–50m 扇贝）主层钉到深层，导致
  // 浅海中/深层分别空池/只剩扇贝一种，钩停到底满屏全是贝壳。
  // 广布物种本就跨多层，按交集分层才能让每层都有多样鱼种。
  return pool.filter((def) => isCommunityLike(def) && fishLayers(def, sea).includes(layer));
}

// 常驻判定只在分层选鱼时用，避免和 ecology 的 isBigVisitor 循环依赖。
function isCommunityLike(def) {
  return !!def && def.tier !== "legend" && def.tier !== "myth";
}

/**
 * 一次下钩的目标水层：固定沉到本海域的最底层。
 * 这样从入水开始能一路看完浅/中/深三层生态，直到海底才停住，
 * 不再是"刻度走到某条鱼的深度就结束"，也不会出现画面没动、数字在涨。
 */
export function planDrop(sea, fish, rand = Math.random) {
  const ratio = 1;
  return {
    fish,
    ratio,
    meters: depthMeters(sea, ratio),
    label: fish?.depth || SEA_INFO[sea]?.depth || "",
  };
}
