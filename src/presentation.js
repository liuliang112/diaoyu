/**
 * 纯布局/动画计算。Canvas 绘制只消费这些数值，方便用 node:test 回归。
 * 所有坐标都是逻辑像素（宽 390 的设计稿）。
 */

export const clamp = (value, min, max) => Math.max(min, Math.min(max, value));

/** 背景里人物双手、脸、地平线、落日的归一化位置（按 bg_sunset.jpg 实测）。 */
export const SUNSET_ANCHOR = {
  hand: { x: 282 / 900, y: 948 / 1133 },
  // 脸部中心（两眼与嘴的中间），用来叠加表情；眼睛/嘴巴相对中心的小偏移也一并给出。
  face: { x: 215 / 900, y: 843 / 1133 },
  horizon: 690 / 1133,
  sun: { x: 580 / 900, y: 620 / 1133 },
};

/** 脸部件相对脸部中心的偏移，单位与 SUNSET_ANCHOR 相同的归一化坐标。 */
export const FACE_PARTS = {
  eyeL: { x: -15 / 900, y: -16 / 1133 },
  eyeR: { x: 15 / 900, y: -23 / 1133 },
  mouth: { x: 2 / 900, y: 20 / 1133 },
  // 背景原画是侧脸：真正能叠表情的是靠左的这只眼和嘴角，坐标按 900×1133 原图实测。
  profile: {
    eye: { x: 204 / 900, y: 834 / 1133 },
    brow: { x: 195 / 900, y: 817 / 1133 },
    mouth: { x: 213 / 900, y: 866 / 1133 },
  },
};

/**
 * 把「拖动视角」换算为背景图的位移与场景锚点。
 * 位移始终限制在图片覆盖屏幕的范围内，拖到边缘不会出现露出底色的空洞。
 */
export function panoramaFrame(lookX, lookY, imageW, imageH, viewW, viewH, zoom = 1.04) {
  const scale = Math.max(viewW / imageW, viewH / imageH) * zoom;
  const dw = imageW * scale;
  const dh = imageH * scale;
  const slackX = Math.max(0, dw - viewW);
  const slackY = Math.max(0, dh - viewH);
  // lookX=0 时保留原构图（人物在左、落日在右）；向右拖看更远的海面。
  const px = clamp((lookX + 0.18) / 1.18, 0, 1);
  const py = clamp((lookY + 0.5), 0, 1);
  const ox = -slackX * px;
  const oy = -slackY * py;
  const project = (point) => ({ x: point.x * dw + ox, y: point.y * dh + oy });
  return {
    scale, dw, dh, ox, oy, slackX, slackY, px, py,
    hand: {
      x: clamp(project(SUNSET_ANCHOR.hand).x, 12, viewW - 12),
      y: project(SUNSET_ANCHOR.hand).y,
    },
    face: project(SUNSET_ANCHOR.face),
    horizonY: SUNSET_ANCHOR.horizon * dh + oy,
    sun: project(SUNSET_ANCHOR.sun),
    degree: Math.round(px * 120),
  };
}

const easeInOut = (x) => (x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2);
const easeOut = (x) => 1 - Math.pow(1 - x, 3);

/**
 * 出手点：前挥到最前的顶点。鱼钩必须在这个进度脱手，竿、线、钩才连贯。
 * intro 阶段走完蓄力+前挥，到此处抛出钩；收势与鱼钩飞行同时发生。
 */
export const CAST_RELEASE = 0.6;

/** 鱼竿静止时的基准角度：与背景贴图里人物握竿的轴线对齐。 */
export const ROD_REST_ANGLE = -0.87;

/**
 * 鱼上钩后的受力形变：收线是向上抬竿，竿稍被抬起、竿身向上弓起，
 * 鱼线仍绷紧并在挣扎时抖动。angleDelta 为负表示竿角更朝上。
 * 只由阶段/是否按住/是否挣扎/时间决定，画面与逻辑共用同一组数值。
 */
export function rodStrain({ phase = "", holding = false, struggling = false, time = 0 } = {}) {
  if (phase !== "bite" && phase !== "tug") {
    return { angleDelta: 0, bend: 0, lineBow: 0, lineWave: 0 };
  }
  const bite = phase === "bite";
  const load = bite ? 0.6 : (holding ? 1 : 0.55) + (struggling ? 0.45 : 0);
  const pulse = Math.sin(time * (struggling ? 24 : 8));
  return {
    angleDelta: -((bite ? 0.045 : 0.07) + load * 0.06 + pulse * (struggling ? 0.035 : 0.012)),
    bend: 10 + load * 18 + pulse * (struggling ? 14 : 3),
    lineBow: 6 + load * 16 + pulse * (struggling ? 8 : 2),
    lineWave: Math.sin(time * (struggling ? 18 : 7)) * (struggling ? 9 : 3),
  };
}

/**
 * 装备被拉断时的场景锚点：水面和水下是两套不同的物理表现。
 * - 水面：线从竿稍连到浮漂；断裂处炸开水花，水花受重力下落；整根鱼竿可见，断竿能看到竿身折断。
 * - 水下：竿在画面外，只看到从画面顶端入水的线连到钩；断裂处冒气泡，气泡上浮；看不到竿身。
 *
 * 抽成纯函数是为了让两种视角的锚点/粒子方向都能被单元测试覆盖，而不是藏绘制代码里无法验证。
 */
export function snapScene(view, tip, hook, surfaceY) {
  const above = view !== "under";
  const fallbackB = { x: tip.x + 80, y: tip.y + 90 };
  return {
    view: above ? "above" : "under",
    anchorA: { x: tip.x, y: tip.y },
    anchorB: above
      ? { x: hook ? hook.x : tip.x + 80, y: surfaceY }
      : { x: hook ? hook.x : fallbackB.x, y: hook ? hook.y : fallbackB.y },
    particle: above ? "splash" : "bubble",
    gravity: above ? 1 : -1,
    breakRatio: 0.58,
    showBrokenRod: above,
  };
}

/**
 * 抛竿动作：蓄力后仰 → 爆发前挥 → 收势回弹。
 * sweep 从 -1.35 拉到 1.55，总幅度 2.9 弧度；三段首尾数值与斜率都相接，逐帧连贯。
 * 前挥顶点正好落在 CAST_RELEASE，收势从顶点平滑回落到静止角。
 */
export function introPose(t) {
  const p = clamp(t, 0, 1);
  if (p < 0.3) {
    // 蓄力：从静止缓慢拉到肩后。
    const e = easeInOut(p / 0.3);
    return { wind: -e, sweep: -1.35 * e, release: 0 };
  }
  if (p < CAST_RELEASE) {
    // 前挥：肩后甩到最前，前段爆发快、顶点处自然收力（导数为 0）。
    const k = (p - 0.3) / (CAST_RELEASE - 0.3);
    const e = 1 - Math.pow(1 - k, 2.2);
    return { wind: -(1 - e), sweep: -1.35 + e * 2.9, release: e };
  }
  // 收势：从顶点导数为 0 平滑起步（与前挥末尾相接，出手不跳），回落后轻微回弹归位。
  const k = (p - CAST_RELEASE) / (1 - CAST_RELEASE);
  const e = easeInOut(k);
  // 回弹从负半周起步：出手后竿立即回落，中间小幅反向过冲一次再归位，不再超过顶点。
  const wobble = -Math.sin(k * Math.PI * 2) * 0.12 * (1 - e);
  return { wind: 0, sweep: 1.55 * (1 - e) + wobble, release: 1 };
}

/**
 * 竿身弹性弯曲量（有符号）：随挥竿角速度变化，前挥向一侧弓、收势向另一侧回弹，
 * 静止时几乎不弯。角度的正负由 drawRod 用竿的法线方向解释，所以这里只给标量。
 */
export function rodBend(p) {
  const pp = clamp(p, 0, 1);
  const dp = 0.02;
  const lo = Math.max(0, pp - dp);
  const hi = Math.min(1, pp + dp);
  const omega = hi > lo ? (introPose(hi).sweep - introPose(lo).sweep) / (hi - lo) : 0;
  return clamp(omega * 1.2, -24, 24);
}

/**
 * 抛竿挥动时，线尾小饵相对竿稍的甩出偏移。
 *
 * 鱼线不是钉在竿稍下的一小截：竿快速挥动时，饵因惯性落在竿稍运动的反方向，
 * 线被拉直甩长；蓄力后仰与收势慢下来时线缩短、自然下垂。
 * p 为挥竿进度 0..1；返回相对竿稍的 { x, y, energy, slack }，
 * energy 表示被甩出的力度（0 垂坠、1 完全甩直），slack 用于画线的下垂控制点。
 */
export function swingLineOffset(p) {
  const pp = clamp(p, 0, 1);
  const pose = introPose(pp);
  const angle = ROD_REST_ANGLE + pose.sweep;
  // 线尾方向来自竿角度本身（连续量），不再用 omega 符号——后者在前挥顶点过零翻转，
  // 会让线尾在出手瞬间瞬移半屏。把竿从静止到当前的转向量当成滞后角：竿越往前甩，
  // 线尾越被拖在反侧；顶点处达到最大滞后，随后收势时随竿角度平滑回摆。
  const swing = pose.sweep; // -1.35(肩后) → +1.55(顶点) → 0(归位)
  // 滞后强度：前挥段随 sweep 平滑增强到顶点最强，收势随 sweep 归零，全程连续无分支。
  const lag = clamp((swing + 1.35) / 2.9, 0, 1);
  const energy = lag * (pose.release > 0 ? 1 : 0.4);
  const lineLen = 26 + energy * 96;
  // 线尾相对竿稍：沿竿指向的反侧拖出（竿指右上 → 线尾落在左下）。
  // 用连续的世界坐标方向，不含 omega 符号判断，出手过零时不会瞬移。
  const x = -Math.cos(angle) * lineLen * 0.9;
  const y = -Math.sin(angle) * lineLen * 0.9 + (1 - energy) * 16;
  return { x, y, energy, slack: (1 - energy) * 20 };
}

/**
 * 收线轨道上鱼的朝向：无论贴图原始朝向如何，都强制鱼头朝右、身体水平。
 * drawFish(flip, headOnRight) 中 headOnRight 指贴图本身头在哪边；
 * 想让成品头朝右，贴图头在左时必须水平镜像。
 */
/**
 * 收线轨道上"正面/轴对称"的生物：贴图本身就是正对镜头、头朝上（海星、贝壳、
 * 水母、章鱼、螃蟹等），它们不是侧身鱼，不该被强行转成头朝右——保持原样头朝上，
 * 也不做切片摆尾（保持整体不动形）。
 * 注意：乌龟贴图虽是正面，但它有明确的头尾，收线轨道里要像鱼一样头朝右，
 * 所以不在这个集合里，由 TURN_SIDEWAYS 处理。
 */
const FRONT_FACING = new Set([
  "starfish", "scallop", "hermitcrab", "urchin", "lobster",
  "crownjelly", "jellyfish", "glowjelly", "squid", "octopus", "kingcrab",
  "siphonophore", "vampire", "dumbo",
]);

/**
 * 水母类：伞帽保持完整不切片（会撕开半透明伞裙），只让下缘触须单独飘动。
 * 伞帽约占贴图上方 55%，触须从 y≈0.55 开始。
 */
const JELLY_KEYS = ["jellyfish", "crownjelly", "glowjelly", "siphonophore"];

/**
 * 正面头足类（乌贼/章鱼/吸血乌贼/小飞象章鱼）：脸和眼睛锁定，
 * 外套膜轻微喷缩、两侧鳍扇动，下方每条腕足相位不同地舒展摆动。
 * 它们不是水母（没有伞帽），也不是静止的轴对称挂饰。
 */
const CEPHALOPOD_KEYS = ["squid", "octopus", "vampire", "dumbo"];
export function isCephalopod(colorKey = "") {
  return CEPHALOPOD_KEYS.some((key) => String(colorKey || "").includes(key));
}

/** 甲壳横行类：龙虾/寄居蟹/帝王蟹，身体整体轻微起伏 + 螯足交替划动（整体倾斜模拟）。 */
const CRAWL_KEYS = ["lobster", "hermitcrab", "kingcrab"];

/** 海马类：竖直身体，头在上、卷尾在下，靠背鳍高频扇动 + 身体前后俯仰游动。 */
const SEAHORSE_KEYS = ["seahorse", "seahorse2"];

export function isJelly(colorKey = "") { return JELLY_KEYS.some((k) => colorKey.includes(k)); }
export function isCrawler(colorKey = "") { return CRAWL_KEYS.some((k) => colorKey.includes(k)); }
export function isSeahorse(colorKey = "") { return SEAHORSE_KEYS.some((k) => colorKey.includes(k)); }

/**
 * 贴图正面朝上、但要当侧身生物用（旋转 90° 让头朝右）的生物。
 * 目前只有绿海龟：它有明确头尾，收线轨道和游泳时都该头朝行进方向，
 * 而不是像海星贝壳那样正面立着。旋转后仍整体绘制，不切片摆尾（会撕开龟壳）。
 */
const TURN_SIDEWAYS = new Set(["turtle"]);

/** 是否是需要旋转 90° 侧身游动的正面贴图生物（绿海龟）。 */
export function isSidewaysCreature(colorKey = "") {
  return [...TURN_SIDEWAYS].some((key) => colorKey.includes(key));
}

/**
 * 神话海龙：贴图是 S 形盘绕、头在右上、尾在下方，不是水平长条鱼。
 * 它们要沿身体做行波摆动（头稳、尾摆幅大），不能当普通生物整体平移。
 */
const DRAGON_KEYS = ["dragongreen", "dragoncandle", "dragonstar", "leviathan", "dragonwhale", "tidewraith"];

/**
 * 有鱼尾的传说精灵：人鱼/珊瑚仙灵的贴图是完整侧视插画，但尾巴是明确的摆动部位。
 * 用「细分切片 + 只让尾部半身平滑摆幅」代替普通鱼的粗切片，既灵动又不撕开精致装饰。
 */
const SOFT_WAG_LEGENDS = new Set(["mermaid", "coralfairy"]);

/** 是否为需要柔和摆尾的人形传说精灵。 */
export function isSoftWagLegend(colorKey = "") {
  return SOFT_WAG_LEGENDS.has(colorKey.replace(/^cre_/, ""));
}

/**
 * 珊瑚女皇这类正面插画没有鱼尾，但长发与裙摆是明确的柔软部位。
 * 它们不做切片摆尾，而是用二维网格让头发/衣摆随水流起伏，脸和冠冕保持稳定。
 */
const FLOWING_LEGENDS = new Set(["coralqueen"]);

/** 是否为需要「发丝与衣摆流动」的正面神话生物。 */
export function isFlowingLegend(colorKey = "") {
  return FLOWING_LEGENDS.has(colorKey.replace(/^cre_/, ""));
}

/**
 * 神话/传说生物里的正面/头足类：贴图是完整插画，没有明确的鱼尾可摆，
 * 整体绘制、只做轻微呼吸漂移；它们的特色交给各自的专属特效表现。
 */
const NO_WAG_LEGENDS = new Set(["coralqueen", "kraken", "abyssdemon"]);

/** 是否为整体绘制、不做切片摆尾的传说生物。 */
export function isNoWagLegend(colorKey = "") {
  return NO_WAG_LEGENDS.has(colorKey.replace(/^cre_/, ""));
}

/**
 * 正面头足神话（北海巨妖/深渊恶魔）：脸在右上、多条腕足向前和下方伸展。
 * 它们不是完全静止的插画——腕足应随水流舒展飘动，脸保持稳定。
 */
const TENTACLE_LEGENDS = new Set(["kraken", "abyssdemon"]);
export function isTentacleLegend(colorKey = "") {
  return TENTACLE_LEGENDS.has(colorKey.replace(/^cre_/, ""));
}

/**
 * 人形/头足类生物用"自己贴图里的手"拎住钩尖，不用嘴咬。
 * 锚点是从每张贴图逐张量出来的真实手/触手位置：把钩尖直接对准这只手，
 * 生物的身体自然就摆到"伸手拎钩"的姿态，不需要再额外画一条贴图里没有的手臂。
 * gap 为 0 表示钩尖就落在这只手上。
 * 水母类也走这条路径：它们是伞帽在上、触手垂下的生物，被钓起时钩应勾住
 * 垂下的触手而不是扎在伞帽"后背"，所以锚点放在真实触手上，让它用触手卷住钩柄。
 */
const GRAB_LEGENDS = new Set([
  "mermaid", "coralfairy", "coralqueen", "kraken", "abyssdemon",
  "jellyfish", "crownjelly", "glowjelly", "siphonophore", "vampire", "dumbo",
  // 乌贼/章鱼是正面头足类：和 vampire/dumbo 一样该用自身腕足卷钩柄，
  // 不能像侧身鱼那样让嘴叼钩——否则钩尖扎在腕足丛/脸中间，腕足却没碰到钩。
  "squid", "octopus",
]);
const CREATURE_GRABS = {
  mermaid: { x: 0.76, y: 0.55, gap: 0, color: "#ffd1a8" },       // 胸前伸出的那只手
  coralfairy: { x: 0.68, y: 0.70, gap: 0, color: "#ffc2da" },    // 头下方的粉色小手
  coralqueen: { x: 0.84, y: 0.54, gap: 0, color: "#ffd7a2" },    // 向画面右侧伸出的手
  kraken: { x: 0.85, y: 0.55, gap: 0, color: "#7456cb" },        // 头侧向上卷的触手
  abyssdemon: { x: 0.66, y: 0.68, gap: 0, color: "#9dbde6" },    // 下方卷曲的触须
  // 水母：伞帽在上、正中垂下一束触手，钩柄落在触手中上段，钩尖自然垂在下方。
  jellyfish: { x: 0.50, y: 0.72, gap: 0, color: "#c9a6ff" },
  crownjelly: { x: 0.50, y: 0.72, gap: 0, color: "#8f7fe0" },
  glowjelly: { x: 0.50, y: 0.72, gap: 0, color: "#6fe3e0" },
  siphonophore: { x: 0.50, y: 0.72, gap: 0, color: "#d18fb0" },
  vampire: { x: 0.50, y: 0.72, gap: 0, color: "#b07fd0" },
  dumbo: { x: 0.50, y: 0.70, gap: 0, color: "#b9a0e8" },
  // 乌贼：右侧那条横向伸展的腕足中下段；章鱼：右侧上举的卷腕（像伸手拎钩）。
  squid: { x: 0.82, y: 0.63, gap: 0, color: "#c58fd6" },
  octopus: { x: 0.86, y: 0.40, gap: 0, color: "#9a6fd8" },
};

/** 是否为"用手拎钩"（身体不该大幅倾斜）的生物。 */
export function isGrabCreature(colorKey = "") {
  return GRAB_LEGENDS.has(colorKey.replace(/^cre_/, ""));
}

/** 抓钩时手臂根部与身体留白，缺失时返回 null。 */
export function grabAnchor(colorKey = "") {
  const id = colorKey.replace(/^cre_/, "");
  return CREATURE_GRABS[id] ? { id, ...CREATURE_GRABS[id] } : null;
}

/** 是否为需要全身行波摆动的神龙。 */
export function isDragon(colorKey = "") {
  return DRAGON_KEYS.some((key) => colorKey.includes(key));
}

/**
 * 大型海洋生物（鲸/豚/鲨/金枪鱼/皇带鱼等侧视贴图）：靠尾鳍上下摆动推进，
 * 身体从中段到尾部做舒缓行波。用水平切片行波绘制，头端锁定、尾端摆幅最大。
 */
const MARINE_SWIMMERS = new Set([
  "shark", "whaleshark", "dolphin", "tuna", "humpback", "orca", "frilled", "oarfish",
]);
export function isMarineSwimmer(colorKey = "") {
  return MARINE_SWIMMERS.has(colorKey.replace(/^cre_/, ""));
}

/**
 * 鳐类（蝠鲼/深海鳐）：俯视贴图，靠左右胸鳍像翅膀一样上下扇动前进，
 * 不能用侧身摆尾。用二维网格让两侧胸鳍反相上下扇动。
 */
const RAY_SWIMMERS = new Set(["ray", "deepray"]);
export function isRaySwimmer(colorKey = "") {
  return RAY_SWIMMERS.has(colorKey.replace(/^cre_/, ""));
}

/**
 * 有明确"哪边是头"的侧视/俯视生物：巡游方向必须跟随贴图头部，
 * 不能像普通鱼那样随机给 dir——否则鲸鱼会头朝左却往右倒着游。
 * 注意海星/贝壳/水母/螃蟹这类正面轴对称生物没有前后之分，返回 false。
 */
export function isDirectionalSwimmer(colorKey = "") {
  const key = colorKey.replace(/^cre_/, "");
  return isMarineSwimmer(key) || isRaySwimmer(key) || isDragon(key)
    || isSidewaysCreature(key) || isSoftWagLegend(key)
    || ["seahorse", "frilled", "oarfish", "gulper", "blackdragon", "anglerfish", "deepangler"].includes(key);
}

/**
 * 生物绘制规格：决定它用哪张贴图、怎么游、嘴在贴图哪里。
 * style 取值：
 *   "fish"   侧身鱼——竖切片摆尾，头基本稳定（绝大多数鱼）。
 *   "soft"   人形鱼尾传说精灵——细分切片、只让尾部半身柔和摆动（人鱼/珊瑚仙灵）。
 *   "jelly"  水母——伞帽完整脉动，触须横条单独飘动。
 *   "crawl"  甲壳横行类——整体俯仰 + 螯足摆动（龙虾/寄居蟹/帝王蟹）。
 *   "seahorse" 海马——身体俯仰 + 卷尾轻摆，头保持在上。
 *   "drift"  正对镜头/轴对称、无尾可摆（海星、贝壳、章鱼等）——整体脉动/轻摆，不切片。
 *   "turtle" 侧视海龟——壳硬保持稳定，前鳍/后鳍交替划水。
 *   "dragon" 侧视神龙——从头到尾的行波，头稳、身体和尾巴摆动最大。
 *   "marine" 大型海洋生物——尾鳍上下摆的行波，头稳尾摆，舒缓有力。
 *   "ray"    鳐类——俯视贴图，左右胸鳍反相扇动。
 *   "tentacle" 正面头足神话——脸稳定、腕足随水流舒展飘动。
 */
export function swimSpec(colorKey = "") {
  if (isSoftWagLegend(colorKey)) {
    return { style: "soft", art: colorKey };
  }
  if (isFlowingLegend(colorKey)) {
    return { style: "queen", art: colorKey };
  }
  if (isTentacleLegend(colorKey)) {
    return { style: "tentacle", art: colorKey };
  }
  if (isNoWagLegend(colorKey)) {
    return { style: "drift", art: colorKey };
  }
  if (isSidewaysCreature(colorKey)) {
    return { style: "turtle", art: `swim_${colorKey.replace(/^cre_/, "")}` };
  }
  if (isDragon(colorKey)) {
    return { style: "dragon", art: `swim_${colorKey.replace(/^cre_/, "")}` };
  }
  if (isMarineSwimmer(colorKey)) {
    // 海豚原画是斜向跃起、鲸鲨原画身体蜷缩；水下改用水平舒展的专用贴图，
    // 行波才能沿着真正的头尾轴传递。图鉴仍展示原画。
    const id = colorKey.replace(/^cre_/, "");
    // 原画里的虎鲸是跃起姿态、座头鲸斜向下潜，直接拿来做水平行波会让身体歪着游；
    // 统一换成头尾水平的专用游动贴图。图鉴仍展示原画。
    const swim = ["dolphin", "whaleshark", "orca", "humpback"].includes(id) ? `swim_${id}` : colorKey;
    return { style: "marine", art: swim };
  }
  if (isRaySwimmer(colorKey)) {
    // 鳐类原画是斜向 3/4 视角，旋转后的游动版头在左、尾在右，便于胸鳍扇动传向尾巴。
    const id = colorKey.replace(/^cre_/, "");
    return { style: "ray", art: id === "ray" || id === "deepray" ? `swim_${id}` : colorKey };
  }
  if (isCephalopod(colorKey)) {
    // 乌贼/章鱼有明确的腕足：不能整体脉动漂移，更不能当水母切伞帽。
    return { style: "cephalopod", art: colorKey };
  }
  if (isJelly(colorKey)) {
    return { style: "jelly", art: colorKey };
  }
  if (isCrawler(colorKey)) {
    return { style: "crawl", art: colorKey };
  }
  if (isSeahorse(colorKey)) {
    return { style: "seahorse", art: colorKey };
  }
  if ([...FRONT_FACING].some((key) => colorKey.includes(key))) {
    return { style: "drift", art: colorKey };
  }
  return { style: "fish", art: colorKey };
}

/**
 * 传说/神话生物的精确嘴锚点（归一化 0..1），按实际贴图逐张量取。
 * 原先用「侧身鱼嘴在贴图最右端 0.92」的通用值，人鱼实际嘴在 0.70，
 * 结果整条鱼被推离钩尖约 20px——看起来就是「人和钩离得很远」。
 * 神龙用 swim_ 侧视图，锚点也按各自侧视图重新量过。
 */
const CREATURE_MOUTHS = {
  mermaid: { x: 0.70, y: 0.33 },
  coralfairy: { x: 0.70, y: 0.38 },
  coralqueen: { x: 0.50, y: 0.36 },
  kraken: { x: 0.62, y: 0.42 },
  abyssdemon: { x: 0.50, y: 0.55 },
  oarfish: { x: 0.90, y: 0.48 },
  dragongreen: { x: 0.93, y: 0.38 },
  dragoncandle: { x: 0.95, y: 0.32 },
  dragonstar: { x: 0.93, y: 0.42 },
  // 利维坦/潮汐海妖已重画成水平舒展版，嘴锚点移到真正的前端吻部。
  leviathan: { x: 0.94, y: 0.34 },
  dragonwhale: { x: 0.93, y: 0.45 },
  tidewraith: { x: 0.92, y: 0.43 },
  // 水平游动版贴图：图鉴竖图仍是原画，水下用这些舒展姿态的专用图。
  dolphin: { x: 0.89, y: 0.67 },
  whaleshark: { x: 0.91, y: 0.55 },
  // 座头鲸头在左、虎鲸头在右，锚点按新水平贴图逐张量取。
  humpback: { x: 0.07, y: 0.42 },
  orca: { x: 0.94, y: 0.52 },
  // 新鳐鱼贴图是背面俯视、头在左：嘴/头鳍就在最前端，不再用旧 3/4 图的笑脸位置。
  ray: { x: 0.07, y: 0.44 },
  deepray: { x: 0.07, y: 0.44 },
  // 横行/正面生物的嘴：按贴图实测。龙虾笑嘴在两眼下方中央偏左（原图约 189/512, 258/498），
  // 锚点必须落在这里；偏右会挂到大螯上，看着像钩在螯而不是叼在嘴。
  lobster: { x: 0.37, y: 0.52 },
  kingcrab: { x: 0.50, y: 0.45 },
  hermitcrab: { x: 0.32, y: 0.48 },
  seahorse: { x: 0.08, y: 0.37 },
  seahorse2: { x: 0.08, y: 0.38 },
  jellyfish: { x: 0.50, y: 0.40 },
  crownjelly: { x: 0.50, y: 0.40 },
  glowjelly: { x: 0.50, y: 0.40 },
  squid: { x: 0.50, y: 0.52 },
  octopus: { x: 0.50, y: 0.55 },
  // 正面圆脸生物：嘴在脸中央偏下，锚点必须落在嘴上，
  // 否则钩尖会扎在眼睛上方的"后背"。按各贴图实测。
  starfish: { x: 0.50, y: 0.60 },
  scallop: { x: 0.50, y: 0.62 },
  urchin: { x: 0.50, y: 0.58 },
};

/**
 * 嘴尖在贴图里的归一化位置（0..1，左上为原点）。咬钩时用它把嘴精确对准钩尖。
 * 侧身鱼：贴图头朝右则嘴在右端，头朝左则嘴在左端；纵向略高于中线（约 0.42）。
 * 海龟/神龙用侧视贴图，头在右、嘴在右端偏上。
 * 正面/轴对称生物锚点在 CREATURE_MOUTHS 里逐张贴图标注（多落在脸中央偏下的嘴上），
 * 没有专门标注的正面生物才兜底取身体上缘中央。
 */
export function mouthAnchor(colorKey = "", faceRight = true) {
  const id = colorKey.replace(/^cre_/, "");
  if (CREATURE_MOUTHS[id]) return CREATURE_MOUTHS[id];
  if (isSidewaysCreature(colorKey)) return { x: 0.93, y: 0.40 };       // 侧视龟：头在右
  if (isDragon(colorKey)) return { x: 0.94, y: 0.46 };                 // 侧视龙：头在右
  if ([...FRONT_FACING].some((key) => colorKey.includes(key))) {
    return { x: 0.5, y: 0.3 };                                          // 正面生物：挂身体上缘
  }
  // 侧身鱼：faceRight 指"贴图头是否朝右"。
  return faceRight === false ? { x: 0.08, y: 0.42 } : { x: 0.92, y: 0.42 };
}

/**
 * 生物朝行进方向游时的水平镜像：faceRight 指贴图头是否朝右，headRight 指这次想让头朝哪。
 * 两者不一致才镜像。接近动画与咬钩绘制共用，保证鱼到嘴边不会掉头。
 */
export function swimFlip(faceRight = true, headRight = true) {
  // faceRight 缺省视为 true（贴图头朝右）。想让头朝的方向与贴图默认朝向不同才镜像。
  return headRight !== (faceRight !== false);
}

/**
 * 游动贴图本身的“前方”朝哪边。注意它和 faceRight（图鉴竖图朝向）不是一回事：
 * 侧视龟/神龙的头在右；寄居蟹虽是正面图，但大螯在左，游动时也要让螯朝前。
 */
export function swimArtFacing(fish = {}) {
  const key = typeof fish === "string" ? fish : (fish.colorKey || "");
  if (isSidewaysCreature(key) || isDragon(key)) return true;
  // 龙虾/寄居蟹贴图头与螯在左侧，海马贴图头也在左，游动时按行进方向镜像。
  if (key.includes("hermitcrab") || key.includes("lobster") || key.includes("kingcrab") || key.includes("seahorse")) return false;
  // 鲸鲨图鉴竖图沿用旧插画（faceRight:false），但水下专用贴图已重画成头在右，
  // 这里单独声明游动贴图朝向，避免按图鉴朝向误判成倒退游。
  if (key.includes("whaleshark")) return true;
  // 水平游动版虎鲸头在右、座头鲸头在左，图鉴朝向与游动贴图可能不同。
  if (key.includes("orca")) return true;
  if (key.includes("humpback")) return false;
  if (typeof fish === "string") return true;
  return fish.faceRight !== false;
}

/**
 * 由嘴锚点反算生物绘制中心：让嘴在贴图经镜像(flip)+倾斜(tilt)变换后正好落在钩尖 tip 上。
 * 接近动画终点与咬钩绘制共用同一套姿态，两段才不会在咬钩瞬间跳位。
 */
export function biteCenter(mouth, width, height, flip, tilt, tip) {
  let lx = (mouth.x - 0.5) * width;
  const ly = (mouth.y - 0.5) * height;
  if (flip) lx = -lx;
  const cos = Math.cos(tilt);
  const sin = Math.sin(tilt);
  const rotX = lx * cos - ly * sin;
  const rotY = lx * sin + ly * cos;
  return { cx: tip.x - rotX, cy: tip.y - rotY, rotX, rotY };
}

/**
 * 接近时序：给定咬钩候选到钩的距离和原定咬钩时刻，算出接近时长与「修正后的咬钩时刻」。
 * 关键约束：咬钩必须发生在鱼游到位之后（start = biteAt - approachDur > 0，咬钩时 t=1），
 * 否则鱼还在半路就咬钩，看着像隔着一段距离咬空钩（乌贼等正面生物尤其明显）。
 * 若距离太远导致接近时长顶到或超过 biteAt，就把 biteAt 顺延到接近完成 + 余量。
 */
export function approachTiming(biteAt, dist) {
  const d = Math.max(1, dist || 120);
  const approachDur = clamp(biteAt * 0.6, d / 170, d / 115 + 0.35);
  const needed = approachDur + 0.28;
  const fixedBiteAt = biteAt < needed ? needed : biteAt;
  return { approachDur, biteAt: fixedBiteAt, waitLimit: fixedBiteAt + 0.5 };
}

export function reelFishOrientation(faceRight, colorKey = "") {
  const key = typeof faceRight === "object" && faceRight !== null
    ? (faceRight.colorKey || colorKey)
    : colorKey;
  const def = typeof faceRight === "object" && faceRight !== null
    ? faceRight
    : { faceRight, colorKey: key };
  if (isNoWagLegend(key)) {
    // 精致的人形/头足类传说生物整体绘制，保持贴图头朝右，不切片也不镜像。
    return { flip: false, headOnRight: true, angle: 0, wag: false, art: key };
  }
  if (isSidewaysCreature(key) || isDragon(key)) {
    // 水下/收线统一用侧视贴图，头本来就在右，不需要再转 90°。
    return { flip: false, headOnRight: true, angle: 0, wag: false, art: swimSpec(key).art };
  }
  const isFront = [...FRONT_FACING].some((item) => key.includes(item));
  if (isFront) {
    // 保持贴图原方向、头朝上；正面观不做摆尾，整体一起画。
    // 寄居蟹大螯在左，收线时镜像一下让它朝行进方向。
    const source = swimArtFacing(def);
    return { flip: swimFlip(source, true), headOnRight: true, angle: 0, wag: false, art: key };
  }
  // 收线轨道取的是水下侧视贴图（swimSpec().art），朝向可能与图鉴原画不同；
  // 例如鲸鲨图鉴仍是旧版朝左插画，但游动贴图已重画成头朝右。这里按实际贴图判断，
  // 否则进度条里会把头朝右的鲸鲨镜像成倒着游。
  const sourceHeadRight = swimArtFacing(def);
  return {
    flip: !sourceHeadRight,
    headOnRight: sourceHeadRight,
    angle: 0, // 水平，不跟着挣扎上下摆头
    wag: true,
    art: key,
  };
}

/**
 * 能否作为「跃出水面」的主角：侧身鱼、有鱼尾的传说精灵和海龙。
 * 海龟、寄居蟹、海星、贝壳、水母这些不适合在空中翻跃，一律排除。
 */
export function canJump(def) {
  if (!def?.colorKey) return false;
  const style = swimSpec(def.colorKey).style;
  // marine（鲨/豚/鲸等侧视大型鱼）同样能跃出水面；鳐类贴着水面滑行，不跃。
  return style === "fish" || style === "soft" || style === "dragon" || style === "marine";
}

/**
 * 跃出水面的候选生物：优先只取当前海域，避免首页选了蔚蓝近海却跳出阳光浅滩的小丑鱼。
 * 某个海域恰好没有适合跃出水面的生物时，才退回全海域候选。
 */
export function jumpCandidates(defs, sea) {
  const inSea = defs.filter((def) => def.sea === sea && canJump(def));
  return inSea.length ? inSea : defs.filter((def) => canJump(def));
}

/**
 * 鱼跃出水面的抛物线姿态。t=0 破水、t=0.5 到顶、t=1 入水。
 * 空中的俯仰角与上升/下落同步，出海时头微微朝上、入水时头朝下。
 */
export function jumpPose(t, { x = 0, y = 0, span = 120, height = 70, dir = 1 } = {}) {
  const p = clamp(t, 0, 1);
  const climb = Math.cos(Math.PI * p);
  return {
    p,
    x: x + dir * span * (p - 0.5),
    y: y - Math.sin(Math.PI * p) * height,
    angle: -dir * climb * 0.52,
    alpha: Math.min(1, p / 0.1, (1 - p) / 0.1),
    climb,
    headRight: dir > 0,
  };
}

/** 贴着海床生活的底栖生物：不在水层里飘，画的时候脚/身体下缘压在泥面上。 */
const BOTTOM_DWELLERS = ["starfish", "scallop", "urchin"];

export function isBottomDweller(colorKey = "") {
  const text = String(colorKey || "");
  return swimSpec(text).style === "crawl" || BOTTOM_DWELLERS.some((key) => text.includes(key));
}

/**
 * 水族馆里的生物轨迹。游动生物靠左/右边缘时自然游出再游回；
 * 底栖生物（龙虾、寄居蟹、海星等）沿缸底泥面来回爬行，不在水层中间飘。
 * box = { x, y, w, h }；返回 { def, x, y, dir, width, phase, bottom }。
 */
export function aquariumSwimmers(list, box, time) {
  const hash = (value) => {
    let h = 2166136261;
    const text = String(value);
    for (let i = 0; i < text.length; i += 1) {
      h ^= text.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    return (h >>> 0) / 4294967295;
  };
  return list.map((def, i) => {
    const seed = hash(def.aquaId || def.id || i);
    const rnd = (n) => hash(`${def.aquaId || def.id || i}:${n}`);
    const high = def.tier === "legend" || def.tier === "myth";
    const special = high || def.tier === "rare" || def.kind === "creature";
    // 传说/神话是水族馆的主角：给更大的展示尺寸和更高的上限，一目了然。
    const width = clamp(
      def.displayWidth * (high ? 0.32 : 0.26),
      high ? 62 : special ? 42 : 32,
      high ? 132 : special ? 82 : 62,
    );
    // 每条鱼速度不同且偏慢，偶尔几乎停住，看起来不像整齐的队列。
    const speed = 6 + rnd(1) * 15 + (special ? 3 : 0);
    const phase = time * (1.6 + rnd(7) * 1.8) + seed * 10;
    if (isBottomDweller(def.colorKey)) {
      // 底栖：沿缸底往返爬行，转身由三角波给出，方向变化发生在端点而不是半路翻面。
      const span = Math.max(28, box.w - width - 28);
      const cycle = ((time * speed * 1.1 / span) + seed) % 2;
      const forward = cycle < 1;
      const p = forward ? cycle : 2 - cycle;
      return {
        def,
        x: box.x + 14 + width / 2 + p * span,
        y: box.y + box.h - 32,
        dir: forward ? 1 : -1,
        width,
        bottom: true,
        phase,
      };
    }
    const dir = rnd(2) > 0.48 ? 1 : -1;
    const span = box.w + width * 2.6;
    const pause = Math.sin(time * (0.05 + rnd(3) * 0.09) + seed * 9) * span * 0.14;
    const travel = ((time * speed + seed * span + pause) % span + span) % span;
    const x = dir > 0
      ? box.x - width * 1.3 + travel
      : box.x + box.w + width * 1.3 - travel;
    const lane = 0.14 + rnd(4) * 0.68;
    const wander = Math.sin(time * (0.1 + rnd(5) * 0.15) + seed * 13) * (16 + rnd(6) * 30);
    const y = clamp(box.y + box.h * lane + wander, box.y + 18, box.y + box.h - 30);
    return { def, x, y, dir, width, bottom: false, phase };
  });
}

/**
 * 水族馆分页：按物种去重（同一个物种无论钓到多少条只放一只代表），每页固定若干只。
 * 这样鱼缸看起来总是热闹、种类丰富，但永远不会随着钓获数量无限膨胀到挤成一团。
 * 返回 { items, page, pages, total, start, end }。
 */
export function aquariumPage(list, page = 0, size = 10) {
  const seen = new Set();
  const unique = [];
  for (const def of list) {
    const key = def.id || def.aquaId;
    if (!key || seen.has(key)) continue;
    seen.add(key);
    unique.push(def);
  }
  const pages = Math.max(1, Math.ceil(unique.length / size));
  const current = Math.max(0, Math.min(pages - 1, Math.floor(page) || 0));
  const start = current * size;
  return {
    items: unique.slice(start, start + size),
    page: current,
    pages,
    total: unique.length,
    start: unique.length ? start + 1 : 0,
    end: Math.min(unique.length, start + size),
  };
}

/**
 * 水族馆按海域分成六个真实展缸，翻页=换一个展缸。
 * 每种生物按它自己的 sea 归属进对应场景，同一物种只放一只代表。
 */
export const AQUARIUM_SCENES = [
  { id: "shallow", name: "阳光浅滩", subtitle: "透光层 · 海草床", top: "#a9eef7", mid: "#49b7d8", deep: "#14739f", floor: "#d9c99b", floorDark: "#9f8e63", decor: "grass" },
  { id: "coral", name: "珊瑚花园", subtitle: "透光层 · 珊瑚礁", top: "#a8edf0", mid: "#42b4c6", deep: "#0e6488", floor: "#e6d6b0", floorDark: "#a79170", decor: "coral" },
  { id: "blue", name: "蔚蓝近海", subtitle: "大陆架 · 洄游水道", top: "#7fd0f2", mid: "#2a85c0", deep: "#0a4779", floor: "#b8bfa6", floorDark: "#697c72", decor: "rock" },
  { id: "deep", name: "暮光深海", subtitle: "弱光层 · 生物发光", top: "#3e83af", mid: "#1b4e86", deep: "#071f47", floor: "#7d8b92", floorDark: "#3b4a59", decor: "glow" },
  { id: "abyss", name: "午夜深渊", subtitle: "深海层 · 有机碎屑", top: "#1a4b78", mid: "#0b2a54", deep: "#040f2b", floor: "#59626b", floorDark: "#272f3d", decor: "glow" },
  { id: "glow", name: "幽暗海沟", subtitle: "超深渊 · 高压生命", top: "#27406f", mid: "#151a4a", deep: "#05061d", floor: "#4b5268", floorDark: "#1e2235", decor: "vent" },
];

export function aquariumScenes(list) {
  const seen = new Set();
  const unique = [];
  for (const def of list) {
    const key = def.id || def.aquaId;
    if (!key || seen.has(key)) continue;
    seen.add(key);
    unique.push(def);
  }
  return AQUARIUM_SCENES.map((scene) => {
    const items = unique.filter((def) => def.sea === scene.id);
    return { ...scene, items, total: items.length };
  });
}
