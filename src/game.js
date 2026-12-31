/**
 * 海钓小乐园。画面画在一张 Canvas 上，浏览器和微信小游戏共用这一份逻辑。
 * 贴图来自 public/res/textures。气泡、水面、闪光、震动用代码画，不生成序列帧。
 */
import {
  FISH,
  LEVEL_COUNT,
  SEA_INFO,
  TEXTURE_FILES,
  fishForSea,
  isLevelOpen,
  levelDef,
  pickFish,
  rand,
  seaLevelRange,
  seaStartLevel,
  sortForBook,
  starsFor,
  TIER_COLORS,
  TIER_LABEL,
  TIER_RANK,
  unlockedThrough,
} from "./config.js";
import { HOOK_DROP_DUR, HOOK_DWELL, REF_DROP_DUR, DEPTH_LAYERS, backgroundSegments, bandSeaForLayer, depthMeters, depthToY, dropDuration, fishDepthRatio, fishForLayer, fishLayers, layerOfRatio, parseDepth, planDrop } from "./depth.js";
import { playBite, playClick, playEscape, playSuccess, setBgmEnabled, startBgm } from "./sound.js";
import { drawShareCard, shareTitle, SHARE_W, SHARE_H } from "./share.js";
import { readValue, writeValue } from "../vendor/wx-canvas-kit/src/storage.js";
import { createCanvas, exportCanvasImage } from "../vendor/wx-canvas-kit/src/canvas.js";
import { shareContent } from "../vendor/wx-canvas-kit/src/share.js";
import { pulse as hapticPulse } from "../vendor/wx-canvas-kit/src/haptics.js";
import { roundRectPath as roundRect } from "../vendor/wx-canvas-kit/src/draw.js";
import { ITEM_ODDS, activeItems, biteOdds, oddsSummary, snapOdds, speciesEffects, speciesOdds, tugEffects } from "./odds.js";
import { baitFx, drawBaitHalo, drawBaitStar } from "./baitFx.js";
import { ABOVE_ANCHOR, AQUARIUM_SCENES, CAST_RELEASE, HOME_JUMP_SURFACE_Y, HOOK_EYE, HOOK_TIP, ROD_REST_ANGLE, aboveSceneFrame, anglerForeground, approachTiming, aquariumScenes, aquariumSwimmers, biteCenter, canJump, castHandOffset, castLineSing, clamp as clampLayout, fishingForegroundAlpha as fgAlphaFn, fishingForegroundSlide as fgSlide, fishingForegroundVisible, FISHING_EDGE_FEATHER, grabAnchor, houseboatPlacement, introPose, isDirectionalSwimmer, isDragon, isFrontFaceCreature, isGrabCreature, isJelly, isMarineSwimmer, isRaySwimmer, isSidewaysCreature, isSoftWagLegend, jellyPulse, jumpCandidates, jumpPose, lookCameraX, lookProjectX, lookVisible, lookWorldDist, lookWorldWidth, mouthAnchor, panoramaFrame, panoramaScroll, reelFishOrientation, rodBend, rodStrain, snapScene, swimArtFacing, swimFlip, swingLineOffset, swimSpec, wrapLookX } from "./presentation.js";
import { createTug, reclampDipForRate, stepTug, tugProfile } from "./tug.js";
import {
  ECOLOGY,
  isBigVisitor,
  isBaitfish,
  isCommunityFish,
  speciesLimit,
  pickBaitfish,
  pickCommunityDef,
  panicVector,
  pickPredatorDef,
  pickVisitorDef,
  predationEase,
  predationStage,
  rollVisitorTier,
  shoalOffset,
  shoalSpread,
} from "./ecology.js";
import {
  DEPTH_MILESTONES,
  DAILY_HAUL_BOUNTIES,
  DECOR_DEFS,
  DEX_FRAMES,
  GEAR_DEFS,
  ITEM_DEFS,
  SKIN_SETS,
  TANK_BGS,
  buyDecor,
  buyFrame,
  buyGear,
  buyItem,
  buySkin,
  buyTankBg,
  redeemHaulReward,
  equipItem,
  equippedSkin,
  gearCost,
  GEAR_MAX_LEVEL,
  mergeProgress,
  recordCatch,
  recordClear,
  refreshDailyHaul,
  milestoneProgress,
  unlockedFish,
  useItem,
} from "./progression.js";

const W = 390;
const CAST_DUR = 1.5; // 抛竿动画时长，蓄力+大幅度挥出+收势
// 鱼群视差系数：镜头下沉 1px，世界固定的鱼相对屏幕上移 2px。
// 必须是 2.0——视差行程 = 2×maxCam≈738px，超过一屏高（693px），
// 鱼才能完整走完"从下边缘进、一路穿屏、从上边缘出"的连续过程。
// 旧实现用 0.55/1.0，视差行程不足一屏，浅层鱼浮半屏就到顶、永远出不了上边缘，
// 只能靠换层时的额外退场位移把它们"猛地拽走"——那就是"消失时机不对"的根因。
const FISH_PARALLAX = 2.0;
const FISH_EXIT_MARGIN = 180;   // 出屏判定余量，留出一个生物体宽再回收
// 分层鱼的横向铺开跨度（按屏宽倍数）。配合 spreadSlot()，首尾鱼中心正好
// 落在左右屏幕边缘，鱼群横向铺满【完整一屏宽】；普通鱼才撒满整条世界带。
const FISH_X_SPREAD = 1.0;
// 均匀槽位：n 条鱼从第 0 条到第 n-1 条精确对应 [0, 1]，首尾正好贴左右屏缘。
// 早期用 (i+0.5)/n 会让 n 条鱼只占 (n-1)/n 屏宽，边缘永远留一条空档。
const spreadSlot = (i, n) => (n > 1 ? i / (n - 1) : 0.5);
const SAVE_KEY = "huanle_haidiao_v1";
const SCALE = W / 750;
// 浏览器预览没有 wx.vibrateShort，用 navigator.vibrate 给一个等效时长。
const VIBRATION_MS = { light: 14, medium: 24, heavy: 40 };
const vibrate = (kind) => hapticPulse(kind, { browserMs: VIBRATION_MS[kind] });
// 水下环视的"世界带"宽度：比一屏宽，鱼群分布在整条带上，转头才看得到不同方向的鱼。
const LOOK_WORLD_W = lookWorldWidth(W);

const clamp = (value, min, max) => Math.max(min, Math.min(max, value));
const lerp = (a, b, t) => a + (b - a) * t;
const smoothstep = (p) => {
  const t = clamp(p, 0, 1);
  return t * t * (3 - 2 * t);
};
/**
 * 两端各用 ramp 比例平滑起停、中段近似匀速的位置曲线。
 * 旧的下沉曲线是三段直线，在 8%/92% 处斜率突变（0.5→1.1），
 * 镜头、微粒和鱼群视差会在那一帧突然加速；这条曲线首尾速度为 0，
 * 中段速度恒定，既能保持深海十秒匀速下沉，又不会"突然加速"。
 */
function smoothCruise(p, ramp = 0.08) {
  const t = clamp(p, 0, 1);
  const cruise = 1 / (1 - ramp);
  const endEase = (u) => u * u * u - 0.5 * u * u * u * u;
  if (t < ramp) return cruise * ramp * endEase(t / ramp);
  if (t > 1 - ramp) return 1 - cruise * ramp * endEase((1 - t) / ramp);
  return cruise * (ramp * 0.5 + (t - ramp));
}
// 神话/传说：图鉴和水族馆里共用同一套"高稀有度"视觉标记。
const isHighTier = (tier) => tier === "myth" || tier === "legend";

const SEA_ORDER = ["shallow", "coral", "blue", "deep", "abyss", "glow"];
const SEA_TABS = [
  { id: "all", name: "全部", tint: "#f7a52a" },
  ...SEA_ORDER.map((id) => ({ id, name: SEA_INFO[id].name, tint: SEA_INFO[id].tint })),
];

/** 海龟划水用 8 张预生成形变帧，整张图连续扭曲，不需要运行时切片拼缝。 */

/** 恐怖系神话/传说：压迫感来自墨云、暗涡、幽光符点与黑雾，绝不用体外假肢体。 */
const DREAD_IDS = new Set([
  "kraken", "leviathan", "abyssdemon", "tidewraith", "oarfish",
]);
/** 神圣/祥瑞系：光轮、星辉、花瓣与金色柔光，和恐怖系严格分开。
 *  烛阴冥龙的图鉴图与游动图已统一为「口衔烛火」的暖色火焰龙，
 *  因此归入祥瑞系：用暖金光轮+火烬，而不是深色漩涡（在深渊暗背景上看不见）。 */
const SACRED_IDS = new Set([
  "mermaid", "coralfairy", "coralqueen", "dragongreen", "dragonwhale", "dragonstar", "dragoncandle",
]);
/** 神龙族各有专属特效，绝不套用神圣系通用的椭圆光环+星屑——那会让四条龙看起来一模一样。 */
const DRAGON_IDS = new Set(["dragongreen", "dragoncandle", "dragonwhale", "dragonstar"]);
/** 每条龙自己的背光色：远看也能靠颜色分辨是谁，而不是一律金光。 */
/**
 * 出水悬挂时【需要绕鱼嘴立起 90°】的绘制风格——只有原本水平侧视的贴图才在列。
 * 其余风格（正面圆脸、水母、头足、海马、人鱼/仙灵、正面传说）贴图本就正立/竖直，
 * 出水保持 angle=0，见 hangAngle()。
 */
const SIDE_HANG_STYLES = new Set(["fish", "marine", "dragon", "turtle", "ray"]);

const DRAGON_GLOW = {
  dragongreen: [[198, 255, 216, 0.78], [104, 226, 158, 0.34], [58, 198, 128, 0]],
  dragoncandle: [[255, 226, 158, 0.84], [255, 138, 58, 0.36], [198, 70, 28, 0]],
  dragonwhale: [[212, 238, 255, 0.84], [142, 172, 255, 0.38], [92, 116, 220, 0]],
  dragonstar: [[246, 224, 255, 0.84], [194, 144, 255, 0.38], [132, 88, 222, 0]],
};

const INK = "#1b4468";
const CARD_INK = "#24506a";
const LOCKED_INK = "#8aa0b0";

export class FishingGame {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext("2d");
    this.images = {};
    this.missing = [];
    this.screen = "loading";
    this.popup = null;
    this.hits = [];
    this.time = 0;
    this.flash = 0;
    this.shake = 0;
    this.ripple = null;
    this.castSplash = null;
    this.lookHintT = 0; // 环视计时：拖动时点亮、松手后渐隐，用来冻结前景微摆/气泡浮动（不显示角度）
    this.snapFx = null; // 鱼线/鱼竿断裂特效：保留断口回弹与飞散水珠
    this.rodBroken = false; // 断竿后鱼竿本体保持折断，直到弹窗关闭复位
    this.lastRodCut = null; // 断口坐标，供裂口闪光对齐
    this.popupDelay = 0; // 断线后先播断竿/气泡动画，再弹安慰卡（>0 时遮罩与卡片暂不显示）
    this.toast = null;
    this.bookScroll = 0;
    this.bookMax = 0;
    this.bookSea = "all";
    this.dexDetail = null;
    this.shopScroll = 0;
    this.shopMax = 0;
    this.shopTab = "gear";
    this.shopOddsOpen = false; // 商店说明行右侧概率 Logo 的冒泡提示是否展开
    this.farmScroll = 0;
    this.farmFish = 0;
    // 每种鱼饵独立倒计时；新增鱼饵时只改 ITEM_DEFS，生效链路自动跟上。
    this.itemT = Object.fromEntries(ITEM_DEFS.map((def) => [def.id, 0]));
    this.down = null;
    this.dragged = false;
    this.phase = "idle";
    this.fish = [];
    this.activeFishLayer = -1; // 当前下潜到的水生态档（0 浅 / 1 中 / 2 深），-1 表示未开始下潜
    this.legendCooldown = 12;
    this.shoalCooldown = rand(...ECOLOGY.shoalInterval);
    this.shoalId = 0; // 每群一个 id，捕食事件靠它锁定"被追的那群小鱼"
    this.predation = null; // 大鱼吃小鱼的表演状态（纯演出，不影响钓获判定）
    this.hook = null;
    this.hooked = null;
    this.dropPlan = null; // 本次下钩的目标水层（按准备钓的鱼所属水深决定）
    this.dropT = 0;
    this.dropTrail = []; // 钩下沉时挂在钩后的小气泡
    // 下沉镜头：累计的镜头下潜量。用它把背景微粒与鱼群相对屏幕上移，
    // 玩家才能"看到屏幕一直在下坠"，而不只是右侧数字在变。
    this.descentCam = 0;
    this.descentMotes = [];
    this.reelFromY = 0; // 咬钩时的深度，收线时从这里往水面拉
    this.escaping = null; // 脱钩后惊慌逃走的生物：从钩处加速游出画面，不再凭空消失
    this.frontKey = "bg_shallow";
    this.backKey = "bg_shallow";
    this.fade = 1;
    this.levelDef = levelDef(1);
    this.runCaught = 0;
    this.runCoins = 0;
    this.runFails = 0;
    this.autoCastT = 0;
    this.holding = false;
    this.tug = null;
    this.tugHint = "";
    this.tugGuide = false;
    // 节奏常量：等待 1.2~2.6s 咬钩，窗口 3s，单条鱼 8~14 秒内。
    this.biteMax = 3.0;
    this.bubbles = [];
    // 水族馆分页：每页固定展示若干物种，自动轮播让所有伙伴都能露面，但不会挤满鱼缸。
    this.farmPage = 0;
    this.farmAutoPageT = 0;
    // 海域地图：记录当前选中的海区，默认跟随正在挑战的关卡。
    this.mapSea = null;
    // 水面随机鱼跃：只放侧身鱼/海龙，纯装饰，不影响咬钩和存档。
    this.jumps = [];
    this.jumpCooldown = rand(2.2, 4.5);
    this.view = "above"; // 默认从水面开始：先看落日抛竿，再切水下
    this.lookX = 0; // 水面/首页拖动看海的横向视角 -1~1
    this.lookY = 0;
    this.lookDown = null;
    this.castAnim = 0; // 抛竿动作剩余时间
    this.introT = 0; // 开局 NPC 抛竿过场
    this.pendingCast = null; // 挥竿结束后要抛出的落点（手动/重抛）
    this.reaction = null; // 人物表情 + 冒泡文字 { type, text, life, maxLife }
    this.lastRodTip = null;
    this.sunsetFrame = null;
    this.save = this.loadSave();
    // 背景音乐跟随存档开关。此时音频还没预载完，sound.js 会记住播放意愿；
    // 浏览器拦下无手势自动播放时，首次点击 pointerDown 再补一次。
    setBgmEnabled(this.save.bgmEnabled !== false);
    this.view = this.save.waterView === "under" ? "under" : "above";
    this.resize();
    this.seedBubbles(18);
    this.bindInput();
    this.loadArtwork();
    this.beginLoop();
  }

  loadSave() {
    const raw = readValue(SAVE_KEY, null);
    const save = emptySave();
    if (!raw || typeof raw !== "object") return mergeProgress(save, null);
    save.seenLookHint = !!raw.seenLookHint;
    save.bgmEnabled = raw.bgmEnabled !== false;
    save.coins = Math.max(0, Number(raw.coins) || 0);
    save.caught = raw.caught && typeof raw.caught === "object" ? { ...raw.caught } : {};
    if (raw.dev) save.dev = true;
    save.cleared = {};
    if (raw.cleared && typeof raw.cleared === "object") {
      for (const key of Object.keys(raw.cleared)) {
        const stars = Number(raw.cleared[key]) || 0;
        if (stars > 0) save.cleared[key] = Math.min(3, stars);
      }
    } else if (Number(raw.level) > 1) {
      const done = Math.min(LEVEL_COUNT, Math.floor(raw.level) - 1);
      for (let id = 1; id <= done; id += 1) save.cleared[id] = 1;
    }
    const open = unlockedThrough(save.cleared);
    const selected = Math.floor(Number(raw.selected) || Number(raw.level) || 1);
    save.selected = isLevelOpen(save.cleared, selected) ? selected : open;
    // 成长字段独立迁移：老存档没有装备/皮肤/任务时自动补齐默认值。
    return mergeProgress(save, raw);
  }

  persist() {
    writeValue(SAVE_KEY, this.save);
  }

  /**
   * 开发调试账号：一次性解锁全部海域/关卡、图鉴全开、发放 10 万金币，
   * 方便逐一试钓每种生物并查看它们在水里的特效、测试道具购买与使用。
   * 只有显式调用（网页 ?dev=1 或控制台 __game.devUnlockAll()）才会触发，
   * save.dev 标记会持久化，重复调用不会重复发币。正常玩家不受影响。
   */
  devUnlockAll() {
    const save = this.save;
    for (let id = 1; id <= LEVEL_COUNT; id += 1) save.cleared[id] = 3;
    for (const fish of FISH) save.caught[fish.id] = Math.max(1, Number(save.caught[fish.id]) || 0);
    if (!save.dev) {
      save.coins = Math.max(0, Number(save.coins) || 0) + 100000;
      save.dev = true;
    }
    this.persist();
    return { levels: LEVEL_COUNT, fish: FISH.length, coins: save.coins };
  }

  displayMetrics() {
    const info = globalThis.wx?.getWindowInfo?.() || globalThis.wx?.getSystemInfoSync?.() || null;
    if (info?.windowWidth && info?.windowHeight) {
      return { dpr: info.pixelRatio || 2, width: info.windowWidth, height: info.windowHeight };
    }
    const rect = this.canvas.getBoundingClientRect?.();
    return {
      dpr: globalThis.devicePixelRatio || 1,
      width: rect?.width || W,
      height: rect?.height || 760,
    };
  }

  resize() {
    const { dpr, width, height } = this.displayMetrics();
    this.pixelRatio = Math.min(Math.max(dpr, 1), 3);
    this.screenWidth = Math.max(1, width);
    this.screenHeight = Math.max(1, height);
    this.viewScale = this.screenWidth / W;
    this.H = this.screenHeight / this.viewScale;
    this.canvas.width = Math.max(1, Math.round(this.screenWidth * this.pixelRatio));
    this.canvas.height = Math.max(1, Math.round(this.screenHeight * this.pixelRatio));
    this.ctx.setTransform(this.pixelRatio * this.viewScale, 0, 0, this.pixelRatio * this.viewScale, 0, 0);
    this.ctx.imageSmoothingEnabled = true;
  }

  /**
   * 前景专用离屏画布：与屏幕同像素尺寸、同缩放变换，所以前景仍用 0..W / 0..H
   * 的逻辑坐标绘制，合成时可以 1:1 贴回主画布。只在转视角、需要分段揭示时才用。
   */
  prepareForegroundLayer() {
    if (!this._fgCanvas) this._fgCanvas = createCanvas();
    const layer = this._fgCanvas;
    const w = this.canvas.width;
    const h = this.canvas.height;
    if (layer.width !== w || layer.height !== h) {
      layer.width = w;
      layer.height = h;
    }
    const ctx = layer.getContext("2d");
    const scale = this.pixelRatio * this.viewScale;
    ctx.setTransform(scale, 0, 0, scale, 0, 0);
    ctx.imageSmoothingEnabled = true;
    ctx.clearRect(0, 0, W, this.H);
    return { layer, ctx };
  }

  safeTop() {
    let px = 18;
    try {
      const info = globalThis.wx?.getWindowInfo?.() || globalThis.wx?.getSystemInfoSync?.() || null;
      if (info?.safeArea?.top) px = info.safeArea.top;
      else if (info?.statusBarHeight) px = info.statusBarHeight + 6;
      const rect = globalThis.wx?.getMenuButtonBoundingClientRect?.();
      if (rect?.bottom && rect.bottom < this.screenHeight * 0.34) px = Math.max(px, rect.bottom + 6);
    } catch {
      px = 18;
    }
    if (!globalThis.wx) px = 16;
    return px / this.viewScale;
  }

  bindInput() {
    if (globalThis.wx) return;
    if (!this.canvas.addEventListener) return;
    this.canvas.addEventListener("pointerdown", (event) => {
      event.preventDefault();
      // 捕获指针：拖到画布外仍收得到 move/up，松手状态不会丢在画布外。
      // 否则 down 一直残留，鼠标回到画布时哪怕没按下，视角也会"自己跟着变"。
      try { this.canvas.setPointerCapture?.(event.pointerId); } catch { /* 老浏览器忽略 */ }
      this.pointerDown(event.clientX, event.clientY);
    });
    this.canvas.addEventListener("pointermove", (event) => {
      if (!this.down) return;
      this.pointerMove(event.clientX, event.clientY);
    });
    this.canvas.addEventListener("pointerup", (event) => {
      this.pointerUp(event.clientX, event.clientY);
    });
    this.canvas.addEventListener("pointercancel", () => this.cancelPointer());
    // 兜底：没拿到 pointer capture 时，画布外松手 / 窗口失焦也要清掉拖动状态。
    globalThis.addEventListener?.("pointerup", (event) => {
      if (this.down) this.pointerUp(event.clientX, event.clientY);
    });
    globalThis.addEventListener?.("blur", () => this.cancelPointer());
    // 桌面端用滚轮浏览图鉴/商店：没有它的话，鼠标用户会觉得「往下滑划不动」。
    this.canvas.addEventListener("wheel", (event) => {
      if (this.screen !== "book" && this.screen !== "shop") return;
      if (this.popup) return;
      event.preventDefault();
      const step = clamp(event.deltaY, -120, 120) * 0.9;
      if (this.screen === "book") {
        this.bookScroll = clamp(this.bookScroll + step, 0, this.bookMax);
      } else {
        this.shopScroll = clamp(this.shopScroll + step, 0, this.shopMax);
      }
    }, { passive: false });
    globalThis.addEventListener?.("resize", () => this.resize());
  }

  toLogical(rawX, rawY) {
    let x = rawX;
    let y = rawY;
    if (!globalThis.wx && this.canvas.getBoundingClientRect) {
      const rect = this.canvas.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) {
        x = (rawX - rect.left) * (this.screenWidth / rect.width);
        y = (rawY - rect.top) * (this.screenHeight / rect.height);
      }
    } else {
      if (x > this.screenWidth * 1.25) x /= this.pixelRatio;
      if (y > this.screenHeight * 1.25) y /= this.pixelRatio;
    }
    return { x: x / this.viewScale, y: y / this.viewScale };
  }

  pointerDown(rawX, rawY) {
    // 浏览器要求用户手势后才能播声音；这里每次点击补一次，sound.js 内部去重，
    // 已经播放时不会把音乐从头重来。
    if (this.save?.bgmEnabled !== false) startBgm();
    const point = this.toLogical(rawX, rawY);
    this.down = point;
    this.scrollKey = this.screen === "book" ? "bookScroll" : this.screen === "shop" ? "shopScroll" : "";
    this.downScroll = this.scrollKey ? this[this.scrollKey] : 0;
    this.dragged = false;
    // 首页、水面、水下都可以左右拖动环视（水下是 360° 全景带滚动）。
    const canLook = !this.popup && (this.screen === "home" || this.screen === "sea");
    this.lookDown = canLook ? { x: point.x, y: point.y, lookX: this.lookX, lookY: this.lookY } : null;
    if (this.screen === "sea" && !this.popup) {
      const id = this.pick(point.x, point.y);
      if (this.phase === "tug" && id === "cast") {
        this.holding = true;
        playClick();
      } else if (this.phase === "bite" && (id === "cast" || (this.hook
        && Math.hypot(point.x - this.hook.x, point.y - this.hook.y) < 76))) {
        // 咬钩后一次按住直接收线：旧版要【点一下开始博弈 → 松手 → 再按住】两步，
        // 因为 beginTug() 会把 holding 清零，手指第一次点下去根本不算收线。
        // 这里在按下时就开始 tug，并立刻把按住状态接回来，松手前持续收线。
        this.beginTug();
        this.holding = true;
      }
    }
  }

  pointerMove(rawX, rawY) {
    if (!this.down) return;
    const point = this.toLogical(rawX, rawY);
    if (this.lookDown) {
      const dx = point.x - this.lookDown.x;
      const dy = point.y - this.lookDown.y;
      if (Math.abs(dx) > 8 || Math.abs(dy) > 12) this.dragged = true;
      if (this.dragged) {
        // 水面和水下都是循环全景，lookX 可取模无限累加——拖到边界不卡住，
        // 能一直转圈看风景。全景贴图没就绪时水面仍是竖图有限平移，夹在 [-1,1]。
        const looping = this.view === "under" || (this.images?.pano_above?.width && this.images?.angler?.width);
        if (looping) {
          this.lookX = wrapLookX(this.lookDown.lookX + dx / W * 2.4);
        } else {
          this.lookX = clamp(this.lookDown.lookX + dx / W * 1.8, -1, 1);
        }
        this.lookY = clamp(this.lookDown.lookY + dy / this.H * 0.7, -0.5, 0.5);
        this.lookHintT = 1.6;
        if (!this.lookedOnce) {
          this.lookedOnce = true;
          this.save.seenLookHint = true;
          this.persist?.();
        }
      }
      return;
    }
    if (!this.scrollKey || this.popup) return;
    const dy = point.y - this.down.y;
    if (Math.abs(dy) > 8) this.dragged = true;
    const max = this.scrollKey === "bookScroll" ? this.bookMax : this.shopMax;
    const next = clamp(this.downScroll - dy, 0, max);
    // 记录最近一次位移，松手后做一点惯性，滑动手感更自然。
    this.scrollVel = next - this[this.scrollKey];
    this[this.scrollKey] = next;
  }

  pointerUp(rawX, rawY) {
    if (!this.down) return;
    const point = this.toLogical(rawX, rawY);
    const dragged = this.dragged;
    const looking = !!this.lookDown;
    this.down = null;
    this.lookDown = null;
    if (this.phase === "tug" && this.holding) {
      this.holding = false;
      return;
    }
    if (dragged) {
      // 拖拽松手后，把最后一小段位移转成惯性（看海拖拽不做列表惯性）。
      if (!looking) this.scrollGlide = this.scrollVel || 0;
      this.scrollVel = 0;
      return;
    }
    this.activate(point);
  }

  /** 指针取消 / 窗口失焦 / 触摸被系统打断时，把拖动状态一次清干净。 */
  cancelPointer() {
    this.down = null;
    this.lookDown = null;
    this.holding = false;
    this.dragged = false;
    this.scrollVel = 0;
  }

  loadArtwork() {
    const makeImage = globalThis.wx?.createImage
      ? () => wx.createImage()
      : typeof Image !== "undefined"
        ? () => new Image()
        : null;
    if (!makeImage) {
      this.missing = Object.keys(TEXTURE_FILES);
      return;
    }
    const names = Object.keys(TEXTURE_FILES);
    Promise.all(names.map((name) => new Promise((resolve) => {
      const image = makeImage();
      image.onload = () => {
        this.images[name] = image;
        resolve();
      };
      image.onerror = () => resolve();
      // web 端加资源版本戳：浏览器对同名贴图缓存很顽固，硬刷新也可能命中旧图
      // （如重画后的银白鱼/章鱼）。版本戳变更即强制重新拉取；微信小游戏走本地文件路径，不加查询串。
      const webVer = "20261231b";
      image.src = globalThis.wx ? TEXTURE_FILES[name] : `/${TEXTURE_FILES[name]}?v=${webVer}`;
    }))).then(() => {
      this.missing = names.filter((name) => !this.images[name]);
      if (this.missing.length === 0) this.screen = "home";
    });
  }

  seedBubbles(count) {
    this.bubbles = Array.from({ length: count }, () => this.makeBubble(true));
  }

  makeBubble(anywhere) {
    return {
      x: rand(12, W - 12),
      y: anywhere ? rand(0, this.H || 760) : (this.H || 760) + rand(0, 40),
      r: rand(2.2, 6.5),
      speed: rand(18, 42),
      drift: rand(0.6, 1.6),
      phase: rand(0, Math.PI * 2),
    };
  }

  beginLoop() {
    this.running = true;
    this.lastTime = nowMs();
    this.loopToken = (this.loopToken || 0) + 1;
    const token = this.loopToken;
    const step = (time) => {
      if (token !== this.loopToken) return;
      // 单帧异常绝不能中断动画循环：否则一次偶发错误就会让整页永久卡死。
      // 记录后照常重排下一帧，游戏继续运行。
      try {
        this.frame(time);
      } catch (err) {
        if (this.frameErrors < 5) console.error("[frame] 渲染异常已跳过:", err);
        this.frameErrors = (this.frameErrors || 0) + 1;
      }
      this.scheduleFrame(step);
    };
    this.scheduleFrame(step);
  }

  scheduleFrame(callback) {
    let fired = false;
    const timer = setTimeout(run, 32);
    function run(time) {
      if (fired) return;
      fired = true;
      clearTimeout(timer);
      callback(time || nowMs());
    }
    try {
      const raf = this.canvas.requestAnimationFrame
        ? this.canvas.requestAnimationFrame.bind(this.canvas)
        : globalThis.requestAnimationFrame;
      if (typeof raf === "function") raf((time) => run(time));
    } catch {
      // 定时器会继续画。
    }
  }

  frame(time) {
    const dt = clamp(((time || nowMs()) - this.lastTime) / 1000, 0, 0.05);
    this.lastTime = time || nowMs();
    this.update(dt);
    this.render();
  }

  update(dt) {
    this.time += dt;
    if (this.flash > 0) this.flash = Math.max(0, this.flash - dt);
    if (this.shake > 0) this.shake = Math.max(0, this.shake - dt);
    if (this.castAnim > 0) this.castAnim = Math.max(0, this.castAnim - dt);
    if (this.lookHintT > 0) this.lookHintT = Math.max(0, this.lookHintT - dt);
    if (this.ripple) {
      this.ripple.age += dt;
      if (this.ripple.age > 0.7) this.ripple = null;
    }
    // 抛竿落水的小水花：水滴受重力回落，短暂存在后清除。
    if (this.castSplash) {
      this.castSplash.age += dt;
      for (const d of this.castSplash.drops) {
        d.vy += 520 * dt;
        d.x += d.vx * dt;
        d.y += d.vy * dt;
      }
      if (this.castSplash.age > 0.6) this.castSplash = null;
    }
    if (this.snapFx) {
      this.snapFx.age += dt;
      if (this.snapFx.age > this.snapFx.dur) this.snapFx = null;
    }
    if (this.toast) {
      this.toast.life -= dt;
      if (this.toast.life <= 0) this.toast = null;
    }
    if (this.reaction) {
      this.reaction.life -= dt;
      if (this.reaction.life <= 0) this.reaction = null;
    }
    for (const id of Object.keys(this.itemT || {})) {
      if (this.itemT[id] > 0) this.itemT[id] = Math.max(0, this.itemT[id] - dt);
    }
    this.updateJumps(dt);
    if (this.popupDelay > 0) this.popupDelay = Math.max(0, this.popupDelay - dt);
    if (this.popup) {
      // 延迟期间不推进 age：安慰卡要等断线特效播完才计时，避免提前自动关闭。
      if (this.popupDelay <= 0) {
        // 通关弹窗没有自动关闭时间，但星级/金光特效需要 age 推进。
        this.popup.age += dt;
        if (this.popup.autoIn != null && this.popup.age >= this.popup.autoIn) this.continueRound();
      }
    }
    if (this.fade < 1) this.fade = Math.min(1, this.fade + dt / 0.55);
    // 松手后的惯性滑动（图鉴/商店）。
    if (this.scrollGlide && Math.abs(this.scrollGlide) > 0.4) {
      const key = this.screen === "book" ? "bookScroll" : this.screen === "shop" ? "shopScroll" : "";
      const max = key === "bookScroll" ? this.bookMax : key === "shopScroll" ? this.shopMax : 0;
      if (key) this[key] = clamp(this[key] + this.scrollGlide, 0, max);
      this.scrollGlide *= 0.9;
    } else {
      this.scrollGlide = 0;
    }
    for (const bubble of this.bubbles) {
      bubble.y -= bubble.speed * dt;
      bubble.x += Math.sin(this.time * bubble.drift + bubble.phase) * 8 * dt;
      if (bubble.y < -12) Object.assign(bubble, this.makeBubble(false));
    }
    // 水族馆自动轮播：停留一段时间就切到下一个海域展缸。
    if (this.screen === "farm" && !this.dexDetail) {
      this.farmAutoPageT += dt;
      if (this.farmAutoPageT > 12) {
        this.farmAutoPageT = 0;
        this.farmPage = (this.farmPage + 1) % AQUARIUM_SCENES.length;
      }
    }
    if (this.screen === "sea") this.updateSea(dt);
  }

  updateSea(dt) {
    // 鱼群是所有水下阶段共有的背景生态：开场挥竿、等待下一竿、咬钩、收线都要继续游动，
    // 否则画面像被暂停。上钩那条在 beginBite 已从鱼群里替换掉，由 drawHookedFish 独立表现。
    this.updateFish(dt);
    this.updateLegendVisitors(dt);
    this.updateShoals(dt);
    this.updatePredation(dt);
    // 弹窗打开时冻结钓鱼状态机，只让上面的生态动画继续游动。
    // beginSnap 会先 afterFishGone 把 phase 置回 idle，再挂上断竿卡片；
    // 旧版 update() 无条件推进 updateSea，idle 的 autoCastT 会继续累加，
    // 玩家还在看"鱼竿断了"卡片，背后已经自动抛钩——点"继续垂钓"又被
    // continueRound 重置成新一竿，钩和进度全对不上。通关/设置等弹窗同理。
    // snapFx 的气泡与断口回弹在 update() 里独立推进，不受这里影响。
    if (this.popup) return;
    if (this.phase === "intro") {
      this.introT += dt;
      // 出手时机跟着挥竿进度走：竿前挥到顶点（CAST_RELEASE）的那一刻才放钩，
      // 与 drawRod 用 castAnim 算出的角度严格同步，不会出现"竿已收势、钩才飞出"的错位。
      if (1 - this.castAnim / CAST_DUR >= CAST_RELEASE) this.beginCast();
      return;
    }
    if (this.phase === "idle") {
      this.autoCastT += dt;
      // 自动重抛先走一遍蓄力挥竿，和首次进海的动作一致。
      if (this.autoCastT >= 0.5) this.recast();
      return;
    }
    this.updateEscape(dt);
    this.updateDescent(dt);
    this.syncDepthLayer();
    if (this.phase === "casting") this.updateCast(dt);
    else if (this.phase === "dropping") this.updateDrop(dt);
    else if (this.phase === "waiting") this.updateWait(dt);
    else if (this.phase === "bite") this.updateBite(dt);
    else if (this.phase === "tug") this.updateTug(dt);
    else if (this.phase === "reeling") this.updateReelBack(dt);
    else if (this.phase === "landing") this.updateLanding(dt);
  }

  updateFish(dt) {
    const top = this.waterTop();
    const bottom = this.H - 80;
    // 分层鱼活在"一屏 + 整段下潜视差"的长水柱里，纵向上下都要超出当前屏幕：
    // 下潜时从下方屏外进、上方屏外出；收线时反过来。旧版只放宽上界、下界仍夹到
    // waterTop()，导致收线从上方进场的鱼被摁在浅水线，整群堆在画面顶部不继续下沉。
    const worldFloor = this.fishWorldFloor();
    const worldCeiling = this.fishWorldCeiling();
    for (const fish of this.fish) {
      fish.bob += dt;
      // 换层退场：鱼以【匀加速的小漂移】持续游出屏幕，全程与钩子视差同方向叠加。
      // 下潜时镜头往下、鱼相对往上从屏幕上侧退出；收线镜头往上、鱼相对往下退出。
      // 关键是漂移速度从 0 连续爬升（不是某时刻突然满速），并且一定会持续到出屏——
      // 这样既不会"某个时刻突然加速”，也不会停在屏内等超时淡出（那同样是突然消失）。
      // 旧实现用 1.4s 推 1.05 屏高的 smoothstep，速度从 -110 跳到 -400px/s（3.5 倍）。
      // 分层常驻鱼随视差连续穿屏：下潜相对上浮出上边缘、收线相对下沉出下边缘。
      // 不再有"换层那一刻加速拽走"的 exitOffset——那正是"消失时机不对"的根因。
      if (fish.layerCompensated && !fish.approaching) {
        const screenY = fish.y - (this.descentCam || 0) * FISH_PARALLAX;
        if (screenY < -FISH_EXIT_MARGIN || screenY > this.H + FISH_EXIT_MARGIN) {
          fish.gone = true;
          continue;
        }
      }
      if (fish.approaching) continue;
      // 被捕食者叼住的小鱼：位置由 updatePredation 接管，不再自己巡游。
      if (fish.swallowT !== undefined) continue;
      // 突发小鱼群：整群沿领头鱼同步游动，保持菱形编队，游出视野即离场。
      if (fish.role === "shoal" && !fish.panic) {
        fish.shoalAge += dt;
        // 被捕食者盯上的鱼群减速约 3/4：小鱼像受惊前的不安聚团，留在画面中央
        // 给大鱼冲入留出表演时间，而不是匀速游出视野让捕食发生在屏外。
        const cruise = fish.hunted ? fish.speed * 0.26 : fish.speed;
        if (this.view === "under") {
          fish.shoalLeadWorld = (fish.shoalLeadWorld + fish.dir * cruise * dt + LOOK_WORLD_W) % LOOK_WORLD_W;
          fish.worldX = (fish.shoalLeadWorld + fish.shoalOffset.dx * fish.dir + LOOK_WORLD_W) % LOOK_WORLD_W;
          fish.x = this.lookScreenX(fish.worldX);
        } else {
          fish.shoalLeadWorld = (fish.shoalLeadWorld + fish.dir * cruise * dt + LOOK_WORLD_W) % LOOK_WORLD_W;
          fish.x = fish.shoalLeadWorld + fish.shoalOffset.dx * fish.dir;
        }
        fish.y = clamp(fish.shoalY + Math.sin(this.time * 4 + fish.phase) * 3,
          fish.layerCompensated ? worldFloor : top,
          fish.layerCompensated ? worldCeiling : bottom);
        // 余量要盖住整群编队的拖尾（大体型群游物种展开后队尾离头鱼可达 170px），
        // 否则小鱼刚在屏幕外生成就被判出屏，玩家根本看不到"一群鱼游过来"。
        const out = this.view === "under" ? !this.lookIsVisible(fish.worldX, 340) : fish.x < -340 || fish.x > W + 340;
        if (fish.shoalAge > fish.shoalLife || out) fish.gone = true;
        continue;
      }
      // 受惊四散：捕食者冲入后小鱼朝各自方向加速逃开，不再维持编队。
      if (fish.panic) {
        fish.panic.age += dt;
        const boost = 2.4 * (1 - Math.min(1, fish.panic.age / 2.2));
        const dx = fish.panic.x * fish.speed * boost * dt;
        if (this.view === "under") {
          fish.worldX = ((fish.worldX ?? fish.x) + dx + LOOK_WORLD_W) % LOOK_WORLD_W;
          fish.x = this.lookScreenX(fish.worldX);
        } else {
          fish.x += dx;
        }
        fish.y = clamp(fish.y + fish.panic.y * fish.speed * boost * dt,
          fish.layerCompensated ? worldFloor : top,
          fish.layerCompensated ? worldCeiling : bottom);
        fish.dir = fish.panic.x >= 0 ? 1 : -1;
        const out = this.view === "under" ? !this.lookIsVisible(fish.worldX, 340) : fish.x < -340 || fish.x > W + 340;
        if (fish.panic.age > 2.2 || out) fish.gone = true;
        continue;
      }
      const spec = swimSpec(fish.def.colorKey);
      // 不同生物有不同的推进节奏：鱼匀速巡游、水母一鼓一停、甲壳类一顿一顿横行、海马缓慢摇曳。
      let speed = fish.speed;
      let amp = 8;
      let freq = 1.6;
      let jellyStep = null;
      if (spec.style === "jelly") {
        // 真实水母：伞缘快速收缩喷水→向前上方窜一下，伞缓慢舒张→靠惯性继续滑行并缓缓下沉。
        // 速度经过低通滤波（水阻力），所以是"窜—滑—停"的飘逸轨迹，不是每帧被相位硬拉。
        const jp = jellyPulse(fish.bob * 1.25 + fish.phase);
        const jet = Math.max(0, (jp.thrust - 0.32) / 0.68);
        const current = Math.sin(this.time * 0.43 + fish.phase * 1.7) * 0.20
          + Math.sin(this.time * 0.17 + fish.phase * 0.6) * 0.13;
        const vx = fish.dir * fish.speed * (0.18 + jet * 0.62 + current);
        const vy = -jp.rise * 14 + Math.sin(this.time * 0.52 + fish.phase * 1.9) * 4.5;
        const k = Math.min(1, dt * 3.0);
        fish.jellyVX = (fish.jellyVX ?? fish.dir * fish.speed * 0.3) * (1 - k) + vx * k;
        fish.jellyVY = (fish.jellyVY ?? 0) * (1 - k) + vy * k;
        fish.jellyLean = clamp(fish.jellyVX / Math.max(1, fish.speed) * 0.13, -0.17, 0.17);
        fish.jellyRise = jp.rise;
        jellyStep = fish.jellyVX * dt;
        amp = 0; freq = 0;
      } else if (spec.style === "crawl") {
        const step = Math.sin(this.time * 4 + fish.phase);
        speed = fish.speed * (0.55 + Math.max(0, step) * 0.85); // 螯足划一下走一步
        amp = 4; freq = 2.2;
      } else if (spec.style === "seahorse") {
        speed = fish.speed * (0.7 + Math.sin(this.time * 5 + fish.phase) * 0.3);
        amp = 6; freq = 1.1;
      } else if (spec.style === "turtle") {
        speed = fish.speed * (0.8 + Math.sin(this.time * 5.2 + fish.phase) * 0.2);
        amp = 3; freq = 1;
      } else if (spec.style === "dragon") {
        amp = 5; freq = 1.2;
      } else if (spec.style === "marine") {
        // 大型海洋生物：缓慢巡游，身体随尾鳍摆动轻微起伏，不碎抖。
        amp = 4; freq = 0.7;
      } else if (spec.style === "ray") {
        // 鳐类靠胸鳍扇动滑行，整体上下起伏更明显一点。
        amp = 10; freq = 0.9;
      }
      if (this.view === "under") {
        // 水下：鱼在世界带上巡游，屏幕坐标只是投影。相机不动时和原来一样；
        // 玩家转头时 lookCamX 变化，同一批鱼会整体滑过视野，另一方向的鱼游进来。
        let step = jellyStep ?? fish.dir * speed * dt;
        // 斜向入场的鱼横向由 entryGlide 驱动（见下方 baseY 插值处），
        // 这里跳过 slotTargetX/patrolAnchor 的横向接管，避免两套逻辑抢同一个 worldX。
        if (fish.entryGlide && fish.entryGlide.fromX != null) {
          step = 0;
        } else if (fish.slotTargetX != null) {
        // 换层/补鱼时漂出视野的分层鱼有个目标槽位，按巡游速度平滑游回来，
        // 不瞬移（换层整群横跳就是"画面重置"的观感）。到达后清除目标恢复自由巡游。
          let delta = (fish.slotTargetX - fish.worldX + LOOK_WORLD_W) % LOOK_WORLD_W;
          if (delta > LOOK_WORLD_W / 2) delta -= LOOK_WORLD_W;
          const glide = Math.sign(delta) * Math.min(Math.abs(delta), speed * 1.4 * dt);
          if (Math.abs(delta) < 2) {
            fish.slotTargetX = null;
          } else {
            step = glide;
            // 朝向与槽位一致时把鱼头转过来，避免倒着游回视野。
            if (Math.abs(glide) > 0.01) fish.dir = Math.sign(delta);
          }
        } else if (fish.patrolAnchor != null) {
          // 停钩/咬钩的常驻鱼守住各自槽位：围绕锚点做缓慢的小幅巡游，
          // 不再清空槽位后单方向漂走（那条路会让鱼在等待期挤回画面中间）。
          // 幅度控制在相邻槽位间距的 1/3 内，鱼看着在游但整体分布始终均匀。
          const sway = Math.sin(this.time * 0.6 + fish.phase) * (fish.patrolSpan ?? W * 0.15);
          const target = fish.patrolAnchor + sway;
          let delta = (target - fish.worldX + LOOK_WORLD_W) % LOOK_WORLD_W;
          if (delta > LOOK_WORLD_W / 2) delta -= LOOK_WORLD_W;
          const glide = Math.sign(delta) * Math.min(Math.abs(delta), speed * 0.6 * dt);
          step = glide;
          if (Math.abs(glide) > 0.01) fish.dir = Math.sign(delta);
        }
        fish.worldX = (fish.worldX + step + LOOK_WORLD_W) % LOOK_WORLD_W;
        fish.x = this.lookScreenX(fish.worldX);
        if (fish.visitor && fish.role === "visitor") {
          // 限时访客：先从画面外游入，进过视野后才允许判定离场；
          // 余量收紧到 50，避免新旧两条大稀客同时卡在边缘同框。
          if (this.lookIsVisible(fish.worldX, 20)) fish.entered = true;
          if (fish.entered && !this.lookIsVisible(fish.worldX, 50)) fish.gone = true;
        }
        if (fish.passing) {
          // 路过鱼：匀速横穿目标水层，游进过视野再游出另一侧才离场；
          // 离场不触发一换一补位（它是生态事件，不是常驻鱼）。
          if (this.lookIsVisible(fish.worldX, 20)) fish.entered = true;
          if (fish.entered && !this.lookIsVisible(fish.worldX, 60)) fish.gone = true;
        }
      } else {
        fish.x += jellyStep ?? fish.dir * speed * dt;
        if (fish.visitor && fish.role === "visitor") {
          // 限时访客：巡游一趟游出屏幕就离场，不再从另一侧循环回来霸屏。
          if (fish.x >= 0 && fish.x <= W) fish.entered = true;
          if (fish.entered && (fish.x > W + 50 || fish.x < -50)) fish.gone = true;
        } else {
          if (fish.dir > 0 && fish.x > W + 90) fish.x = -90;
          if (fish.dir < 0 && fish.x < -90) fish.x = W + 90;
        }
      }
      // 边缘游入的补鱼：把世界 y 从屏外起点平滑带到目标水层。
      // 相机静止时没有视差推鱼，没有这段过渡鱼就会停在外永远进不来；
      // 直接把起点放到屏内又会变成"凭空出现"，所以必须走连续插值。
      if (fish.entryGlide) {
        const glide = fish.entryGlide;
        glide.t += dt;
        const gp = clamp(glide.t / glide.dur, 0, 1);
        const ge = gp * gp * (3 - 2 * gp);
        fish.baseY = glide.fromY + (glide.toY - glide.fromY) * ge;
        if (fish.jellyHomeY !== undefined) fish.jellyHomeY = fish.baseY;
        // 横向同步斜切：入场时 x 也走同一条缓动曲线，从屏外侧滑向目标槽位，
        // 鱼头朝横移方向（makeFish 已按 side 设 dir）。这样入场轨迹是斜线，
        // 不再是"x 钉死、y 笔直上浮"——目标区不会再看到一排鱼垂直升降。
        if (glide.fromX != null && this.view === "under") {
          let dx = (glide.targetX - glide.fromX + LOOK_WORLD_W) % LOOK_WORLD_W;
          if (dx > LOOK_WORLD_W / 2) dx -= LOOK_WORLD_W;
          fish.worldX = (glide.fromX + dx * ge + LOOK_WORLD_W) % LOOK_WORLD_W;
          fish.x = this.lookScreenX(fish.worldX);
        } else if (glide.fromX != null) {
          fish.x = glide.fromX + (glide.targetX - glide.fromX) * ge;
        }
        if (gp >= 1) {
          fish.entryGlide = null;
          // 入场到位后把世界 x 对齐到目标槽位，交给后续巡游逻辑接管。
          if (glide.fromX != null && this.view === "under") {
            fish.worldX = glide.targetX;
            fish.x = this.lookScreenX(fish.worldX);
          }
        }
      }
      if (spec.style === "jelly") {
        // 竖直方向同样走"喷射—惯性—缓降"：积分速度并有极弱的回中力，
        // 水母会在自己的水层里慢慢上下兜圈，不会被相位硬拽成机械正弦。
        if (fish.jellyHomeY === undefined) fish.jellyHomeY = fish.baseY;
        const nextY = fish.y + (fish.jellyVY ?? 0) * dt;
        // 分层鱼的 baseY 含固定视差行程，允许待在一屏之外等待镜头下沉；
        // 普通鱼仍夹在常规水层，不会游出水面。
        const floor = fish.layerCompensated ? worldFloor : top;
        const ceiling = fish.layerCompensated ? worldCeiling : bottom;
        fish.y = clamp(nextY + (fish.jellyHomeY - nextY) * Math.min(1, dt * 0.32), floor, ceiling);
      } else {
        // 分层鱼 baseY 含视差行程（还可能从屏幕外进场），上下都放宽到整条世界水柱；
        // 普通鱼仍夹在常规水层，不会游出水面。
        const floor = fish.layerCompensated ? worldFloor : top;
        const ceiling = fish.layerCompensated ? worldCeiling : bottom;
        // 分层鱼再叠一层慢速上下巡游，让同层鱼错落游动，不像静止的队列。
        const drift = fish.spreadLayer !== null && fish.spreadLayer !== undefined
          ? Math.sin(fish.bob * 0.42 + fish.phase * 1.7) * 16 : 0;
        fish.y = clamp(fish.baseY + Math.sin(fish.bob * freq + fish.phase) * amp + drift, floor, ceiling);
      }
    }
    // 离场的稀客移出鱼群，并补一条常驻小鱼维持密度；小鱼群/捕食表演离场不补位，
    // 它们是额外的生态事件，补位会让水里越钓越挤。
    if (this.fish.some((fish) => fish.gone && !fish.approaching)) {
      const leaving = this.fish.filter((fish) => fish.gone && !fish.approaching);
      this.fish = this.fish.filter((fish) => !(fish.gone && !fish.approaching));
      // 分层【常驻】鱼出屏：从运动来向的屏幕外补一条同层鱼，维持连续穿屏的鱼流。
      // 关键：必须同时限定 role === "community"。水下饵鱼群（role=shoal）为了随视差
      // 穿屏也带 layerCompensated，但它是一次性生态事件，游过即离场。旧版只看
      // layerCompensated，把整群 12 条饵鱼当常驻鱼一换一补成 12 条永不离场的 community，
      // 于是画面里的鱼越钓越多、钓一会儿就堆满（用户反复反馈"一瞬间出现很多鱼"的根因）。
      // 路过鱼 role="passing"，不计入常驻鱼的一换一补位，游过即走、不堆积。
      const layered = leaving.filter((fish) => fish.layerCompensated
        && fish.role === "community" && !fish.passing).length;
      // 只有限时访客离场才走 addSchool 维持密度；小鱼群/捕食表演离场不补位，
      // 否则每次饵鱼群退场都会净增常驻鱼，越钓越挤。
      const visitors = leaving.filter((fish) => fish.role === "visitor"
        && !fish.layerCompensated).length;
      const others = visitors;
      const layer = this.activeFishLayer >= 0
        ? this.activeFishLayer : layerOfRatio(this.underwaterDepthRatio());
      const used = this.communityUsed(this.fish.filter((fish) => !fish.approaching));
      // 镜头停住（waiting/bite，cam 不再变化）时鱼不会随视差移动：
      // 旧版此时直接 fillView 把鱼铺进可见屏，玩家看到的就是"凭空出现"。
      // 改为 fromEdge 从屏外起步 + entryGlide 游入，密度照旧维持但过程连续。
      const settled = ["waiting", "bite"].includes(this.phase);
      const fresh = [];
      for (let i = 0; i < layered; i += 1) {
        const def = this.communityFishForLayer(layer, used);
        used.set(def.id, (used.get(def.id) || 0) + 1);
        const fish = this.makeFish(false, {
          def, layer, layerFade: 1,
          ...(settled ? { fromEdge: true, horizontalOnly: true } : { enterEdge: true }),
          extra: { visitor: false, role: "community" },
        });
        this.fish.push(fish);
        fresh.push(fish);
      }
      // 一次性补多条（镜头归零整群重铺）时用整屏均匀槽位重排，避免落在同一 worldX
      // 竖着叠成一列。但一换一补的【单条】绝不能套槽位：spreadSlot(0,1)=0.5 会把
      // 每条新鱼都钉在相机正中央，连续补鱼就全挤屏幕中间（用户截图"上升还是居中"）。
      // makeFish 对 enterEdge/fromEdge 已按 rand(-W*0.5, W*0.5) 撒好横向位置，单条时保留它。
      if (fresh.length > 1) {
        const camX = this.lookCamX();
        fresh.forEach((fish, i) => {
          const slot = spreadSlot(i, fresh.length);
          const worldX = (camX + (slot - 0.5) * W * FISH_X_SPREAD + LOOK_WORLD_W) % LOOK_WORLD_W;
          fish.worldX = worldX;
          fish.x = this.lookScreenX(worldX);
        });
      }
      for (let i = 0; i < others; i += 1) this.addSchool(1);
    }
  }

  /** 当前海域可出现的大稀客池（稀有 + 传说 + 神话）。 */
  legendPool() {
    return fishForSea(this.levelDef.sea).filter(isBigVisitor);
  }

  /**
   * 大稀客的"限时访客"节奏：稀有/传说/神话同走一条低频通道，冷却按稀有度分级。
   * 同屏最多一条，游出视野即离场。小鱼才是海里的常态，大生物只在特定时机短暂路过。
   * 注意：钓获判定不走这里——咬钩品种仍由 pickFish 决定，商店概率与装备加成保持原样。
   */
  updateLegendVisitors(dt) {
    this.legendCooldown -= dt;
    if (this.legendCooldown > 0) return;
    if (this.fish.some((fish) => fish.role === "visitor" && !fish.gone && !fish.approaching)) {
      this.legendCooldown = 3;
      return;
    }
    // 浅水段只放浅海大生物，深渊/神话留到对应水层；否则深水稀客钉在浅水层很假。
    const pool = this.view === "under"
      ? fishForSea(bandSeaForLayer(this.levelDef.sea, layerOfRatio(this.underwaterDepthRatio())))
        .filter(isBigVisitor)
      : this.legendPool();
    if (!pool.length) {
      this.legendCooldown = 8;
      return;
    }
    const tier = rollVisitorTier();
    const def = pickVisitorDef(pool, tier);
    if (!def) {
      this.legendCooldown = 8;
      return;
    }
    // 水下大稀客也必须活在同一条世界水柱里。旧路径用 makeFish 的默认屏幕坐标，
    // 它们不参与视差：下潜时钩往下走、龙/章鱼却钉在浅水屏幕位置，收线时背景
    // 退回浅水它们还在原地，看起来就是"鱼全跑到浅水区"。改成按当前水层选种、
    // 从运动来向的屏外进场，随镜头视差反向穿屏。
    let opts = { def, visitor: true, role: "visitor" };
    if (this.view === "under") {
      const layer = layerOfRatio(this.underwaterDepthRatio());
      opts = {
        ...opts,
        layer,
        layerFade: 1,
        ...(["waiting", "bite"].includes(this.phase) ? { fromEdge: true } : { enterEdge: true }),
      };
    }
    const visitor = this.makeFish(true, opts);
    visitor.speed = def.speed * rand(0.86, 1.14) * (W / 750);
    this.fish.push(visitor);
    const [lo, hi] = ECOLOGY.visitorCooldown[tier] || ECOLOGY.visitorCooldown.rare;
    this.legendCooldown = rand(lo, hi);
  }

  /**
   * 突发小鱼群：每隔 7–13 秒从一侧涌入 5–8 条同种小鱼，菱形编队游过视野后离场。
   * 这是"真实海洋里突然出现一群小鱼"的背景生态，不参与咬钩判定（不是鱼竿的目标）。
   */
  updateShoals(dt) {
    this.shoalCooldown -= dt;
    if (this.shoalCooldown > 0) return;
    this.shoalCooldown = rand(...ECOLOGY.shoalInterval);
    // 鱼群用图鉴外的极小饵鱼：图鉴小鱼也有 120px+，凑一起只是"一堆普通鱼"，
    // 换成 40px 饵鱼群，大鱼冲进来时才有真实的体型压迫感。
    const def = pickBaitfish(this.levelDef.sea);
    if (!def) return;
    const count = Math.round(rand(...ECOLOGY.shoalCount));
    const id = (this.shoalId += 1);
    // 游向必须跟贴图头朝向一致：带 faceRight 的物种若随机给反向 dir，
    // 绘制层不会翻转贴图，就会看到整群倒着从屏幕闪过去。
    const facing = isDirectionalSwimmer(def.colorKey) ? (def.faceRight !== false ? 1 : -1) : 0;
    const dir = facing || (Math.random() < 0.5 ? 1 : -1);
    const top = this.waterTop() + 46;
    const bottom = Math.max(top + 40, this.H - 190);
    // 水下鱼群也用"当前相机可见屏对应的世界 y"，绘制时统一减 fishScroll。
    // 旧版 centerY 是屏幕坐标、又不参与视差，镜头下潜/上浮时整群饵鱼钉在原地，
    // 和周围分层鱼反向穿屏的观感完全冲突。
    const scrollY = this.view === "under" ? (this.descentCam || 0) * FISH_PARALLAX : 0;
    const centerY = scrollY + rand(top, bottom);
    const underLayer = this.view === "under" ? layerOfRatio(this.underwaterDepthRatio()) : null;
    const camX = this.lookCamX();
    // 头鱼贴着视野边缘入场（旧版在屏外 90px，编队尾部更远，还没游进来就被捕食清场了）。
    const leadWorld = camX + (dir > 0 ? -(W / 2 + 24) : W / 2 + 24);
    const life = rand(...ECOLOGY.shoalLife);
    const group = [];
    const spread = shoalSpread(def);
    for (let i = 0; i < count; i += 1) {
      const raw = shoalOffset(i, count, def);
      // 饵鱼极小，编队同步收缩成紧密的一团，避免散成一条长线。
      const off = { dx: raw.dx * spread, dy: raw.dy * spread };
      const worldX = (leadWorld + off.dx * dir + LOOK_WORLD_W) % LOOK_WORLD_W;
      const y = clamp(centerY + off.dy, top, bottom);
      const fish = this.makeFish(true, {
        def,
        visitor: true, // 小鱼群游过即离场，不循环回来
        role: "shoal",
        extra: {
          shoalId: id,
          shoalIndex: i,
          shoalLife: life,
          shoalAge: 0,
          shoalDir: dir,
          shoalLeadWorld: leadWorld,
          shoalOffset: off,
          shoalY: y,
          dir,
          speed: def.speed * rand(0.94, 1.08) * (W / 750),
          worldX,
          x: this.view === "under" ? this.lookScreenX(worldX) : (dir > 0 ? off.dx - 24 : W - off.dx + 24),
          baseY: y,
          y,
          layerCompensated: this.view === "under",
          spreadLayer: underLayer,
        },
      });
      group.push(fish);
      this.fish.push(fish);
    }
    // 一部分小鱼群会引来捕食者：这是海里的真实关系，不是每条鱼都孤独巡游。
    if (group.length && Math.random() < ECOLOGY.shoalPredationChance) {
      this.startPredation(id, group);
    }
  }

  /** 捕食表演：大稀客从鱼群后方加速冲入，小鱼四散、一条被吞；纯演出，不改钓获判定。 */
  startPredation(shoalId, group) {
    if (this.predation) return;
    const pool = this.view === "under"
      ? fishForSea(bandSeaForLayer(this.levelDef.sea, layerOfRatio(this.underwaterDepthRatio())))
      : fishForSea(this.levelDef.sea);
    let def = pickPredatorDef(pool);
    // 浅海/珊瑚礁没有本地捕食者时，让大白鲨短暂游进近岸觅食——
    // 真实海洋里鲨鱼确实会进入浅水追猎小鱼，比让神话精灵吞小鱼可信得多。
    if (!def) def = pickPredatorDef(FISH.filter((fish) => fish.id === "shark"));
    if (!def) return;
    const lead = group[0];
    const dir = lead.shoalDir || lead.dir || 1;
    const target = {
      worldX: lead.worldX ?? lead.x,
      y: lead.shoalY ?? lead.y,
    };
    const victim = group[Math.floor(Math.random() * group.length)];
    // 捕食表演必须发生在玩家看得见的画面中央：先挂起(active=false)，
    // 等领头小鱼游进屏幕中央区间才激活。否则旧版在鱼群刚从屏外生成时就计时，
    // 2.8~3.8 秒后冲入时整群还在屏外，玩家永远看不到"大鱼吃小鱼"。
    const startWorld = (target.worldX - dir * 120 + LOOK_WORLD_W) % LOOK_WORLD_W;
    this.predation = {
      def,
      shoalId,
      victim,
      dir,
      target,
      active: false,
      wait: 0,
      t: 0,
      dur: rand(...ECOLOGY.predationDur),
      stage: "approach",
      scared: false,
      swallowed: false,
      swallowAt: 0,
      worldX: startWorld,
      x: this.view === "under" ? this.lookScreenX(startWorld) : (dir > 0 ? -120 : W + 120),
      y: clamp(target.y + rand(-30, 30),
        this.view === "under" ? this.fishWorldFloor() : this.waterTop() + 30,
        this.view === "under" ? this.fishWorldCeiling() : this.H - 130),
      phase: rand(0, Math.PI * 2),
      speed: def.speed * rand(0.9, 1.1) * (W / 750),
    };
  }

  /** 推进捕食三段：追近 → 冲入 → 四散；到时清掉被吞的小鱼与整群。 */
  updatePredation(dt) {
    const p = this.predation;
    if (!p) return;
    // 挂起态：领头小鱼还没游到画面中央，先原地等待（不计时、不绘制捕食者）。
    // 一旦进入中央区间就激活，并把整群标记为"被盯上"减速聚团，留在视野里演完。
    if (!p.active) {
      p.wait += dt;
      const lead = this.fish.find((f) => f.shoalId === p.shoalId && !f.gone);
      if (!lead) { this.predation = null; return; }
      const sx = this.lookScreenX(lead.worldX ?? lead.x);
      const inView = this.view === "under"
        ? sx > W * 0.28 && sx < W * 0.72
        : sx > W * 0.24 && sx < W * 0.76;
      // 等太久（鱼群没游进来/已游走）就放弃这次捕食，避免捕食者滞留在屏外。
      if (p.wait > 9) { this.predation = null; return; }
      if (!inView) return;
      p.active = true;
      p.t = 0;
      const aimX = lead.worldX ?? lead.x;
      p.target = { worldX: aimX, y: lead.shoalY ?? lead.y };
      // 捕食者从鱼群正后方 150px 冲入，激活瞬间就贴着鱼群，strike 时在画面中央咬到。
      const entry = (aimX - p.dir * 150 + LOOK_WORLD_W) % LOOK_WORLD_W;
      p.worldX = entry;
      p.x = this.view === "under" ? this.lookScreenX(entry) : (p.dir > 0 ? entry - 150 : entry + 150);
      p.y = clamp((lead.shoalY ?? lead.y) + rand(-26, 26),
        this.view === "under" ? this.fishWorldFloor() : this.waterTop() + 30,
        this.view === "under" ? this.fishWorldCeiling() : this.H - 130);
      // 被捕食的鱼群减速聚团、延长在场时间，保证整段表演都在视野内看得到。
      for (const fish of this.fish) {
        if (fish.shoalId === p.shoalId) {
          fish.hunted = true;
          fish.shoalLife = Math.max(fish.shoalLife, fish.shoalAge + p.dur + 1.2);
        }
      }
    }
    p.t += dt;
    const t = clamp(p.t / p.dur, 0, 1);
    p.stage = predationStage(t);
    const lead = this.fish.find((f) => f.shoalId === p.shoalId && !f.gone) || null;
    const aimX = lead ? (lead.worldX ?? lead.x) : p.target.worldX;
    // 追近阶段用缓入曲线：先慢慢逼近，strike 瞬间加速冲进去。
    const chase = predationEase(t / 0.62);
    // 追近阶段留在鱼群后方一大截慢慢逼近，strike 突然贴到鱼群身上并略微越过，
    // 才有"加速扑进去咬住一条"的冲击感；匀速平移看着像两张贴图一起飘。
    const lag = p.stage === "approach"
      ? (1 - chase * 0.42) * (W / 2 + 80)
      : -30 * clamp((t - 0.45) / 0.17, 0, 1);
    const desired = (aimX - p.dir * lag + LOOK_WORLD_W) % LOOK_WORLD_W;
    const follow = p.stage === "strike" ? Math.min(1, dt * 12) : Math.min(1, dt * 2.4);
    // 必须用带符号的最短环形位移：lookWorldDist 只给无符号距离，直接相加会让
    // dir=-1 的捕食者始终往正方向滑——鲨鱼头朝左却向右冲，就是"倒退着快速闪过"。
    let delta = (desired - p.worldX + LOOK_WORLD_W) % LOOK_WORLD_W;
    if (delta > LOOK_WORLD_W / 2) delta -= LOOK_WORLD_W;
    p.worldX = (p.worldX + delta * follow + LOOK_WORLD_W) % LOOK_WORLD_W;
    p.x = this.view === "under" ? this.lookScreenX(p.worldX) : p.x + p.dir * p.speed * dt * (0.5 + chase * 2.2);
    p.y += ((lead ? (lead.shoalY ?? lead.y) : p.target.y) - p.y) * Math.min(1, dt * (p.stage === "strike" ? 4 : 1.4));

    // 冲入瞬间：先让整群受惊四散；等捕食者真的贴到鱼群，才叼住其中一条缩进去。
    if (p.stage === "strike" && !p.scared) {
      p.scared = true;
      const group = this.fish.filter((f) => f.shoalId === p.shoalId && !f.gone);
      group.forEach((fish, i) => {
        const v = panicVector(i, group.length);
        fish.panic = { x: v.x, y: v.y, age: 0 };
      });
    }
    if (p.scared && !p.swallowed && p.victim && this.fish.includes(p.victim)
      && Math.abs(lookWorldDist(p.worldX, aimX, LOOK_WORLD_W)) < 70) {
      p.swallowed = true;
      p.swallowAt = t;
    }
    if (p.swallowed && p.victim) {
      const v = p.victim;
      v.x = p.x - p.dir * 8;
      v.y = p.y + 6;
      v.swallowT = clamp((t - (p.swallowAt ?? 0.55)) / 0.4, 0, 1);
    }
    if (t >= 1) {
      this.fish = this.fish.filter((f) => f.shoalId !== p.shoalId && f !== p.victim);
      this.predation = null;
    }
  }

  updateCast(dt) {
    this.castT += dt;
    const t = Math.min(1, this.castT / this.castDur);
    const eased = 1 - (1 - t) * (1 - t);
    this.hook.x = lerp(this.castFrom.x, this.castTo.x, eased);
    this.hook.y = lerp(this.castFrom.y, this.castTo.y, eased);
    if (t >= 1) {
      // 落水瞬间的小水花+涟漪：水面抛投的真实反馈（水下不触发）。
      if (this.view === "above") {
        this.ripple = { x: this.hook.x, y: this.hook.y, age: 0 };
        this.castSplash = { x: this.hook.x, y: this.hook.y, age: 0, drops: [] };
        for (let i = 0; i < 10; i += 1) {
          this.castSplash.drops.push({
            x: this.hook.x + rand(-9, 9),
            y: this.hook.y,
            vx: rand(-70, 70),
            vy: rand(-150, -55),
            r: rand(1.6, 3.6),
          });
        }
      }
      this.beginDrop();
    }
  }

  /**
   * 钩落水后立刻切到水下：水面上只留一瞬水花，随后镜头跟着钩沉入水里。
   * 目标水层由这次准备钓的鱼决定，钩一路沉到本海域最底层。
   */
  beginDrop() {
    const surface = this.surfaceY(true);
    // 水面落点的水花/涟漪先留在上面一帧，切镜后在水下顶部重新爆一次入水花。
    this.ripple = { x: this.hook.x, y: surface, age: 0 };
    this.castSplash = { x: this.hook.x, y: surface, age: 0, drops: [] };
    for (let i = 0; i < 10; i += 1) {
      this.castSplash.drops.push({
        x: this.hook.x + rand(-9, 9),
        y: surface,
        vx: rand(-70, 70),
        vy: rand(-150, -55),
        r: rand(1.6, 3.6),
      });
    }
    // 录像式切镜：不写存档，玩家下次进关仍从自己习惯的水面视角开始。
    this.setView("under", true, true);
    // 水下是"镜头跟着钩"的正视构图：鱼线必须从画面正中垂下。
    // 抛竿落点（水面点击处）只属于水面那一下，切到水下后把钩归到中线，
    // 否则线会贴着右侧视角按钮，既不好看也挡住咬钩演出。
    this.hook.x = W / 2;
    const entryY = this.waterTop() - 18;
    this.hook.y = entryY;
    // 每一竿都从明亮的水面重新开始：清掉上一竿残留的镜头位移与微粒，
    // 否则连续抛竿时背景会直接停在深处，看不到"从有光到变黑"的下潜过程。
    this.descentCam = 0;
    this.descentMotes = [];
    // 每竿从浅层生态重新往下换：activeFishLayer=-1 保证首次 sync 会换上第 0 层鱼。
    this.activeFishLayer = -1;
    this.ripple = { x: this.hook.x, y: entryY + 12, age: 0 };
    this.castSplash = { x: this.hook.x, y: entryY + 12, age: 0, drops: [] };
    for (let i = 0; i < 8; i += 1) {
      this.castSplash.drops.push({
        x: this.hook.x + rand(-14, 14),
        y: entryY + 12,
        vx: rand(-60, 60),
        vy: rand(-120, -40),
        r: rand(1.4, 3.2),
      });
    }
    const sea = this.levelDef.sea;
    const effects = speciesEffects(this.save, activeItems(this));
    let catchDef = pickFish(this.levelDef.id, effects);
    // 钩停在最底层，咬钩目标也应该是这片水层的鱼；继续用 pickFish 抽，
    // 保证稀有/装备加成仍走同一个概率真源，只是不在半水抓浅层鱼。
    for (let i = 0; i < 12 && catchDef && !fishLayers(catchDef, sea).includes(DEPTH_LAYERS - 1); i += 1) {
      catchDef = pickFish(this.levelDef.id, effects);
    }
    this.dropPlan = planDrop(sea, catchDef);
    const top = this.waterTop() + 36;
    // 目标点固定在本海域最底层 H-232：给底部按钮留出空间，
    // 钩子一路沉到底才停，沿途浅/中/深三层生态依次换场。
    const bottom = this.H - 232;
    this.dropPlan.targetY = depthToY(this.dropPlan.ratio, top, bottom);
    this.dropT = 0;
    // 下沉时长按海域深度递增：浅海→珊瑚→近海→暮光→午夜深渊→幽暗海沟越来越长，
    // 越深的水柱滚得越久，才撑得起各海域真实的深度尺度。
    this.dropDur = dropDuration(sea, this.dropPlan.ratio);
    // 【保持下落速度 + 加长下落时间】用户要的是"维持当前下沉速度、只把过程拉长"，
    // 不是"放慢动作"。旧实现把 descentCam 绑死在 hook.y 上（descentCam = hook.y - 水面），
    // 屏幕行程固定 ~400px；只拉长时长而不放大行程，视差/微粒速度就被摊薄，看着像慢动作。
    // 正解：世界滚动总量 dropSpan 按【保持原速】反推——基准 1.9s 走完 baseSpan，
    // 现在 dropDur 秒就走 baseSpan * (dropDur / 1.9)，视差速度恒定（原速）只是滚得更久更远
    // = 水更深。钩子本身始终走完入水点→targetY 的屏幕行程，明显往下掉。
    this.baseSpan = Math.max(1, bottom - (this.waterTop() - 18));
    this.dropSpan = this.baseSpan * (this.dropDur / REF_DROP_DUR);
    // 所有海域启用"加长水柱"的镜头推进；下潜用放大行程，
    // 咬钩进入上升时会把水柱压缩回与钩子上浮同尺度（见 compactAscentWorld）。
    this.longDive = true;
    this.worldCompacted = false;
    this.dropTrail = [];
    this.phase = "dropping";
    this.flash = Math.max(this.flash, 0.12);
  }

  /**
   * 下沉镜头：只在钩子真正往下掉的那段时间推进，结束停在当前深度。
   * descentCam 是"镜头往下游了多少"，绘制时把微粒/光柱按这个量上移，
   * 鱼群再叠加一点视差，画面看起来就是镜头跟着钩一起往下沉。
   */
  updateDescent(dt) {
    const falling = this.phase === "dropping" && this.hook;
    if (falling) {
      const top = this.waterTop() - 18;
      // 用实际下沉距离推进（而不是固定速度），浅水/深水都能看到同样的位移。
      // 加长水柱模式下 descentCam 完全由 updateDrop 按放大行程驱动，
      // 这里跳过由 hook.y 反推，否则 Math.max 会钉住较小的屏幕行程。
      if (!this.longDive) {
        const want = Math.max(0, this.hook.y - top);
        this.descentCam = Math.max(this.descentCam, want);
      }
      if (this.descentMotes.length < 48 && Math.random() < dt * 48) {
        this.descentMotes.push({
          x: rand(0, W),
          y: rand(this.H * 0.15, this.H + 60),
          len: rand(8, 26),
          r: rand(0.7, 1.8),
          speed: rand(0.75, 1.35),
          phase: rand(0, Math.PI * 2),
        });
      }
    }
    const rising = this.phase === "tug" || this.phase === "landing";
    for (const mote of this.descentMotes) {
      // 镜头下沉 → 微粒相对屏幕往上掠过；收线上浮 → 微粒往下掠过。
      const drift = falling ? -320 * mote.speed : rising ? 220 * mote.speed : -26;
      mote.y += drift * dt;
      mote.x += Math.sin(this.time * 1.6 + mote.phase) * 5 * dt;
    }
    this.descentMotes = this.descentMotes.filter((mote) => mote.y > -50 && mote.y < this.H + 90);
    // 镜头位移在下沉/等待/咬钩期间保持，回到水面或空竿收尾后平滑归零。
    // 不能阶段一变就清零——那会让背景和鱼群瞬间往下跳回原位。
    const hold = ["dropping", "waiting", "bite", "tug", "reeling", "landing"].includes(this.phase);
    if (!hold && this.descentCam > 0) {
      const was = this.descentCam;
      this.descentCam = Math.max(0, this.descentCam - dt * 160);
      // 镜头归零到位：分层鱼的世界坐标是撒鱼那一刻按 cam 算的，cam 一路退回 0
      // 会把它们整体甩到屏幕下方之外（屏幕位置 = y - cam*2），出现"重抛前水里空空"。
      // 归零这一帧把这些鱼按当前可见屏重铺（fillView），等下一竿入水都有鱼看。
      if (this.descentCam === 0 && was > 0 && this.view === "under") this.respawnSettledSchool();
    }
  }

  /**
   * 镜头归零后维持水下常驻鱼：只淘汰真正落到屏外、看不见的深层鱼，
   * 浅层鱼此刻正好在可见区，必须保留。旧版整群清空再 fillView 重铺，
   * 玩家看到的就是"一眨眼满屏鱼凭空冒出来"。补位鱼从屏幕边缘游入。
   */
  respawnSettledSchool() {
    const layer = Math.max(0, Math.min(DEPTH_LAYERS - 1, this.activeFishLayer));
    this.fish = this.fish.filter((fish) => {
      if (fish.approaching || fish.biteOnly || fish.role === "visitor"
        || fish.role === "shoal" || fish.swallowT !== undefined || fish.predationRole) return true;
      if (!fish.layerCompensated || fish.role !== "community") return true;
      // cam 此刻已归零，世界坐标就是屏幕坐标。只清掉远在屏下、玩家看不到的深层鱼，
      // 浅层鱼仍在可见区，保留它们才不会出现"整群消失又整群出现"。
      return fish.y <= this.H + FISH_EXIT_MARGIN;
    });
    const target = this.communityTarget();
    const used = this.communityUsed(this.fish);
    const alive = this.fish.filter((f) => f.role === "community" && !f.approaching).length;
    for (let i = alive; i < target; i += 1) {
      const def = this.communityFishForLayer(layer, used);
      used.set(def.id, (used.get(def.id) || 0) + 1);
      // 从屏幕边缘游入，不在可见屏内凭空生成。
      this.fish.push(this.makeFish(true, {
        def, layer, layerFade: 1, fromEdge: true,
        extra: { visitor: false, role: "community" },
      }));
    }
  }

  /** 快速下沉：钩和线一起往下掉，沿途不断冒小气泡，直到目标水层。 */
  updateDrop(dt) {
    this.dropT += dt;
    const dur = this.dropDur || HOOK_DROP_DUR;
    const p = clamp(this.dropT / dur, 0, 1);
    // 全程近似匀速（只在入水/到位两端各留一小段缓和），不再用 easeOut：
    // 深海要沉十来秒，若沿用 easeOut 前半段就走完 87%，后面画面会卡住不动。
    // 旧的分段直线在 8%/92% 处斜率从 0.5 跳到 1.1，鱼群视差和微粒会突然加速；
    // smoothCruise 首尾也缓动但斜率连续，中段速度恒定，镜头下沉不再一顿一顿。
    const eased = smoothCruise(p);
    const entryY = this.waterTop() - 18;
    if (this.longDive) {
      // 世界以原高速匀速滚满放大行程（dropDur × 原速 = 更深的水柱），
      // 同时钩子走完自己的屏幕行程 entryY→targetY，明显往下掉；
      // 镜头滚动与钩屏幕位移解耦，两者各自按进度推进，互不牵制。
      this.descentCam = eased * this.dropSpan;
      this.hook.y = lerp(entryY, this.dropPlan.targetY, eased);
    } else {
      this.hook.y = lerp(entryY, this.dropPlan.targetY, eased);
    }
    this.hook.angle = Math.sin(this.time * 9) * 0.06;
    if (p < 1 && Math.random() < dt * 18) {
      this.dropTrail.push({
        x: this.hook.x + rand(-7, 7),
        y: this.hook.y + rand(2, 12),
        r: rand(1.2, 2.8),
        age: 0,
        life: rand(0.5, 1.1),
        vy: rand(20, 46),
        phase: rand(0, Math.PI * 2),
      });
    }
    for (const b of this.dropTrail) {
      b.age += dt;
      b.y -= b.vy * dt;
      b.x += Math.sin(b.age * 3 + b.phase) * 7 * dt;
    }
    this.dropTrail = this.dropTrail.filter((b) => b.age < b.life);
    if (p >= 1) this.beginWait();
  }

  /** 重抛/手动抛钩：先播完整的蓄力挥竿，动画尾段再把钩甩出去。 */
  recast(target = null) {
    // 上一竿是在水下空钩收尾的：直接在水下重抛会先把钩甩到水下 H*0.68，
    // 紧接着 beginDrop 又把它拽回水面重新下沉，看起来像「多抛了一次」。
    // 统一先回水面，只走一次挥竿→入水→下潜。
    if (this.view === "under") this.setView("above", true, true);
    this.phase = "intro";
    this.introT = 0;
    this.castAnim = CAST_DUR;
    this.pendingCast = target;
    this.hook = null;
    this.hooked = null;
    this.dropPlan = null;
    this.dropTrail = [];
    this.tug = null;
    this.holding = false;
    playClick();
  }

  beginCast() {
    const pending = this.pendingCast;
    this.pendingCast = null;
    if (pending) {
      this.cast(pending.x, pending.y);
      return;
    }
    if (this.view === "above") {
      // 浮漂落点固定在船头右前方的水面：环视只转背景，鱼竿/线/浮漂始终停在玩家眼前，
      // 不绑定会随 lookX 滚走的太阳，也绝不落在人物/船身上（船头约在 W*0.78）。
      const bobX = clamp(W * 0.87 + rand(-10, 8), W * 0.82, W - 26);
      this.cast(bobX, this.surfaceY(true) + rand(-4, 6));
    } else {
      this.cast(W / 2 + rand(-26, 26), this.H * 0.68);
    }
  }

  /**
   * 钩在目标层停稳后补常驻鱼到停留密度。
   * 新鱼从画面外游进来，不重置已入场鱼的位置，避免一停钩就满屏瞬移。
   */
  fillSettledFish() {
    if (this.view !== "under" || !this.hook) return;
    const layer = Math.max(0, this.activeFishLayer);
    const target = this.communityTarget();
    const community = this.fish.filter((fish) => !fish.retiring && fish.role !== "shoal"
      && fish.role !== "visitor" && !fish.biteOnly);
    const used = this.communityUsed(community);
    for (let i = community.length; i < target; i += 1) {
      const def = this.communityFishForLayer(layer, used);
      used.set(def.id, (used.get(def.id) || 0) + 1);
      // 分层鱼靠视差连续穿屏、出场即回收，已无"换层淡入淡出"机制；
      // layerFade 必须给 1 —— 给 0 且没有任何淡入逻辑，鱼会以 globalAlpha=0
      // 完全透明地待在目标区，玩家看到的就是"钩到底水层空空没鱼"。
      // 关键：这里必须走 underwaterCommunityOpts。旧版直接 makeFish(true,{def,layer})
      // 命中 makeFish 的 opts.layer 分支，把鱼撒在本层可见屏内；而 beginWait 时镜头
      // 已停稳、视差不再推鱼，玩家看到的就是"凭空冒出一条鱼"。统一从屏外 entryGlide
      // 游入，密度照旧维持但过程连续。
      this.fish.push(this.makeFish(true, this.underwaterCommunityOpts(layer, {
        def, layerFade: 1, extra: { visitor: false, role: "community" },
      })));
    }
    // 补进来的鱼横向铺进当前视野：不调用的话它们按世界带撒，2.6 倍带宽下
    // 大半落在屏外，钩停稳的目标区看着就是空的。
    this.spreadLayerFishX(layer);
  }

  beginWait() {
    this.phase = "waiting";
    this.waitT = 0;
    // 钩停稳时【不再集中补鱼】。鱼群在入水时已按停钩密度沿整条水柱铺好，
    // 下潜途中随视差一条条自然浮现到目标深度——鱼本来就在这层游动，钩只是
    // 下沉到这个深度。旧版这里调 fillSettledFish() 一次性补 2 条、从四面八方
    // 游向目标层中心，玩家看到的就是"钩一停，生物从四面八方跑出来往中间聚"。
    // 停钩期间只靠低频"路过鱼"从边缘自然游入（见 updatePassingFish）。
    // 钩在这层停留约 30 秒；没鱼咬也停满，避免刚落钩就立刻重抛。
    this.waitLimit = HOOK_DWELL + 0.2;
    for (const fish of this.fish) fish.approaching = false;
    this.approachFish = null;
    const odds = biteOdds(this.save, this.levelDef.id, activeItems(this));
    this.willBite = Math.random() < odds.chance;
    this.biteAt = this.willBite ? rand(1.8, 5.6) * odds.waitScale : Infinity;
    if (this.willBite) {
      // 鱼种在下沉前就抽好，钩子才会停在它真实栖息的水层；
      // 抽鱼仍走 pickFish 这个唯一真源，商店概率与装备加成完全不变。
      const catchDef = this.dropPlan?.fish
        || pickFish(this.levelDef.id, speciesEffects(this.save, activeItems(this)));
      const pool = this.view === "under"
        ? this.fish.filter((item) => this.lookIsVisible(item.worldX ?? item.x))
        : this.fish;
      const candidates = (pool.length ? pool : this.fish).filter(
        (item) => item.role !== "shoal" && item.swallowT === undefined && item.def && !item.approaching,
      );
      // 优先复用场上同品种鱼（可见的优先，其次全场），让"看着它游向钩"连贯，
      // 也避免每抛一竿就往鱼群里塞一条新鱼、越钓越挤。
      const allSame = this.fish.filter((item) => item.def?.id === catchDef.id
        && item.role !== "shoal" && item.swallowT === undefined && !item.approaching);
      const visibleSame = candidates.filter((item) => item.def.id === catchDef.id);
      const reuse = visibleSame.length ? visibleSame : allSame;
      let fish = reuse.length ? reuse[Math.floor(Math.random() * reuse.length)] : null;
      if (!fish) {
        // 场上没有这条鱼才从边缘游来。它是一次性咬钩鱼：咬完/脱钩后离场，
        // 不留在常驻池里反复出现（旧版不清理，钓十几竿同种鱼就翻倍）。
        fish = this.makeFish(true, {
          def: catchDef,
          visitor: true,
          role: "visitor",
          extra: { biteOnly: true },
        });
        this.fish.push(fish);
      }
      fish.approaching = false;
      this.approachFish = fish;
      // 入钩朝向从选中这条鱼起就确定（=钩的固定朝向），不再等接近启动时才翻转钩子。
      this.approachHeadRight = this.hookFacing ?? true;
      // 关键：这里只挑鱼、定时长，绝不固定位置/朝向。鱼在等待期仍在正常巡游，
      // 若此刻记下坐标，接近开始时鱼会瞬移回旧坐标。真正的路径在接近启动那一刻
      // 才由 setupApproach() 按鱼的真实位置采样生成（见 updateWait）。
      this.approachReady = false;
      const dx = this.hook.x - fish.x;
      const dy = this.hook.y - fish.y;
      const dist = Math.hypot(dx, dy) || 120;
      // 弧线按时长给足，并保证咬钩发生在鱼游到位之后（否则半路咬空钩，看着离钩远）。
      const timing = approachTiming(this.biteAt, dist);
      this.approachDur = timing.approachDur;
      this.biteAt = timing.biteAt;
      // approachTiming 只保证鱼游到位；停留上限仍由深度区的 30 秒决定。
      this.waitLimit = Math.max(HOOK_DWELL + 0.2, timing.waitLimit);
    }
    // 停钩后【绝不搬运已在别处水层巡游的鱼】。旧版这里把屏外常驻鱼一次性
    // 改 y、挪到屏幕边缘再滑进来，玩家看到的就是"钩一停，别处的鱼被一起拉进画面"。
    // 改为低频的"路过鱼"节奏：目标水域时不时自然游进来一条，横穿后从另一侧游走。
    this.passTimer = rand(0.15, 0.45);
  }

  /**
   * 停钩期间的自然路过鱼流：每隔几秒从左右屏外放一条鱼，沿当前可见水层
   * 慢慢横穿、游出另一侧即离场。已有鱼（无论屏内屏外）的 y/x 一概不动，
   * 不把别处水层的鱼拽过来，也不在钩停稳那一刻成批涌入。
   * 密度按当前可见鱼数自适应：画面里有鱼在游就先不塞新鱼，避免越钓越挤。
   */
  updatePassingFish(dt) {
    if (this.view !== "under" || !this.hook) return;
    this.passTimer = (this.passTimer ?? 0.5) - dt;
    if (this.passTimer > 0) return;
    const camY = (this.descentCam || 0) * FISH_PARALLAX;
    const top = this.waterTop() + 46;
    const bottom = this.H - 46;
    const visible = this.fish.filter((f) => (f.role === "community" || f.passing)
      && !f.approaching && !f.gone && f.swallowT === undefined
      && f.y - camY > top && f.y - camY < bottom
      && this.lookIsVisible(f.worldX, 0)).length;
    const want = Math.min(5, Math.max(3, this.communityTarget(true) - 1));
    if (visible >= want) {
      this.passTimer = rand(1.0, 1.8);
      return;
    }
    this.spawnPassingFish(camY, top, bottom);
    // 单条、错落：不是钩一停就齐刷刷来一群，但也不让深海空屏好几秒。
    this.passTimer = rand(1.4, 2.6);
  }

  /** 从左右屏外生成一条横穿目标水层的路过鱼：不设锚点，游出即离场、不补位。 */
  spawnPassingFish(camY, top, bottom) {
    const layer = this.activeFishLayer >= 0
      ? this.activeFishLayer : layerOfRatio(this.underwaterDepthRatio());
    const used = this.communityUsed(this.fish.filter((f) => !f.approaching && !f.gone));
    const def = this.communityFishForLayer(layer, used);
    if (!def) return;
    const side = Math.random() < 0.5 ? -1 : 1;      // -1 从左侧进，+1 从右侧进
    const camX = this.lookCamX();
    const margin = W * 0.5 + rand(12, 50);          // 起点刚好在屏幕外，很快自然露头
    const fromX = (camX + side * margin + LOOK_WORLD_W * 2) % LOOK_WORLD_W;
    const fish = this.makeFish(false, {
      def, layer, layerFade: 1,
      extra: {
        role: "passing", passing: true, entered: false,
        patrolAnchor: null, slotTargetX: null, entryGlide: null,
        speed: def.speed * rand(0.95, 1.2) * (W / 750),
      },
    });
    const y = clamp(camY + rand(top, bottom), this.fishWorldFloor(), this.fishWorldCeiling());
    fish.baseY = y;
    fish.y = y;
    if (fish.jellyHomeY !== undefined) fish.jellyHomeY = y;
    fish.worldX = fromX;
    fish.x = this.lookScreenX(fromX);
    fish.dir = -side;                               // 鱼头朝行进方向
    this.fish.push(fish);
  }

  /**
   * 接近启动的那一刻采样鱼的真实位置/朝向，生成运动学连续的入钩路径。
   * 用三次 Hermite→Bezier：起点切线 = 鱼当前巡游方向（水平），
   * 终点切线 = 与钩朝向一致的水平入钩方向。两端切线可以相反（鱼要绕回），
   * 但中间是连续转弯弧，绝不在同一帧翻面/瞬移。
   *
   * 关键：钩的 J 形朝向从抛竿起就固定，由鱼自己游到合适的角度咬钩，
   * 不能反过来让钩突然镜像去迁就一条从左/右边游来的生物。
   */
  setupApproach(fish) {
    const from = { x: fish.x, y: fish.y };
    const dir0 = fish.dir >= 0 ? 1 : -1;        // 接续当前巡游方向，起步速度连续
    const headRight = this.hookFacing ?? true; // 钩已定下的朝向，接近全程不变
    const entryDir = headRight ? 1 : -1;       // 终点切线必须匹配钩的咬合侧
    const pose = this.hookPose(fish.def, headRight);
    const to = { x: pose.cx, y: pose.cy };
    const ahead = dir0 * (to.x - from.x);
    const dist = Math.hypot(to.x - from.x, to.y - from.y) || 1;
    const dur = this.approachDur;
    const body = fish.def.displayWidth * SCALE;
    const vert = Math.abs(to.y - from.y);
    // 顺路直入：游向与入钩侧一致，且钩在前方。
    // 兜圈转身：游向不对、或鱼已越过钩，鱼沿当前方向游出一段再平滑绕回。
    const detour = ahead <= 14 || dir0 !== entryDir;
    let c1, c2;
    if (!detour) {
      const arm0 = Math.min(Math.max(40, fish.speed * dur / 3), Math.max(46, dist * 0.6));
      const arm1 = Math.min(Math.max(36, fish.speed * dur / 3), Math.max(42, dist * 0.55));
      c1 = { x: from.x + dir0 * arm0, y: from.y };
      c2 = { x: to.x - entryDir * arm1, y: to.y };
    } else {
      // 摆幅适中即可——转弯顶点会有一小段较陡的弧（正常圆周运动），
      // 但只要鱼全程在横向移动、速度平稳，就不是"垂直下坠"。
      const loop = Math.min(Math.max(body, vert * 0.55, 44), 70);
      c1 = { x: from.x + dir0 * loop, y: from.y };
      c2 = { x: to.x - entryDir * loop, y: to.y };
    }
    this.approachFrom = from;
    this.approachTo = to;
    this.approachCtrl = { c1, c2 };
    this.approachHeadRight = headRight;
    this.approachReady = true;
  }

  updateWait(dt) {
    if (!this.hook) {
      this.afterFishGone();
      return;
    }
    this.waitT += dt;
    this.updatePassingFish(dt);
    this.hook.angle = Math.sin(this.time * 3.2) * 0.1;
    if (this.approachFish) {
      const start = Math.max(0, this.biteAt - this.approachDur);
      if (this.waitT >= start) {
        const fish = this.approachFish;
        // 接近启动的第一帧才采样真实位置并生成路径，杜绝从旧坐标瞬移。
        if (!this.approachReady) this.setupApproach(fish);
        // 线性时间参数：三次贝塞尔本身已保证两端速度连续（起点接巡游速度、末段水平入钩），
        // 再套 smoothstep 会让端点速度归零、鱼像突然停住又起步，故这里刻意不缓动。
        const t = clamp((this.waitT - start) / this.approachDur, 0, 1);
        fish.approaching = true;
        fish.approachT = t;
        const from = this.approachFrom;
        const to = this.approachTo;
        const { c1, c2 } = this.approachCtrl;
        const inv = 1 - t;
        const b0 = inv * inv * inv;
        const b1 = 3 * inv * inv * t;
        const b2 = 3 * inv * t * t;
        const b3 = t * t * t;
        fish.x = b0 * from.x + b1 * c1.x + b2 * c2.x + b3 * to.x;
        fish.y = b0 * from.y + b1 * c1.y + b2 * c2.y + b3 * to.y;
        // 中段高频小摆动模拟摆尾推进；两端衰减到 0，保证起帧接巡游、末帧接咬钩姿态。
        const fade = Math.sin(t * Math.PI);
        fish.x += Math.sin(this.time * 8 + fish.phase) * 2.2 * fade;
        fish.y += Math.cos(this.time * 7 + fish.phase) * 1.3 * fade;
        // 朝向严格由瞬时速度的 x 分量（三次贝塞尔导数）决定：
        // 转向是连续的，末段导数趋于 entryDir，天然对齐咬钩朝向，不会突然翻转。
        const vx = 3 * inv * inv * (c1.x - from.x)
          + 6 * inv * t * (c2.x - c1.x)
          + 3 * t * t * (to.x - c2.x);
        if (Math.abs(vx) > 0.01) fish.dir = vx >= 0 ? 1 : -1;
      }
    }
    if (this.waitT >= this.biteAt) {
      this.beginBite();
      return;
    }
    if (this.waitT >= this.waitLimit) {
      // 水下空钩等太久也要有安慰反馈：气泡尖指向钩，告诉玩家这是正常的等待落空。
      this.setReaction("sad", "鱼没上钩…再抛一次试试！", 2.4);
      this.beginReelBack();
    }
  }

  beginBite() {
    const def = this.approachFish?.def || pickFish(this.levelDef.id, speciesEffects(this.save, activeItems(this)));
    this.hooked = def;
    // 接着接近时的游向咬钩，避免咬钩瞬间贴图水平翻转（瞬身感的主要来源之一）。
    this.hookedHeadRight = this.approachHeadRight ?? true;
    // 原位置立刻换成一条从画面外游进来的新鱼：鱼群数量恒定，也更自然。
    if (this.approachFish) {
      if (this.approachFish.biteOnly) {
        // 临时咬钩鱼：从鱼群移除，不补位，避免连续抛竿把同种鱼越堆越多。
        const index = this.fish.indexOf(this.approachFish);
        if (index >= 0) this.fish.splice(index, 1);
      } else {
        this.replaceCaughtFish(this.approachFish);
      }
    }
    this.approachFish = null;
    this.reelFromY = this.hook?.y ?? this.dropPlan?.targetY ?? this.H * 0.5;
    this.phase = "bite";
    this.biteT = this.biteMax;
    // 咬钩后诱鱼粉立刻收尾：不能让绿光+闪粉继续盖在咬钩生物脸上，
    // 那层光晕画在鱼之上，会把龙虾/水母这类生物的身体糊成一团。
    if ((this.itemT?.attract ?? 0) > 0) this.itemT.attract = Math.min(this.itemT.attract, 0.32);
    this.flash = 0.22;
    this.ripple = { x: this.hook.x, y: this.hook.y, age: 0 };
    this.setReaction("surprise", "有鱼咬钩！", 1.5);
    playBite();
    vibrate("heavy");
  }

  updateBite(dt) {
    this.biteT -= dt;
    if (this.hook) this.hook.angle = Math.sin(this.time * 28) * 0.18;
    if (this.biteT > 0) return;
    playEscape();
    vibrate("light");
    // 同一件事（鱼跑了）只用一个提示：角色头顶气泡说清楚结果，不再叠一条红色横幅。
    this.setReaction("sad", "鱼溜走了…别灰心，下一条！", 2.8);
    this.beginReelBack();
  }

  /**
   * 咬钩进入上升阶段时，把为"保持高速+延长时间"放大的下潜世界压缩回与钩子同尺度。
   * 下潜 dropSpan = baseSpan*(dropDur/1.9)（午夜深渊 1270px），若上升把整条放大行程
   * 倒放回浅水，鱼群/背景下落速度就是钩子上浮的 6 倍——钩子慢慢升、海水飞快往下坠。
   * 压缩是等量平移：descentCam 与 dropSpan 同减 shift=dropSpan-baseSpan（深度比例
   * descentCam/dropSpan 不变 → 背景零跳变），鱼群世界 y 同减 shift*FISH_PARALLAX
   * （screenY=y-cam*2 不变 → 鱼群零跳变）。之后上升全程走紧凑行程，鱼群/背景以
   * 约 2 倍钩速（纯粹视差系数）同步上浮，与钩子处在同一个速度维度。
   */
  compactAscentWorld() {
    if (this.worldCompacted || !this.longDive || !this.dropSpan || !this.baseSpan) return;
    const shift = this.dropSpan - this.baseSpan;
    if (shift <= 1) { this.worldCompacted = true; return; }
    const fishShift = shift * FISH_PARALLAX;
    // 只平移真正参与 descentCam 视差的世界坐标鱼（layerCompensated && !approaching）：
    // 非分层鱼的 y 是屏幕坐标、咬钩鱼由贝塞尔独立控制，绘制时都不减 fishScroll，
    // 若一并平移会在咬钩瞬间整体上跳 fishShift。
    for (const fish of this.fish || []) {
      if (!fish.layerCompensated || fish.approaching) continue;
      fish.y -= fishShift;
      if (fish.baseY !== undefined) fish.baseY -= fishShift;
      if (fish.jellyHomeY !== undefined) fish.jellyHomeY -= fishShift;
      // 突发小鱼群的编队 y 真源：漏平移会在下一帧把整群拽回旧世界高度，
      // 叠加镜头回退，看起来就是"某几条鱼突然飞速往下坠"。
      if (fish.shoalY !== undefined) fish.shoalY -= fishShift;
      if (fish.entryGlide) {
        if (fish.entryGlide.fromY !== undefined) fish.entryGlide.fromY -= fishShift;
        if (fish.entryGlide.toY !== undefined) fish.entryGlide.toY -= fishShift;
      }
    }
    // 捕食者及其追击目标同样活在世界水柱里、随视差穿屏，必须和水位一起压缩，
    // 否则咬钩那一帧鲨鱼/大稀客会瞬间下坠 fishShift。
    const p = this.predation;
    if (p && this.view === "under") {
      p.y -= fishShift;
      if (p.target && p.target.y !== undefined) p.target.y -= fishShift;
    }
    this.descentCam = Math.max(0, (this.descentCam || 0) - shift);
    this.dropSpan = this.baseSpan;
    this.worldCompacted = true;
  }

  beginTug() {
    this.phase = "tug";
    this.compactAscentWorld();
    // 镜头跟随模式：快照咬钩那一刻的镜头深度，收线时按进度从它倒放回 0。
    // 不能再用 hook.y 反推——跟随模式下钩只停在中上部，hook.y 反推会让背景
    // 在收线第一帧就从沟底跳回浅水（鱼群集体瞬移）。
    this.reelFromCam = this.descentCam || 0;
    // 镜头上浮用独立的单调 lift：只记录历史最高进度。挣扎会把 progress 往回扣，
    // 若镜头跟着回退，fishScroll=descentCam*FISH_PARALLAX 会把整片背景鱼群上下拽，
    // 看起来就是"鱼一挣扎，海里的鱼也跟着抖"。镜头必须只往浅水走，不倒退。
    this.reelCamLift = 0;
    // 收线加成统一由 odds.js 计算：装备 + 当前生效道具，只影响上鱼/脱钩与手感。
    const fx = tugEffects(this.save, activeItems(this));
    this.tug = createTug(tugProfile(this.hooked, this.levelDef.id, fx));
    // 钩上生物的上浮必须跟着进度条走：旧版按 reelT/reelDur 独立匀速上升，
    // 松手或挣扎时进度不动/倒退，鱼却照样升到水面，于是出现"鱼贴水面、进度才 34%"。
    // reelLift 是视觉跟随值：目标取 progress，按限速+平滑逼近，既同步又不会瞬移。
    this.reelLift = 0;
    const rate = this.tug.profile.rate || 20;
    // 收线必须与【下潜行程】对称：下潜把 dropSpan 放大到 baseSpan*dropDur/1.9，
    // 用 dropDur 秒把镜头从水面推到底（鱼群视差恒 438px/s）。若收线仍用旧的
    // 2.2s 把这段被放大的行程倒放回浅水，镜头/鱼群回落速度就会飙到下潜的
    // 1.4~1.6 倍（午夜深渊 603px/s、海沟 688px/s），而钩子本身只慢慢上浮
    // 414px（~74px/s）——玩家看到的就是"钩子慢慢升、背景和生物飞快往下坠"。
    // 正解：收线时长与下潜时长对称，镜头以与下潜相同的速度退回浅水，
    // 鱼群回落速度 = 下潜上掠速度，和钩子上升处在同一个速度维度。
    const baseReel = clamp(100 / rate * 0.6, 1.5, 2.6);
    const seaReel = clamp((this.dropDur || 2.2) * 1.0, 2.2, 8.5);
    this.reelDur = Math.max(baseReel, seaReel);
    // 博弈进度同步放缓：原本 progress 拉满时间≈reelDur，若只拉长钩子时间，
    // 博弈会在钩子升到半路时先结算，切到出水段仍是一秒冲完剩余距离。
    // 只调实例 profile.rate（不动 tugProfile），模拟验证小鱼成功率 76.1%→74.0%，
    // 手感基本不变，只是把收线过程拉长到与下潜相称。
    // 但 syncedRate 不能无限压低：挣扎每周期会扣 dip，rate 太低时净增长被吃成
    // 负数（幽暗海沟曾要几十秒才到出水区）。保留"深海放缓"但设下限：
    // 不低于原 rate 的 60%，既拉长收线行程，又保证进度能稳定推进到出水区。
    const syncedRate = Math.max(this.tug.profile.rate * 0.6, 100 / (this.reelDur / 1.1));
    if (syncedRate < this.tug.profile.rate) {
      this.tug.profile.rate = syncedRate;
      // rate 被压低后，挣扎扣的 dip 必须同步收紧，否则净增长又被吃成接近 0
      // （深海传说/神话会卡几十秒才到出水区）。
      reclampDipForRate(this.tug.profile);
    }
    this.tugHint = "";
    this.holding = false;
    this.setReaction("focus", "稳住，收线！", 6);
    if (!this.tugGuide) {
      this.tugGuide = true;
      this.showToast("按住收线别松手，过半后随时可能上鱼或脱钩");
    }
    playClick();
  }

  updateTug(dt) {
    if (!this.tug) {
      this.afterFishGone();
      return;
    }
    const wasStruggling = this.tug.struggling;
    const wasInZone = this.tug.inZone;
    const wasHolding = this.holding;
    const state = stepTug(this.tug, dt, this.holding);
    this.tugHint = state.hint || "";
    const justStruggled = !wasStruggling && this.tug.struggling;
    if (justStruggled) this.setReaction("focus", "它使劲了，稳住！", 1.6);
    else if (!wasInZone && this.tug.inZone) this.setReaction("focus", "出水区，稳住！", 1.6);
    else if (wasHolding && !this.holding) this.setReaction("focus", "快按住，别松手！", 1.4);
    if (this.hook) {
      this.hook.angle = Math.sin(this.time * 26) * 0.16;
      // 生物上升跟随【进度条】，不再走独立的 reelT 时间：
      // 进度 34% 时鱼就停在水柱约 34% 的位置，不会先贴到水面干等。
      // 但不能把 progress 直接喂给位置：挣扎一开始会瞬间扣 4~9%，鱼会往下跳。
      // 这里让 reelLift 平滑逼近 progress，并限制每帧最大位移：
      //   - 按住收线：视觉与进度同步上浮；
      //   - 松手/挣扎变慢：鱼也跟着慢下来，不再自己冲到浅水；
      //   - 进度回退：鱼缓慢下沉一点，不做瞬移。
      const target = clamp(this.tug.progress / 100, 0, 1);
      const prevLift = this.reelLift || 0;
      const reelDur = this.reelDur || clamp(100 / (this.tug.profile?.rate || 20) * 1.1, 3.2, 8);
      // 镜头/鱼群的回落速率必须与下潜推进速率对称：下潜用 dropDur 走完 dropSpan，
      // 收线就用约同样的时长把 dropSpan 倒放回浅水。maxStep 分母取 reelDur/1.1
      // （与 syncedRate 的进度拉满时间一致），让 lift 与进度同步、镜头与钩子同步；
      // 旧的 0.7 系数让 lift 在 70% 时间内冲满，镜头/鱼群回落快了约 1.4 倍。
      const maxStep = dt / Math.max(2.2, reelDur / 1.1);
      // 直接以限速逼近 target，不再用 (target-prevLift)*dt*10 的指数衰减：
      // 旧写法在进度刚起步时 target 很小，easedStep 被二次缩小，钩子前 20 帧
      // 几乎不动（实测 461.33→460.44），画面黏滞、看着像"背景跟着抖"。
      // 现在差值明确时立即用满 maxStep 上浮，maxStep 仍限制每帧位移防瞬移。
      const step = clamp(target - prevLift, -maxStep, maxStep);
      const lift = clamp(prevLift + step, 0, 1);
      this.reelLift = lift;
      // 镜头只取历史最高的 lift，不跟随挣扎造成的进度回跳：
      // 钩上的鱼会随 progress 回退而缓慢下沉（挣扎感保留），但背景鱼群/光柱/微粒
      // 靠 descentCam 视差，必须单向退回浅水，否则每次挣扎整片海水都跟着抖一下。
      const camLift = Math.max(this.reelCamLift || 0, lift);
      this.reelCamLift = camLift;
      const eased = smoothCruise(lift);
      this.hook.y = lerp(this.reelFromY, this.waterTop() - 16, eased);
      // 镜头沿原下潜路线倒着回去：背景/光柱/光线一路退回浅水。
      // 不再从瞬时 hook.y 反推：跟随模式钩位不代表镜头深度，普通模式钩位又会被
      // 挣扎回跳带着下沉。统一用咬钩时快照的镜头深度 × 单调 camLift 倒放。
      if (this.reelFromCam == null) this.reelFromCam = this.descentCam || 0;
      this.descentCam = Math.max(0, (this.reelFromCam || 0) * (1 - camLift));
    }
    // 断竿/断线只在鱼突然发力的那一刻判定：大体型压竿、高稀有度拉线。
    // 玩家已经按住一段时间才可能触发，不会刚咬钩就莫名其妙断装备。
    if (justStruggled && !this.tug.result && this.tug.everHeld && this.tug.progress > 8) {
      const risk = snapOdds(this.hooked, this.save);
      if (risk.chance > 0 && Math.random() < risk.chance) {
        this.tug.result = "snap";
        this.tug.snap = risk;
      }
    }
    if (this.tug.result === "snap") {
      this.beginSnap(this.tug.snap);
      return;
    }
    if (this.tug.result === "success") {
      this.beginLanding();
      return;
    }
    if (this.tug.result) {
      playEscape();
      vibrate("light");
      const unhooked = this.tug.result === "unhook";
      // 同样只保留气泡一个提示，文案里直接说明是脱钩还是松太久。
      this.setReaction("sad", unhooked ? "脱钩了…别灰心，下一条！" : "松太久鱼跑了…下一条！", 2.8);
      this.beginReelBack();
    }
  }

  /** 装备被拉断：留下断口回弹特效，鱼逃走并弹出安慰+升级引导。 */
  beginSnap(risk) {
    const fish = this.hooked;
    if (!fish) {
      this.afterFishGone();
      return;
    }
    const tip = this.view === "above" && this.lastRodTip ? this.lastRodTip : this.rodTip();
    // 场景锚点按视角区分：水面断在浮漂、炸水花；水下断在钩、冒气泡。
    const scene = snapScene(this.view, tip, this.hook, this.surfaceY());
    const sparks = Array.from({ length: 16 }, (_, i) => ({
      a: (i / 16) * Math.PI * 2 + rand(-0.18, 0.18),
      speed: rand(34, 92),
      r: rand(1.2, 2.8),
    }));
    this.snapFx = {
      part: risk.part,
      scene,
      sparks,
      age: 0,
      dur: 1.05,
    };
    // 断竿时鱼竿本体进入"折断"状态，直到弹窗关闭后复位；断线不折竿。
    if (risk.part === "rod") this.rodBroken = true;
    playEscape();
    vibrate("heavy");
    this.flash = Math.max(this.flash, 0.22);
    this.shake = Math.max(this.shake, 0.32);
    this.setReaction("sad", `${risk.partName}断了…别灰心，升级装备再来！`, 2.8);
    this.afterFishGone();
    this.popup = {
      type: "snap",
      fish,
      part: risk.part,
      partName: risk.partName,
      rodLevel: risk.rodLevel,
      lineLevel: risk.lineLevel,
      age: 0,
    };
    // 先让断线/断竿特效完整播一遍（约 0.95 秒），遮罩和卡片随后淡入。
    // 这样玩家能看清水面水花 vs 水下气泡、以及鱼竿折断，而不是被卡片盖住。
    this.popupDelay = 0.95;
  }

  /** 上鱼点达成：先把鱼从当前深度拉到水面，再切回水面把鱼吊起来。 */
  beginLanding() {
    const hookX = this.hook ? this.hook.x : W / 2;
    const hookY = this.hook ? this.hook.y : this.waterTop() + 40;
    // 出水段时长按【剩余距离】给：旧版固定 1.0s，一旦博弈在收线中途提前达成，
    // 剩下的半条水柱就被 1 秒冲完，看起来像"一下窜回浅水"。
    // 现在钩已到水面仍是 1s（原节奏不变），半路成功则按比例延长，最多 2.4s。
    const waterLine = this.waterTop() - 16;
    const remain = Math.max(0, hookY - waterLine);
    const fullLift = Math.max(1, (this.dropPlan?.targetY ?? this.H - 232) - waterLine);
    this.landing = {
      t: 0,
      dur: 1.75,
      riseDur: clamp(1 + (remain / fullLift) * 1.4, 1, 2.4),
      x: hookX,
      fromY: hookY,
      // 镜头跟随模式：出水末段从咬钩时的镜头深度继续倒放回 0，与下潜对称。
      fromCam: this.descentCam || 0,
      surfaceY: this.surfaceY(true),
      aboveSurface: false,
      splash: [],
      splashed: false,
    };
    this.phase = "landing";
    this.tug = null;
    this.holding = false;
    this.setReaction("happy", "哇！上鱼啦！", 2.6);
    playSuccess();
    vibrate("medium");
  }

  updateLanding(dt) {
    const l = this.landing;
    if (!l) {
      this.openSuccess();
      return;
    }
    l.t += dt;
    const rise = clamp(l.t / l.riseDur, 0, 1);
    if (!l.aboveSurface) {
      // 水下末段：钩继续上浮，鱼始终挂在钩上，不会突然跳到水面。
      // 和收线一样用 smoothCruise 中段匀速，避免 smoothstep 在中段冲到 1.4 倍速
      // 造成"出水前突然加速"；缓入缓出只放在起停两端。
      const eased = smoothCruise(rise);
      this.hook.y = lerp(l.fromY, this.waterTop() - 16, eased);
      // 出水末段同样沿原路上浮：镜头继续退回浅水，不把背景留在深海。
      // 加长水柱模式用咬钩/出水时的镜头快照倒放（行程被放大，hook.y 反推不成立）。
      this.descentCam = this.longDive
        ? Math.max(0, (l.fromCam || 0) * (1 - eased))
        : Math.max(0, this.hook.y - (this.waterTop() - 18));
      if (rise >= 1) {
        this.setView("above", true, true);
        l.aboveSurface = true;
        l.surfaceY = this.surfaceY(true);
        this.hook.y = l.surfaceY - 74;
        this.ripple = { x: l.x, y: l.surfaceY, age: 0 };
        for (let i = 0; i < 26; i += 1) {
          l.splash.push({
            x: l.x + rand(-16, 16),
            y: l.surfaceY,
            vx: rand(-150, 150),
            vy: rand(-300, -120),
            r: rand(2.5, 6),
            life: rand(0.6, 1.0),
            age: 0,
          });
        }
        l.splashed = true;
        this.flash = Math.max(this.flash, 0.16);
      }
    } else {
      // 水面段：鱼挂在钩上轻轻晃动，越抬越高，直到结算卡弹出。
      const p = clamp((l.t - l.riseDur) / Math.max(0.1, l.dur - l.riseDur), 0, 1);
      this.hook.y = l.surfaceY - 74 - Math.sin(p * Math.PI) * 16;
    }
    for (const drop of l.splash) {
      drop.age += dt;
      drop.vy += 620 * dt;
      drop.x += drop.vx * dt;
      drop.y += drop.vy * dt;
    }
    if (l.t >= l.dur) {
      this.landing = null;
      this.openSuccess();
    }
  }

  /**
   * 失败收尾第一步：把空钩沿原下潜路线收回水面，到顶再切回有船视角进入待抛。
   * 旧版直接 afterFishGone() 瞬间清空钩和线，玩家看到的就是"最后一秒画面硬切成空海底"。
   * 鱼在收钩开始时就松口逃走——逃跑动画与空钩回收并行，读作"鱼跑了、钩收回"。
   */
  beginReelBack(message, kind = "info") {
    if (message) this.showToast(message, kind);
    if (!this.hook) {
      this.afterFishGone();
      return;
    }
    this.compactAscentWorld();
    this.startEscape();
    const surfaceY = this.waterTop() - 16;
    // 收线镜头回落的时长必须与下潜相称。旧式固定 0.45~0.95s 让镜头在不到 1 秒内
    // 从 ~400px 归零，鱼群按 FISH_PARALLAX=2.0 视差以约 2000px/s 整群掠过屏幕，
    // 玩家看到的就是"各个生物一起瞬移"。按实际上浮距离给足 1.8~2.8s，
    // 鱼随视差一条条平滑退出，与缓缓沉入的下潜对称。
    const rise = Math.max(0, this.hook.y - surfaceY);
    // 镜头跟随模式的镜头行程被放大约 3.6 倍，钩却停在中上部（rise 很小）。
    // 若按 rise 算 1.8s 会把镜头从沟底瞬间拉回浅水、鱼群整屏瞬移；改按镜头
    // 实际深度给足时长，与放大的下潜对称。
    const camRise = this.longDive ? Math.max(0, this.descentCam || 0) : rise;
    this.reelBack = {
      t: 0,
      dur: this.longDive
        ? clamp(camRise / Math.max(1, this.dropSpan) * (this.dropDur || 3.4), 1.8, 9.5)
        : clamp(rise / (this.H || 760) * 4.2, 1.8, 2.8),
      fromY: this.hook.y,
      fromCam: Math.max(0, this.descentCam || 0),
    };
    this.phase = "reeling";
    this.autoCastT = 0;
    this.holding = false;
    this.tug = null;
    this.approachFish = null;
    // 收钩途中不再触发咬钩，否则会出现"钩正在收回又被咬住"的错乱。
    this.willBite = false;
    this.biteAt = Infinity;
  }

  /** 空钩回收推进：钩与镜头沿原路退回水面，到顶切回水面有船视角，再真正收尾。 */
  updateReelBack(dt) {
    const r = this.reelBack;
    if (!r || !this.hook) {
      this.reelBack = null;
      this.afterFishGone(undefined, "info", false);
      return;
    }
    r.t += dt;
    const p = clamp(r.t / r.dur, 0, 1);
    const eased = smoothCruise(p);
    const surfaceY = this.waterTop() - 16;
    this.hook.y = lerp(r.fromY, surfaceY, eased);
    this.hook.angle = Math.sin(this.time * 6) * 0.05;
    // 镜头沿原下潜路线倒退，鱼群按视差反向穿屏，与收线/出水完全同一套。
    this.descentCam = Math.max(0, r.fromCam * (1 - eased));
    if (p >= 1) {
      this.hook.y = surfaceY;
      this.descentCam = 0;
      this.reelBack = null;
      if (this.view === "under") this.setView("above", true, true);
      // 逃跑鱼已在 beginReelBack 启动，收尾只清状态，不要二次生成一条。
      this.afterFishGone(undefined, "info", false);
    }
  }

  /**
   * 鱼走了：不扣金币，短暂停顿后自动重新抛钩。
   * 脱钩的这一条不会凭空消失——先把它变成一条"逃跑鱼"，从钩尖处惊慌加速游出画面，
   * 玩家能清楚看到是「跑了」而不是「消失了」。逃跑鱼独立于鱼群，游出边界后自动清除。
   */
  afterFishGone(message, kind = "info", withEscape = true) {
    if (message) this.showToast(message, kind);
    // 收钩动画路径里逃跑鱼已在 beginReelBack 启动，收钩结束时不要二次触发。
    if (withEscape) this.startEscape();
    this.popup = null;
    this.phase = "idle";
    this.autoCastT = 0;
    this.hook = null;
    this.hooked = null;
    this.dropPlan = null;
    this.dropTrail = [];
    this.tug = null;
    this.holding = false;
    // 没咬钩的临时鱼也要收走，否则每抛一竿就多留一条，鱼群只增不减。
    // 这里遍历清理所有 biteOnly：即使中途 willBite/approachFish 被别的逻辑改过，也不会漏网。
    this.fish = this.fish.filter((fish) => !fish.biteOnly);
    this.approachFish = null;
    // 只补缺少的几条，不整群替换，否则会看到鱼群瞬间凭空刷新。
    if (this.fish.length < 6) this.addSchool(6 - this.fish.length);
  }

  /** 脱钩嘲讽文案：传说/神话不慌不忙，临走前甩一句话讥讽玩家。 */
  tauntFor(def) {
    const pool = isHighTier(def.tier)
      ? ["就这？", "呵，就这点本事？", "下次带根好点的竿", "手法有待提高", "慢走，不送"]
      : ["哼！", "下次仔细点！", "再来啊！"];
    return pool[Math.floor(Math.random() * pool.length)];
  }

  /**
   * 把当前咬钩的生物转成逃跑状态。情绪按稀有度分两种：
   *  - 普通鱼：惊慌逃命——起步就冲、急剧加速、剧烈摆尾、留气泡尾迹，冒「！」。
   *  - 传说/神话：根本没把玩家放在眼里——原地停顿冒嘲讽气泡「就这？」，
   *    然后从容地慢慢游走，摆尾优雅，不带惊慌抖动。
   */
  startEscape() {
    const def = this.hooked;
    if (!def) return;
    // 起点取咬钩姿态的中心，视觉上正好是它"松口"的位置；朝向延续咬钩朝向。
    let x = this.hook ? this.hook.x : W / 2;
    let y = this.hook ? this.hook.y + 24 : this.H * 0.6;
    if (this.hook) {
      try {
        const pose = this.hookPose(def, this.hookedHeadRight ?? true);
        x = pose.cx;
        y = pose.cy;
      } catch { /* 贴图缺失时退回钩位置 */ }
    }
    // 脱钩后往哪边逃是随机的，不再固定延续咬钩朝向——玩家看不出规律才有"真的跑了"的感觉。
    // 但大型侧视生物（鲸/鲨/龙）有明确头尾，必须头朝行进方向，所以随机方向只决定往左还是往右，
    // 具体绘制 flip 会由 drawSwimmer 按 dir 与贴图朝向自动处理，不会出现倒着游。
    const dir = Math.random() < 0.5 ? -1 : 1;
    const smug = isHighTier(def.tier);
    this.escaping = {
      def,
      x,
      y,
      dir,
      baseY: y,
      phase: this.time,
      mood: smug ? "smug" : "panic",
      taunt: this.tauntFor(def),
      // 传说/神话先停顿约 1.1s 让玩家看清嘲讽，再从容离开；普通鱼零停顿直接冲。
      pause: smug ? 1.15 : 0,
      speed: def.speed * (smug ? 0.55 : 1.6) * (W / 750),
      accel: smug ? 24 : 240,
      maxSpeed: def.speed * (smug ? 1.5 : 4.2) * (W / 750),
      // 松口脱离：前 0.45s 额外下沉，和上升的钩快速分离（见 updateEscape）。
      breakAway: smug ? 16 : 30,
      age: 0,
      trail: [],
      bubbleTimer: 0,
    };
  }

  /** 逃跑鱼逐帧更新：普通鱼惊慌急冲，传说/神话停顿嘲讽后从容游走。 */
  updateEscape(dt) {
    const e = this.escaping;
    if (!e) return;
    e.age += dt;
    // 松口脱离：开头一小段快速向下沉，和正在上升的钩立刻拉开距离。
    // 只累加前 0.45s（瞬时速度随 age 线性衰减），之后 e.sink 固定、鱼横向游走。
    // 否则鱼起点贴着咬钩中心，脱钩前几帧几乎和钩重叠，看着像"跟着钩一起上升"。
    if (e.age < 0.45) e.sink = (e.sink || 0) + e.breakAway * dt * (1 - e.age / 0.45) * 3.4;
    const sink = e.sink || 0;
    if (e.age < e.pause) {
      // 嘲讽停顿：只在原地随水轻微起伏 + 松口下沉，不横游。
      e.y = clamp(e.baseY + sink + Math.sin(e.age * 3 + e.phase) * 3, this.waterTop() + 28, this.H - 74);
    } else {
      const t = e.age - e.pause;
      e.speed = Math.min(e.speed + e.accel * dt, e.maxSpeed);
      e.x += e.dir * e.speed * dt;
      const top = this.waterTop() + 28;
      const bottom = this.H - 74;
      // 普通鱼逃命轨迹抖得厉害；传说/神话只是平缓起伏。
      const amp = e.mood === "panic" ? 7 + t * 9 : 4 + t * 1.5;
      const freq = e.mood === "panic" ? 7.5 : 2.2;
      e.y = clamp(e.baseY + sink + Math.sin(t * freq + e.phase) * amp, top, bottom);
      // 惊慌时从身后【间歇喷出】气泡（不是每帧一个排成直线）；从容离开不留痕迹。
      if (e.mood === "panic") {
        e.bubbleTimer -= dt;
        if (e.bubbleTimer <= 0) {
          e.bubbleTimer = 0.05 + Math.random() * 0.09;
          const burst = 1 + (Math.random() < 0.35 ? 1 : 0);
          for (let k = 0; k < burst; k += 1) {
            e.trail.push({
              x: e.x - e.dir * (16 + Math.random() * 30),
              y: e.y + (Math.random() - 0.5) * 26,
              r: 1.5 + Math.random() * 3.8,
              age: 0,
              life: 1.0 + Math.random() * 0.9,
              vy: 16 + Math.random() * 30,
              vx: -e.dir * (6 + Math.random() * 20),
              phase: Math.random() * Math.PI * 2,
              wobble: 2.5 + Math.random() * 4,
              drift: 3 + Math.random() * 9,
            });
          }
          if (e.trail.length > 30) e.trail.splice(0, e.trail.length - 30);
        }
      }
    }
    // 气泡脱离生物后独立上浮、横向飘散、逐渐变大，寿命各不相同。
    for (const b of e.trail) {
      b.age += dt;
      b.vy += dt * 14;
      b.y -= b.vy * dt;
      b.vx *= Math.max(0, 1 - dt * 1.4);
      b.x += b.vx * dt + Math.sin(b.age * b.wobble + b.phase) * b.drift * dt;
      b.r += dt * 1.5;
    }
    e.trail = e.trail.filter((b) => b.age < b.life);
    if (e.x < -180 || e.x > W + 180 || e.age > 7) this.escaping = null;
  }

  waterTop() {
    return this.safeTop() + 96;
  }

  // ===== 水下环视：世界坐标 ↔ 屏幕坐标 =====
  // 鱼群、钩、咬钩目标都活在一条环形世界带（LOOK_WORLD_W）里，各有自己的 worldX。
  // 只有相机 lookX 变化时，投影到屏幕的位置才跟着变——转头看别处，原来的鱼游出视野，
  // 另一方向的鱼游进来；而钓竿/鱼线属于玩家手里的工具，始终固定在屏幕上不随世界转。
  /** 当前相机在世界带上的横向位置（只有水下环视用；水面/首页钓鱼仍是纯屏幕坐标）。 */
  lookCamX() {
    return lookCameraX(this.lookX, W);
  }

  /** 世界 x → 屏幕 x。带循环， Wrap 到离相机最近的一份。 */
  lookScreenX(worldX) {
    return lookProjectX(worldX, this.lookCamX(), LOOK_WORLD_W, W);
  }

  /** 世界 x 是否在当前视野内（含边距）。 */
  lookIsVisible(worldX, margin = 120) {
    return lookVisible(this.lookScreenX(worldX), W, margin);
  }

  /** 把一条鱼的世界 x 换成"相对当前相机的屏幕 x"，用于绘制；其余状态原样保留。 */
  fishOnScreen(fish) {
    if (this.view !== "under") return fish;
    return { ...fish, x: this.lookScreenX(fish.worldX ?? fish.x) };
  }

  /**
   * 水面玩法的浮漂高度。
   * fixed=true 时完全不读 lookY：第三人称前景（人物、船、鱼竿、鱼线、浮漂）必须
   * 钉在屏幕原位，垂直环视只让背景海平线轻微移动，不能把前景一起拽上下。
   */
  surfaceY(fixed = false) {
    const base = this.sunsetFrame ? this.sunsetFrame.horizonY + 42 : this.H * 0.69;
    return clamp(base + (fixed ? 0 : this.lookY * 16), this.H * 0.58, this.H * 0.76);
  }

  rodTip() {
    return { x: W / 2, y: this.safeTop() + 34 };
  }

  activate(point) {
    // 断线特效播放期间不接受点击：此时弹窗尚未显示，避免误触到上一帧残留的命中区。
    if (this.popupDelay > 0) return;
    const id = this.pick(point.x, point.y);
    if (this.popup) {
      if (id) this.onPopup(id);
      return;
    }
    if (this.screen === "loading") return;
    if (this.screen === "sea" && !this.popup && (id === "view" || id === "view-above" || id === "view-under")) {
      this.setView(id === "view-above" ? "above" : id === "view-under" ? "under" : undefined);
      return;
    }
    if (id === "look-center") {
      this.lookX = 0;
      this.lookY = 0;
      playClick();
      return;
    }
    if (this.screen === "home") {
      if (id === "settings") {
        this.popup = { type: "settings", age: 0 };
        playClick();
        playClick();
      } else if (id === "start") this.enterSea();
      else if (id === "map") {
        this.mapSea = levelDef(this.save.selected).sea;
        this.toast = null;
        this.screen = "map";
        playClick();
      }
      else if (id === "farm") {
        this.farmScroll = 0;
        this.farmPage = 0;
        this.farmAutoPageT = 0;
        this.dexDetail = null;
        this.toast = null;
        this.screen = "farm";
        playClick();
      }
      else if (id === "book") {
        this.bookScroll = 0;
        this.dexDetail = null;
        this.toast = null;
        this.screen = "book";
        playClick();
      } else if (id === "shop") {
        this.shopScroll = 0;
        this.toast = null;
        this.shopTab = "gear";
        this.shopOddsOpen = false;
        this.screen = "shop";
        playClick();
      } else if (id === "level-prev") this.stepLevel(-1);
      else if (id === "level-next") this.stepLevel(1);
      return;
    }
    if (this.screen === "map") {
      if (id === "back") this.goHome();
      else if (id && id.startsWith("map-sea-")) {
        const sea = id.slice(8);
        const range = seaLevelRange(sea);
        if (!range || !isLevelOpen(this.save.cleared, range.start)) {
          this.showToast("通关前一海域后解锁");
        } else {
          this.mapSea = sea;
          playClick();
        }
      } else if (id === "map-go") this.enterMapSea();
      return;
    }
    if (this.screen === "book") {
      if (id === "dex-close") {
        this.dexDetail = null;
        playClick();
      } else if (id === "dex-go" && this.dexDetail) {
        this.goCatchFish(this.dexDetail);
      } else if (id === "back") this.goHome();
      else if (id && id.startsWith("dex-")) {
        const fish = FISH.find((f) => f.id === id.slice(4));
        if (fish) {
          this.dexDetail = fish;
          playClick();
        }
      } else if (id && id.startsWith("sea-")) {
        this.bookSea = id.slice(4);
        this.bookScroll = 0;
        playClick();
      }
      return;
    }
    if (this.screen === "farm") {
      if (id === "dex-close") {
        this.dexDetail = null;
        this.farmAutoPageT = 0;
        playClick();
      } else if (id === "dex-go" && this.dexDetail) {
        this.goCatchFish(this.dexDetail);
      } else if (this.dexDetail) {
        // 详情弹层盖住鱼缸时不响应底部按钮。
        return;
      } else if (id === "back") this.goHome();
      else if (id === "farm-go-fish") this.enterSea();
      else if (id === "farm-book") {
        this.bookScroll = 0;
        this.dexDetail = null;
        this.screen = "book";
        playClick();
      } else if (id === "farm-page-prev" || id === "farm-page-next") {
        this.farmPage = (this.farmPage + (id === "farm-page-next" ? 1 : -1) + AQUARIUM_SCENES.length) % AQUARIUM_SCENES.length;
        this.farmAutoPageT = 0;
        playClick();
      } else if (id && id.startsWith("farm-fish-")) {
        const raw = id.slice(10);
        const base = raw.replace(/-\d+$/, "");
        const fish = FISH.find((f) => f.id === base);
        if (fish) {
          this.dexDetail = fish;
          this.farmAutoPageT = 0;
          playClick();
        }
      }
      return;
    }
    if (this.screen === "shop") {
      this.onShopAction(id);
      return;
    }
    if (id === "back") {
      this.popup = { type: "exit", age: 0 };
      playClick();
      return;
    }
    if (this.phase === "intro") return;
    if (this.phase === "tug") return;
    if (this.phase === "bite") {
      const nearHook = this.hook && Math.hypot(point.x - this.hook.x, point.y - this.hook.y) < 76;
      if (id === "cast" || nearHook) this.beginTug();
      return;
    }
    if (this.phase === "result") return;
    if (id === "attract-use") {
      this.useAttract();
      return;
    }
    if (id === "cast") {
      if (this.phase === "idle" || this.phase === "waiting" || this.phase === "casting") {
        this.recast();
      }
      return;
    }
    if (this.phase !== "idle") return;
    if (point.y < this.waterTop() - 8) return;
    this.recast({ x: point.x, y: point.y });
  }

  /** 商店里的点击全部走这里，id 用前缀区分类型，避免和别的界面撞名。 */
  onShopAction(id) {
    if (!id) return;
    // 概率提示走冒泡卡片：图标切换展开，点卡片/空白收起，不占一个页签。
    if (id === "shop-odds-info") {
      this.shopOddsOpen = !this.shopOddsOpen;
      playClick();
      return;
    }
    if (id === "shop-odds-close") {
      this.shopOddsOpen = false;
      return;
    }
    // 鱼饵在商店内切换，局内不再出现鱼饵按钮。
    if (id.startsWith("bait-equip-")) {
      this.applyResult(equipItem(this.save, id.slice(11)));
      return;
    }
    if (id === "shop-back" || id === "back") {
      this.goHome();
      return;
    }
    if (id.startsWith("shop-tab-")) {
      this.shopTab = id.slice(9);
      this.shopScroll = 0;
      this.shopOddsOpen = false;
      playClick();
      return;
    }
    // 花金币的兑换一律先确认：误触不再直接扣款；已拥有的外观只是切换。
    const offer = shopOffer(id, this.save);
    if (offer && this.save.coins >= offer.cost) {
      this.shopOddsOpen = false;
      this.popup = { type: "shop-buy", action: id, offer, age: 0 };
      playClick();
      return;
    }
    this.commitShopAction(id);
  }

  /** 真正执行购买，只在二次确认后或无需确认的切换时调用。 */
  commitShopAction(id) {
    let result = null;
    if (id.startsWith("gear-")) result = buyGear(this.save, id.slice(5));
    else if (id.startsWith("item-")) result = buyItem(this.save, id.slice(5));
    else if (id.startsWith("skin-")) {
      const [set, skin] = id.slice(5).split(":");
      result = buySkin(this.save, set, skin);
    } else if (id.startsWith("frame-")) result = buyFrame(this.save, id.slice(6));
    else if (id.startsWith("decor-")) result = buyDecor(this.save, id.slice(6));
    else if (id.startsWith("tankbg-")) result = buyTankBg(this.save, id.slice(7));
    else if (id.startsWith("claim-")) result = redeemHaulReward(this.save, id.slice(6), FISH);
    if (result) {
      this.applyResult(result);
      return;
    }
    playClick();
  }

  applyResult(result) {
    if (!result) return;
    this.persist();
    this.showToast(result.msg);
    playClick();
  }

  /**
   * 买断钩饵没有"抛竿时使用"这个动作：视觉由 drawHookBait、数值由 activeItems()
   * 直接读 equippedBait，永久生效、不扣库存、不弹提示。局内唯一需要主动撒的是
   * 诱鱼剂（消耗品），走下面的 useAttract()。此前抛竿会弹一句"××已挂上"的提示，
   * 属于多余反馈，已连同 autoUseBait/baitUsedThisRun 一并移除。
   */

  /** 点局内诱鱼剂按钮：撒一次扣一个，用完要去商店再买。 */
  useAttract() {
    if ((this.itemT?.attract ?? 0) > 0) {
      this.showToast("诱鱼剂还在生效中", "warn");
      playClick();
      return;
    }
    if (!this.activateBait("attract")) {
      this.showToast("诱鱼剂用完了，去商店买", "warn");
      playClick();
      return;
    }
    const def = ITEM_DEFS.find((item) => item.id === "attract");
    this.showToast(def.toast, "success");
    this.setReaction("happy", def.reaction, 1.6);
    playClick();
  }

  /** 只有诱鱼剂走这里：扣一个库存 + 启动本局限时倒计时。买断钩饵永久生效，不经此函数。 */
  activateBait(id) {
    const def = ITEM_DEFS.find((item) => item.id === id);
    if (!def || this.popup || ["tug", "landing", "result"].includes(this.phase)) return false;
    if (!this.itemT) this.itemT = Object.fromEntries(ITEM_DEFS.map((item) => [item.id, 0]));
    if (this.itemT[id] > 0) return false;
    const result = useItem(this.save, id);
    if (!result.ok) return false;
    this.itemT[id] = ITEM_ODDS[id].duration;
    const add = ITEM_ODDS[id].fishAdd;
    if (add > 0) this.addSchool(add);
    this.persist();
    return true;
  }

  cast(x, y) {
    const tip = this.view === "above" && this.lastRodTip ? this.lastRodTip : this.rodTip();
    const target = {
      x: clamp(x, 28, W - 28),
      y: this.view === "above"
        ? this.surfaceY(true) + rand(-6, 6)
        : clamp(y, this.waterTop() + 24, this.H - 168),
    };
    // 鱼钩从出手瞬间的线尾起飞，与挥竿阶段线饵的位置衔接，不产生瞬移。
    const release = swingLineOffset(CAST_RELEASE);
    const from = { x: tip.x + release.x, y: tip.y + release.y };
    const dist = Math.hypot(target.x - from.x, target.y - from.y);
    this.castFrom = from;
    this.castTip = { x: tip.x, y: tip.y }; // 出手瞬间的竿稍，飞行线从这里连出，不跟着收势后退
    this.castTo = target;
    this.castT = 0;
    this.castDur = clamp(dist / 780, 0.18, 0.55);
    this.hook = { x: from.x, y: from.y, angle: 0 };
    // 钩的 J 形朝向在抛竿时定下，整次等待→接近→咬钩都不再临时镜像。
    // 从哪边来的生物要自己游到与钩匹配的入钩角度，而不是钩子突然翻面迁就它。
    this.hookFacing = true;
    this.phase = "casting";
    playClick();
  }

  stepLevel(delta) {
    const next = this.save.selected + delta;
    if (next < 1 || next > LEVEL_COUNT) return;
    if (!isLevelOpen(this.save.cleared, next)) {
      this.showToast("通关后解锁下一关");
      playClick();
      return;
    }
    this.save.selected = next;
    // 首页切关后，空中的鱼跃也要立刻换成新海域的生物。
    this.jumps = [];
    this.jumpCooldown = rand(2.2, 4.5);
    this.persist();
    playClick();
  }

  enterSea() {
    if (!isLevelOpen(this.save.cleared, this.save.selected)) return;
    playClick();
    this.screen = "sea";
    this.popup = null;
    // 进场先停在水面，看 NPC 完整抛竿；水下视角随时可以切。
    this.view = "above";
    this.save.waterView = "above";
    // lookX 不存档，但同一会话里上一局转去看别的海面（|lookX|>0.3）会留在这里，
    // 导致新一局水面前景整块滑出屏幕——默认看不到船和人物，要手动转回去才出现。
    // 每次进场都归零到钓鱼朝向，保证默认第一眼就是「船+人+竿」的钓鱼视野。
    this.lookX = 0;
    this.lookY = 0;
    this.persist();
    this.beginLevel(false);
    this.phase = "intro";
    this.introT = 0;
    this.castAnim = CAST_DUR;
    this.pendingCast = null;
    this.hook = null;
  }

  beginLevel(animate) {
    const nextDef = levelDef(this.save.selected);
    const next = nextDef.bg;
    if (animate && next !== this.frontKey && this.images[this.frontKey]) {
      this.backKey = this.frontKey;
      this.frontKey = next;
      this.fade = 0;
    } else {
      this.frontKey = next;
      this.backKey = next;
      this.fade = 1;
    }
    this.levelDef = nextDef;
    this.runCaught = 0;
    this.runCoins = 0;
    this.runFails = 0;
    this.phase = "idle";
    this.autoCastT = 0;
    this.holding = false;
    this.tug = null;
    this.tugHint = "";
    this.hook = null;
    this.hooked = null;
    this.dropPlan = null;
    this.dropTrail = [];
    this.activeFishLayer = -1;
    this.reelFromY = 0;
    this.escaping = null;
    this.approachFish = null;
    this.popup = null;
    this.popupDelay = 0;
    this.snapFx = null;
    this.rodBroken = false;
    this.lastRodCut = null;
    for (const id of Object.keys(this.itemT || {})) this.itemT[id] = 0;
    // 切换关卡/海域后清掉上一片海的鱼跃，避免旧场景生物留在空中几秒。
    this.jumps = [];
    this.jumpCooldown = rand(3.5, 6.5);
    this.shoalCooldown = rand(...ECOLOGY.shoalInterval);
    this.predation = null;
    refreshDailyHaul(this.save);
    this.spawnSchool();
    // 大稀客（稀有/传说/神话）的首次登场留一点间隔，避免一进海就有大生物糊在脸上。
    this.legendCooldown = rand(20, 34);
  }

  /**
   * 分层鱼的固定世界位移基准：按"下潜到底"的镜头位移算一次，全程不变。
   * 绘制时鱼群做 translate(0, -descentCam*FISH_PARALLAX) 的视差；鱼撒下时预先加这段
   * 基准位移，才能在镜头沉到底时正好落在本层视野。收线时镜头倒退，鱼靠这段
   * 固定世界坐标自然往下退出画面，浅水层的鱼则从上方进入——而不是被实时 cam
   * 反复重钉到屏幕中央、跟着钩一起上浮。
   */
  fishWorldScroll() {
    const bottom = this.H - 232;
    // 加长水柱模式下水柱按 dropSpan 放大：鱼群要铺满整条"被加长的海水"，
    // 才能在更长的下潜全程持续有鱼从屏外补入，而不是中途留白。
    const maxCam = Math.max(0, this.longDive ? this.dropSpan : bottom - (this.waterTop() - 18));
    return maxCam * FISH_PARALLAX;
  }

  /** 分层鱼世界的上边界：允许收线时从当前屏幕上方远处等待入场。 */
  fishWorldFloor() {
    return -this.fishWorldScroll() - FISH_EXIT_MARGIN;
  }

  /** 分层鱼世界的下边界：允许下潜时从当前屏幕下方远处等待入场。 */
  fishWorldCeiling() {
    return this.H + this.fishWorldScroll() + FISH_EXIT_MARGIN;
  }

  /**
   * 水层的世界 y 区间。浅层正好占当前可见一屏；中层占下潜前半程；
   * 深层占后半程直到钩底。旧版把三层等分进"一屏+视差行程"，中层起点
   * 落在一屏之内，收线回水面时中层鱼仍停在屏幕中段，看起来就是深水鱼
   * 跑进浅水区。这里按镜头可见窗口重新切分，回浅水时中/深层必在屏外。
   */
  layerWorldY(layer, t = 0) {
    const top = this.waterTop() + 36;
    const bottom = Math.max(top + 40, this.H - 150);
    const scroll = this.fishWorldScroll();
    const shallowEnd = this.H + FISH_EXIT_MARGIN;
    const deepEnd = bottom + scroll + FISH_EXIT_MARGIN;
    const deepStart = deepEnd - (bottom - top);
    const ratio = Math.max(0, Math.min(1, t));
    if (layer <= 0) return shallowEnd + (top - shallowEnd) * (1 - ratio);
    if (layer === 1) return shallowEnd + (deepStart - shallowEnd) * ratio;
    return deepStart + (deepEnd - deepStart) * ratio;
  }

  /**
   * 造一条鱼。atEdge=true 时从画面外的一侧入场，不会凭空出现在鱼群中央。
   * opts.def 指定鱼种（咬钩判定/访客专用）；opts.role 标记生态角色：
   * community 常驻小鱼群、visitor 限时大稀客、shoal 突发小鱼群、predator 捕食者。
   */
  makeFish(atEdge = false, opts = {}) {
    const def = opts.def || pickFish(this.levelDef.id, speciesEffects(this.save, activeItems(this)));
    const top = this.waterTop() + 36;
    const bottom = Math.max(top + 40, this.H - 150);
    // 有明确头朝向的大型生物（鲸/豚/鲨/鳐/神龙/龟等）：让行进方向跟着贴图头部，
    // 不能随机给一个反向 dir——否则会出现"头朝左却往右游"的倒退感。
    // 贴图 faceRight!==false 表示头在贴图右侧、默认向右游；false 则向左游。
    const facing = isDirectionalSwimmer(def.colorKey) ? (def.faceRight !== false ? 1 : -1) : 0;
    const dir = facing || (Math.random() < 0.5 ? 1 : -1);
    // 按图鉴水深分层：浅水鱼在上方、深水鱼在下方，下沉途中才能看到不同水层的生态。
    // 同一种鱼加一点个体差异，避免全挤在同一条水平线上。
    // 若指定了 layer（下潜换层补进来的鱼），就把它放在该水层的高度区间里，
    // 这样浅层鱼随镜头上移游出画面、当前层的鱼正好落在视野中央。
    let depthY;
    let layerCompensated = false;
    // 边缘游入的补鱼：从屏外起点平滑游到目标水层。相机静止（等待/咬钩/镜头归零）
    // 时视差不再推鱼，若直接 fillView 铺在可见屏就是"凭空出现"；有这条过渡，
    // 鱼才会真正从屏幕上/下边缘游进来。
    let entryGlide = null;
    if (opts.fillView) {
      // 入水首次/开局：鱼铺在当前可见屏幕。下潜时随视差上浮，逐条从上边缘游出；
      // 出屏后由 updateFish 从下方补新鱼进来，形成持续穿屏的动态。
      const camY = (this.descentCam || 0) * FISH_PARALLAX;
      if (opts.spreadColumn) {
        // 首竿沿整条下潜水柱铺开：t=0 落在入水可见区中部，t=1 落到钩将到达的最深处。
        // 旧式 camY+H*(0.35~0.95) 全挤在第一屏，水柱下半段是空的——下潜时鱼只出不进，
        // 中途空档、到底又补一堆。现在按 fishWorldScroll 摊到整条水柱，密度全程稳定。
        // 总数不增加（仍只有 target 条），只是把同样的鱼摊匀。
        const t = opts.spreadColumn.t;
        const ceiling = this.fishWorldCeiling() - 40;
        const top = camY + this.H * 0.5;
        const span = this.fishWorldScroll() - this.H * 0.4;
        depthY = top + span * t + rand(-36, 36);
        depthY = Math.min(depthY, ceiling);
      } else {
        depthY = camY + rand(this.waterTop() + 50, this.H - 50);
      }
      layerCompensated = true;
    } else if (opts.fromEdge) {
      // 相机静止时的补鱼（等待/咬钩/镜头归零重铺）：一律从【左右屏外】横向游入，
      // 在屏外就完成纵向就位，进入画面时是斜向/横向游动，绝不竖直上下滑。
      // 旧版有 mode 2/3「从屏幕上/下缘之外竖直滑入」：makeFish 末尾把它们的横向
      // 起点贴在目标槽位旁仅 10~70px，entryGlide 却让 y 从屏外笔直插值到目标层，
      // 于是鱼在屏幕中间几乎不横移、一路垂直上下游几百像素（dx≈1px、dy≈15px/帧），
      // 正是玩家偶尔撞见的"停钩后某个生物垂直上下"。镜头不动时上下穿屏本就是视差
      // 的效果、不是鱼自己游的，所以停钩补鱼统一走横向，像邻层的鱼游过来。
      const layer = opts.layer ?? layerOfRatio(this.underwaterDepthRatio());
      const targetY = this.layerWorldY(layer, rand(0.12, 0.88));
      const roll = Math.random();
      // mode: -1 左侧游入 / +1 右侧游入；opts.edgeMode 供测试固定方向。
      const mode = opts.edgeMode ?? (roll < 0.5 ? -1 : 1);
      depthY = targetY + rand(-this.H * 0.16, this.H * 0.16);
      entryGlide = { fromY: depthY, toY: targetY, t: 0, dur: rand(1.3, 2.1), mode };
      layerCompensated = true;
    } else if (opts.enterEdge) {
      // 换层/出屏补鱼：从【运动来向的屏幕之外】进入，随视差连续穿屏。
      // 下潜时鱼相对屏幕上浮，新鱼从下方屏外进；收线时鱼相对下沉，新鱼从上方屏外进。
      // 绘制时 screenY = y - cam*FISH_PARALLAX，故 baseY = cam*系数 + 屏幕边缘位置。
      // 这样鱼是从边缘游进来的，而不是在屏幕中间凭空出现（用户要的"互相动态过程"）。
      const camY = (this.descentCam || 0) * FISH_PARALLAX;
      const rising = this.phase === "tug" || this.phase === "landing";
      if (rising) {
        // 收线补鱼从【当前屏幕上方外缘】起步，世界 y 固定，不做额外的纵向插值：
        // 镜头沿原路上浮时，descentCam 递减、鱼按纯视差同速下沉穿屏，与周围鱼群
        // 严格处在同一个速度维度。
        // 旧版为了不越过静态层上沿 layerLo（按下潜到底的世界高度算，收线中途远在
        // 屏幕下方），用 1.1~1.8s 的 entryGlide 把新鱼的世界 y 硬拽 700~900px，
        // 再叠加视差，实测峰值达到常驻鱼的 ~6 倍——玩家看到的就是"某条新鱼突然
        // 飞速往下沉，其他鱼都正常"。收线结束切回水面时会整群重铺，不会残留串层鱼。
        depthY = camY - rand(30, 110);
        layerCompensated = true;
      } else {
        // 下潜补鱼从屏幕下边缘之外进，rand 让同批鱼【纵向错落】，
        // 随视差一条条上浮穿屏——连续鱼流，而不是同时到达的"一条带"。
        // 旧版 clamp 到 layerHi 单点，同批鱼 y 全相等，挤在屏幕底部一行。
        // 接近水柱尽头时屏幕下方已无空间（camY+H 超过世界下界），若还硬夹到下界
        // 又会全挤成一条线；此时改铺在当前可见区下缘，保持纵向错落。
        const ceiling = this.fishWorldCeiling() - 40;
        // 起点贴着屏幕下缘（外 10~110px）：下潜全程只有几秒，若放到 30~260px
        // 之外，一换一补进来的鱼赶不上镜头下沉，中途水柱会空一大段。
        const lower = camY + this.H + 10;
        if (lower < ceiling) {
          depthY = lower + Math.random() * Math.min(100, ceiling - lower);
        } else {
          // 屏幕下缘已越过世界下界：在可见区下缘到 ceiling 之间分散铺开。
          // 必须留 ceiling 以内的余量，否则 updateFish 会把它们全 clamp 到
          // 同一个 ceiling，又挤成一条水平线。
          const floor = Math.max(camY + this.H * 0.5, ceiling - 260);
          depthY = floor + Math.random() * Math.max(40, ceiling - floor);
        }
      }
      layerCompensated = true;
    } else if (opts.layer !== undefined) {
      // 鱼活在按镜头可见窗口切分的长水柱里（见 layerWorldY）：浅层占当前一屏，
      // 中/深层依次在下潜行程的后半段。绘制时统一 translate(0, -cam*FISH_PARALLAX)，
      // 镜头下沉浅水鱼出顶部、深水鱼从下方进入；收线回水面时中/深层已在屏外。
      depthY = this.layerWorldY(opts.layer, Math.random());
      layerCompensated = true;
    } else {
      depthY = depthToY(fishDepthRatio(def) + (Math.random() - 0.5) * 0.18, top, bottom);
    }
    // 分层鱼（含从边缘进场的）世界坐标可超出一屏，不能被 bottom 夹住——
    // 否则下潜行程里鱼全挤在首屏，走不完"从下边缘进、上边缘出"的整段。
    const y = layerCompensated ? depthY : clamp(depthY, top, bottom);
    // 水下环视：鱼活在世界带上（不是一屏），转头才看得到不同方向的鱼。
    // 分层常驻鱼（fillView/enterEdge）必须撒在【当前相机视野附近】，否则世界带
    // 比屏幕宽 2.6 倍，4 条目标鱼只有 1~2 条落在屏内，钩停稳的目标区就看着空。
    // 只有普通背景鱼才撒满整条带，供转头时看到别处的生态。
    const camX = this.lookCamX();
    const layered = opts.fillView || opts.enterEdge || opts.layer !== undefined;
    let worldX;
    if (layered) {
      // 分层鱼横向铺满整屏（含左右边缘各露出半条鱼），不能再只撒在中间一撮。
      // 关键：分层鱼【永远不能】走 atEdge 的边缘钉死——那会把 worldX 固定在
      // 屏幕左右两个点，连续补鱼就竖着叠成一列（用户截图四只鮟鱇叠在右侧）。
      // 分层鱼的"进场"是上下边缘（靠 y 视差），横向本就该在整屏内错开。
      worldX = (camX + rand(-W * FISH_X_SPREAD / 2, W * FISH_X_SPREAD / 2) + LOOK_WORLD_W) % LOOK_WORLD_W;
    } else if (atEdge) {
      worldX = camX + (dir > 0 ? -(W / 2 + 70) : W / 2 + 70);
    } else {
      worldX = (camX - LOOK_WORLD_W / 2 + rand(0.08, 0.92) * LOOK_WORLD_W + LOOK_WORLD_W) % LOOK_WORLD_W;
    }
    // 相机静止时的补鱼（fromEdge）：一律放到对应侧屏幕外，横向游向目标槽位，
    // 鱼真的在屏幕里横着游过去；纵向在屏外就就位好，入场不会竖直上下滑。
    // 每条鱼从哪一侧进由 fromEdge 分支独立掷出，所以同批补鱼不会"齐刷刷从一边冒出"。
    let screenX = this.view === "under" ? this.lookScreenX(worldX)
      : (atEdge ? (dir > 0 ? -64 : W + 64) : rand(20, W - 20));
    if (opts.fromEdge && entryGlide) {
      const mode = entryGlide.mode ?? (Math.random() < 0.5 ? -1 : 1);
      const side = mode === -1 || mode === 1 ? mode : (Math.random() < 0.5 ? -1 : 1);
      const enterDir = -side; // 从右侧进就向左游，头朝行进方向
      const margin = W * 0.5 + rand(50, 130);
      if (this.view === "under") {
        entryGlide.fromX = (camX + side * margin + LOOK_WORLD_W * 2) % LOOK_WORLD_W;
        entryGlide.targetX = worldX;
        entryGlide.enterDir = enterDir;
        worldX = entryGlide.fromX;
      } else {
        entryGlide.fromX = W * 0.5 + side * margin;
        entryGlide.targetX = screenX;
        entryGlide.enterDir = enterDir;
        screenX = entryGlide.fromX;
      }
    }
    return {
      def,
      dir: opts.fromEdge && entryGlide ? entryGlide.enterDir : dir,
      worldX,
      x: screenX,
      baseY: y,
      y,
      layerCompensated,
      // 记下补鱼时所属的水层档：深海某些档没有本层常驻种，会用邻近层的鱼兜底，
      // 此时不能靠 fishLayer(def) 判断该不该重新撒到视野里，否则整层鱼全留在屏外。
      spreadLayer: opts.layer ?? null,
      layerFade: opts.layerFade ?? 1,
      // 入场方式标记：enterEdge=从屏幕外进场（换层/补鱼），fillView=铺满可见屏（开局/停稳），
      // fromEdge=相机静止时从边缘游入；entryGlide 是真正驱动平滑入场的状态。
      // 仅作记录便于调试/测试，运动逻辑只看 layerCompensated。
      enterEdge: !!opts.enterEdge,
      fillView: !!opts.fillView,
      fromEdge: !!opts.fromEdge,
      entryGlide,
      // 停钩/咬钩时锁定的横向锚点：鱼围绕它小幅巡游，守住整屏均匀分布。
      // 下潜/收线阶段不生效，鱼照旧随视差穿屏。
      patrolAnchor: null,
      retiring: false,
      speed: def.speed * rand(0.86, 1.14) * (W / 750),
      bob: rand(0, 4),
      phase: rand(0, Math.PI * 2),
      ...opts.extra,
      // 限时访客：游过一次就离场，冷却后再来，不像常驻小鱼那样无限循环霸屏。
      // 大稀客（rare/legend/myth）强制访客身份，且必须放在 opts.extra 展开【之后】——
      // 旧版放在前面，补鱼路径的 extra.role="community" 会把它覆盖成常驻鱼，
      // 于是稀有大生物绕过同屏上限、永不游走（同屏一堆鲨鱼/海龟的根因）。
      visitor: isBigVisitor(def) || !!opts.visitor || !!(opts.extra && opts.extra.visitor),
      role: isBigVisitor(def) ? "visitor"
        : (opts.role || (opts.extra && opts.extra.role) || "community"),
    };
  }

  /**
   * 常驻鱼池：只抽普通+高级，大稀客交给限时访客通道，避免稀有生物霸屏。
   * used 统计当前同屏各物种条数，同一种最多一条——一屏里同种成对出现
   * （蓝鱼×2、海星×2）重复感强；群游交给饵鱼，图鉴生物保持单条多样。
   */
  communityFish(used = null) {
    const pool = fishForSea(this.levelDef.sea).filter(isCommunityFish);
    const pick = pickCommunityDef(pool, Math.random, used, 99);
    if (pick) return pick;
    // 极端兜底（某海域全是稀客时）：仍给一条可游的小鱼，不让水里空掉。
    return fishForSea(this.levelDef.sea)[0] || FISH[0];
  }

  /**
   * 指定水层档的常驻鱼：按真实海洋垂直生态带选物种池，而不是整条水柱
   * 都抽当前海域的鱼。午夜深渊的上层是蓝海鱼、中层是暮光带鱼、底层才是深渊鱼；
   * 钓获判定仍走本海域 pickFish，不受这里影响。
   */
  communityFishForLayer(layer, used = null, sea = this.levelDef.sea) {
    const bandSea = bandSeaForLayer(sea, layer);
    const all = fishForSea(bandSea).filter(isCommunityFish);
    // 常驻池只放普通 + 高级鱼。rare/legend/myth 一律走 updateLegendVisitors 的
    // 限时访客通道：游过一次即离场、同屏最多一条。旧版把 rare 也塞进常驻候选，
    // 补鱼时又用 extra.role="community" 覆盖掉 visitor 标记，稀有大生物就变成
    // 永不离场的背景鱼、绕开同屏上限——同屏一堆鲨鱼/海龟的根因（用户实测反馈）。
    // 深海层普通鱼少不会空：下面 pool<2 会退回本带整池，仍有 3~7 种常驻鱼轮转。
    const candidates = all;
    // 同海域内仍按水深细分三层；跨深度带借鱼时用该带整池，保证浅/中/底物种明显不同。
    let pool = bandSea === sea ? fishForLayer(sea, layer, candidates) : candidates;
    // 某些海域本层的广布鱼不足两种（阳光浅滩底层只有扇贝、蓝色海域中层空池、
    // 幽暗海沟底层空池），继续按单一主层抽就会让整屏刷同一种鱼。
    // 不足两种时退回本带整池：都在同一海域，物种仍真实，只是不再单调。
    if (pool.length < 2) pool = candidates;
    if (!pool.length) pool = fishForSea(sea).filter(isCommunityFish);
    if (!pool.length) return all[0] || FISH[0];
    // 自己按物种轮转，而不是 pickCommunityDef——后者内部 filter(isCommunityFish)
    // 会滤掉大稀客；这里候选池本身已全是常驻鱼，轮转保证同层多种鱼均匀出场。
    const counts = new Map();
    for (const [id, n] of used || []) counts.set(id, n);
    const min = Math.min(...pool.map((def) => counts.get(def.id) || 0));
    const least = pool.filter((def) => (counts.get(def.id) || 0) === min);
    return least[Math.floor(Math.random() * least.length)];
  }

  /**
   * 换层/补鱼后只把本层常驻鱼【横向】按槽位错开，不碰纵向。
   * 纵向位置由 fillView/enterEdge 决定并随视差连续穿屏——绝不能在换层时
   * 把鱼重钉到层中心（那会让鱼在屏幕中间凭空出现/消失，破坏"互相动态过程"）。
   */
  spreadLayerFishX(layer) {
    const cam = this.lookCamX();
    // 只把【纵向还在屏内】的分层鱼拉回横向视野，纵向坐标一概不动：
    // 旧层鱼靠视差穿出屏幕后，若横向漂到屏外就永远占位却看不见，水柱会空。
    // 下潜/收线途中同样要排，否则沿途鱼从边缘生成后一路漂走，中途看着没鱼。
    const here = this.fish.filter((fish) => {
      if (fish.approaching || fish.biteOnly || fish.passing) return false;
      if (!fish.layerCompensated) return false;
      const screenY = fish.y - (this.descentCam || 0) * FISH_PARALLAX;
      return screenY > -FISH_EXIT_MARGIN && screenY < this.H + FISH_EXIT_MARGIN;
    });
    if (!here.length) return;
    const byId = new Map();
    for (const fish of here) {
      const id = fish.def?.id || "?";
      if (!byId.has(id)) byId.set(id, []);
      byId.get(id).push(fish);
    }
    const ordered = [];
    for (let i = 0; ordered.length < here.length; i += 1) {
      for (const list of byId.values()) if (list[i]) ordered.push(list[i]);
    }
    // 停钩/咬钩：相机静止，鱼不再靠纵向视差穿屏。此时必须把【所有】常驻鱼
    // （不只屏外鱼）锁到均匀锚点，否则补进来的鱼横向随机撒、又各自单方向漂，
    // 盯久了就挤成中间一撮（用户反复反馈的观感）。锚点只在 waiting/bite 生效，
    // 下潜/收线阶段 updateFish 无视它，鱼照旧随视差穿屏、出屏回收。
    const settled = this.phase === "waiting" || this.phase === "bite";
    // 相邻锚点间距 = 一屏跨度 /(n-1)；巡游幅度取它的 1/3，保证相邻鱼的
    // 摆动范围不重叠（否则又挤成一撮，用户在 6 条鱼时看到 5/18/59 聚成堆）。
    const slotStep = ordered.length > 1 ? W * FISH_X_SPREAD / (ordered.length - 1) : W;
    ordered.forEach((fish, i) => {
      const xSlot = spreadSlot(i, ordered.length);
      // 以相机为中心横向铺满完整一屏，首尾鱼中心正好落在左右屏幕边缘，
      // 不再让常驻鱼只在画面中间一撮里打转。
      const worldX = (cam + (xSlot - 0.5) * W * FISH_X_SPREAD + LOOK_WORLD_W) % LOOK_WORLD_W;
      if (settled) {
        // 平滑游到锚点（不瞬移），到达后由 updateFish 围绕锚点缓慢巡游守住位置。
        fish.patrolAnchor = worldX;
        fish.patrolSpan = slotStep / 3;
        fish.slotTargetX = worldX;
        // 斜向入场的鱼：把入场横移的终点同步成最终槽位，避免"先滑到随机 x、
        // 再由槽位拉过去"的二次横移。起点与朝向保持 makeFish 时的屏外侧。
        if (fish.entryGlide && fish.entryGlide.fromX != null) {
          fish.entryGlide.targetX = worldX;
        }
      } else if (!this.lookIsVisible(fish.worldX, FISH_EXIT_MARGIN)) {
        // 行进中只把漂出视野的拉回来，屏内鱼保持原巡游位置不横跳。
        fish.patrolAnchor = null;
        fish.slotTargetX = worldX;
      }
    });
  }

  /** 兼容旧调用：只做横向错开（纵向不再重钉，避免换层位置跳变）。 */
  spreadLayerFish(layer) {
    this.spreadLayerFishX(layer);
  }

  /**
   * 下潜/收线换层：镜头进入新的水层档时补进该层常驻鱼。
   * 旧层鱼不再淡出/加速退场——它们活在世界固定水层，随镜头视差连续穿屏，
   * 下潜向上浮出上边缘、收线向下沉出下边缘。新鱼从运动来向的屏幕外游入。
   * 一次性咬钩鱼、访客、正在接近的鱼、小鱼群都不动，避免打断钓鱼流程。
   */
  syncDepthLayer() {
    // 下潜是浅→深换场；收线/出水时镜头原路上浮，鱼群也要深→浅倒着换回来。
    if (this.view !== "under" || !this.hook) return;
    if (!["dropping", "tug", "landing"].includes(this.phase)) return;
    const layer = layerOfRatio(this.underwaterDepthRatio());
    if (layer === this.activeFishLayer) return;
    // 入水首次换层（-1 → 0）：直接清掉水面残留的鱼群，不与浅海鱼叠加淡出。
    // 否则水面的鱼一边淡出、浅海鱼一边淡入，入水一屏会挤十几条，很假。
    const firstEntry = this.activeFishLayer < 0;
    this.activeFishLayer = layer;
    // 换层【不再】把旧层鱼标记退场/加速拽走。鱼活在世界固定水层，随镜头视差
    // 连续穿屏：下潜时浅层鱼一路向上浮出上边缘，收线时深层鱼一路向下沉出下边缘，
    // 这才是"互相动态的过程"。旧层鱼继续留在鱼群，靠视差自然离开视野。
    if (firstEntry) {
      // 入水首次：清掉水面残留鱼群，铺满可见屏幕的一层浅水鱼。
      // 水面残留的限时访客不带水层坐标，切到水下会钉在浅水屏位，必须清掉；
      // 咬钩候选（biteOnly）虽然也是 visitor，但由独立路径接管，要保留。
      const keep = this.fish.filter((fish) => fish.approaching || fish.biteOnly
        || fish.role === "shoal" || fish.swallowT !== undefined);
      this.fish = keep;
    }
    // 兜底：历史上从水面路径漏进来的普通常驻鱼没有水层坐标，y 是屏幕坐标，
    // 强行转成世界坐标会把浅水鱼带进深水背景。直接清掉，下面按当前层重新撒鱼。
    this.fish = this.fish.filter((fish) => fish.layerCompensated || fish.approaching
      || fish.biteOnly || fish.swallowT !== undefined
      || fish.role === "visitor" || fish.role === "shoal" || fish.predationRole);
    // 只有【入水首次】才按 target 铺满可见屏（fillView）。
    //
    // 关键修复（用户反复反馈"下潜/收线一下子冒出一大堆鱼"的根因）：
    // 旧实现每次换层都按本层 target 补满，而旧层鱼随视差还留在屏内没退场，
    // 浅/中/深三层各补 4 条 → 总数叠到 12 条，全挤在视野里。
    // 正确模型：常驻鱼活在世界水柱里随视差连续穿屏，出屏一条由 updateFish
    // 一换一补一条，总数恒定；换层只是"接下来补进来的鱼换成新层品种"，
    // 绝不额外灌鱼。入水首次没有旧鱼，才需要一次性铺满当前可见屏。
    if (firstEntry) {
      // 入水铺鱼按停钩密度铺够：整条水柱 distribute 好，钩下沉到目标层时
      // 那里已经有鱼在游，停钩不再需要额外补鱼（避免四面八方涌入）。
      const target = this.communityTarget(true);
      const used = this.communityUsed(this.fish.filter((fish) => !fish.approaching));
      const alive = this.fish.filter((fish) => fish.spreadLayer === layer
        && !fish.approaching && !fish.passing).length;
      const refill = Math.max(0, target - alive);
      for (let i = 0; i < refill; i += 1) {
        // 入水的鱼沿【整条下潜水柱】均匀铺开：t=0 落在入水可见区，t=1 落在钩将要到达的深处。
        // 旧版名义上"一半铺水柱"，实际 spreadColumn 的落点 camY+H*(0.35~0.95) 全在第一屏，
        // 于是开局挤满、下潜只出不进中途空、到底 fillSettledFish 又补一堆（用户实测"两头挤中间空"）。
        // 沿水柱摊匀后，下潜时鱼随视差一条条浮上来，屏内密度全程稳定，总数仍只有 target 条。
        const t = refill > 1 ? i / (refill - 1) : 0;
        // 铺得越深用越深水层的鱼种，避免浅海小丑鱼出现在深水背景。
        const fishLayer = Math.min(DEPTH_LAYERS - 1, layer + Math.round(t * (DEPTH_LAYERS - 1 - layer)));
        const def = this.communityFishForLayer(fishLayer, used);
        used.set(def.id, (used.get(def.id) || 0) + 1);
        // rare 在这里是"本层背景巡游"，不是限时访客：标成 community 才不会刚撒进视野就游走。
        const fish = this.makeFish(true, {
          def, layer: fishLayer, layerFade: 1, fillView: true,
          spreadColumn: { t },
          extra: { visitor: false, role: "community" },
        });
        this.fish.push(fish);
      }
    }
    // 横向错开：把纵向还在屏内的分层鱼按槽位分布，不挤成一列；纵向不动。
    // 下潜和收线途中也要排（不是只在入水首次），否则沿途鱼从边缘生成后横向漂走，
    // 中途看着水柱是空的。
    this.spreadLayerFishX(layer);
  }

  /** 当前常驻鱼按物种计数，供限额抽样使用。 */
  communityUsed(list = this.fish) {
    const used = new Map();
    for (const fish of list || []) {
      if (!fish?.def) continue;
      used.set(fish.def.id, (used.get(fish.def.id) || 0) + 1);
    }
    return used;
  }

  /**
   * 常驻鱼目标条数：真实海洋里视野中只有零星几条，越深越稀疏。
   * 旧算法把水下按世界带放大到 11 条、撒鱼又集中到一屏，结果一屏挤了七八条
   * 不同生物，既不科学也没下潜的孤寂感。现在水面仍按鱼群数量展示，
   * 水下按当前生态层少量配置：下潜沿途浅/中/深各 4 条，不会越沉越空；
   * 钩停稳的目标层补到 6 条（深层游动会游出视野，留 6 条才有 4 条左右常驻可见）。
   * 关键上限：不能超过本海域鱼池的"物种限额总容量"（独居/中大型各 1、小体型各 2），
   * 否则 pickCommunityDef 在容量用尽后会 fallback 重新放行超限物种，导致章鱼/乌贼扎堆。
   */
  communityTarget(forceSettled = false) {
    // base 已含鱼饵 fishAdd（9 + 加成）。水下按原本"沿途 4 条 / 停稳 6 条"
    // 的密度换算，无饵时数值完全不变；旧版把水下写死成 4/6，鱼饵加的鱼
    // 全被 addSchool 的 cap 卡掉，"鱼群+6"根本没兑现。
    const base = biteOdds(this.save, this.levelDef.id, activeItems(this)).fishCount;
    let want = base;
    if (this.view === "under") {
      // 下潜沿途少量；钩停稳的目标层撑起 8 秒等待和咬钩演出，需比沿途多一些。
      // forceSettled：入水铺鱼时提前按停钩密度铺够，这样钩下沉到目标层时鱼已经
      // 在那层游动，不必在停钩那一刻从四面八方补一批（用户"钩只是下落到这"的诉求）。
      const settled = forceSettled || ["waiting", "bite", "tug", "landing"].includes(this.phase);
      want = Math.max(2, Math.min(base + (settled ? -3 : -5), 14));
    }
    // 容量口径必须与 communityFishForLayer 的候选池一致：常驻池只含普通+高级，
    // 稀有大生物走限时访客通道、不占常驻容量。幽暗海沟/幽蓝海沟这类深海海域
    // 常驻种少（3~7 种），容量会压低目标条数，但换来的是同屏不再堆大生物；
    // 目标区的密度靠限时访客经过和饵鱼群补观感，不再靠 rare 常驻硬凑。
    const all = fishForSea(this.levelDef.sea);
    const pool = all.filter(isCommunityFish);
    const capacity = pool.reduce((sum, def) => sum + speciesLimit(def), 0);
    return Math.min(want, capacity);
  }

  /**
   * 水下常驻鱼的统一撒鱼参数。任何在钓鱼过程中补进来的鱼都必须走这里：
   * 旧版 addSchool/replaceCaughtFish 用 makeFish 的默认屏幕坐标，补出来的鱼
   * 没有 layerCompensated，收线时钩和背景一路上升，它们却钉在浅水屏位，
   * 就是"鱼全跑到浅水区"反复复发的根源。相机停稳时改走 fromEdge，鱼从屏幕
   * 边缘游进来（entryGlide 平滑过渡），不再在可见屏里凭空冒出来。
   */
  underwaterCommunityOpts(layer, base = {}) {
    const settled = ["waiting", "bite"].includes(this.phase);
    return {
      ...base,
      layer,
      layerFade: 1,
      ...(settled ? { fromEdge: true } : { enterEdge: true }),
      extra: { role: "community", ...(base.extra || {}) },
    };
  }

  /** 开局鱼群：尽量分散，避免一上来糊成一团。 */
  spawnSchool() {
    const under = this.view === "under";
    const count = this.communityTarget();
    const list = [];
    const gapOf = (a, b) => under
      ? Math.hypot(lookWorldDist(a.worldX, b.worldX, LOOK_WORLD_W), (a.y - b.y) * 1.6)
      : Math.hypot(a.x - b.x, (a.y - b.y) * 1.6);
    for (let i = 0; i < count; i += 1) {
      let pick = null;
      let pickGap = -1;
      for (let attempt = 0; attempt < 8; attempt += 1) {
        const def = this.communityFish(this.communityUsed(list));
        const candidate = under
          ? this.makeFish(true, this.underwaterCommunityOpts(
            layerOfRatio(this.underwaterDepthRatio()), { def },
          ))
          : this.makeFish(false, { def });
        const gap = list.length ? Math.min(...list.map((fish) => gapOf(fish, candidate))) : 999;
        if (gap > pickGap) {
          pickGap = gap;
          pick = candidate;
        }
        if (gap > 96) break;
      }
      list.push(pick);
    }
    this.fish = list;
  }

  /** 补鱼：从画面外游进来，鱼群数量平滑维持，不会整群瞬间刷新。 */
  addSchool(count) {
    const cap = this.communityTarget();
    for (let i = 0; i < count && this.fish.length < cap; i += 1) {
      const def = this.communityFish(this.communityUsed());
      this.fish.push(this.view === "under"
        ? this.makeFish(true, this.underwaterCommunityOpts(
          layerOfRatio(this.underwaterDepthRatio()), { def },
        ))
        : this.makeFish(true, { def }));
    }
  }

  /** 咬钩的那条鱼离场后，补一条常驻小鱼；不再用 pickFish 随机补，否则稀有大生物会越钓越多。 */
  replaceCaughtFish(fish) {
    const index = this.fish.indexOf(fish);
    if (index < 0) return;
    const def = this.communityFish(this.communityUsed());
    this.fish[index] = this.view === "under"
      ? this.makeFish(true, this.underwaterCommunityOpts(
        fish.spreadLayer ?? layerOfRatio(this.underwaterDepthRatio()), { def },
      ))
      : this.makeFish(true, { def });
  }

  openSuccess() {
    const fish = this.hooked;
    const first = !(Number(this.save.caught[fish.id]) > 0);
    this.save.caught[fish.id] = (Number(this.save.caught[fish.id]) || 0) + 1;
    this.save.coins += fish.coins;
    this.runCaught += 1;
    this.runCoins += fish.coins;
    recordCatch(this.save, fish, first, fish.coins);
    const clearedNow = this.runCaught >= this.levelDef.goal;
    let stars = 0;
    let levelUp = null;
    if (clearedNow) {
      recordClear(this.save, this.levelDef.id);
      stars = starsFor(this.runFails, this.levelDef.goal);
      const prev = Number(this.save.cleared[this.levelDef.id]) || 0;
      if (stars > prev) this.save.cleared[this.levelDef.id] = stars;
      // 通关弹窗要讲清「升关到底得到了什么」：下一关编号、是否跨入新海域。
      const nextId = this.levelDef.id + 1;
      const nextDef = nextId <= LEVEL_COUNT ? levelDef(nextId) : null;
      levelUp = {
        from: this.levelDef.id,
        to: nextDef ? nextDef.id : null,
        newSea: nextDef && nextDef.sea !== this.levelDef.sea ? nextDef.seaName : null,
        tint: nextDef ? (SEA_INFO[nextDef.sea]?.tint || "#ffd77a") : "#ffd77a",
      };
    }
    this.persist();
    this.popup = {
      type: clearedNow ? "clear" : "success",
      fish,
      amount: fish.coins,
      first,
      stars,
      levelUp,
      age: 0,
      autoIn: clearedNow ? null : 2.6,
    };
    this.phase = "result";
    this.hook = null;
    this.tug = null;
    this.holding = false;
    // 提前画好分享卡：点击分享时同步交给微信，避免异步等待拉不起分享面板。
    this.prepareShare(fish);
  }

  /**
   * 预生成当前钓获的分享图：进弹窗就画好并缓存 dataURL/临时文件，
   * 这样点击分享时能在同步调用栈里立即把 imageUrl 交给 wx.shareAppMessage
   * （微信要求分享必须在点击的同步栈里触发，不能 await 异步生成的图）。
   */
  prepareShare(fish) {
    try {
      const canvas = this._shareCanvas || (this._shareCanvas = createCanvas());
      canvas.width = SHARE_W;
      canvas.height = SHARE_H;
      const ctx = canvas.getContext("2d");
      const art = this.images[fish.colorKey];
      const seaName = SEA_INFO[fish.sea]?.name || "海洋";
      drawShareCard(ctx, fish, art, seaName);
      this._shareTitle = shareTitle(fish);
      this._shareReady = false;
      exportCanvasImage(canvas).then((url) => {
        this._shareImageUrl = url;
        this._shareReady = true;
      });
    } catch {
      this._shareImageUrl = "";
      this._shareTitle = shareTitle(fish);
      this._shareReady = true;
    }
  }

  /** 点击"分享给好友"：同步发起分享，Web 端已有 dataURL 可一并带图。 */
  shareCatch() {
    const title = this._shareTitle || shareTitle(this.popup?.fish || {});
    const kind = shareContent({
      title,
      imageUrl: this._shareImageUrl || "",
      query: "from=catch",
    });
    if (kind === "copy") this.showToast("邀请文案已复制，发给好友吧", "success");
    else if (kind === "system") this.showToast("选择好友发送邀请", "success");
    else if (kind === "wechat") this.showToast("已拉起分享", "success");
    else this.showToast("当前环境暂不支持分享", "warn");
    playClick();
  }

  onPopup(id) {
    if (id === "share") {
      this.shareCatch();
      return;
    }
    if (id === "dim" && this.popup?.type === "settings") {
      this.popup = null;
      playClick();
    } else if (id === "settings-close") {
      this.popup = null;
      playClick();
    } else if (id === "bgm-toggle") {
      const enabled = setBgmEnabled(this.save.bgmEnabled === false);
      this.save.bgmEnabled = enabled;
      this.persist();
      this.showToast(enabled ? "背景音乐已开启" : "背景音乐已关闭");
      playClick();
    } else if (id === "continue") this.continueRound();
    else if (id === "exit-yes") this.goHome();
    else if (id === "exit-no") {
      this.popup = null;
      playClick();
    } else if (id === "home") this.goHome();
    else if (id === "next") this.nextLevel();
    else if (id === "snap-shop") this.goGearShop();
    else if (id === "snap-continue") this.continueRound();
    else if (id === "shop-buy-yes") {
      // 只执行确认时记下的动作，确认过程中状态变化不会误扣款。
      const action = this.popup?.action;
      this.popup = null;
      if (action) this.commitShopAction(action);
    } else if (id === "shop-buy-no") {
      this.popup = null;
      playClick();
    }
  }

  /** 断装备后直接带玩家到鱼具页：保留本局进度，只把界面切到商店。 */
  goGearShop() {
    playClick();
    this.popup = null;
    this.popupDelay = 0;
    this.snapFx = null;
    this.rodBroken = false;
    this.phase = "idle";
    this.holding = false;
    this.hook = null;
    this.tug = null;
    this.screen = "shop";
    this.shopTab = "gear";
    this.shopOddsOpen = false;
    this.shopScroll = 0;
    this.toast = null;
  }

  continueRound() {
    playClick();
    const first = this.popup?.first;
    this.popup = null;
    this.popupDelay = 0;
    this.rodBroken = false; // 确认后换上新竿/修好，竿身复原
    this.phase = "idle";
    this.autoCastT = 0;
    this.hook = null;
    this.hooked = null;
    this.tug = null;
    this.holding = false;
    if (first && this.popup?.fish) {
      const seaName = SEA_INFO[this.popup.fish.sea]?.name || "图鉴";
      this.showToast(`解锁「${this.popup.fish.name}」· ${seaName}图鉴`);
    }
    if (this.fish.length < 6) this.addSchool(6 - this.fish.length);
  }

  nextLevel() {
    const next = this.levelDef.id + 1;
    if (next > LEVEL_COUNT || !isLevelOpen(this.save.cleared, next)) {
      this.goHome();
      return;
    }
    playClick();
    this.save.selected = next;
    this.persist();
    this.popup = null;
    this.beginLevel(true);
  }

  /** 从海域地图出发：跳回首页，关卡定位到该海域最新（最深已解锁）关，由玩家再从首页点开始钓鱼。 */
  enterMapSea() {
    const sea = this.mapSea;
    if (!sea) {
      this.showToast("先选择一片海域");
      return;
    }
    const range = seaLevelRange(sea);
    if (!range || !isLevelOpen(this.save.cleared, range.start)) {
      this.showToast("通关前一海域后解锁");
      return;
    }
    const open = unlockedThrough(this.save.cleared);
    // 该海域最新关：取海域终点与全局已解锁进度的较小值。
    let level = Math.min(range.end, open);
    level = clamp(level, range.start, range.end);
    if (!isLevelOpen(this.save.cleared, level)) level = range.start;
    this.save.selected = level;
    this.persist();
    this.goHome();
    this.showToast(`已定位 ${SEA_INFO[sea].name} · 第 ${level} 关`);
  }

  goHome() {
    playClick();
    this.popup = null;
    this.popupDelay = 0;
    this.snapFx = null;
    this.rodBroken = false;
    this.lastRodCut = null;
    this.toast = null;
    this.dexDetail = null;
    this.phase = "idle";
    this.autoCastT = 0;
    this.holding = false;
    this.tug = null;
    this.hook = null;
    this.hooked = null;
    this.jumps = [];
    this.jumpCooldown = rand(2.2, 4.5);
    this.screen = "home";
  }

  showToast(message, kind = "info") {
    if (!message) return;
    // 失败提示停留更久、更醒目，避免玩家错过「鱼脱钩了」。
    const life = kind === "warn" ? 2.8 : kind === "success" ? 2.2 : 1.5;
    this.toast = { message, kind, life, maxLife: life };
  }

  /** 人物表情 + 头顶冒泡文字。type: happy/sad/focus/surprise。 */
  setReaction(type, text, life = 2.2) {
    this.reaction = { type, text, life, maxLife: life };
  }

  /** 单项绘制出错时只丢这一项，不让整屏钓鱼画面变成空背景。 */
  safeDraw(fn) {
    const ctx = this.ctx;
    ctx.save();
    try {
      fn();
    } catch (err) {
      this.frameErrors = Math.min((this.frameErrors || 0) + 1, 5);
      if (this.frameErrors <= 5) console.error("[draw]", err);
    } finally {
      ctx.restore();
    }
  }

  render() {
    const ctx = this.ctx;
    this.hits = [];
    // 上一帧若某个特效抛异常，save() 可能没有配对的 restore()，
    // 残留的 globalAlpha / 合成模式 / 变换会让整屏背景或 HUD 莫名消失。
    // 每帧开始强制归一画布状态，把偶发异常限制在单帧内。
    try {
      ctx.globalAlpha = 1;
      ctx.globalCompositeOperation = "source-over";
      // transform 要恢复到 resize() 设的 DPR/视口基准，不能清零，
      // 否则整局画面会缩到左上角一小块。
      const s = (this.pixelRatio || 1) * (this.viewScale || 1);
      ctx.setTransform(s, 0, 0, s, 0, 0);
      ctx.shadowBlur = 0;
      ctx.shadowOffsetX = 0;
      ctx.shadowOffsetY = 0;
      ctx.shadowColor = "transparent";
      ctx.lineWidth = 1;
      ctx.setLineDash?.([]);
    } catch { /* 老平台可能不支持个别属性，忽略即可 */ }
    ctx.clearRect(0, 0, W, this.H);
    if (this.screen === "loading") {
      this.drawLoading();
      return;
    }
    if (this.screen === "home") this.drawHome();
    else if (this.screen === "map") this.drawMap();
    else if (this.screen === "farm") this.drawFarm();
    else if (this.screen === "book") this.drawBook();
    else if (this.screen === "shop") this.drawShop();
    else this.drawSea();
    if (this.snapFx) this.safeDraw(() => this.drawSnapFx());
    if (this.popup && this.popupDelay <= 0) this.safeDraw(() => this.drawPopup());
    if (this.toast) this.safeDraw(() => this.drawToast());
  }

  drawLoading() {
    const ctx = this.ctx;
    ctx.fillStyle = "#123a5c";
    ctx.fillRect(0, 0, W, this.H);
    this.text("海域准备中…", W / 2, this.H / 2, 22, "#f4fbff", "center");
    if (this.missing.length) {
      this.text("缺少贴图", W / 2, this.H / 2 + 36, 16, "#ffd2d2", "center");
      this.text(this.missing.slice(0, 4).join("、"), W / 2, this.H / 2 + 62, 13, "#ffd2d2", "center", W - 40);
    }
  }

  /**
   * 首页直接使用玩家设计的原稿：角色、海面、卡片、按钮都保持设计稿原本的美术。
   * 这里只做两件事：让画面可以轻微环视；把会变化的金币/关卡数值盖到正确位置，
   * 并把点击热区对齐到设计稿里的控件。
   */
  drawHome() {
    const ctx = this.ctx;
    const art = this.images.bg_home_design || this.images.bg_sunset;
    if (!art) {
      // 贴图加载中的兜底，避免黑屏。
      ctx.fillStyle = "#e8a888";
      ctx.fillRect(0, 0, W, this.H);
      return;
    }
    // 首页所有 UI（金币卡、右侧球列、开始按钮）都烘焙在这张设计稿里，只能靠整图
    // 缩放/偏移对齐。设计稿是 1122×1920（9:15.4），真机屏幕更瘦长（如 390×845）；
    // 若按高度 cover，横向会溢出，右侧球列被切掉一半、左侧金币卡贴边。
    // 改为按「UI 安全区」限制缩放：设计稿里最外侧 UI 约 x∈[100,1060]，
    // 让这段完整落在屏幕左右边距内，纵向多出的空白用设计稿顶部云霞/底部水面延伸。
    const artW = art.width;
    const artH = art.height;
    const sideMargin = 10;
    const uiLeft = 100;
    const uiRight = 1060;
    const uiW = uiRight - uiLeft;
    const scale = Math.min(this.H / artH, (W - sideMargin * 2) / uiW);
    const dw = artW * scale;
    const dh = artH * scale;
    // 让 UI 安全区水平居中：两侧留白相等，右侧球列不会被屏幕边缘裁切。
    const ox = (W - uiW * scale) / 2 - uiLeft * scale;
    const oy = (this.H - dh) / 2;
    // 首页是静态主界面：人物、船、鱼竿都画在这一张设计稿里，环视时整图平移
    // 会让前景跟着视角一起动，破坏第三人称"人物钉死"的观感。这里彻底固定，
    // 环视（lookX/lookY）只在水面/水下玩法里生效。
    ctx.drawImage(art, ox, oy, dw, dh);
    // 纵向留白用设计稿顶部/底部的窄条延伸，避免露出纯色断层；窄条取自极边缘，
    // 拉伸后与原图顶/底同色，接缝几乎不可见。
    if (oy > 0.5) {
      const edge = 24;
      ctx.drawImage(art, 0, 0, artW, edge, ox, 0, dw, oy + 1);
      ctx.drawImage(art, 0, artH - edge, artW, edge, ox, oy + dh - 1, dw, oy + 1);
    }
    this.homeLayout = { scale, ox, oy };

    // 设计稿里的旧标题已在贴图上去掉（用相邻云霞纹理融合，保留原图构图与
    // UI 对齐），这里直接绘制新游戏名即可，不需要再盖渐变底板。
    this.drawHomeHeader();

    this.drawJumps();
    this.drawHomeLiveValues();
    this.drawHomeMapButton();
    this.drawHomeHotspots();
    this.drawHomeSettings();
  }

  drawHomeMapGlyph(cx, cy, r) {
    const ctx = this.ctx;
    const k = r / 32;
    ctx.save();
    ctx.translate(cx, cy - r * 0.16);
    ctx.scale(k, k);
    ctx.lineJoin = "round"; ctx.lineCap = "round";
    const RR = 12.5;
    const rim = ctx.createLinearGradient(0, -RR, 0, RR);
    rim.addColorStop(0, "#fff4c8"); rim.addColorStop(0.5, "#f6c352"); rim.addColorStop(1, "#d98b22");
    ctx.fillStyle = rim; ctx.strokeStyle = "#b9852e"; ctx.lineWidth = 1;
    ctx.beginPath(); ctx.arc(0, 0, RR, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    ctx.shadowColor = "transparent";
    ctx.strokeStyle = "rgba(255,255,255,0.9)"; ctx.lineWidth = 1.4;
    ctx.beginPath(); ctx.arc(0, 0, RR - 1, Math.PI * 1.08, Math.PI * 1.58); ctx.stroke();
    const face = ctx.createLinearGradient(0, -RR, 0, RR);
    face.addColorStop(0, "#ffffff"); face.addColorStop(1, "#dcecf8");
    ctx.fillStyle = face; ctx.strokeStyle = "rgba(150,110,40,0.5)"; ctx.lineWidth = 0.8;
    ctx.beginPath(); ctx.arc(0, 0, RR - 3, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    ctx.fillStyle = "#e0a832";
    [[0, -1], [1, 0], [0, 1], [-1, 0]].forEach(([dx, dy]) => {
      ctx.beginPath();
      ctx.moveTo(dx * (RR - 4), dy * (RR - 4));
      ctx.lineTo(dx * (RR - 6.5) - dy * 1.1, dy * (RR - 6.5) + dx * 1.1);
      ctx.lineTo(dx * (RR - 6.5) + dy * 1.1, dy * (RR - 6.5) - dx * 1.1);
      ctx.closePath(); ctx.fill();
    });
    ctx.restore();
    ctx.save();
    const fs = Math.max(11, Math.round(r * 0.42));
    ctx.font = `700 ${fs}px "PingFang SC", "Microsoft YaHei", sans-serif`;
    ctx.textAlign = "center"; ctx.textBaseline = "middle"; ctx.lineJoin = "round";
    ctx.lineWidth = 3; ctx.strokeStyle = "rgba(120,58,10,0.62)";
    ctx.shadowColor = "rgba(0,0,0,0.28)"; ctx.shadowBlur = 3; ctx.shadowOffsetY = 1;
    const ty = cy + r * 0.5;
    ctx.strokeText("地图", cx, ty);
    ctx.fillStyle = "#fffdf2"; ctx.fillText("地图", cx, ty);
    ctx.restore();
  }

  /** v2 设置球内齿轮图标。 */
  drawHomeSettingsGlyph(cx, cy, r) {
    const ctx = this.ctx;
    const k = r / 32;
    ctx.save();
    ctx.translate(cx, cy - r * 0.16);
    ctx.scale(k, k);
    ctx.lineJoin = "round"; ctx.lineCap = "round";
    const RR = 12.5;
    const rim = ctx.createLinearGradient(0, -RR, 0, RR);
    rim.addColorStop(0, "#fff4c8"); rim.addColorStop(0.5, "#f6c352"); rim.addColorStop(1, "#d98b22");
    ctx.fillStyle = rim; ctx.strokeStyle = "#b9852e"; ctx.lineWidth = 1;
    const step = Math.PI / 4; let first = true; ctx.beginPath();
    for (let t = 0; t < 8; t += 1) {
      const a = t * step - Math.PI / 2;
      for (const [ang, rad] of [[a - step * 0.46, RR - 3], [a - step * 0.26, RR], [a + step * 0.26, RR], [a + step * 0.46, RR - 3]]) {
        const x = Math.cos(ang) * rad, y = Math.sin(ang) * rad;
        if (first) { ctx.moveTo(x, y); first = false; } else ctx.lineTo(x, y);
      }
    }
    ctx.closePath(); ctx.fill(); ctx.stroke();
    ctx.shadowColor = "transparent";
    ctx.strokeStyle = "rgba(255,255,255,0.9)"; ctx.lineWidth = 1.4;
    ctx.beginPath(); ctx.arc(0, 0, RR - 1, Math.PI * 1.08, Math.PI * 1.58); ctx.stroke();
    const face = ctx.createLinearGradient(0, -RR, 0, RR);
    face.addColorStop(0, "#ffffff"); face.addColorStop(1, "#dcecf8");
    ctx.fillStyle = face; ctx.strokeStyle = "rgba(150,110,40,0.5)"; ctx.lineWidth = 0.8;
    ctx.beginPath(); ctx.arc(0, 0, 5.2, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    ctx.fillStyle = "#3d83b5"; ctx.beginPath(); ctx.arc(0, 0, 2.1, 0, Math.PI * 2); ctx.fill();
    ctx.restore();
    ctx.save();
    const fs = Math.max(11, Math.round(r * 0.42));
    ctx.font = `700 ${fs}px "PingFang SC", "Microsoft YaHei", sans-serif`;
    ctx.textAlign = "center"; ctx.textBaseline = "middle"; ctx.lineJoin = "round";
    ctx.lineWidth = 3; ctx.strokeStyle = "rgba(120,58,10,0.62)";
    ctx.shadowColor = "rgba(0,0,0,0.28)"; ctx.shadowBlur = 3; ctx.shadowOffsetY = 1;
    const ty = cy + r * 0.5;
    ctx.strokeText("设置", cx, ty);
    ctx.fillStyle = "#fffdf2"; ctx.fillText("设置", cx, ty);
    ctx.restore();
  }

  homePoint(x, y) {
    const layout = this.homeLayout || { scale: 1, ox: 0, oy: 0 };
    return { x: x * layout.scale + layout.ox, y: y * layout.scale + layout.oy };
  }

  /**
   * 金币卡与关卡卡始终用同一套代码绘制文字和图标，
   * 这样第 1 关和之后每一关的字号、颜色、对齐方式完全一致。
   * 底纹来自设计稿同位置的干净补丁，卡片渐变与描边保持原样。
   */
  drawHomeLiveValues() {
    const ctx = this.ctx;
    const selected = levelDef(this.save.selected);
    if (this.images.home_coin_patch) {
      // 保留设计稿原本的贝壳金币 Logo，只覆盖并重绘右侧文案。
      const a = this.homePoint(238, 402);
      const b = this.homePoint(322, 518);
      ctx.drawImage(this.images.home_coin_patch, a.x, a.y, b.x - a.x, b.y - a.y);
      if (this.images.home_coin_logo) {
        const l0 = this.homePoint(142, 418);
        const l1 = this.homePoint(208, 484);
        ctx.drawImage(this.images.home_coin_logo, l0.x, l0.y, l1.x - l0.x, l1.y - l0.y);
      }
      const label = this.homePoint(249, 431);
      const number = this.homePoint(249, 482);
      this.drawCreamText("金币", label.x, label.y, 13, 70);
      this.drawGoldNumber(formatNum(this.save.coins), number.x, number.y, 16, 80);
    }
    if (this.images.home_level_patch) {
      const a = this.homePoint(548, 398);
      const b = this.homePoint(842, 518);
      ctx.drawImage(this.images.home_level_patch, a.x, a.y, b.x - a.x, b.y - a.y);
      const name = this.homePoint(565, 444);
      const sub = this.homePoint(565, 495);
      const maxW = 270 * (this.homeLayout?.scale || 1);
      this.drawCreamText(selected.seaName, name.x, name.y, 16, maxW);
      this.drawCreamText(`第 ${selected.id} 关 · 目标 ${selected.goal} 条`, sub.x, sub.y, 11, maxW);
    }
    // "渔场"烘焙在设计稿里；用补丁盖掉原字样，再按球内可用宽度重绘"我的鱼馆"。
    // 四字比原两字宽，按 maxWidth 自动缩小字号，保证始终落在圆形玻璃球内不越界。
    if (this.images.home_farm_patch) {
      const a = this.homePoint(926, 1022);
      const b = this.homePoint(1040, 1068);
      ctx.drawImage(this.images.home_farm_patch, a.x, a.y, b.x - a.x, b.y - a.y);
      // 球心在 x=986，四字按球心居中；原 975 会肉眼可见地偏左。
      const c = this.homePoint(986, 1047);
      ctx.save();
      let fs = 13;
      ctx.font = `700 ${fs}px "PingFang SC", "Microsoft YaHei", sans-serif`;
      // 文字位于球心下方，此处弦宽比球直径窄，留一圈边距避免顶到玻璃描边。
      const maxW = 92 * (this.homeLayout?.scale || 1);
      const tw = ctx.measureText("我的鱼馆").width;
      if (tw > maxW) {
        fs = Math.max(8, fs * (maxW / tw));
        ctx.font = `700 ${fs}px "PingFang SC", "Microsoft YaHei", sans-serif`;
      }
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillStyle = "rgba(30,85,125,0.4)";
      ctx.fillText("我的鱼馆", c.x + 0.7, c.y + 0.9);
      ctx.fillStyle = "#fff3cc";
      ctx.fillText("我的鱼馆", c.x, c.y);
      ctx.restore();
    }
  }

  /** 电影感金币：立体金圈、齿边、五角星浮雕和高光。 */
  drawMovieCoin(cx, cy, r) {
    const ctx = this.ctx;
    ctx.save();
    ctx.translate(cx, cy);
    ctx.shadowColor = "rgba(102,58,12,0.45)";
    ctx.shadowBlur = r * 0.45;
    ctx.shadowOffsetY = r * 0.12;
    const disc = ctx.createRadialGradient(-r * 0.32, -r * 0.38, r * 0.1, 0, 0, r);
    disc.addColorStop(0, "#fff6c2");
    disc.addColorStop(0.45, "#f7c24e");
    disc.addColorStop(0.8, "#d78d1f");
    disc.addColorStop(1, "#9d5c13");
    ctx.fillStyle = disc;
    ctx.beginPath();
    ctx.arc(0, 0, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.shadowColor = "transparent";
    // 齿边
    ctx.strokeStyle = "rgba(122,70,12,0.5)";
    ctx.lineWidth = Math.max(0.8, r * 0.055);
    for (let i = 0; i < 28; i += 1) {
      const a = i * Math.PI * 2 / 28;
      ctx.beginPath();
      ctx.moveTo(Math.cos(a) * r * 0.9, Math.sin(a) * r * 0.9);
      ctx.lineTo(Math.cos(a) * r * 0.98, Math.sin(a) * r * 0.98);
      ctx.stroke();
    }
    ctx.strokeStyle = "rgba(255,244,183,0.92)";
    ctx.lineWidth = Math.max(1, r * 0.07);
    ctx.beginPath(); ctx.arc(0, 0, r * 0.78, 0, Math.PI * 2); ctx.stroke();
    ctx.strokeStyle = "rgba(133,78,14,0.45)";
    ctx.lineWidth = Math.max(0.7, r * 0.045);
    ctx.beginPath(); ctx.arc(0, 0, r * 0.7, 0, Math.PI * 2); ctx.stroke();
    // 五角星
    ctx.beginPath();
    for (let i = 0; i < 10; i += 1) {
      const a = -Math.PI / 2 + i * Math.PI / 5;
      const rr = i % 2 === 0 ? r * 0.5 : r * 0.23;
      const px = Math.cos(a) * rr;
      const py = Math.sin(a) * rr;
      if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
    }
    ctx.closePath();
    const star = ctx.createLinearGradient(-r * 0.4, -r * 0.4, r * 0.4, r * 0.4);
    star.addColorStop(0, "#fff9d6");
    star.addColorStop(0.55, "#ffdb76");
    star.addColorStop(1, "#c47c1a");
    ctx.fillStyle = star;
    ctx.fill();
    ctx.strokeStyle = "rgba(134,76,14,0.55)";
    ctx.lineWidth = Math.max(0.7, r * 0.05);
    ctx.stroke();
    // 高光
    ctx.strokeStyle = "rgba(255,255,255,0.72)";
    ctx.lineWidth = Math.max(1, r * 0.1);
    ctx.lineCap = "round";
    ctx.beginPath();
    ctx.arc(0, 0, r * 0.86, Math.PI * 1.08, Math.PI * 1.52);
    ctx.stroke();
    ctx.restore();
  }

  /** 金币数字：左对齐到「金币」文字，金色渐变与描边。 */
  drawGoldNumber(value, x, y, size, maxWidth, align = "left") {
    const ctx = this.ctx;
    ctx.save();
    ctx.font = `700 ${size}px "PingFang SC", "Microsoft YaHei", sans-serif`;
    ctx.textAlign = align;
    ctx.textBaseline = "middle";
    if (maxWidth && ctx.measureText(value).width > maxWidth) {
      const next = Math.max(9, size * (maxWidth / ctx.measureText(value).width));
      ctx.font = `700 ${next}px "PingFang SC", "Microsoft YaHei", sans-serif`;
    }
    const g = ctx.createLinearGradient(0, y - size * 0.6, 0, y + size * 0.6);
    g.addColorStop(0, "#fff6c8");
    g.addColorStop(0.5, "#ffd367");
    g.addColorStop(1, "#e89a26");
    ctx.lineJoin = "round";
    ctx.lineWidth = Math.max(1.6, size * 0.14);
    ctx.strokeStyle = "rgba(126,72,16,0.5)";
    ctx.strokeText(value, x, y);
    ctx.fillStyle = g;
    ctx.fillText(value, x, y);
    ctx.restore();
  }

  /** 热区跟着同一套变换走，拖动环视后依然点得准。 */
  drawHomeHotspots() {
    const map = (x, y) => this.homePoint(x, y);
    const scale = this.homeLayout?.scale || 1;
    const prev = map(435, 455);
    const next = map(1020, 455);
    if (this.save.selected > 1) this.hit("level-prev", prev.x - 18 * scale, prev.y - 26 * scale, 36 * scale, 52 * scale);
    if (this.save.selected < LEVEL_COUNT) this.hit("level-next", next.x - 18 * scale, next.y - 26 * scale, 36 * scale, 52 * scale);
    const circles = [
      { id: "book", x: 986, y: 668 },
      { id: "shop", x: 986, y: 852 },
      { id: "farm", x: 986, y: 1038 },
      { id: "map", x: 986, y: 1224 },
      { id: "settings", x: 986, y: 1410 },
    ];
    circles.forEach((item) => {
      const p = map(item.x, item.y);
      const r = 74 * scale;
      this.hit(item.id, p.x - r, p.y - r, r * 2, r * 2);
    });
    const a = map(138, 1522);
    const b = map(1040, 1705);
    this.hit("start", a.x, a.y, b.x - a.x, b.y - a.y);
  }

  /**
   * 首页设置入口：接在地图球下方，和图鉴/商店/渔场/地图共用同一列节奏、
   * 同一颗水晶球底、同一套金色立体图标与球内白字。热区在 drawHomeHotspots() 统一登记。
   */
  drawHomeSettings() {
    const ctx = this.ctx;
    const scale = this.homeLayout?.scale || 1;
    const p = this.homePoint(986, 1410);
    const r = 74 * scale;
    this.drawCrystalOrb(p.x, p.y, r);
    // 尺寸按球半径 r 走（不再乘设计稿 scale），和其余四个球的图标视觉重量一致。
    const k = r / 32;
    ctx.save();
    ctx.translate(p.x, p.y - r * 0.2);
    ctx.scale(k, k);
    ctx.lineJoin = "round";
    ctx.lineCap = "round";
    const RR = 12.5;
    ctx.shadowColor = "rgba(120, 64, 20, 0.36)";
    ctx.shadowBlur = 6;
    ctx.shadowOffsetY = 3;
    // 金色齿圈：与罗盘外环同一组清亮金色渐变 + 深金描边 + 白高光。
    const rim = ctx.createLinearGradient(0, -RR, 0, RR);
    rim.addColorStop(0, "#fff4c8");
    rim.addColorStop(0.5, "#f6c352");
    rim.addColorStop(1, "#d98b22");
    ctx.fillStyle = rim;
    ctx.strokeStyle = "#b9852e";
    ctx.lineWidth = 1;
    const step = Math.PI / 4;
    let first = true;
    ctx.beginPath();
    for (let tooth = 0; tooth < 8; tooth += 1) {
      const a = tooth * step - Math.PI / 2;
      const corners = [
        [a - step * 0.46, RR - 3],
        [a - step * 0.26, RR],
        [a + step * 0.26, RR],
        [a + step * 0.46, RR - 3],
      ];
      for (const [angle, radius] of corners) {
        const x = Math.cos(angle) * radius;
        const y = Math.sin(angle) * radius;
        if (first) { ctx.moveTo(x, y); first = false; } else ctx.lineTo(x, y);
      }
    }
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.shadowColor = "transparent";
    ctx.strokeStyle = "rgba(255,255,255,0.9)";
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.arc(0, 0, RR - 1, Math.PI * 1.08, Math.PI * 1.58);
    ctx.stroke();
    // 中心盘面：白→淡蓝，和罗盘盘面同款；深蓝轴心让小尺寸下也能一眼认出是设置。
    const face = ctx.createLinearGradient(0, -RR, 0, RR);
    face.addColorStop(0, "#ffffff");
    face.addColorStop(1, "#dcecf8");
    ctx.fillStyle = face;
    ctx.strokeStyle = "rgba(150, 110, 40, 0.5)";
    ctx.lineWidth = 0.8;
    ctx.beginPath();
    ctx.arc(0, 0, 5.2, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = "#3d83b5";
    ctx.beginPath();
    ctx.arc(0, 0, 2.1, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
    // 球内白色粗体中文：字号、暖色描边、投影和其余四个入口完全一致。
    ctx.save();
    const fs = Math.max(11, Math.round(r * 0.46));
    ctx.font = `700 ${fs}px "PingFang SC", "Microsoft YaHei", sans-serif`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.lineJoin = "round";
    ctx.lineWidth = 3;
    ctx.strokeStyle = "rgba(120, 58, 10, 0.62)";
    ctx.shadowColor = "rgba(0, 0, 0, 0.28)";
    ctx.shadowBlur = 3;
    ctx.shadowOffsetY = 1;
    const ty = p.y + r * 0.5;
    ctx.strokeText("设置", p.x, ty);
    ctx.fillStyle = "#fffdf2";
    ctx.fillText("设置", p.x, ty);
    ctx.restore();
  }

  /** 首页海域地图入口：和上方图鉴/商店/渔场完全同款——玻璃球底 + 金色立体图标 + 球内白色中文。 */
  drawHomeMapButton() {
    const ctx = this.ctx;
    const scale = this.homeLayout?.scale || 1;
    const p = this.homePoint(986, 1224);
    const r = 74 * scale;
    // 与其余三个入口同款的水晶玻璃球底（半透明、透出背后霞光）。
    this.drawCrystalOrb(p.x, p.y, r);
    // 尺寸按球半径 r 走（不再乘设计稿 scale），否则图标/字会被缩到看不见，和其余三球不协调。
    const k = r / 32;
    // 金色立体航海罗盘：和图鉴(书)/商店(篮子)/渔场(鱼)同一套清亮金色渐变 + 白高光立体美术。
    // 圆形居中、整体缩小，不会像方形卷轴那样顶到球的水晶边框。
    ctx.save();
    ctx.translate(p.x, p.y - r * 0.2);
    ctx.scale(k, k);
    ctx.lineJoin = "round";
    ctx.lineCap = "round";
    const RR = 12.5;
    ctx.shadowColor = "rgba(120, 64, 20, 0.36)";
    ctx.shadowBlur = 6;
    ctx.shadowOffsetY = 3;
    // 外环：清亮金色渐变 + 细描边。
    const rim = ctx.createLinearGradient(0, -RR, 0, RR);
    rim.addColorStop(0, "#fff4c8");
    rim.addColorStop(0.5, "#f6c352");
    rim.addColorStop(1, "#d98b22");
    ctx.fillStyle = rim;
    ctx.strokeStyle = "#b9852e";
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.arc(0, 0, RR, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.shadowColor = "transparent";
    // 外环顶部高光弧。
    ctx.strokeStyle = "rgba(255,255,255,0.9)";
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.arc(0, 0, RR - 1, Math.PI * 1.08, Math.PI * 1.58);
    ctx.stroke();
    // 盘面：白→淡蓝。
    const face = ctx.createLinearGradient(0, -RR, 0, RR);
    face.addColorStop(0, "#ffffff");
    face.addColorStop(1, "#dcecf8");
    ctx.fillStyle = face;
    ctx.strokeStyle = "rgba(150, 110, 40, 0.5)";
    ctx.lineWidth = 0.8;
    ctx.beginPath();
    ctx.arc(0, 0, RR - 3, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    // 四向刻度三角。
    ctx.fillStyle = "#e0a832";
    [[0, -1], [1, 0], [0, 1], [-1, 0]].forEach(([dx, dy]) => {
      ctx.beginPath();
      ctx.moveTo(dx * (RR - 4), dy * (RR - 4));
      ctx.lineTo(dx * (RR - 6.5) - dy * 1.1, dy * (RR - 6.5) + dx * 1.1);
      ctx.lineTo(dx * (RR - 6.5) + dy * 1.1, dy * (RR - 6.5) - dx * 1.1);
      ctx.closePath();
      ctx.fill();
    });
    // 双色指针：北红南银蓝，绕中心。
    ctx.fillStyle = "#e8543f";
    ctx.beginPath();
    ctx.moveTo(0, -RR + 4.5); ctx.lineTo(2.4, 0); ctx.lineTo(0, 1.6); ctx.lineTo(-2.4, 0);
    ctx.closePath(); ctx.fill();
    ctx.fillStyle = "#5b8fb5";
    ctx.beginPath();
    ctx.moveTo(0, RR - 4.5); ctx.lineTo(2.4, 0); ctx.lineTo(0, -1.6); ctx.lineTo(-2.4, 0);
    ctx.closePath(); ctx.fill();
    // 中心金轴。
    ctx.fillStyle = "#f7ce62";
    ctx.strokeStyle = "#b9852e";
    ctx.lineWidth = 0.8;
    ctx.beginPath();
    ctx.arc(0, 0, 2.1, 0, Math.PI * 2);
    ctx.fill(); ctx.stroke();
    ctx.restore();
    // 球内白色粗体中文，带暖色描边与投影，和其余三个入口的字样一致。
    ctx.save();
    const fs = Math.max(11, Math.round(r * 0.46));
    ctx.font = `700 ${fs}px "PingFang SC", "Microsoft YaHei", sans-serif`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.lineJoin = "round";
    ctx.lineWidth = 3;
    ctx.strokeStyle = "rgba(120, 58, 10, 0.62)";
    ctx.shadowColor = "rgba(0, 0, 0, 0.28)";
    ctx.shadowBlur = 3;
    ctx.shadowOffsetY = 1;
    const ty = p.y + r * 0.5;
    ctx.strokeText("地图", p.x, ty);
    ctx.fillStyle = "#fffdf2";
    ctx.fillText("地图", p.x, ty);
    ctx.restore();
  }

  /** 海域地图：六片海区一张卡片，显示解锁进度/关卡范围/图鉴收集，并可直接前往。
   *  与图鉴/商店共用落日暖色背景 + 玻璃面板 + 金色按钮，不再是一套冷蓝的孤立页面。 */
  drawMap() {
    const ctx = this.ctx;
    const top = this.safeTop();
    this.drawWarmBackdrop();
    this.drawBubbles();
    this.drawBackButton(12, top + 6);
    this.drawDexTitle(W / 2, top + 26, "海域地图");
    this.text("选一片海域，直接出发", W / 2, top + 50, 11, "#7a4a26", "center");
    const margin = 12;
    const gap = 9;
    const cardW = (W - margin * 2 - gap) / 2;
    const y0 = top + 64;
    const cardH = Math.max(80, (this.H - y0 - 62 - gap * 2) / 3);
    SEA_ORDER.forEach((id, i) => {
      const col = i % 2;
      const row = Math.floor(i / 2);
      const x = margin + col * (cardW + gap);
      const y = y0 + row * (cardH + gap);
      const info = SEA_INFO[id];
      const range = seaLevelRange(id) || { start: 1, end: LEVEL_COUNT };
      const open = isLevelOpen(this.save.cleared, range.start);
      const selected = this.mapSea === id;
      // 全部地图卡片统一用玻璃面板；选中态只加一圈海区主题色描边，不再整张变米白。
      this.drawGlassPanel(x, y, cardW, cardH, 14, selected ? 0.98 : 0.88);
      if (selected) {
        ctx.strokeStyle = info.tint;
        ctx.lineWidth = 2.6;
        roundRect(ctx, x + 1, y + 1, cardW - 2, cardH - 2, 14);
        ctx.stroke();
      }
      // 主图区：海区是 750×1334 的竖图，等比放大裁剪填满，绝不横拉成扁横幅。
      // 图区占卡片大部分，只在底部留一行信息 + 一条进度条。
      const img = this.images[info.bg];
      const imgTop = y + 5;
      const imgH = cardH - 52;
      ctx.save();
      roundRect(ctx, x + 5, imgTop, cardW - 10, imgH, 10);
      ctx.clip();
      if (img) this.drawCover(img, x + 5, imgTop, cardW - 10, imgH);
      else { ctx.fillStyle = info.tint; ctx.fillRect(x + 5, imgTop, cardW - 10, imgH); }
      // 顶部压暗让标题可读，底部轻微压暗过渡到信息区。
      const shade = ctx.createLinearGradient(0, imgTop, 0, imgTop + imgH);
      shade.addColorStop(0, "rgba(8, 36, 60, 0.52)");
      shade.addColorStop(0.42, "rgba(8, 36, 60, 0.04)");
      shade.addColorStop(1, "rgba(8, 36, 60, 0.30)");
      ctx.fillStyle = shade;
      ctx.fillRect(x + 5, imgTop, cardW - 10, imgH);
      ctx.restore();
      // 主题色圆点 + 海区名，压在主图左上。
      ctx.fillStyle = info.tint;
      ctx.beginPath();
      ctx.arc(x + 18, imgTop + 15, 5, 0, Math.PI * 2);
      ctx.fill();
      this.text(info.name, x + 29, imgTop + 15, 12.5, "#fffdf5", "left", cardW - 42);
      if (open && selected) this.text("✓", x + cardW - 18, imgTop + 15, 14, "#fffdf5", "center");
      // 水深 + 关卡范围：主图下方一行。
      const infoY = imgTop + imgH + 12;
      this.text(info.depth, x + 12, infoY, 10.5, CARD_INK, "left", cardW * 0.44);
      this.text(`第${range.start}-${range.end}关`, x + cardW - 12, infoY, 10.5, CARD_INK, "right", cardW * 0.5);
      // 进度条放到卡片最底下，图鉴 x/y 紧贴其上方。
      const list = fishForSea(id);
      const got = list.filter((fish) => (Number(this.save.caught?.[fish.id]) || 0) > 0).length;
      const barY = y + cardH - 13;
      ctx.fillStyle = "rgba(11, 62, 96, 0.12)";
      roundRect(ctx, x + 12, barY, cardW - 24, 5, 2.5);
      ctx.fill();
      ctx.fillStyle = "#2f9a6a";
      roundRect(ctx, x + 12, barY, (cardW - 24) * (got / list.length), 5, 2.5);
      ctx.fill();
      this.text(`图鉴 ${got}/${list.length}`, x + cardW - 12, barY - 9, 9.5, "#2f9a6a", "right", cardW - 24);
      if (!open) {
        // 锁定态：轻纱遮罩 + 小锁徽章，解锁条件仍可读。
        ctx.save();
        ctx.fillStyle = "rgba(255, 251, 244, 0.62)";
        roundRect(ctx, x + 3, y + 3, cardW - 6, cardH - 6, 12);
        ctx.fill();
        ctx.restore();
        ctx.fillStyle = "#d4884a";
        ctx.beginPath();
        ctx.arc(x + cardW / 2, y + cardH * 0.42, 14, 0, Math.PI * 2);
        ctx.fill();
        this.text("锁", x + cardW / 2, y + cardH * 0.42 + 1, 12, "#fff", "center");
        this.text(`通关第 ${range.start - 1} 关解锁`, x + cardW / 2, y + cardH * 0.42 + 22, 10.5, "#9a5526", "center", cardW - 18);
      }
      this.hit(`map-sea-${id}`, x, y, cardW, cardH);
    });
    // 底部主按钮：复用图鉴/商店的金渐变胶囊，与全局风格统一。
    const by = this.H - 54;
    const pw = W - 108;
    const px = (W - pw) / 2;
    const selected = SEA_INFO[this.mapSea];
    const range = selected ? seaLevelRange(this.mapSea) : null;
    const enabled = !!selected && !!range && isLevelOpen(this.save.cleared, range.start);
    ctx.save();
    ctx.shadowColor = enabled ? "rgba(196, 122, 18, 0.42)" : "rgba(6, 40, 70, 0.2)";
    ctx.shadowBlur = 12;
    ctx.shadowOffsetY = 3;
    const grad = ctx.createLinearGradient(0, by, 0, by + 42);
    if (enabled) { grad.addColorStop(0, "#ffe08a"); grad.addColorStop(0.55, "#f9a733"); grad.addColorStop(1, "#e88622"); }
    else { grad.addColorStop(0, "rgba(255,255,255,0.94)"); grad.addColorStop(1, "rgba(210,230,242,0.9)"); }
    ctx.fillStyle = grad;
    roundRect(ctx, px, by, pw, 42, 21);
    ctx.fill();
    ctx.restore();
    ctx.strokeStyle = "rgba(255,255,255,0.7)";
    ctx.lineWidth = 1.5;
    roundRect(ctx, px + 2, by + 2, pw - 4, 38, 19);
    ctx.stroke();
    this.text(selected ? `前往 ${selected.name}` : "先选择一片海域", W / 2, by + 22, 16,
      enabled ? "#7a4412" : "#7d9bab", "center");
    this.hit("map-go", px, by, pw, 42);
  }

  /** 首页所有控件共用一套玻璃质感：圆角、描边、柔和投影。 */
  drawGlassPanel(x, y, w, h, r = 18, alpha = 0.9) {
    const ctx = this.ctx;
    ctx.save();
    ctx.shadowColor = "rgba(6, 40, 70, 0.26)";
    ctx.shadowBlur = 14;
    ctx.shadowOffsetY = 5;
    const g = ctx.createLinearGradient(x, y, x, y + h);
    g.addColorStop(0, `rgba(255,255,255,${alpha})`);
    g.addColorStop(1, `rgba(232,247,255,${alpha * 0.86})`);
    ctx.fillStyle = g;
    roundRect(ctx, x, y, w, h, r);
    ctx.fill();
    ctx.restore();
    ctx.strokeStyle = "rgba(255,255,255,0.92)";
    ctx.lineWidth = 1.4;
    roundRect(ctx, x, y, w, h, r);
    ctx.stroke();
  }

  /**
   * 首页入口同款水晶球：半透明冷蓝玻璃，透出背后落日霞光。
   * 设计稿里图鉴/商店/渔场三球是贴图自带的，这里用 canvas 还原同样的质感，
   * 让地图球不再是白色不透明实心圆。
   */
  drawCrystalOrb(cx, cy, r) {
    const ctx = this.ctx;
    // 白圈/蓝圈/高光全部来自设计稿抠出的环贴图（home_orb_ring），这里只垫
    // 一层半透明球身：透出背后落日，又给中间的地图 logo 一个浅色底。
    ctx.save();
    ctx.shadowColor = "rgba(120, 64, 32, 0.28)";
    ctx.shadowBlur = 14;
    ctx.shadowOffsetY = 5;
    const body = ctx.createLinearGradient(cx, cy - r, cx, cy + r);
    body.addColorStop(0, "rgba(233, 246, 255, 0.40)");
    body.addColorStop(0.5, "rgba(214, 235, 250, 0.22)");
    body.addColorStop(1, "rgba(240, 249, 255, 0.46)");
    ctx.fillStyle = body;
    ctx.beginPath();
    ctx.arc(cx, cy, r * 0.94, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
    // 叠上设计稿原像素的玻璃环（外白圈 + 内蓝圈 + 高光），尺寸按 r 对齐。
    const ring = this.images.home_orb_ring;
    if (ring) {
      const drawR = r * (72 / 66); // 贴图半宽72px 对应设计稿球半径66px
      ctx.drawImage(ring, cx - drawR, cy - drawR, drawR * 2, drawR * 2);
    }
  }

  /**
   * 盖住设计稿里烤进背景的旧游戏名。标题区在原图约 x405~760 / y180~335，
   * 换算到画布用同一套 homeLayout；底色取该区域采样的左珊瑚红→右灰绿渐变，
   * 四周再叠一层羽化，让它像云霞本身的明暗过渡而不是贴上去的色块。
   */
  drawHomeHeader() {
    const ctx = this.ctx;
    // 对齐设计稿标题区（原图 y180~330 → 画布约 y69~123）：标题落在带上缘，
    // 副标题与分隔线依次往下。原先写死 safeTop()+36 会顶到屏幕最上方、和底板错位。
    const baseY = this.homeLayout ? 180 * this.homeLayout.scale + this.homeLayout.oy : this.safeTop() + 60;
    this.drawArtText("海钓小乐园", W / 2, baseY + 26, 33, "#fff6cf", "rgba(24,66,86,0.78)", 230);
    this.text("落日湾 · 今日宜出海", W / 2, baseY + 58, 12, "rgba(255,250,232,0.95)", "center");
    ctx.save();
    ctx.strokeStyle = "rgba(255,255,255,0.55)";
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(W / 2 - 48, baseY + 76);
    ctx.lineTo(W / 2 + 48, baseY + 76);
    ctx.stroke();
    ctx.restore();
  }

  /** 顶部信息条：金币与关卡同高同宽，左右箭头落在卡片内部。 */
  drawHomeHud() {
    const ctx = this.ctx;
    const selected = levelDef(this.save.selected);
    const y = this.safeTop() + 96;
    const h = 56;
    const coinX = 10;
    const coinW = 104;
    const levelX = coinX + coinW + 8;
    const levelW = W - levelX - 10;
    this.drawGlassPanel(coinX, y, coinW, h, 18, 0.92);
    this.drawGlassPanel(levelX, y, levelW, h, 18, 0.92);

    const coin = this.images.coin;
    const iconX = coinX + 25;
    const iconY = y + h / 2;
    if (coin) ctx.drawImage(coin, iconX - 17, iconY - 17, 34, 34);
    else {
      ctx.fillStyle = "#f7bd3e";
      ctx.beginPath();
      ctx.arc(iconX, iconY, 17, 0, Math.PI * 2);
      ctx.fill();
    }
    this.text("金币", coinX + 48, y + 19, 11, "#9a6a2c", "left");
    this.text(formatNum(this.save.coins), coinX + 48, y + 38, 18, "#6d4318", "left", 52);

    const canPrev = selected.id > 1;
    const canNext = selected.id < LEVEL_COUNT;
    const badgeX = levelX + 37;
    const g = ctx.createRadialGradient(badgeX - 4, iconY - 5, 2, badgeX, iconY, 18);
    g.addColorStop(0, "#fff1b1");
    g.addColorStop(0.6, "#f7bd3e");
    g.addColorStop(1, "#d78d1c");
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(badgeX, iconY, 18, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = "rgba(175,112,20,0.85)";
    ctx.lineWidth = 1.2;
    ctx.stroke();
    this.drawArtText(String(selected.id), badgeX, iconY + 0.5, selected.id >= 100 ? 11 : 15, "#fffdf5", "#a86713", 26);

    const textX = levelX + 66;
    const textW = levelW - 96;
    this.text(`${selected.seaName}`, textX, y + 20, 15, INK, "left", textW);
    this.text(`第 ${selected.id} 关 · 目标 ${selected.goal} 条`, textX, y + 39, 11, "#6d8796", "left", textW);
    this.drawMiniArrow("level-prev", levelX + 13, iconY, "left", canPrev);
    this.drawMiniArrow("level-next", levelX + levelW - 13, iconY, "right", canNext);
  }

  drawMiniArrow(id, cx, cy, dir, enabled) {
    const ctx = this.ctx;
    ctx.save();
    ctx.globalAlpha = enabled ? 1 : 0.3;
    ctx.fillStyle = "rgba(255,255,255,0.9)";
    ctx.beginPath();
    ctx.arc(cx, cy, 13, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = "#6ba7c8";
    ctx.lineWidth = 1.6;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.beginPath();
    if (dir === "left") {
      ctx.moveTo(cx + 3, cy - 6);
      ctx.lineTo(cx - 3, cy);
      ctx.lineTo(cx + 3, cy + 6);
    } else {
      ctx.moveTo(cx - 3, cy - 6);
      ctx.lineTo(cx + 3, cy);
      ctx.lineTo(cx - 3, cy + 6);
    }
    ctx.stroke();
    ctx.restore();
    if (enabled) this.hit(id, cx - 16, cy - 18, 32, 36);
  }

  /** 右侧三段式快捷入口：统一圆形玻璃底 + 线性图标 + 中文标签。 */
  drawHomeRail() {
    const ctx = this.ctx;
    const top = this.safeTop();
    const cx = W - 38;
    const startY = Math.min(top + 166, this.H - 296);
    const gap = clamp((this.H - startY - 156) / 3, 66, 80);
    const items = [
      { id: "book", label: "图鉴", icon: "book" },
      { id: "shop", label: "商店", icon: "bag" },
      { id: "farm", label: "渔场", icon: "fish" },
    ];
    items.forEach((item, i) => {
      const cy = startY + i * gap;
      const r = 29;
      this.drawGlassPanel(cx - r, cy - r, r * 2, r * 2, r, 0.92);
      ctx.save();
      ctx.strokeStyle = "#2f83b4";
      ctx.fillStyle = "#2f83b4";
      ctx.lineWidth = 2;
      ctx.lineCap = "round";
      if (item.icon === "book") {
        roundRect(ctx, cx - 12, cy - 14, 11, 20, 3); ctx.stroke();
        roundRect(ctx, cx + 1, cy - 14, 11, 20, 3); ctx.stroke();
      } else if (item.icon === "bag") {
        roundRect(ctx, cx - 11, cy - 8, 22, 19, 4); ctx.stroke();
        ctx.beginPath();
        ctx.arc(cx, cy - 10, 7, Math.PI, 0);
        ctx.stroke();
      } else {
        ctx.beginPath();
        ctx.ellipse(cx - 3, cy - 6, 11, 7, 0, 0, Math.PI * 2);
        ctx.stroke();
        ctx.beginPath();
        ctx.moveTo(cx + 7, cy - 6);
        ctx.lineTo(cx + 16, cy - 12);
        ctx.lineTo(cx + 16, cy);
        ctx.closePath();
        ctx.fill();
      }
      ctx.restore();
      this.text(item.label, cx, cy + 12, 11, "#2877a6", "center");
      this.hit(item.id, cx - r - 3, cy - r - 3, r * 2 + 6, r * 2 + 6);
    });
  }

  /** 主行动按钮：一个明确的金色 CTA，附一行流程说明降低首次上手成本。 */
  drawHomeCTA() {
    const ctx = this.ctx;
    const x = 18;
    const w = W - 36;
    const h = 64;
    const y = this.H - 122;
    ctx.save();
    ctx.shadowColor = "rgba(12, 58, 92, 0.42)";
    ctx.shadowBlur = 18;
    ctx.shadowOffsetY = 7;
    ctx.fillStyle = "rgba(255,255,255,0.96)";
    roundRect(ctx, x - 3, y - 3, w + 6, h + 6, (h + 6) / 2);
    ctx.fill();
    ctx.restore();
    const g = ctx.createLinearGradient(0, y, 0, y + h);
    g.addColorStop(0, "#ffe69a");
    g.addColorStop(0.5, "#fbb331");
    g.addColorStop(1, "#e8871e");
    ctx.fillStyle = g;
    roundRect(ctx, x, y, w, h, h / 2);
    ctx.fill();
    ctx.strokeStyle = "rgba(255,255,255,0.9)";
    ctx.lineWidth = 2;
    roundRect(ctx, x + 3, y + 3, w - 6, h - 6, (h - 6) / 2);
    ctx.stroke();
    const cx = W / 2 + 12;
    this.text("开始钓鱼", cx, y + 27, 24, "#fffdf2", "center", w - 70);
    this.text("抛竿 · 等咬钩 · 按住收线", cx, y + 47, 11, "rgba(255,253,240,0.9)", "center", w - 70);
    // 左侧小船锚图标，让按钮更像游戏里的主行动。
    ctx.save();
    ctx.translate(x + 42, y + h / 2);
    ctx.strokeStyle = "#fffdf2";
    ctx.lineWidth = 2.4;
    ctx.lineCap = "round";
    ctx.beginPath();
    ctx.arc(0, -9, 4, 0, Math.PI * 2);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(0, -5);
    ctx.lineTo(0, 11);
    ctx.moveTo(-8, 2);
    ctx.lineTo(8, 2);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(0, 5, 10, 0.15 * Math.PI, 0.85 * Math.PI);
    ctx.stroke();
    ctx.restore();
    this.hit("start", x, y, w, h);
  }

  /** 环视指示器：拖动会产生方位变化，点一下可把镜头归位。 */
  drawHomeCompass() {
    const ctx = this.ctx;
    const y = this.H - 42;
    const frame = this.sunsetFrame;
    const degree = frame?.degree ?? 0;
    this.drawGlassPanel(18, y, 132, 30, 15, 0.82);
    ctx.save();
    ctx.translate(36, y + 15);
    ctx.rotate(degree * Math.PI / 180);
    ctx.fillStyle = "#f08056";
    ctx.beginPath();
    ctx.moveTo(0, -9);
    ctx.lineTo(4, 6);
    ctx.lineTo(0, 3);
    ctx.lineTo(-4, 6);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = "#2f83b4";
    ctx.beginPath();
    ctx.moveTo(0, 9);
    ctx.lineTo(4, -6);
    ctx.lineTo(0, -3);
    ctx.lineTo(-4, -6);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
    this.text(`拖动环视 · ${String(degree).padStart(3, "0")}°`, 56, y + 15, 11, INK, "left", 90);
    this.drawGlassPanel(W - 48, y - 1, 30, 32, 16, 0.86);
    ctx.save();
    ctx.strokeStyle = "#2f83b4";
    ctx.lineWidth = 2;
    ctx.lineCap = "round";
    ctx.beginPath();
    ctx.arc(W - 33, y + 15, 7, -0.4, Math.PI * 1.55);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(W - 40, y + 15);
    ctx.lineTo(W - 34, y + 11);
    ctx.lineTo(W - 34, y + 19);
    ctx.closePath();
    ctx.fillStyle = "#2f83b4";
    ctx.fill();
    ctx.restore();
    this.hit("look-center", W - 52, y - 5, 38, 40);
  }

  /** 我的渔场升级为水族馆：NPC 站在玻璃前，钓到的生物在里面游。 */
  drawFarm() {
    const ctx = this.ctx;
    const top = this.safeTop();
    const sky = ctx.createLinearGradient(0, 0, 0, this.H);
    sky.addColorStop(0, "#e4f8ff");
    sky.addColorStop(0.45, "#8fd8f0");
    sky.addColorStop(1, "#1e6f9f");
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, W, this.H);
    this.drawBackButton(12, top + 6);
    this.drawDexTitle(W / 2, top + 25, "我的水族馆");
    this.text("钓到的伙伴都住在这里", W / 2, top + 56, 11, "#3f7c9e", "center");

    const caught = unlockedFish(this.save, FISH);
    const scenes = aquariumScenes(caught);
    this.farmPage = clamp(this.farmPage, 0, scenes.length - 1);
    const scene = scenes[this.farmPage];
    const total = Object.values(this.save.caught || {}).reduce((a, b) => a + (Number(b) || 0), 0);
    const tank = {
      x: 8,
      y: top + 72,
      w: W - 16,
      h: Math.max(220, this.H - (top + 72) - 108),
    };
    this.drawFarmTank(tank, caughtSorted(scene.items), scene);

    this.drawGlassPanel(tank.x + 10, tank.y + 10, 172, 28, 14, 0.88);
    this.text(`物种 ${caught.length}/${FISH.length}`, tank.x + 22, tank.y + 24, 11, INK, "left");
    this.text(`累计钓获 ${total} 条`, tank.x + 100, tank.y + 24, 11, "#2f9a6a", "left", 76);
    this.drawGlassPanel(tank.x + tank.w - 172, tank.y + 10, 162, 28, 14, 0.88);
    this.text(
      scene.total ? `${scene.name} · ${scene.total} 种` : `${scene.name} · 暂无住客`,
      tank.x + tank.w - 20, tank.y + 24, 10.5, "#2f7fbf", "right", 150,
    );

    const by = this.H - 52;
    this.drawFarmAction("farm-go-fish", "再去钓鱼", 14, by, 112, 38, false);
    this.drawFarmAction("farm-book", "打开图鉴", W - 126, by, 112, 38, true);
    this.drawFarmPager(by, scene);
    if (this.dexDetail) this.drawDexDetail();
  }

  /** 展缸切换控件：夹在底部两个按钮中间，左右箭头 + 当前海域名。 */
  drawFarmPager(y, scene) {
    const ctx = this.ctx;
    const x = 140;
    const w = W - 280;
    const h = 38;
    ctx.save();
    ctx.shadowColor = "rgba(4, 38, 66, 0.28)";
    ctx.shadowBlur = 10;
    ctx.shadowOffsetY = 3;
    ctx.fillStyle = "rgba(255,255,255,0.94)";
    roundRect(ctx, x, y, w, h, h / 2);
    ctx.fill();
    ctx.restore();
    this.text("‹", x + 18, y + h / 2 - 1, 22, "#2f7fbf", "center");
    this.text(`${scene.name}  ${this.farmPage + 1}/${AQUARIUM_SCENES.length}`, x + w / 2, y + h / 2, 13, INK, "center", w - 88);
    this.text("›", x + w - 18, y + h / 2 - 1, 22, "#2f7fbf", "center");
    this.hit("farm-page-prev", x, y, 36, h);
    this.hit("farm-page-next", x + w - 36, y, 36, h);
  }

  drawFarmAction(id, label, x, y, w, h, gold) {
    const ctx = this.ctx;
    ctx.save();
    ctx.shadowColor = "rgba(4, 38, 66, 0.34)";
    ctx.shadowBlur = 10;
    ctx.shadowOffsetY = 3;
    ctx.fillStyle = "rgba(255,255,255,0.95)";
    roundRect(ctx, x, y, w, h, h / 2);
    ctx.fill();
    ctx.restore();
    if (gold) {
      const g = ctx.createLinearGradient(0, y, 0, y + h);
      g.addColorStop(0, "#ffe08a");
      g.addColorStop(0.55, "#f9a733");
      g.addColorStop(1, "#e88622");
      ctx.fillStyle = g;
      roundRect(ctx, x + 2, y + 2, w - 4, h - 4, (h - 4) / 2);
      ctx.fill();
    }
    ctx.strokeStyle = gold ? "rgba(255,248,220,0.95)" : "rgba(63,154,216,0.9)";
    ctx.lineWidth = 1.6;
    roundRect(ctx, x, y, w, h, h / 2);
    ctx.stroke();
    this.drawArtText(label, x + w / 2, y + h / 2, 15, gold ? "#fffdf5" : "#2375a6", gold ? "#b8631b" : null, w - 16);
    this.hit(id, x - 4, y - 6, w + 8, h + 12);
  }

  /**
   * 展缸造景：泥沙有厚度、颗粒和碎石，水草/珊瑚/岩礁按海域切换。
   * 全部画在游动的伙伴之前，底栖生物的下缘正好压在这层泥面上。
   */
  drawTankScenery(box, floorY, scene) {
    const ctx = this.ctx;
    const t = this.time;
    const floorH = Math.max(12, box.y + box.h - floorY);
    const bed = ctx.createLinearGradient(0, floorY - 4, 0, box.y + box.h);
    bed.addColorStop(0, scene.floor);
    bed.addColorStop(1, scene.floorDark);
    ctx.save();
    ctx.fillStyle = bed;
    ctx.beginPath();
    ctx.moveTo(box.x, box.y + box.h);
    ctx.lineTo(box.x, floorY + Math.sin(box.x * 0.045) * 3);
    for (let x = box.x + 12; x <= box.x + box.w; x += 12) {
      ctx.lineTo(x, floorY + Math.sin(x * 0.045 + 0.6) * 3.2 + Math.sin(x * 0.11) * 1.4);
    }
    ctx.lineTo(box.x + box.w, box.y + box.h);
    ctx.closePath();
    ctx.fill();
    // 细砂颗粒与小石子：位置固定，不随帧闪动，近看有泥沙质感。
    for (let i = 0; i < 34; i += 1) {
      const px = box.x + 10 + ((i * 53 + 17) % Math.max(1, box.w - 20));
      const py = floorY + 6 + ((i * 19) % Math.max(1, floorH - 10));
      ctx.fillStyle = i % 3 ? "rgba(255,255,255,0.16)" : "rgba(20,40,50,0.18)";
      ctx.beginPath();
      ctx.arc(px, py, 0.8 + (i % 4) * 0.35, 0, Math.PI * 2);
      ctx.fill();
    }
    for (let i = 0; i < 7; i += 1) {
      const px = box.x + 24 + ((i * 71 + 13) % Math.max(1, box.w - 48));
      const py = floorY + 9 + (i % 3) * 5;
      ctx.fillStyle = "rgba(64,76,76,0.42)";
      ctx.beginPath();
      ctx.ellipse(px, py, 4 + (i % 3) * 2, 2 + (i % 2), -0.2 + i * 0.12, 0, Math.PI * 2);
      ctx.fill();
    }

    const grass = (px, count, color) => {
      ctx.strokeStyle = color;
      ctx.lineCap = "round";
      for (let k = 0; k < count; k += 1) {
        const h = 20 + ((k * 17 + Math.floor(px)) % 19);
        const sway = Math.sin(t * 0.9 + px * 0.02 + k * 0.8) * 4.5;
        const x0 = px + k * 4 - count * 2;
        ctx.lineWidth = 2.6 - (k % 3) * 0.4;
        ctx.beginPath();
        ctx.moveTo(x0, floorY + 4);
        ctx.quadraticCurveTo(x0 + sway * 0.25, floorY - h * 0.55, x0 + sway, floorY - h);
        ctx.stroke();
      }
    };
    const branch = (x, y, len, angle, depth, thick, color) => {
      if (depth <= 0 || len < 3) return;
      const ex = x + Math.cos(angle) * len;
      const ey = y + Math.sin(angle) * len;
      ctx.strokeStyle = color;
      ctx.lineWidth = thick;
      ctx.lineCap = "round";
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(ex, ey);
      ctx.stroke();
      if (depth === 1) {
        ctx.fillStyle = "rgba(255,226,198,0.8)";
        ctx.beginPath();
        ctx.arc(ex, ey, 1.5, 0, Math.PI * 2);
        ctx.fill();
      }
      const sway = Math.sin(t * 0.6 + x * 0.05) * 0.04;
      branch(ex, ey, len * 0.72, angle - 0.44 + sway, depth - 1, thick * 0.7, color);
      branch(ex, ey, len * 0.68, angle + 0.46 - sway, depth - 1, thick * 0.7, color);
    };
    const rock = (px, rw, rh, color) => {
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.moveTo(px - rw / 2, floorY + 4);
      ctx.lineTo(px - rw * 0.36, floorY - rh * 0.7);
      ctx.lineTo(px - rw * 0.1, floorY - rh);
      ctx.lineTo(px + rw * 0.22, floorY - rh * 0.78);
      ctx.lineTo(px + rw / 2, floorY + 4);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = "rgba(255,255,255,0.09)";
      ctx.beginPath();
      ctx.moveTo(px - rw * 0.36, floorY - rh * 0.7);
      ctx.lineTo(px - rw * 0.1, floorY - rh);
      ctx.lineTo(px + rw * 0.22, floorY - rh * 0.78);
      ctx.lineTo(px, floorY - rh * 0.68);
      ctx.closePath();
      ctx.fill();
    };
    const sparkles = (count, warm) => {
      for (let i = 0; i < count; i += 1) {
        const px = box.x + 12 + ((i * 67 + 19) % Math.max(1, box.w - 24));
        const py = floorY - 6 - ((i * 31 + 7) % Math.max(24, box.h * 0.45));
        const pulse = 0.5 + 0.5 * Math.sin(t * (0.8 + (i % 3) * 0.4) + i);
        const r = 1.2 + (i % 3) * 0.6;
        const glow = ctx.createRadialGradient(px, py, 0, px, py, r * 4);
        const rgb = warm ? "255,186,112" : "152,232,255";
        glow.addColorStop(0, `rgba(${rgb},${0.55 * pulse})`);
        glow.addColorStop(1, `rgba(${rgb},0)`);
        ctx.fillStyle = glow;
        ctx.beginPath();
        ctx.arc(px, py, r * 4, 0, Math.PI * 2);
        ctx.fill();
      }
    };

    if (scene.decor === "grass") {
      for (const x of [24, box.w * 0.3, box.w * 0.56, box.w - 40]) grass(box.x + x, 6, "rgba(45,138,104,0.9)");
      for (const x of [box.w * 0.16, box.w * 0.44, box.w - 70]) grass(box.x + x, 4, "rgba(96,190,132,0.85)");
    } else if (scene.decor === "coral") {
      branch(box.x + 32, floorY + 4, 17, -1.7, 4, 5.5, "#e78b7e");
      branch(box.x + box.w - 52, floorY + 4, 16, -1.45, 4, 5, "#f0a06f");
      for (const x of [box.w * 0.36, box.w * 0.72]) {
        ctx.fillStyle = "#f1b879";
        ctx.beginPath();
        ctx.ellipse(box.x + x, floorY - 5, 13, 9, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = "rgba(156,88,56,0.35)";
        ctx.lineWidth = 1.2;
        for (let k = 0; k < 3; k += 1) {
          ctx.beginPath();
          ctx.arc(box.x + x, floorY - 5, 4 + k * 3, Math.PI * 1.05, Math.PI * 1.95);
          ctx.stroke();
        }
      }
      grass(box.x + box.w * 0.55, 5, "rgba(78,176,136,0.85)");
    } else if (scene.decor === "rock") {
      rock(box.x + box.w * 0.18, 74, 26, "rgba(58,82,82,0.9)");
      rock(box.x + box.w * 0.68, 92, 34, "rgba(49,72,78,0.9)");
      grass(box.x + box.w * 0.42, 5, "rgba(74,144,126,0.7)");
    } else if (scene.decor === "glow") {
      rock(box.x + box.w * 0.22, 68, 22, "rgba(26,42,64,0.95)");
      rock(box.x + box.w * 0.75, 84, 28, "rgba(22,36,58,0.95)");
      sparkles(14, false);
    } else {
      rock(box.x + box.w * 0.28, 86, 30, "rgba(24,28,48,0.95)");
      rock(box.x + box.w * 0.74, 74, 24, "rgba(20,24,42,0.95)");
      sparkles(10, true);
    }
    ctx.restore();
  }

  /**
   * 底栖生物"在泥沙里爬"的埋没感：身下接触阴影 + 爬行扬起的浑浊泥沙 + 前景沙堆盖住下缘。
   * 只在 drawFarmTank 里对 bottom 生物调用，形状用场景的 floor / floorDark 取色，和贴图泥沙同源。
   */
  drawBuriedInSand(x, y, width, height, buried, floorY, scene, swim, index) {
    const ctx = this.ctx;
    const sand = scene.floor || "#d9c99b";
    const sandDark = scene.floorDark || "#9f8e63";
    const footY = floorY - buried * 0.35;
    const t = this.time * 1.4 + index;
    // 1) 贴地接触阴影：椭圆压在身下，让生物"坐实"在沙面上而不是浮着。
    ctx.save();
    ctx.globalAlpha = 0.32;
    ctx.fillStyle = sandDark;
    ctx.beginPath();
    ctx.ellipse(x, footY, width * 0.42, Math.max(3, buried * 0.5), 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
    // 2) 爬行扬起的浑浊沙云：贴着步足缓慢翻涌，位置随机固定不闪动。
    ctx.save();
    for (let k = 0; k < 5; k += 1) {
      const seed = ((index * 7 + k * 13) % 11) / 11;
      const px = x - width * 0.34 + seed * width * 0.68 - swim.dir * ((t * 6 + seed * 40) % 22);
      const drift = Math.sin(t + k) * 2;
      const py = footY - 2 - seed * buried * 0.8 + drift;
      const a = 0.16 * (1 - seed) * (0.7 + 0.3 * Math.sin(t * 1.3 + k));
      ctx.globalAlpha = a;
      ctx.fillStyle = k % 2 ? sand : sandDark;
      ctx.beginPath();
      ctx.arc(px, py, 1.4 + seed * 2.6, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
    // 3) 前景沙堆：起伏的沙脊盖住生物下缘，形成"半埋进泥里"的遮挡。
    //    两端渐隐到背景色，避免盖出一块明显的补丁。
    const ridgeHalf = width * 0.52;
    const ridgeTop = footY - buried * 0.1;
    ctx.save();
    // 沙堆只做很淡的一层：背景是整张珊瑚礁贴图，底部颜色深浅不一，
    // 用不透明的浅沙色会盖出一块明显补丁。半透明 + 偏暗色让遮挡自然融入背景。
    ctx.globalAlpha = 0.55;
    const grad = ctx.createLinearGradient(0, ridgeTop - 4, 0, ridgeTop + buried + 8);
    grad.addColorStop(0, sandDark);
    grad.addColorStop(1, sandDark);
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.moveTo(x - ridgeHalf, floorY + 6);
    const humps = 5;
    for (let k = 0; k <= humps; k += 1) {
      const u = k / humps;
      const px = x - ridgeHalf + u * ridgeHalf * 2;
      const lift = Math.sin(u * Math.PI) * buried * 0.82;
      const wobble = Math.sin(u * 9 + index) * buried * 0.12;
      ctx.lineTo(px, ridgeTop + buried - lift + wobble);
    }
    ctx.lineTo(x + ridgeHalf, floorY + 6);
    ctx.closePath();
    ctx.fill();
    // 沙脊上的几粒高光砂，增加颗粒感。
    ctx.globalAlpha = 0.5;
    ctx.fillStyle = "rgba(255,255,255,0.75)";
    for (let k = 0; k < 4; k += 1) {
      const seed = ((index * 5 + k * 17) % 9) / 9;
      const px = x - ridgeHalf * 0.8 + seed * ridgeHalf * 1.6;
      const py = ridgeTop + buried - Math.sin(seed * Math.PI) * buried * 0.8 + 2;
      ctx.beginPath();
      ctx.arc(px, py, 0.9, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  /** 正视玻璃缸：每个海域一套水色与海床造景，NPC 站在玻璃外看缸里的伙伴。 */
  drawFarmTank(box, list, scene) {
    const ctx = this.ctx;
    const frame = 7;
    // 展馆墙面与灯带，衬托正面平视的大玻璃。
    ctx.save();
    ctx.shadowColor = "rgba(2, 28, 52, 0.45)";
    ctx.shadowBlur = 18;
    ctx.shadowOffsetY = 8;
    ctx.fillStyle = "#1b3b52";
    roundRect(ctx, box.x - frame, box.y - frame, box.w + frame * 2, box.h + frame * 2, 10);
    ctx.fill();
    ctx.restore();
    ctx.fillStyle = "rgba(255,255,255,0.72)";
    ctx.fillRect(box.x - 2, box.y - frame - 4, box.w + 4, 4);
    ctx.fillStyle = "rgba(180,238,255,0.5)";
    ctx.fillRect(box.x, box.y - 3, box.w, 3);

    const water = ctx.createLinearGradient(0, box.y, 0, box.y + box.h);
    water.addColorStop(0, scene.top);
    water.addColorStop(0.42, scene.mid);
    water.addColorStop(1, scene.deep);
    ctx.fillStyle = water;
    ctx.fillRect(box.x, box.y, box.w, box.h);
    ctx.save();
    ctx.beginPath();
    ctx.rect(box.x + 1, box.y + 1, box.w - 2, box.h - 2);
    ctx.clip();
    // 海底造景直接复用钓鱼场景的海域背景贴图：水草、珊瑚、泥沙与钓鱼时完全同源，
    // 不再是两套管风格的简笔画。贴图里的小鱼当远景，缸里游动的伙伴是近景，层次更真实。
    const seabed = this.images[`bg_${scene.id}`];
    if (seabed) {
      ctx.save();
      ctx.globalAlpha = 0.92;
      this.drawCover(seabed, box.x, box.y, box.w, box.h);
      ctx.restore();
    }

    // 顶部射灯与水面波纹：全部是正面直落的光柱，不做斜视透视。
    const topGlow = ctx.createLinearGradient(0, box.y, 0, box.y + 120);
    topGlow.addColorStop(0, "rgba(255,255,255,0.42)");
    topGlow.addColorStop(1, "rgba(255,255,255,0)");
    ctx.fillStyle = topGlow;
    ctx.fillRect(box.x, box.y, box.w, 120);
    for (let i = 0; i < 7; i += 1) {
      const sway = Math.sin(this.time * 0.4 + i * 1.7) * 9;
      const rx = box.x + 16 + i * (box.w - 40) / 7 + sway;
      ctx.fillStyle = `rgba(255,255,255,${i % 2 ? 0.045 : 0.08})`;
      ctx.beginPath();
      ctx.moveTo(rx, box.y);
      ctx.lineTo(rx + 16, box.y);
      ctx.lineTo(rx + 30, box.y + box.h);
      ctx.lineTo(rx - 18, box.y + box.h);
      ctx.closePath();
      ctx.fill();
    }
    for (let i = 0; i < 5; i += 1) {
      ctx.strokeStyle = `rgba(255,255,255,${0.12 - i * 0.015})`;
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.moveTo(box.x, box.y + 8 + i * 8);
      for (let x = box.x; x <= box.x + box.w; x += 14) {
        ctx.lineTo(x, box.y + 8 + i * 8 + Math.sin(x * 0.05 + this.time * 1.1 + i) * 3);
      }
      ctx.stroke();
    }

    // 海底造景已由钓鱼场景同源的背景贴图提供，不再叠加简笔画水草/珊瑚。
    // 底栖生物贴着缸底泥面走，floorY 仍是缸内下缘。
    const floorY = box.y + box.h - 30;

    ctx.strokeStyle = "rgba(255,255,255,0.58)";
    ctx.lineWidth = 1;
    this.bubbles.slice(0, 14).forEach((bubble, i) => {
      const bx = box.x + ((bubble.x + i * 31) % box.w);
      const by = box.y + ((bubble.y + i * 47) % box.h);
      ctx.beginPath();
      ctx.arc(bx, by, bubble.r * 0.8, 0, Math.PI * 2);
      ctx.stroke();
    });

    const swimmers = aquariumSwimmers(caughtSorted(list), box, this.time);
    if (!swimmers.length) {
      this.text("还没有伙伴，先去钓一条吧！", box.x + box.w / 2, box.y + box.h / 2, 14, "rgba(255,255,255,0.95)", "center", box.w - 40);
    }
    // 标签与 NPC 台词只给当前确实游进缸内、看得见的稀客；
    // 刚游出边缘时不再留一个「海龙」标签或台词骗玩家。
    const inView = (s) => s.x > box.x + s.width * 0.25
      && s.x < box.x + box.w - s.width * 0.25
      && s.y > box.y && s.y < box.y + box.h;
    const visibleHigh = swimmers.filter((s) => isHighTier(s.def.tier) && inView(s));
    const visibleDragon = visibleHigh.find((s) => isDragon(s.def.colorKey));
    const keeperLine = (visibleDragon || visibleHigh[0])?.def.name || "";

    swimmers.forEach((swim, i) => {
      const { def, x, width, dir } = swim;
      const spec = swimSpec(def.colorKey);
      const art = this.images[spec.art];
      if (!art) return;
      const height = width * (art.height / art.width);
      // 底栖生物（龙虾/寄居蟹/帝王蟹）身体下缘埋进沙里一截，不再整个浮在泥面上方。
      const buried = swim.bottom ? Math.min(height * 0.3, 16) : 0;
      const y = swim.bottom ? floorY - height / 2 + buried : swim.y;
      const legend = isHighTier(def.tier);
      const special = legend || def.tier === "rare" || def.kind === "creature";
      if (special) this.drawCreatureAura(def, x, y, width);
      // 潮汐海妖的头后白光画在贴图之前，光圈只在脑后、绝不盖住脸和身体。
      this.drawMoodBacklight(def, x, y, width, { dir: dir > 0 ? 1 : -1 });
      // 按“游动贴图”而不是图鉴竖图判断朝向：侧视龟/龙头在右，寄居蟹螯在左。
      const flip = swimFlip(swimArtFacing(def), dir > 0);
      if (spec.style === "turtle") {
        // 海龟：壳稳、四鳍划水，不整体上下飘。
        this.drawTurtlePaddle(art, x, y, width, flip, this.time * 5.2 + i);
      } else if (spec.style === "dragon") {
        this.drawDragonWave(art, x, y, width, flip, true, this.time * 5 + i, 14);
      } else if (spec.style === "marine") {
        // 摆幅必须施加在贴图真实尾巴一端：用 swimArtFacing（游动贴图头朝向），
        // 不能用 def.faceRight（图鉴竖图朝向）——鲸鲨两者相反，用错会让头摆尾不动。
        const headAtRight = swimArtFacing(def);
        this.drawMarineSwim(art, x, y, width, swim.phase * 1.4, flip, headAtRight, clamp(width * 0.085, 10, 26));
      } else if (spec.style === "ray") {
        this.drawRayFlap(art, x, y, width, swim.phase * 1.3, flip);
      } else if (spec.style === "soft") {
        this.drawSoftWag(art, x, y, width, 0, { phase: swim.phase * 1.5, amount: 7 }, flip, def.faceRight);
      } else if (spec.style === "cephalopod") {
        // 乌贼/章鱼：腕足逐条摆动，脸和眼睛保持稳定。
        this.drawCephalopodSwim(art, x, y, width, swim.phase * 1.8, flip, 0, 1);
      } else if (spec.style === "jelly") {
        this.drawJelly(art, x, y, width, swim.phase * 1.6, dir < 0, 1, false, swim.jellyLean ?? 0);
      } else if (spec.style === "crawl") {
        this.drawCrawl(art, x, y, width, swim.phase * 1.4, flip, 0);
      } else if (spec.style === "seahorse") {
        this.drawSeahorse(art, x, y, width, swim.phase * 1.5, flip, 0);
      } else if (spec.style === "queen") {
        this.drawQueenSway(art, x, y, width, swim.phase * 1.5, flip, 0);
      } else if (spec.style === "tentacle") {
        this.drawTentacleSwim(art, x, y, width, swim.phase * 1.4, flip, 0);
      } else if (spec.style === "drift") {
        const pulse = Math.sin(this.time * 2.4 + i);
        const scale = 1 + pulse * 0.045;
        ctx.save();
        ctx.translate(x, y + pulse * 3);
        ctx.scale((flip ? -1 : 1) * scale, scale);
        ctx.drawImage(art, -width / 2, -height / 2, width, height);
        ctx.restore();
      } else if (legend && spec.style === "fish") {
        // 传说级侧视大鱼（金帆鱼/珊瑚麒麟/幽蓝海鲲/星图鱼）是 512×512 方图，
        // 鱼身只占画面中段；固定 6px 的竖切片摆尾经大面积留白稀释后肉眼几乎不动。
        // 改用整条 S 形行波 + 随展示尺寸缩放的摆幅：头稳、身段弯曲、尾鳍大幅甩动。
        this.drawMarineSwim(art, x, y, width, swim.phase * 1.5, flip,
          swimArtFacing(def), clamp(width * 0.17, 14, 36));
      } else {
        this.drawFish(
          art, x, y, width,
          Math.sin(this.time * 7 + i) * 0.04,
          { phase: swim.phase, amount: clamp(width * 0.055, 6, 12) },
          flip, def.faceRight,
        );
      }
      // 底栖生物：贴地阴影 + 前景沙堆盖住下缘 + 爬行扬起的泥沙，做出"在泥里爬"的埋没感。
      if (swim.bottom) this.drawBuriedInSand(x, y, width, height, buried, floorY, scene, swim, i);
      // 传说/神话用各自的招牌特效；普通稀有生物仍用原来的小星点尾迹。
      if (legend) {
        this.drawSignatureFx(def, x, y, width, { dir: dir > 0 ? 1 : -1 });
      } else if (special) {
        ctx.save();
        ctx.globalAlpha = 0.5 + Math.sin(this.time * 3 + i) * 0.18;
        ctx.fillStyle = "#dffaff";
        for (let k = 0; k < 3; k += 1) {
          const sx = x - dir * (width * 0.5 + 12 + k * 9);
          const sy = y + Math.sin(this.time * 2 + k + i) * 8;
          ctx.beginPath();
          ctx.arc(sx, sy, 1.8 + k * 0.6, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.restore();
      }
      if (legend && inView({ x, y, width })) {
        const tagX = clamp(x + (i % 2 ? 28 : -28), box.x + 48, box.x + box.w - 48);
        const tagY = clamp(y - width * 0.42 - 14 - (i % 3) * 9, box.y + 48, box.y + box.h - 32);
        this.drawGlassPanel(tagX - 40, tagY - 10, 80, 20, 10, 0.9);
        this.text(def.name, tagX, tagY, 10, "#7a4ab8", "center", 74);
      }
      this.hit(`farm-fish-${def.aquaId || def.id}`, x - width / 2 - 6, y - width * 0.38 - 8, width + 12, width * 0.76 + 16);
    });

    // 正面玻璃反光：竖直光带，不再有斜向切角。
    for (let i = 0; i < 3; i += 1) {
      const rx = box.x + 18 + i * (box.w - 50) / 3;
      const g = ctx.createLinearGradient(rx, box.y, rx + 26, box.y);
      g.addColorStop(0, "rgba(255,255,255,0)");
      g.addColorStop(0.5, "rgba(255,255,255,0.11)");
      g.addColorStop(1, "rgba(255,255,255,0)");
      ctx.fillStyle = g;
      ctx.fillRect(rx, box.y, 26, box.h);
    }
    ctx.fillStyle = "rgba(255,255,255,0.16)";
    ctx.fillRect(box.x, box.y, box.w, 5);
    ctx.restore();

    ctx.strokeStyle = "rgba(226,250,255,0.92)";
    ctx.lineWidth = 2.6;
    ctx.strokeRect(box.x, box.y, box.w, box.h);
    // 底座与地面。
    ctx.fillStyle = "#29495c";
    roundRect(ctx, box.x - 12, box.y + box.h + 2, box.w + 24, 14, 4);
    ctx.fill();
    ctx.fillStyle = "rgba(255,255,255,0.28)";
    ctx.fillRect(box.x - 8, box.y + box.h + 2, box.w + 16, 2);
    this.drawFarmKeeper(W * 0.62, box.y + box.h + 16, keeperLine);
  }

  /** 特殊生物的柔光与星点：传说/神话统一偏暖金黄，稀有/异类偏青白。 */
  drawCreatureAura(def, x, y, width) {
    const ctx = this.ctx;
    const legend = isHighTier(def.tier);
    const r = width * 0.85;
    const g = ctx.createRadialGradient(x, y, 2, x, y, r);
    if (legend) {
      g.addColorStop(0, "rgba(255,236,170,0.5)");
      g.addColorStop(0.55, "rgba(255,196,102,0.2)");
      g.addColorStop(1, "rgba(255,184,80,0)");
    } else {
      g.addColorStop(0, "rgba(223,252,255,0.42)");
      g.addColorStop(1, "rgba(180,238,255,0)");
    }
    ctx.save();
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
    if (legend) {
      ctx.strokeStyle = "rgba(255,224,150,0.9)";
      ctx.lineWidth = 1.4;
      for (let i = 0; i < 5; i += 1) {
        const a = this.time * 0.7 + i * Math.PI * 2 / 5;
        const sx = x + Math.cos(a) * r * 0.7;
        const sy = y + Math.sin(a) * r * 0.5;
        ctx.beginPath();
        ctx.moveTo(sx - 3, sy);
        ctx.lineTo(sx + 3, sy);
        ctx.moveTo(sx, sy - 3);
        ctx.lineTo(sx, sy + 3);
        ctx.stroke();
      }
    }
    ctx.restore();
  }

  /**
   * 生物贴图【之前】绘制的氛围背光：神圣系是光轮，恐怖系是墨色压迫圈，
   * 潮汐海妖保留贴在后脑的冷白光。都放在身后，绝不盖住脸和身体。
   */
  drawMoodBacklight(def, x, y, width, opts = {}) {
    if (!def) return;
    const ctx = this.ctx;
    const { dir = 1, alpha = 1 } = opts;
    const r = Math.max(22, width * 0.55);
    const t = this.time;
    ctx.save();
    ctx.globalCompositeOperation = "screen";
    ctx.globalAlpha = alpha;
    if (def.id === "tidewraith") {
      // 头在贴图右上，背光放在后脑稍偏上，半径盖过后脑但不越过脸。
      const hx = x + dir * r * 0.2;
      const hy = y - r * 0.36;
      const gradR = r * 0.78 * (0.9 + 0.1 * Math.sin(t * 1.7));
      ctx.globalAlpha = alpha * (0.85 + 0.15 * Math.sin(t * 1.6));
      const glow = ctx.createRadialGradient(hx, hy, 1, hx, hy, gradR);
      glow.addColorStop(0, "rgba(236,253,255,0.96)");
      glow.addColorStop(0.4, "rgba(160,230,255,0.6)");
      glow.addColorStop(0.75, "rgba(96,190,242,0.24)");
      glow.addColorStop(1, "rgba(72,166,228,0)");
      ctx.fillStyle = glow;
      ctx.beginPath();
      ctx.arc(hx, hy, gradR, 0, Math.PI * 2);
      ctx.fill();
    } else if (SACRED_IDS.has(def.id)) {
      // 神圣系：脑后一轮稳定的光轮。神龙族用自己的颜色、不再画规整环——
      // 四条龙若共用金环+星屑，各自的招牌特效会被同一层「祥瑞皮」彻底盖住。
      const hx = x - dir * r * 0.12;
      const hy = y - r * 0.28;
      const pulse = 0.92 + 0.08 * Math.sin(t * 1.3);
      const gradR = r * 1.15 * pulse;
      const starlight = def.id === "dragonwhale" || def.id === "dragonstar";
      const stops = DRAGON_GLOW[def.id] || (starlight
        ? [[226, 246, 255, 0.86], [168, 198, 255, 0.4], [140, 170, 255, 0]]
        : [[255, 244, 196, 0.78], [255, 206, 118, 0.32], [255, 190, 90, 0]]);
      const glow = ctx.createRadialGradient(hx, hy, 1, hx, hy, gradR);
      glow.addColorStop(0, `rgba(${stops[0].join(",")})`);
      glow.addColorStop(0.45, `rgba(${stops[1].join(",")})`);
      glow.addColorStop(1, `rgba(${stops[2].join(",")})`);
      ctx.globalAlpha = alpha * 0.9;
      ctx.fillStyle = glow;
      ctx.beginPath();
      ctx.arc(hx, hy, gradR, 0, Math.PI * 2);
      ctx.fill();
      // 不再画规整光环：每个生物靠自己的招牌特效表达身份，
      // 统一光圈会让人鱼、仙灵、女皇、四条龙全都长成一个样。
    } else if (DREAD_IDS.has(def.id)) {
      // 恐怖系：身后的深色压力场，仍用 screen 只提冷色，不涂黑贴图本体。
      const hx = x - dir * r * 0.45;
      const hy = y + r * 0.12;
      const gradR = r * 1.45;
      const glow = ctx.createRadialGradient(hx, hy, 1, hx, hy, gradR);
      glow.addColorStop(0, "rgba(96,54,150,0.42)");
      glow.addColorStop(0.5, "rgba(58,24,92,0.2)");
      glow.addColorStop(1, "rgba(20,10,48,0)");
      ctx.globalAlpha = alpha * (0.7 + 0.15 * Math.sin(t * 1.1));
      ctx.fillStyle = glow;
      ctx.beginPath();
      ctx.arc(hx, hy, gradR, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  /**
   * 每种传说/神话生物各自的招牌特效。不复用同一套星光：
   * 人鱼唱歌（音符+声波）、烛龙吐火、星鲸拖星河、巨妖喷墨、青龙御风……
   * 水下鱼群、咬钩、出水、水族馆都调用它，让玩家一眼认出「这是谁」。
   */
  drawSignatureFx(def, x, y, width, opts = {}) {
    const ctx = this.ctx;
    const { dir = 1, intensity = 1, alpha = 1 } = opts;
    const t = this.time;
    const r = Math.max(22, width * 0.55);

    const star = (sx, sy, size, color, rot = 0) => {
      ctx.save();
      ctx.translate(sx, sy);
      ctx.rotate(rot);
      ctx.fillStyle = color;
      ctx.beginPath();
      for (let i = 0; i < 8; i += 1) {
        const rad = i % 2 ? size * 0.3 : size;
        const a = i * Math.PI / 4;
        const px = Math.cos(a) * rad;
        const py = Math.sin(a) * rad;
        if (i) ctx.lineTo(px, py);
        else ctx.moveTo(px, py);
      }
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    };
    const bubble = (bx, by, br, color) => {
      ctx.strokeStyle = color;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.arc(bx, by, br, 0, Math.PI * 2);
      ctx.stroke();
    };
    // ── 神话威压三原语（点阵/径向渐变，杜绝折角带与假光圈）──────────────────
    // 1) 绕身能量轨道：一串沿倾斜椭圆公转的发光点，近大远小、有明暗呼吸。
    //    用离散光点而非连续椭圆线，读作流动的能量，绝不会被当成"套在身上的圈"。
    const energyOrbit = (ox, oy, rx, ry, tilt, count, spin, color, coreColor) => {
      for (let i = 0; i < count; i += 1) {
        const a = spin + (i / count) * Math.PI * 2;
        const ex = Math.cos(a) * rx;
        const ey = Math.sin(a) * ry;
        const px = ox + ex * Math.cos(tilt) - ey * Math.sin(tilt);
        const py = oy + ex * Math.sin(tilt) + ey * Math.cos(tilt);
        const front = (Math.sin(a) + 1) / 2;         // 0 远 → 1 近
        const pr = (1.1 + front * 1.9) * Math.max(0.72, r / 48);
        ctx.globalAlpha = alpha * (0.16 + front * 0.5);
        glowOrb(px, py, pr * 2.2, coreColor, color, "rgba(0,0,0,0)");
      }
    };
    // 2) 上浮灵尘：从体内升起、明灭闪烁的光粒，制造"活着的能量场"。
    const energyMotes = (mx, my, spread, rise, count, speed, color, coreColor) => {
      for (let i = 0; i < count; i += 1) {
        const p = (t * speed + i / count) % 1;
        const px = mx + Math.sin(i * 2.7 + t * 0.9) * spread * (0.35 + p * 0.65);
        const py = my + rise * 0.5 - p * rise;
        const fade = Math.sin(p * Math.PI);
        ctx.globalAlpha = alpha * fade * 0.82;
        glowOrb(px, py, (1.2 + fade * 1.9) * Math.max(0.72, r / 48),
          coreColor, color, "rgba(0,0,0,0)");
      }
    };
    // 3) 脉冲星芒：绕核心缓慢明灭的大光点，强化"神性/威压"的第一眼冲击。
    const guardHalos = (hx, hy, count, radius, speed, color) => {
      for (let i = 0; i < count; i += 1) {
        const a = t * speed + (i / count) * Math.PI * 2;
        const px = hx + Math.cos(a) * radius;
        const py = hy + Math.sin(a) * radius * 0.62;
        const twinkle = 0.45 + 0.55 * Math.abs(Math.sin(t * 2.2 + i * 1.7));
        ctx.globalAlpha = alpha * twinkle * 0.7;
        star(px, py, (2 + twinkle * 2.4) * Math.max(0.72, r / 50), color, a);
      }
    };
    // 精致特效原语：全部用填充体块，避免裸 stroke 细线与闭合椭圆光圈那种廉价感。
    // 发光球：径向渐变的三段核心光点（核心→中层→透明），带体积感。
    const glowOrb = (bx, by, br, inner, mid, outer) => {
      const g = ctx.createRadialGradient(bx, by, 0, bx, by, br);
      g.addColorStop(0, inner);
      g.addColorStop(0.42, mid);
      g.addColorStop(1, outer);
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(bx, by, br, 0, Math.PI * 2);
      ctx.fill();
    };
    // 填充式绸带：按中线点列与逐点半宽生成闭合带，取代裸露的 stroke 波浪线。
    const ribbon = (pts, style) => {
      const left = [];
      const right = [];
      for (let i = 0; i < pts.length; i += 1) {
        const p = pts[i];
        const a = pts[Math.max(0, i - 1)];
        const b = pts[Math.min(pts.length - 1, i + 1)];
        let dx = b.x - a.x;
        let dy = b.y - a.y;
        const len = Math.hypot(dx, dy) || 1;
        dx /= len;
        dy /= len;
        const nx = -dy * p.w;
        const ny = dx * p.w;
        left.push({ x: p.x + nx, y: p.y + ny });
        right.push({ x: p.x - nx, y: p.y - ny });
      }
      ctx.fillStyle = style;
      ctx.beginPath();
      left.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
      for (let i = right.length - 1; i >= 0; i -= 1) ctx.lineTo(right[i].x, right[i].y);
      ctx.closePath();
      ctx.fill();
    };
    // 弧光带：扇形环带填充，配合径向渐变让内外两端淡出，取代闭合椭圆光圈。
    const arcBand = (cx, cy, rad, a0, a1, thick, color) => {
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.arc(cx, cy, rad + thick * 0.5, a0, a1);
      ctx.arc(cx, cy, rad - thick * 0.5, a1, a0, true);
      ctx.closePath();
      ctx.fill();
    };
    // 几何符文片：填充菱形 + 中心刻痕，取代 Z 之类的字母符号。
    const runeGlyph = (px, py, size, rot, color, ink) => {
      ctx.save();
      ctx.translate(px, py);
      ctx.rotate(rot);
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.moveTo(0, -size);
      ctx.lineTo(size * 0.6, 0);
      ctx.lineTo(0, size);
      ctx.lineTo(-size * 0.6, 0);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = ink;
      ctx.fillRect(-size * 0.09, -size * 0.46, size * 0.18, size * 0.92);
      ctx.beginPath();
      ctx.arc(0, 0, size * 0.2, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    };

    ctx.save();
    ctx.globalAlpha = clamp(alpha, 0, 1);
    switch (def.id) {
      case "mermaid": {
        // 人鱼歌姬：歌声用「朝前方扩散的弧形光带」表达，不再用 ♪♫ 文字符号，
        // 也不画闭合声波圈。旋律凝成冷暖交替的发光水滴，沿上浮曲线飘出。
        const mx = x + dir * r * 0.64;
        const my = y - r * 0.16;
        // 1) 声波点阵：从唇边向前扩散的一圈圈发光小点，用「点」而非「实线环」表达声音，
        //    避免被读成套在身上的光圈。点随扩散变大、变淡，冷暖交替。
        for (let ring = 0; ring < 3; ring += 1) {
          const p = (t * 0.44 + ring / 3) % 1;
          const rad = r * (0.18 + p * 0.92);
          const count = 5 + ring;
          const a0 = dir > 0 ? -Math.PI * 0.58 : Math.PI * 0.58;
          const sweep = Math.PI * (dir > 0 ? 1.16 : -1.16);
          for (let k = 0; k < count; k += 1) {
            const a = a0 + (k / (count - 1)) * sweep;
            const px = mx + Math.cos(a) * rad;
            const py = my + Math.sin(a) * rad * 0.86;
            const pr = (1.2 + p * 1.6) * Math.max(0.7, r / 50);
            ctx.globalAlpha = alpha * (1 - p) * 0.92;
            glowOrb(px, py, pr * 1.6,
              ring % 2 ? "rgba(255,246,196,0.98)" : "rgba(196,248,255,0.98)",
              ring % 2 ? "rgba(255,208,122,0.5)" : "rgba(150,226,255,0.5)",
              ring % 2 ? "rgba(255,190,90,0)" : "rgba(120,206,246,0)");
          }
        }
        // 2) 旋律光粒：冷白与暖金交替的发光水滴沿上升曲线飘出，取代音符字符。
        for (let i = 0; i < 5; i += 1) {
          const p = (t * 0.34 + i / 5) % 1;
          const px = mx + Math.sin(t * 1.2 + i * 1.9) * r * 0.15 + p * r * 0.3 * dir;
          const py = my - p * r * 1.15;
          const pr = (2.2 + (1 - p) * 2.6) * Math.max(0.75, r / 50);
          ctx.globalAlpha = alpha * (1 - p) * 0.95;
          glowOrb(px, py, pr * 2.6,
            i % 2 ? "rgba(255,250,220,0.95)" : "rgba(226,252,255,0.95)",
            i % 2 ? "rgba(255,214,120,0.6)" : "rgba(150,226,255,0.6)",
            i % 2 ? "rgba(255,196,90,0)" : "rgba(130,206,246,0)");
        }
        // 3) 歌声化成的珍珠水泡：核心高光 + 虹彩晕环，绕身侧缓缓上浮。
        for (let i = 0; i < 6; i += 1) {
          const p = (t * 0.22 + i / 6) % 1;
          const px = x - dir * r * 0.34 + Math.sin(t * 1.1 + i * 1.7) * r * 0.3;
          const py = y + r * 0.34 - p * r * 1.4;
          const pr = (2.8 + (1 - p) * 2.4) * Math.max(0.7, r / 50);
          ctx.globalAlpha = alpha * (1 - p) * 0.9;
          glowOrb(px, py, pr,
            "rgba(255,255,255,0.96)", "rgba(186,244,255,0.72)", "rgba(140,214,244,0)");
        }
        ctx.globalAlpha = alpha;
        break;
      }
      case "coralfairy": {
        // 珊瑚仙灵：荧光花期——完全不用 stroke 线条，改用填充式柔美元素：
        // 粉紫柔光晕 + 柔和渐变光环 + 逐朵绽放的荧光珊瑚花（填充花瓣+花心）
        // + 上浮的发光孢子。比放射状线条更自然，在粉色珊瑚礁背景里依旧醒目。
        // 1) 粉紫柔光晕，让它在蓝色海水中自带发光感。
        const aura = ctx.createRadialGradient(x, y, 1, x, y, r * 1.12);
        aura.addColorStop(0, "rgba(255,150,215,0.34)");
        aura.addColorStop(0.55, "rgba(255,150,215,0.12)");
        aura.addColorStop(1, "rgba(255,150,215,0)");
        ctx.globalAlpha = alpha;
        ctx.fillStyle = aura;
        ctx.beginPath();
        ctx.arc(x, y, r * 1.12, 0, Math.PI * 2);
        ctx.fill();
        // 2) 柔和环形辉光：用径向渐变画一个呼吸的圆环，代替生硬的 stroke 线圈。
        const ringPulse = 0.5 + 0.5 * Math.sin(t * 1.5);
        const ringR = r * (0.78 + ringPulse * 0.2);
        const halo = ctx.createRadialGradient(x, y, ringR * 0.82, x, y, ringR * 1.1);
        halo.addColorStop(0, "rgba(255,176,228,0)");
        halo.addColorStop(0.5, "rgba(255,176,228,0.5)");
        halo.addColorStop(1, "rgba(255,176,228,0)");
        ctx.globalAlpha = alpha * (0.3 + ringPulse * 0.25);
        ctx.fillStyle = halo;
        ctx.beginPath();
        ctx.arc(x, y, ringR * 1.1, 0, Math.PI * 2);
        ctx.fill();
        // 3) 荧光珊瑚花：5 朵填充花瓣小花绕身周缓缓公转、明灭绽放，取代原来的枝条线。
        const bloomFlower = (fx, fy, size, petalColor, coreColor, rot, bloom) => {
          ctx.save();
          ctx.translate(fx, fy);
          ctx.rotate(rot);
          ctx.globalAlpha = alpha * bloom;
          const pr = size * (0.6 + 0.4 * bloom);
          for (let p = 0; p < 6; p += 1) {
            ctx.save();
            ctx.rotate(p * Math.PI / 3);
            ctx.fillStyle = petalColor;
            ctx.beginPath();
            ctx.ellipse(0, -pr * 0.6, pr * 0.32, pr * 0.6, 0, 0, Math.PI * 2);
            ctx.fill();
            ctx.restore();
          }
          ctx.fillStyle = coreColor;
          ctx.beginPath();
          ctx.arc(0, 0, size * 0.26, 0, Math.PI * 2);
          ctx.fill();
          ctx.restore();
        };
        for (let i = 0; i < 5; i += 1) {
          const a = t * 0.24 + i * (Math.PI * 2 / 5);
          // 轨道外扩到柔光晕边缘，避免花朵压住仙灵的脸和身体。
          const orbit = r * (0.9 + 0.08 * Math.sin(t * 0.9 + i * 1.3));
          const fx = x + Math.cos(a) * orbit;
          const fy = y + Math.sin(a) * orbit * 0.8;
          const bloom = 0.55 + 0.45 * (0.5 + 0.5 * Math.sin(t * 1.8 + i * 1.1));
          bloomFlower(fx, fy, 6.5 + intensity * 1.5,
            i % 2 ? "rgba(255,150,214,0.82)" : "rgba(255,212,116,0.82)",
            i % 2 ? "#fff2fa" : "#fff7d6", a * 0.5, bloom);
        }
        // 4) 上浮发光孢子：径向渐变的柔光小球，无描边、带淡晕。
        for (let i = 0; i < 7; i += 1) {
          const p = (t * 0.34 + i / 7) % 1;
          const px = x - dir * r * 0.3 + Math.sin(t * 1.8 + i * 2.1) * r * 0.44;
          const py = y + r * 0.42 - p * r * 1.3;
          const pr = 1.8 + (1 - p) * 2.4;
          const glow = ctx.createRadialGradient(px, py, 0, px, py, pr * 2.6);
          if (i % 2) {
            glow.addColorStop(0, "rgba(255,214,130,0.95)");
            glow.addColorStop(1, "rgba(255,214,130,0)");
          } else {
            glow.addColorStop(0, "rgba(255,176,226,0.95)");
            glow.addColorStop(1, "rgba(255,176,226,0)");
          }
          ctx.globalAlpha = alpha * (1 - p) * 0.9;
          ctx.fillStyle = glow;
          ctx.beginPath();
          ctx.arc(px, py, pr * 2.6, 0, Math.PI * 2);
          ctx.fill();
        }
        break;
      }
      case "coralqueen": {
        // 珊瑚女皇：冠冕金芒 + 珍珠光晕 + 裙摆周围漂浮的珊瑚星花。
        // 旧版只有几根细线，在珊瑚礁背景里几乎看不见；这里全部改成高对比的填充发光体。
        const crownX = x + dir * r * 0.16;
        const crownY = y - r * 0.46;
        ctx.save();
        // 注意：不用 screen 混合。亮蓝水面上 screen 会把暖金叠加到纯白，
        // 之前星芒/光弧发白就是这个原因；改用普通混合 + 饱和琥珀金，颜色才稳稳偏黄。
        // 1) 冠冕后的暖金辉光，让神话感从远处就能读出；压低中心亮度，别把脸洗白。
        const crownGlow = ctx.createRadialGradient(crownX, crownY, 2, crownX, crownY, r * 0.8);
        crownGlow.addColorStop(0, "rgba(255,196,92,0.42)");
        crownGlow.addColorStop(0.42, "rgba(255,164,64,0.16)");
        crownGlow.addColorStop(1, "rgba(255,150,50,0)");
        ctx.globalAlpha = alpha;
        ctx.fillStyle = crownGlow;
        ctx.beginPath();
        ctx.arc(crownX, crownY, r * 0.8, 0, Math.PI * 2);
        ctx.fill();
        // 2) 两圈从冠冕扩散的金色光弧，饱和琥珀色，普通混合下发黄不发白。
        for (let i = 0; i < 2; i += 1) {
          const p = (t * 0.42 + i * 0.5) % 1;
          ctx.globalAlpha = alpha * (1 - p) * 0.9;
          ctx.strokeStyle = "#ffc247";
          ctx.lineWidth = 3.2 * (1 - p) + 0.8;
          ctx.beginPath();
          ctx.arc(crownX, crownY, r * (0.18 + p * 0.62), -Math.PI * 0.92, Math.PI * 0.28);
          ctx.stroke();
        }
        // 3) 冠冕星芒：填充 8 角星，围绕额头缓慢明灭。用深/浅两档琥珀，绝不出现纯白。
        for (let i = 0; i < 9; i += 1) {
          const a = -Math.PI * 0.94 + (i / 8) * Math.PI * 0.88;
          const rr = r * (0.34 + (i % 3) * 0.11 + Math.sin(t * 1.7 + i) * 0.035);
          const sx = crownX + Math.cos(a) * rr;
          const sy = crownY + Math.sin(a) * rr;
          ctx.globalAlpha = alpha * (0.5 + 0.5 * Math.abs(Math.sin(t * 2.4 + i * 0.8)));
          star(sx, sy, 4 + intensity * 3.2, i % 2 ? "#ffcf57" : "#ff9f33", t * 0.5 + i);
        }
        // 4) 珍珠：金色核心 + 饱和金粉光晕，绕着身侧与裙摆缓慢公转。
        for (let i = 0; i < 7; i += 1) {
          const a = t * 0.28 + i * (Math.PI * 2 / 7);
          const px = x + Math.cos(a) * r * 0.92 - dir * r * 0.1;
          const py = y + Math.sin(a) * r * 0.66 + r * 0.12;
          const pr = 3.2 + (i % 3) * 1.1 + intensity;
          const halo = ctx.createRadialGradient(px, py, 0, px, py, pr * 3);
          halo.addColorStop(0, "rgba(255,206,104,0.85)");
          halo.addColorStop(0.28, "rgba(255,168,60,0.48)");
          halo.addColorStop(1, "rgba(255,150,50,0)");
          ctx.globalAlpha = alpha * (0.7 + 0.3 * Math.sin(t * 2 + i * 1.3));
          ctx.fillStyle = halo;
          ctx.beginPath();
          ctx.arc(px, py, pr * 3, 0, Math.PI * 2);
          ctx.fill();
          ctx.fillStyle = "#ffd777";
          ctx.beginPath();
          ctx.arc(px, py, pr * 0.55, 0, Math.PI * 2);
          ctx.fill();
        }
        // 5) 从手边升起的气泡，带金色实心和金边，强调「正在水中游动」。
        for (let i = 0; i < 4; i += 1) {
          const p = (t * 0.3 + i / 4) % 1;
          const px = x + dir * r * 0.46 + Math.sin(t * 1.6 + i * 2) * 8;
          const py = y + r * 0.34 - p * r * 1.15;
          const br = 2.8 + p * 3.4;
          ctx.globalAlpha = alpha * (1 - p) * 0.95;
          ctx.fillStyle = "rgba(255,198,90,0.5)";
          ctx.beginPath();
          ctx.arc(px, py, br, 0, Math.PI * 2);
          ctx.fill();
          ctx.strokeStyle = "rgba(255,182,62,0.95)";
          ctx.lineWidth = 1.4;
          ctx.stroke();
        }
        ctx.restore();
        break;
      }
      case "kraken": {
        // 北海巨妖：深海压境。恐怖感来自环绕本体的墨云、水压涟漪与幽光浮游点，
        // 不再在体外画任何触手形状——那些形状既不属于贴图本体，也容易和周围好友重叠成假肢。
        const auraX = x - dir * r * 0.38;
        const auraY = y + r * 0.14;
        const inkAura = ctx.createRadialGradient(auraX, auraY, r * 0.12, auraX, auraY, r * 1.7);
        inkAura.addColorStop(0, "rgba(22,10,48,0.62)");
        inkAura.addColorStop(0.5, "rgba(38,16,72,0.3)");
        inkAura.addColorStop(1, "rgba(38,16,72,0)");
        ctx.globalAlpha = alpha;
        ctx.fillStyle = inkAura;
        ctx.beginPath();
        ctx.arc(auraX, auraY, r * 1.7, 0, Math.PI * 2);
        ctx.fill();

        // 墨云团：只画柔和的圆形墨团，不画任何有方向的条状/锥形轮廓，
        // 避免被读成从身体外面长出来的假触手。中心留空，脸和眼睛不会被糊住。
        for (let i = 0; i < 7; i += 1) {
          const a = t * 0.22 + i * (Math.PI * 2 / 7);
          const orbit = r * (0.72 + 0.14 * Math.sin(t * 0.8 + i * 1.7));
          const fx = auraX + Math.cos(a) * orbit * 0.92 - dir * r * 0.12;
          const fy = y + Math.sin(a) * orbit * 0.6 + r * 0.08;
          const rad = r * (0.2 + 0.08 * Math.sin(t * 1.1 + i));
          const fog = ctx.createRadialGradient(fx, fy, 1, fx, fy, rad);
          fog.addColorStop(0, i % 2 ? "rgba(102,28,92,0.42)" : "rgba(32,12,70,0.48)");
          fog.addColorStop(0.62, "rgba(42,16,78,0.18)");
          fog.addColorStop(1, "rgba(42,16,78,0)");
          ctx.globalAlpha = alpha * (0.55 + 0.25 * Math.sin(t * 1.3 + i));
          ctx.fillStyle = fog;
          ctx.beginPath();
          ctx.arc(fx, fy, rad, 0, Math.PI * 2);
          ctx.fill();
        }
        // 幽光浮游点：冷青/暗红的小光斑各自漂浮，彼此不连线，自然不会看起来像腕足。
        for (let i = 0; i < 9; i += 1) {
          const a = t * (i % 2 ? 0.5 : -0.38) + i * 1.9;
          const rr = r * (0.58 + (i % 3) * 0.17);
          const px = auraX + Math.cos(a) * rr;
          const py = y + Math.sin(a) * rr * 0.62 + r * 0.1;
          const pr = (1.6 + (i % 3) * 0.7) * intensity;
          const pulse = 0.5 + 0.5 * Math.sin(t * 2.1 + i * 1.4);
          const glow = ctx.createRadialGradient(px, py, 0, px, py, pr * 3.2);
          if (i % 3 === 0) {
            glow.addColorStop(0, "rgba(255,106,142,0.9)");
            glow.addColorStop(1, "rgba(255,106,142,0)");
          } else {
            glow.addColorStop(0, "rgba(120,238,224,0.9)");
            glow.addColorStop(1, "rgba(120,238,224,0)");
          }
          ctx.globalAlpha = alpha * (0.3 + pulse * 0.55);
          ctx.fillStyle = glow;
          ctx.beginPath();
          ctx.arc(px, py, pr * 3.2, 0, Math.PI * 2);
          ctx.fill();
        }
        // 上浮墨滴：小而圆的柔和墨点，只做漂浮感，不形成任何连线或肢体轮廓。
        for (let i = 0; i < 6; i += 1) {
          const p = (t * 0.22 + i / 6) % 1;
          const px = auraX + Math.sin(i * 2.4) * r * 0.58 + Math.sin(t * 1.4 + i) * 6;
          const py = y + r * 0.62 - p * r * 1.55;
          const pr = (2.5 + p * 3.2) * intensity;
          const drop = ctx.createRadialGradient(px, py, 0, px, py, pr * 2.8);
          drop.addColorStop(0, "rgba(58,20,92,0.7)");
          drop.addColorStop(1, "rgba(58,20,92,0)");
          ctx.globalAlpha = alpha * (1 - p) * 0.75;
          ctx.fillStyle = drop;
          ctx.beginPath();
          ctx.arc(px, py, pr * 2.8, 0, Math.PI * 2);
          ctx.fill();
        }
        // 水压冲击带：朝身体外侧扩散的墨紫弧光带，径向渐变淡出，取代闭合椭圆涟漪。
        for (let i = 0; i < 3; i += 1) {
          const p = (t * 0.35 + i / 3) % 1;
          const rad = r * (0.5 + p * 0.95);
          ctx.save();
          ctx.translate(auraX, y);
          ctx.scale(1, 0.66);
          const band = ctx.createRadialGradient(0, 0, rad * 0.8, 0, 0, rad * 1.18);
          band.addColorStop(0, "rgba(170,96,198,0)");
          band.addColorStop(0.5, "rgba(178,104,204,0.5)");
          band.addColorStop(1, "rgba(170,96,198,0)");
          ctx.globalAlpha = alpha * (1 - p) * 0.55;
          const a0 = -Math.PI * 0.82;
          arcBand(0, 0, rad, a0, a0 + Math.PI * 1.5, r * 0.16, band);
          ctx.restore();
        }
        ctx.globalAlpha = alpha;
        break;
      }
      case "leviathan": {
        // 利维坦：古老符文之河——一条填充式冷青光带沿长躯流动，八枚菱形符文
        // （填充 + 中心刻痕，不再是 Z 字线）浮在带上缓缓自转，远看像有文字在游走。
        // 1) 符文之河：贴合躯干起伏的半透明渐变光带。
        const river = ctx.createLinearGradient(x - dir * width * 0.55, y, x + dir * width * 0.55, y);
        river.addColorStop(0, "rgba(120,210,245,0)");
        river.addColorStop(0.5, "rgba(150,238,255,0.5)");
        river.addColorStop(1, "rgba(120,210,245,0)");
        const riverPts = [];
        for (let i = 0; i <= 16; i += 1) {
          const u = i / 16;
          riverPts.push({
            x: x + dir * (u - 0.5) * width * 1.05,
            y: y + Math.sin(u * Math.PI * 2 + t * 0.7) * r * 0.26,
            w: r * (0.07 + 0.05 * Math.sin(u * Math.PI)),
          });
        }
        ctx.globalAlpha = alpha * 0.7;
        ribbon(riverPts, river);
        // 2) 菱形符文：每枚带辉光底与深色刻痕，沿河漂流并自转。
        for (let i = 0; i < 8; i += 1) {
          const p = (t * 0.16 + i / 8) % 1;
          const px = x + dir * (p - 0.5) * width * 1.05;
          const py = y + Math.sin(p * Math.PI * 2 + t * 0.7 + i * 0.8) * r * 0.26;
          const a = alpha * Math.max(0, Math.sin(p * Math.PI)) * (0.75 + 0.25 * Math.sin(t * 2 + i));
          ctx.globalAlpha = a;
          glowOrb(px, py, r * 0.2,
            "rgba(190,250,255,0.7)", "rgba(140,220,250,0.32)", "rgba(120,210,245,0)");
          const gs = r * (0.15 + 0.035 * Math.sin(t * 2 + i));
          runeGlyph(px, py, gs, t * 0.5 + i * 0.6,
            "#c8f6ff", "rgba(28,86,124,0.9)");
        }
        ctx.globalAlpha = alpha;
        break;
      }
      case "dragoncandle": {
        // 烛阴冥龙：口衔烛火——贴图本身已经画好了头/尾的烛焰，特效只补"热流"而不是再画一堆假火。
        // 旧版把余烬画成一对对称 quadratic 弧的米色椭圆，飘在头顶像贴上去的圈，非常假。
        // 现在用细长的火舌 + 真正的小火星：火舌底部连着贴图火焰、顶端尖细并向上飘散。
        const fx = x + dir * r * 0.66;
        const fy = y - r * 0.34;
        for (let i = 0; i < 4; i += 1) {
          const p = (t * 0.72 + i / 4) % 1;
          const sway = Math.sin(t * 3.1 + i * 1.7) * r * 0.1;
          const bx = fx + sway * (0.3 + p);
          const by = fy - p * r * 0.95;
          // 火舌：底宽顶尖的水滴轮廓，width 随上升收窄，绝不画成闭合椭圆。
          const half = r * (0.12 - p * 0.085);
          const len = r * (0.3 - p * 0.14);
          ctx.globalAlpha = alpha * (1 - p) * 0.72;
          const fg = ctx.createLinearGradient(bx, by + half, bx, by - len);
          fg.addColorStop(0, "rgba(255,214,132,0.86)");
          fg.addColorStop(0.55, "rgba(255,142,64,0.5)");
          fg.addColorStop(1, "rgba(255,90,44,0)");
          ctx.fillStyle = fg;
          ctx.beginPath();
          ctx.moveTo(bx - half, by + half * 0.5);
          ctx.quadraticCurveTo(bx - half * 0.2, by - len * 0.2, bx, by - len);
          ctx.quadraticCurveTo(bx + half * 0.2, by - len * 0.2, bx + half, by + half * 0.5);
          ctx.quadraticCurveTo(bx, by + half, bx - half, by + half * 0.5);
          ctx.closePath();
          ctx.fill();
        }
        // 细小的火星：点状光斑，尺寸只有火舌的零头，不再有"椭圆圈"的观感。
        for (let i = 0; i < 9; i += 1) {
          const p = (t * 0.62 + i / 9) % 1;
          const px = fx + Math.sin(t * 2.6 + i * 1.9) * r * 0.28 * (0.4 + p);
          const py = fy - p * r * 1.35;
          ctx.globalAlpha = alpha * (1 - p) * 0.9;
          glowOrb(px, py, (1.6 + intensity) * (1 - p * 0.4) * Math.max(0.8, r / 42),
            "rgba(255,250,226,0.95)", "rgba(255,178,86,0.52)", "rgba(255,104,44,0)");
        }
        // 4) 炎轮：绕身公转的火种能量点 + 上升热焰灵尘 + 护体火星，
        //    把"口衔烛火"的暖金神龙衬托成烈焰战神，仍不画闭合椭圆光圈。
        energyOrbit(x, y, r * 1.2, r * 0.5, 0.26, 16, -t * 0.46,
          "rgba(255,150,64,0.45)", "rgba(255,246,210,0.95)");
        energyMotes(x, y - r * 0.1, r * 0.9, r * 2.3, 13, 0.36,
          "rgba(255,168,80,0.42)", "rgba(255,250,226,0.95)");
        guardHalos(x, y, 6, r * 1.36, -0.38, "#ffd59a");
        break;
      }
      case "dragonwhale": {
        // 星河龙鲸：身后的银河绸带 + 鲸歌弧光，冰蓝星图感；
        // 和星辉海龙的紫金星轨、烛阴冥龙的橙焰明确区分。不再画同心椭圆。
        const wx = x - dir * r * 0.82;
        const wy = y + r * 0.12;
        // 1) 银河绸带：两条填充式冰蓝渐变带沿身后铺开，像被拖动的一整条星河。
        const galaxy = ctx.createLinearGradient(x, y, x - dir * width, y);
        galaxy.addColorStop(0, "rgba(180,214,255,0.62)");
        galaxy.addColorStop(0.5, "rgba(150,182,255,0.32)");
        galaxy.addColorStop(1, "rgba(120,150,240,0)");
        for (let k = 0; k < 2; k += 1) {
          const pts = [];
          for (let i = 0; i <= 16; i += 1) {
            const u = i / 16;
            pts.push({
              x: x - dir * (r * 0.2 + u * width * 0.92),
              y: y + Math.sin(u * 5 + t * 1.1 + k * 2) * r * (0.3 + k * 0.14) + (k ? r * 0.2 : 0),
              w: r * (0.11 * (1 - u) + 0.01),
            });
          }
          ctx.globalAlpha = alpha * (0.6 + 0.15 * Math.sin(t * 1.3 + k));
          ribbon(pts, galaxy);
        }
        // 2) 鲸歌点阵：从身后扩散的冰蓝光点波，用「点」而非「实线环」表达鲸歌，
        //    彻底避免读成同心光圈。点随扩散变大、变淡。
        for (let ring = 0; ring < 3; ring += 1) {
          const p = (t * 0.24 + ring / 3) % 1;
          const rad = r * (0.35 + p * 1.2);
          const count = 6 + ring;
          const a0 = dir > 0 ? Math.PI * 0.42 : -Math.PI * 0.42;
          const sweep = Math.PI * (dir > 0 ? 1.16 : -1.16);
          for (let k = 0; k < count; k += 1) {
            const a = a0 + (k / (count - 1)) * sweep;
            const px = wx + Math.cos(a) * rad;
            const py = wy + Math.sin(a) * rad * 0.68;
            const pr = (1.3 + p * 1.7) * Math.max(0.7, r / 50);
            ctx.globalAlpha = alpha * (1 - p) * 0.88;
            glowOrb(px, py, pr * 1.6,
              "rgba(228,246,255,0.98)", "rgba(160,204,255,0.5)", "rgba(120,160,240,0)");
          }
        }
        // 3) 星粒：沿星河流动的星芒，冰蓝与暖白交替。
        for (let i = 0; i < 11; i += 1) {
          const p = (t * 0.13 + i / 11) % 1;
          const px = x - dir * (r * 0.25 + p * width * 0.92);
          const py = y + Math.sin(i * 2.3 + p * 5) * r * 0.5;
          ctx.globalAlpha = alpha * (1 - p) * 0.95;
          glowOrb(px, py, (2 + p * 3 + intensity) * 1.8,
            i % 3 ? "rgba(255,250,220,0.95)" : "rgba(214,238,255,0.95)",
            i % 3 ? "rgba(255,224,150,0.5)" : "rgba(150,190,255,0.5)",
            i % 3 ? "rgba(255,210,120,0)" : "rgba(120,160,240,0)");
          if (i % 2 === 0) star(px, py, 1.8 + p * 2.6, i % 3 ? "#fff4c8" : "#d8ecff", t * 0.4 + i);
        }
        // 4) 星轨护体：绕身公转的冰蓝星点 + 上浮星尘 + 护体星芒，
        //    让星河龙鲸真正像拖着一整条星河的巨兽，而不是几条飘带。
        energyOrbit(x, y, r * 1.3, r * 0.56, 0.3, 20, t * 0.33,
          "rgba(150,190,255,0.45)", "rgba(236,246,255,0.96)");
        energyMotes(x, y - r * 0.1, r * 1.0, r * 2.4, 15, 0.26,
          "rgba(160,200,255,0.42)", "rgba(244,250,255,0.95)");
        guardHalos(x, y, 7, r * 1.46, 0.3, "#dcecff");
        ctx.globalAlpha = alpha;
        break;
      }
      case "tidewraith": {
        // 潮汐海妖：风暴潮从身后卷起。头后白光仍由 drawTideBacklight 画在贴图之前，
        // 这里用填充式的水幕、旋涡臂、符文与飞沫把"掀起风浪"真正画出来，不再是几颗小星星。
        const vx = x - dir * r * 0.82;
        const vy = y + r * 0.34;
        const spin = t * 0.62;
        // 1) 深青色水幕：整块渐变圆盘作为旋涡的底，柔和不遮五官。
        const veil = ctx.createRadialGradient(vx, vy, r * 0.12, vx, vy, r * 1.65);
        veil.addColorStop(0, "rgba(16,86,112,0.42)");
        veil.addColorStop(0.55, "rgba(22,106,132,0.22)");
        veil.addColorStop(1, "rgba(22,106,132,0)");
        ctx.globalAlpha = alpha;
        ctx.fillStyle = veil;
        ctx.beginPath();
        ctx.arc(vx, vy, r * 1.65, 0, Math.PI * 2);
        ctx.fill();
        // 2) 两条渐细的旋涡水臂：填充路径而不是 stroke 线圈，越往外越淡。
        for (let k = 0; k < 2; k += 1) {
          const a0 = spin + k * Math.PI;
          const outer = [];
          const inner = [];
          for (let i = 0; i <= 18; i += 1) {
            const q = i / 18;
            const a = a0 + q * Math.PI * 1.35;
            const rr = r * (0.34 + q * 1.05);
            const px = vx + Math.cos(a) * rr;
            const py = vy + Math.sin(a) * rr * 0.72;
            const nx = -Math.sin(a);
            const ny = Math.cos(a) * 0.72;
            const half = r * (0.14 * (1 - q) + 0.012);
            outer.push({ x: px + nx * half, y: py + ny * half });
            inner.push({ x: px - nx * half, y: py - ny * half });
          }
          const armGrad = ctx.createLinearGradient(vx - r, vy - r, vx + r, vy + r);
          armGrad.addColorStop(0, "rgba(126,224,240,0.46)");
          armGrad.addColorStop(1, "rgba(30,96,124,0.05)");
          ctx.globalAlpha = alpha * (0.7 + 0.3 * Math.sin(t * 1.6 + k));
          ctx.fillStyle = armGrad;
          ctx.beginPath();
          outer.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
          for (let i = inner.length - 1; i >= 0; i -= 1) ctx.lineTo(inner[i].x, inner[i].y);
          ctx.closePath();
          ctx.fill();
        }
        // 3) 潮纹符点：沿旋涡公转，冷青与暖金交替，明显但不堆在脸上。
        for (let i = 0; i < 9; i += 1) {
          const a = spin * 1.45 + i * (Math.PI * 2 / 9);
          const rr = r * (0.48 + 0.42 * Math.sin(t * 0.9 + i));
          const px = vx + Math.cos(a) * rr * 1.12;
          const py = vy + Math.sin(a) * rr * 0.78;
          ctx.globalAlpha = alpha * (0.45 + 0.55 * (0.5 + 0.5 * Math.sin(t * 2.4 + i)));
          star(px, py, 3.4 + (i % 3) * 1.3,
            i % 3 ? "rgba(182,246,255,0.95)" : "rgba(255,226,150,0.95)", a);
        }
        // 4) 上涌飞沫：小而密的发光水滴，带淡晕，让水面像真的在被搅动。
        for (let i = 0; i < 10; i += 1) {
          const p = (t * 0.42 + i / 10) % 1;
          const px = vx + Math.sin(t * 1.8 + i * 2.3) * r * (0.24 + p * 0.4);
          const py = vy + r * 0.5 - p * r * 1.55;
          const pr = 1.8 + (1 - p) * 2.8;
          const glow = ctx.createRadialGradient(px, py, 0, px, py, pr * 3.2);
          glow.addColorStop(0, "rgba(214,250,255,0.95)");
          glow.addColorStop(1, "rgba(214,250,255,0)");
          ctx.globalAlpha = alpha * (1 - p) * 0.85;
          ctx.fillStyle = glow;
          ctx.beginPath();
          ctx.arc(px, py, pr * 3.2, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.globalAlpha = alpha;
        break;
      }
      case "oarfish": {
        // 皇带鱼：身体细长如银白绸带，但旧版拿三条实心填充绸带去「呼应」，
        // 在手机尺寸下就是三块硬边色带，看着很假。改成它游过时在身侧推开的水纹：
        // 低透明青白、逐段渐隐、线宽沿流向收窄，像被身体带动的水，而不是贴上去的塑料带。
        const tailX = x - dir * r * 0.36;
        for (let k = 0; k < 9; k += 1) {
          // 黄金比错开各层，避免等间距排成「琴弦」；长度也参差。
          const lane = ((k * 0.618) % 1) * 2 - 1;
          const drift = t * 1.05 + k * 1.37;
          const y0 = y + lane * r * 0.2;
          const reach = r * (0.75 + ((k * 0.43) % 1) * 0.8 + 0.15 * Math.sin(drift));
          const seg = 14;
          for (let i = 0; i < seg; i += 1) {
            const u0 = i / seg;
            const u1 = (i + 1) / seg;
            const fade = (1 - u0) * (1 - u0);
            if (fade < 0.02) continue;
            const px = (u) => tailX - dir * u * reach;
            const py = (u) => y0 + Math.sin(u * 6.2 - drift) * r * 0.05 * (0.4 + u)
              + u * lane * r * 0.1;
            ctx.globalAlpha = alpha * fade * 0.28;
            ctx.strokeStyle = k % 3 === 0 ? "rgba(206,240,250,0.9)" : "rgba(158,216,238,0.7)";
            ctx.lineWidth = Math.max(0.6, r * 0.016 * (1 - u0 * 0.8));
            ctx.lineCap = "round";
            ctx.beginPath();
            ctx.moveTo(px(u0), py(u0));
            ctx.lineTo(px(u1), py(u1));
            ctx.stroke();
          }
        }
        // 粼光：几粒冷白光点贴着水纹缓缓掠过，柔光克制，不盖住鱼身。
        for (let i = 0; i < 7; i += 1) {
          const p = (t * 0.2 + i / 7) % 1;
          const px = tailX - dir * p * r * 1.35;
          const py = y + Math.sin(p * 6.2 + t * 1.05 + i) * r * 0.12;
          ctx.globalAlpha = alpha * (1 - p) * 0.7;
          glowOrb(px, py, (1.8 + intensity * 0.9) * 1.7,
            "rgba(238,253,255,0.9)", "rgba(168,228,246,0.45)", "rgba(130,206,232,0)");
        }
        ctx.globalAlpha = alpha;
        break;
      }
      case "abyssdemon": {
        // 冥海守望者：额前独眼——发光竖瞳 + 向外窥视的冷光柱 + 身侧漂浮的触须状暗影，
        // 不再用同心椭圆涟漪那种「套圈」做法。
        const ex = x + dir * r * 0.08;
        const ey = y - r * 0.1;
        const pulse = 0.5 + 0.5 * Math.sin(t * 2.2);
        // 1) 独眼辉光：琥珀→紫的脉动光球，随心跳明灭。
        ctx.globalAlpha = alpha * (0.3 + pulse * 0.42);
        glowOrb(ex, ey, r * 0.62,
          "rgba(255,224,140,0.85)", "rgba(198,120,180,0.4)", "rgba(120,60,180,0)");
        // 2) 窥视光柱：从独眼向前打出的一束锥形冷光，填充渐隐。
        const beam = ctx.createLinearGradient(ex, ey, ex + dir * r * 1.5, ey);
        beam.addColorStop(0, "rgba(255,232,170,0.5)");
        beam.addColorStop(1, "rgba(180,120,220,0)");
        ctx.globalAlpha = alpha * (0.35 + pulse * 0.3);
        ctx.fillStyle = beam;
        ctx.beginPath();
        ctx.moveTo(ex, ey - r * 0.06);
        ctx.lineTo(ex + dir * r * 1.5, ey - r * 0.32);
        ctx.lineTo(ex + dir * r * 1.5, ey + r * 0.32);
        ctx.closePath();
        ctx.fill();
        // 3) 贴图本身已经有黄色独眼，这里只补一枚小小的暖色高光点。
        // 旧版在眼睛中央叠了一个 r*0.19 高的纯黑竖椭圆，看起来像又长了一只黑眼。
        ctx.globalAlpha = alpha * (0.45 + pulse * 0.35);
        glowOrb(ex - dir * r * 0.03, ey - r * 0.05, r * 0.09,
          "rgba(255,252,226,0.9)", "rgba(255,214,138,0.4)", "rgba(255,196,108,0)");
        // 4) 身侧触须状暗影：改成一串渐隐的柔光雾团。旧版用 ribbon 填充暗带，
        //    路径弯折时法线翻转，缩到手机尺寸就变成几条楔形硬边色块（像撕碎的纸片）。
        //    改用径向渐变雾点沿曲线排布，远端变大变淡，既是"暗影触须"又不会有硬边。
        for (let i = 0; i < 5; i += 1) {
          const lane = i - 2;
          for (let j = 0; j < 6; j += 1) {
            const u = j / 5;
            const sx = x - dir * (r * 0.18 + u * r * 1.0) + lane * r * 0.11;
            const sy = y + r * 0.32 + Math.sin(u * 3.2 + t * 1.1 + i * 1.3) * r * 0.18 * u
              + u * r * 0.32 + lane * r * 0.05;
            const sr = r * (0.07 + u * 0.13);
            const fog = ctx.createRadialGradient(sx, sy, 0, sx, sy, sr);
            fog.addColorStop(0, "rgba(112,62,158,0.34)");
            fog.addColorStop(0.5, "rgba(88,44,132,0.16)");
            fog.addColorStop(1, "rgba(64,28,104,0)");
            ctx.globalAlpha = alpha * (1 - u * 0.7) * (0.5 + 0.16 * Math.sin(t * 1.4 + i + j));
            ctx.fillStyle = fog;
            ctx.beginPath();
            ctx.arc(sx, sy, sr, 0, Math.PI * 2);
            ctx.fill();
          }
        }
        ctx.globalAlpha = alpha;
        break;
      }
      case "dragonstar": {
        // 星辉海龙：绕身盘旋的紫金星轨（填充式星轨带，不再是三圈椭圆线）
        // + 银河尾迹 + 额前大星芒，和烛阴冥龙的橙焰、星河龙鲸的冰蓝银河一眼可分。
        const sx = x - dir * r * 0.12;
        // 1) 两条螺旋星轨带：沿盘旋路径铺开的紫金渐变带，随呼吸明灭。
        for (let k = 0; k < 2; k += 1) {
          const orbit = ctx.createLinearGradient(sx - r * 1.1, y, sx + r * 1.1, y);
          orbit.addColorStop(0, "rgba(206,168,255,0)");
          orbit.addColorStop(0.5, k % 2 ? "rgba(255,232,162,0.5)" : "rgba(206,168,255,0.5)");
          orbit.addColorStop(1, "rgba(206,168,255,0)");
          const pts = [];
          for (let i = 0; i <= 22; i += 1) {
            const u = i / 22;
            const a = t * 0.42 + k * Math.PI + u * Math.PI * 1.8;
            const rr = r * (0.52 + u * 0.52);
            pts.push({
              x: sx + Math.cos(a) * rr,
              y: y + Math.sin(a) * rr * 0.5 + Math.sin(u * Math.PI) * r * 0.1,
              w: r * (0.055 * (1 - u) + 0.006),
            });
          }
          ctx.globalAlpha = alpha * (0.5 + 0.2 * Math.sin(t * 1.3 + k));
          ribbon(pts, orbit);
        }
        // 2) 银河尾迹：紫金星屑沿身后流动，交替冷暖。
        for (let i = 0; i < 12; i += 1) {
          const p = (t * 0.16 + i / 12) % 1;
          const px = x - dir * (r * 0.2 + p * width * 0.9);
          const py = y + Math.sin(i * 1.8 + p * 6) * r * 0.4;
          ctx.globalAlpha = alpha * (1 - p) * 0.95;
          glowOrb(px, py, (2 + p * 3.5 + intensity) * 1.7,
            i % 3 ? "rgba(255,240,180,0.95)" : "rgba(220,190,255,0.95)",
            i % 3 ? "rgba(255,206,120,0.5)" : "rgba(180,140,255,0.5)",
            i % 3 ? "rgba(255,190,90,0)" : "rgba(150,110,240,0)");
          if (i % 2 === 0) star(px, py, 2 + p * 3 + intensity, i % 3 ? "#ffeaa5" : "#c7a8ff", t * 0.5 + i);
        }
        // 3) 额前星芒：核心 + 十字光晕，明灭呼吸。
        const hx = x + dir * r * 0.46;
        const hy = y - r * 0.46;
        ctx.globalAlpha = alpha * (0.7 + 0.3 * Math.sin(t * 2.6));
        glowOrb(hx, hy, (6 + intensity * 3) * 2.2,
          "rgba(255,250,220,0.95)", "rgba(255,224,150,0.5)", "rgba(255,200,110,0)");
        star(hx, hy, 5 + intensity * 3.4, "#ffe9a8", t * 0.8);
        // 4) 星轨护阵：绕身公转的紫金星点 + 上浮星尘 + 护体星芒，
        //    让星辉海龙真正像被整片星空簇拥，而不是几条静态星带。
        energyOrbit(x, y, r * 1.26, r * 0.54, -0.3, 19, t * 0.4,
          "rgba(196,150,255,0.45)", "rgba(255,240,192,0.96)");
        energyMotes(x, y - r * 0.14, r * 0.98, r * 2.45, 14, 0.29,
          "rgba(198,158,255,0.42)", "rgba(255,246,214,0.95)");
        guardHalos(x, y, 7, r * 1.44, 0.36, "#e6c8ff");
        break;
      }
      case "dragongreen": {
        // 碧海青龙：御风而行。旧版用 ribbon 画两条填充"碧带"，但路径弯折时
        // 法线翻转，缩到手机尺寸就成了生硬的折角色块，像贴上去的纸片。
        // 改成点阵风迹 + 沿风翻飞的叶片：光点近大远小、缓缓后飘，读起来是风而不是色带。
        // 1) 御风点阵：沿龙身后方流动，近端淡入、远端淡出，不会在近处凭空冒出。
        for (let i = 0; i < 24; i += 1) {
          const u = ((i / 24) + t * 0.2) % 1;
          const wx = x - dir * r * (0.3 + u * 1.5);
          const wy = y + Math.sin(u * 3.2 + t * 1.4) * r * 0.17 - r * 0.05;
          const fade = Math.min(1, u * 10) * (1 - u);
          const size = (2.1 + intensity * 1.2) * (1 - u * 0.6) * Math.max(0.72, r / 46);
          ctx.globalAlpha = alpha * fade * 0.72;
          glowOrb(wx, wy, size * 2.3,
            "rgba(230,255,240,0.95)", "rgba(142,240,188,0.46)", "rgba(98,222,170,0)");
        }
        // 2) 新生叶片：沿同一条风迹翻飞，近大远小、顺风向旋转，不再散落成贴纸。
        for (let i = 0; i < 5; i += 1) {
          const p = (t * 0.22 + i / 5) % 1;
          const lx = x - dir * r * (0.32 + p * 1.28);
          const ly = y + Math.sin(p * 3.2 + t * 1.4) * r * 0.17 - r * 0.08
            + Math.sin(i * 2.3) * r * 0.13;
          const ls = (7 + intensity * 2.2) * (1 - p * 0.48) * Math.max(0.76, r / 48);
          const rot = -dir * (0.45 + p * 0.7) + Math.sin(t * 1.1 + i) * 0.3;
          const fade = Math.min(1, p * 9) * (1 - p);
          ctx.save();
          ctx.translate(lx, ly);
          ctx.rotate(rot);
          ctx.globalAlpha = alpha * fade * 0.92;
          const leaf = ctx.createLinearGradient(0, -ls, 0, ls);
          leaf.addColorStop(0, "rgba(244,255,232,0.96)");
          leaf.addColorStop(1, "rgba(120,230,172,0.68)");
          ctx.fillStyle = leaf;
          ctx.beginPath();
          ctx.moveTo(0, -ls);
          ctx.quadraticCurveTo(ls * 0.6, 0, 0, ls);
          ctx.quadraticCurveTo(-ls * 0.6, 0, 0, -ls);
          ctx.fill();
          // 中脉：让叶片有结构，不是一块纯色纸片。
          ctx.strokeStyle = "rgba(248,255,240,0.78)";
          ctx.lineWidth = 0.9;
          ctx.beginPath();
          ctx.moveTo(0, -ls * 0.7);
          ctx.lineTo(0, ls * 0.68);
          ctx.stroke();
          ctx.restore();
          // 3) 叶尖露珠：贴在叶尖的小光点，随叶片一起明灭。
          ctx.globalAlpha = alpha * fade * 0.85;
          glowOrb(lx - Math.sin(rot) * ls * 0.92, ly + Math.cos(rot) * ls * 0.92,
            ls * 0.34, "rgba(250,255,248,0.96)", "rgba(170,246,212,0.5)", "rgba(120,230,180,0)");
        }
        // 4) 御风云涡：绕身公转的碧色能量点阵 + 上浮灵尘 + 护体星芒，
        //    让青龙从"几片叶子"升级成真正的祥瑞神兽、第一眼就有威压感。
        //    全部是离散光点，不是色带也不是闭合圈，缩小后依然通透。
        energyOrbit(x, y, r * 1.24, r * 0.52, -0.28, 18, t * 0.42,
          "rgba(120,238,178,0.42)", "rgba(232,255,242,0.95)");
        energyMotes(x, y - r * 0.2, r * 0.95, r * 2.5, 14, 0.3,
          "rgba(128,236,182,0.45)", "rgba(240,255,246,0.95)");
        guardHalos(x, y, 6, r * 1.42, 0.34, "#c8ffe0");
        ctx.globalAlpha = alpha;
        break;
      }
      // ── 本轮新增的传说/神话：每款一套专属原语，彼此不复用、不再套统一光圈 ──
      case "sunfins": {
        // 金帆鱼：背帆抖落的碎金光斑，随波浪从背鳍向右前方飘散，像阳光碎在海面。
        for (let i = 0; i < 9; i += 1) {
          const p = (t * 0.32 + i / 9) % 1;
          const gx = x + dir * (r * 0.1 + p * r * 1.3) + Math.sin(t * 1.7 + i) * r * 0.12;
          const gy = y - r * 0.42 - p * r * 0.5 + Math.cos(t * 2 + i * 1.3) * r * 0.1;
          ctx.globalAlpha = alpha * (1 - p) * 0.92;
          star(gx, gy, (3 + intensity * 2.2) * (1 - p * 0.5), "#ffe8a0", t + i);
        }
        // 帆顶一道流动的金光带
        const sg = ctx.createLinearGradient(x - dir * r * 0.3, y - r * 0.7, x + dir * r * 0.9, y - r * 0.7);
        sg.addColorStop(0, "rgba(255,232,150,0)");
        sg.addColorStop(0.5, "rgba(255,226,140,0.75)");
        sg.addColorStop(1, "rgba(255,244,200,0)");
        ribbon(Array.from({ length: 13 }, (_, i) => {
          const u = i / 12;
          return { x: x - dir * r * 0.3 + dir * u * r * 1.2,
            y: y - r * 0.68 + Math.sin(u * 5 + t * 1.5) * r * 0.07, w: r * 0.035 };
        }), sg);
        ctx.globalAlpha = alpha;
        break;
      }
      case "coralkirin": {
        // 珊瑚麒麟：角上抽出的珊瑚新枝——贴着头部向上生长的珊瑚状分叉点阵，
        // 与珊瑚仙灵的环绕花完全不同（那款是环绕，这款是向上抽枝）。
        for (let i = 0; i < 2; i += 1) {
          const bx = x + dir * r * (0.34 + i * 0.2);
          const by = y - r * 0.5;
          for (let j = 0; j < 5; j += 1) {
            const grow = 0.35 + 0.65 * (0.5 + 0.5 * Math.sin(t * 1.3 + i * 2 + j));
            const cy = by - grow * r * (0.5 + j * 0.16);
            const cx = bx + Math.sin(j * 1.7 + i) * r * 0.16;
            ctx.globalAlpha = alpha * grow * 0.9;
            glowOrb(cx, cy, (4 + intensity * 2) * (1 - j * 0.1),
              "rgba(255,246,250,0.95)", "rgba(255,178,214,0.6)", "rgba(255,140,190,0)");
            glowOrb(cx + Math.cos(j * 2.1) * r * 0.13, cy - r * 0.12, 3.2,
              "rgba(255,250,252,0.9)", "rgba(255,196,224,0.5)", "rgba(255,150,200,0)");
          }
        }
        ctx.globalAlpha = alpha;
        break;
      }
      case "tridentwhale": {
        // 海皇戟鲸：肩侧三叉戟纹随呼吸亮起，额冠珍珠点出星芒，
        // 鲸身前方推开真正的海流——一层半透明、末端渐隐的水流线，不是彩色飘带。
        const pulse = 0.5 + 0.5 * Math.sin(t * 1.8);
        const finX = x - dir * r * 0.1;
        const finY = y + r * 0.42;
        glowOrb(finX, finY, r * (0.3 + pulse * 0.05),
          `rgba(255,232,158,${0.32 + pulse * 0.16})`,
          "rgba(255,200,105,0.14)", "rgba(255,190,90,0)");
        star(x + dir * r * 0.66, y - r * 0.32, r * (0.045 + pulse * 0.012),
          "rgba(255,246,214,0.9)");
        // 海流：贴着鲸身从后往前铺开的细水流线。低透明青白、逐段渐隐、
        // 正弦起伏模拟水压，线宽沿流向收窄到消失——像鲸游过推开的水，而非实心彩带。
        const muzzleX = x + dir * r * 0.85;        // 吻部前方起点
        for (let k = 0; k < 9; k += 1) {
          // 黄金比错开各层的位置，避免等间距排成"琴弦"；长度也参差。
          const lane = ((k * 0.618) % 1) * 2 - 1;
          const drift = t * 0.9 + k * 1.31;        // 各层错相流动
          const y0 = y + lane * r * 0.58;
          const reach = r * (0.7 + ((k * 0.37) % 1) * 0.85 + 0.18 * Math.sin(drift));
          // 一段一段描，越往流向前方越淡、越细
          const seg = 14;
          for (let i = 0; i < seg; i += 1) {
            const u0 = i / seg;
            const u1 = (i + 1) / seg;
            const fade = (1 - u0) * (1 - u0);
            if (fade < 0.02) continue;
            const px = (u) => muzzleX + dir * u * reach;
            const py = (u) => y0 + Math.sin(u * 6.5 - drift) * r * 0.055 * (0.4 + u)
              + u * lane * r * 0.12;
            ctx.globalAlpha = alpha * fade * 0.3;
            ctx.strokeStyle = k % 3 === 0 ? "rgba(196,236,250,0.9)" : "rgba(150,214,240,0.75)";
            ctx.lineWidth = Math.max(0.6, r * 0.018 * (1 - u0 * 0.8));
            ctx.lineCap = "round";
            ctx.beginPath();
            ctx.moveTo(px(u0), py(u0));
            ctx.lineTo(px(u1), py(u1));
            ctx.stroke();
          }
        }
        // 鲸身下缘几颗被海流卷起的气泡
        for (let k = 0; k < 5; k += 1) {
          const p = (t * 0.16 + k / 5) % 1;
          const bx = finX - dir * r * (0.06 + Math.sin(k * 2.3) * 0.16);
          const by = finY - p * r * 1.05;
          ctx.globalAlpha = alpha * (1 - p) * 0.5;
          glowOrb(bx, by, r * (0.02 + p * 0.012),
            "rgba(224,246,255,0.85)", "rgba(168,220,244,0.35)", "rgba(150,210,240,0)");
        }
        ctx.globalAlpha = alpha;
        break;
      }
      case "duskserpent": {
        // 幽蓝海鲲：鲲化为鹏。旧版只有 7 片 ~10px 的小光羽，在 62~132px 的展示尺寸下
        // 几乎看不出来，等于没特效。这里加强为三层：盘旋的冷蓝能量轨 + 上浮灵尘 +
        // 更大更多、带加法辉光的舒展光羽，读作背后有羽翼在缓缓张开。
        // 1) 绕身能量轨：冷蓝→冰白的光点沿倾斜椭圆公转，近大远小。
        energyOrbit(x, y - r * 0.05, r * 1.05, r * 0.5, -0.28, 14, t * 0.7,
          "rgba(150,206,255,0.9)", "rgba(232,246,255,1)");
        // 2) 上浮灵尘：从背脊升起、明灭的冰蓝微粒。
        energyMotes(x - dir * r * 0.2, y - r * 0.2, r * 0.9, r * 1.3, 12, 0.42,
          "rgba(170,220,255,0.85)", "rgba(240,250,255,1)");
        // 3) 羽状光羽：数量与尺寸都加大，带 screen 辉光，逐片从翼根向斜上方舒展。
        ctx.save();
        ctx.globalCompositeOperation = "screen";
        for (let i = 0; i < 11; i += 1) {
          const p = (t * 0.3 + i / 11) % 1;
          const fx = x - dir * r * (0.34 + p * 1.25);
          const fy = y - r * (0.42 + p * 0.82);
          const fs = (16 + intensity * 6) * (1 - p * 0.42) * (0.9 + Math.sin(t * 2 + i) * 0.12);
          ctx.save();
          ctx.translate(fx, fy);
          ctx.rotate(-dir * 0.52 + Math.sin(t * 1.4 + i) * 0.22);
          ctx.globalAlpha = alpha * (1 - p) * 0.92;
          const fg = ctx.createLinearGradient(0, -fs, 0, fs);
          fg.addColorStop(0, "rgba(238,248,255,0.98)");
          fg.addColorStop(0.55, "rgba(150,198,255,0.7)");
          fg.addColorStop(1, "rgba(96,150,238,0)");
          ctx.fillStyle = fg;
          ctx.beginPath();
          ctx.moveTo(0, -fs);
          ctx.quadraticCurveTo(fs * 0.52, 0, 0, fs);
          ctx.quadraticCurveTo(-fs * 0.24, 0, 0, -fs);
          ctx.fill();
          ctx.restore();
        }
        ctx.restore();
        ctx.globalAlpha = alpha;
        break;
      }
      case "midnightwhale": {
        // 冥夜龙鲸：贴图额头自带一张【静态火焰贴纸】——单靠几点小火星根本盖不住，
        // 玩家看到的就是"死画"。这里在贴纸原位画一团真正跳动的立体烛焰：
        // 三层火舌轮廓随相位各自抖动、 elongation 呼吸，再用加法混合点亮，
        // 让静态贴纸被动态焰完全吞没；外侧仍有升腾火烬与烛芯体积光。
        // 锚点必须对准贴图里那张静态火焰贴纸的中心（贴图上 u≈0.72, v≈0.28），
        // 否则动态焰飘在贴纸上方、静态火还在额头，看起来像多了两团火。
        // 贴纸中心相对生物中心：Δx≈0.22*width≈0.4r，Δy≈-0.22*height≈-0.4r。
        const fx = x + dir * r * 0.40;
        const fy = y - r * 0.42;
        const flick = 1 + Math.sin(t * 11) * 0.10 + Math.sin(t * 6.3 + 1.2) * 0.06;
        // 焰形：一条底部宽、顶端收尖、左右抖动的火舌（贝塞尔闭合填充）。
        const flame = (ox, oy, h, w, sway, inner, mid, outer) => {
          const g = ctx.createRadialGradient(ox, oy - h * 0.25, 0, ox, oy - h * 0.25, h * 0.9);
          g.addColorStop(0, inner);
          g.addColorStop(0.5, mid);
          g.addColorStop(1, outer);
          ctx.fillStyle = g;
          ctx.beginPath();
          ctx.moveTo(ox - w * 0.5, oy);
          ctx.bezierCurveTo(ox - w * 0.62, oy - h * 0.38,
            ox + sway - w * 0.30, oy - h * 0.62, ox + sway, oy - h);
          ctx.bezierCurveTo(ox + sway + w * 0.30, oy - h * 0.62,
            ox + w * 0.62, oy - h * 0.38, ox + w * 0.5, oy);
          ctx.closePath();
          ctx.fill();
        };
        ctx.save();
        ctx.globalCompositeOperation = "screen";
        const fh = (r * 0.52 + intensity * 6) * flick;
        const fw = r * 0.34;
        const sway = Math.sin(t * 8.5) * fw * 0.22;
        ctx.globalAlpha = alpha * 0.9;
        flame(fx, fy, fh, fw, sway,
          "rgba(255,246,200,0.95)", "rgba(255,150,60,0.55)", "rgba(255,90,30,0)");
        // 内层高亮火舌：更短更亮，相位错开，制造火在舔动的层次。
        ctx.globalAlpha = alpha;
        flame(fx - fw * 0.06, fy - fh * 0.06, fh * 0.66, fw * 0.56,
          Math.sin(t * 10.2 + 1) * fw * 0.14,
          "rgba(255,255,236,1)", "rgba(255,206,110,0.75)", "rgba(255,150,50,0)");
        ctx.restore();
        // 烛芯体积光：压在焰根，让焰与额头衔接自然、不悬空。
        ctx.globalAlpha = alpha;
        glowOrb(fx, fy - fh * 0.12, (r * 0.34 + intensity * 6) * flick,
          "rgba(255,252,230,0.92)", "rgba(255,190,90,0.5)", "rgba(255,120,50,0)");
        // 升腾火烬：从焰尖飘出，越飘越淡越小。
        for (let i = 0; i < 9; i += 1) {
          const p = (t * 0.52 + i / 9) % 1;
          const hx = fx + Math.sin(t * 2.4 + i * 1.9) * r * 0.2 + sway * p;
          const hy = fy - fh * (0.7 + p * 1.15);
          ctx.globalAlpha = alpha * (1 - p) * 0.85;
          glowOrb(hx, hy, (4 + intensity * 2.4) * (1 - p * 0.6),
            "rgba(255,250,214,0.98)", "rgba(255,170,70,0.6)", "rgba(255,110,40,0)");
        }
        ctx.globalAlpha = alpha;
        break;
      }
      case "echowhale": {
        // 回声巨鲸：声纹改用【发光点阵】而非 arcBand 弧带。旧版三条规则同心弧
        // 在浅色背景上读成"假声呐光圈"；同类声波特效（人鱼/鲸歌）早已改点阵。
        // 点从头部向前一圈圈扩散，随距离变大变淡、冷暖交替，像鲸歌在深渊回荡。
        const ex = x + dir * r * 0.55;
        const ey = y;
        for (let ring = 0; ring < 3; ring += 1) {
          const p = (t * 0.3 + ring / 3) % 1;
          const rad = r * (0.4 + p * 1.25);
          const count = 7 + ring;
          for (let k = 0; k < count; k += 1) {
            const a = -Math.PI * 0.42 + (k / (count - 1)) * Math.PI * 0.84;
            const px = ex + Math.cos(a) * rad * dir;
            const py = ey + Math.sin(a) * rad * 0.86;
            const pr = (1.4 + p * 1.8) * Math.max(0.7, r / 50);
            ctx.globalAlpha = alpha * (1 - p) * 0.9;
            glowOrb(px, py, pr * 1.8,
              ring % 2 ? "rgba(214,255,244,0.96)" : "rgba(158,224,255,0.96)",
              ring % 2 ? "rgba(140,240,206,0.5)" : "rgba(120,196,250,0.5)",
              ring % 2 ? "rgba(96,220,180,0)" : "rgba(96,166,246,0)");
          }
        }
        ctx.globalAlpha = alpha;
        break;
      }
      case "starchart": {
        // 星图鱼：鳞片星座被点亮——沿身体排布的星点依次明灭，并由细星线连成星座，
        // 额头那颗主星更亮，表达「海图」而非普通发光。
        for (let i = 0; i < 6; i += 1) {
          const sx = x - dir * r * (0.6 - i * 0.22);
          const sy = y + Math.sin(i * 1.8 + t * 0.5) * r * 0.16;
          const blink = 0.45 + 0.55 * (0.5 + 0.5 * Math.sin(t * 2 + i * 1.4));
          ctx.globalAlpha = alpha * blink;
          star(sx, sy, (3 + intensity * 2) * blink, "#fff0b8", t * 0.5 + i);
          if (i > 0) {
            const px = x - dir * r * (0.6 - (i - 1) * 0.22);
            const py = y + Math.sin((i - 1) * 1.8 + t * 0.5) * r * 0.16;
            ctx.globalAlpha = alpha * 0.35;
            ctx.strokeStyle = "rgba(255,236,170,0.6)";
            ctx.lineWidth = 1;
            ctx.beginPath();
            ctx.moveTo(px, py);
            ctx.lineTo(sx, sy);
            ctx.stroke();
          }
        }
        glowOrb(x + dir * r * 0.6, y - r * 0.3, (9 + intensity * 4),
          "rgba(255,252,220,0.95)", "rgba(255,222,130,0.55)", "rgba(255,190,90,0)");
        ctx.globalAlpha = alpha;
        break;
      }
      default: {
        for (let i = 0; i < 4; i += 1) {
          const a = t * 0.7 + i * Math.PI / 2;
          ctx.globalAlpha = alpha * 0.75;
          star(x + Math.cos(a) * r * 0.8, y + Math.sin(a) * r * 0.6,
            3 + intensity * 2, "rgba(255,240,190,0.9)", a);
        }
      }
    }
    ctx.restore();
  }

  /** 前景 NPC：使用细腻的背影贴图站在玻璃前，和首页人物画质一致。 */
  drawFarmKeeper(x, baseY, highlightName = "") {
    const ctx = this.ctx;
    const art = this.images.aquarium_keeper;
    const bob = Math.sin(this.time * 1.6) * 1.2;
    if (art) {
      const h = 128;
      const w = h * (art.width / art.height);
      ctx.save();
      ctx.shadowColor = "rgba(2, 24, 44, 0.32)";
      ctx.shadowBlur = 10;
      ctx.shadowOffsetY = 4;
      ctx.drawImage(art, x - w / 2, baseY - h + 8 + bob, w, h);
      ctx.restore();
    }
    if (highlightName) {
      const bx = clamp(x - 118, 12, W - 120);
      const by = baseY - 166 + bob;
      this.drawGlassPanel(bx, by, 108, 28, 14, 0.94);
      this.text(`快看，是${highlightName}！`, bx + 54, by + 14, 11, "#7a4ab8", "center", 100);
    }
  }

  /** 金币商店：装备 / 道具 / 皮肤 / 鱼缸 / 任务。 */
  drawShop() {
    const ctx = this.ctx;
    const top = this.safeTop();
    this.drawWarmBackdrop();
    this.drawBubbles();
    this.drawDexTitle(W / 2, top + 24, "金币商店");
    this.drawBackButton(12, top + 6);
    this.drawCoinPill(W - 114, top + 8, 104, 30, this.save.coins);

    // 只保留三个真正需要浏览的页签；概率是查询信息，改成顶部图标点击冒泡，
    // 不再单独占一个页面，也让每条分段控件更宽、更好点。
    const tabs = [
      { id: "gear", name: "鱼具" },
      { id: "item", name: "鱼饵" },
      { id: "skin", name: "外观" },
    ];
    // 三个页签共用一条分段控件轨道：只让当前项浮起，去掉四块各自发亮的胶囊。
    const tabY = top + 52;
    const tabH = 38;
    const pad = 14;
    const railW = W - pad * 2;
    ctx.save();
    ctx.fillStyle = "rgba(255,248,234,0.42)";
    roundRect(ctx, pad, tabY, railW, tabH, 19);
    ctx.fill();
    ctx.restore();
    const tw = railW / tabs.length;
    tabs.forEach((tab, i) => {
      const x = pad + i * tw;
      const active = tab.id === this.shopTab;
      if (active) {
        ctx.save();
        ctx.shadowColor = "rgba(120,70,20,0.18)";
        ctx.shadowBlur = 6;
        ctx.shadowOffsetY = 1;
        ctx.fillStyle = "rgba(255,255,255,0.97)";
        roundRect(ctx, x + 3, tabY + 3, tw - 6, tabH - 6, 16);
        ctx.fill();
        ctx.restore();
        ctx.fillStyle = "#eda23c";
        roundRect(ctx, x + tw / 2 - 9, tabY + tabH - 6, 18, 2.5, 1.25);
        ctx.fill();
      }
      this.text(tab.name, x + tw / 2, tabY + tabH / 2 - 2, 13,
        active ? INK : "#8a5230", "center", tw - 8);
      this.hit(`shop-tab-${tab.id}`, x, tabY, tw, tabH);
    });

    const viewY = tabY + tabH + 12;
    const viewH = Math.max(40, this.H - viewY - 12);
    // 每页的说明行固定在内容面板上方：左侧是玩法提示，右侧放概率 Logo。
    // 概率是查询信息，不占标题栏也不占页签；三个页面都保留同一个入口。
    const hints = {
      gear: "升级加数值；换配色请到「外观」页",
      item: "钩饵越贵钓率越高、高级鱼越多；诱鱼剂局内撒",
      skin: "纯外观，不影响数值",
    };
    const logoW = 72;
    const logoX = W - 14 - logoW;
    this.text(hints[this.shopTab] || "", 16, viewY + 12, 11, "#fff4e2", "left", W - 28 - logoW - 8);
    this.shopOddsLogo(logoX, viewY, logoW, 24, this.shopOddsOpen);
    if (this.shopTab === "gear") this.drawShopGear(viewY, viewH);
    else if (this.shopTab === "item") this.drawShopItems(viewY, viewH);
    else this.drawShopSkins(viewY, viewH);
    if (this.shopMax > 0) {
      const ctx = this.ctx;
      ctx.fillStyle = "rgba(6, 42, 72, 0.62)";
      roundRect(ctx, W / 2 - 58, this.H - 26, 116, 20, 10);
      ctx.fill();
      this.text("↑ 上滑查看更多", W / 2, this.H - 16, 11, "#eaf8ff", "center");
    }
    if (this.shopOddsOpen) this.drawOddsBubble(viewY + 28, logoX + logoW / 2);
  }

  /**
   * 概率入口 Logo：说明行右侧的一枚浅玻璃标签 + 细线刻度图，
   * 不再用高饱和蓝色圆章抢视觉；展开时只加深描边和字色。
   */
  shopOddsLogo(x, y, w, h, open) {
    const ctx = this.ctx;
    ctx.save();
    ctx.shadowColor = "rgba(120,70,20,0.12)";
    ctx.shadowBlur = 4;
    ctx.shadowOffsetY = 1;
    ctx.fillStyle = open ? "rgba(255,246,224,0.96)" : "rgba(255,252,244,0.88)";
    roundRect(ctx, x, y, w, h, 8);
    ctx.fill();
    ctx.restore();
    ctx.strokeStyle = open ? "rgba(183,116,24,0.72)" : "rgba(164,128,76,0.46)";
    ctx.lineWidth = 1;
    roundRect(ctx, x + 0.5, y + 0.5, w - 1, h - 1, 8);
    ctx.stroke();

    const ix = x + 10;
    const cy = y + h / 2;
    ctx.save();
    ctx.strokeStyle = open ? "#b27922" : "#9b7b54";
    ctx.lineWidth = 1.2;
    ctx.lineCap = "round";
    ctx.beginPath();
    ctx.moveTo(ix, cy + 4);
    ctx.lineTo(ix, cy - 1);
    ctx.moveTo(ix + 4, cy + 4);
    ctx.lineTo(ix + 4, cy - 4);
    ctx.moveTo(ix + 8, cy + 4);
    ctx.lineTo(ix + 8, cy - 2);
    ctx.stroke();
    ctx.translate(ix + 8, cy - 5);
    ctx.rotate(Math.PI / 4);
    ctx.fillStyle = open ? "#c9871f" : "#9db3c0";
    ctx.fillRect(-1.2, -1.2, 2.4, 2.4);
    ctx.restore();
    this.text("概率详情", ix + 16, cy, 9.5,
      open ? "#7a4a14" : "#8b6b45", "left", w - 20);
    this.hit("shop-odds-info", x, y, w, h);
  }

  shopViewport(viewY, viewH, contentH, paint) {
    this.shopMax = Math.max(0, contentH - viewH);
    this.shopScroll = clamp(this.shopScroll, 0, this.shopMax);
    const ctx = this.ctx;
    ctx.save();
    ctx.beginPath();
    ctx.rect(0, viewY, W, viewH);
    ctx.clip();
    paint(viewY - this.shopScroll);
    ctx.restore();
  }

  shopPanel(x, y, w, h, tint = "rgba(255,255,255,0.95)") {
    const ctx = this.ctx;
    ctx.save();
    ctx.shadowColor = "rgba(10, 60, 100, 0.18)";
    ctx.shadowBlur = 8;
    ctx.shadowOffsetY = 3;
    ctx.fillStyle = tint;
    roundRect(ctx, x, y, w, h, 14);
    ctx.fill();
    ctx.restore();
  }

  shopButton(id, label, x, y, w, h, enabled, green = false) {
    const ctx = this.ctx;
    const grad = ctx.createLinearGradient(0, y, 0, y + h);
    if (!enabled) {
      grad.addColorStop(0, "#c6d3dc");
      grad.addColorStop(1, "#9fb2bf");
    } else if (green) {
      grad.addColorStop(0, "#b7f09a");
      grad.addColorStop(0.55, "#6fd45f");
      grad.addColorStop(1, "#37a848");
    } else {
      grad.addColorStop(0, "#ffd775");
      grad.addColorStop(0.55, "#f9a733");
      grad.addColorStop(1, "#ee8624");
    }
    ctx.fillStyle = grad;
    roundRect(ctx, x, y, w, h, h / 2);
    ctx.fill();
    ctx.strokeStyle = "rgba(255,255,255,0.85)";
    ctx.lineWidth = 1.4;
    roundRect(ctx, x, y, w, h, h / 2);
    ctx.stroke();
    this.text(label, x + w / 2, y + h / 2, 13, enabled ? "#fffdf6" : "#f0f5f8", "center", w - 8);
    if (enabled) this.hit(id, x, y, w, h);
  }

  /**
   * 商店统一底板：整页只用一块柔白面板承载内容，组内靠留白与细分隔线划分。
   * 旧版每张商品各一张带投影的白卡，四页叠在一起显得像一堆贴纸。
   */
  shopSurface(x, y, w, h, tint = "rgba(255,255,255,0.93)") {
    const ctx = this.ctx;
    ctx.save();
    ctx.shadowColor = "rgba(18,58,86,0.10)";
    ctx.shadowBlur = 10;
    ctx.shadowOffsetY = 3;
    ctx.fillStyle = tint;
    roundRect(ctx, x, y, w, h, 16);
    ctx.fill();
    ctx.restore();
    ctx.strokeStyle = "rgba(255,255,255,0.72)";
    ctx.lineWidth = 1;
    roundRect(ctx, x + 0.5, y + 0.5, w - 1, h - 1, 16);
    ctx.stroke();
  }

  shopDivider(x, y, w) {
    this.ctx.fillStyle = "rgba(46,96,126,0.10)";
    this.ctx.fillRect(x, y, w, 1);
  }

  /**
   * 鱼饵图标底衬：五枚商品共用同一张圆角浅卡，和「鱼具」页徽章一套语言，
   * 消除过去「只有使用中那枚带绿圈」的突兀。使用中改用极淡薄荷色 + 描边做轻量反馈，
   * 主状态仍由右侧「使用中」文字承担。
   */
  shopItemPad(cx, cy, active = false, def = null) {
    const ctx = this.ctx;
    const s = 42;
    const x = cx - s / 2;
    const y = cy - s / 2;
    const fx = def ? baitFx(def.id) : null;
    ctx.save();
    ctx.shadowColor = fx ? `rgba(${fx.rgb},0.26)` : "rgba(18,72,108,0.13)";
    ctx.shadowBlur = fx ? 6 + fx.tier * 1.4 : 6;
    ctx.shadowOffsetY = 2;
    const bg = ctx.createLinearGradient(0, y, 0, y + s);
    bg.addColorStop(0, active ? "#f0fbf4" : "#fffdf6");
    bg.addColorStop(1, fx ? `rgba(${fx.rgb},${(0.10 + fx.tier * 0.035).toFixed(3)})`
      : active ? "#d9f2e4" : "#e8f4fa");
    ctx.fillStyle = bg;
    roundRect(ctx, x, y, s, s, 10);
    ctx.fill();
    ctx.restore();
    ctx.strokeStyle = fx ? `rgba(${fx.rgb},${(0.32 + fx.tier * 0.07).toFixed(3)})`
      : active ? "rgba(47,154,106,0.45)" : "rgba(92,147,179,0.32)";
    ctx.lineWidth = 1;
    roundRect(ctx, x + 0.5, y + 0.5, s - 1, s - 1, 10);
    ctx.stroke();
    // 底衬下沿 1~5 颗档位光点，与价格从低到高同序。
    if (fx) {
      const gap = 5.2;
      const startX = cx - (fx.tier - 1) * gap / 2;
      for (let i = 0; i < fx.tier; i += 1) {
        ctx.fillStyle = `rgba(${fx.rgb},0.85)`;
        ctx.beginPath();
        ctx.arc(startX + i * gap, y + s - 4.5, 1.4, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }

  /** 分组标题：左侧稳定锚点，右侧放当前状态/说明，取代大段居中提示语。 */
  shopSectionTitle(title, x, y, w, meta = "") {
    this.text(title, x, y, 13, INK, "left");
    if (meta) this.text(meta, x + w, y, 10.5, "#7b98a8", "right", w * 0.55);
  }

  /**
   * 轻量操作按钮：淡色填充 + 细描边，金色只表示可执行的主动作。
   * 旧版大面积橙色渐变在外观页出现二十多次，视觉噪音盖过了商品本身。
   */
  shopAction(id, label, x, y, w, h, enabled, tone = "gold") {
    const ctx = this.ctx;
    const gold = tone === "gold";
    ctx.fillStyle = !enabled
      ? "rgba(138,160,174,0.12)"
      : gold ? "rgba(255,193,86,0.18)" : "rgba(72,176,120,0.15)";
    roundRect(ctx, x, y, w, h, h / 2);
    ctx.fill();
    ctx.strokeStyle = !enabled
      ? "rgba(120,145,160,0.32)"
      : gold ? "rgba(224,145,36,0.62)" : "rgba(46,148,91,0.55)";
    ctx.lineWidth = 1;
    roundRect(ctx, x + 0.5, y + 0.5, w - 1, h - 1, h / 2);
    ctx.stroke();
    this.text(label, x + w / 2, y + h / 2, h >= 34 ? 12 : 10,
      !enabled ? "#8ba0ad" : gold ? "#a35c12" : "#2b8b59", "center", w - 8);
    if (enabled) this.hit(id, x, y, w, h);
  }

  /** 鱼具页左侧实物徽章：圆角方卡 + 竿/钩/线图形 + 小级标。 */
  shopGearIcon(id, cx, cy, lv, max) {
    const ctx = this.ctx;
    const s = 38;
    const x = cx - s / 2;
    const y = cy - s / 2;
    ctx.save();
    ctx.shadowColor = "rgba(18,72,108,0.14)";
    ctx.shadowBlur = 6;
    ctx.shadowOffsetY = 2;
    const bg = ctx.createLinearGradient(0, y, 0, y + s);
    bg.addColorStop(0, max ? "#fff0c4" : "#fffdf6");
    bg.addColorStop(1, max ? "#ffd98d" : "#e8f4fa");
    ctx.fillStyle = bg;
    roundRect(ctx, x, y, s, s, 9);
    ctx.fill();
    ctx.restore();
    ctx.strokeStyle = max ? "rgba(218,143,24,0.62)" : "rgba(92,147,179,0.34)";
    ctx.lineWidth = 1;
    roundRect(ctx, x + 0.5, y + 0.5, s - 1, s - 1, 9);
    ctx.stroke();

    ctx.save();
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.strokeStyle = "#a86a22";
    ctx.fillStyle = "#2d7297";
    if (id === "rod") {
      ctx.lineWidth = 3.2;
      ctx.beginPath();
      ctx.moveTo(cx - 10, cy + 10);
      ctx.lineTo(cx + 10, cy - 9);
      ctx.stroke();
      ctx.strokeStyle = "#e7b46a";
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.moveTo(cx - 6, cy + 6);
      ctx.lineTo(cx + 10, cy - 9);
      ctx.stroke();
      ctx.fillStyle = "#8c5621";
      roundRect(ctx, cx - 11, cy + 6, 8, 7, 3);
      ctx.fill();
    } else if (id === "hook") {
      ctx.strokeStyle = "#2d7297";
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      ctx.moveTo(cx - 8, cy - 11);
      ctx.lineTo(cx - 8, cy + 4);
      ctx.quadraticCurveTo(cx - 8, cy + 13, cx + 2, cy + 10);
      ctx.quadraticCurveTo(cx + 8, cy + 8, cx + 8, cy + 2);
      ctx.stroke();
      ctx.fillStyle = "#e9a13a";
      ctx.beginPath();
      ctx.ellipse(cx + 2, cy - 8, 4.6, 3.1, -0.4, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = "#a86a22";
      ctx.lineWidth = 1;
      ctx.stroke();
    } else if (id === "line") {
      ctx.strokeStyle = "#2d7297";
      ctx.lineWidth = 2.1;
      ctx.beginPath();
      ctx.moveTo(cx - 11, cy + 6);
      ctx.quadraticCurveTo(cx - 3, cy - 12, cx + 4, cy + 2);
      ctx.quadraticCurveTo(cx + 8, cy + 9, cx + 12, cy - 4);
      ctx.stroke();
      ctx.fillStyle = "#e9a13a";
      ctx.beginPath();
      ctx.ellipse(cx + 12, cy - 5, 3.2, 4.6, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = "#a86a22";
      ctx.lineWidth = 1;
      ctx.stroke();
    }
    ctx.restore();

    const tag = max ? "满" : String(lv);
    const tw = max ? 15 : 13;
    const tx = x + s - tw - 2;
    const ty = y + s - 13;
    ctx.fillStyle = max ? "rgba(218,143,24,0.94)" : lv ? "rgba(45,114,151,0.92)" : "rgba(115,145,162,0.85)";
    roundRect(ctx, tx, ty, tw, 12, 4);
    ctx.fill();
    this.text(tag, tx + tw / 2, ty + 6, 8, "#fffdf5", "center");
  }

  /**
   * 把效果文案拆成固定两行：三项装备一律占两行，三张卡的绿字区和进度条完全对齐。
   * 两项拆成一行一条，三项按 2+1 分组；都不超过两行，不会压到右侧按钮或进度条。
   */
  shopEffectLines(text, maxWidth, size) {
    void maxWidth;
    void size;
    const parts = String(text).split(" · ");
    if (parts.length <= 2) return parts;
    const mid = Math.ceil(parts.length / 2);
    return [parts.slice(0, mid).join(" · "), parts.slice(mid).join(" · ")];
  }

  drawShopGear(viewY, viewH) {
    const x = 14;
    const w = W - 28;
    const rowH = 90;
    const panelY = 26;
    const panelH = 18 + GEAR_DEFS.length * rowH + 10;
    this.shopViewport(viewY, viewH, panelY + panelH, (y) => {
      const py = y + panelY;
      this.shopSurface(x, py, w, panelH);
      GEAR_DEFS.forEach((def, i) => {
        const ry = py + 9 + i * rowH;
        const lv = this.save.gear[def.id] || 0;
        const max = lv >= GEAR_MAX_LEVEL;
        const cost = gearCost(def.id, lv);
        const ctx = this.ctx;
        const bx = x + 16;

        // 左侧实物徽章：中心与「标题+描述」文字块对齐，三张卡的图标在同一水平线。
        this.shopGearIcon(def.id, bx + 18, ry + 25, lv, max);

        const tx = bx + 44;
        this.text(def.name, tx, ry + 18, 15, INK, "left");
        // Lv 与标题同一基线，小字不再像往下掉。
        this.text(`Lv.${lv}/${GEAR_MAX_LEVEL}`,
          tx + this.measure(def.name, 15) + 8, ry + 18, 10.5, "#5d8ba8", "left");
        this.text(def.desc, tx, ry + 37, 11, "#66879a", "left", w - 170);
        const textW = x + w - 100 - tx - 8;
        // 三项装备统一两行绿字：鱼钩的两段拆成两行，三张卡高度一致。
        const lines = this.shopEffectLines(def.effect(lv), textW, 10);
        lines.forEach((line, li) => {
          this.text(line, tx, ry + 53 + li * 11, 10, "#2f9a6a", "left", textW);
        });
        for (let k = 0; k < GEAR_MAX_LEVEL; k += 1) {
          const px = tx + k * 13;
          ctx.fillStyle = k < lv ? "#f0b13f" : "rgba(120,160,185,0.22)";
          roundRect(ctx, px, ry + 75, 9, 5, 2.5);
          ctx.fill();
        }
        this.shopAction(`gear-${def.id}`, max ? "已满级" : `${cost} 金币`,
          x + w - 100, ry + 21, 84, 34, !max && this.save.coins >= cost);
        if (i < GEAR_DEFS.length - 1) this.shopDivider(x + 16, ry + rowH - 5, w - 32);
      });
    });
  }

  /**
   * 外观页顶部：当前搭配的迷你水面场景。
   * 外观页只展示竿/线/漂，预览里也只呈现这三项，水面涟漪保持中性底色。
   */
  drawRodPreview(x, y, w, h) {
    const ctx = this.ctx;
    const skin = equippedSkin(this.save, "rod") || { color: "#b8793c", accent: "#7a4c22", length: 1, width: 1 };
    const lv = this.save.gear?.rod || 0;
    const lineSkin = equippedSkin(this.save, "line");
    const floatSkin = equippedSkin(this.save, "float");
    const waterY = y + h * 0.68;
    const gx = x + 24;
    const gy = y + h - 9;
    const tx = x + w - 34;
    const ty = y + 13;
    const fx = x + w - 78;

    ctx.save();
    ctx.shadowColor = "rgba(18,58,86,0.12)";
    ctx.shadowBlur = 10;
    ctx.shadowOffsetY = 3;
    ctx.fillStyle = "#ffffff";
    roundRect(ctx, x, y, w, h, 16);
    ctx.fill();
    ctx.restore();

    ctx.save();
    roundRect(ctx, x + 1, y + 1, w - 2, h - 2, 15);
    ctx.clip();
    const sky = ctx.createLinearGradient(0, y, 0, y + h);
    sky.addColorStop(0, "#ffe9c4");
    sky.addColorStop(0.6, "#ffd0a4");
    sky.addColorStop(0.61, "#8bc9d8");
    sky.addColorStop(1, "#4d96ba");
    ctx.fillStyle = sky;
    ctx.fillRect(x, y, w, h);
    const sx = x + w * 0.77;
    const sy = y + h * 0.31;
    const glow = ctx.createRadialGradient(sx, sy, 2, sx, sy, 30);
    glow.addColorStop(0, "rgba(255,246,203,0.95)");
    glow.addColorStop(1, "rgba(255,220,160,0)");
    ctx.fillStyle = glow;
    ctx.fillRect(sx - 30, sy - 30, 60, 60);
    ctx.fillStyle = "#fff4cc";
    ctx.beginPath();
    ctx.arc(sx, sy, 8, 0, Math.PI * 2);
    ctx.fill();

    // 中性涟漪作为水面层次，不再把已下架的水花皮肤混进预览。
    ctx.strokeStyle = "rgba(234,250,255,0.9)";
    ctx.lineWidth = 1.4;
    for (let i = 0; i < 3; i += 1) {
      ctx.globalAlpha = 0.8 - i * 0.22;
      ctx.beginPath();
      ctx.ellipse(fx, waterY + 2, 10 + i * 8, 2.5 + i * 1.2, 0, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.globalAlpha = 1;

    // 鱼竿：长度随款式变化，粗细同时受皮肤和鱼竿等级影响。
    ctx.lineCap = "round";
    ctx.strokeStyle = skin.accent || "#7a4c22";
    ctx.lineWidth = (2.6 + lv * 0.35) * (skin.width || 1);
    ctx.beginPath();
    ctx.moveTo(gx, gy);
    ctx.quadraticCurveTo(x + w * 0.55, y + h * 0.46, tx, ty);
    ctx.stroke();
    ctx.strokeStyle = skin.color || "#b8793c";
    ctx.lineWidth = Math.max(1.4, (1.8 + lv * 0.25) * (skin.width || 1));
    ctx.stroke();

    ctx.strokeStyle = lineSkin?.color || "rgba(255,255,255,0.9)";
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(tx, ty);
    ctx.quadraticCurveTo(tx + 2, ty + 24, fx, waterY - 8);
    ctx.stroke();

    // 浮漂：漂尾、流线漂身、色带，不再是单个椭圆。
    const fy = waterY - 8;
    const floatAccent = floatSkin?.accent || "#ff7a5c";
    ctx.strokeStyle = "rgba(28,76,104,0.45)";
    ctx.lineWidth = 0.9;
    ctx.beginPath();
    ctx.moveTo(fx, fy + 9);
    ctx.lineTo(fx, fy - 10);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(fx, fy - 8);
    ctx.bezierCurveTo(fx + 4, fy - 5, fx + 3.5, fy + 4, fx, fy + 7);
    ctx.bezierCurveTo(fx - 3.5, fy + 4, fx - 4, fy - 5, fx, fy - 8);
    ctx.closePath();
    ctx.fillStyle = floatSkin?.color || "#ffffff";
    ctx.fill();
    ctx.strokeStyle = "rgba(28,76,104,0.35)";
    ctx.lineWidth = 0.8;
    ctx.stroke();
    ctx.fillStyle = floatAccent;
    ctx.fillRect(fx - 4, fy - 1, 8, 2);
    ctx.beginPath();
    ctx.arc(fx, fy - 10, 1.6, 0, Math.PI * 2);
    ctx.fill();

    ctx.restore();

    ctx.fillStyle = "rgba(10,52,80,0.55)";
    roundRect(ctx, x + 10, y + h - 23, 112, 17, 8.5);
    ctx.fill();
    this.text(`当前 · ${skin.name} Lv.${lv}`, x + 16, y + h - 14.5, 9.5, "#fffaf0", "left", 100);
  }

  drawShopItems(viewY, viewH) {
    const x = 14;
    const w = W - 28;
    const rowH = 84;
    const headH = 30;
    // 买断钩饵严格按价格从低到高排列，越贵各项概率越高；
    // 消耗品诱鱼剂另起一组，避免 60 金币混在 300~1200 的递进档位里打乱"越贵越强"的直觉。
    const sections = [
      { title: "钩饵 · 由低到高", meta: "越贵钓率越高、高级鱼越多",
        items: ITEM_DEFS.filter((def) => !def.consumable) },
      { title: "消耗品", meta: "局内撒 · 限时叠加",
        items: ITEM_DEFS.filter((def) => def.consumable) },
    ];
    const rows = sections.reduce((sum, sec) => sum + sec.items.length, 0);
    const panelY = 26;
    const panelH = 8 + sections.length * headH + rows * rowH;
    this.shopViewport(viewY, viewH, panelY + panelH + 30, (y) => {
      const py = y + panelY;
      this.shopSurface(x, py, w, panelH);
      const ctx = this.ctx;
      let ry = py + 8;
      sections.forEach((sec) => {
        ctx.fillStyle = "rgba(46,96,126,0.09)";
        roundRect(ctx, x + 10, ry + 2, w - 20, headH - 4, 8);
        ctx.fill();
        this.text(sec.title, x + 18, ry + headH / 2, 12, INK, "left");
        if (sec.meta) this.text(sec.meta, x + w - 18, ry + headH / 2, 10, "#66879a", "right", w * 0.56);
        ry += headH;
        sec.items.forEach((def, i) => {
          const count = this.save.items[def.id] || 0;
          const consumable = !!def.consumable;
          const owned = count > 0;
          const equipped = this.save.equippedBait === def.id && owned;
          this.shopItemPad(x + 42, ry + 38, equipped, def);
          this.drawItemIcon(def, x + 42, ry + 38, 34, equipped);
          this.text(def.name, x + 70, ry + 22, 15, INK, "left");
          this.text(def.desc, x + 70, ry + 43, 11, "#66879a", "left", w - 180);
          if (consumable) {
            // 诱鱼剂消耗品：显示持有数，局内手动撒，不占默认饵槽。
            this.text(`持有 ${count} 个`, x + 70, ry + 62, 10.5, count > 0 ? "#2f9a6a" : "#8fa4b2", "left", 62);
            this.text("局内点按钮撒", x + 138, ry + 62, 10.5, "#2b8b59", "left", 116);
            this.shopAction(`item-${def.id}`, `${def.cost} 金币`,
              x + w - 100, ry + 25, 84, 36, this.save.coins >= def.cost);
          } else {
            this.text(owned ? "永久拥有" : "未拥有", x + 70, ry + 62, 10.5, "#2f9a6a", "left", 62);
            // 买断制：买下即永久拥有；已拥有但没在用的可以点「使用」切换。
            if (equipped) this.text("使用中", x + 138, ry + 62, 10.5, "#2b8b59", "left", 116);
            else if (owned) this.shopAction(`bait-equip-${def.id}`, "使用", x + 138, ry + 51, 62, 22, true, "mint");
            this.shopAction(`item-${def.id}`, owned ? "已拥有" : `${def.cost} 金币`,
              x + w - 100, ry + 25, 84, 36, !owned && this.save.coins >= def.cost, owned);
          }
          if (i < sec.items.length - 1) this.shopDivider(x + 16, ry + rowH - 5, w - 32);
          ry += rowH;
        });
      });
      this.text("钩饵买下永久拥有 · 点「使用」切换 · 诱鱼剂按个买、局内手动撒", W / 2, py + panelH + 18, 11, "#fff4e2", "center", w - 4);
    });
  }

  /**
   * 概率冒泡卡：点说明行右侧的概率 Logo 展开。
   * 概率是查询型信息，不值得单独占一个页签；所有数值仍来自 oddsSummary() 的运行时公式。
   */
  drawOddsBubble(y, anchorX = W - 125) {
    const ctx = this.ctx;
    const x = 14;
    const w = W - 28;
    const h = 306;

    // 点卡片或空白都能收起：这块命中区最后注册，盖住下面的页签与商品。
    ctx.fillStyle = "rgba(8, 36, 60, 0.34)";
    roundRect(ctx, x, y, w, h, 16);
    ctx.fill();
    this.hit("shop-odds-close", 0, y - 40, W, this.H - y + 40);

    // 气泡尖角指向说明行右侧的概率 Logo。
    const tip = clamp(anchorX, x + 18, x + w - 18);
    ctx.save();
    ctx.fillStyle = "rgba(255,255,255,0.96)";
    ctx.beginPath();
    ctx.moveTo(tip - 11, y);
    ctx.lineTo(tip, y - 12);
    ctx.lineTo(tip + 11, y);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
    this.shopSurface(x, y, w, h, "rgba(255,255,255,0.96)");

    const level = this.save.selected || 1;
    const s = oddsSummary(this.save, level);
    const pct = (v) => `${(v * 100).toFixed(1)}%`;
    const rate = (v) => v.toFixed(2);
    this.shopSectionTitle("钓鱼概率", x + 16, y + 20, w - 32, `${s.seaName} · 第 ${level} 关 · 点空白关闭`);
    this.shopDivider(x + 16, y + 34, w - 32);

    // 两项关键收益并列，基础值弱化、道具加成强调。
    const half = (w - 32) / 2;
    this.text("咬钩率", x + 16, y + 50, 10, "#7b98a8", "left");
    this.text(`${pct(s.bite)} → ${pct(s.biteWithItems)}`, x + 16, y + 68, 13, "#2f9a6a", "left", half - 8);
    this.text("鱼群数量", x + 16 + half, y + 50, 10, "#7b98a8", "left");
    this.text(`${s.fishCount} → ${s.fishCountWithItems} 条`, x + 16 + half, y + 68, 13, "#2f9a6a", "left", half - 8);
    this.shopDivider(x + 16, y + 82, w - 32);

    // 鱼种权重：同一刻度上的基础/加成两条，五档共用对齐格式。
    this.text("鱼种权重", x + 16, y + 96, 11, INK, "left");
    this.text("基础 → 加成", x + w - 16, y + 96, 9.5, "#7b98a8", "right");
    const tiers = [
      { key: "small", name: TIER_LABEL.small, color: TIER_COLORS.small.main },
      { key: "mid", name: TIER_LABEL.mid, color: TIER_COLORS.mid.main },
      { key: "rare", name: TIER_LABEL.rare, color: TIER_COLORS.rare.main },
      { key: "legend", name: TIER_LABEL.legend, color: TIER_COLORS.legend.main },
      { key: "myth", name: TIER_LABEL.myth, color: TIER_COLORS.myth.main },
    ];
    const barX = x + 16 + 40;
    const barW = w - 32 - 40 - 92;
    tiers.forEach((tier, i) => {
      const ry = y + 116 + i * 20;
      const base = s.tiers[tier.key] || 0;
      const boosted = s.tiersWithItems[tier.key] || 0;
      ctx.fillStyle = tier.color;
      ctx.beginPath();
      ctx.arc(x + 20, ry, 2.8, 0, Math.PI * 2);
      ctx.fill();
      this.text(tier.name, x + 27, ry, 10, "#416b84", "left");
      ctx.fillStyle = "rgba(120,160,185,0.18)";
      roundRect(ctx, barX, ry - 3, barW, 6, 3);
      ctx.fill();
      ctx.globalAlpha = 0.3;
      ctx.fillStyle = tier.color;
      roundRect(ctx, barX, ry - 3, Math.max(2, barW * base), 6, 3);
      ctx.fill();
      ctx.globalAlpha = 1;
      roundRect(ctx, barX, ry - 3, Math.max(2, barW * boosted), 6, 3);
      ctx.fill();
      this.text(`${pct(base)} → ${pct(boosted)}`, x + w - 16, ry, 9.5, "#416b84", "right", 92);
    });
    this.shopDivider(x + 16, y + 224, w - 32);

    // 出水风险每秒权重，左右分列，避免一行里两段文字互相挤。
    this.text("出水风险", x + 16, y + 240, 11, INK, "left");
    this.text("每秒 · 不是必中", x + w - 16, y + 240, 9.5, "#7b98a8", "right");
    this.text("上鱼", x + 16, y + 260, 10, "#7b98a8", "left");
    this.text(`${rate(s.catch.land)} → ${rate(s.catchWithItems.land)} / 秒`, x + 16, y + 278, 12, "#2f9a6a", "left", half - 8);
    this.text("脱钩", x + 16 + half, y + 260, 10, "#7b98a8", "left");
    this.text(`${rate(s.catch.unhook)} → ${rate(s.catchWithItems.unhook)} / 秒`, x + 16 + half, y + 278, 12, "#c4704f", "left", half - 8);
    ctx.fillStyle = "rgba(46,96,126,0.10)";
    ctx.fillRect(x + 16 + half - 11, y + 254, 1, 32);
  }

  drawShopSkins(viewY, viewH) {
    const x = 14;
    const w = W - 28;
    // 外观页只展示竿/线/漂三组；饵外观已下架（真实鱼饵本身就有配色），
    // 水花和图鉴边框也不做商品，避免列表拥挤到溢出屏幕。
    const groups = ["rod", "line", "float"].map((id) => ({
      id, name: SKIN_SETS[id].name, items: SKIN_SETS[id].skins,
    }));
    // 删掉饵外观后只剩三组：把预览与卡片放大铺满可用视口，不留大片空白；
    // 高度按 viewH 自适应，矮屏自然收紧、高屏更舒展，不再写死每组高度。
    const panelY = 18;
    const previewH = Math.round(Math.min(116, Math.max(88, viewH * 0.19)));
    const listTop = 13;
    const listBottom = 12;
    const groupH = Math.max(96, Math.floor(
      (viewH - panelY - previewH - 10 - listTop - listBottom) / groups.length));
    const listH = listTop + groups.length * groupH + listBottom;
    const panelH = previewH + 10 + listH;
    const cardH = Math.round(groupH * 0.62);
    this.shopViewport(viewY, viewH, panelY + panelH, (y) => {
      const py = y + panelY;
      this.drawRodPreview(x, py, w, previewH);
      const listY = py + previewH + 10;
      this.shopSurface(x, listY, w, listH);
      let cy = listY + listTop;
      groups.forEach((group, gi) => {
        const activeId = this.save.skins.equipped[group.id];
        const owned = this.save.skins.owned[group.id];
        const current = group.items.find((item) => item.id === activeId);
        this.shopSectionTitle(group.name, x + 14, cy + 13, w - 28,
          current ? `当前 ${current.name}` : "");
        const gap = 8;
        const cellW = (w - 28 - gap * (group.items.length - 1)) / group.items.length;
        const cardY = cy + 27;
        group.items.forEach((skin, i) => {
          const cx = x + 14 + i * (cellW + gap);
          const active = skin.id === activeId;
          const has = owned.includes(skin.id);
          this.shopSkinCard(group.id, skin, cx, cardY, cellW, cardH, active, has);
          const id = `skin-${group.id}:${skin.id}`;
          if (!active && (has || this.save.coins >= skin.cost)) {
            this.hit(id, cx, cardY, cellW, cardH);
          }
        });
        cy += groupH;
        if (gi < groups.length - 1) this.shopDivider(x + 14, cy - 8, w - 28);
      });
    });
  }

  /**
   * 外观商品卡：迷你实物 + 名称 + 状态。
   * 每类都有专属识别图形（竿/线/漂/饵），本身即带款式颜色，无需额外色章。
   */
  shopSkinCard(kind, skin, x, y, w, h, active, owned) {
    const ctx = this.ctx;
    const bg = ctx.createLinearGradient(0, y, 0, y + h);
    bg.addColorStop(0, active ? "rgba(255,236,193,0.72)" : "rgba(244,251,255,0.94)");
    bg.addColorStop(1, "#ffffff");
    ctx.save();
    ctx.shadowColor = active ? "rgba(226,151,34,0.30)" : "rgba(24,72,104,0.10)";
    ctx.shadowBlur = active ? 7 : 4;
    ctx.shadowOffsetY = 1;
    ctx.fillStyle = bg;
    roundRect(ctx, x, y, w, h, 10);
    ctx.fill();
    ctx.restore();
    ctx.strokeStyle = active ? "#e9a13a" : owned ? "rgba(64,142,185,0.40)" : "rgba(58,101,126,0.22)";
    ctx.lineWidth = active ? 2 : 1;
    roundRect(ctx, x + 0.5, y + 0.5, w - 1, h - 1, 10);
    ctx.stroke();

    // 图标与两行文字都按卡片高度定位，卡片放大后依然居中不挤顶。
    this.shopSkinGlyph(kind, skin, x + 8, y + h * 0.1, w - 16, h * 0.42);
    // 不再画右上角色章：图标本身已带款式颜色，色章既重复又会盖住鱼竿顶端装饰。
    this.text(skin.name, x + w / 2, y + h * 0.7, Math.max(10.5, h * 0.16), "#17415c", "center", w - 6);
    const status = active ? "使用中" : owned ? "已拥有" : `${skin.cost} 金币`;
    this.text(status, x + w / 2, y + h * 0.89, Math.max(9, h * 0.14),
      active ? "#2b8b59" : owned ? "#5d8ba8" : "#a35c12", "center", w - 6);
  }

  /** 每类外观的迷你实物图：竿/线/漂/饵各有结构差异，不靠纯色块区分。 */
  shopSkinGlyph(kind, skin, x, y, w, h) {
    const ctx = this.ctx;
    const color = skin.color || "#ffffff";
    const dark = skin.dark || "rgba(24,72,104,0.5)";
    const accent = skin.accent || dark;
    const cx = x + w / 2;
    ctx.save();
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    if (kind === "rod") {
      this.shopRodGlyph(skin, x, y, w, h, color, dark, accent);
    } else if (kind === "line") {
      const draw = () => {
        ctx.beginPath();
        ctx.moveTo(x + 2, y + h * 0.62);
        ctx.quadraticCurveTo(x + w * 0.5, y - 3, x + w - 4, y + h * 0.42);
        ctx.stroke();
      };
      ctx.strokeStyle = dark;
      ctx.lineWidth = 2.8;
      draw();
      ctx.strokeStyle = color;
      ctx.lineWidth = 1.6;
      draw();
      ctx.fillStyle = color;
      ctx.strokeStyle = dark;
      ctx.lineWidth = 0.8;
      ctx.beginPath();
      ctx.arc(x + w - 4, y + h * 0.42, 2.2, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    } else if (kind === "float") {
      const top = y + 3;
      const bottom = y + h - 7;
      ctx.strokeStyle = dark;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(x + 2, y + h - 3);
      ctx.lineTo(x + w - 2, y + h - 3);
      ctx.stroke();
      // 漂脚 + 漂尾：细长两截，不再是单个椭圆。
      ctx.beginPath();
      ctx.moveTo(cx, bottom);
      ctx.lineTo(cx, top + 2);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(cx, top + 2);
      ctx.lineTo(cx, top - 1);
      ctx.stroke();
      // 流线型漂身：上窄下收，带色带与侧面高光。
      ctx.beginPath();
      ctx.moveTo(cx, top + 3);
      ctx.bezierCurveTo(cx + 5.2, top + 7, cx + 4.6, bottom - 6, cx, bottom - 1);
      ctx.bezierCurveTo(cx - 4.6, bottom - 6, cx - 5.2, top + 7, cx, top + 3);
      ctx.closePath();
      const body = ctx.createLinearGradient(cx - 5, 0, cx + 5, 0);
      body.addColorStop(0, dark);
      body.addColorStop(0.35, color);
      body.addColorStop(0.7, color);
      body.addColorStop(1, dark);
      ctx.fillStyle = body;
      ctx.fill();
      ctx.strokeStyle = dark;
      ctx.lineWidth = 1;
      ctx.stroke();
      ctx.save();
      ctx.clip();
      ctx.fillStyle = accent;
      ctx.fillRect(cx - 6, top + 12, 12, 3);
      ctx.restore();
      ctx.fillStyle = accent;
      ctx.beginPath();
      ctx.arc(cx, top - 1, 1.8, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = "rgba(255,255,255,0.9)";
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(cx - 1.8, top + 8);
      ctx.quadraticCurveTo(cx - 3.1, top + 14, cx - 1.4, bottom - 7);
      ctx.stroke();
    }
    ctx.restore();
  }

  /**
   * 鱼竿图标（仅 34×27px）：靠"竿身剪影 + 顶端装饰"区分款式，不再只换颜色。
   * 原木=短直木纹、青竹=笔直竹节+竹叶、珊瑚=分叉珊瑚枝、深海=幽蓝竿+发光珠、
   * 鎏金=挺拔金竿+宝石、星河=细长星轨+魔法星。深海与星河形状完全不同，一眼可分。
   */
  shopRodGlyph(skin, x, y, w, h, color, dark, accent) {
    const ctx = this.ctx;
    const id = skin.id;
    const sx = x + 4;
    const sy = y + h - 3;
    const ex = x + w - 5;
    const ey = y + 5;
    // 各款竿身的弯曲度（二次曲线控制点）：原木短硬、青竹笔直、珊瑚扭曲、星河细长。
    const bend = {
      classic: { cx: 0.5, cy: 0.36, tip: 0.86 },
      bamboo:  { cx: 0.5, cy: 0.5, tip: 0.98 },
      coral:   { cx: 0.3, cy: 0.16, tip: 0.9 },
      abyss:   { cx: 0.58, cy: 0.22, tip: 0.95 },
      gold:    { cx: 0.52, cy: 0.34, tip: 0.94 },
      star:    { cx: 0.46, cy: 0.44, tip: 1.0 },
    }[id] || { cx: 0.52, cy: 0.34, tip: 0.9 };
    const tx = sx + (ex - sx) * bend.tip;
    const ty = sy + (ey - sy) * bend.tip;
    const drawRod = () => {
      ctx.beginPath();
      ctx.moveTo(sx, sy);
      ctx.quadraticCurveTo(x + w * bend.cx, y + h * bend.cy, tx, ty);
      ctx.stroke();
    };

    // 深海：竿身外先铺一层幽蓝光晕，和靠渐变的款式拉开质感。
    if (id === "abyss") {
      const glow = ctx.createLinearGradient(sx, sy, tx, ty);
      glow.addColorStop(0, "rgba(90,150,255,0.05)");
      glow.addColorStop(0.5, "rgba(110,190,255,0.34)");
      glow.addColorStop(1, "rgba(150,220,255,0.16)");
      ctx.strokeStyle = glow;
      ctx.lineWidth = 8;
      drawRod();
    }

    // 竿身：深色描边 + 彩色内芯（星河更细、珊瑚更粗）。
    ctx.strokeStyle = dark;
    ctx.lineWidth = id === "star" ? 3.2 : id === "coral" ? 5 : 4.4;
    drawRod();
    const grad = ctx.createLinearGradient(sx, sy, tx, ty);
    grad.addColorStop(0, accent);
    grad.addColorStop(0.3, color);
    grad.addColorStop(1, "rgba(255,252,236,0.96)");
    ctx.strokeStyle = grad;
    ctx.lineWidth = id === "star" ? 1.7 : id === "coral" ? 3 : 2.5;
    drawRod();

    // 握把：锥形手柄（末端收窄、前端稍粗）+ 卷线轮，是鱼竿最有辨识度的结构。
    const gripLen = id === "classic" ? 13 : 11;
    const gx = sx + gripLen * 0.82;
    const gy = sy - gripLen * 0.72;
    const dxh = gx - sx;
    const dyh = gy - sy;
    const len = Math.hypot(dxh, dyh) || 1;
    const nx = -dyh / len;
    const ny = dxh / len;
    const rim = (t, r, sign) => ({ x: sx + dxh * t + nx * r * sign, y: sy + dyh * t + ny * r * sign });
    const gripColor = id === "classic" ? "#dfae72" : id === "gold" ? "#f7cf54" : accent;
    // 锥形体：末端窄、前端宽，两侧用描边收口。
    const p1 = rim(0, 1.8, 1), p2 = rim(1, 3.1, 1), p3 = rim(1, 3.1, -1), p4 = rim(0, 1.8, -1);
    ctx.beginPath();
    ctx.moveTo(p1.x, p1.y); ctx.lineTo(p2.x, p2.y); ctx.lineTo(p3.x, p3.y); ctx.lineTo(p4.x, p4.y);
    ctx.closePath();
    ctx.fillStyle = gripColor;
    ctx.fill();
    ctx.strokeStyle = dark;
    ctx.lineWidth = 1;
    ctx.stroke();
    // 尾部金属帽
    ctx.fillStyle = id === "gold" ? "#fff0a8" : "#e9a13a";
    ctx.beginPath(); ctx.arc(sx, sy, 1.9, 0, Math.PI * 2); ctx.fill();
    // 卷线轮：握把前端垂下的小圆盘 + 中心轴，让"鱼竿"一眼成立。
    const wx = sx + dxh * 0.72;
    const wy = sy + dyh * 0.72;
    ctx.save();
    ctx.translate(wx, wy + 2.6);
    ctx.rotate(Math.atan2(dyh, dxh));
    ctx.fillStyle = "#eef7ff";
    ctx.strokeStyle = dark;
    ctx.lineWidth = 0.9;
    ctx.beginPath(); ctx.ellipse(0, 0, 3.1, 2.2, 0, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    ctx.fillStyle = accent;
    ctx.beginPath(); ctx.arc(0, 0, 1, 0, Math.PI * 2); ctx.fill();
    ctx.restore();

    // 竿身中段识别纹：青竹的竹节、珊瑚的枝桠、星河的星轨光点。
    const at = (t) => ({
      x: (1 - t) * (1 - t) * sx + 2 * (1 - t) * t * (x + w * bend.cx) + t * t * tx,
      y: (1 - t) * (1 - t) * sy + 2 * (1 - t) * t * (y + h * bend.cy) + t * t * ty,
    });
    if (id === "bamboo") {
      ctx.strokeStyle = "#2f6b32";
      ctx.lineWidth = 1.6;
      [0.38, 0.58, 0.78].forEach((t) => {
        const p = at(t);
        ctx.beginPath();
        ctx.moveTo(p.x - 2.4, p.y + 1.6);
        ctx.lineTo(p.x + 2.4, p.y - 1.6);
        ctx.stroke();
      });
    } else if (id === "coral") {
      // 分叉的珊瑚枝：从竿身伸出两根短枝，是珊瑚款最强的识别点。
      const p = at(0.56);
      ctx.strokeStyle = accent;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(p.x, p.y);
      ctx.quadraticCurveTo(p.x + 6, p.y - 2, p.x + 8, p.y - 7);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(p.x + 3, p.y - 1);
      ctx.lineTo(p.x + 9, p.y - 3);
      ctx.stroke();
    } else if (id === "star") {
      ctx.fillStyle = "rgba(255,244,190,0.95)";
      [[0.36, -4], [0.6, 4], [0.8, -3]].forEach(([t, dy]) => {
        const p = at(t);
        this.shopStar(ctx, p.x, p.y + dy, 1.7, null);
      });
    }

    // 顶端装饰：深海发光珠 vs 星河魔法星，形状一眼可分。
    if (id === "bamboo") {
      // 竹叶
      ctx.save();
      ctx.translate(tx + 1, ty - 1);
      ctx.rotate(-0.5);
      ctx.fillStyle = "#57b05a";
      ctx.strokeStyle = "#2f6b32";
      ctx.lineWidth = 0.8;
      ctx.beginPath(); ctx.ellipse(3, -1.5, 4.2, 1.7, 0, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
      ctx.restore();
    } else if (id === "coral") {
      // 珊瑚团：三颗小圆簇
      [[tx, ty, 2.6], [tx + 3.4, ty - 2.4, 1.9], [tx + 4, ty + 2, 1.7]].forEach(([px, py, r]) => {
        ctx.fillStyle = color; ctx.strokeStyle = accent; ctx.lineWidth = 0.9;
        ctx.beginPath(); ctx.arc(px, py, r, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
      });
    } else if (id === "abyss") {
      // 深海发光珠：青白珠 + 光晕，圆润发光，绝不会和星河的尖角星混淆。
      const halo = ctx.createRadialGradient(tx, ty, 0.6, tx, ty, 7);
      halo.addColorStop(0, "rgba(235,255,255,0.98)");
      halo.addColorStop(0.35, "rgba(120,220,255,0.9)");
      halo.addColorStop(1, "rgba(80,180,255,0)");
      ctx.fillStyle = halo;
      ctx.beginPath(); ctx.arc(tx, ty, 7, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = "#f4ffff";
      ctx.beginPath(); ctx.arc(tx, ty, 2.3, 0, Math.PI * 2); ctx.fill();
    } else if (id === "gold") {
      // 鎏金宝石：菱形刻面 + 高光
      ctx.fillStyle = "#ffe98f";
      ctx.strokeStyle = "#b8801a";
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(tx, ty - 4.4);
      ctx.lineTo(tx + 4.2, ty);
      ctx.lineTo(tx, ty + 4.4);
      ctx.lineTo(tx - 4.2, ty);
      ctx.closePath(); ctx.fill(); ctx.stroke();
      ctx.fillStyle = "rgba(255,255,255,0.82)";
      ctx.beginPath();
      ctx.moveTo(tx, ty - 4.4); ctx.lineTo(tx + 4.2, ty); ctx.lineTo(tx, ty);
      ctx.closePath(); ctx.fill();
    } else if (id === "star") {
      // 星河魔法星：四角星 + 内芯
      this.shopStar(ctx, tx, ty - 1, 5, "#fff3bd");
      this.shopStar(ctx, tx, ty - 1, 2.2, "#ffffff");
    } else {
      // 原木：朴素圆头木塞
      ctx.fillStyle = "#c98f4e";
      ctx.strokeStyle = accent;
      ctx.lineWidth = 1;
      ctx.beginPath(); ctx.arc(tx, ty, 2.8, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    }

    // 导环：星河不画（用星点代替），深海的发蓝光。
    if (id !== "star") {
      [0.52, 0.74].forEach((t, i) => {
        if (i === 1 && id === "abyss") return;
        const p = at(t);
        ctx.fillStyle = id === "abyss" ? "rgba(190,245,255,0.96)" : "rgba(255,250,230,0.95)";
        ctx.strokeStyle = id === "abyss" ? "#7fe3ff" : accent;
        ctx.lineWidth = 1;
        ctx.beginPath(); ctx.arc(p.x, p.y, 2, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
      });
    }
  }

  /** 四角星光形，供星河鱼竿的星轨与魔法星复用。 */
  shopStar(ctx, cx, cy, r, fill) {
    if (fill) ctx.fillStyle = fill;
    ctx.beginPath();
    ctx.moveTo(cx, cy - r);
    ctx.quadraticCurveTo(cx + r * 0.18, cy - r * 0.18, cx + r, cy);
    ctx.quadraticCurveTo(cx + r * 0.18, cy + r * 0.18, cx, cy + r);
    ctx.quadraticCurveTo(cx - r * 0.18, cy + r * 0.18, cx - r, cy);
    ctx.quadraticCurveTo(cx - r * 0.18, cy - r * 0.18, cx, cy - r);
    ctx.closePath();
    ctx.fill();
  }

  drawShopTank(viewY, viewH) {
    const x = 14;
    const w = W - 28;
    const tankH = 176;
    const decorCellH = 56;
    const rows = Math.ceil(DECOR_DEFS.length / 2);
    const contentH = tankH + 12 + rows * (decorCellH + 8) + 58 + 16;
    this.shopViewport(viewY, viewH, contentH, (y) => {
      this.drawAquarium(x, y, w, tankH);
      let cy = y + tankH + 12;
      this.text("鱼缸摆件", x + 4, cy + 10, 13, "#eaf8ff", "left");
      cy += 20;
      const cellW = (w - 8) / 2;
      DECOR_DEFS.forEach((def, i) => {
        const col = i % 2;
        const row = Math.floor(i / 2);
        const bx = x + col * (cellW + 8);
        const by = cy + row * (decorCellH + 8);
        const owned = this.save.tank.decor.includes(def.id);
        this.shopPanel(bx, by, cellW, decorCellH, "rgba(255,255,255,0.9)");
        this.ctx.fillStyle = def.color;
        roundRect(this.ctx, bx + 8, by + 10, 18, 18, 7);
        this.ctx.fill();
        this.text(def.name, bx + 34, by + 18, 12, INK, "left", cellW - 42);
        this.shopButton(`decor-${def.id}`, owned ? "已放入" : `${def.cost} 金币`, bx + 8, by + 34, cellW - 16, 18, !owned && this.save.coins >= def.cost, owned);
      });
      cy += rows * (decorCellH + 8) + 6;
      this.text("鱼缸背景", x + 4, cy + 10, 13, "#eaf8ff", "left");
      const bgCell = (w - 16) / 3;
      TANK_BGS.forEach((bg, i) => {
        const bx = x + i * (bgCell + 8);
        const by = cy + 22;
        const owned = this.save.tank.bgs.includes(bg.id);
        const active = this.save.tank.bg === bg.id;
        const g = this.ctx.createLinearGradient(0, by, 0, by + 22);
        g.addColorStop(0, bg.top);
        g.addColorStop(1, bg.bottom);
        this.ctx.fillStyle = g;
        roundRect(this.ctx, bx, by, bgCell, 22, 7);
        this.ctx.fill();
        this.ctx.strokeStyle = active ? "#f6b62f" : "rgba(255,255,255,0.7)";
        this.ctx.lineWidth = active ? 2.5 : 1;
        roundRect(this.ctx, bx, by, bgCell, 22, 7);
        this.ctx.stroke();
        this.text(bg.name, bx + bgCell / 2, by + 12, 10, "#123e5d", "center", bgCell - 4);
        this.shopButton(`tankbg-${bg.id}`, active ? "使用中" : (owned ? "换上" : `${bg.cost} 金币`), bx, by + 25, bgCell, 18, (owned || this.save.coins >= bg.cost) && !active, active);
      });
    });
  }

  /** 水族箱预览：把已解锁的生物放进缸里，摆件与背景按购买情况绘制。 */
  drawAquarium(x, y, w, h, limit = 6) {
    const ctx = this.ctx;
    const bg = TANK_BGS.find((b) => b.id === this.save.tank.bg) || TANK_BGS[0];
    ctx.save();
    ctx.shadowColor = "rgba(6, 40, 70, 0.3)";
    ctx.shadowBlur = 10;
    ctx.shadowOffsetY = 4;
    const g = ctx.createLinearGradient(0, y, 0, y + h);
    g.addColorStop(0, bg.top);
    g.addColorStop(1, bg.bottom);
    ctx.fillStyle = g;
    roundRect(ctx, x, y, w, h, 16);
    ctx.fill();
    ctx.restore();
    ctx.save();
    ctx.beginPath();
    roundRect(ctx, x + 3, y + 3, w - 6, h - 6, 14);
    ctx.clip();
    // 水面高光。
    ctx.fillStyle = "rgba(255,255,255,0.16)";
    ctx.fillRect(x, y, w, 8);
    // 摆件。
    const decorX = x + 14;
    const floorY = y + h - 16;
    this.save.tank.decor.forEach((id, i) => {
      const def = DECOR_DEFS.find((d) => d.id === id);
      if (!def) return;
      const dx = decorX + (i % 4) * (w - 28) / 4;
      const dy = floorY - Math.floor(i / 4) * 18;
      ctx.fillStyle = def.color;
      if (id === "kelp") {
        for (let k = 0; k < 3; k += 1) {
          ctx.beginPath();
          ctx.ellipse(dx + k * 8, dy - 18, 4, 18, Math.sin(this.time + i + k) * 0.18, 0, Math.PI * 2);
          ctx.fill();
        }
      } else if (id === "shell") {
        ctx.beginPath();
        ctx.arc(dx + 10, dy - 6, 10, Math.PI, 0);
        ctx.fill();
      } else if (id === "coral") {
        for (let k = 0; k < 4; k += 1) {
          ctx.beginPath();
          ctx.arc(dx + 4 + k * 6, dy - 8 - (k % 2) * 9, 5, 0, Math.PI * 2);
          ctx.fill();
        }
      } else if (id === "lamp") {
        ctx.beginPath();
        ctx.arc(dx + 10, dy - 16, 7, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = "rgba(255,255,220,0.4)";
        ctx.beginPath();
        ctx.arc(dx + 10, dy - 16, 16, 0, Math.PI * 2);
        ctx.fill();
      } else {
        roundRect(ctx, dx, dy - 14, 28, 14, 5);
        ctx.fill();
      }
    });
    // 已解锁的生物缓慢游动。
    const list = unlockedFish(this.save, FISH).slice(0, limit);
    list.forEach((fish, i) => {
      const art = this.images[fish.colorKey];
      const fw = isHighTier(fish.tier)
        ? Math.min(86, fish.displayWidth * 0.32)
        : Math.min(64, fish.displayWidth * 0.36);
      const span = w - fw - 20;
      const dir = i % 2 === 0 ? 1 : -1;
      const travel = (this.time * (14 + i * 2) + i * 61) % span;
      const fx = dir > 0 ? x + 10 + travel : x + 10 + span - travel;
      const rows = Math.max(3, Math.min(5, Math.floor(h / 56)));
      const fy = y + 26 + (i % rows) * ((h - 62) / rows) + Math.sin(this.time * 1.4 + i) * 6;
      ctx.save();
      ctx.translate(fx + fw / 2, fy);
      ctx.scale(dir, 1);
      if (art) {
        const fh = fw * (art.height / art.width);
        ctx.drawImage(art, -fw / 2, -fh / 2, fw, fh);
      } else {
        ctx.fillStyle = "#ffffff";
        ctx.beginPath();
        ctx.ellipse(0, 0, fw / 2, fw / 4, 0, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    });
    if (!list.length) this.text("钓到生物后会自动住进鱼缸", x + w / 2, y + h / 2, 13, "rgba(255,255,255,0.92)", "center", w - 20);
    ctx.restore();
    ctx.strokeStyle = "rgba(255,255,255,0.85)";
    ctx.lineWidth = 2;
    roundRect(ctx, x, y, w, h, 16);
    ctx.stroke();
  }

  // 渔获里程：本项目自绘的「里程碑徽章卡片」版式，不使用任务列表/右侧领取按钮/翻页按键，
  // 避免与审核给出的雷同页面在信息结构、按钮位置和视觉重心上撞车。
  drawHaulMilestones(viewY, viewH) {
    const ctx = this.ctx;
    const groups = [
      { title: "今日渔获", list: DAILY_HAUL_BOUNTIES, accent: "#f6b62f" },
      { title: "探钓里程", list: DEPTH_MILESTONES, accent: "#3a9ec9" },
    ];
    const cardW = 172;
    const cardH = 104;
    const gap = 10;
    const colX = [14, W - 14 - cardW];
    const perRow = 2;
    const groupH = (g) => 34 + Math.ceil(g.list.length / perRow) * (cardH + gap) + 8;
    const contentH = 52 + groups.reduce((sum, g) => sum + groupH(g), 0);
    this.shopViewport(viewY, viewH, contentH, (y) => {
      // 顶部总览：今日可领 + 已达成里程数，视觉重心与「任务列表」完全不同。
      const claimableNow = claimableHauls(this.save, FISH);
      const doneCount = DEPTH_MILESTONES.filter(
        (d) => milestoneProgress(this.save, d, FISH) >= d.target && this.save.tasks.claimed[d.id],
      ).length;
      this.shopPanel(14, y + 6, W - 28, 44, "rgba(255,255,255,0.34)");
      this.text("今日可领", W / 2 - 58, y + 22, 11, "#fff6d2", "center");
      this.text(`${claimableNow.filter((r) => r.kind === "daily").length}`, W / 2 - 58, y + 40, 15, "#fff", "center");
      this.text("达成里程", W / 2 + 58, y + 22, 11, "#fff6d2", "center");
      this.text(`${doneCount}/${DEPTH_MILESTONES.length}`, W / 2 + 58, y + 40, 15, "#fff", "center");
      let cy = y + 58;
      groups.forEach((group) => {
        this.text(group.title, 18, cy + 16, 14, group.accent, "left");
        cy += 26;
        group.list.forEach((def, i) => {
          const cx = colX[i % perRow];
          const ry = cy + Math.floor(i / perRow) * (cardH + gap);
          const value = Math.min(def.target, milestoneProgress(this.save, def, FISH));
          const done = value >= def.target;
          const claimed = !!this.save.tasks.claimed[def.id];
          const tint = claimed ? "rgba(246,182,47,0.32)" : done ? "rgba(111,212,95,0.30)" : "rgba(255,255,255,0.95)";
          this.shopPanel(cx, ry, cardW, cardH, tint);
          // 左上角圆形里程碑徽章：已领取金、可领取绿、未达成灰青。
          const badgeX = cx + 30;
          const badgeY = ry + 28;
          ctx.fillStyle = claimed ? "#f6b62f" : done ? "#6fd45f" : "#9fb2bf";
          ctx.beginPath();
          ctx.arc(badgeX, badgeY, 18, 0, Math.PI * 2);
          ctx.fill();
          this.text(`${value}`, badgeX, badgeY + 4, 12, "#fff", "center");
          this.text(def.name, cx + 56, ry + 22, 13, INK, "left", cardW - 64);
          this.text(`${value}/${def.target}`, cx + 56, ry + 40, 11, done ? "#2f9a6a" : "#5d8ba8", "left", cardW - 64);
          const barX = cx + 14;
          const barW = cardW - 28;
          ctx.fillStyle = "rgba(120,160,185,0.28)";
          roundRect(ctx, barX, ry + 58, barW, 7, 3.5);
          ctx.fill();
          if (value > 0) {
            ctx.fillStyle = claimed ? "#f6b62f" : "#6fd45f";
            roundRect(ctx, barX, ry + 58, Math.max(6, barW * value / def.target), 7, 3.5);
            ctx.fill();
          }
          const status = claimed ? "已领取" : done ? `点卡片领 +${def.coins}` : `距达成 ${def.target - value}`;
          this.text(status, cx + cardW / 2, ry + 86, 11, claimed ? "#a8660c" : done ? "#2f9a6a" : "#5d8ba8", "center", cardW - 16);
          // 整卡热区：点击卡片领取，不再有右侧独立领取按钮。
          if (done && !claimed) this.hit(`claim-${def.id}`, cx, ry, cardW, cardH);
        });
        cy += Math.ceil(group.list.length / perRow) * (cardH + gap) + 8;
      });
    });
  }

  drawBook() {
    const ctx = this.ctx;
    this.drawWarmBackdrop();
    this.drawBubbles();

    const top = this.safeTop();
    this.drawBackButton(12, top + 6);
    this.drawDexTitle(W / 2, top + 26);

    const tabY = top + 50;
    const tabH = 50;
    this.drawDexTabs(tabY, tabH);

    const footerH = 58;
    const footerY = this.H - footerH - 12;
    const viewY = tabY + tabH + 12;
    const viewH = Math.max(40, footerY - 8 - viewY);
    const tab = SEA_TABS.find((item) => item.id === this.bookSea) || SEA_TABS[0];
    const list = sortForBook(fishForSea(tab.id));
    const unlocked = list.filter((fish) => (Number(this.save.caught[fish.id]) || 0) > 0).length;
    this.drawDexGrid(list, viewY, viewH);
    this.drawDexFooter(footerY, footerH, unlocked, list.length);
    if (this.bookMax > 0) {
      const ctx = this.ctx;
      const hintY = footerY - 16;
      ctx.fillStyle = "rgba(6, 42, 72, 0.62)";
      roundRect(ctx, W / 2 - 58, hintY - 10, 116, 20, 10);
      ctx.fill();
      this.text("↑ 上滑看更多", W / 2, hintY, 11, "#eaf8ff", "center");
    }
    if (this.dexDetail) this.drawDexDetail();
  }

  drawDexTitle(cx, cy, title = "海洋图鉴") {
    const ctx = this.ctx;
    const text = title;
    ctx.save();
    ctx.font = `800 27px "PingFang SC", "Microsoft YaHei", sans-serif`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.lineJoin = "round";
    ctx.lineWidth = 7;
    ctx.strokeStyle = "rgba(255, 255, 255, 0.96)";
    ctx.strokeText(text, cx, cy);
    const grad = ctx.createLinearGradient(0, cy - 14, 0, cy + 14);
    grad.addColorStop(0, "#fff2bd");
    grad.addColorStop(0.5, "#ffcf5c");
    grad.addColorStop(1, "#f39a2a");
    ctx.fillStyle = grad;
    ctx.fillText(text, cx, cy);
    ctx.restore();
  }

  /** 图鉴/商店共用的落日暖色背景，和首页同一套霞光与碎光。 */
  drawWarmBackdrop() {
    const ctx = this.ctx;
    const g = ctx.createLinearGradient(0, 0, 0, this.H);
    g.addColorStop(0, "#ffdaa8");
    g.addColorStop(0.28, "#ffbc86");
    g.addColorStop(0.52, "#f5a074");
    g.addColorStop(0.62, "#c9836b");
    g.addColorStop(1, "#4b86ad");
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, W, this.H);
    const sx = W * 0.74;
    const sy = this.H * 0.5;
    ctx.save();
    ctx.globalCompositeOperation = "screen";
    const glow = ctx.createRadialGradient(sx, sy, 4, sx, sy, 150);
    glow.addColorStop(0, "rgba(255,240,190,0.55)");
    glow.addColorStop(0.5, "rgba(255,200,130,0.18)");
    glow.addColorStop(1, "rgba(255,180,120,0)");
    ctx.fillStyle = glow;
    ctx.fillRect(sx - 150, sy - 150, 300, 300);
    for (let i = 0; i < 5; i += 1) {
      const cy = this.H * (0.12 + i * 0.07);
      const drift = (this.time * (2 + i) + i * 97) % (W + 160) - 80;
      ctx.fillStyle = `rgba(255,236,214,${0.05 + i * 0.012})`;
      ctx.beginPath();
      ctx.ellipse(drift, cy, 76, 9 + i * 2, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.beginPath();
      ctx.ellipse(drift + 46, cy + 7, 54, 7, 0, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
    ctx.save();
    ctx.strokeStyle = "rgba(255,236,196,0.22)";
    ctx.lineWidth = 2;
    for (let i = 0; i < 16; i += 1) {
      const x = (i * 47 + Math.sin(this.time + i) * 12) % W;
      const y = this.H * 0.63 + ((i * 29) % (this.H * 0.35));
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(x + 10 + (i % 3) * 6, y);
      ctx.stroke();
    }
    ctx.restore();
  }

  /** 移动端习惯的左上角返回按钮：胶囊玻璃底 + 箭头 + 「返回」。 */
  drawBackButton(x, y) {
    const ctx = this.ctx;
    const w = 82;
    const h = 34;
    ctx.save();
    ctx.shadowColor = "rgba(90,45,15,0.22)";
    ctx.shadowBlur = 8;
    ctx.shadowOffsetY = 2;
    ctx.fillStyle = "rgba(255,255,255,0.94)";
    roundRect(ctx, x, y, w, h, h / 2);
    ctx.fill();
    ctx.restore();
    ctx.strokeStyle = "rgba(255,255,255,0.95)";
    ctx.lineWidth = 1.4;
    roundRect(ctx, x, y, w, h, h / 2);
    ctx.stroke();
    const cy = y + h / 2;
    ctx.strokeStyle = "#e07b3c";
    ctx.lineWidth = 2.4;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.beginPath();
    ctx.moveTo(x + 22, cy - 6);
    ctx.lineTo(x + 15, cy);
    ctx.lineTo(x + 22, cy + 6);
    ctx.stroke();
    this.text("返回", x + 52, cy, 13, "#9a5526", "center", 44);
    this.hit("back", x - 4, y - 6, w + 8, h + 12);
  }

  drawDexClose(x, y, size) {
    const ctx = this.ctx;
    ctx.save();
    ctx.shadowColor = "rgba(20, 80, 140, 0.25)";
    ctx.shadowBlur = 8;
    ctx.shadowOffsetY = 2;
    ctx.fillStyle = "rgba(255,255,255,0.95)";
    ctx.beginPath();
    ctx.arc(x + size / 2, y + size / 2, size / 2, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
    ctx.strokeStyle = "#3f9ad8";
    ctx.lineWidth = 2.6;
    ctx.lineCap = "round";
    const c = size / 2;
    const s = 6;
    ctx.beginPath();
    ctx.moveTo(x + c - s, y + c - s);
    ctx.lineTo(x + c + s, y + c + s);
    ctx.moveTo(x + c + s, y + c - s);
    ctx.lineTo(x + c - s, y + c + s);
    ctx.stroke();
    this.hit("back", x - 6, y - 6, size + 12, size + 12);
  }

  drawDexTabs(y, h) {
    const gap = 6;
    const pad = 12;
    const tabW = (W - pad * 2 - gap * (SEA_TABS.length - 1)) / SEA_TABS.length;
    const ctx = this.ctx;
    SEA_TABS.forEach((tab, index) => {
      const x = pad + index * (tabW + gap);
      const list = fishForSea(tab.id);
      const got = list.filter((fish) => (Number(this.save.caught[fish.id]) || 0) > 0).length;
      const selected = tab.id === this.bookSea;
      ctx.save();
      if (selected) {
        ctx.shadowColor = "rgba(16, 74, 120, 0.28)";
        ctx.shadowBlur = 10;
        ctx.shadowOffsetY = 3;
      }
      ctx.fillStyle = selected ? "rgba(255,255,255,0.97)" : "rgba(255,255,255,0.4)";
      roundRect(ctx, x, y, tabW, h, 14);
      ctx.fill();
      ctx.restore();
      if (selected) {
        ctx.strokeStyle = "#7ec8f0";
        ctx.lineWidth = 2;
        roundRect(ctx, x, y, tabW, h, 14);
        ctx.stroke();
      }
      // 计数改成与外层卡片同组边距的细胶囊，不再用突出的圆形选中点。
      const badgePad = 6;
      const badgeX = x + badgePad;
      const badgeW = tabW - badgePad * 2;
      const badgeY = y + 7;
      const badgeH = 15;
      ctx.fillStyle = selected ? "rgba(255,245,220,0.96)" : "rgba(255,255,255,0.58)";
      roundRect(ctx, badgeX, badgeY, badgeW, badgeH, 6);
      ctx.fill();
      if (selected) {
        ctx.strokeStyle = "rgba(111,178,218,0.55)";
        ctx.lineWidth = 1;
        roundRect(ctx, badgeX + 0.5, badgeY + 0.5, badgeW - 1, badgeH - 1, 6);
        ctx.stroke();
      }
      const label = `${got}/${list.length}`;
      this.text(label, badgeX + badgeW / 2, badgeY + badgeH / 2 + 0.5, 9.5,
        selected ? "#2f8a5c" : "#3d6f8e", "center", badgeW - 4);
      this.text(tab.name, x + tabW / 2, y + h - 13, 10.5, selected ? INK : "#3d6f8e", "center", tabW - 6);
      this.hit(`sea-${tab.id}`, x, y, tabW, h);
    });
  }

  drawDexGrid(list, viewY, viewH) {
    const ctx = this.ctx;
    const cols = 3;
    const gap = 10;
    const pad = 14;
    const cardW = (W - pad * 2 - gap * (cols - 1)) / cols;
    const cardH = cardW * 1.3;
    const rows = Math.ceil(list.length / cols);
    const contentH = rows * (cardH + gap) + 4;
    this.bookMax = Math.max(0, contentH - viewH);
    this.bookScroll = clamp(this.bookScroll, 0, this.bookMax);
    ctx.save();
    ctx.beginPath();
    ctx.rect(0, viewY, W, viewH);
    ctx.clip();
    list.forEach((fish, index) => {
      const col = index % cols;
      const row = Math.floor(index / cols);
      const x = pad + col * (cardW + gap);
      const y = viewY + row * (cardH + gap) - this.bookScroll;
      if (y > viewY + viewH || y + cardH < viewY) return;
      this.drawDexCard(fish, x, y, cardW, cardH);
      // 命中区必须和裁剪后的可见区一致：滚上去的卡片不能盖住页签。
      // 否则点页签会命中卡片，弹出图鉴详情（滚动后最常见的误触）。
      const top = Math.max(y, viewY);
      const bottom = Math.min(y + cardH, viewY + viewH);
      if (bottom > top) this.hit(`dex-${fish.id}`, x, top, cardW, bottom - top);
    });
    ctx.restore();
  }

  drawDexCard(fish, x, y, w, h) {
    const ctx = this.ctx;
    const caught = Number(this.save.caught[fish.id]) || 0;
    const unlocked = caught > 0;
    const legend = isHighTier(fish.tier);
    ctx.save();
    ctx.shadowColor = "rgba(20, 80, 140, 0.18)";
    ctx.shadowBlur = 8;
    ctx.shadowOffsetY = 3;
    const frame = DEX_FRAMES.find((f) => f.id === this.save.dexFrame) || DEX_FRAMES[0];
    ctx.fillStyle = unlocked ? frame.color : "rgba(224, 235, 243, 0.97)";
    roundRect(ctx, x, y, w, h, 14);
    ctx.fill();
    ctx.restore();
    if (legend) {
      ctx.strokeStyle = unlocked ? (fish.tier === "myth" ? "#ff8ac4" : "#d083ff") : "#c3a5d8";
      ctx.lineWidth = 2;
      roundRect(ctx, x + 1, y + 1, w - 2, h - 2, 14);
      ctx.stroke();
    }

    // 水深角标独占顶部一行，不与生物图或名字重叠。
    const depthLabel = fish.depth || "";
    if (depthLabel) {
      const dw = Math.min(w - 34, this.measure(depthLabel, 9.5) + 12);
      const dx = x + (w - dw) / 2;
      const dy = y + 6;
      ctx.fillStyle = unlocked ? "rgba(74, 166, 255, 0.18)" : "rgba(120, 150, 175, 0.2)";
      roundRect(ctx, dx, dy, dw, 15, 7.5);
      ctx.fill();
      this.text(depthLabel, x + w / 2, dy + 7.5, 9.5, unlocked ? "#2f7fbf" : "#8098a8", "center", dw - 6);
    }
    // 稀有度分类标记：所有生物都标注（普通/高级/稀有/传说/神话），用各档统一配色。
    {
      const tone = TIER_COLORS[fish.tier] || TIER_COLORS.small;
      const label = TIER_LABEL[fish.tier] || "普通";
      ctx.fillStyle = unlocked ? tone.main : "#b9c7d0";
      roundRect(ctx, x + w - 32, y + 6, 26, 15, 7.5);
      ctx.fill();
      this.text(label, x + w - 19, y + 13.5, 9, "#fff", "center", 23);
    }

    // 图片区：固定上边界和下边界，名字不会压在图案上。
    const artTop = y + 26;
    const artBottom = y + h - 50;
    const artH = Math.max(20, artBottom - artTop);
    const art = this.images[unlocked ? fish.colorKey : fish.silKey];
    if (art) {
      const maxW = w - 16;
      const scale = Math.min(maxW / art.width, artH / art.height);
      const aw = art.width * scale;
      const ah = art.height * scale;
      ctx.drawImage(art, x + (w - aw) / 2, artTop + (artH - ah) / 2, aw, ah);
    } else {
      ctx.fillStyle = "rgba(150, 175, 190, 0.3)";
      roundRect(ctx, x + w * 0.24, artTop + artH * 0.2, w * 0.52, artH * 0.6, 8);
      ctx.fill();
    }

    // 名字条：未解锁也显示真实名字，灰剪影给大致样貌。
    const nameY = y + h - 39;
    ctx.fillStyle = unlocked ? "rgba(255,255,255,0.88)" : "rgba(255,255,255,0.66)";
    roundRect(ctx, x + 5, nameY - 11, w - 10, 21, 8);
    ctx.fill();
    this.text(fish.name, x + w / 2, nameY, 12, unlocked ? CARD_INK : LOCKED_INK, "center", w - 16);

    // 底部一行：稀有度+金币 / 未解锁提示。
    const by = y + h - 13;
    if (unlocked) {
      const tierColor = (TIER_COLORS[fish.tier] || TIER_COLORS.small).main;
      ctx.fillStyle = tierColor;
      ctx.beginPath();
      ctx.arc(x + 14, by, 3.5, 0, Math.PI * 2);
      ctx.fill();
      this.text(TIER_LABEL[fish.tier] || "普通", x + 22, by, 10, "#7a94a6", "left", w * 0.44);
      // 先量数字宽度再排布：金币图标始终在左、数字紧跟其后并留出固定间距。
      // 三位数不会再把 11px 数字挤进 13px 图标里造成重叠。
      const coin = this.images.coin;
      const label = String(fish.coins);
      const iconSize = 13;
      const gapPx = 5;
      const numberW = Math.max(18, this.measure(label, 11));
      const groupX = x + w - 10 - iconSize - gapPx - numberW;
      if (coin) ctx.drawImage(coin, groupX, by - 7, iconSize, iconSize);
      this.text(label, groupX + iconSize + gapPx, by, 11, "#c47a12", "left", numberW + 2);
    } else {
      this.text("未解锁 · 去钓它", x + w / 2, by, 10, "#9db2c0", "center", w - 12);
    }
  }

  drawDexFooter(y, h, unlocked, total) {
    const ctx = this.ctx;
    const x = 12;
    const w = W - 24;
    ctx.save();
    ctx.shadowColor = "rgba(16, 74, 120, 0.22)";
    ctx.shadowBlur = 10;
    ctx.shadowOffsetY = 3;
    ctx.fillStyle = "rgba(255,255,255,0.95)";
    roundRect(ctx, x, y, w, h, h / 2);
    ctx.fill();
    ctx.restore();
    ctx.strokeStyle = "#8ed0f2";
    ctx.lineWidth = 2;
    roundRect(ctx, x, y, w, h, h / 2);
    ctx.stroke();

    // 小书本图标
    const bx = x + 16;
    const by = y + h / 2 - 11;
    ctx.fillStyle = "#ffe08a";
    roundRect(ctx, bx, by, 12, 22, 3);
    ctx.fill();
    roundRect(ctx, bx + 13, by, 12, 22, 3);
    ctx.fill();
    ctx.strokeStyle = "#d99b2c";
    ctx.lineWidth = 1.6;
    roundRect(ctx, bx, by, 12, 22, 3);
    ctx.stroke();
    roundRect(ctx, bx + 13, by, 12, 22, 3);
    ctx.stroke();

    this.text(`已解锁 ${unlocked}/${total}`, x + 52, y + h / 2, 14, INK, "left");
    const barX = x + 150;
    const barW = w - 166;
    const barY = y + h / 2 - 6;
    const barH = 12;
    ctx.fillStyle = "#e4f6ec";
    roundRect(ctx, barX, barY, barW, barH, barH / 2);
    ctx.fill();
    const ratio = total > 0 ? unlocked / total : 0;
    if (ratio > 0) {
      const grad = ctx.createLinearGradient(barX, 0, barX + barW, 0);
      grad.addColorStop(0, "#8ee06a");
      grad.addColorStop(1, "#3fc46f");
      ctx.fillStyle = grad;
      roundRect(ctx, barX, barY, Math.max(barH, barW * ratio), barH, barH / 2);
      ctx.fill();
    }
    ctx.strokeStyle = "rgba(255,255,255,0.9)";
    ctx.lineWidth = 1.5;
    roundRect(ctx, barX, barY, barW, barH, barH / 2);
    ctx.stroke();
  }

  /** 点击图鉴卡后的科普详情：解锁后显示真实样貌和介绍，未解锁显示灰剪影和线索。 */
  drawDexDetail() {
    const ctx = this.ctx;
    const fish = this.dexDetail;
    const caught = Number(this.save.caught[fish.id]) || 0;
    const unlocked = caught > 0;

    ctx.fillStyle = "rgba(3, 18, 36, 0.62)";
    ctx.fillRect(0, 0, W, this.H);
    this.hit("dex-close", 0, 0, W, this.H);

    const pw = W - 44;
    const ph = Math.min(this.H - 60, 470);
    const x = (W - pw) / 2;
    const y = (this.H - ph) / 2;
    ctx.save();
    ctx.shadowColor = "rgba(4, 26, 46, 0.4)";
    ctx.shadowBlur = 18;
    ctx.shadowOffsetY = 6;
    ctx.fillStyle = "#fffaf0";
    roundRect(ctx, x, y, pw, ph, 20);
    ctx.fill();
    ctx.restore();
    ctx.strokeStyle = "#f0c96a";
    ctx.lineWidth = 2.5;
    roundRect(ctx, x, y, pw, ph, 20);
    ctx.stroke();

    // 右上角关闭按钮。
    const cxs = x + pw - 30;
    const cys = y + 30;
    ctx.fillStyle = "#eef4f8";
    ctx.beginPath();
    ctx.arc(cxs, cys, 16, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = "#8fb6cf";
    ctx.lineWidth = 2.2;
    ctx.lineCap = "round";
    ctx.beginPath();
    ctx.moveTo(cxs - 6, cys - 6);
    ctx.lineTo(cxs + 6, cys + 6);
    ctx.moveTo(cxs + 6, cys - 6);
    ctx.lineTo(cxs - 6, cys + 6);
    ctx.stroke();
    this.hit("dex-close", cxs - 20, cys - 20, 40, 40);

    const sea = SEA_INFO[fish.sea];
    // 顶部彩色标题条。
    const headH = 42;
    const grad = ctx.createLinearGradient(x, y, x + pw, y);
    grad.addColorStop(0, sea.tint);
    grad.addColorStop(1, "#2f9bd4");
    ctx.save();
    ctx.beginPath();
    roundRect(ctx, x, y, pw, ph, 20);
    ctx.clip();
    ctx.fillStyle = grad;
    ctx.fillRect(x, y, pw, headH);
    ctx.restore();
    this.text(fish.name, x + 18, y + headH / 2, 19, "#fffdf5", "left", pw - 90);

    // 生物大图（解锁彩色 / 未解锁灰剪影）。
    const artY = y + headH + 12;
    const artBoxH = 168;
    ctx.save();
    ctx.fillStyle = "rgba(222, 238, 248, 0.75)";
    roundRect(ctx, x + 18, artY, pw - 36, artBoxH, 14);
    ctx.fill();
    ctx.restore();
    const art = this.images[unlocked ? fish.colorKey : fish.silKey];
    if (art) {
      const maxW = (pw - 70) * 0.92;
      const aw = Math.min(maxW, art.width);
      const ah = Math.min(artBoxH - 34, aw * (art.height / art.width));
      const finalW = Math.min(aw, ah * (art.width / art.height));
      ctx.drawImage(art, x + pw / 2 - finalW / 2, artY + 4 + (artBoxH - 30 - ah) / 2, finalW, ah);
    }
    // 水深 + 体型角标：独立占据图片框底部一行，不压在生物剪影上。
    const sizeTag = `${fish.depth} · ${fish.bodyName}`;
    const dw = this.measure(sizeTag, 11) + 18;
    ctx.fillStyle = "rgba(255,255,255,0.9)";
    roundRect(ctx, x + pw / 2 - dw / 2, artY + artBoxH - 22, dw, 17, 8.5);
    ctx.fill();
    this.text(sizeTag, x + pw / 2, artY + artBoxH - 13, 11, unlocked ? "#2f7fbf" : "#7d94a4", "center");

    // 信息行：稀有度 / 金币 / 出现海域。
    let cy = artY + artBoxH + 16;
    const tierColor = (TIER_COLORS[fish.tier] || TIER_COLORS.small).main;
    const tierText = unlocked ? (TIER_LABEL[fish.tier] || "普通") : "稀有度未知";
    this.text(tierText, x + 20, cy, 12, unlocked ? tierColor : "#9db2c0", "left");
    if (unlocked) {
      const coin = this.images.coin;
      const cx = x + pw - 26;
      if (coin) ctx.drawImage(coin, cx - 54, cy - 9, 18, 18);
      this.text(String(fish.coins), cx - 30, cy, 13, "#c47a12", "left", 60);
    }
    cy += 18;
    this.text(`栖息海域：${sea.name} · ${sea.depth}`, x + 20, cy, 12, "#5d8ba8", "left", pw - 40);
    cy += 17;
    this.text(`海洋分层：${fish.zone}`, x + 20, cy, 11, "#5d8ba8", "left", pw - 40);
    cy += 17;
    this.text(`主要分布：${fish.region}`, x + 20, cy, 11, "#5d8ba8", "left", pw - 40);
    cy += 17;
    this.text(`已钓获 ${caught} 条`, x + 20, cy, 11, "#5d8ba8", "left", pw - 40);

    // 科普说明：解锁后显示完整介绍，未解锁给出探索线索。
    cy += 20;
    const infoY = cy;
    const infoH = Math.max(52, y + ph - 64 - infoY);
    ctx.fillStyle = "rgba(236, 246, 252, 0.95)";
    roundRect(ctx, x + 18, infoY, pw - 36, infoH, 12);
    ctx.fill();
    const blurb = unlocked
      ? fish.desc
      : `还没钓到它。它属于${fish.zone}，常见于${fish.depth}的${sea.name}，去这一带试试运气吧！`;
    this.wrapText(blurb, x + 30, infoY + 12, pw - 60, 16, 12, unlocked ? "#24506a" : "#5f7f95");

    // 底部按钮：去钓它 / 继续钓鱼。
    const btnW = pw - 60;
    const btnY = y + ph - 56;
    const goGrad = ctx.createLinearGradient(0, btnY, 0, btnY + 38);
    goGrad.addColorStop(0, "#ffd775");
    goGrad.addColorStop(0.55, "#f9a733");
    goGrad.addColorStop(1, "#ee8624");
    ctx.fillStyle = goGrad;
    roundRect(ctx, x + 30, btnY, btnW, 38, 19);
    ctx.fill();
    ctx.strokeStyle = "rgba(255,255,255,0.85)";
    ctx.lineWidth = 1.4;
    roundRect(ctx, x + 30, btnY, btnW, 38, 19);
    ctx.stroke();
    this.text(unlocked ? "去这片海域再钓一条" : "去钓它！", x + pw / 2, btnY + 19, 15, "#fffdf6", "center", btnW - 20);
    this.hit("dex-go", x + 30, btnY, btnW, 38);
  }

  /** 按行宽折行绘制多段中文说明。 */
  wrapText(value, x, y, maxWidth, lineHeight, size, color) {
    const ctx = this.ctx;
    ctx.save();
    ctx.font = `600 ${size}px "PingFang SC", "Microsoft YaHei", sans-serif`;
    ctx.fillStyle = color;
    ctx.textAlign = "left";
    ctx.textBaseline = "top";
    let line = "";
    let row = 0;
    for (const ch of String(value)) {
      const test = line + ch;
      if (ctx.measureText(test).width > maxWidth && line) {
        ctx.fillText(line, x, y + row * lineHeight);
        row += 1;
        line = ch;
      } else {
        line = test;
      }
    }
    if (line) ctx.fillText(line, x, y + row * lineHeight);
    ctx.restore();
  }

  /** 从图鉴详情跳到对应海域关卡并开始一局。 */
  goCatchFish(fish) {
    const level = seaStartLevel(fish.sea);
    this.dexDetail = null;
    if (!isLevelOpen(this.save.cleared, level)) {
      this.showToast("先通关前面的海域才能来这里");
      playClick();
      return;
    }
    this.save.selected = level;
    this.persist();
    this.screen = "sea";
    this.popup = null;
    this.beginLevel(false);
    playClick();
  }

  drawSea() {
    const ctx = this.ctx;
    // 断竿/脱钩的全屏震动不再施加到整个水下场景：过去这里 translate(kick,0)
    // 把背景全景、气泡、所有背景鱼和咬钩鱼一起水平晃 ±7px，用户看到"鱼挣扎时
    // 背景生物跟着一起抖"，非常假。断竿反馈由 flash 白闪、snapFx 断口回弹、
    // vibrate 和收线轨道抖动承担；水下世界本身必须保持稳定。
    ctx.save();
    if (this.view === "above") {
      this.safeDraw(() => this.drawAboveWater());
      // 上鱼末段切回水面：钩、线和咬着钩的鱼要一直画到结算卡出现。
      if (this.phase === "landing" && this.hook && this.hooked) {
        // 出水后钩要压在鱼嘴前面，才看得出是被钓上来的，而不是鱼贴在线旁。
        this.safeDraw(() => this.drawHookedFish());
        this.safeDraw(() => this.drawLineAndHook());
        this.safeDraw(() => this.drawLanding());
      }
    } else {
      // 先用当前海域的水色兜底：即使某张背景贴图没加载/加载失败，
      // 也不会只剩容器底色，看起来像整屏坏掉。
      // 水下 360° 环视：宽幅全景带横向循环滚动 + 海域色调叠加做纵深。
      this.safeDraw(() => this.drawUnderwaterPanorama());
      this.safeDraw(() => this.drawBubbles());
      this.safeDraw(() => this.drawDescentMotes());
      // 鱼饵余光一律画在鱼群之前：咬钩后鱼（尤其龙虾/水母这类大个体）贴着钩，
      // 若把光点画在鱼之上就会糊住生物的脸和身体，看起来像被遮挡。
      // 鱼游过光层仍然成立，只是闪光不会再压到生物身上。
      const attractBehindFish = true;
      if (attractBehindFish) this.safeDraw(() => this.drawBaitFx());
      // 水下只画视野内的鱼：世界带比屏幕宽，转头时别的方向的鱼在带子上但不在视野。
      const visible = this.fish.filter((fish) => fish.approaching || this.lookIsVisible(fish.worldX ?? fish.x));
      const ordered = visible.sort((a, b) => a.y - b.y);
      // 鱼活在世界固定水层：撒鱼时不加实时相机补偿（见 makeFish），绘制时按
      // descentCam 做等幅视差（FISH_PARALLAX=2.0，行程覆盖整屏）。
      // 镜头下沉，鱼相对屏幕【向上】连续掠过并从上边缘退出；镜头上浮，鱼相对
      // 【向下】从下边缘退出——与钩子升降严格联动、方向相反的互相动态过程。
      // 换层不再有额外退场位移：鱼全程只随视差匀速穿屏，消失时机 = 真正游出边缘。
      // 咬钩鱼（approaching）不加视差：它要准确游到钩子位置，钩子本身不受视差。
      const fishScroll = (this.descentCam || 0) * FISH_PARALLAX;
      for (const fish of ordered) {
        // 绘制坐标以 worldX 为唯一真源，每帧重新投影。
        // 鱼同时带 fish.x（屏幕坐标缓存）与 worldX（世界带逻辑坐标）；水面/水下
        // 两套巡游分支、视角切换、entryGlide 会在不同帧更新其中之一，偶尔让
        // fish.x 落后于 worldX（实测水面分支累加 x 而 worldX 停在旧值）。绘制若
        // 直接用陈旧 fish.x，鱼就会在下一帧被拉回投影处——玩家看到"游着的鱼
        // 突然瞬移一段距离"。咬钩中的鱼由贝塞尔独立控制 fish.x，必须跳过。
        if (fish.worldX != null && !fish.approaching && fish.swallowT === undefined) {
          fish.x = this.lookScreenX(fish.worldX);
        }
        // 外层 alpha 统一管理（layerFade 目前恒为 1，保留字段便于将来做软过渡）。
        ctx.save();
        ctx.globalAlpha *= fish.layerFade ?? 1;
        // 咬钩/收线时，钩边上的背景鱼让位：否则海马、水母之类会压在咬钩生物身上，
        // 看起来像咬钩的鱼被挡住。淡出而不是瞬移，鱼群仍然自然。
        if ((this.phase === "bite" || this.phase === "tug") && this.hook && !fish.approaching) {
          const near = Math.hypot((fish.x - this.hook.x) * 0.8, fish.y - this.hook.y);
          if (near < 190) ctx.globalAlpha *= clamp((near - 78) / 112, 0, 1);
        }
        // 纯视差平移：只有分层常驻鱼（layerCompensated，y 是世界水层坐标）才跟着
        // 镜头视差穿屏。饵鱼/水面残留等非分层鱼的 y 本就是屏幕坐标，若也减 fishScroll
        // 会被整体拽到屏幕上方之外——这正是"目标区空空没鱼"的根因之一。
        if (fishScroll > 0 && fish.layerCompensated && !fish.approaching) {
          // 裁剪框必须在【屏幕坐标系】里建立，再平移去画鱼。
          // 之前写成"先 translate 再 rect/clip"，裁剪框会跟着鱼一起上移：
          // 下潜到底 fishScroll≈700 时，框的下边缘从 H+260 移到屏幕 y≈253，
          // 鱼身被一条笔直的水平线切掉，只剩背鳍露在外面——就是"鱼被遮挡"的根因。
          // 顺序反过来后，框固定在屏幕外扩一圈的位置，只裁掉真正跑出画面的部分。
          const margin = 260;
          ctx.beginPath();
          ctx.rect(-margin, -margin, W + margin * 2, this.H + margin * 2);
          ctx.clip();
          ctx.translate(0, -fishScroll);
        }
        this.safeDraw(() => this.drawSwimmer(fish));
        ctx.restore();
      }
      // 捕食者追的是水下鱼群，y 已改成世界水柱坐标，同样要随镜头视差反向穿屏。
      if (this.predation && this.predation.active) {
        ctx.save();
        if (fishScroll > 0) {
          // 同水下鱼：先在屏幕坐标建裁剪框，再做视差平移。
          // 反过来的话框会跟着捕食者上移，把它横向切掉半截。
          const margin = 260;
          ctx.beginPath();
          ctx.rect(-margin, -margin, W + margin * 2, this.H + margin * 2);
          ctx.clip();
          ctx.translate(0, -fishScroll);
        }
        this.safeDraw(() => this.drawPredator(this.predation));
        ctx.restore();
      }
      this.safeDraw(() => this.drawEscaping());
      if (this.dropTrail.length) this.safeDraw(() => this.drawDropTrail());
      // 咬钩阶段绘制顺序按生物类型分流：
      // - 普通鱼（嘴咬钩）：线终点落在嘴尖，必须【先画鱼、后画线】才看得见线叼在嘴里；
      //   若线先画，鱼身会把线的末段整段盖掉，看着像线停在头顶、中间空一截没咬住。
      // - 抓钩生物（章鱼/乌贼/水母/人鱼等用身体而非嘴咬钩）：线终点在身体内部，
      //   必须【先画线、后画生物】让身体盖住线，读作线没入生物体内；否则线画在脸上，
      //   从两眼之间一直穿到触手，像把生物串起来，非常假。
      // landing 的水下上升段同样藏钩：抓钩生物仍需先线后鱼，线末端才不会画到脸上；
      // 真正出水（aboveSurface）后钩重新露出，两种类型都走先鱼后线。
      const bodyTuck = this.hookedGrabber() && (
        this.phase === "bite" || this.phase === "tug"
        || (this.phase === "landing" && !this.landing?.aboveSurface)
      );
      const biteActive = (this.phase === "bite" || this.phase === "tug" || this.phase === "landing")
        && this.hooked && this.hook;
      const lineActive = this.hook
        && ["casting", "dropping", "waiting", "bite", "tug", "reeling", "landing"].includes(this.phase);
      if (bodyTuck) {
        if (lineActive) this.safeDraw(() => this.drawLineAndHook());
        if (biteActive) this.safeDraw(() => this.drawHookedFish());
      } else {
        if (biteActive) this.safeDraw(() => this.drawHookedFish());
        if (lineActive) this.safeDraw(() => this.drawLineAndHook());
      }
      // 不画右侧深度尺：尺上米数跟着钩飞快变化，但常驻生物钉在各自水层不动，
      // 两个信号互相矛盾（"深度一直在涨，鱼却停在原地"），直接去掉避免误会。
      if (this.phase === "landing" && this.landing) this.safeDraw(() => this.drawLanding());
      // 水下视角同样要有安慰/提示气泡：鱼溜走、脱钩、等待时不再是一片空钩没反馈。
      this.safeDraw(() => this.drawUnderwaterReaction());
    }
    if (this.ripple) this.safeDraw(() => this.drawRipple());
    if (this.castSplash) this.safeDraw(() => this.drawCastSplash());
    ctx.restore();
    if (this.flash > 0) {
      ctx.fillStyle = `rgba(255,255,255,${0.65 * (this.flash / 0.28)})`;
      ctx.fillRect(0, 0, W, this.H);
    }
    this.safeDraw(() => this.drawHud());
    // 鱼竿始终待在操作按钮的下层：drawSunsetScene 里先画竿、这里再画 HUD，
    // 按钮自然盖在竿的握把上方。挥竿/抛线全程都不把竿叠加到面板之上，
    // 避免竿（尤其握把起点）压住"按住收线"按钮。
    if (this.phase === "bite") this.safeDraw(() => this.drawBiteBanner());
  }

  /**
   * 水下 360° 环视背景：宽幅全景带横向循环平铺，lookX 决定朝向。
   * 三层视差——全景带（主体，最慢）、光柱（中速）、气泡/鱼群（各自独立运动，最快）——
   * 让左右拖动像真的转头看四周，而不是把一张平图拖走。
   */
  /** 当前水下镜头的纵向深度比例 0~1：由钩子真实下潜量驱动，没下钩时停在中层。 */
  underwaterDepthRatio() {
    // 加长水柱模式：深度比例按放大后的 dropSpan 归一化，保证任意海域走完仍是 0→1，
    // 分层换景、变暗、浅水淡出都按真实进度推进，而不是被提前摊薄到 1。
    const maxDrop = Math.max(1, this.longDive ? this.dropSpan : (this.H - 232) - (this.waterTop() - 18));
    const drop = this.descentCam || 0;
    if (!this.hook && drop <= 0) return 0.28;
    return clamp(drop / maxDrop, 0, 1);
  }

  /** 入水浅水层混合比例：下潜流程中从 1 淡出到 0，手动切水下不叠加。 */
  shallowBlend() {
    const dropping = this.hook && ["dropping", "waiting", "bite", "tug", "reeling", "landing"].includes(this.phase);
    if (!dropping) return 0;
    // 旧版 0.36 让浅水一下就退场，幽暗海沟像是"入水就到海沟"。
    // 放宽到 0.55：浅水/中层有肉眼可见的一段路程，才接得上深海生态。
    return clamp(1 - this.underwaterDepthRatio() / 0.55, 0, 1);
  }

  /**
   * 下潜全景的放大倍数：决定整幅海景纵向能滚多远。
   * 幽暗海沟水柱极深，若沿用浅海的 2.35，滚一屏就到底、失去纵深；
   * 放到 3.15 让整条峡谷真的从上缘掠到下缘，配合更长的下潜时间才有"极深"感。
   */
  descentZoom(sea) {
    return sea === "glow" ? 3.15 : sea === "abyss" ? 2.7 : 2.35;
  }

  drawUnderwaterPanorama() {
    const ctx = this.ctx;
    const sea = this.levelDef?.sea;
    const seaInfo = SEA_INFO[sea];
    const tint = seaInfo?.tint || "#2ec6ea";
    // 海域底色兜底。
    const fallback = ctx.createLinearGradient(0, 0, 0, this.H);
    fallback.addColorStop(0, tint);
    fallback.addColorStop(1, "#082e4d");
    ctx.fillStyle = fallback;
    ctx.fillRect(0, 0, W, this.H);

    const depth = this.underwaterDepthRatio();
    const diving = this.hook && ["dropping", "waiting", "bite", "tug", "landing"].includes(this.phase);
    // 画一张全景：横向循环三份无缝平铺，相邻两份各多画 1px 消除小数偏移拼缝。
    const drawPano = (key, zoom, localDepth, alpha) => {
      const pano = this.images[key] || this.images.pano_under;
      if (!pano?.width || alpha <= 0.01) return;
      const f = panoramaScroll(this.lookX, pano.width, pano.height, W, this.H, zoom, 0, localDepth);
      ctx.save();
      ctx.globalAlpha = alpha;
      for (let k = -1; k <= 1; k += 1) {
        const x = f.ox + k * f.period;
        ctx.drawImage(pano, x, f.oy, f.dw + 1, f.dh);
      }
      ctx.restore();
    };

    if (diving) {
      // 背景跟着鱼群一起分层：浅/中/深三层用不同海域的水下全景，
      // 层边界交叠淡入淡出，层内各自滚一遍完整峡谷。
      // 这样幽暗海沟只有沉到最底层才出现，浅水层之后先是深渊、再到沟底。
      const segments = backgroundSegments(sea, depth);
      segments.forEach((seg) => {
        if (seg.weight <= 0.01) return;
        const zoom = this.descentZoom(seg.sea);
        // 用 scrollDepth 而非段内进度：浅/中段只滚全景的开阔水域部分，
        // 避免把图底部自带的白沙/礁石海床带进中层交界；只有最后一段滚到沟底。
        drawPano(SEA_INFO[seg.sea]?.pano, zoom, seg.scrollDepth, seg.weight);
      });
    } else {
      // 手动切水下（无下钩流程）仍看本海域原生全景，不叠加浅水过渡。
      drawPano(seaInfo?.pano, this.descentZoom(sea), depth, 1);
    }

    // 海域色调：浅海偏青、珊瑚偏暖、深海偏紫，低透明度叠加保留全景细节。
    // 幽暗海沟全景本身已是深蓝黑水彩，tint 只做极轻统一；
    // 若沿用旧紫粉图时代的 0.34 亮紫覆盖，会把深蓝图染回紫粉、并冲淡峡壁细节。
    const tintAlpha = (sea === "glow" ? 0.06
      : sea === "coral" ? 0.2
        : (sea === "deep" || sea === "abyss") ? 0.34 : 0.12) * (1 - depth * 0.5);
    ctx.save();
    ctx.globalAlpha = tintAlpha;
    ctx.fillStyle = tint;
    ctx.fillRect(0, 0, W, this.H);
    ctx.restore();
    // 深度衰减：水面明亮，越往下越暗。浅海/珊瑚海床还有余光，
    // 幽暗海沟到了深处几乎全黑，只留下生物自身的微光。
    const darkMax = sea === "glow" || sea === "abyss" ? 0.74
      : sea === "deep" ? 0.6 : 0.42;
    if (depth > 0) {
      ctx.fillStyle = `rgba(2,7,20,${(depth * darkMax).toFixed(3)})`;
      ctx.fillRect(0, 0, W, this.H);
    }
    // 中景光柱：随 lookX 以略快速度平移，制造纵深。
    this.drawUnderwaterRays();
    // 上下暗角：顶部亮、底部深，强化"往深处看"的空间感。
    const vign = ctx.createLinearGradient(0, 0, 0, this.H);
    vign.addColorStop(0, "rgba(4,26,48,0.06)");
    vign.addColorStop(0.62, "rgba(4,26,48,0)");
    vign.addColorStop(1, `rgba(4,20,40,${(0.34 + depth * 0.3).toFixed(3)})`);
    ctx.fillStyle = vign;
    ctx.fillRect(0, 0, W, this.H);
  }

  /** 环视时的中景光柱：几道倾斜光束随 lookX 视差平移，慢速呼吸。 */
  drawUnderwaterRays() {
    const ctx = this.ctx;
    const drift = this.lookX * 44;
    // 镜头下沉时，光柱的起点/终点跟着上移，能直观看到"往下掉"。
    const scroll = (this.descentCam || 0) * 0.22;
    // 阳光随深度衰减：水面明亮，越深光柱越弱，深处几乎只剩生物微光。
    const light = 1 - this.underwaterDepthRatio() * 0.9;
    ctx.save();
    ctx.globalCompositeOperation = "screen";
    for (let i = 0; i < 4; i += 1) {
      const x = ((i * 108 + drift + 40) % (W + 160)) - 80;
      const sway = Math.sin(this.time * 0.5 + i) * 10;
      const y0 = -scroll % (this.H + 120);
      const g = ctx.createLinearGradient(x, y0, x + 46, y0 + this.H * 0.82);
      g.addColorStop(0, `rgba(210,248,255,${(0.16 * light).toFixed(3)})`);
      g.addColorStop(1, "rgba(210,248,255,0)");
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.moveTo(x - 26 + sway, y0);
      ctx.lineTo(x + 30 + sway, y0);
      ctx.lineTo(x + 92 + sway, y0 + this.H * 0.82);
      ctx.lineTo(x - 8 + sway, y0 + this.H * 0.82);
      ctx.closePath();
      ctx.fill();
      if (scroll > 0) {
        ctx.beginPath();
        ctx.moveTo(x - 26 + sway, y0 + this.H + 120);
        ctx.lineTo(x + 30 + sway, y0 + this.H + 120);
        ctx.lineTo(x + 92 + sway, y0 + this.H * 1.82 + 120);
        ctx.lineTo(x - 8 + sway, y0 + this.H * 1.82 + 120);
        ctx.closePath();
        ctx.fill();
      }
    }
    ctx.restore();
  }

  /** 下沉速度线：一颗颗向上掠过的悬浮微粒，让下坠感肉眼可见。 */
  drawDescentMotes() {
    if (this.phase !== "dropping" || !this.descentMotes.length) return;
    const ctx = this.ctx;
    ctx.save();
    ctx.lineCap = "round";
    for (const mote of this.descentMotes) {
      const a = clamp((mote.y + 40) / 90, 0, 1) * clamp((this.H + 60 - mote.y) / 90, 0, 1);
      if (a <= 0) continue;
      ctx.globalAlpha = a * 0.34;
      ctx.strokeStyle = "rgba(198,236,255,0.85)";
      ctx.lineWidth = mote.r;
      ctx.beginPath();
      ctx.moveTo(mote.x, mote.y);
      ctx.lineTo(mote.x + mote.r * 0.3, mote.y - mote.len);
      ctx.stroke();
    }
    ctx.restore();
  }

  /** 前挥时的半透明竿影：沿真实竿稍轨迹、与实竿同弯曲，速度读得出来又不飘。出手前淡出。 */
  drawCastTrail(ctx, hand, skin, level, p) {
    if (!(p > 0.3 && p < CAST_RELEASE)) return;
    const fade = clamp((CAST_RELEASE - p) / 0.08, 0, 1);
    const rodLen = 210 * (skin.length || 1) * (1 + level * 0.06);
    ctx.save();
    ctx.lineCap = "round";
    for (let i = 3; i >= 1; i -= 1) {
      const gp = Math.max(0, p - i * 0.05);
      const a = ROD_REST_ANGLE + introPose(gp).sweep;
      const gx = clamp(hand.x + Math.cos(a) * rodLen, 10, W - 10);
      const gy = clamp(hand.y + Math.sin(a) * rodLen, this.safeTop() + 34, this.H * 0.68);
      const bend = rodBend(gp);
      const bx = -Math.sin(a) * bend;
      const by = Math.cos(a) * bend;
      ctx.strokeStyle = `rgba(255, 240, 200, ${0.07 * (4 - i) * fade})`;
      ctx.lineWidth = Math.max(1, 2.4 - i * 0.5);
      ctx.beginPath();
      ctx.moveTo(hand.x, hand.y);
      ctx.quadraticCurveTo((hand.x + gx) / 2 + bx, (hand.y + gy) / 2 + by, gx, gy);
      ctx.stroke();
    }
    ctx.restore();
  }

  /** 出手瞬间竿稍的一点暖光，强化「甩出去」的视觉焦点。 */
  drawCastTipGlow(ctx, tip, p) {
    if (!(p > 0.3 && p < 0.72)) return;
    const glow = ctx.createRadialGradient(tip.x, tip.y, 0, tip.x, tip.y, 20);
    glow.addColorStop(0, "rgba(255, 240, 186, 0.55)");
    glow.addColorStop(1, "rgba(255, 240, 186, 0)");
    ctx.save();
    ctx.fillStyle = glow;
    ctx.beginPath();
    ctx.arc(tip.x, tip.y, 20, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  /** 出手瞬间的线鸣：竿梢沿挥动切线方向甩出三道短促亮线，像鱼线被抽直的"咻"。 */
  drawCastSing(ctx, tip, p, sing) {
    const pose = introPose(p);
    const angle = ROD_REST_ANGLE + pose.sweep;
    // 切线方向 = 竿角速度方向（前挥为正），速度线沿此方向拖出。
    const tx = -Math.sin(angle);
    const ty = Math.cos(angle);
    ctx.save();
    ctx.lineCap = "round";
    for (let i = 0; i < 3; i += 1) {
      const gap = 5 + i * 7;
      const len = (16 + i * 5) * sing;
      ctx.strokeStyle = `rgba(255, 246, 208, ${(0.5 - i * 0.13) * sing})`;
      ctx.lineWidth = 2.4 - i * 0.6;
      ctx.beginPath();
      ctx.moveTo(tip.x + tx * gap - ty * (i - 1) * 4, tip.y + ty * gap + tx * (i - 1) * 4);
      ctx.lineTo(tip.x + tx * (gap + len) - ty * (i - 1) * 4, tip.y + ty * (gap + len) + tx * (i - 1) * 4);
      ctx.stroke();
    }
    ctx.restore();
  }

  /**
   * 落日海面场景：首页与水面钓鱼共用。
   * lookX/lookY 改的是「镜头」：先平移背景到对应位置，再叠加不同速度的云光，
   * 让拖动看起来像在环视海湾，而不是把一张图整体拖走。
   */
  /**
   * 水面 360° 环视：落日海湾全景带横向循环平铺，lookX 决定朝向；
   * 钓鱼人+小船抠图固定在左下（玩家视野焦点，转头时人不动、风景动）。
   * 产出的 sunsetFrame 与旧竖版同结构，下游浮漂/抛竿/表情逻辑无需改动。
   */
  /**
   * 前景（船/人物/鱼竿/鱼线/浮漂）是否出现：它们属于玩家所在的钓鱼朝向，
   * 只在 lookX 停在钓鱼方位时显示；转去看别的海面时整块隐藏，新视角只剩风景。
   * 咬钩/上鱼提醒不读这个值——它们是全局 HUD，任何朝向都照常弹出。
   */
  showFishingForeground() {
    return this.view === "above" && fishingForegroundVisible(this.lookX);
  }

  /** 前景淡入淡出系数 0~1：钓鱼朝向不透明，转出后平滑淡出。水下恒为 0。 */
  fishingForegroundAlpha() {
    return this.view === "above" ? fgAlphaFn(this.lookX) : 0;
  }

  drawAbovePanorama(pano, angler, foreground = true) {
    const ctx = this.ctx;
    const f = aboveSceneFrame(this.lookX, pano.width, pano.height, W, this.H);
    this.sunsetFrame = f;

    // 海域底色兜底（全景缩放后纵向可能差几像素）。
    const sky = ctx.createLinearGradient(0, 0, 0, this.H);
    sky.addColorStop(0, "#f6c9a6");
    sky.addColorStop(0.5, "#ffd9a4");
    sky.addColorStop(1, "#3a7c9c");
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, W, this.H);

    // 横向循环平铺三份。贴图已在最佳切点卷绕，源图自身的原始边缘也已用局部
    // 色阶收敛抹平；首尾连续、内部无竖带，不做宽羽化，云层纹理完整保留。
    // 相邻两份各多画 1px：小数偏移下 canvas 在拼缝处不会露出底色的细竖线。
    for (let k = -1; k <= 1; k += 1) {
      const x = f.ox + k * f.period;
      ctx.drawImage(pano, x, f.oy, f.dw + 1, f.dh);
    }

    // 阳光光晕：跟着全景里的太阳走（太阳滚出视野就淡出），强化落日氛围。
    if (f.sunOnScreen) {
      ctx.save();
      ctx.globalCompositeOperation = "screen";
      const g = ctx.createRadialGradient(f.sun.x, f.sun.y, 4, f.sun.x, f.sun.y, 150);
      g.addColorStop(0, "rgba(255,238,190,0.5)");
      g.addColorStop(0.4, "rgba(255,206,150,0.18)");
      g.addColorStop(1, "rgba(255,190,140,0)");
      ctx.fillStyle = g;
      ctx.fillRect(f.sun.x - 160, f.sun.y - 160, 320, 320);
      ctx.restore();
    }

    // 中景楼船：绑定到全景方位，转到背对夕阳那一侧才进入视野，带淡入淡出与水中倒影。
    // 画在鱼跃和固定前景之前，保证它属于"远处的海"，不遮挡玩家的小船。
    this.drawHouseboat(f);

    // 远处鱼跃画在船之前：远海的鱼和船不在同一纵深，船身应当自然遮住它们。
    this.drawJumps(this.surfaceY());

    // 波光由 drawSunsetScene 统一画（surfaceY 取自这里的 horizonY+42）。
    const waterY = this.surfaceY(true);

    // 固定前景：木船+钓鱼人居中小左，不复刻首页近景——船沉到画面底部只露上半身，
    // 远海鱼跃因此在视觉上离船更远（首页就是这种"船低、鱼高"的透视）。不随 lookX 移动。
    const sink = Math.max(0, this.H - waterY) * 0.86;
    const fg = anglerForeground(W, this.H, angler.width, angler.height, waterY, sink);

    // 手/脸锚点写回 frame：即使转出钓鱼朝向、前景整块隐藏，锚点仍要算出来，
    // 避免下游鱼竿/气泡读到 undefined；只是下面不把船画出来而已。
    f.hand = { x: fg.hand.x, y: fg.hand.y };
    f.face = { x: fg.face.x, y: fg.face.y };
    f.bowX = fg.bowX;
    // 锚点留一份给离屏前景图层：背景阶段不画船时，鱼竿与线仍要握在同一只手上。
    this._fgLayout = fg;

    const a = this.fishingForegroundAlpha();
    if (foreground && a > 0) this.drawAnglerBoat(ctx, angler, fg, a);
  }

  /** 船体+人物+吃水线：画在传入的 ctx 上，主画布与离屏揭示图层共用。 */
  drawAnglerBoat(ctx, angler, fg, a) {
    const fgWaterY = fg.waterY;
    // 水中倒影：垂直翻转、压暗淡化，只露出水面线以下的一小段，做出吃水感。
    ctx.save();
    ctx.beginPath();
    ctx.rect(0, fgWaterY, W, Math.max(0, this.H - fgWaterY));
    ctx.clip();
    ctx.globalAlpha = 0.26 * a;
    ctx.translate(0, fgWaterY * 2 + 2);
    ctx.scale(1, -1);
    ctx.drawImage(angler, fg.x, fg.y, fg.w, fg.h);
    ctx.restore();

    // 船体本体。
    ctx.save();
    ctx.globalAlpha = a;
    ctx.drawImage(angler, fg.x, fg.y, fg.w, fg.h);
    ctx.restore();

    // 船底水线：几道半透明白色涟漪，让船"坐"在水面上而不是贴纸浮空。
    ctx.save();
    ctx.strokeStyle = "rgba(255,248,225,0.42)";
    ctx.lineWidth = 1.6;
    const wlY = fgWaterY + 3;
    for (let i = 0; i < 3; i += 1) {
      const spread = 6 + i * 5;
      ctx.globalAlpha = (0.5 - i * 0.12) * a;
      ctx.beginPath();
      ctx.ellipse(fg.x + fg.w * 0.5, wlY, fg.w * 0.32 + spread, 3 + i * 1.5, 0, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.restore();
  }

  /**
   * 水面环视的中景楼船。船绑定在全景世界带的一个方位（HOUSEBOAT_ANCHOR），
   * 随背景一起滚动，只有转到那一侧才淡入视野。它画在海平线上、固定前景之后，
   * 属于"远处的海"，绝不遮挡玩家的小船和钓线。
   */
  drawHouseboat(frame) {
    const art = this.images?.houseboat;
    if (!art?.width) return;
    const ctx = this.ctx;
    // 远景纵深：楼船约一屏高的 1/5，放在海平线附近的天边，比玩家小船小但看得清。
    const height = Math.min(this.H * 0.2, W * 0.3);
    const width = height * (art.width / art.height);
    const place = houseboatPlacement(frame, W, width * 0.5);
    if (!place || place.alpha <= 0) return;

    // 船底落在画面中部的海平线带上（天边位置），船身立在海平线之上，随水面极缓慢起伏。
    // frame.horizonY 来自贴图归一化 0.68，实测比视觉海平线低，这里按画面高度取天边带。
    const waterLine = this.H * 0.585;
    const bob = Math.sin(this.time * 0.7 + 1.2) * 0.9;
    const baseY = waterLine + bob;
    const topY = baseY - height;
    const cx = place.x;

    // 远景清晰可见：远只体现在"小 + 贴着海平线"，不做半透明淡化，否则像隐身。
    ctx.save();
    ctx.globalAlpha = place.alpha;

    // 水中倒影：垂直翻转、压暗淡化，只露出吃水线以下一小段，做出浮在水上的实感。
    ctx.save();
    ctx.beginPath();
    ctx.rect(cx - width / 2, baseY - 2, width, Math.min(this.H - baseY, height * 0.42));
    ctx.clip();
    ctx.globalAlpha = place.alpha * 0.26;
    ctx.translate(0, baseY * 2 + 3);
    ctx.scale(1, -1);
    ctx.drawImage(art, cx - width / 2, topY, width, height);
    ctx.restore();

    // 船体本体：暖色剪影已经在素材里，实心绘制，清晰地出现在天边。
    ctx.globalAlpha = place.alpha;
    ctx.drawImage(art, cx - width / 2, topY, width, height);

    // 船底水线：一两道极淡的暖白涟漪，让楼船"坐"在海面上而不是贴纸浮空。
    ctx.globalAlpha = place.alpha * 0.6;
    ctx.strokeStyle = "rgba(255,232,196,0.5)";
    ctx.lineWidth = 1.4;
    for (let i = 0; i < 2; i += 1) {
      ctx.beginPath();
      ctx.ellipse(cx, baseY + 1 + i * 3, width * 0.30 + i * 8, 2.5 + i * 1.5, 0, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.restore();
  }

  drawSunsetScene({
    rod = true,
    hint = false,
    ctx = this.ctx,
    background = true,
    foreground = true,
    overlays = true,
    fgAlpha = null,
  } = {}) {
    const bg = this.images.bg_sunset;
    // 水面 360°：全景海湾循环滚动做背景，钓鱼人+船固定在前方（玩家视野焦点）。
    // 贴图没就绪时回退到原竖版落日图，绝不让画面空着。
    const pano = this.images.pano_above;
    const angler = this.images.angler;
    if (background && pano?.width && angler?.width) {
      this.drawAbovePanorama(pano, angler, foreground);
    } else if (background) {
      // 回退竖图把「人物+鱼竿」画在位图里：整图平移会让竿和线跟着视线跑。
      // 环视只交给主路径的全景+固定前景；回退图固定不动，保证鱼竿始终钉在视野里。
      const frame = panoramaFrame(
        0, this.lookY,
        bg?.width || 900, bg?.height || 1133,
        W, this.H,
      );
      this.sunsetFrame = frame;
      const sky = ctx.createLinearGradient(0, 0, 0, this.H);
      sky.addColorStop(0, "#f4b896");
      sky.addColorStop(0.5, "#ffd7a0");
      sky.addColorStop(1, "#32749c");
      ctx.fillStyle = sky;
      ctx.fillRect(0, 0, W, this.H);
      if (bg) ctx.drawImage(bg, frame.ox, frame.oy, frame.dw, frame.dh);
      this.drawSunsetAtmosphere(frame);
      // 回退图把人物+船画在同一张不透明贴图里，无法插到船前面；只能画在其上。
      this.drawJumps(this.jumpSurfaceY());
    }
    const frame = this.sunsetFrame;

    const surfaceY = this.surfaceY();
    const fixedSurfaceY = this.surfaceY(true);
    if (background) this.drawSunsetShimmer(surfaceY);

    // 鱼竿、待机垂线属于前景：随船一起进出视野；离屏揭示图层里用 fgAlpha=1，
    // 让"露出多少"只由视线窗口遮罩决定，露出那一段始终是清晰的实色。
    const rodAlpha = foreground && rod ? (fgAlpha ?? this.fishingForegroundAlpha()) : 0;
    if (rodAlpha > 0) {
      ctx.save();
      ctx.globalAlpha = rodAlpha;
      // 握竿点取背景里人物双手的实际位置，拖动看海时竿和人物始终连在一起。
      // 挥竿时握点跟随手腕小幅移动（后拉下沉→前送抬升），模拟"人在挥竿"而非竿自转。
      const swingP = this.castAnim > 0 ? clamp(1 - this.castAnim / CAST_DUR, 0, 1) : -1;
      const handOff = swingP >= 0 ? castHandOffset(swingP) : { x: 0, y: 0 };
      const hand = {
        x: clamp(frame.hand.x + handOff.x, 12, W - 12),
        y: clamp(frame.hand.y + handOff.y, this.safeTop() + 180, this.H - 60),
      };
      const skin = equippedSkin(this.save, "rod") || { color: "#b8793c", accent: "#7a4c22", length: 1, width: 1 };
      const level = this.save.gear?.rod || 0;
      // 挥竿残影画在实竿之前；整套竿（含特效）都在 HUD 之下，按钮自然盖住握把。
      if (swingP >= 0) this.drawCastTrail(ctx, hand, skin, level, swingP);
      const tip = this.drawRod(ctx, hand, skin, level);
      this.lastRodTip = tip;
      if (swingP >= 0) {
        this.drawCastTipGlow(ctx, tip, swingP);
        // 出手瞬间的线鸣：竿梢前方几道短促的速度线，随挥竿方向飞出。
        const sing = castLineSing(swingP);
        if (sing > 0.02) this.drawCastSing(ctx, tip, swingP, sing);
      }
      // 断竿期间不画待机垂线：竿已折断、线组脱落，不该还有一根线连到水面。
      if (this.phase === "intro" && !this.rodBroken) this.drawSwingLine(ctx, tip);
      else if (!this.hook && !this.rodBroken) this.drawRodLine(ctx, tip, fixedSurfaceY);
      ctx.restore();
    }

    if (overlays && this.screen === "sea") this.drawAnglerReaction(frame);

    // 上鱼出水只在这里画【一条】鱼：鱼本体统一由 drawSea → drawHookedFish 绘制，
    // 水花由 drawLanding 绘制。早期这里还画过一条 ctx.drawImage 的跳跃鱼，
    // 与 drawHookedFish 叠在一起，出水时屏幕上就有两条鱼（玩家说的"2个"）。
    // 这段遗留绘制已移除，切镜前后始终是同一条挂在钩上的鱼。

    // 拖动引导只在玩家还没环视过时出现；一旦拖过一次就永久收起，避免长期占画面。
    if (overlays && hint && !this.save.seenLookHint && Math.abs(this.lookX) < 0.12 && this.time < 14) {
      const y = this.H * 0.46;
      this.drawGlassPanel(W / 2 - 78, y - 15, 156, 30, 15, 0.78);
      this.text("← 拖动画面 · 环视海湾 →", W / 2, y, 11, INK, "center", 148);
    }
  }

  /**
   * 人物头顶的冒泡文字标签。直接在贴图脸部叠加表情会把原画糊掉，
   * 所以只在人物上方画一个气泡，不碰背景里画好的脸。
   */
  drawAnglerReaction(frame) {
    const r = this.reaction;
    if (!r || !frame?.face) return;
    const anchorX = this.hook ? this.hook.x : (frame.sun?.x ?? W * 0.62);
    const waterY = this.surfaceY(true);
    // 气泡锚点不读背景太阳的 lookX 位置——浮漂在就用浮漂横坐标，否则用固定屏幕位置，
    // 保证环视时气泡始终钉在人物/浮漂上方，不会被滚走的太阳带着跑。
    const fixedAnchorX = this.hook ? this.hook.x : W * 0.62;
    const looking = (this.lookHintT ?? 0) > 0;
    const bob = looking ? 0 : Math.sin(this.time * 5) * 2;
    const by = clamp(waterY - 92 + bob, this.safeTop() + 48, this.H - 200);
    this.drawReactionBubble(r, fixedAnchorX, by);
    // 不在原画脸上叠表情线：人物是画在背景位图里的三分之二侧脸，尺寸小、
    // 只有一只眼清楚，任何叠加线条都会落到帽子/头发上变成划痕（已实测）。
    // 情绪改由气泡里的表情徽标 + 文字 + 色调表达，稳定且不会破坏原画。
  }

  /**
   * 水下视角的安慰/提示气泡。水下看不到人物，但等待、鱼溜走、脱钩同样需要反馈。
   * 气泡固定贴在水下顶部、水平居中偏左：绝不绑定 hook 的位置——否则重抛时钩下沉，
   * 气泡会跟着鱼线一起往下滑，看起来像挂在鱼线上（玩家反馈过这个问题）。
   */
  drawUnderwaterReaction() {
    const r = this.reaction;
    if (!r) return;
    const anchorX = W * 0.44;
    const by = this.waterTop() + 18 + Math.sin(this.time * 3) * 2;
    this.drawReactionBubble(r, anchorX, by, false);
  }

  /** 钩下沉时拖出的一串小气泡：跟着钩走，但各自会往上飘并消散。 */
  drawDropTrail() {
    const ctx = this.ctx;
    ctx.save();
    for (const b of this.dropTrail) {
      const a = clamp(1 - b.age / b.life, 0, 1);
      if (a <= 0) continue;
      ctx.globalAlpha = a * 0.7;
      ctx.strokeStyle = "rgba(226,250,255,0.92)";
      ctx.lineWidth = 1;
      ctx.fillStyle = "rgba(255,255,255,0.16)";
      ctx.beginPath();
      ctx.arc(b.x, b.y, b.r, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }
    ctx.restore();
  }

  /** 表情气泡的通用绘制：水面与水下共用，anchorX/by 决定气泡水平位置与顶边 Y。 */
  drawReactionBubble(r, anchorX, by, showTail = true) {
    const ctx = this.ctx;
    const fadeIn = clamp((r.maxLife - r.life) / 0.16, 0, 1);
    const fadeOut = clamp(r.life / 0.4, 0, 1);
    const alpha = Math.min(fadeIn, fadeOut);
    if (alpha <= 0) return;

    // 不同状态给气泡一点色调区分：开心暖金、沮丧灰蓝、专注青绿、惊讶橙。
    const accents = {
      happy: { edge: "#f5b942", text: "#6a4413" },
      sad: { edge: "#8a9bb0", text: "#3f5064" },
      focus: { edge: "#5fbfa0", text: "#1d5b4a" },
      surprise: { edge: "#ff9d63", text: "#7a3d16" },
    };
    const accent = accents[r.type] || accents.focus;

    ctx.save();
    ctx.globalAlpha = alpha;

    const text = r.text;
    const bw = Math.max(108, text.length * 13 + 46);
    const bh = 40;
    const bx = clamp(anchorX - bw / 2, 8, W - bw - 8);
    ctx.shadowColor = "rgba(8, 36, 60, 0.35)";
    ctx.shadowBlur = 10;
    ctx.shadowOffsetY = 3;
    ctx.fillStyle = "rgba(255, 251, 238, 0.98)";
    roundRect(ctx, bx, by, bw, bh, 14);
    ctx.fill();
    ctx.shadowBlur = 0;
    ctx.shadowOffsetY = 0;
    ctx.strokeStyle = accent.edge;
    ctx.lineWidth = 2;
    roundRect(ctx, bx, by, bw, bh, 14);
    ctx.stroke();
    if (showTail) {
      const tailX = clamp(anchorX, bx + 12, bx + bw - 12);
      ctx.beginPath();
      ctx.moveTo(tailX - 7, by + bh - 2);
      ctx.lineTo(tailX, by + bh + 10);
      ctx.lineTo(tailX + 7, by + bh - 2);
      ctx.closePath();
      ctx.fillStyle = "rgba(255, 251, 238, 0.98)";
      ctx.fill();
    }
    // 气泡里的小情绪脸，替代画在人物原画上的线条。
    this.drawMoodIcon(bx + 22, by + bh / 2 + 1, r.type, accent.edge);
    this.text(text, bx + bw / 2 + 16, by + bh / 2 + 1, 13, accent.text, "center", bw - 52);
    ctx.restore();
  }

  /** 气泡里的情绪小脸：用简单线条画在气泡内部，状态不同表情不同。 */
  drawMoodIcon(cx, cy, type, color) {
    const ctx = this.ctx;
    ctx.save();
    ctx.strokeStyle = color;
    ctx.fillStyle = color;
    ctx.lineWidth = 1.6;
    ctx.lineCap = "round";
    // 表情底色圆
    ctx.beginPath();
    ctx.arc(cx, cy, 11, 0, Math.PI * 2);
    ctx.fillStyle = "rgba(255,255,255,0.85)";
    ctx.fill();
    ctx.strokeStyle = color;
    ctx.stroke();
    const eyeY = cy - 2;
    const line = (x1, y1, x2, y2) => {
      ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke();
    };
    if (type === "focus") {
      line(cx - 6, eyeY - 2, cx - 2, eyeY);
      line(cx + 2, eyeY, cx + 6, eyeY - 2);
      line(cx - 5, cy + 5, cx + 5, cy + 5);
    } else if (type === "sad") {
      line(cx - 6, eyeY, cx - 2, eyeY + 1.5);
      line(cx + 2, eyeY + 1.5, cx + 6, eyeY);
      ctx.beginPath();
      ctx.arc(cx, cy + 8, 3.4, Math.PI * 1.1, Math.PI * 1.9);
      ctx.stroke();
    } else if (type === "happy") {
      line(cx - 6, eyeY + 1, cx - 2, eyeY - 1);
      line(cx + 2, eyeY - 1, cx + 6, eyeY + 1);
      ctx.beginPath();
      ctx.arc(cx, cy + 3, 4, Math.PI * 0.15, Math.PI * 0.85);
      ctx.stroke();
    } else {
      // surprise：张口 + 挑眉
      line(cx - 6, eyeY - 2, cx - 2, eyeY - 3);
      line(cx + 2, eyeY - 3, cx + 6, eyeY - 2);
      ctx.beginPath();
      ctx.arc(cx, cy + 5, 2.2, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  /** 云光与落日辉光以不同速度移动，给平面贴图一点纵深感。 */
  drawSunsetAtmosphere(frame) {
    const ctx = this.ctx;
    const sx = clamp(frame.sun.x, -60, W + 60);
    const sy = clamp(frame.sun.y, 0, this.H);
    ctx.save();
    ctx.globalCompositeOperation = "screen";
    const glow = ctx.createRadialGradient(sx, sy, 6, sx, sy, 160);
    glow.addColorStop(0, "rgba(255,224,150,0.24)");
    glow.addColorStop(1, "rgba(255,190,120,0)");
    ctx.fillStyle = glow;
    ctx.fillRect(sx - 160, sy - 160, 320, 320);
    for (let i = 0; i < 4; i += 1) {
      const drift = (this.time * (2 + i) - this.lookX * 46 - i * 97) % (W + 180);
      const cx = drift < -90 ? drift + W + 180 : drift - 60;
      const cy = this.H * (0.13 + i * 0.09) + this.lookY * 12;
      ctx.fillStyle = `rgba(255,224,205,${0.045 + i * 0.012})`;
      ctx.beginPath();
      ctx.ellipse(cx, cy, 82, 12 + i * 3, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.beginPath();
      ctx.ellipse(cx + 48, cy + 9, 58, 9, 0, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  /** 水面钓鱼：竿稍到浮漂的线、飞行中的鱼钩、咬钩水花与水下鱼影。alpha 为前景淡入淡出系数。 */
  drawAboveFishing(alpha = 1, drawCtx = null) {
    const ctx = drawCtx || this.ctx;
    // 前景淡入淡出：线与浮漂的描边/填充不自带 alpha，继承这里的值；
    // 内部显式设置 alpha 的鱼影与水花另乘这个系数（见下方）。
    // 外层 save/restore 保证淡出系数不会泄漏到随后绘制的 HUD。
    ctx.save();
    ctx.globalAlpha = alpha;
    const tip = this.lastRodTip || this.rodTip();
    const surfaceY = this.surfaceY(true);
    const casting = this.phase === "casting";
    const bite = this.phase === "bite";
    const tug = this.phase === "tug";
    const targetX = clamp(this.castTo?.x ?? this.hook?.x ?? W * 0.66, 20, W - 20);
    let bx = targetX;
    let by = surfaceY;
    if (casting) {
      const t = clamp(this.castT / this.castDur, 0, 1);
      // 飞行轨迹用出手瞬间锁定的绝对起点，不跟着收势中的竿稍后退，
      // 否则钩会先被"拉回"一下再飞出；线仍从实时竿稍连到钩，形状自然。
      const from = this.castFrom || tip;
      const to = this.castTo || { x: targetX, y: surfaceY };
      bx = lerp(from.x, to.x, t);
      by = lerp(from.y, to.y, t) - Math.sin(Math.PI * t) * 60;
    } else if (this.hook) {
      bx = clamp(this.hook.x, 20, W - 20);
      // 环视期间冻结浮漂的待机起伏：前景绝对静止，只有背景在转。
      const looking = (this.lookHintT ?? 0) > 0;
      const idleBob = looking ? 0 : Math.sin(this.time * 3) * 2;
      by = surfaceY + (bite || tug ? 5 + Math.sin(this.time * (bite ? 24 : 13)) * 4 : idleBob);
    }
    // 飞行阶段线头锁定在出手瞬间的竿稍：收势时实时竿稍会后退，若用它当起点，
    // 线会先向前折返成拱形再跟进，看起来像断掉的竿；锁定后线始终顺向连着钩。
    const lineTip = casting && this.castTip ? this.castTip : tip;
    const lineSkin = equippedSkin(this.save, "line") || { color: "rgba(255,255,255,0.92)" };
    const strain = rodStrain({
      phase: this.phase,
      holding: this.holding,
      struggling: this.tug?.struggling,
      time: this.time,
    });
    ctx.save();
    ctx.strokeStyle = lineSkin.dark || "rgba(30,70,96,0.4)";
    ctx.lineWidth = 2.8;
    ctx.beginPath();
    ctx.moveTo(lineTip.x, lineTip.y);
    ctx.quadraticCurveTo(
      (lineTip.x + bx) / 2 + strain.lineWave,
      (lineTip.y + by) / 2 - (casting ? 30 : 8) + strain.lineBow,
      bx, by,
    );
    ctx.stroke();
    ctx.strokeStyle = lineSkin.color || "rgba(255,255,255,0.92)";
    ctx.lineWidth = 1.3;
    ctx.stroke();
    ctx.restore();

    if (casting) {
      // 飞行中的小钓饵：跟着线端在半空划弧，落到水面后才变成大浮漂。
      const flyT = clamp(this.castT / this.castDur, 0, 1);
      const floatSkin = equippedSkin(this.save, "float") || { color: "#ff7d6b" };
      ctx.save();
      ctx.translate(bx, by);
      ctx.rotate(-Math.PI / 2 + flyT * Math.PI * 0.9);
      ctx.fillStyle = floatSkin.color || "#ff7d6b";
      ctx.beginPath();
      ctx.ellipse(0, 0, 3.6, 6, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = "rgba(255,255,255,0.9)";
      ctx.lineWidth = 1;
      ctx.stroke();
      ctx.restore();
    }

    if (!casting) {
      // 浮漂：白红相间，咬钩时整只往下扎。
      ctx.save();
      ctx.translate(bx, by);
      ctx.rotate(bite ? Math.sin(this.time * 28) * 0.5 : tug ? Math.sin(this.time * 14) * 0.24 : 0);
      ctx.fillStyle = "#fffdf2";
      roundRect(ctx, -5, -9, 10, 18, 5);
      ctx.fill();
      ctx.fillStyle = "#f4715c";
      ctx.beginPath();
      ctx.moveTo(-5, -1);
      ctx.lineTo(5, -1);
      ctx.lineTo(5, 2);
      ctx.lineTo(-5, 2);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = "rgba(30,80,110,0.65)";
      ctx.lineWidth = 1.2;
      roundRect(ctx, -5, -9, 10, 18, 5);
      ctx.stroke();
      ctx.restore();
      const rippleN = bite || tug ? 3 : 2;
      for (let i = 0; i < rippleN; i += 1) {
        const age = (this.time * 0.9 + i / rippleN) % 1;
        ctx.strokeStyle = `rgba(255,255,255,${0.55 * (1 - age)})`;
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.ellipse(bx, surfaceY + 3, 8 + age * (bite ? 44 : 26), 3 + age * 9, 0, 0, Math.PI * 2);
        ctx.stroke();
      }
      // 等待时水下有一道鱼影慢慢靠近浮漂。
      if (this.phase === "waiting" && this.hooked) {
        ctx.save();
        ctx.globalAlpha = 0.3 * alpha;
        ctx.fillStyle = "#0e4b70";
        const sx = bx + Math.sin(this.time * 1.6) * 34;
        const sy = surfaceY + 34 + Math.cos(this.time * 1.3) * 6;
        ctx.beginPath();
        ctx.ellipse(sx, sy, 18, 6, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.beginPath();
        ctx.moveTo(sx - 16, sy);
        ctx.lineTo(sx - 28, sy - 8);
        ctx.lineTo(sx - 28, sy + 8);
        ctx.closePath();
        ctx.fill();
        ctx.restore();
      }
      if (bite || tug) this.drawAboveBiteSplash(bx, surfaceY, alpha);
    }
    ctx.restore();
  }

  drawAboveBiteSplash(x, y, alpha = 1) {
    const ctx = this.ctx;
    const pulse = 0.5 + Math.sin(this.time * 16) * 0.3;
    ctx.save();
    ctx.globalAlpha = pulse * alpha;
    ctx.fillStyle = "#ffffff";
    for (let i = 0; i < 7; i += 1) {
      const a = (i / 7) * Math.PI * 2 + this.time * 2;
      ctx.beginPath();
      ctx.arc(x + Math.cos(a) * 17, y + Math.sin(a) * 6 - 4, 2.2, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  /** 水面鱼跃的调度：只在首页/水面视角播放，纯装饰，不参与钓鱼判定。 */
  updateJumps(dt) {
    const visible = this.screen === "home" || (this.screen === "sea" && this.view === "above");
    if (!visible || this.popup) {
      if (this.jumps.length) this.jumps = [];
      return;
    }
    for (const jump of this.jumps) jump.t += dt / jump.dur;
    this.jumps = this.jumps.filter((jump) => jump.t < 1);
    this.jumpCooldown -= dt;
    if (this.jumpCooldown <= 0 && this.jumps.length < 2) {
      this.jumpCooldown = rand(4.5, 8.5);
      this.spawnJump();
    }
  }

  /** 从当前所在海域挑一条侧身鱼或海龙跃出水面；首页跟随当前选中的关卡海域。 */
  spawnJump() {
    const defForSea = this.screen === "sea" ? this.levelDef : levelDef(this.save.selected);
    const pool = jumpCandidates(FISH, defForSea?.sea || "shallow");
    if (!pool.length) return;
    const dragons = pool.filter((def) => isDragon(def.colorKey));
    const def = dragons.length && Math.random() < 0.12
      ? dragons[Math.floor(Math.random() * dragons.length)]
      : pool[Math.floor(Math.random() * pool.length)];
    const spec = swimSpec(def.colorKey);
    const art = this.images[spec.art];
    const y = this.jumpSurfaceY();
    if (!art || !Number.isFinite(y)) return;
    let x = W * 0.5;
    // 鱼跃放在远处的海面（贴近海平线的深水区），横向铺开在画面开阔水域。
    // 远水与近处的船/浮漂不在同一纵深，不会从船体里"跳出来"，也不必贴着船头。
    // 首页保持设计稿中间偏右的原构图。
    if (this.screen === "home") {
      x = rand(W * 0.26, W * 0.68);
    } else {
      // 船体占画面中下部（船头约 x=0.78W），草帽在左侧——鱼跃必须落在船体之外的远海，
      // 否则再贴海平线也会被读成"贴着船跳"。右侧开阔区在船头之外、浮漂附近；左侧在草帽之外。
      // 鱼线从竿尖斜落到浮漂（约 0.87W），是一条竖走廊；鱼跃避开它，
      // 否则会被读成"挂在鱼线上"。落点放在浮漂右侧的开阔远海，或左侧草帽之外。
      x = Math.random() < 0.65 ? rand(W * 0.90, W * 0.97) : rand(W * 0.03, W * 0.14);
    }
    this.jumps.push({
      def, art, y,
      x,
      dir: Math.random() < 0.5 ? -1 : 1,
      // 远海透视：鱼身缩小；跃高要够，让鱼冲到船上方开阔天空里（首页就是这种"船低鱼高"的远景）。
      span: this.screen === "sea" ? rand(22, 40) : rand(82, 150),
      height: this.screen === "sea" ? rand(92, 132) : rand(46, 82),
      width: this.screen === "sea"
        ? clamp(def.displayWidth * 0.14, 20, 42)
        : clamp(def.displayWidth * 0.4, 44, isHighTier(def.tier) ? 120 : 84),
      dur: rand(1.05, 1.45),
      t: 0,
      sourceFacing: swimArtFacing(def),
      seed: Math.random() * Math.PI * 2,
    });
  }

  jumpSurfaceY() {
    if (this.screen === "home") {
      // 首页设计稿海平线实测在 y≈1190（1125 会让水花浮在半空）。落点必须贴着水天交界线。
      return this.homeLayout ? this.homePoint(560, HOME_JUMP_SURFACE_Y).y : this.H * 0.62;
    }
    // 远处海面：贴近海平线，而不是船所在的近水面（surfaceY = horizonY + 42）。
    const horizonY = this.sunsetFrame?.horizonY ?? this.H * 0.66;
    return clamp(horizonY + this.lookY * 8, this.H * 0.58, this.H * 0.74);
  }

  /** 鱼跃：鱼身持续摆尾 + 被夕阳打湿的暖光 + 入水/出水水花。 */
  drawJumps(surfaceY = this.jumpSurfaceY()) {
    if (!this.jumps.length) return;
    const ctx = this.ctx;
    for (const jump of this.jumps) {
      // 每条鱼跃自带出水高度（远海海平线附近），不再统一压到近水面。
      const seaY = Number.isFinite(jump.y) ? jump.y : surfaceY;
      const pose = jumpPose(jump.t, { ...jump, y: seaY });
      this.drawJumpSplash(jump, -1, seaY);
      this.drawJumpSplash(jump, 1, seaY);
      const art = jump.art;
      const h = jump.width * (art.height / art.width);
      const flip = swimFlip(jump.sourceFacing, pose.headRight);
      // 暖金光晕独立于鱼身变换：夕阳在身后，而不是贴在鱼身上当贴纸。
      ctx.save();
      ctx.globalAlpha = pose.alpha;
      ctx.globalCompositeOperation = "screen";
      const halo = ctx.createRadialGradient(pose.x, pose.y, 2, pose.x, pose.y, jump.width * 0.9);
      halo.addColorStop(0, "rgba(255,236,170,0.34)");
      halo.addColorStop(0.45, "rgba(255,156,116,0.16)");
      halo.addColorStop(1, "rgba(140,215,255,0)");
      ctx.fillStyle = halo;
      ctx.beginPath();
      ctx.ellipse(pose.x, pose.y, jump.width * 0.9, h * 0.95, pose.angle, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();

      ctx.save();
      ctx.globalAlpha = pose.alpha;
      const style = swimSpec(jump.def.colorKey).style;
      if (style === "dragon") {
        this.drawDragonWave(art, pose.x, pose.y, jump.width, flip, true, this.time * 11 + jump.seed, 20, pose.angle);
      } else if (style === "soft") {
        this.drawSoftWag(art, pose.x, pose.y, jump.width, pose.angle,
          { phase: this.time * 18 + jump.seed, amount: 12 }, flip, jump.sourceFacing);
      } else if (style === "queen") {
        this.drawQueenSway(art, pose.x, pose.y, jump.width, this.time * 18 + jump.seed, flip, pose.angle);
      } else if (isHighTier(jump.def.tier) && style === "fish") {
        // 出水飞溅同样用整条行波，与水下/水族馆姿态语言一致。
        this.drawMarineSwim(art, pose.x, pose.y, jump.width, this.time * 11 + jump.seed, flip,
          swimArtFacing(jump.def), clamp(jump.width * 0.15, 14, 36), pose.angle);
      } else {
        this.drawFish(
          art, pose.x, pose.y, jump.width, pose.angle,
          { phase: this.time * 18 + jump.seed, amount: 11 },
          flip, jump.sourceFacing,
        );
      }
      ctx.restore();
      if (isHighTier(jump.def.tier)) {
        this.drawSignatureFx(jump.def, pose.x, pose.y, jump.width, {
          dir: jump.dir, intensity: 1.2, alpha: pose.alpha,
        });
      }
      this.drawJumpGlints(jump, pose);
    }
  }

  /** 鱼身周围跟着飞的小水珠，七彩来自黄昏反光。 */
  drawJumpGlints(jump, pose) {
    const ctx = this.ctx;
    const hues = ["255,232,158", "255,166,140", "150,232,255", "204,178,255"];
    ctx.save();
    ctx.globalAlpha = pose.alpha * 0.9;
    for (let i = 0; i < 10; i += 1) {
      const a = jump.seed + i * 1.7;
      const ox = (i % 2 ? 1 : -1) * (11 + (i % 4) * 9) * jump.dir;
      const oy = Math.sin(a + pose.p * 5) * 12 - 5;
      const px = pose.x + ox;
      const py = pose.y + oy;
      ctx.strokeStyle = `rgba(${hues[i % hues.length]},0.42)`;
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.moveTo(px - jump.dir * 7, py + 4);
      ctx.lineTo(px, py);
      ctx.stroke();
      ctx.fillStyle = `rgba(${hues[i % hues.length]},0.9)`;
      ctx.beginPath();
      ctx.arc(px, py, 1.6 + (i % 3) * 0.8, 0, Math.PI * 2);
      ctx.fill();
    }
    // 夕阳打在飞溅水珠上的十字星芒：让光感像真的被晒着，而不是普通彩点。
    ctx.globalCompositeOperation = "screen";
    for (let i = 0; i < 4; i += 1) {
      const sx = pose.x + Math.cos(jump.seed + i * 1.9) * jump.width * 0.42;
      const sy = pose.y + Math.sin(jump.seed + i * 1.9) * (12 + i * 3);
      const r = 3.2 + (i % 2) * 1.6;
      ctx.strokeStyle = `rgba(${hues[i % hues.length]},0.95)`;
      ctx.lineWidth = 1.1;
      ctx.beginPath();
      ctx.moveTo(sx - r, sy);
      ctx.lineTo(sx + r, sy);
      ctx.moveTo(sx, sy - r);
      ctx.lineTo(sx, sy + r);
      ctx.stroke();
    }
    ctx.restore();
  }

  /** side=-1 出水、side=1 入水：泡沫圆盘 + 皇冠形水柱 + 抛物线水珠。 */
  drawJumpSplash(jump, side, surfaceY) {
    const entering = side > 0;
    // 入水持续更久（0.72~1.02）：入水点在夕阳反光水面上，太短会看不见。
    const phase = entering ? (jump.t - 0.72) / 0.3 : jump.t / 0.26;
    if (phase < 0 || phase > 1) return;
    const ctx = this.ctx;
    const x = jump.x + jump.dir * jump.span / 2 * side;
    const fade = (1 - phase) * (entering ? 1.15 : 1);
    ctx.save();
    ctx.globalAlpha = Math.min(1, fade);
    // 贴着水面的泡沫与扩散环。入水点在暖色夕阳反光水面上，改用冷白+青蓝高对比配色，
    // 否则暖黄水花会融进反光里，看起来"入水没有波浪"。
    const foam = ctx.createRadialGradient(x, surfaceY + 2, 1, x, surfaceY + 2, 26 + phase * 48);
    if (entering) {
      foam.addColorStop(0, "rgba(255,255,255,0.78)");
      foam.addColorStop(0.55, "rgba(206,240,255,0.34)");
      foam.addColorStop(1, "rgba(150,214,255,0)");
    } else {
      foam.addColorStop(0, "rgba(255,250,225,0.55)");
      foam.addColorStop(0.55, "rgba(255,222,184,0.18)");
      foam.addColorStop(1, "rgba(160,220,255,0)");
    }
    ctx.fillStyle = foam;
    ctx.beginPath();
    ctx.ellipse(x, surfaceY + 2, 16 + phase * 42, 3 + phase * 10, 0, 0, Math.PI * 2);
    ctx.fill();
    // 入水：多画两圈冷白波纹，让"砸进水里"的波浪在暖色水面上清晰可辨。
    ctx.strokeStyle = entering ? "rgba(245,253,255,0.95)" : "rgba(255,252,238,0.82)";
    ctx.lineWidth = entering ? 2.6 : 2;
    ctx.beginPath();
    ctx.ellipse(x, surfaceY + 2, 8 + phase * 38, 2.5 + phase * 9, 0, 0, Math.PI * 2);
    ctx.stroke();
    if (entering) {
      ctx.strokeStyle = `rgba(198,238,255,${0.7 * fade})`;
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.ellipse(x, surfaceY + 3, 14 + phase * 56, 3 + phase * 13, 0, 0, Math.PI * 2);
      ctx.stroke();
    }
    // 皇冠形水柱：从中心向外抛出，弧线比散点更像真实水花。
    const hues = entering
      ? ["245,253,255", "200,238,255", "166,233,255", "224,214,255"]
      : ["255,242,196", "255,186,146", "166,233,255", "216,190,255"];
    ctx.lineWidth = 1.5;
    for (let i = 0; i < 7; i += 1) {
      const spread = (i - 3) / 3;
      const a = jump.seed + i * 0.83;
      const lift = (24 + (i % 3) * 12) * Math.sin(Math.PI * phase);
      const dx = spread * (9 + phase * 32);
      const px = x + dx + Math.cos(a) * 5 * phase;
      const py = surfaceY - lift + 18 * phase * phase;
      ctx.strokeStyle = `rgba(${hues[i % hues.length]},0.55)`;
      ctx.beginPath();
      ctx.moveTo(x + spread * 7, surfaceY);
      ctx.quadraticCurveTo(x + spread * 16, surfaceY - lift * 0.9, px, py);
      ctx.stroke();
      ctx.fillStyle = `rgba(${hues[i % hues.length]},0.92)`;
      ctx.beginPath();
      ctx.arc(px, py, 1.6 + (i % 3) * 0.7 * fade, 0, Math.PI * 2);
      ctx.fill();
    }
    // 外围细碎水珠，抛物线落回水面。
    for (let i = 0; i < 9; i += 1) {
      const a = jump.seed + i * 0.69;
      const px = x + Math.cos(a) * (14 + (i % 4) * 9) * phase;
      const py = surfaceY - (38 + (i % 5) * 11) * phase + 96 * phase * phase;
      ctx.fillStyle = `rgba(${hues[i % hues.length]},0.85)`;
      ctx.beginPath();
      ctx.arc(px, py, 1.2 + (i % 3) * 0.6 * fade, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  /** 海面金色碎光与轻微起伏。 */
  drawSunsetShimmer(surfaceY) {
    const ctx = this.ctx;
    ctx.save();
    for (let i = 0; i < 14; i += 1) {
      const x = ((i * 47 + this.time * (8 + i % 3 * 6)) % (W + 40)) - 20;
      const y = surfaceY + 8 + (i % 5) * 11;
      const a = 0.08 + (Math.sin(this.time * 2 + i) + 1) * 0.07;
      ctx.fillStyle = `rgba(255, 238, 190, ${a})`;
      roundRect(ctx, x, y, 12 + (i % 4) * 6, 1.5, 1);
      ctx.fill();
    }
    ctx.restore();
  }

  /**
   * 鱼竿：竿身由握把到竿稍逐渐变细，长度/粗细来自款式，
   * 等级影响绕线轮与导线环，海浪与抛竿动作会实时改变角度。
   */
  drawRod(ctx, hand, skin, level) {
    const casting = this.castAnim > 0;
    const p = casting ? clamp(1 - this.castAnim / CAST_DUR, 0, 1) : 0;
    // 抛竿时关掉海风微摆，否则细微抖动会叠加到挥竿轨迹上，看起来发飘、不干脆。
    // 环视期间（lookHintT>0）也冻结：第三人称前景应当绝对静止，只有背景在转，
    // 任何自发摆动都会让人误以为竿/人物跟着视角一起动。
    const looking = (this.lookHintT ?? 0) > 0;
    const wave = casting || looking ? 0 : Math.sin(this.time * 1.6) * 0.045 + Math.sin(this.time * 0.73 + 1.4) * 0.025;
    const sweep = casting ? introPose(p).sweep : 0;
    // 上钩/收线时是向上抬竿：竿角抬高、竿身向上弓起，弯曲和抖动随挣扎实时变化。
    const strain = rodStrain({
      phase: this.phase,
      holding: this.holding,
      struggling: this.tug?.struggling,
      time: this.time,
    });
    const angle = ROD_REST_ANGLE + wave + sweep + strain.angleDelta;
    const length = (skin.length || 1) * (1 + level * 0.06);
    const rodLen = 210 * length;
    const tip = {
      x: clamp(hand.x + Math.cos(angle) * rodLen, 10, W - 10),
      // 抛竿时竿稍沿操作面板上沿扫过，动作完整可见又不会横穿按钮；静止时收在画面上半部。
      y: clamp(hand.y + Math.sin(angle) * rodLen, this.safeTop() + 34, this.H * (casting ? 0.68 : 0.62)),
    };
    const thickness = (skin.width || 1) * (3.6 + level * 0.45);
    // 弯曲沿竿的法线方向：前挥向一侧弓、收势回弹到另一侧，与角速度同相，不再恒定右下。
    // 静止时保留一点自然下垂弧度。
    let bendX = 8;
    let bendY = 8;
    if (casting) {
      const bend = rodBend(p);
      bendX = -Math.sin(angle) * bend;
      bendY = Math.cos(angle) * bend;
    } else if (strain.bend > 0) {
      // 收线是向上拉：竿身朝上弓起（控制点沿竿法线往左上抬），鱼挣扎时整根竿跟着颤。
      const bend = 8 + strain.bend;
      bendX = Math.sin(angle) * bend;
      bendY = -Math.cos(angle) * bend;
    }
    ctx.save();
    ctx.lineCap = "round";
    // 竿身投影，让鱼竿从背景里浮出来。
    ctx.strokeStyle = "rgba(10, 40, 60, 0.28)";
    ctx.lineWidth = thickness + 3;
    ctx.beginPath();
    ctx.moveTo(hand.x + 4, hand.y + 3);
    ctx.quadraticCurveTo((hand.x + tip.x) / 2 + bendX, (hand.y + tip.y) / 2 + bendY, tip.x, tip.y);
    ctx.stroke();
    const rodGrad = ctx.createLinearGradient(hand.x, hand.y, tip.x, tip.y);
    rodGrad.addColorStop(0, skin.accent || "#7a4c22");
    rodGrad.addColorStop(0.55, skin.color || "#b8793c");
    rodGrad.addColorStop(1, "#fff3d0");
    ctx.strokeStyle = rodGrad;
    ctx.lineWidth = thickness;
    ctx.stroke();
    if (level >= 2) {
      ctx.strokeStyle = "rgba(255,244,196,0.85)";
      ctx.lineWidth = Math.max(1, thickness * 0.28);
      ctx.stroke();
    }
    // 断竿：在竿身约 62% 处折断。下半段仍握在手里朝原方向，上半段脱手后向下垂落，
    // 断口露出木质芯并炸开一点木屑。只在水面视角能看到（水下竿在画面外）。
    if (this.rodBroken) {
      const cut = 0.62;
      const midX = lerp(hand.x, tip.x, cut);
      const midY = lerp(hand.y, tip.y, cut) + bendY * 0.4;
      const lowerEnd = { x: midX, y: midY };
      this.lastRodCut = { x: midX, y: midY };
      // 下半段：从握把到断点，仍带原来的弯曲。
      ctx.strokeStyle = skin.accent || "#7a4c22";
      ctx.lineWidth = thickness + 3;
      ctx.beginPath();
      ctx.moveTo(hand.x + 4, hand.y + 3);
      ctx.quadraticCurveTo(lerp(hand.x, midX, 0.5) + bendX * 0.5, lerp(hand.y, midY, 0.5) + bendY * 0.5, midX, midY);
      ctx.stroke();
      ctx.strokeStyle = skin.color || "#b8793c";
      ctx.lineWidth = thickness;
      ctx.stroke();
      // 上半段：从断点向下垂落，末端翘起一点，像被折断后松垮挂着。
      const upperLen = rodLen * (1 - cut) * 0.9;
      const fall = Math.PI / 2 + Math.sin(this.time * 2) * 0.06;
      const looseTip = {
        x: clamp(midX + Math.cos(fall) * upperLen * 0.35, 10, W - 10),
        y: clamp(midY + Math.sin(fall) * upperLen, this.safeTop() + 20, this.H - 30),
      };
      ctx.strokeStyle = "rgba(10,40,60,0.28)";
      ctx.lineWidth = thickness + 2;
      ctx.beginPath();
      ctx.moveTo(midX, midY);
      ctx.quadraticCurveTo(midX + (looseTip.x - midX) * 0.2 + 6, (midY + looseTip.y) / 2, looseTip.x, looseTip.y);
      ctx.stroke();
      const brokenGrad = ctx.createLinearGradient(midX, midY, looseTip.x, looseTip.y);
      brokenGrad.addColorStop(0, skin.color || "#b8793c");
      brokenGrad.addColorStop(1, "#fff3d0");
      ctx.strokeStyle = brokenGrad;
      ctx.lineWidth = thickness * 0.85;
      ctx.stroke();
      // 断口：露出的浅色木芯 + 几粒飞散木屑。
      ctx.strokeStyle = "#fff1c8";
      ctx.lineWidth = Math.max(1.5, thickness * 0.5);
      ctx.beginPath();
      ctx.moveTo(midX - thickness * 0.7, midY + 1);
      ctx.lineTo(midX + thickness * 0.7, midY - 1);
      ctx.stroke();
      ctx.fillStyle = "#ffe6a8";
      for (let i = 0; i < 4; i += 1) {
        const sa = this.time * 0.6 + i * 1.7;
        ctx.beginPath();
        ctx.arc(midX + Math.cos(sa) * (6 + i * 3), midY + Math.sin(sa) * (5 + i * 2), 1.4, 0, Math.PI * 2);
        ctx.fill();
      }
      // 断竿后线组已脱落，不再画导线环和完整竿稍。
      ctx.restore();
      return lowerEnd;
    }
    // 绕线轮：压在握拳上，让"手攥着竿柄"的关系一眼可见（升级后多一圈金色外环）。
    const reelX = hand.x + 4;
    const reelY = hand.y + 5;
    ctx.fillStyle = level >= 3 ? "#ffd15c" : "#d9e6ee";
    ctx.beginPath();
    ctx.arc(reelX, reelY, 8 + level * 0.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = skin.accent || "#5a6c78";
    ctx.lineWidth = 1.8;
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(reelX, reelY, 2.6, 0, Math.PI * 2);
    ctx.fillStyle = "#5b7486";
    ctx.fill();
    // 导线环跟着竿身分段画。
    const rings = 3 + Math.floor(level / 2);
    for (let i = 1; i <= rings; i += 1) {
      const t = i / (rings + 1);
      const gx = lerp(hand.x, tip.x, t) + 4 * Math.sin(Math.PI * t);
      const gy = lerp(hand.y, tip.y, t) + 4 * Math.sin(Math.PI * t);
      ctx.strokeStyle = "rgba(255,248,214,0.75)";
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.arc(gx, gy, 2.4, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.restore();
    return tip;
  }

  /**
   * 抛竿挥动过程中的线和小钓饵：线不是钉在竿稍下方的一小截，而是随竿的角速度
   * 被甩出去——前挥时绷直甩长、落在竿稍运动的反方向，蓄力/收势慢下来时缩短下垂。
   * 前挥出手那一刻才进入 casting 由 drawAboveFishing 抛出去。
   */
  drawSwingLine(ctx, tip) {
    const p = clamp(1 - this.castAnim / CAST_DUR, 0, 1);
    const off = swingLineOffset(p);
    const bx = clamp(tip.x + off.x, 8, W - 8);
    const by = clamp(tip.y + off.y, this.safeTop() + 18, this.H - 40);
    const lineSkin = equippedSkin(this.save, "line") || { color: "rgba(255,255,255,0.9)" };
    const cx = (tip.x + bx) / 2;
    const cy = (tip.y + by) / 2 + off.slack;
    ctx.save();
    // 线尾加一道深色描边，甩到亮背景前也看得清。
    ctx.lineCap = "round";
    ctx.strokeStyle = lineSkin.dark || "rgba(30,70,96,0.42)";
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.moveTo(tip.x, tip.y);
    ctx.quadraticCurveTo(cx, cy, bx, by);
    ctx.stroke();
    ctx.strokeStyle = lineSkin.color || "rgba(255,255,255,0.9)";
    ctx.lineWidth = 1.3;
    ctx.stroke();
    // 小钓饵：甩直时顺着线方向被拉长，松弛时缩成圆垂在竿稍下。
    const floatSkin = equippedSkin(this.save, "float") || { color: "#ff7d6b" };
    const lineAngle = Math.atan2(by - cy, bx - cx);
    ctx.translate(bx, by);
    ctx.rotate(lineAngle);
    ctx.fillStyle = floatSkin.color || "#ff7d6b";
    ctx.beginPath();
    ctx.ellipse(0, 0, 3.6 + off.energy * 2.4, 5.6 - off.energy * 1.6, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = "rgba(255,255,255,0.9)";
    ctx.lineWidth = 1;
    ctx.stroke();
    ctx.restore();
  }

  drawRodLine(ctx, tip, surfaceY) {
    const bobX = this.hook ? clamp(this.hook.x, 20, W - 20) : W * 0.66;
    const bite = this.phase === "bite" || this.phase === "tug";
    const bobY = surfaceY + Math.sin(this.time * (bite ? 20 : 3.2)) * (bite ? 5 : 2);
    const lineSkin = equippedSkin(this.save, "line") || { color: "rgba(255,255,255,0.9)" };
    ctx.save();
    ctx.strokeStyle = lineSkin.color || "rgba(255,255,255,0.9)";
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(tip.x, tip.y);
    ctx.quadraticCurveTo(tip.x + 6, (tip.y + bobY) / 2, bobX, bobY);
    ctx.stroke();
    const floatSkin = equippedSkin(this.save, "float") || { color: "#ff7d6b" };
    ctx.fillStyle = floatSkin.color || "#ff7d6b";
    ctx.beginPath();
    ctx.ellipse(bobX, bobY, 4.5, 7, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = "rgba(255,255,255,0.9)";
    ctx.lineWidth = 1.2;
    ctx.stroke();
    ctx.restore();
  }

  drawAboveWater() {
    const hint = this.phase === "intro" || this.phase === "idle";
    const reveal = this.fishingForegroundAlpha();
    // 咬钩横幅、收线按钮、气泡文字与上鱼出水动画都走全局 HUD 流程，不读这个值。
    const hasLine = this.showFishingForeground() && this.hook
      && ["casting", "waiting", "bite", "tug"].includes(this.phase);
    const slide = reveal > 0 && reveal < 1 ? fgSlide(this.lookX, W) : null;

    // 钓鱼朝向/完全转出：原路径直接画，不必开离屏图层。
    if (!slide) {
      this.drawSunsetScene({ rod: true, hint });
      if (hasLine) this.drawAboveFishing(reveal);
      return;
    }

    // 转头过程中：背景与全局提醒照常画在主画布；近景（船/人/竿/线/漂）整体
    // 随视角朝一侧滑动，比背景走得快，像真的在转镜头。滑到屏幕边缘时用柔化
    // 渐变淡出，因此是"渐渐消失在一侧 / 从一侧慢慢出现"，而不是原地擦除。
    this.drawSunsetScene({ rod: false, hint, foreground: false });
    const { layer, ctx: lctx } = this.prepareForegroundLayer();
    lctx.save();
    lctx.translate(slide.dx, 0);
    if (this._fgLayout && this.images.angler?.width) {
      this.drawAnglerBoat(lctx, this.images.angler, this._fgLayout, 1);
    }
    this.drawSunsetScene({
      ctx: lctx, rod: true, hint: false,
      background: false, overlays: false, fgAlpha: 1,
    });
    if (hasLine) this.drawAboveFishing(1, lctx);
    lctx.restore();

    // 边缘羽化强度随滑动进度增长，刚开始转头时画面与静止前景完全连续。
    const fade = Math.min(FISHING_EDGE_FEATHER, W * 0.12) * slide.progress;
    if (fade > 0.5) {
      lctx.save();
      lctx.globalCompositeOperation = "destination-in";
      const mask = lctx.createLinearGradient(0, 0, W, 0);
      mask.addColorStop(0, "rgba(0,0,0,0)");
      mask.addColorStop(fade / W, "rgba(0,0,0,1)");
      mask.addColorStop(1 - fade / W, "rgba(0,0,0,1)");
      mask.addColorStop(1, "rgba(0,0,0,0)");
      lctx.fillStyle = mask;
      lctx.fillRect(0, 0, W, this.H);
      lctx.restore();
    }

    this.ctx.save();
    this.ctx.drawImage(layer, 0, 0, W, this.H);
    this.ctx.restore();
  }

  /**
   * 切换水面/水下视角。quiet 只关提示；transient 表示玩法自动切镜，
   * 不写进存档，玩家下次进关仍按自己的视角偏好开始。
   */
  setView(view, quiet = false, transient = false) {
    const next = view || (this.view === "under" ? "above" : "under");
    if (next === this.view) return;
    this.view = next;
    if (!transient) {
      this.save.waterView = next;
      this.persist();
    }
    // 切到水下时立刻把鱼的屏幕坐标同步为世界投影（否则首帧还是水面的旧坐标，
    // 会看到鱼闪一下再跳）。巡游鱼才有投影，接近/咬钩中的鱼由各自逻辑接管。
    if (next === "under") {
      for (const fish of this.fish) {
        if (!fish.approaching && fish.worldX != null) fish.x = this.lookScreenX(fish.worldX);
      }
      // 鱼群是按进入关卡时的视角（水面）生成的；首次切到水下时补足到水下密度，
      // 让整条世界带上都有鱼，转头才看得到不同方向。
      const target = this.communityTarget();
      // 只撒常驻小鱼：旧版这里按海域权重抽，把鲨鱼/鲸鱼直接撒满整条带（截图一堆大生物的根因）。
      while (this.fish.length < target) {
        this.fish.push(this.makeFish(false, { def: this.communityFish(this.communityUsed()) }));
      }
    }
    if (!quiet) this.showToast(next === "above" ? "水面视角：看浮漂和鱼跃" : "水下视角：看鱼群游过来");
    playClick();
  }

  toggleView() {
    this.setView();
  }

  /** 咬钩提示：水面用玻璃卡片弹出，水下继续用浮动横幅，都带倒计时环。 */
  drawBiteBanner() {
    const ctx = this.ctx;
    const cx = W / 2;
    const cy = this.view === "above" ? this.H * 0.33 : this.H * 0.28;
    const ratio = clamp(this.biteT / this.biteMax, 0, 1);
    if (this.view === "above") this.drawGlassPanel(cx - 100, cy - 42, 200, 84, 20, 0.9);
    ctx.save();
    const ringX = this.view === "above" ? cx - 62 : cx;
    const ringY = this.view === "above" ? cy : cy;
    ctx.beginPath();
    ctx.arc(ringX, ringY, 30, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * ratio);
    ctx.strokeStyle = ratio > 0.4 ? "#ffd75c" : "#ff7c65";
    ctx.lineWidth = 6;
    ctx.lineCap = "round";
    ctx.stroke();
    // 环里的小鱼图标，跟着倒计时轻轻摆尾。
    ctx.fillStyle = "#fff8e7";
    ctx.beginPath();
    ctx.ellipse(ringX - 3, ringY, 12, 7, Math.sin(this.time * 14) * 0.12, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(ringX + 8, ringY);
    ctx.lineTo(ringX + 18, ringY - 7);
    ctx.lineTo(ringX + 18, ringY + 7);
    ctx.closePath();
    ctx.fill();
    const tx = this.view === "above" ? cx + 18 : cx;
    const ty1 = this.view === "above" ? cy - 15 : cy + 38;
    this.drawArtText("咬钩了！", tx, ty1, 23, this.view === "above" ? INK : "#fff7cf", this.view === "above" ? null : "#a3560f", 200);
    this.drawArtText(this.view === "above" ? "点浮漂 / 按钮收线" : "快收线！", tx, ty1 + 28, this.view === "above" ? 12 : 19,
      this.view === "above" ? "#2f83b4" : "#fffdf2", this.view === "above" ? null : "#a3560f", 200);
    ctx.restore();
  }

  /**
   * 咬钩/收线时的生物：把「嘴尖」精确咬在钩尖上，身体朝外侧展开。
   * 之前用写死偏移把贴图中心摆在钩旁，所以钩挂在龟壳/鱼身上而不是嘴；
   * 且用的是图鉴竖图/盘龙图，姿态也不对。现在按每种生物的嘴锚点 + 游动风格绘制。
   */
  /**
   * 咬钩姿态：完全由钩的位置、鱼种和"头朝哪边"决定，不含抖动/摆尾等时间量。
   * 接近动画的终点与咬钩绘制共用这一套姿态，鱼才是平滑游到钩上咬住，
   * 而不是在咬钩那一帧从别处瞬移过来 + 掉头 + 缩放。
   * headRight 省略时按贴图默认朝向；接近时传入鱼的游向，让头始终朝前进方向。
   */
  /** 当前钩应朝哪边：一旦抛出就不再反悔，咬钩生物必须自己游到合适的角度。 */
  hookHeadRight() {
    if (this.phase === "bite" || this.phase === "tug" || this.phase === "landing") {
      return this.hookedHeadRight ?? this.hookFacing ?? true;
    }
    // 抛竿/等待/接近全程用同一个朝向，杜绝「生物从左边来、钩却突然翻过去」的瞬间变脸。
    return this.hookFacing ?? true;
  }

  /**
   * 钩尖上饵料的屏幕坐标：与 drawLineAndHook 的「钩眼 → 旋转 → 镜像 → 钩尖偏移」
   * 变换严格一致。鱼饵特效必须围绕这枚饵聚拢，而不是以钩眼为中心罩住整条钩。
   */
  hookBaitPoint() {
    const art = this.images?.hook;
    const hw = 34;
    const hh = art ? hw * (art.height / art.width) : 48;
    let bx = (HOOK_TIP.x - HOOK_EYE.x) * hw;
    const by = (HOOK_TIP.y - HOOK_EYE.y) * hh;
    if (this.hookHeadRight() === false) bx = -bx;
    const ang = this.hook.angle || 0;
    const c = Math.cos(ang);
    const s = Math.sin(ang);
    return { x: this.hook.x + bx * c - by * s, y: this.hook.y + bx * s + by * c };
  }

  hookPose(def, headRight = null) {
    const spec = swimSpec(def.colorKey);
    const art = this.images[spec.art];
    const width = def.displayWidth * SCALE * 0.92;
    const height = art ? width * (art.height / art.width) : width;
    // 钩尖：钩贴图左上对齐在 (hook - eye*size) 处；锚点统一在 presentation.js，
    // 换重型钩贴图时只改那里，鱼嘴/鱼线的咬合计算不变。
    const hookArt = this.images.hook;
    const hw = 34;
    const hh = hookArt ? hw * (hookArt.height / hookArt.width) : 48;
    // 钩贴图固定「环在右上、尖端在左侧」。鱼头朝左时把钩水平镜像，
    // 环才会落在鱼嘴的前上方、尖端朝右扎进嘴，而不是挂在鱼背上。
    const hookFlipped = headRight === false;
    const tipDX = (HOOK_TIP.x - HOOK_EYE.x) * hw;
    const tipX = this.hook.x + (hookFlipped ? -tipDX : tipDX);
    const tipY = this.hook.y + (HOOK_TIP.y - HOOK_EYE.y) * hh;
    const mouth = mouthAnchor(def.colorKey, def.faceRight);
    // 人形/头足类用自己贴图里真实的手/触手拎住钩尖，比用嘴叼更符合它们的身份。
    // 锚点已逐张量到真实手上，钩尖直接对准它，不再画贴图里不存在的手臂。
    const grab = isGrabCreature(def.colorKey) ? grabAnchor(def.colorKey) : null;
    // 头朝行进方向；接近与咬钩用同一个 flip，鱼到嘴边不会突然掉头。
    const flip = swimFlip(swimArtFacing(def), headRight ?? true);
    // 头略朝钩内倾；镜像后倾角取反。抓钩/水母/海马/甲壳类身体不该大幅倾斜，倾角更小。
    const upright = grab || spec.style === "jelly" || spec.style === "seahorse" || spec.style === "crawl";
    const tilt = flip ? (upright ? -0.1 : -0.2) : (upright ? 0.1 : 0.2);
    // 水母保持正立（伞帽在上、触手垂下），用中轴那束触手卷住钩尖。
    // 锚点固定在 x=0.5 的触须束上：钩尖落在这里，钩身向右上连到钩柄，
    // 钩柄就停在伞盖右缘外，鱼线从上方垂下不会穿过伞盖中心。
    // 早期用 flip?0.70:0.30 的侧边锚点会把钩柄留在伞盖里，线穿伞盖。
    const anchor = grab
      ? (spec.style === "jelly" ? { ...grab, x: 0.5 } : grab)
      : mouth;
    // 反算中心：嘴正好落在钩尖；拟人生物则让贴图里真实的手"拎住钩柄"——
    // 钩柄在钩尖的右上方（钩贴图 eye≈(0.7,0.14)、尖≈(0.03,0.68)），
    // 手落在钩柄上、钩尖自然垂在手下，像提着灯笼，比让钩穿过身体体面得多。
    // 水母：让「钩尖」直接落在侧触须上（锚点 y≈0.68），钩身向上连到钩柄，
    // 钩柄就停在伞盖侧上方，鱼线从上方垂下不会穿过伞盖中心。
    // 早期把「钩柄」当落点，钩尖会被甩到图底外（y≈0.93）——看着像钩子钩在旁边、
    // 水母只是浮在附近，而不是被钓住。头足类仍按腕足拎钩柄处理。
    const isJellyGrab = grab && spec.style === "jelly";
    let target;
    if (isJellyGrab) target = { x: tipX, y: tipY };
    else if (grab) target = {
      // 先由钩尖回到挂线环（钩柄），再让手落在柄上：换钩贴图也不会把手甩偏。
      x: tipX + (flip ? -1 : 1) * (HOOK_EYE.x - HOOK_TIP.x) * hw
        + (flip ? 1 : -1) * width * grab.gap,
      y: tipY + (HOOK_EYE.y - HOOK_TIP.y) * hh,
    };
    else target = { x: tipX, y: tipY };
    const center = biteCenter(anchor, width, height, flip, tilt, target);
    // headOnRight 指"咬钩贴图头朝哪边"：用游动贴图真实朝向，而非图鉴竖图朝向。
    // 鲸鲨图鉴朝左但游动贴图头在右，用错会让 drawMarineSwim 把摆幅打到头部。
    return { spec, art, width, height, mouth, grab, flip, tilt, headOnRight: swimArtFacing(def),
      highTier: isHighTier(def.tier),
      tipX, tipY, cx: center.cx, cy: center.cy };
  }

  /**
   * 按给定中心画一条"已咬钩/正接近"的生物，姿态参数来自 hookPose。
   * reach: 抓钩手臂的伸出比例 0~1。接近途中从 0 渐增，只有最后一小段才把手伸向钩，
   * 咬钩/收线时为 1。这样既不会在远处横着伸出长手臂，也不会咬钩瞬间凭空冒出手。
   */
  drawBitePose(pose, cx, cy, phase, wagAmount, tiltScale = 1, reach = 1) {
    const { spec, art, width, flip, tilt } = pose;
    if (!art) return;
    const angle = tilt * tiltScale;
    if (spec.style === "turtle") {
      this.drawTurtlePaddle(art, cx, cy, width, flip, phase, angle);
    } else if (spec.style === "dragon") {
      this.drawDragonWave(art, cx, cy, width, flip, true, phase, wagAmount, angle);
    } else if (spec.style === "marine") {
      // 大型海洋生物咬钩：尾鳍挣扎式上下摆，幅度比巡游更大。
      const headAtRight = pose.headOnRight !== false;
      const amp = clamp(width * 0.11 + wagAmount, 12, 34);
      this.drawMarineSwim(art, cx, cy, width, phase, flip, headAtRight, amp, angle);
    } else if (spec.style === "ray") {
      this.drawRayFlap(art, cx, cy, width, phase, flip, angle);
    } else if (spec.style === "soft") {
      this.drawSoftWag(art, cx, cy, width, angle, { phase, amount: wagAmount * 0.62 }, flip, pose.headOnRight);
    } else if (spec.style === "cephalopod") {
      // 咬钩/收线：只锁贴钩柄那条腕足（grabLock + grabX），其余腕足继续摆动，
      // 挣扎感另由整体抖动 wagAmount 表达——既贴得住钩，又不会像整只冻住。
      this.drawCephalopodSwim(art, cx, cy, width, phase, flip, angle, 1,
        pose.grab ? true : false, pose.grab ? pose.grab.x : 0.5);
    } else if (spec.style === "jelly") {
      this.drawJelly(art, cx, cy, width, phase, flip, 1, false);
    } else if (spec.style === "crawl") {
      this.drawCrawl(art, cx, cy, width, phase, flip, angle);
    } else if (spec.style === "seahorse") {
      this.drawSeahorse(art, cx, cy, width, phase, flip, angle);
    } else if (spec.style === "queen") {
      this.drawQueenSway(art, cx, cy, width, phase, flip, angle);
    } else if (spec.style === "tentacle") {
      this.drawTentacleSwim(art, cx, cy, width, phase, flip, angle);
    } else if (pose.highTier && spec.style === "fish") {
      // 传说侧视大鱼（金帆鱼/珊瑚麒麟/幽蓝海鲲/星图鱼）与水族馆保持同一套行波：
      // 512 方图鱼身只占中段，竖切片摆尾在钓鱼大图下同样显得死板。
      // 咬钩挣扎时叠加 wagAmount，比巡游更用力。
      this.drawMarineSwim(art, cx, cy, width, phase, flip,
        pose.headOnRight !== false, clamp(width * 0.15 + wagAmount * 0.6, 14, 36), angle);
    } else if (spec.style === "drift") {
      this.drawFish(art, cx, cy, width, angle, { phase: 0, amount: 0 }, flip, pose.headOnRight);
    } else {
      this.drawFish(art, cx, cy, width, angle, { phase, amount: wagAmount }, flip, pose.headOnRight);
    }
    // 手/触手是贴图本身的一部分（锚点已量到真实手上），由 hookPose 把钩尖对准它，
    // 这里不再额外画手臂——此前画出来的那条正是"第三只手"的来源，已彻底停用。
    // drawGrabArm 保留实现但无生物再走这条路径。
  }

  /**
   * 人形/头足类生物的手臂：从贴图中的肩/前肢根部画一条有厚度的曲线伸到钩尖，
   * 末端画手掌（或触手卷曲）扣住钩。整条手臂在生物之上、钩之下，读起来就是"拉住钩"。
   */
  drawGrabArm(pose, cx, cy, angle, reach = 1) {
    const ctx = this.ctx;
    const g = pose.grab;
    let lx = (g.x - 0.5) * pose.width;
    const ly = (g.y - 0.5) * pose.height;
    if (pose.flip) lx = -lx;
    const cos = Math.cos(angle || 0);
    const sin = Math.sin(angle || 0);
    const sx = cx + lx * cos - ly * sin;
    const sy = cy + lx * sin + ly * cos;
    const tx = pose.tipX;
    const ty = pose.tipY;
    const dx = tx - sx;
    const dy = ty - sy;
    const dist = Math.hypot(dx, dy) || 1;
    const ux = dx / dist;
    const uy = dy / dist;
    const nx = -uy;
    const ny = ux;
    // 手腕停在钩尖前一点，手掌再扣上去；整条手臂是一根从肩膀渐细到手腕的填充带。
    // 关键：伸出长度封顶为体宽的合理比例（小臂长度），绝不允许手臂超过生物本身尺寸——
    // 钩还在远处时只伸到"够得着的最大臂长"，随鱼靠近钩才真正扣住。
    const maxReach = pose.width * 0.16;
    const want = Math.min(dist - 6, maxReach) * reach;
    const wristX = sx + ux * want;
    const wristY = sy + uy * want;
    const bend = Math.min(12, dist * 0.22) * (pose.flip ? -1 : 1);
    const cxp = (sx + wristX) / 2 + nx * bend;
    const cyp = (sy + wristY) / 2 + ny * bend;
    const shoulderW = Math.max(4, pose.width * 0.038);
    const wristW = Math.max(2.4, pose.width * 0.022);
    ctx.save();
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.beginPath();
    ctx.moveTo(sx + nx * shoulderW, sy + ny * shoulderW);
    ctx.quadraticCurveTo(cxp + nx * shoulderW * 0.7, cyp + ny * shoulderW * 0.7, wristX + nx * wristW, wristY + ny * wristW);
    ctx.lineTo(wristX - nx * wristW, wristY - ny * wristW);
    ctx.quadraticCurveTo(cxp - nx * shoulderW * 0.7, cyp - ny * shoulderW * 0.7, sx - nx * shoulderW, sy - ny * shoulderW);
    ctx.closePath();
    ctx.fillStyle = g.color;
    ctx.strokeStyle = "rgba(28, 46, 68, 0.42)";
    ctx.lineWidth = 1.5;
    ctx.fill();
    ctx.stroke();
    ctx.strokeStyle = "rgba(255,255,255,0.34)";
    ctx.lineWidth = 1.3;
    ctx.beginPath();
    ctx.moveTo(sx + nx * shoulderW * 0.45, sy + ny * shoulderW * 0.45);
    ctx.quadraticCurveTo(cxp + nx * shoulderW * 0.35, cyp + ny * shoulderW * 0.35,
      wristX + nx * wristW * 0.45, wristY + ny * wristW * 0.45);
    ctx.stroke();
    // 手掌 + 三根手指/触手从掌边弯向钩尖，末端围出一个扣住钩的缺口。
    ctx.fillStyle = g.color;
    ctx.strokeStyle = "rgba(28, 46, 68, 0.42)";
    ctx.beginPath();
    ctx.ellipse(wristX, wristY, wristW * 1.35, wristW * 1.1, Math.atan2(uy, ux), 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    const tentacle = g.id === "kraken" || g.id === "abyssdemon";
    // 手臂真的够到钩时才让手指绕住钩尖；还在半途时手指只短距离前伸，
    // 否则手指会从半空的手腕一路拉到钩，又变成一条细长的"假手"。
    const gripped = want >= dist - 8;
    const gripX = gripped ? tx : wristX + ux * wristW * 1.6;
    const gripY = gripped ? ty : wristY + uy * wristW * 1.6;
    for (let i = -1; i <= 1; i += 1) {
      const off = i * wristW * 0.85;
      const fx = wristX + nx * off;
      const fy = wristY + ny * off;
      ctx.beginPath();
      ctx.moveTo(fx, fy);
      ctx.quadraticCurveTo(
        fx + ux * 5 + nx * off * 0.35, fy + uy * 5 + ny * off * 0.35,
        gripX + nx * off * 0.7 - ux * 1, gripY + ny * off * 0.7 - uy * 1,
      );
      ctx.strokeStyle = g.color;
      ctx.lineWidth = Math.max(2, pose.width * 0.016);
      ctx.stroke();
    }
    if (tentacle && gripped) {
      ctx.strokeStyle = "rgba(255,255,255,0.5)";
      ctx.lineWidth = 1.3;
      ctx.beginPath();
      ctx.arc(tx, ty, wristW * 1.5, Math.atan2(uy, ux) - 1.1, Math.atan2(uy, ux) + 3.9);
      ctx.stroke();
    }
    ctx.restore();
  }

  /**
   * 出水悬挂时鱼要头朝上、身体竖直吊在钩上，而不是横着飘。
   * 旋转中心取【鱼嘴/钩尖 pose.tipX/tipY】：嘴始终咬在钩尖上不脱开，只有身体绕嘴立起。
   * 随上浮进度从横着(0)平滑立到竖直(±90°)，出水后完全竖直，不会瞬间翻面。
   * 咬钩/收线阶段（水下挣扎）仍保持横着游动的姿态，只有 landing 才立。
   */
  hangAngle() {
    if (this.phase !== "landing" || !this.hooked) return 0;
    // 只有【原本水平侧视】的贴图才需要绕钩尖立起 90°、让头朝上竖直吊着。
    // 其余绘制风格（正面圆脸 drift/crawl、水母 jelly、头足 cephalopod、
    // 竖直海马 seahorse、人鱼/仙灵 soft、正面传说 queen/tentacle）贴图本身就
    // 正立朝前或竖直头朝上，若再转 90° 会整个侧翻躺倒、脸横过来——这正是
    // 玩家看到的"还有生物被垂直转 90 度"。这类一律保持正立，angle=0。
    if (!SIDE_HANG_STYLES.has(swimSpec(this.hooked.colorKey).style)) return 0;
    const headRight = this.hookedHeadRight ?? this.hookFacing ?? true;
    // canvas y 轴向下：头朝右时绕嘴逆时针 90°(-π/2)才让头朝上；头朝左反之。
    const target = headRight ? -Math.PI / 2 : Math.PI / 2;
    const l = this.landing;
    const p = l ? smoothstep(clamp(l.t / Math.max(0.1, l.riseDur), 0, 1)) : 1;
    return target * p;
  }

  drawHookedFish() {
    const def = this.hooked;
    if (!def || !this.hook) return;
    const pose = this.hookPose(def, this.hookedHeadRight ?? null);
    if (!pose.art) return;
    const struggling = this.phase === "tug";
    const shake = struggling ? Math.sin(this.time * 34) * 3 : Math.sin(this.time * 18) * 1.2;
    const phase = this.time * (struggling ? 22 : 12);
    const hookedDir = this.hookedHeadRight === false ? -1 : 1;
    const ctx = this.ctx;
    const hang = this.hangAngle();
    if (hang) {
      // 绕钩尖（鱼嘴）整体旋转，鱼本体与专属特效一起立起，相对位置不变。
      ctx.save();
      ctx.translate(pose.tipX, pose.tipY);
      ctx.rotate(hang);
      ctx.translate(-pose.tipX, -pose.tipY);
    }
    // 头后白光先画：潮汐海妖的光圈只在脑后，不会盖住咬钩时的脸和身体。
    this.drawMoodBacklight(def, pose.cx + shake, pose.cy, pose.width, { dir: hookedDir });
    this.drawBitePose(pose, pose.cx + shake, pose.cy, phase, struggling ? 12 : 6);
    if (isHighTier(def.tier)) {
      const dir = this.hookedHeadRight === false ? -1 : 1;
      this.drawSignatureFx(def, pose.cx + shake, pose.cy, pose.width, {
        dir, intensity: struggling ? 1.5 : 1.2,
      });
      // 咬钩瞬间：钩尖爆开一圈金环 + 从嘴边浮起的稀有度称号，强调「大物上钩」。
      if (this.phase === "bite") {
        const age = this.biteMax - this.biteT;
        const p = clamp(age / 0.9, 0, 1);
        const myth = def.tier === "myth";
        ctx.save();
        ctx.globalAlpha = (1 - p) * 0.9;
        ctx.strokeStyle = myth ? "#ffcf8a" : "#ffd982";
        ctx.lineWidth = 3 * (1 - p) + 1;
        ctx.beginPath();
        ctx.arc(pose.tipX, pose.tipY, 8 + p * pose.width * 0.55, 0, Math.PI * 2);
        ctx.stroke();
        ctx.globalAlpha = clamp((0.9 - age) / 0.35, 0, 1) * 0.95;
        this.drawArtText(
          myth ? "神话上钩！" : "传说上钩！",
          pose.cx, pose.cy - pose.height * 0.55 - p * 22,
          14, myth ? "#fff0f8" : "#fff8df", myth ? "#c0388d" : "#b8631b", 120,
        );
        ctx.restore();
      }
    }
    if (hang) ctx.restore();
  }

  /**
   * 上鱼动画的水花部分。鱼本体由 drawHookedFish 统一画：
   * 水下随钩上浮、出水后挂在钩上，全程是同一条鱼，不会在切镜时替换成另一套姿态。
   */
  drawLanding() {
    const ctx = this.ctx;
    const l = this.landing;
    const splashSkin = equippedSkin(this.save, "splash");
    const splashColor = splashSkin?.color || "#eafaff";
    const splashLight = splashSkin?.id === "classic" ? "#ffffff" : splashColor;

    // 水柱 + 扩散水花环：出水瞬间在水面爆开一圈白色水花。
    if (l.splashed) {
      const since = l.t - l.dur * 0.42;
      const fade = clamp(1 - since / 0.72, 0, 1);
      ctx.save();
      ctx.globalAlpha = fade;
      // 水花环。
      ctx.strokeStyle = splashColor;
      ctx.lineWidth = 3.5;
      ctx.beginPath();
      ctx.ellipse(l.x, l.surfaceY, 18 + since * 90, (18 + since * 90) * 0.34, 0, 0, Math.PI * 2);
      ctx.stroke();
      // 水柱。
      const g = ctx.createLinearGradient(0, l.surfaceY, 0, l.surfaceY - 62);
      g.addColorStop(0, splashColor);
      g.addColorStop(1, "rgba(235,253,255,0)");
      ctx.fillStyle = g;
      ctx.globalAlpha = fade * 0.8;
      ctx.beginPath();
      ctx.moveTo(l.x - 18, l.surfaceY);
      ctx.quadraticCurveTo(l.x, l.surfaceY - 78, l.x + 18, l.surfaceY);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }

    // 水滴粒子：加描边让白色水滴在浅水背景上也看得清。
    ctx.save();
    for (const drop of l.splash) {
      const a = clamp(1 - drop.age / drop.life, 0, 1);
      if (a <= 0) continue;
      ctx.globalAlpha = a;
      ctx.fillStyle = splashLight;
      ctx.strokeStyle = "rgba(120, 200, 235, 0.9)";
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.arc(drop.x, drop.y, drop.r, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }
    ctx.restore();

  }

  /**
   * 普通侧身鱼摆尾：共享顶点的三角网格，头端锁定、尾端摆幅最大。
   * 旧版把贴图切成 12 条独立竖片，相邻条的 y 位移不同，鱼身会出现一排台阶状裂缝；
   * 现在上下缘用同一个连续位移场，相邻三角共用顶点，整条鱼始终是一张连贯的皮。
   * headOnRight 指贴图里头是否朝右。
   */
  drawFish(art, cx, cy, width, angle, wag, flip, headOnRight) {
    const ctx = this.ctx;
    const height = width * (art.height / art.width);
    const cols = 10;
    const rows = 2;
    const points = [];
    for (let j = 0; j <= rows; j += 1) {
      const v = j / rows;
      const row = [];
      for (let i = 0; i <= cols; i += 1) {
        const u = i / cols;
        // 头朝右时尾在左（u→0），头朝左时尾在右（u→1）。
        const tail = headOnRight ? 1 - u : u;
        const wave = Math.sin(wag.phase - tail * 2.6);
        const sway = wave * wag.amount * tail * tail;
        const edge = 1 - Math.abs(v - 0.5) * 0.12;
        const push = Math.abs(wave) * tail * wag.amount * 0.06;
        row.push({
          x: u * width + push,
          y: v * height + sway * edge,
        });
      }
      points.push(row);
    }
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(angle || 0);
    ctx.scale(flip ? -1 : 1, 1);
    ctx.translate(-width / 2, -height / 2);
    this.drawMeshTriangles(art, points, cols, rows, 0.02);
    ctx.restore();
  }

  /**
   * 共享顶点的三角网格仿射贴图：points[j][i] 是目标顶点（贴图左上角为原点、
   * 单位与 drawImage 目标一致），相邻格共用顶点，所以形变时相邻三角形绝不裂缝。
   * 调用方需先设好 ctx 的 translate/rotate/scale/translate(-w/2,-h/2)。
   */
  drawMeshTriangles(art, points, cols, rows, puff = 0.02) {
    const ctx = this.ctx;
    const cellW = art.width / cols;
    const cellH = art.height / rows;
    // 网格变形的接缝来自 canvas 的 clip 抗锯齿：相邻三角形各画一次，共享边上的
    // 半透明像素会露出背景，放大后就是生物身上一格格的横竖条纹（像被切割）。
    // 修法：每块 clip 顶点按【自身重心】向外扩固定 0.75px，让相邻三角形重叠约 1.5px，
    // 边上的半透明缝被邻块盖住；源纹理采样范围同步加大到覆盖外扩量，不会露底色。
    // 注意这里是固定像素而非按整图中心的比例外扩——后者外扩量随离中心距离增大，
    // 超出 pad 的部分没纹理可画，反而露出深色网格线。puff 参数保留仅为兼容调用签名。
    const seam = 0.75;
    const drawTri = (ax, ay, bx, by, sx2, sy2, p0, p1, p2) => {
      const vx = bx - ax;
      const vy = by - ay;
      const wx = sx2 - ax;
      const wy = sy2 - ay;
      const det = vx * wy - vy * wx;
      if (!Number.isFinite(det) || Math.abs(det) < 1e-3) return;
      const ex = p1.x - p0.x;
      const ey = p1.y - p0.y;
      const fx = p2.x - p0.x;
      const fy = p2.y - p0.y;
      const a = (ex * wy - fx * vy) / det;
      const b = (ey * wy - fy * vy) / det;
      const c = (fx * vx - ex * wx) / det;
      const d = (fy * vx - ey * wx) / det;
      if (![a, b, c, d].every(Number.isFinite)) return;
      const gx = (p0.x + p1.x + p2.x) / 3;
      const gy = (p0.y + p1.y + p2.y) / 3;
      const spread = (p) => {
        const dx = p.x - gx;
        const dy = p.y - gy;
        const len = Math.hypot(dx, dy) || 1;
        return { x: p.x + (dx / len) * seam, y: p.y + (dy / len) * seam };
      };
      const q0 = spread(p0);
      const q1 = spread(p1);
      const q2 = spread(p2);
      ctx.save();
      ctx.beginPath();
      ctx.moveTo(q0.x, q0.y);
      ctx.lineTo(q1.x, q1.y);
      ctx.lineTo(q2.x, q2.y);
      ctx.closePath();
      ctx.clip();
      ctx.transform(a, b, c, d, p0.x - a * ax - c * ay, p0.y - b * ax - d * ay);
      // 源纹理 pad 多留几像素，确保 clip 外扩后的每一处都有纹理可画，不露底色。
      const pad = 4;
      const srcX = Math.max(0, Math.min(ax, bx, sx2) - pad);
      const srcY = Math.max(0, Math.min(ay, by, sy2) - pad);
      const srcW = Math.min(art.width, Math.max(ax, bx, sx2) + pad) - srcX;
      const srcH = Math.min(art.height, Math.max(ay, by, sy2) + pad) - srcY;
      if (srcW > 0 && srcH > 0) ctx.drawImage(art, srcX, srcY, srcW, srcH, srcX, srcY, srcW, srcH);
      ctx.restore();
    };
    for (let j = 0; j < rows; j += 1) {
      for (let i = 0; i < cols; i += 1) {
        const sx = i * cellW;
        const sy = j * cellH;
        const p00 = points[j][i];
        const p10 = points[j][i + 1];
        const p01 = points[j + 1][i];
        const p11 = points[j + 1][i + 1];
        drawTri(sx, sy, sx + cellW, sy, sx, sy + cellH, p00, p10, p01);
        drawTri(sx + cellW, sy, sx + cellW, sy + cellH, sx, sy + cellH, p10, p11, p01);
      }
    }
  }

  /**
   * 人形/精灵类插画的二维柔性形变：脸、冠冕保持稳定，头发、衣摆/裙摆和鱼尾
   * 按离头部的距离做带相位延迟的行波。用三角网格仿射贴图，避免竖切片把身体撕开。
   */
  drawHumanoidSwim(art, cx, cy, width, phase, opts = {}) {
    const ctx = this.ctx;
    const {
      flip = false, angle = 0, amount = 8, headOnRight = true,
      tail = false, hair = true, dress = true, bob = 2, pulse = 0.015,
    } = opts;
    const height = width * (art.height / art.width);
    // 网格密度直接决定 clip/transform 的次数：10×7=140 块时单帧 ~18ms，手机上会卡住。
    // 6×4=48 块保留头发/裙摆/鱼尾的连续形变，又回到流畅区间。
    const cols = 6;
    const rows = 4;
    const smooth = (a, b, v) => {
      const t = clamp((v - a) / (b - a), 0, 1);
      return t * t * (3 - 2 * t);
    };
    const headU = headOnRight ? 0.74 : 0.26;
    const headV = 0.30;
    const handU = headOnRight ? 0.67 : 0.33;
    const nearU = headOnRight ? 0.56 : 0.44;
    const farU = headOnRight ? 0.85 : 0.15;
    const points = [];
    for (let j = 0; j <= rows; j += 1) {
      const v = j / rows;
      const row = [];
      for (let i = 0; i <= cols; i += 1) {
        const u = i / cols;
        const back = headOnRight ? 1 - u : u;
        const faceDist = Math.hypot((u - headU) * 1.25, (v - headV) * 1.45);
        const faceLock = smooth(0.09, 0.27, faceDist);
        const handLock = Math.max(
          Math.exp(-(((u - handU) / 0.07) ** 2 + ((v - 0.50) / 0.09) ** 2)),
          Math.exp(-(((u - nearU) / 0.07) ** 2 + ((v - 0.52) / 0.09) ** 2)),
          Math.exp(-(((u - farU) / 0.06) ** 2 + ((v - 0.52) / 0.09) ** 2)),
        );
        const mask = faceLock * (1 - Math.min(1, handLock) * 0.85);
        const hairW = hair ? smooth(0.12, 0.62, back) * (1 - smooth(0.42, 0.58, v)) * smooth(0.04, 0.14, v) : 0;
        const dressW = dress ? smooth(0.38, 0.60, v) * (1 - smooth(0.86, 0.98, u)) : 0;
        const tailW = tail ? smooth(0.40, 0.88, back) * smooth(0.42, 0.62, v) : 0;
        const waveA = Math.sin(phase - back * 3.2 + v * 1.1);
        const waveB = Math.sin(phase * 0.82 - back * 5.3 - v * 0.7);
        const dx = amount * mask * (hairW * 0.5 * waveB + dressW * 0.32 * waveA + tailW * 0.22 * waveB);
        const dy = amount * mask * (
          tailW * waveA + hairW * 0.72 * waveB + dressW * 0.5 * Math.sin(phase - v * 3.4)
        );
        row.push({
          x: -width / 2 + u * width + dx,
          y: -height / 2 + v * height + dy,
        });
      }
      points.push(row);
    }
    ctx.save();
    ctx.translate(cx, cy + Math.sin(phase * 0.7) * bob);
    ctx.rotate(angle || 0);
    if (pulse) {
      const s = 1 + Math.sin(phase * 0.7) * pulse;
      ctx.scale(s, s);
    }
    ctx.scale(flip ? -1 : 1, 1);
    this.drawMeshTriangles(art, points, cols, rows, 0.018);
    ctx.restore();
  }

  /** 人鱼/珊瑚仙灵：鱼尾、头发与衣饰都随水流起伏，脸保持稳定。 */
  drawSoftWag(art, cx, cy, width, angle, wag, flip, headOnRight) {
    this.drawHumanoidSwim(art, cx, cy, width, wag.phase, {
      flip, angle, amount: wag.amount, headOnRight,
      tail: true, hair: true, dress: true, bob: 2, pulse: 0.012,
    });
  }

  /** 珊瑚女皇：没有鱼尾，但长发与贝壳裙摆会随水流起伏。 */
  drawQueenSway(art, cx, cy, width, phase, flip = false, angle = 0) {
    this.drawHumanoidSwim(art, cx, cy, width, phase, {
      flip, angle, amount: 10, headOnRight: true,
      tail: false, hair: true, dress: true, bob: 2.5, pulse: 0.018,
    });
  }

  /**
   * 正面头足神话（北海巨妖/深渊恶魔）：脸锁定在右上，多条腕足【各自独立节律】地扭动。
   * 旧版借 drawHumanoidSwim 的统一步态，所有腕足共用同一个行波相位，
   * 看起来只是整只随水流飘，触手没有"自己乱动"的感觉。
   * 这里按贴图 u 方向把下半身切成 5~6 条腕足带，每条给独立相位/频率/摆幅，
   * 且越到腕足尖(v→1)摆幅越大；脸/眼睛区域用高斯锁完全稳定。
   * 位移场仍是 (u,v) 连续函数 + 共享顶点三角网格，相邻腕足带之间不会撕裂。
   */
  drawTentacleSwim(art, cx, cy, width, phase, flip = false, angle = 0) {
    const ctx = this.ctx;
    const height = width * (art.height / art.width);
    const cols = 10;
    const rows = 7;
    const smooth = (a, b, v) => {
      const t = clamp((v - a) / (b - a), 0, 1);
      return t * t * (3 - 2 * t);
    };
    // 北海巨妖头在右上 (u≈0.72, v≈0.32)，脸/眼睛要锁死。
    const headU = 0.72;
    const headV = 0.32;
    const points = [];
    for (let j = 0; j <= rows; j += 1) {
      const v = j / rows;
      const row = [];
      for (let i = 0; i <= cols; i += 1) {
        const u = i / cols;
        const faceDist = Math.hypot((u - headU) * 1.15, (v - headV) * 1.5);
        const faceLock = smooth(0.08, 0.30, faceDist); // 0=脸(锁) 1=远离脸(可动)
        // 腕足区：贴图下半部与左侧。离头部越远、越靠下，越属于自由腕足。
        const armMask = faceLock * smooth(0.30, 0.58, v + (1 - u) * 0.2);
        // 按 u 把腕足分成若干条，每条相位不同而连续（用 u*带数 的连续相位），
        // 避免硬分段在边界跳变撕裂；再叠加一个低频错拍让节律不整齐。
        const band = u * 4.2;
        const ph = phase * (1.05 + Math.sin(band * 1.7) * 0.2) + band * 1.9
          + Math.sin(phase * 0.43 + band) * 0.5;
        const tip = armMask * (0.24 + v * 0.9);         // 尖端到根部渐强
        const dx = Math.sin(ph) * tip * width * 0.050;  // 左右扭动
        const dy = Math.cos(ph * 0.83 + 0.7) * tip * height * 0.044; // 上下卷曲
        row.push({
          x: -width / 2 + u * width + dx,
          y: -height / 2 + v * height + dy,
        });
      }
      points.push(row);
    }
    ctx.save();
    ctx.translate(cx, cy + Math.sin(phase * 0.6) * height * 0.022);
    ctx.rotate(angle || 0);
    ctx.scale(flip ? -1 : 1, 1);
    this.drawMeshTriangles(art, points, cols, rows, 0.016);
    ctx.restore();
  }

  /**
   * 水母游动：伞帽与触须必须共用同一套呼吸缩放，接缝才不会裂开。
   * 触须整块绘制，用「以伞帽下缘为轴的连续水平剪切」让根部不动、越往下摆幅越大——
   * 这是连续仿射变换，没有切片边界，绝不会像逐行横切那样在行边界撕裂。
   */
  drawJelly(art, cx, cy, width, phase, flip, scale = 1, invert = false, lean = 0) {
    const ctx = this.ctx;
    const height = width * (art.height / art.width);
    // 伞帽收缩用非对称脉冲：快速收窄（喷水）→缓慢舒张（吸水），和真实水母一致。
    const jp = jellyPulse(phase);
    const pulse = (jp.thrust - 0.5) * 0.12;     // -0.06..0.06
    const capFrac = 0.54;                       // 伞帽占图高比例，下方是触须
    const capH = height * capFrac;
    const tentH = height - capH;
    const seamY = -height / 2 + capH;           // 伞帽下缘（触须根部）在图内的 y
    // 三只水母各有自己的冷光颜色；用图片对象身份识别，不改调用方接口。
    let tint = [206, 170, 255];
    if (art === this.images?.crownjelly || art === this.images?.crownjelly_blur) tint = [255, 104, 158];
    else if (art === this.images?.glowjelly || art === this.images?.glowjelly_blur) tint = [112, 222, 255];
    const rgb = `${tint[0]},${tint[1]},${tint[2]}`;
    ctx.save();
    ctx.translate(cx, cy);
    // 通透感：外层光晕是"光"而不是"颜色块"，只在轮廓外一圈，中心保持透明。
    // screen/lighter 会让水下背景继续透出来，绝不再出现灰实心伞盖。
    if (!invert) {
      ctx.save();
      ctx.globalCompositeOperation = "screen";
      const glowA = 0.07 + jp.thrust * 0.06 + Math.sin(phase * 4.3) * 0.012;
      const halo = ctx.createRadialGradient(0, -height * 0.05, width * 0.24,
        0, -height * 0.05, width * 0.62);
      halo.addColorStop(0, `rgba(${rgb},0)`);
      halo.addColorStop(0.62, `rgba(${rgb},${(glowA * 0.35).toFixed(3)})`);
      halo.addColorStop(0.84, `rgba(${rgb},${glowA.toFixed(3)})`);
      halo.addColorStop(1, `rgba(${rgb},0)`);
      ctx.fillStyle = halo;
      ctx.beginPath();
      ctx.ellipse(0, -height * 0.05, width * 0.62, height * 0.40, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
    // 被钓起的水母倒过来：触手朝上卷钩、伞帽垂在下方，旋转 180° 不改变半透明伞裙的完整性。
    if (invert) ctx.rotate(Math.PI);
    // 随水流轻微倾斜：脉冲喷射的瞬间身体会顺势偏一点，收势后慢慢回正。
    ctx.rotate(lean);
    ctx.scale((flip ? -1 : 1) * scale, scale);
    // 整体统一呼吸：伞帽和触须一起缩放，接缝处坐标完全一致，绝不会错位/裂开。
    ctx.scale(1 + pulse * 0.4, 1 - pulse * 0.5);
    // 触须：以伞帽下缘为轴的连续剪切，根部位移 0、末端最大。
    // 两段相差相位的剪切叠加成 S 形流动；第二遍低透明度只做"水的残影"，不是另一条水母。
    const swayA = Math.sin(phase * 1.9) * 0.20 + Math.sin(phase * 0.93 + 1) * 0.09;
    const swayB = Math.sin(phase * 1.9 + 1.7) * 0.16 + Math.sin(phase * 0.71 + 0.3) * 0.08;
    const drawTentacles = (sway, alpha, lift, mode = "source-over") => {
      ctx.save();
      ctx.globalCompositeOperation = mode;
      ctx.globalAlpha = alpha;
      ctx.translate(0, seamY + lift);
      ctx.transform(1, 0, sway, 1, 0, 0);       // x' = x + sway*y（y 相对伞帽下缘）
      ctx.drawImage(art,
        0, art.height * capFrac, art.width, art.height * (1 - capFrac),
        -width / 2, 0, width, tentH);
      ctx.restore();
    };
    drawTentacles(swayB, 0.24, 3, "screen");    // 水流残影只加光
    drawTentacles(swayA, 0.72, 0);              // 触须本体保留在亮水下的可读性
    // 伞帽：半透明 source-over 保留内部纹理，再叠 screen 高光把伞盖"点亮"。
    // 暗底已经在素材里挖空，所以 source-over 不会把亮蓝水面压成黑矩形。
    ctx.globalAlpha = 0.72;
    ctx.drawImage(art, 0, 0, art.width, art.height * capFrac,
      -width / 2, -height / 2, width, capH);
    ctx.globalCompositeOperation = "screen";
    ctx.globalAlpha = 0.45 + jp.thrust * 0.12;
    ctx.drawImage(art, 0, 0, art.width, art.height * capFrac,
      -width / 2, -height / 2, width, capH);
    // 生物发光高光：顶部一片柔白镜面反光，随脉冲呼吸。
    // 早先额外描过一道伞缘细亮弧，但它浮在伞盖外侧，看起来像一圈独立的白线，
    // 不像水母自身在发光；已移除，发光交给外围 halo 与这里贴合伞盖的柔和径向白斑。
    ctx.save();
    ctx.globalCompositeOperation = "screen";
    const spec = ctx.createRadialGradient(
      -width * 0.12, -height * 0.31, 0,
      -width * 0.12, -height * 0.31, width * 0.23);
    spec.addColorStop(0, "rgba(255,255,255,1)");
    spec.addColorStop(0.42, `rgba(${rgb},0.45)`);
    spec.addColorStop(1, `rgba(${rgb},0)`);
    ctx.globalAlpha = 0.70 + jp.thrust * 0.18;
    ctx.fillStyle = spec;
    ctx.beginPath();
    ctx.ellipse(-width * 0.12, -height * 0.31, width * 0.23, height * 0.11, -0.18, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
    ctx.restore();
    // 喷水时从伞缘逸出的微光气泡：随水流斜向上飘，不是固定角度的硬直线。
    ctx.save();
    ctx.globalCompositeOperation = "screen";
    const capSide = invert ? 1 : -1;
    for (let i = 0; i < 4; i += 1) {
      const t = ((phase * 0.38 + i * 0.27) % 1 + 1) % 1;
      const wobble = Math.sin(phase * 1.2 + i * 2.1) * width * 0.05;
      const x = cx + (flip ? 1 : -1) * (width * 0.30 + t * width * 0.18) + wobble;
      const y = cy + capSide * height * 0.14 - (invert ? -1 : 1) * t * height * 0.42;
      ctx.globalAlpha = (1 - t) * (0.16 + jp.thrust * 0.20);
      ctx.fillStyle = `rgb(${rgb})`;
      ctx.beginPath();
      ctx.arc(x, y, 1.1 + (1 - t) * 1.3, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  /**
   * 正面头足类游动（乌贼/章鱼/吸血乌贼/小飞象章鱼）：
   * 外套膜做轻微喷缩、两侧鳍反向扇动，下方各条腕足带不同相位地舒展摆动。
   * 用共享顶点三角网格，脸和眼睛所在的中心区域锁定不动；相邻格共用顶点，
   * 所以弯曲的腕足不会像竖切片那样在边界裂开。strength 为幅度倍率。
   */
  /**
   * 头足类（乌贼/章鱼/吸血乌贼/小飞象）游动：按真实机制而不是「划动腕足」。
   * 真实头足类靠外套膜肌肉收缩把水从漏斗喷出推进（水下火箭）：外套膜吸水扩张→收缩喷水，
   * 是【全区域同步】的涨缩，没有沿身体的行波（旧版 sin(phase - v*k) 的行波看起来像整条
   * 身体在扭动，是错的）。腕足游动时并拢保持流线型，只随水流轻摆，不主动划水；
   * 侧鳍波动辅助推进与转向。眼睛跟着外套膜等比缩放，不会被扭到脸外。
   *
   * 三个位移分量：
   *  1) 外套膜喷缩 breath：全区域同一个 sin(phase)，横向收窄/扩张 + 纵向反向伸缩（体积感）；
   *  2) 侧鳍 fin：外套膜两侧 v≈0.1~0.4 上下轻扇，沿鳍弧线传相位；
   *  3) 腕足 arm：v>0.5 根部不动、末端最大，向中轴轻微并拢 + 随水流轻摆（幅度收敛）。
   * 位移场是 (u,v) 连续函数 + 共享顶点三角网格，不会撕裂。
   */
  drawCephalopodSwim(art, cx, cy, width, phase, flip = false, angle = 0, strength = 1, grabLock = false, grabX = 0.5) {
    const ctx = this.ctx;
    const height = width * (art.height / art.width);
    const cols = 12;
    const rows = 10;
    const smooth = (a, b, v) => {
      const t = clamp((v - a) / (b - a), 0, 1);
      return t * t * (3 - 2 * t);
    };
    // 倍率上限 1.3：再大时相邻腕足的位移场会交叉，三角形行列式趋近 0。
    const power = clamp(Number.isFinite(strength) ? strength : 1, 0, 1.3);
    // 外套膜喷缩：全身同步，无 u/v 相位差。横向收缩时纵向略伸长，像吸满水再喷出。
    const breath = Math.sin(phase * 1.7);
    const squeezeX = -breath * 0.048 * power;
    const squeezeY = breath * 0.026 * power;
    const anchorU = 0.5;
    const anchorV = 0.30; // 缩放锚点：头的几何中心（眼睛后方）
    const armSway = Math.min(width, height) * 0.062 * power;
    const points = [];
    for (let j = 0; j <= rows; j += 1) {
      const v = j / rows;
      const row = [];
      const arm = smooth(0.50, 0.66, v);
      const tip = smooth(0.62, 1, v);
      for (let i = 0; i <= cols; i += 1) {
        const u = i / cols;
        // 1) 喷缩：外套膜同步涨缩，缩放中心固定在头中心，眼睛等比缩放不位移出脸。
        // grabLock 时喷缩只作用到头部（v<=0.5），腕足区不位移，卷曲处锚点严格保持稳定。
        const squeezeWeight = grabLock ? (1 - smooth(0.34, 0.52, v)) : 1;
        let dx = (u - anchorU) * width * squeezeX * squeezeWeight;
        let dy = (v - anchorV) * height * squeezeY * squeezeWeight;
        // 2) 侧鳍波动：外套膜两侧上下轻扇，沿鳍弧线传相位，只影响鳍带。
        const side = Math.abs(u - anchorU) * 2;
        const fin = smooth(0.62, 0.96, side) * smooth(0.06, 0.16, v) * (1 - smooth(0.32, 0.44, v));
        dy += Math.sin(phase * 2.4 - side * 2.0) * fin * height * 0.034 * power;
        dx += Math.sign(u - anchorU) * Math.cos(phase * 2.4 - side * 2.0) * fin * width * 0.012 * power;
        // 3) 腕足并拢 + 随流摆动：根部不动、末端最大；向中轴微收成流线型。
        const gather = -Math.sign(u - anchorU) * Math.min(1, Math.abs(u - anchorU) * 2.4);
        const armPhase = phase * 1.5 - v * 1.2 + (u - anchorU) * 4.0;
        // grabLock：只锁【贴住钩柄的那条腕足】(grabX 附近)，其余腕足照常随流摆动。
        // 旧版把全部腕足位移归零才导致咬钩时整只章鱼像死的；现在抓钩点仍严格锁定、
        // 不会「够不到钩柄」，但其他腕足持续舒展摆动，整只生物就活了。
        const hold = grabLock ? (1 - smooth(0.10, 0.30, Math.abs(u - grabX))) : 0;
        const armFree = 1 - hold;
        dx += arm * armFree * (gather * width * 0.032 + Math.sin(armPhase) * armSway * (0.45 + 0.55 * tip));
        dy += arm * armFree * Math.cos(armPhase * 0.85) * armSway * 0.55 * (0.4 + 0.6 * tip);
        // 网格点用「相对贴图左上角」的 0..width/0..height，与 drawMeshTriangles 的
        // 约定一致（调用方已 translate(-w/2,-h/2)）；此处若再减 width/2 会让整只
        // 头足类偏移半个身位——咬钩时表现为腕足够不到钩柄。
        row.push({
          x: u * width + dx,
          y: v * height + dy,
        });
      }
      points.push(row);
    }
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(angle || 0);
    ctx.scale(flip ? -1 : 1, 1);
    ctx.translate(-width / 2, -height / 2);
    this.drawMeshTriangles(art, points, cols, rows, 0.015);
    ctx.restore();
  }

  /**
   * 甲壳横行生物：用二维网格形变——身体/尾巴做屈伸波动，两只螯足各自开合划水。
   * 位移是网格坐标 (u,v) 的连续函数，相邻格位移接近，所以整只虾连贯不裂。
   * 贴图是斜上方视角，不做 90° 旋转（会变成纸片），靠形变让画面活起来。
   */
  /**
   * 甲壳横行类（龙虾/寄居蟹/帝王蟹）游动：共享顶点的三角网格仿射形变。
   * 旧版用 14×8 个独立矩形切片，螯足处的 clawDx 让相邻块水平错位，块间撕裂露出背景
   * （用户看到的"螃蟹爪子裂开"）。现在位移场由 (u,v) 连续决定、相邻格共享同一顶点，
   * 三角形之间绝不裂缝；螯足仍反相张合、尾扇蜷舒，但边缘连贯。
   * 8×5=40 格 80 三角，clip 开销远低于此前 140 块，手机上也流畅。
   */
  drawCrawl(art, cx, cy, width, phase, flip, angle = 0) {
    const ctx = this.ctx;
    const height = width * (art.height / art.width);
    const thrust = Math.sin(phase * 1.6);
    const cols = 8;
    const rows = 5;
    const points = [];
    for (let j = 0; j <= rows; j += 1) {
      const v = j / rows;                        // 0 上 → 1 下
      const row = [];
      for (let i = 0; i <= cols; i += 1) {
        const u = i / cols;                      // 0 左 → 1 右
        // 尾扇（右上）随腹部屈伸上下卷舒。
        const tail = Math.max(0, (u - 0.45) / 0.55) * Math.max(0, (0.55 - v) / 0.55);
        const tailDy = Math.sin(phase * 2 - u * 2.2) * tail * height * 0.09;
        // 两只螯（下方）反相张合，位移权重平滑过渡，避免局部突变。
        const clawBand = Math.max(0, (v - 0.5) / 0.5);
        const leftClaw = Math.max(0, 1 - Math.abs(u - 0.2) / 0.3);
        const rightClaw = Math.max(0, 1 - Math.abs(u - 0.62) / 0.3);
        const clawDx = clawBand * (leftClaw - rightClaw) * Math.sin(phase * 2.4) * width * 0.07;
        const clawDy = clawBand * (leftClaw + rightClaw) * Math.cos(phase * 2.4) * height * 0.035;
        // 步足随呼吸轻微起伏，整体连成一片。
        const legDy = clawBand * Math.sin(phase * 1.7 - u * 3) * height * 0.012;
        row.push({ x: u * width + clawDx, y: v * height + tailDy + clawDy + legDy });
      }
      points.push(row);
    }
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(angle + thrust * 0.04);
    ctx.scale((flip ? -1 : 1) * (1 + thrust * 0.025), 1);
    ctx.translate(-width / 2, -height / 2);
    this.drawMeshTriangles(art, points, cols, rows, 0.02);
    ctx.restore();
  }

  /**
   * 海马：竖直身体、卷尾在下。旧版把卷尾切成横条，条与条的水平位移不同会露缝；
   * 现在用共享顶点的三角网格，上半身锁定、卷尾从根部到末端平滑加大摆幅。
   * 背鳍高频扇动通过整体 scale 脉动表现，看起来像在水里立着划水。
   */
  drawSeahorse(art, cx, cy, width, phase, flip, angle = 0) {
    const ctx = this.ctx;
    const height = width * (art.height / art.width);
    const pitch = Math.sin(phase) * 0.09;
    const fin = Math.sin(phase * 3.4) * 0.02;
    const cols = 4;
    const rows = 7;
    const points = [];
    for (let j = 0; j <= rows; j += 1) {
      const v = j / rows;
      const row = [];
      for (let i = 0; i <= cols; i += 1) {
        const u = i / cols;
        const tail = Math.max(0, (v - 0.66) / 0.34);
        const sway = Math.sin(phase * 1.6 - tail * 2.4) * tail * tail * width * 0.07;
        row.push({
          x: u * width + sway,
          y: v * height + Math.cos(phase * 1.2) * tail * height * 0.006,
        });
      }
      points.push(row);
    }
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(angle + pitch);
    ctx.scale((flip ? -1 : 1) * (1 + fin), 1 - fin * 0.5);
    ctx.translate(-width / 2, -height / 2);
    this.drawMeshTriangles(art, points, cols, rows, 0.02);
    ctx.restore();
  }

  /**
   * 神龙游动：侧视贴图水平、头在右、尾在左。沿身体做「从头传向尾」的行波。
   * 旧版只有单条正弦、摆幅被压到体宽 5.5%、头端 35% 完全锁死，看着像纸片飘。
   * 新版用【主波 + 二次谐波】叠加出真正的 S 形蜿蜒：头端小幅引导（像在带路）、
   * 躯干双弯、尾部大幅甩动，再叠体积呼吸与前探后收的推进感——整条龙在水里游。
   */
  drawDragonWave(art, cx, cy, width, flip, headAtRight, phase, maxAmp, angle = 0) {
    const ctx = this.ctx;
    const height = width * (art.height / art.width);
    const cols = 24;
    const rows = 6;
    const ampCap = Math.min(maxAmp * 1.45, width * 0.135);
    const points = [];
    for (let j = 0; j <= rows; j += 1) {
      const v = j / rows;
      const row = [];
      for (let i = 0; i <= cols; i += 1) {
        const u = i / cols;                       // 0=贴图左 → 1=贴图右
        const tail = headAtRight ? 1 - u : u;     // 0=头 → 1=尾
        // 头端 16% 近乎锁定（嘴要稳稳咬钩），躯干起逐步放大，尾端摆幅最大。
        const body = clamp((tail - 0.16) / 0.84, 0, 1);
        // 主波从头传向尾 + 次波制造第二个弯折，两条不同频率叠加成有生命的 S 形。
        const main = Math.sin(phase * 0.92 - body * 4.4);
        const sub = Math.sin(phase * 1.45 - body * 7.1) * 0.34;
        const wave = main + sub;
        const amp = Math.pow(body, 1.12) * ampCap;
        // 头端引导：龙头自己也有小幅摆动，像在带路，不是被钉死的木雕。
        const headLead = Math.sin(phase * 0.92 + 0.55) * ampCap * 0.11 * (1 - clamp(body / 0.26, 0, 1));
        // 上下缘随同相位弯曲但幅度略小，保持体积；叠一点纵向呼吸，龙身在游动中起伏。
        const edge = 1 - Math.pow(Math.abs(v - 0.5) * 2, 2) * 0.16;
        const breathe = Math.cos(phase * 1.15 - body * 2.8) * body * 0.045;
        const dy = wave * amp * edge + headLead + (v - 0.5) * height * breathe;
        // 摆尾时略微前探后收，制造推进感；头端为 0 保证咬钩点稳定。
        const dx = Math.abs(wave) * body * ampCap * 0.15
          + Math.sin(phase * 0.7 - body * 2.2) * body * ampCap * 0.06;
        row.push({ x: u * width + dx, y: v * height + dy });
      }
      points.push(row);
    }
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(angle);
    ctx.scale(flip ? -1 : 1, 1);
    ctx.translate(-width / 2, -height / 2);
    this.drawMeshTriangles(art, points, cols, rows);
    ctx.restore();
  }

  /**
   * 大型海洋生物（鲸/豚/鲨/金枪鱼）游动：共享顶点的三角网格行波。
   * 旧版用 16 个独立竖切片，相邻切片 dy 不同 → 身体出现一排竖直断层，
   * 鲸鱼像被切段、根本"没舒展开"。现在位移场连续、相邻格共享顶点，
   * 头稳、身体中段顺着波逐渐弯曲、尾柄/尾鳍摆幅最大，整条身体像真正在水里摆动。
   * headAtRight 指"贴图原始头是否在右"，外部 flip 负责镜像到行进方向。
   */
  drawMarineSwim(art, cx, cy, width, phase, flip, headAtRight, maxAmp, angle = 0) {
    const ctx = this.ctx;
    const height = width * (art.height / art.width);
    const cols = 14;
    const rows = 4;
    const points = [];
    for (let j = 0; j <= rows; j += 1) {
      const v = j / rows;                        // 0 上 → 1 下
      const row = [];
      for (let i = 0; i <= cols; i += 1) {
        const u = i / cols;                      // 0 贴图左 → 1 贴图右
        const tail = headAtRight ? 1 - u : u;    // 0=头 → 1=尾
        // 行波从头传向尾：头端摆幅 0，越靠尾柄弯曲越大（用 tail^1.7 让中段也舒展）。
        const amp = Math.pow(tail, 1.7) * maxAmp;
        const wave = Math.sin(phase - tail * 3.6);
        const dy = wave * amp;
        // 上下缘跟随同相位弯曲但幅度略小，保持身体有厚度、不塌成一条线。
        const edge = 1 - Math.abs(v - 0.5) * 0.35;
        // 尾部前后微伸，制造摆尾推流感；头端为 0 保证头部稳定。
        const dx = Math.abs(wave) * tail * maxAmp * 0.1;
        row.push({ x: u * width + dx, y: v * height + dy * edge });
      }
      points.push(row);
    }
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(angle || 0);
    ctx.scale(flip ? -1 : 1, 1);
    ctx.translate(-width / 2, -height / 2);
    this.drawMeshTriangles(art, points, cols, rows);
    ctx.restore();
  }

  /**
   * 鳐类（蝠鲼/深海鳐）游动：水平游动版贴图，头在左、尾在右，双翼在上下两侧。
   * 胸鳍扇动从头传向尾巴：翼尖摆幅最大、中轴轻微起伏，尾鳍在最后 1/3 明显甩动。
   * 所有位移都来自同一个连续场，共享顶点，不会把身体撕成一条条切片。
   */
  drawRayFlap(art, cx, cy, width, phase, flip, angle = 0) {
    const ctx = this.ctx;
    const height = width * (art.height / art.width);
    const cols = 12;
    const rows = 8;
    const points = [];
    for (let j = 0; j <= rows; j += 1) {
      const v = j / rows;                        // 0 上翼尖 → 0.5 中轴 → 1 下翼尖
      const row = [];
      for (let i = 0; i <= cols; i += 1) {
        const u = i / cols;                      // 0 头 → 1 尾
        const wing = (v - 0.5) * 2;              // -1 上翼 → 0 中轴 → 1 下翼
        // 下扇从头传向尾，带相位延迟；越靠翼尖摆幅越大。
        const wave = Math.sin(phase - u * 2.8);
        const flap = wing * wave * height * 0.14;
        // 中轴随扇动轻微起伏，身体不是僵硬的。
        const bodyBob = (1 - Math.abs(wing)) * wave * height * 0.03;
        // 尾鳍（u→1 且靠近中轴）随波上下甩动，摆幅明显但不掀翻整张图。
        const tailT = clamp((u - 0.62) / 0.38, 0, 1);
        const tailW = tailT * tailT * (1 - Math.min(1, Math.abs(wing)));
        const tailSway = Math.sin(phase * 0.9 - u * 3.6) * tailW * height * 0.2;
        const tailPush = Math.abs(Math.sin(phase - u * 3.2)) * tailT * width * 0.018;
        row.push({ x: u * width + tailPush, y: v * height + flap + bodyBob + tailSway });
      }
      points.push(row);
    }
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(angle || 0);
    ctx.scale(flip ? -1 : 1, 1);
    ctx.translate(-width / 2, -height / 2);
    this.drawMeshTriangles(art, points, cols, rows);
    ctx.restore();
  }

  /**
   * 海龟划水：四鳍各自绕根部旋转的共享顶点网格形变。
   *
   * 旧版用 8 张离线帧，但鳍的位移只有几像素，在 62~132px 的展示尺寸下几乎看不出；
   * 之前试图靠"加大整体俯仰/缩放"补救，结果玩家只看到身体在晃、脚不动。
   * 现在改为：龟壳/头完全锁定，只让四只鳍绕各自根部大幅划水（对角鳍反相，
   * 符合海龟交替划水的步态）。网格顶点共享，鳍边缘连续、不撕裂、不产生重采样毛边。
   *
   * 鳍参数基于 680×537 的游动贴图实测：root 为根部归一化坐标，dir 为鳍尖方向弧度，
   * len 为有效长度占画布比例，amp 为最大旋转弧度。
   */
  drawTurtlePaddle(art, cx, cy, width, flip, phase, angle = 0) {
    const ctx = this.ctx;
    const height = width * (art.height / art.width);
    const cols = 22;
    const rows = 16;
    // 四鳍：左下长鳍/左后鳍一组、下前大鳍/右前鳍一组，对角反相交替划水。
    const fins = [
      { rx: 0.140, ry: 0.531, dir: 2.75, len: 0.11, amp: 0.52, off: 0 },
      { rx: 0.176, ry: 0.652, dir: 2.37, len: 0.15, amp: 0.52, off: 0 },
      { rx: 0.426, ry: 0.596, dir: 1.55, len: 0.28, amp: 0.48, off: Math.PI },
      { rx: 0.618, ry: 0.642, dir: 1.12, len: 0.13, amp: 0.52, off: Math.PI },
    ];
    const points = [];
    for (let j = 0; j <= rows; j += 1) {
      const v = j / rows;
      const row = [];
      for (let i = 0; i <= cols; i += 1) {
        const u = i / cols;
        let px = u * width;
        let py = v * height;
        for (const f of fins) {
          const dx = px - f.rx * width;
          const dy = py - f.ry * height;
          const dist = Math.hypot(dx, dy);
          const len = f.len * Math.max(width, height);
          if (dist > len * 1.35 || dist < 1) continue;
          let da = Math.atan2(dy / height, dx / width) - f.dir;
          da = ((da + Math.PI) % (Math.PI * 2) + Math.PI * 2) % (Math.PI * 2) - Math.PI;
          const dirW = Math.exp(-((da / 0.62) ** 2));
          const r = dist / len;
          const t = Math.max(0, Math.min(1, (r - 0.10) / 0.75));
          const sw = t * t * (3 - 2 * t) * (1 - Math.max(0, Math.min(1, (r - 1.05) / 0.3)));
          const w = dirW * sw;
          if (w < 0.01) continue;
          const rot = f.amp * Math.sin(phase + f.off) * w;
          const c = Math.cos(rot);
          const s = Math.sin(rot);
          px = f.rx * width + dx * c - dy * s;
          py = f.ry * height + dx * s + dy * c;
        }
        row.push({ x: px, y: py });
      }
      points.push(row);
    }
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(angle);
    ctx.scale(flip ? -1 : 1, 1);
    ctx.translate(-width / 2, -height / 2);
    this.drawMeshTriangles(art, points, cols, rows);
    ctx.restore();
  }

  drawSwimmer(fish) {
    // 图鉴外的饵鱼群：走程序化剪影，不套图鉴贴图的摆尾/背光/招牌特效。
    if (isBaitfish(fish.def)) {
      this.drawBaitfish(fish);
      return;
    }
    // 正在游向钩子的鱼：用与咬钩完全相同的姿态绘制，尺寸/倾角/朝向随接近进度渐变到咬钩值，
    // 这样接近末帧与咬钩首帧严丝合缝，不会在咬钩瞬间瞬移/掉头/缩放。
    if (fish.approaching && this.hook) {
      // 朝向必须跟着瞬时游向，而不是固定在钩的朝向上：
      // 兜圈转身时鱼的实际运动方向会反过来，固定朝向就会变成"倒退着游向钩"。
      // 末段贝塞尔导数本来就收敛到钩的入钩方向，所以咬钩首帧仍与 hookedHeadRight 一致。
      const pose = this.hookPose(fish.def, fish.dir > 0);
      if (!pose.art) return;
      const t = fish.approachT ?? 0;
      const width = lerp(fish.def.displayWidth * SCALE, pose.width, t);
      const scaled = { ...pose, width };
      // 抓钩手臂：接近前 70% 完全收在身侧（reach=0），最后 30% 才随距离渐进伸出，
      // 咬钩首帧 reach=1 严丝合缝接上。绝不从远处横着伸手去够钩。
      const reach = pose.grab ? clamp((t - 0.7) / 0.3, 0, 1) : 1;
      this.drawMoodBacklight(fish.def, fish.x, fish.y, width, { dir: fish.dir > 0 ? 1 : -1 });
      this.drawBitePose(scaled, fish.x, fish.y, this.time * 9 + fish.phase, 4 + t * 2, t, reach);
      if (isHighTier(fish.def.tier)) {
        this.drawSignatureFx(fish.def, fish.x, fish.y, width, { dir: fish.dir > 0 ? 1 : -1, intensity: 1.15 });
      }
      return;
    }
    const spec = swimSpec(fish.def.colorKey);
    const art = this.images[spec.art];
    if (!art) return;
    // 被捕食者叼住的小鱼：随之缩小，最后几帧淡出，像被整口吞下。
    if (fish.swallowT !== undefined) {
      const t = clamp(fish.swallowT, 0, 1);
      const w = fish.def.displayWidth * SCALE * (1 - 0.82 * t);
      const h = w * (art.height / art.width);
      const ctx = this.ctx;
      ctx.save();
      ctx.globalAlpha *= 1 - t * 0.65;
      ctx.translate(fish.x, fish.y);
      ctx.scale(fish.dir > 0 ? 1 : -1, 1);
      ctx.drawImage(art, -w / 2, -h / 2, w, h);
      ctx.restore();
      return;
    }
    const width = fish.def.displayWidth * SCALE;
    const flip = swimFlip(swimArtFacing(fish.def), fish.dir > 0);
    // 头后白光画在贴图之前：只有潮汐海妖会命中，光圈留在脑后不遮脸。
    this.drawMoodBacklight(fish.def, fish.x, fish.y, width, { dir: fish.dir > 0 ? 1 : -1 });
    if (spec.style === "turtle") {
      // 海龟：壳稳定、四鳍交替划水。去掉整体上下 bob，靠鳍划动的反作用力前进。
      this.drawTurtlePaddle(art, fish.x, fish.y, width, flip, this.time * 5.2 + fish.phase);
    } else if (spec.style === "dragon") {
      // 神龙：头稳、身体到尾巴行波摆动。不整体平移，波形本身推进。
      this.drawDragonWave(art, fish.x, fish.y, width, flip, true, this.time * 5 + fish.phase, 16);
    } else if (spec.style === "marine") {
      // 大型海洋生物：尾鳍上下摆的行波，头部锁定、尾端摆幅最大，动作舒缓厚重。
      // 海豚体型流线、尾柄有力，摆幅比鲸鲨/金枪鱼再放大一档，远程也看得出在游。
      // 与图鉴朝向无关：摆尾相位要沿游动贴图的头→尾轴，否则鲸鲨会把摆幅打到头上。
      const headAtRight = swimArtFacing(fish.def);
      const isDolphin = fish.def.colorKey === "cre_dolphin";
      const amp = isDolphin ? clamp(width * 0.13, 15, 34) : clamp(width * 0.085, 10, 26);
      this.drawMarineSwim(art, fish.x, fish.y, width, this.time * (isDolphin ? 4.2 : 3.4) + fish.phase, flip, headAtRight, amp);
    } else if (spec.style === "ray") {
      // 鳐类：俯视贴图靠左右胸鳍反相扇动前进，不是摆尾。
      this.drawRayFlap(art, fish.x, fish.y, width, this.time * 3 + fish.phase, flip);
    } else if (spec.style === "soft") {
      // 人鱼/珊瑚仙灵：细分切片、只让鱼尾柔和摆动，上身与装饰保持稳定。
      this.drawSoftWag(art, fish.x, fish.y, width, 0, {
        phase: this.time * 5.4 + fish.phase,
        amount: 9,
      }, flip, fish.def.faceRight);
    } else if (spec.style === "cephalopod") {
      // 乌贼/章鱼：外套膜喷缩、鳍扇动，腕足逐条摆动，不再整体平移。
      const phase = this.time * 3.1 + fish.phase;
      this.drawCephalopodSwim(art, fish.x, fish.y, width, phase, fish.dir < 0, 0, 1);
    } else if (spec.style === "jelly") {
      // 水母：伞帽脉动喷射、触须飘动，整体缓慢上下浮沉。
      const phase = this.time * 3 + fish.phase;
      this.drawJelly(art, fish.x, fish.y, width, phase, fish.dir < 0, 1, false, fish.jellyLean ?? 0);
    } else if (spec.style === "crawl") {
      // 龙虾/寄居蟹：螯足划水、身体俯仰，随朝向左右横行。
      const phase = this.time * (3.6 + fish.def.speed / 100) + fish.phase;
      this.drawCrawl(art, fish.x, fish.y, width, phase, flip, 0);
    } else if (spec.style === "seahorse") {
      // 海马：头保持在上，卷尾轻摆、身体俯仰。
      const phase = this.time * 3.2 + fish.phase;
      this.drawSeahorse(art, fish.x, fish.y, width, phase, flip, 0);
    } else if (spec.style === "queen") {
      // 珊瑚女皇：脸部稳定，长发与裙摆随水流起伏。
      this.drawQueenSway(art, fish.x, fish.y, width, this.time * 3.2 + fish.phase, flip, 0);
    } else if (spec.style === "tentacle") {
      // 北海巨妖/深渊恶魔：脸稳定，多条腕足随水流舒展飘动。
      this.drawTentacleSwim(art, fish.x, fish.y, width, this.time * 2.6 + fish.phase, flip, 0);
    } else if (isHighTier(fish.def.tier) && spec.style === "fish") {
      // 与水族馆同一套整条 S 形行波，避免传说侧视大鱼在水下巡游时看着像静止插画。
      this.drawMarineSwim(art, fish.x, fish.y, width, this.time * 3.4 + fish.phase, flip,
        swimArtFacing(fish.def), clamp(width * 0.17, 14, 36));
    } else if (spec.style === "drift") {
      // 海星、贝壳、章鱼等轴对称生物：整体轻微呼吸式脉动 + 缓慢漂移，不切片摆尾。
      const pulse = Math.sin(this.time * 2.4 + fish.phase);
      const scale = 1 + pulse * 0.045;
      const ctx = this.ctx;
      const height = width * (art.height / art.width);
      ctx.save();
      ctx.translate(fish.x, fish.y + pulse * 3);
      ctx.scale((flip ? -1 : 1) * scale, scale);
      ctx.drawImage(art, -width / 2, -height / 2, width, height);
      ctx.restore();
    } else {
      // 侧身鱼：竖切片摆尾，头基本稳定。摆幅按体型放大，避免大鱼看着像静止插画。
      this.drawFish(art, fish.x, fish.y, width, 0, {
        phase: this.time * (5 + fish.def.speed / 70) + fish.phase,
        amount: clamp(width * 0.055, 5, 13),
      }, flip, fish.def.faceRight);
    }
    if (isHighTier(fish.def.tier)) {
      this.drawSignatureFx(fish.def, fish.x, fish.y, width, { dir: fish.dir > 0 ? 1 : -1 });
    }
  }

  /**
   * 图鉴外的饵鱼：程序化纺锤形剪影 + 摆动的叉尾，不读贴图、不占包体。
   * 小鱼只有几十像素，靠"体型小 + 数量多 + 聚成团"表达真实饵鱼群，
   * 也让冲进来的大鱼有明确的体型压迫感。被叼住时同步缩小淡出。
   */
  drawBaitfish(fish) {
    const ctx = this.ctx;
    const def = fish.def;
    const w = def.displayWidth * SCALE;
    const h = w * 0.44;
    const face = fish.dir > 0 ? 1 : -1;
    const t = this.time * (7.5 + def.speed / 42) + (fish.phase || 0);
    const wag = Math.sin(t);
    const swallow = fish.swallowT === undefined ? 0 : clamp(fish.swallowT, 0, 1);
    const scale = 1 - swallow * 0.85;
    const baseAlpha = ctx.globalAlpha;
    const alpha = baseAlpha * (1 - swallow * 0.7) * 0.96;
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.translate(fish.x, fish.y + Math.sin(t * 0.6) * 1.5);
    ctx.scale(face * scale, scale);

    // 叉尾：尾柄固定，上下尾叶随相位摆动。
    ctx.fillStyle = def.back;
    ctx.beginPath();
    ctx.moveTo(-w * 0.30, 0);
    ctx.lineTo(-w * 0.54, -h * 0.46 + wag * h * 0.18);
    ctx.lineTo(-w * 0.44, wag * h * 0.09);
    ctx.lineTo(-w * 0.54, h * 0.46 + wag * h * 0.18);
    ctx.closePath();
    ctx.fill();

    // 纺锤形身体：头在 +x，尾柄在 -x，最后按游向整体翻转。
    ctx.fillStyle = def.body;
    ctx.beginPath();
    ctx.moveTo(-w * 0.34, 0);
    ctx.quadraticCurveTo(-w * 0.04, -h * 0.56, w * 0.28, -h * 0.20);
    ctx.quadraticCurveTo(w * 0.46, -h * 0.07, w * 0.50, 0);
    ctx.quadraticCurveTo(w * 0.46, h * 0.07, w * 0.28, h * 0.20);
    ctx.quadraticCurveTo(-w * 0.04, h * 0.56, -w * 0.34, 0);
    ctx.fill();

    // 腹部亮带：暗色水里也能读出立体感。
    ctx.fillStyle = def.belly;
    ctx.globalAlpha = alpha * 0.62;
    ctx.beginPath();
    ctx.moveTo(-w * 0.26, h * 0.12);
    ctx.quadraticCurveTo(w * 0.10, h * 0.44, w * 0.40, h * 0.10);
    ctx.quadraticCurveTo(w * 0.10, h * 0.28, -w * 0.26, h * 0.05);
    ctx.fill();

    // 背部暗带和小背鳍。
    ctx.fillStyle = def.back;
    ctx.globalAlpha = alpha * 0.55;
    ctx.beginPath();
    ctx.moveTo(-w * 0.30, -h * 0.06);
    ctx.quadraticCurveTo(-w * 0.02, -h * 0.56, w * 0.30, -h * 0.20);
    ctx.lineTo(w * 0.28, -h * 0.10);
    ctx.quadraticCurveTo(-w * 0.02, -h * 0.36, -w * 0.30, 0);
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(-w * 0.06, -h * 0.40);
    ctx.lineTo(w * 0.10, -h * 0.84);
    ctx.lineTo(w * 0.18, -h * 0.32);
    ctx.closePath();
    ctx.fill();

    // 眼睛：小尺寸下靠一个亮点辨头尾。
    ctx.globalAlpha = alpha;
    ctx.fillStyle = "#102633";
    ctx.beginPath();
    ctx.arc(w * 0.33, -h * 0.05, Math.max(1.1, w * 0.034), 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "#ffffff";
    ctx.beginPath();
    ctx.arc(w * 0.345, -h * 0.085, Math.max(0.55, w * 0.013), 0, Math.PI * 2);
    ctx.fill();

    // 暮光带以下的饵鱼带一排生物光，远看像流动的星点。
    if (def.glow) {
      ctx.fillStyle = def.glow;
      ctx.globalAlpha = alpha * (0.62 + Math.sin(t * 2) * 0.18);
      for (let i = 0; i < 3; i += 1) {
        ctx.beginPath();
        ctx.arc(-w * 0.18 + i * w * 0.17, h * 0.33, Math.max(0.9, w * 0.028), 0, Math.PI * 2);
        ctx.fill();
      }
    }
    ctx.restore();
  }

  /**
   * 捕食者：用与自由游动完全相同的姿态绘制，只把摆尾频率按阶段提高，
   * 冲入瞬间身后拖一道短促水流线。它是生态演出的主角，不进入钓获候选池。
   */
  drawPredator(p) {
    if (!p || !p.def) return;
    const ctx = this.ctx;
    const spec = swimSpec(p.def.colorKey);
    const art = this.images[spec.art];
    if (!art) return;
    const width = p.def.displayWidth * SCALE;
    const flip = swimFlip(swimArtFacing(p.def), p.dir > 0);
    const rush = p.stage === "strike" ? 1.6 : 1.15;
    void flip;
    this.drawMoodBacklight(p.def, p.x, p.y, width, { dir: p.dir > 0 ? 1 : -1 });
    // 冲入瞬间在尾部画两道被搅起的水流线，强调"加速扑向鱼群"而不是匀速掠过。
    if (p.stage === "strike") {
      ctx.save();
      ctx.globalAlpha *= 0.75;
      ctx.strokeStyle = "#d8f3ff";
      ctx.lineWidth = 2.6;
      ctx.lineCap = "round";
      for (let i = 0; i < 2; i += 1) {
        const y0 = p.y + (i ? 14 : -12);
        ctx.beginPath();
        ctx.moveTo(p.x - p.dir * width * 0.5, y0);
        ctx.quadraticCurveTo(p.x - p.dir * (width * 0.5 + 22), y0 + (i ? 6 : -6), p.x - p.dir * (width * 0.5 + 44), y0);
        ctx.stroke();
      }
      ctx.restore();
    }
    // 叼住猎物的瞬间在嘴边画几圈扩散的水纹，让"咬到了"这一帧有明确反馈。
    if (p.swallowed && p.stage === "strike") {
      ctx.save();
      ctx.globalAlpha *= 0.55;
      ctx.strokeStyle = "#eaf8ff";
      ctx.lineWidth = 1.6;
      for (let i = 0; i < 3; i += 1) {
        const r = 8 + i * 7 + (this.time * 22) % 7;
        ctx.beginPath();
        ctx.arc(p.x + p.dir * 6, p.y + 6, r, 0, Math.PI * 2);
        ctx.stroke();
      }
      ctx.restore();
    }
    if (spec.style === "turtle") this.drawTurtlePaddle(art, p.x, p.y, width, flip, this.time * 5.2 * rush + p.phase);
    else if (spec.style === "dragon") this.drawDragonWave(art, p.x, p.y, width, flip, true, this.time * 5 * rush + p.phase, 16);
    else if (spec.style === "marine") {
      const headAtRight = swimArtFacing(p.def);
      const amp = clamp(width * 0.09, 10, 26);
      this.drawMarineSwim(art, p.x, p.y, width, this.time * 3.4 * rush + p.phase, flip, headAtRight, amp);
    } else if (spec.style === "ray") this.drawRayFlap(art, p.x, p.y, width, this.time * 3 * rush + p.phase, flip);
    else if (spec.style === "cephalopod") this.drawCephalopodSwim(art, p.x, p.y, width, this.time * 3.1 * rush + p.phase, p.dir < 0, 0, 1);
    else if (spec.style === "soft") this.drawSoftWag(art, p.x, p.y, width, 0, { phase: this.time * 5.4 + p.phase, amount: 9 }, flip, p.def.faceRight);
    else if (spec.style === "tentacle") this.drawTentacleSwim(art, p.x, p.y, width, this.time * 2.6 + p.phase, flip, 0);
    else if (spec.style === "jelly") this.drawJelly(art, p.x, p.y, width, this.time * 3 + p.phase, p.dir < 0, 1, false, 0);
    else this.drawFish(art, p.x, p.y, width, 0, {
      phase: this.time * (5 + p.def.speed / 70) * rush + p.phase,
      amount: clamp(width * 0.055, 5, 13),
    }, flip, p.def.faceRight);
    if (isHighTier(p.def.tier)) this.drawSignatureFx(p.def, p.x, p.y, width, { dir: p.dir > 0 ? 1 : -1, intensity: 1.15 });
  }

  /**
   * 脱钩后逃跑的生物：复用自由游动绘制，但游速更快、摆尾更急、带轻微上下窜动，
   * 视觉上就是「挣脱鱼钩后慌忙游走」，而不是凭空消失。
   */
  drawEscaping() {
    const e = this.escaping;
    if (!e) return;
    const ctx = this.ctx;
    // 临出画面时淡出，避免贴图在边界被硬切。
    const edgeFade = clamp((W + 100 - Math.abs(e.x - W / 2) * 2) / 90, 0, 1);
    ctx.save();
    ctx.globalAlpha *= edgeFade;
    // 惊慌逃命时身后冒出大小不一、各自上浮消散的气泡（不是整齐的一条链子）。
    if (e.trail.length) {
      ctx.save();
      for (const b of e.trail) {
        const alpha = edgeFade * clamp(1 - b.age / b.life, 0, 1);
        ctx.globalAlpha = alpha * 0.9;
        ctx.beginPath();
        ctx.arc(b.x, b.y, b.r, 0, Math.PI * 2);
        ctx.fillStyle = "rgba(198, 238, 255, 0.2)";
        ctx.fill();
        ctx.strokeStyle = "rgba(232, 250, 255, 0.92)";
        ctx.lineWidth = 1;
        ctx.stroke();
        // 左上角高光，让气泡更像水泡而不是空心圆。
        if (b.r > 2.4) {
          ctx.globalAlpha = alpha;
          ctx.beginPath();
          ctx.arc(b.x - b.r * 0.3, b.y - b.r * 0.3, Math.max(0.6, b.r * 0.24), 0, Math.PI * 2);
          ctx.fillStyle = "rgba(255, 255, 255, 0.9)";
          ctx.fill();
        }
      }
      ctx.restore();
    }
    // 复用鱼群对象结构交给 drawSwimmer；phase 随情绪切换摆尾节奏：
    // 惊慌时高频猛摆，从容时慢摆。bob 用放大后的值让摆尾幅度拉开差距。
    const wagPhase = e.phase + e.age * (e.mood === "panic" ? 9 : 2.5);
    this.drawSwimmer({
      def: e.def,
      x: e.x,
      y: e.y,
      baseY: e.baseY,
      dir: e.dir,
      phase: wagPhase,
      bob: e.age * (e.mood === "panic" ? 3 : 1),
      speed: e.speed,
    });
    ctx.restore();
    // 情绪标记画在生物上方，不随身体进淡出裁剪。
    this.drawEscapeMood(e, edgeFade);
  }

  /** 逃跑情绪标记：普通鱼冒「！」惊慌符，传说/神话冒嘲讽气泡。 */
  drawEscapeMood(e, fade = 1) {
    const ctx = this.ctx;
    const bob = Math.sin(e.age * 7 + e.phase) * 3;
    const topY = e.y - 62 + bob;
    ctx.save();
    ctx.globalAlpha *= fade;
    if (e.mood === "smug") {
      // 嘲讽气泡：停顿期全显，游走后 1.4s 内淡出。
      const alpha = e.age < e.pause + 1.4 ? clamp((e.pause + 1.4 - e.age) / 0.5, 0, 1) : 0;
      if (alpha > 0) {
        ctx.globalAlpha *= alpha;
        const text = e.taunt || "就这？";
        const bw = Math.max(78, text.length * 14 + 26);
        const bh = 34;
        const bx = clamp(e.x - bw / 2, 8, W - bw - 8);
        ctx.shadowColor = "rgba(8, 36, 60, 0.3)";
        ctx.shadowBlur = 8;
        ctx.shadowOffsetY = 2;
        ctx.fillStyle = "rgba(255, 251, 238, 0.97)";
        roundRect(ctx, bx, topY - bh, bw, bh, 12);
        ctx.fill();
        ctx.shadowBlur = 0;
        ctx.shadowOffsetY = 0;
        ctx.strokeStyle = e.def.tier === "myth" ? "#c46bff" : "#d083ff";
        ctx.lineWidth = 2;
        roundRect(ctx, bx, topY - bh, bw, bh, 12);
        ctx.stroke();
        const tailX = clamp(e.x, bx + 12, bx + bw - 12);
        ctx.beginPath();
        ctx.moveTo(tailX - 6, topY - 2);
        ctx.lineTo(tailX, topY + 8);
        ctx.lineTo(tailX + 6, topY - 2);
        ctx.closePath();
        ctx.fillStyle = "rgba(255, 251, 238, 0.97)";
        ctx.fill();
        this.text(text, bx + bw / 2, topY - bh / 2, 14, "#7a3d16", "center", bw - 12);
      }
    } else {
      // 惊慌「！」：起步瞬间连冒两个，抖动着往上飘（普通鱼约 1.3s 逃出，符号要更早出现）。
      if (e.age < 1.2) {
        ctx.globalAlpha *= clamp((1.2 - e.age) / 0.35, 0, 1);
        ctx.fillStyle = "#ff5a4a";
        ctx.strokeStyle = "#fff";
        ctx.lineWidth = 2.5;
        ctx.font = '800 24px "PingFang SC", "Microsoft YaHei", sans-serif';
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        for (const [dx, dy] of [[-9, 0], [10, -9]]) {
          const gx = e.x + dx + Math.sin(e.age * 18) * 2;
          const gy = topY + dy;
          ctx.strokeText("!", gx, gy);
          ctx.fillText("!", gx, gy);
        }
      }
    }
    ctx.restore();
  }

  /**
   * 咬钩后钩尖已扎进嘴里/被触手抓住，上拉途中不能再画外露的 J 形钩。
   * 传说/神话曾刻意保留钩身外露，但它们多是抓钩生物（触须/腕足在身体下方），
   * 锚点会把整枚钩垂到鱼体外下方，看着像「钩子漏出来了」。
   * landing 的水下上升段也属于上拉：旧版在这里让钩重新压到生物脸上，
   * 玩家看到的就是「上升时钩子全漏出来」。因此一路藏到真正出水、切成水面视角
   * （landing.aboveSurface）才让钩在鱼嘴前亮相。
   */
  hookHiddenByBite() {
    if (!this.hooked) return false;
    if (this.phase === "bite" || this.phase === "tug") return true;
    // 正面/轴对称圆脸生物：钩尖锚在脸中央，出水后若让 J 形钩亮相，钩身会横压
    // 整张笑脸（扇贝、海星、海胆、蟹类都中招，玩家难截图）。这类全程藏钩，
    // 鱼线落到壳顶吊起，脸保持干净；侧视鱼不受影响，出水仍在嘴前正常亮相。
    if (this.phase === "landing" && isFrontFaceCreature(this.hooked.colorKey)) return true;
    // landing 段：水下继续藏钩；出水后才亮相。landing 状态缺失时按藏钩处理，
    // 避免动画切换的边界帧突然闪出一枚大钩。
    if (this.phase === "landing") return !this.landing?.aboveSurface;
    return false;
  }

  /** 当前咬钩生物是否用身体而非嘴抓钩：这类要让线先画、生物后画，线末端没入体内。 */
  hookedGrabber() {
    return !!this.hooked && isGrabCreature(this.hooked.colorKey);
  }

  /** 藏钩时把鱼线延到生物真正咬住/抓住的位置，不能停在已被藏起的钩柄上。 */
  hiddenHookLineEnd(eye) {
    const pose = this.hookPose(this.hooked, this.hookedHeadRight ?? null);
    // 正面/轴对称圆脸生物：钩尖锚在脸中央，线若延到嘴会穿过笑脸。
    // 这类正立吊起（hangAngle=0），把线末端收到壳/身体上缘中央，
    // 读作"线从上方吊住贝壳"，脸完全不被遮挡。
    if (this.hooked && isFrontFaceCreature(this.hooked.colorKey)) {
      return { x: pose.cx, y: pose.cy - pose.height * 0.40 };
    }
    // 普通鱼：嘴落在钩尖上，线延到钩尖。
    if (!pose.grab) return { x: pose.tipX, y: pose.tipY };
    // 水母：线末端探进半透明伞帽内一小段（伞帽占图高上 54%），配合"先线后水母"
    // 的绘制顺序，伞裙会盖住线末端——读作线没入身体，而不是贴在伞盖外。
    // 终点只探进伞帽偏上一小截，不落到触手中轴，避免线从顶端直穿整个伞盖。
    if (pose.spec?.style === "jelly") {
      return { x: pose.cx + pose.width * 0.10, y: pose.cy - pose.height * 0.26 };
    }
    // 人鱼/头足类：贴图里的手/腕足落在钩柄上，线停在钩柄。
    return { x: eye.x, y: eye.y - 2 };
  }

  drawLineAndHook() {
    const ctx = this.ctx;
    // 水下没有船和竿：线从画面顶部的入水点垂下；水面仍连到手里的竿稍。
    // 起点贴到顶栏下沿（safeTop+40）而不是 waterTop-22：后者离顶栏有 40px 空隙，
    // 标题栏下方看着像"线断了半截"，水上部分的线应该一直连到画面顶部。
    const tip = this.view === "under"
      ? { x: this.hook.x, y: this.safeTop() + 40 }
      : this.rodTip();
    const art = this.images.hook;
    const hideHook = this.hookHiddenByBite();
    const hw = 34;
    const hh = art ? hw * (art.height / art.width) : 48;
    const eyeX = HOOK_EYE.x;
    const eyeY = HOOK_EYE.y;
    const eye = { x: this.hook.x, y: this.hook.y };
    const lineEnd = hideHook ? this.hiddenHookLineEnd(eye) : { x: eye.x, y: eye.y - 2 };
    const strain = rodStrain({
      phase: this.phase,
      holding: this.holding,
      struggling: this.tug?.struggling,
      time: this.time,
    });
    const strokeLine = () => {
      ctx.beginPath();
      ctx.moveTo(tip.x, tip.y);
      ctx.quadraticCurveTo(
        (tip.x + eye.x) / 2 + strain.lineWave,
        (tip.y + eye.y) / 2 + strain.lineBow,
        lineEnd.x, lineEnd.y,
      );
      ctx.stroke();
    };
    const lineSkin = equippedSkin(this.save, "line");
    ctx.strokeStyle = lineSkin.dark || "rgba(18, 74, 108, 0.55)";
    ctx.lineWidth = 3.4;
    strokeLine();
    ctx.strokeStyle = lineSkin.color || "rgba(248, 253, 255, 0.95)";
    ctx.lineWidth = 1.5;
    strokeLine();
    // 鱼竿皮肤：只在水面竿稍画一小截彩色竿身。水下没有船和竿，
    // 只有从入水点垂下的线与钩，不能把这截竿身留在画面顶部。
    const rodSkin = equippedSkin(this.save, "rod");
    if (this.view === "above" && rodSkin && rodSkin.id !== "classic") {
      ctx.strokeStyle = rodSkin.accent;
      ctx.lineWidth = 6;
      ctx.lineCap = "round";
      ctx.beginPath();
      ctx.moveTo(tip.x - 22, tip.y - 24);
      ctx.lineTo(tip.x, tip.y);
      ctx.stroke();
      ctx.strokeStyle = rodSkin.color;
      ctx.lineWidth = 3.6;
      ctx.stroke();
    }
    if (!hideHook) {
      ctx.save();
      ctx.translate(eye.x, eye.y);
      ctx.rotate(this.hook.angle || 0);
      // 钩随目标生物头方向镜像：头朝左时把 J 形尖翻到环的右下，
      // 让环落在鱼嘴前上方、尖朝右下扎进嘴；与 hookPose 的钩尖计算保持一致。
      if (this.hookHeadRight() === false) ctx.scale(-1, 1);
      if (art) ctx.drawImage(art, -hw * eyeX, -hh * eyeY, hw, hh);
      // 钩尖饵料：和生物共用同一个钩尖坐标，咬钩后才被叼走。
      if (!this.hooked) {
        this.drawHookBait((HOOK_TIP.x - HOOK_EYE.x) * hw, (HOOK_TIP.y - HOOK_EYE.y) * hh);
      }
      ctx.restore();
    }
    // 浮漂特效：给钩子加一圈柔光。咬钩/收线时钩已藏起、线落到鱼嘴，
    // 光环必须跟着【线真正终止的位置】走，否则会留在原钩眼处飘在鱼体外。
    const floatSkin = equippedSkin(this.save, "float");
    if (floatSkin && floatSkin.id !== "classic") {
      ctx.save();
      ctx.globalAlpha = 0.5 + Math.sin(this.time * 5) * 0.12;
      ctx.shadowColor = floatSkin.color;
      ctx.shadowBlur = 16;
      ctx.strokeStyle = floatSkin.color;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(lineEnd.x, lineEnd.y, 11, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }
  }

  drawRipple() {
    const ctx = this.ctx;
    const p = this.ripple.age / 0.7;
    ctx.save();
    ctx.strokeStyle = `rgba(255,255,255,${0.7 * (1 - p)})`;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(this.ripple.x, this.ripple.y, 8 + p * 46, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }

  /** 抛竿落水的水花：几颗上抛后回落的小水珠+半透明飞溅弧。 */
  drawCastSplash() {
    const s = this.castSplash;
    if (!s || this.view !== "above") return;
    const ctx = this.ctx;
    const fade = clamp(1 - s.age / 0.6, 0, 1);
    ctx.save();
    ctx.globalAlpha = fade;
    ctx.fillStyle = "rgba(234, 250, 255, 0.92)";
    for (const d of s.drops) {
      ctx.beginPath();
      ctx.arc(d.x, d.y, d.r, 0, Math.PI * 2);
      ctx.fill();
    }
    // 落点两侧的飞溅小弧线。
    ctx.strokeStyle = "rgba(234, 250, 255, 0.8)";
    ctx.lineWidth = 2;
    const spread = 10 + s.age * 40;
    for (const dir of [-1, 1]) {
      ctx.beginPath();
      ctx.moveTo(s.x + dir * 3, s.y);
      ctx.quadraticCurveTo(s.x + dir * spread * 0.6, s.y - 10 - s.age * 20, s.x + dir * spread, s.y - 4);
      ctx.stroke();
    }
    ctx.restore();
  }

  drawHud() {
    const top = this.safeTop();
    this.drawCoinPill(10, top, 104, 32, this.save.coins);
    this.drawLevelPlate(top);
    if (!this.popup) {
      this.drawPillButton("back", "退出", W - 64, top, 56, 32);
      this.drawViewSwitch(top);
    }
    this.drawBottomBar();
    // 只保留诱鱼剂这一个局内按钮；其余鱼饵仍在商店买、抛竿自动生效。
    this.drawAttractDock();
    // 不再画环视罗盘：角度读数是无效信息，还压在收线按钮上方挡视野。
    // lookHintT 保留，用于在拖动期间冻结前景微摆和气泡浮动。
  }

  /**
   * 局内唯一保留的鱼饵入口：诱鱼剂。
   * 玩家可以在等待期手动选择撒粉时机；其它鱼饵仍在商店买、抛竿自动生效。
   */
  drawAttractDock() {
    if (this.popup || this.phase === "landing" || this.phase === "result") return;
    const def = ITEM_DEFS.find((item) => item.id === "attract");
    if (!def) return;
    const ctx = this.ctx;
    const top = this.safeTop();
    const x = 10;
    const y = top + 196;
    const size = 50;
    const count = this.save.items?.attract || 0;
    const active = (this.itemT?.attract ?? 0) > 0;
    const canUse = count > 0 && !active && this.phase !== "tug";
    ctx.save();
    ctx.shadowColor = "rgba(6, 42, 72, 0.28)";
    ctx.shadowBlur = 8;
    ctx.shadowOffsetY = 2;
    ctx.fillStyle = active ? "rgba(232, 255, 242, 0.96)" : "rgba(255,255,255,0.92)";
    roundRect(ctx, x, y, size, size, 13);
    ctx.fill();
    ctx.restore();
    ctx.strokeStyle = active ? "#5fcf9a" : canUse ? "#f0c46a" : "#b6c8d4";
    ctx.lineWidth = 1.8;
    roundRect(ctx, x, y, size, size, 13);
    ctx.stroke();
    this.drawItemIcon(def, x + size / 2, y + size / 2 - 5, 34, active);
    this.text("诱鱼剂", x + size / 2, y + size - 10, 10, canUse ? INK : "#7d93a2", "center", size - 4);
    // 右上角持有数；生效中画一圈倒计时，和旧版手感一致。
    ctx.fillStyle = count > 0 ? "#e8891c" : "#9fb0bc";
    ctx.beginPath();
    ctx.arc(x + size - 4, y + 4, 9, 0, Math.PI * 2);
    ctx.fill();
    this.text(String(count), x + size - 4, y + 4, 10, "#fff", "center", 16);
    if (active) {
      const ratio = clamp((this.itemT.attract ?? 0) / ITEM_ODDS.attract.duration, 0, 1);
      ctx.strokeStyle = "#3fbf88";
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(x + size / 2, y + size - 4, 7, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * ratio);
      ctx.stroke();
    }
    this.hit("attract-use", x - 4, y - 4, size + 8, size + 8);
  }

  /**
   * 空钩徽标：和鱼饵图标同尺寸的钩形 Logo，用于"未带饵 / 空钩出钓"。
   * 首页胶囊与选饵面板共用，没买饵时也不会缺图标。
   */
  drawEmptyBaitIcon(cx, cy, size, color = "#3f7fa4", bare = false) {
    const ctx = this.ctx;
    const s = size / 40;
    ctx.save();
    ctx.translate(cx, cy);
    ctx.scale(s, s);
    // 裸画模式：套在水晶球里时不再垫米色圆底/金圈，避免又变回圆章。
    if (!bare) {
      ctx.fillStyle = "rgba(255,246,214,0.96)";
      ctx.beginPath();
      ctx.arc(0, 0, 18, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = "rgba(255,201,102,0.9)";
      ctx.lineWidth = 1.6;
      ctx.stroke();
    }
    ctx.strokeStyle = color;
    ctx.lineWidth = 2.6;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.beginPath();
    ctx.arc(-4, -10, 3.4, 0, Math.PI * 2);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(-4, -6);
    ctx.lineTo(-4, 6);
    ctx.bezierCurveTo(-4, 15, 8, 16, 9, 5);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(9, 5);
    ctx.lineTo(5, 9);
    ctx.stroke();
    ctx.restore();
  }

  /**
   * 鱼饵图标：诱鱼剂保留药瓶；四种钩饵直接复用钩上实物画法，
   * 商店看到的造型就是水里挂上的造型，不再维护两套图形。
   */
  drawItemIcon(def, cx, cy, size, active = false) {
    const ctx = this.ctx;
    const s = size / 40;
    const fx = baitFx(def.id);
    ctx.save();
    ctx.translate(cx, cy);
    ctx.scale(s, s);
    // 图标底衬与「使用中」反馈由商店的 shopItemPad 统一承担，避免只有一枚图标带圆底。
    // 买断钩饵按档位铺一层本色辉光，越贵越亮，先看得出档次再看清造型。
    if (fx) drawBaitHalo(ctx, fx, 0, -1, 20 + fx.tier * 2, active ? 1.35 : 1);
    if (def.id === "attract") {
      // 诱鱼剂喷雾瓶：按压喷头 + 瓶盖环 + 瓶颈 + 带液面的玻璃瓶身 + 标签 + 气泡。
      // 一眼读作"喷撒用的药水"，和钩上挂的实体饵在语义上分开。
      // 喷头按压帽（偏右，带侧向喷嘴）
      ctx.fillStyle = "#8bb9a3";
      roundRect(ctx, -3.5, -20, 8, 4, 1.2);
      ctx.fill();
      ctx.fillStyle = "#6f9e8a";
      roundRect(ctx, 4, -18.5, 4, 2.2, 1);
      ctx.fill();
      ctx.fillStyle = "#5f8c79";
      ctx.fillRect(7.2, -18, 1.8, 1.2);
      // 瓶盖环 + 瓶颈
      ctx.fillStyle = "#b7d8c6";
      roundRect(ctx, -5.5, -16, 11, 4, 1.5);
      ctx.fill();
      ctx.fillStyle = "#9cc7b1";
      roundRect(ctx, -3.5, -13, 7, 3, 1);
      ctx.fill();
      // 玻璃瓶身外轮廓
      const g = ctx.createLinearGradient(-9, -10, 9, 16);
      g.addColorStop(0, active ? "#eafff4" : "#d2f8e2");
      g.addColorStop(0.5, active ? "#8fe8b8" : "#63d49c");
      g.addColorStop(1, active ? "#3fc987" : "#29a06e");
      ctx.fillStyle = g;
      ctx.strokeStyle = "#237a58";
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.moveTo(-7, -10);
      ctx.lineTo(7, -10);
      ctx.lineTo(9, 8);
      ctx.quadraticCurveTo(9, 16, 0, 16);
      ctx.quadraticCurveTo(-9, 16, -9, 8);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      // 液面：瓶内一条波动的深液线，读作出厂即装药液
      ctx.save();
      ctx.beginPath();
      ctx.moveTo(-7, -10);
      ctx.lineTo(7, -10);
      ctx.lineTo(9, 8);
      ctx.quadraticCurveTo(9, 16, 0, 16);
      ctx.quadraticCurveTo(-9, 16, -9, 8);
      ctx.closePath();
      ctx.clip();
      ctx.fillStyle = active ? "rgba(38,170,110,0.42)" : "rgba(30,140,95,0.34)";
      ctx.beginPath();
      ctx.moveTo(-10, 1);
      ctx.quadraticCurveTo(-4, -1, 1, 1);
      ctx.quadraticCurveTo(6, 3, 10, 0.5);
      ctx.lineTo(10, 18);
      ctx.lineTo(-10, 18);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
      // 玻璃纵向高光条
      ctx.fillStyle = "rgba(255,255,255,0.55)";
      roundRect(ctx, -5.5, -8, 2.6, 14, 1.3);
      ctx.fill();
      // 瓶身标签
      ctx.fillStyle = "rgba(255,255,255,0.86)";
      roundRect(ctx, -6.5, 3, 13, 6.5, 1.6);
      ctx.fill();
      ctx.fillStyle = "#2fa874";
      ctx.beginPath();
      ctx.arc(0, 6, 1.8, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = "rgba(47,168,116,0.55)";
      ctx.fillRect(-4, 5.2, 2.4, 1.6);
      ctx.fillRect(1.6, 5.2, 2.4, 1.6);
      // 药液气泡
      ctx.fillStyle = "#eafff2";
      for (const [bx, by, br] of [[4, -3, 1.7], [5, 11, 1.3], [-2, 12, 1.1]]) {
        ctx.beginPath();
        ctx.arc(bx, by, br, 0, Math.PI * 2);
        ctx.fill();
      }
    } else {
      // 四种钩饵复用钩上实物画法，保证「买到的饵」就是「水里挂的饵」；
      // 图标模式只做放大与点睛，造型配色与水里完全同源。
      ctx.translate(-2, 2);
      this.drawHookedBait(def, true);
    }
    // 高档饵的环绕星芒与细光弧：1~3 枚十字星 + 4/5 档专属旋转弧，
    // 静态商店里也能感到"顶级饵在发光"，价格与观感对得上。
    if (fx) {
      for (let i = 0; i < fx.stars; i += 1) {
        const ang = -Math.PI * 0.78 + i * (Math.PI * 2 / Math.max(1, fx.stars));
        const rr = 14.5 + fx.tier * 0.8;
        const twinkle = 0.55 + 0.45 * Math.sin((this.time || 0) * 2.6 + i * 1.9);
        drawBaitStar(ctx, Math.cos(ang) * rr, Math.sin(ang) * rr,
          2.4 + fx.tier * 0.35, fx.color, twinkle * (active ? 0.95 : 0.72));
      }
      if (fx.ring) {
        ctx.save();
        ctx.strokeStyle = `rgba(${fx.rgb},${active ? 0.55 : 0.36})`;
        ctx.lineWidth = 0.9;
        const rr = 17.5 + fx.tier * 0.6;
        const spin = (this.time || 0) * 0.5;
        for (let k = 0; k < fx.ring; k += 1) {
          const base = spin + k * Math.PI;
          ctx.beginPath();
          ctx.arc(0, 0, rr, base, base + Math.PI * 0.62);
          ctx.stroke();
        }
        ctx.restore();
      }
    }
    ctx.restore();
  }

  /**
   * 钩尖饵料：买断钩饵设为使用中即永久挂在钩上，不再受局内倒计时影响。
   * 只有真正没设默认饵的空钩存档才画一枚朴素软饵兜底。
   */
  drawHookBait(bx, by) {
    const ctx = this.ctx;
    // 诱鱼剂是撒出去的粉，走 drawAttractFx；钩上只画真正挂着的四种买断饵。
    const id = this.save?.equippedBait;
    const activeDef = id !== "attract" && (this.save?.items?.[id] ?? 0) > 0
      ? ITEM_DEFS.find((def) => def.id === id)
      : null;
    if (activeDef) {
      const fx = baitFx(activeDef.id);
      ctx.save();
      ctx.translate(bx, by);
      // 钩尖饵按档位带一层本色辉光，高档再点一枚呼吸星芒，
      // 水下近距离看钩时也能感到「这饵不便宜」。
      if (fx) drawBaitHalo(ctx, fx, 0, 0, 12 + fx.tier * 2.2, 0.9);
      // 磷虾竖挂在钩尖：原画法虾头朝右上、身体斜躺，虾头几乎顶到钩柄金属箍、
      // 虾尾悬在钩尖左外侧，看着像"贴在钩柄上"而不是被钩住。改为绕钩尖逆时针
      // 立起约 57°、略下移收小，让钩尖从虾身下部穿入、尾扇顺着钩弯自然垂落。
      // 只调钩上实物，商店图标走 drawHookedBait(def, true) 不受影响。
      if (activeDef.id === "shrimp") {
        ctx.translate(1, 5);
        ctx.rotate(-1.0);
        ctx.scale(0.95, 0.95);
      }
      this.drawHookedBait(activeDef);
      if (fx && fx.stars > 0) {
        const twinkle = 0.5 + 0.5 * Math.sin((this.time || 0) * 3.1);
        drawBaitStar(ctx, -8 - fx.tier, -9, 1.6 + fx.tier * 0.25, fx.color, twinkle * 0.72);
      }
      ctx.restore();
      return;
    }
    // 空钩存档：一枚朴素软饵，不随任何已下架装备变化。
    ctx.save();
    ctx.translate(bx, by);
    ctx.fillStyle = "rgba(200,140,120,0.22)";
    ctx.beginPath();
    ctx.arc(0, 0, 10, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "#c96a55";
    ctx.strokeStyle = "#8d3d2f";
    ctx.lineWidth = 1;
    for (const [sx, sy, rx, ry] of [[-4, 2, 4.2, 3.2], [0.5, -1, 4.6, 3.4], [5, 1.5, 4.2, 3.2]]) {
      ctx.beginPath();
      ctx.ellipse(sx, sy, rx, ry, -0.4, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }
    ctx.fillStyle = "rgba(255,255,255,0.75)";
    ctx.beginPath();
    ctx.arc(-1, -3, 1.2, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  /**
   * 钩尖上的实物饵：红虫是分节虫串、磷虾是完整明虾、肝饵是分叶肝块、
   * 小鱼是完整小鱼、玉米是三粒串起的甜玉米粒。五种都是真实饵料形态，
   * 玉米靠"挂钩牢"点出防滑不脱钩的功能语义，不再有脱离饵料体系的生造挂锁。
   * 五种共用一套「渐变塑体积 + 深色描边 + 统一高光」的精致语言，且各自形态一眼可辨；
   * 商店图标与水里钩上调用同一函数（同源），iconMode 只做图标内放大与点睛。
   */
  drawHookedBait(def, iconMode = false) {
    const ctx = this.ctx;
    ctx.save();
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    if (iconMode) ctx.scale(1.06, 1.06);
    // 不画钩尖穿入线：鱼钩本体已经画出，饵贴在钩尖上足以读作"挂住"；
    // 那截暗线在商店图标里是多余线头，在水下又像穿帮，两个场景都省略。

    // 统一点睛高光：图标模式多补一颗亮点，让 34px 下也有"亮一下"的质感。
    const shine = (px, py, r) => {
      ctx.fillStyle = "rgba(255,255,255,0.92)";
      ctx.beginPath();
      ctx.arc(px, py, r, 0, Math.PI * 2);
      ctx.fill();
    };

    if (def.id === "redworm") {
      // 红虫活饵：一条饱满的分节虫串——暗红边 + 血红渐变圆筒身 + 一道道环节，
      // 头部带两根短触须和小眼。与磷虾的区别是"圆筒分节、无壳无尾扇"。
      const segs = [[-6, 5, 3.6, 3.2], [-2.5, 3, 4.2, 3.5], [1.3, 0.2, 4.2, 3.5], [4.8, -3.2, 3.8, 3.2], [7.4, -6.4, 3.1, 2.7]];
      // 虫身底色：连成一串的暗红椭圆，读作一节节虫体
      for (const [sx, sy, rx, ry] of segs) {
        ctx.fillStyle = "#7d2f22";
        ctx.beginPath();
        ctx.ellipse(sx, sy, rx + 0.6, ry + 0.6, -0.5, 0, Math.PI * 2);
        ctx.fill();
      }
      // 每节单独渐变塑圆柱体积，节与节之间自然留出暗缝
      for (const [sx, sy, rx, ry] of segs) {
        const sg = ctx.createLinearGradient(sx - rx, sy - ry, sx + rx, sy + ry);
        sg.addColorStop(0, "#ff9d7e");
        sg.addColorStop(0.45, "#f2614a");
        sg.addColorStop(1, "#c8382b");
        ctx.fillStyle = sg;
        ctx.beginPath();
        ctx.ellipse(sx, sy, rx, ry, -0.5, 0, Math.PI * 2);
        ctx.fill();
      }
      // 环节高光：每节一道弧形亮边，强调"一节一节"
      ctx.strokeStyle = "rgba(255,214,188,0.85)";
      ctx.lineWidth = 1;
      for (const [sx, sy, rx, ry] of segs) {
        ctx.beginPath();
        ctx.ellipse(sx - 0.5, sy - 0.6, rx * 0.62, ry * 0.55, -0.5, Math.PI * 0.9, Math.PI * 1.85);
        ctx.stroke();
      }
      // 头部（最上一节）：小眼 + 两根短触须
      ctx.fillStyle = "#3b1a14";
      ctx.beginPath();
      ctx.arc(8.4, -7, 1.1, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = "#c8382b";
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(9.6, -8);
      ctx.quadraticCurveTo(13, -10, 13.5, -13);
      ctx.moveTo(9.8, -6.6);
      ctx.quadraticCurveTo(13.5, -7, 14, -9);
      ctx.stroke();
      shine(7.6, -8, 1.1);
      shine(-5.4, 3.8, 0.8);
    } else if (def.id === "shrimp") {
      ctx.save();
      ctx.scale(0.92, 0.92);
      // 完整明虾：虾头（带额剑/眼）在右上，弓形分节身，尾扇在左下，双长须。
      // 尾柄：从腹部末节收窄延伸，接住尾扇。画在尾扇与虾身之前，两端分别被
      // 尾扇根部和末节椭圆盖住，消除"虾身与尾巴断开一段空白"的断裂感。
      const pg = ctx.createLinearGradient(-4, 1.5, -10.5, 6.5);
      pg.addColorStop(0, "#ffd6a2");
      pg.addColorStop(0.55, "#ffae6f");
      pg.addColorStop(1, "#ec8f54");
      ctx.fillStyle = pg;
      ctx.strokeStyle = "#b85630";
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(-3.6, 1.8);
      ctx.quadraticCurveTo(-7.2, 2.2, -10.4, 3.4);
      ctx.quadraticCurveTo(-11.1, 4.6, -10.4, 5.6);
      ctx.quadraticCurveTo(-7.2, 6.4, -3.6, 6.4);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      // 尾扇：三片尾叶从尾柄末端同一个根部、沿虾身主轴延长线呈扇形张开。
      // 旧版三片根部散在 y=-3/4/9 且一律水平朝左，上片悬空像拼接、朝向也不顺虾身斜度。
      const tg = ctx.createLinearGradient(-10, 2, -17, 10);
      tg.addColorStop(0, "#ffd0a0");
      tg.addColorStop(1, "#ff8f58");
      ctx.fillStyle = tg;
      ctx.strokeStyle = "#b85630";
      ctx.lineWidth = 1;
      const tailAxis = Math.PI - 0.42; // 虾身椭圆旋转 -0.42，尾扇沿其延长线朝左下
      for (const spread of [-0.4, 0, 0.42]) {
        ctx.save();
        ctx.translate(-10, 4.6); // 与尾柄末端同根，不再分散
        ctx.rotate(tailAxis + spread);
        ctx.beginPath();
        ctx.moveTo(0, -0.7);
        ctx.quadraticCurveTo(4, -2.8, 7, -2.2);
        ctx.quadraticCurveTo(6.4, 0, 7.4, 2.2);
        ctx.quadraticCurveTo(4, 2.8, 0, 0.7);
        ctx.quadraticCurveTo(1.1, 0, 0, -0.7);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
        ctx.restore();
      }
      // 弓形虾身四节：沿弧线排列，越靠头越饱满，节间留暗缝。
      const segs = [[-5, 4, 3, 2.6], [-1.5, 2, 3.8, 3], [3, -0.5, 4.2, 3.2], [7, -4, 4, 3]];
      for (const [sx, sy, rx, ry] of segs) {
        ctx.fillStyle = "#b95b34";
        ctx.beginPath();
        ctx.ellipse(sx, sy, rx + 0.5, ry + 0.5, -0.42, 0, Math.PI * 2);
        ctx.fill();
      }
      for (const [sx, sy, rx, ry] of segs) {
        const sg = ctx.createLinearGradient(sx - rx, sy - ry, sx + rx, sy + ry);
        sg.addColorStop(0, "#ffdcae");
        sg.addColorStop(0.5, "#ffae74");
        sg.addColorStop(1, "#ff8b52");
        ctx.fillStyle = sg;
        ctx.beginPath();
        ctx.ellipse(sx, sy, rx, ry, -0.42, 0, Math.PI * 2);
        ctx.fill();
      }
      // 腹足：身下几根短须状步足
      ctx.strokeStyle = "rgba(185,91,52,0.8)";
      ctx.lineWidth = 0.9;
      for (const [px, py] of [[-3, 6], [0, 4], [3, 1.5]]) {
        ctx.beginPath();
        ctx.moveTo(px, py);
        ctx.lineTo(px - 1, py + 3);
        ctx.stroke();
      }
      // 虾头：饱满头壳 + 额剑（尖端朝右上）+ 黑眼
      const hg = ctx.createLinearGradient(6, -8, 12, -2);
      hg.addColorStop(0, "#ffe0b4");
      hg.addColorStop(1, "#ff9a5e");
      ctx.fillStyle = hg;
      ctx.strokeStyle = "#b85630";
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.ellipse(8.5, -5.5, 4.2, 3.4, -0.35, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      // 额剑
      ctx.beginPath();
      ctx.moveTo(11, -7.5);
      ctx.lineTo(15.5, -11);
      ctx.lineTo(10, -8.5);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      // 两根长须
      ctx.strokeStyle = "#c96a3c";
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(10, -7);
      ctx.quadraticCurveTo(15, -12, 16, -17);
      ctx.moveTo(9.5, -5);
      ctx.quadraticCurveTo(16, -7, 17.5, -11);
      ctx.stroke();
      ctx.fillStyle = "#2e2018";
      ctx.beginPath();
      ctx.arc(9.3, -5.8, 1.3, 0, Math.PI * 2);
      ctx.fill();
      shine(9.7, -6.2, 0.5);
      ctx.restore();
    } else if (def.id === "liver") {
      // 深海肝饵：三片叶状肝叶拼成的肉块，叶间沟壑 + 湿润高光。
      // 与"气球圆块"的区别是分叶轮廓和中间的分隔沟。
      const lobes = [
        { x: -4.5, y: -2.5, rx: 4.4, ry: 5.2, rot: -0.35 },
        { x: 4, y: -3, rx: 4.6, ry: 5, rot: 0.4 },
        { x: 0, y: 4.2, rx: 5.2, ry: 4.2, rot: 0 },
      ];
      // 每片肝叶各自径向渐变塑体积，叶片边缘用暗描边分隔
      for (const { x, y, rx, ry, rot } of lobes) {
        const g = ctx.createRadialGradient(x - 1.5, y - 2, 1, x, y, rx + 2);
        g.addColorStop(0, "#d9a8ee");
        g.addColorStop(0.5, "#a470c9");
        g.addColorStop(1, "#6d3f98");
        ctx.fillStyle = g;
        ctx.strokeStyle = "#56307d";
        ctx.lineWidth = 1.3;
        ctx.beginPath();
        ctx.ellipse(x, y, rx, ry, rot, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      }
      // 叶间沟壑：三片之间各一道深色分界，读作"分叶肝"而不是整块
      ctx.strokeStyle = "rgba(78,42,112,0.6)";
      ctx.lineWidth = 1.3;
      ctx.beginPath();
      ctx.moveTo(-1.2, -7.5);
      ctx.quadraticCurveTo(0.4, -2, -0.5, 2.5);
      ctx.moveTo(7.5, -3);
      ctx.quadraticCurveTo(3.5, 0, 3.8, 3.5);
      ctx.stroke();
      // 湿润高光：每片叶上一枚椭圆反光
      ctx.fillStyle = "rgba(255,255,255,0.42)";
      for (const [px, py, rx, ry] of [[-5, -4.5, 2.2, 1.2], [3, -4.8, 2, 1.1], [-1, 3, 1.8, 1]]) {
        ctx.beginPath();
        ctx.ellipse(px, py, rx, ry, -0.3, 0, Math.PI * 2);
        ctx.fill();
      }
      shine(-5.2, -4.9, 0.9);
    } else if (def.id === "minnow") {
      // 精灵小鱼：一条完整的青蓝小鱼（头在右上、分叉尾在左下），与虫/虾/肝同为真实饵料。
      // 用「纺锤身体 + 分叉尾鳍 + 背腹鳍 + 黑眼 + 鳞光」塑出"小鱼"语义，
      // 整体斜置与虾同姿态；渐变/描边/高光沿用统一精致语言。
      ctx.save();
      ctx.rotate(-0.42);
      // 分叉尾鳍：从尾柄向左张开的两片月牙，先画在身体下层。
      const tf = ctx.createLinearGradient(-11, -4, -6, 4);
      tf.addColorStop(0, "#8ad4ea");
      tf.addColorStop(1, "#3f96b8");
      ctx.fillStyle = tf;
      ctx.strokeStyle = "#2e7798";
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(-6, 0);
      ctx.quadraticCurveTo(-9, -4.6, -10.8, -3.6);
      ctx.quadraticCurveTo(-9, -1.6, -8.2, 0);
      ctx.quadraticCurveTo(-9, 1.6, -10.8, 3.6);
      ctx.quadraticCurveTo(-9, 4.6, -6, 0);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      // 背鳍：身体上方一枚三角鳍。
      ctx.fillStyle = "#7ec9e2";
      ctx.beginPath();
      ctx.moveTo(-2, -3.4);
      ctx.lineTo(0.6, -6.6);
      ctx.lineTo(3, -2.8);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      // 腹鳍 + 胸鳍：身体下方两片小鳍。
      ctx.beginPath();
      ctx.moveTo(0.5, 3.2);
      ctx.lineTo(-1.2, 5.8);
      ctx.lineTo(3.2, 3);
      ctx.closePath();
      ctx.moveTo(5, 1.4);
      ctx.quadraticCurveTo(6.6, 4.4, 3.4, 3.1);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      // 纺锤身体：青蓝渐变塑体积，深描边勾出完整鱼形。
      const body = ctx.createLinearGradient(-6, -4.5, 8, 4.5);
      body.addColorStop(0, "#cdeff8");
      body.addColorStop(0.45, "#8ed6ec");
      body.addColorStop(1, "#4aa6c9");
      ctx.fillStyle = body;
      ctx.strokeStyle = "#2e7798";
      ctx.lineWidth = 1.3;
      ctx.beginPath();
      ctx.moveTo(-6.2, 0);
      ctx.quadraticCurveTo(0, -4.6, 8, -1.1);
      ctx.quadraticCurveTo(9.2, 0, 8, 1.1);
      ctx.quadraticCurveTo(0, 4.6, -6.2, 0);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      // 鳞光：三道淡弧读作鱼鳞，不是光滑塑料。
      ctx.strokeStyle = "rgba(255,255,255,0.55)";
      ctx.lineWidth = 0.8;
      for (const [sx, sy] of [[-2.5, 0], [0.6, -0.4], [3.6, -0.6]]) {
        ctx.beginPath();
        ctx.arc(sx, sy, 2.2, Math.PI * 0.65, Math.PI * 1.35);
        ctx.stroke();
      }
      // 黑眼 + 白高光：明确"小鱼"而不是叶片。
      ctx.fillStyle = "#20333d";
      ctx.beginPath();
      ctx.arc(6.1, -1, 1.15, 0, Math.PI * 2);
      ctx.fill();
      shine(6.5, -1.4, 0.42);
      // 背部一抹冷色高光，统一点睛语言。
      shine(-1.8, -2.6, 0.9);
      ctx.restore();
      if (iconMode) shine(2.2, 2.4, 0.55);
    } else if (def.id === "corn") {
      // 甜玉米粒：两三粒饱满的金黄玉米串挂在钩上——真实素饵，人人见过。
      // 每粒用「上宽下窄的圆润梯形 + 纵沟 + 顶部小凹」塑出玉米粒特有的形状，
      // 深浅金黄渐变塑体积、深描边勾轮廓、左上高光点睛，与虫/虾/肝/小鱼同源。
      ctx.save();
      ctx.rotate(0.32);
      // 剥好的玉米粒直接穿在钩上：不画外露穿线，也不画须。
      // 真实挂钩用的就是光秃秃的玉米粒，伸出的细丝只会读成虫子的触角。
      // 三粒玉米沿串错落排列（x 偏移 + y 位置 + 大小 + 倾角）。
      const kernels = [
        { x: 0, y: -5.8, rx: 4.3, ry: 4.6, rot: -0.12 },
        { x: 0.2, y: 0.2, rx: 4.6, ry: 4.8, rot: 0.1 },
        { x: 1.8, y: 5.9, rx: 5, ry: 4.6, rot: -0.12 },
      ];
      for (const { x, y, rx, ry, rot } of kernels) {
        ctx.save();
        ctx.translate(x, y);
        ctx.rotate(rot);
        // 玉米粒主体：上缘略平的圆润梯形，金黄渐变塑体积。
        const kg = ctx.createLinearGradient(-rx, -ry, rx, ry);
        kg.addColorStop(0, "#fff0b0");
        kg.addColorStop(0.45, "#ffd452");
        kg.addColorStop(1, "#e8a017");
        ctx.fillStyle = kg;
        ctx.strokeStyle = "#b7790d";
        ctx.lineWidth = 1.1;
        ctx.beginPath();
        ctx.moveTo(-rx * 0.72, -ry * 0.86);
        ctx.quadraticCurveTo(0, -ry * 1.12, rx * 0.72, -ry * 0.86);
        ctx.quadraticCurveTo(rx * 1.08, ry * 0.1, rx * 0.6, ry * 0.82);
        ctx.quadraticCurveTo(0, ry * 1.12, -rx * 0.6, ry * 0.82);
        ctx.quadraticCurveTo(-rx * 1.08, ry * 0.1, -rx * 0.72, -ry * 0.86);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
        // 玉米粒中央纵沟：一道浅弧读作玉米粒的饱满分瓣，而非光滑圆珠。
        ctx.strokeStyle = "rgba(184,121,13,0.45)";
        ctx.lineWidth = 0.8;
        ctx.beginPath();
        ctx.moveTo(0, -ry * 0.62);
        ctx.quadraticCurveTo(rx * 0.28, 0, 0, ry * 0.66);
        ctx.stroke();
        // 每粒左上高光：湿润饱满的质感。
        shine(-rx * 0.36, -ry * 0.4, 0.9);
        ctx.restore();
      }
      ctx.restore();
      if (iconMode) shine(-5.2, 4.4, 0.55);
    } else {
      // 兜底：未知 def 画一枚朴素玉米粒，避免空钩。
      const bg = ctx.createLinearGradient(-6, -6, 6, 6);
      bg.addColorStop(0, "#fff0b0");
      bg.addColorStop(1, "#e8a017");
      ctx.fillStyle = bg;
      ctx.strokeStyle = "#b7790d";
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.ellipse(0, 0.5, 6, 5, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      shine(-2, -2, 0.9);
    }
    ctx.restore();
  }

  /**
   * 诱鱼剂特效：像撒一把晶莹的粉末，细闪从钩的上方飘落、聚在鱼钩附近，
   * 吸引稀有以上的生物；粉末贯穿整个读秒全程清晰可见，只在最后归零前才快速消散。
   * 咬钩、收线期间照样亮着——倒计时未归零，钩上就必须有余光，直到时间到。
   */
  drawAttractFx() {
    if ((this.itemT?.attract ?? 0) <= 0 || !this.hook) return;
    const ctx = this.ctx;
    const hx = this.hook.x;
    const hy = this.hook.y;
    // 只在最后 0.4 秒才快速淡出，其余全程保持满亮度——粉末应当伴随读秒一直存在。
    const life = clamp((this.itemT?.attract ?? 0) / 0.4, 0, 1);
    ctx.save();
    ctx.globalCompositeOperation = "lighter";

    // 钩周围一小圈柔和的诱鱼光晕，随读秒一起淡出。
    const glow = ctx.createRadialGradient(hx, hy, 1, hx, hy, 42);
    glow.addColorStop(0, `rgba(200,255,224,${0.22 * life})`);
    glow.addColorStop(0.55, `rgba(150,240,205,${0.1 * life})`);
    glow.addColorStop(1, "rgba(150,240,205,0)");
    ctx.globalAlpha = 1;
    ctx.fillStyle = glow;
    ctx.beginPath();
    ctx.arc(hx, hy, 42, 0, Math.PI * 2);
    ctx.fill();

    // 晶莹粉末：每粒有自己的水平落点与下落相位，从钩上方飘落后在钩附近化开。
    const COUNT = 26;
    for (let i = 0; i < COUNT; i += 1) {
      const seed = i * 2.39996;
      const fall = (this.time * (0.55 + (i % 5) * 0.09) + i * 0.37) % 1;
      const px = hx + Math.sin(seed) * (8 + (i % 7) * 5) + Math.sin(this.time * 1.6 + i) * 2.5;
      const py = hy - 78 + fall * 96;
      // 落地前最亮，化开时渐隐；末段再乘读秒淡出系数。
      const fade = (fall < 0.78 ? 1 : 1 - (fall - 0.78) / 0.22) * life;
      const twinkle = 0.55 + 0.45 * Math.sin(this.time * 6 + i * 1.7);
      ctx.globalAlpha = clamp(fade * twinkle * 0.9, 0, 1);
      const r = 1.1 + (i % 3) * 0.5;
      ctx.fillStyle = i % 4 === 0 ? "#fff4c8" : i % 3 === 0 ? "#d8ffe9" : "#ffffff";
      ctx.beginPath();
      ctx.arc(px, py, r, 0, Math.PI * 2);
      ctx.fill();
      // 每隔几粒带一点十字星芒，读起来更像"晶莹"的闪粉而不是白点。
      if (i % 5 === 0) {
        ctx.strokeStyle = "#fff8dc";
        ctx.lineWidth = 0.9;
        ctx.beginPath();
        ctx.moveTo(px - r * 2.4, py); ctx.lineTo(px + r * 2.4, py);
        ctx.moveTo(px, py - r * 2.4); ctx.lineTo(px, py + r * 2.4);
        ctx.stroke();
      }
    }
    ctx.restore();
  }

  /**
   * 买断钩饵的水下辉光：紧贴【钩尖饵料】的上浮微光 + 呼吸星芒，档位越高越亮越密。
   * 中心取 hookBaitPoint() 而非钩眼，特效团团围住饵本身，不会罩住整条钩；
   * 与诱鱼剂的「上方撒落粉末」方向相反、色系不同，咬钩后收起，不糊住生物。
   */
  drawEquippedBaitFx() {
    const id = this.save?.equippedBait;
    const fx = baitFx(id);
    if (!fx || !this.hook || this.hooked || (this.save?.items?.[id] ?? 0) <= 0) return;
    const ctx = this.ctx;
    const { x: hx, y: hy } = this.hookBaitPoint();
    const t = this.time || 0;
    ctx.save();
    ctx.globalCompositeOperation = "lighter";
    drawBaitHalo(ctx, fx, hx, hy, fx.radius, 1);

    // 上浮微光：从饵下方近处缓缓升起、在饵周边化开，与诱鱼剂下落粉末方向相反。
    for (let i = 0; i < fx.motes; i += 1) {
      const seed = i * 2.39996;
      const rise = (t * (0.32 + (i % 4) * 0.06) + i * 0.29) % 1;
      const px = hx + Math.sin(seed) * (3 + (i % 5) * 2.2) + Math.sin(t * 1.4 + i) * 1.5;
      const py = hy + 16 - rise * (16 + fx.radius * 0.55);
      const fade = rise < 0.75 ? rise / 0.75 : 1 - (rise - 0.75) / 0.25;
      const pulse = 0.55 + 0.45 * Math.sin(t * 4 + i * 1.6);
      ctx.globalAlpha = clamp(fade * pulse * 0.85, 0, 1);
      ctx.fillStyle = i % 3 === 0 ? "#ffffff" : fx.color;
      const r = 0.9 + (i % 3) * 0.4 + fx.tier * 0.1;
      ctx.beginPath();
      ctx.arc(px, py, r, 0, Math.PI * 2);
      ctx.fill();
    }

    // 呼吸星芒：3 档起 1 枚、5 档 3 枚，紧贴饵料缓缓公转。
    for (let i = 0; i < fx.stars; i += 1) {
      const ang = t * 0.7 + i * (Math.PI * 2 / Math.max(1, fx.stars));
      const rr = 6 + fx.tier * 1.2;
      const s = Math.sin(t * 3 + i * 1.7);
      drawBaitStar(ctx, hx + Math.cos(ang) * rr, hy + Math.sin(ang) * rr,
        2.0 + fx.tier * 0.28, fx.color, (0.4 + 0.6 * s * s) * 0.85);
    }

    // 4/5 档专属细光弧，贴近饵料慢转。
    if (fx.ring) {
      ctx.globalAlpha = 1;
      ctx.strokeStyle = `rgba(${fx.rgb},0.55)`;
      ctx.lineWidth = 1;
      const rr = 8 + fx.tier * 1.5;
      const spin = t * 0.6;
      for (let k = 0; k < fx.ring; k += 1) {
        const base = spin + k * Math.PI;
        ctx.beginPath();
        ctx.arc(hx, hy, rr, base, base + Math.PI * 0.7);
        ctx.stroke();
      }
    }
    ctx.restore();
  }

  /**
   * 诱鱼剂撒落粉层 + 买断钩饵的本色辉光，统一画在鱼群之前，不糊住咬钩生物。
   */
  drawBaitFx() {
    this.drawAttractFx();
    this.drawEquippedBaitFx();
  }

  drawPill(x, y, w, h, alpha) {
    const ctx = this.ctx;
    ctx.save();
    ctx.shadowColor = "rgba(8, 44, 74, 0.22)";
    ctx.shadowBlur = 8;
    ctx.shadowOffsetY = 2;
    ctx.fillStyle = `rgba(255,255,255,${alpha})`;
    roundRect(ctx, x, y, w, h, h / 2);
    ctx.fill();
    ctx.restore();
    ctx.strokeStyle = "rgba(255,255,255,0.92)";
    ctx.lineWidth = 1.6;
    roundRect(ctx, x, y, w, h, h / 2);
    ctx.stroke();
  }

  drawCoinPill(x, y, w, h, amount) {
    this.drawPill(x, y, w, h, 0.66);
    const coin = this.images.coin;
    const icon = h - 8;
    if (coin) this.ctx.drawImage(coin, x + 6, y + 4, icon, icon);
    const textX = x + 10 + icon + (w - icon - 18) / 2;
    this.text(formatNum(amount), textX, y + h / 2, 14, INK, "center", w - icon - 22);
  }

  drawLevelPlate(top) {
    const w = 132;
    const h = 32;
    const x = (W - w) / 2;
    this.drawPill(x, top, w, h, 0.7);
    const ctx = this.ctx;
    const bx = x + 18;
    const by = top + h / 2;
    const grad = ctx.createRadialGradient(bx - 3, by - 4, 2, bx, by, 13);
    grad.addColorStop(0, "#ffe08a");
    grad.addColorStop(0.6, "#f7bd3e");
    grad.addColorStop(1, "#dd9a20");
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(bx, by, 13, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = "rgba(198, 132, 20, 0.9)";
    ctx.lineWidth = 1.2;
    ctx.stroke();
    const id = this.levelDef.id;
    this.drawArtText(String(id), bx, by + 0.5, id >= 100 ? 10 : 12, "#fffdf5", "#b0711b", 22);
    this.text(this.levelDef.seaName, x + 38 + (w - 50) / 2, by, 13, INK, "center", w - 52);
  }

  drawPillButton(id, label, x, y, w, h) {
    this.drawPill(x, y, w, h, 0.62);
    this.text(label, x + w / 2, y + h / 2, 13, INK, "center", w - 12);
    this.hit(id, x - 4, y - 6, w + 8, h + 12);
  }

  /** 手机游戏常见的右侧悬浮分段切换：上半格水面、下半格水下，当前态高亮。 */
  drawViewSwitch(top) {
    const ctx = this.ctx;
    const w = 48;
    const h = 96;
    const x = W - w - 8;
    const y = top + 56;
    ctx.save();
    ctx.shadowColor = "rgba(6, 42, 72, 0.28)";
    ctx.shadowBlur = 10;
    ctx.shadowOffsetY = 3;
    ctx.fillStyle = "rgba(255,255,255,0.9)";
    roundRect(ctx, x, y, w, h, 22);
    ctx.fill();
    ctx.restore();

    const segments = [
      { id: "view-above", label: "水面", active: this.view === "above", cy: y + h * 0.25, up: true },
      { id: "view-under", label: "水下", active: this.view === "under", cy: y + h * 0.75, up: false },
    ];
    segments.forEach((seg) => {
      const sy = seg.cy - h * 0.23;
      if (seg.active) {
        const grad = ctx.createLinearGradient(0, sy, 0, sy + h * 0.46);
        if (seg.up) {
          grad.addColorStop(0, "#ffdf8e");
          grad.addColorStop(1, "#f5a935");
        } else {
          grad.addColorStop(0, "#85dcff");
          grad.addColorStop(1, "#2f9bd8");
        }
        ctx.fillStyle = grad;
        roundRect(ctx, x + 4, sy, w - 8, h * 0.46, 18);
        ctx.fill();
      }
      ctx.save();
      ctx.strokeStyle = seg.active ? "#fffdf2" : "#5c93b4";
      ctx.fillStyle = ctx.strokeStyle;
      ctx.lineWidth = 1.8;
      if (seg.up) {
        // 小太阳 + 一道水波。
        ctx.beginPath();
        ctx.arc(x + w / 2, seg.cy - 7, 5.5, 0, Math.PI * 2);
        ctx.stroke();
        ctx.beginPath();
        ctx.moveTo(x + 12, seg.cy + 4);
        ctx.quadraticCurveTo(x + 18, seg.cy, x + 24, seg.cy + 4);
        ctx.quadraticCurveTo(x + 30, seg.cy + 8, x + 36, seg.cy + 4);
        ctx.stroke();
      } else {
        // 小鱼 + 一道水波。
        ctx.beginPath();
        ctx.ellipse(x + w / 2 - 2, seg.cy - 7, 7, 4.5, 0, 0, Math.PI * 2);
        ctx.stroke();
        ctx.beginPath();
        ctx.moveTo(x + w / 2 + 4, seg.cy - 7);
        ctx.lineTo(x + w / 2 + 11, seg.cy - 11);
        ctx.lineTo(x + w / 2 + 11, seg.cy - 3);
        ctx.closePath();
        ctx.fill();
        ctx.beginPath();
        ctx.moveTo(x + 12, seg.cy + 6);
        ctx.quadraticCurveTo(x + 18, seg.cy + 2, x + 24, seg.cy + 6);
        ctx.quadraticCurveTo(x + 30, seg.cy + 10, x + 36, seg.cy + 6);
        ctx.stroke();
      }
      ctx.restore();
      this.text(seg.label, x + w / 2, seg.cy + h * 0.155, 11, seg.active ? "#fffdf6" : "#3d6f8e", "center", w - 8);
      this.hit(seg.id, x, sy - 2, w, h * 0.46 + 4);
    });
  }

  drawBottomBar() {
    const ctx = this.ctx;
    if (this.phase === "landing") return; // 出水动画期间不显示操作区。
    const tug = this.phase === "tug";
    const busy = this.phase === "result";
    let label = "";
    if (this.phase === "intro") label = "抛竿中…";
    else if (this.phase === "dropping") label = "钩下沉中…";
    else if (this.phase === "idle" || this.phase === "casting") label = "抛钩";
    else if (this.phase === "waiting") label = "重抛";
    else if (this.phase === "reeling") label = "收钩中…";
    else if (this.phase === "bite") label = "按住收线";
    else if (tug) {
      if (!this.holding) label = "按住收线";
      else if (this.tug && this.tug.inZone) label = "出水区·稳住";
      else label = "收线中";
    }
    // 底部只留一枚居中的主操作按钮，不再有深色玻璃框和两侧道具按钮。
    const bw = 164;
    const bh = 58;
    const bx = (W - bw) / 2;
    const by = this.H - 132;
    if (!busy) {
      // 按住且没在挣扎时按钮变绿，表示「正在上鱼」。
      const rising = tug && this.holding && !this.tug?.struggling;
      this.drawGoldButton("cast", label, bx, by, bw, bh, this.phase !== "intro" && this.phase !== "reeling", rising);
    }

    if (tug) {
      this.drawReelBar(this.H - 48);
      // 收线提示统一走人物头顶气泡，不再画红色横幅压住脸和按钮。
      return;
    }

    const barX = 30;
    const barW = W - 60;
    const barY = this.H - 28;
    const barH = 9;
    ctx.save();
    ctx.shadowColor = "rgba(4, 32, 56, 0.45)";
    ctx.shadowBlur = 5;
    ctx.fillStyle = "rgba(16, 54, 82, 0.42)";
    roundRect(ctx, barX, barY, barW, barH, barH / 2);
    ctx.fill();
    ctx.restore();
    const ratio = this.levelDef.goal > 0 ? clamp(this.runCaught / this.levelDef.goal, 0, 1) : 0;
    if (ratio > 0) {
      const grad = ctx.createLinearGradient(barX, 0, barX + barW, 0);
      grad.addColorStop(0, "#ffe08a");
      grad.addColorStop(1, "#f7a52a");
      ctx.fillStyle = grad;
      roundRect(ctx, barX, barY, Math.max(barH, barW * ratio), barH, barH / 2);
      ctx.fill();
    }
    ctx.strokeStyle = "rgba(255,255,255,0.85)";
    ctx.lineWidth = 1.4;
    roundRect(ctx, barX, barY, barW, barH, barH / 2);
    ctx.stroke();

    ctx.save();
    ctx.shadowColor = "rgba(4, 32, 56, 0.6)";
    ctx.shadowBlur = 4;
    this.text(`本关 ${this.runCaught}/${this.levelDef.goal} 条`, barX + 2, barY - 14, 12, "#f2fbff", "left");
    if (this.phase === "waiting") this.text("静静等鱼，或点重抛", barX + barW - 2, barY - 14, 12, "#f2fbff", "right");
    ctx.restore();
  }

  /**
   * 拉扯阶段唯一的一条「上鱼轨道」：金色进度槽，鱼随进度向右游。
   * 过半后是出水区，轨道后半段会透出红金渐变提示风险，但没有任何固定标记——
   * 出水区任意位置都可能上鱼或脱钩。鱼挣扎时整条轨道泛红抖动、剧烈甩尾。
   */
  drawReelBar(y) {
    const ctx = this.ctx;
    const tug = this.tug;
    if (!tug) return;
    const x = 30;
    const w = W - 60;
    const h = 16;
    const p = clamp(tug.progress, 0, 100);
    const shake = tug.struggling ? Math.sin(this.time * 46) * 2 : 0;
    const fillW = Math.max(h, (p / 100) * w);
    const fishX = x + fillW;

    // 轨道文字：左「上鱼 XX%」右「当前生物名 · 稀有度」，让玩家明确知道正在钓什么。
    ctx.save();
    ctx.shadowColor = "rgba(4, 32, 56, 0.7)";
    ctx.shadowBlur = 4;
    this.text(`上鱼 ${Math.round(p)}%`, x + 2, y - 12, 13, tug.struggling ? "#ffd2c4" : "#fff0b8", "left");
    if (this.hooked) {
      const high = isHighTier(this.hooked.tier);
      const label = `${this.hooked.name} · ${this.hooked.tierName}`;
      this.text(label, x + w - 2, y - 12, high ? 13 : 12, high ? "#ffe6a6" : "#e6f6ff", "right", w * 0.62);
    }
    ctx.restore();

    // 轨道底。
    ctx.save();
    ctx.translate(shake, 0);
    ctx.shadowColor = tug.struggling ? "rgba(255, 90, 70, 0.5)" : "rgba(4, 32, 56, 0.6)";
    ctx.shadowBlur = tug.struggling ? 12 : 6;
    ctx.fillStyle = "rgba(10, 40, 64, 0.72)";
    roundRect(ctx, x, y, w, h, h / 2);
    ctx.fill();
    ctx.restore();

    // 出水区（后半段）用一层淡淡的风险渐变，提示这里随时可能脱钩，但没有具体标记点。
    ctx.save();
    ctx.translate(shake, 0);
    ctx.beginPath();
    roundRect(ctx, x, y, w, h, h / 2);
    ctx.clip();
    const zoneGrad = ctx.createLinearGradient(x + w / 2, 0, x + w, 0);
    zoneGrad.addColorStop(0, "rgba(255,120,90,0)");
    zoneGrad.addColorStop(1, "rgba(255,96,72,0.4)");
    ctx.fillStyle = zoneGrad;
    ctx.fillRect(x + w / 2, y, w / 2, h);
    ctx.restore();

    // 进度填充：平时金色，挣扎时红金交替并脉冲发光。
    ctx.save();
    ctx.translate(shake, 0);
    if (this.holding) {
      ctx.shadowColor = tug.struggling ? "rgba(255, 96, 72, 0.95)" : "rgba(255, 214, 84, 0.95)";
      ctx.shadowBlur = 10 + Math.sin(this.time * 14) * 4;
    }
    const grad = ctx.createLinearGradient(x, 0, x + w, 0);
    if (tug.struggling) {
      grad.addColorStop(0, "#ffcf8a");
      grad.addColorStop(1, "#ff7a5c");
    } else {
      grad.addColorStop(0, "#ffeaa0");
      grad.addColorStop(1, "#f7a52a");
    }
    ctx.fillStyle = grad;
    roundRect(ctx, x, y, fillW, h, h / 2);
    ctx.fill();
    ctx.restore();

    // 鱼跟着进度游：统一取水下侧视贴图，头朝右、身体水平，图标压在轨道中央。
    const spec = this.hooked ? swimSpec(this.hooked.colorKey) : null;
    const art = spec ? (this.images[spec.art] || this.images[this.hooked.colorKey]) : null;
    if (art && this.hooked) {
      const fw = 52;
      const iconY = y + 2;
      const wagAmount = tug.struggling ? 12 : 5;
      const orient = reelFishOrientation(this.hooked.faceRight, this.hooked.colorKey);
      if (spec.style === "turtle") {
        // 进度条里的小乌龟也用同一套拆件，四条鳍照样划水。
        this.drawTurtlePaddle(art, fishX - 6 + shake, iconY, fw, orient.flip, this.time * 7, orient.angle);
      } else if (spec.style === "cephalopod") {
        // 小图标里也能看出腕足在动，而不是一张正面贴纸跟着进度平移。
        const drawW = fw * (art.width / art.height);
        this.drawCephalopodSwim(art, fishX - 6 + shake, iconY, drawW,
          this.time * 6, orient.flip, orient.angle, tug.struggling ? 1.2 : 0.75);
      } else if (orient.wag === false) {
        // 正面/轴对称生物不切片；神龙直接用侧视贴图，不再把竖图旋转 90°。
        const sideView = spec.style === "dragon";
        const drawW = sideView ? fw : fw * (art.width / art.height);
        const drawH = sideView ? fw * (art.height / art.width) : fw;
        ctx.save();
        ctx.translate(fishX - 6 + shake, iconY);
        ctx.rotate(orient.angle);
        ctx.scale(orient.flip ? -1 : 1, 1);
        ctx.drawImage(art, -drawW / 2, -drawH / 2, drawW, drawH);
        ctx.restore();
      } else {
        this.drawFish(
          art,
          fishX - 6 + shake,
          iconY,
          fw,
          orient.angle,
          { phase: this.time * (tug.struggling ? 26 : 12), amount: wagAmount },
          orient.flip,
          orient.headOnRight,
        );
      }
    }

    // 轨道描边。
    ctx.save();
    ctx.translate(shake, 0);
    ctx.strokeStyle = tug.struggling ? "rgba(255, 190, 170, 0.95)" : "rgba(255,255,255,0.85)";
    ctx.lineWidth = 1.6;
    roundRect(ctx, x, y, w, h, h / 2);
    ctx.stroke();
    ctx.restore();
  }

  drawGoldButton(id, label, x, y, w, h, active, locked = false) {
    const ctx = this.ctx;
    ctx.save();
    ctx.globalAlpha = active ? 1 : 0.55;
    ctx.save();
    ctx.shadowColor = locked ? "rgba(40, 150, 80, 0.45)" : "rgba(6, 46, 78, 0.35)";
    ctx.shadowBlur = locked ? 16 : 10;
    ctx.shadowOffsetY = 4;
    ctx.fillStyle = "rgba(255,255,255,0.95)";
    roundRect(ctx, x - 4, y - 4, w + 8, h + 8, (h + 8) / 2);
    ctx.fill();
    ctx.restore();
    const grad = ctx.createLinearGradient(0, y, 0, y + h);
    if (locked) {
      grad.addColorStop(0, "#b7f09a");
      grad.addColorStop(0.52, "#6fd45f");
      grad.addColorStop(1, "#37a848");
    } else {
      grad.addColorStop(0, "#ffcd63");
      grad.addColorStop(0.52, "#f9a733");
      grad.addColorStop(1, "#ee8624");
    }
    ctx.fillStyle = grad;
    roundRect(ctx, x, y, w, h, h / 2);
    ctx.fill();
    ctx.strokeStyle = locked ? "rgba(226, 255, 210, 0.95)" : "rgba(255, 232, 168, 0.95)";
    ctx.lineWidth = 2;
    roundRect(ctx, x, y, w, h, h / 2);
    ctx.stroke();
    // 不再叠一条半透明白色圆角矩形：远看像多出的进度条底板。
    // 按钮的层次交给上下渐变和白描边，文字保持干净。
    if (label) this.drawArtText(label, x + w / 2, y + h / 2, 25, "#fffdf6", "#b8631b", w - 34);
    ctx.restore();
    if (active) this.hit(id, x - 10, y - 10, w + 20, h + 20);
  }

  /**
   * 断线瞬间：两段线头向回弹、断口炸开。水面炸水花（受重力下落），
   * 水下冒气泡（上浮）——两种视角物理方向相反，不能共用一套向下掉的水珠。
   * 竿断时鱼竿本体由 drawRod 画成折段，这里只在竿稍补一道裂口闪光。
   */
  drawSnapFx() {
    const fx = this.snapFx;
    const ctx = this.ctx;
    const p = clamp(fx.age / fx.dur, 0, 1);
    const alpha = 1 - p;
    const scene = fx.scene;
    const start = scene.anchorA;
    const end = scene.anchorB;
    const dx = end.x - start.x;
    const dy = end.y - start.y;
    const dist = Math.hypot(dx, dy) || 1;
    const ux = dx / dist;
    const uy = dy / dist;
    const nx = -uy;
    const ny = ux;
    const bx = start.x + dx * scene.breakRatio;
    const by = start.y + dy * scene.breakRatio - Math.sin(Math.PI * p) * (scene.view === "above" ? 16 : 6);
    const recoil = p * 22;
    const skin = equippedSkin(this.save, "line") || { color: "rgba(255,255,255,0.92)", dark: "rgba(30,70,96,0.4)" };
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.lineCap = "round";
    const drawHalf = (fromX, fromY, towardX, towardY) => {
      ctx.beginPath();
      ctx.moveTo(fromX, fromY);
      ctx.quadraticCurveTo(
        lerp(fromX, towardX, 0.55) + nx * Math.sin(p * 12) * 7,
        lerp(fromY, towardY, 0.55) + ny * Math.sin(p * 12) * 7,
        towardX, towardY,
      );
      ctx.strokeStyle = skin.dark || "rgba(30,70,96,0.4)";
      ctx.lineWidth = 3;
      ctx.stroke();
      ctx.strokeStyle = skin.color || "rgba(255,255,255,0.92)";
      ctx.lineWidth = 1.4;
      ctx.stroke();
    };
    drawHalf(start.x, start.y, bx - ux * recoil, by - uy * recoil);
    drawHalf(end.x, end.y, bx + ux * recoil * 1.35, by + uy * recoil * 1.35);
    // 断口的几根散线：向外炸开后快速淡出。
    for (let i = 0; i < 5; i += 1) {
      const a = (i / 5) * Math.PI * 2 + p * 2;
      ctx.strokeStyle = skin.color || "rgba(255,255,255,0.92)";
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(bx, by);
      ctx.lineTo(bx + Math.cos(a) * (4 + p * 16), by + Math.sin(a) * (4 + p * 16));
      ctx.stroke();
    }
    // 水面：炸开的水珠受重力下落；水下：气泡上浮、带一圈亮边。
    const rising = scene.particle === "bubble";
    for (const spark of fx.sparks) {
      const sx = bx + Math.cos(spark.a) * spark.speed * p * (rising ? 0.7 : 1);
      const drift = rising ? -spark.speed * p + Math.sin(p * 6 + spark.a) * 4 : spark.speed * p;
      const sy = by + Math.sin(spark.a) * spark.speed * p * 0.35 + drift * (rising ? 1 : 0.55) + (rising ? 0 : p * p * 30);
      const r = spark.r * (1 - p * 0.5);
      if (rising) {
        ctx.strokeStyle = `rgba(226,248,255,${alpha * 0.9})`;
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.arc(sx, sy, r + 0.6, 0, Math.PI * 2);
        ctx.stroke();
        ctx.fillStyle = `rgba(235,252,255,${alpha * 0.32})`;
        ctx.beginPath();
        ctx.arc(sx, sy, r * 0.7, 0, Math.PI * 2);
        ctx.fill();
      } else {
        ctx.fillStyle = "rgba(235,250,255,0.9)";
        ctx.beginPath();
        ctx.arc(sx, sy, r, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    // 竿断裂口闪光：画在真实断点（drawRod 记录的 lastRodCut），只在水面画。
    // 水下看不到竿身、竿在画面外，所以水下断竿只表现为线崩断 + 气泡，不画竿的裂口。
    if (fx.part === "rod" && scene.showBrokenRod) {
      const cut = this.lastRodCut || start;
      const gx = cut.x;
      const gy = cut.y;
      ctx.strokeStyle = `rgba(255,228,150,${alpha * 0.95})`;
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(gx - 12 * ux, gy - 12 * uy);
      ctx.lineTo(gx + 8 * nx, gy + 8 * ny);
      ctx.moveTo(gx - 12 * ux, gy - 12 * uy);
      ctx.lineTo(gx - 8 * nx, gy - 8 * ny);
      ctx.stroke();
      // 断口一圈短促的暖光，强调"啪"地折断。
      ctx.globalAlpha = alpha * 0.5;
      ctx.fillStyle = "rgba(255,214,120,0.9)";
      ctx.beginPath();
      ctx.arc(gx, gy, 6 + (1 - alpha) * 10, 0, Math.PI * 2);
      ctx.fill();
      ctx.globalAlpha = alpha;
    }
    ctx.restore();
  }

  /**
   * 系统弹窗统一蓝色底：采样自 panel_popup.jpg 的上深下浅渐变，
   * 断装备/退出确认不再用橙红或另一套深蓝，避免同游戏里几种弹窗像不同产品。
   */
  popupBlueFill(y, h) {
    const g = this.ctx.createLinearGradient(0, y, 0, y + h);
    g.addColorStop(0, "#2172c4");
    g.addColorStop(0.45, "#32aadc");
    g.addColorStop(1, "#7ad5f7");
    return g;
  }

  /** 商店兑换确认沿用金币商店的暖黄底，不再混进系统弹窗的蓝色系。 */
  popupGoldFill(y, h) {
    const g = this.ctx.createLinearGradient(0, y, 0, y + h);
    g.addColorStop(0, "#ffd06a");
    g.addColorStop(0.5, "#ffe19a");
    g.addColorStop(1, "#fff2c6");
    return g;
  }

  drawPopup() {
    const popup = this.popup;
    const ctx = this.ctx;
    ctx.fillStyle = "rgba(3, 18, 36, 0.62)";
    ctx.fillRect(0, 0, W, this.H);
    this.hit("dim", 0, 0, W, this.H);
    // 退出确认用独立紧凑卡片：原弹窗贴图太高，中部大片留白、两个按钮同款，
    // 层级不清。确认类弹窗信息少，单独排版更精致。
    if (popup.type === "exit") {
      this.drawExitPopup();
      return;
    }
    if (popup.type === "snap") {
      this.drawSnapPopup();
      return;
    }
    if (popup.type === "shop-buy") {
      this.drawShopBuyPopup();
      return;
    }
    if (popup.type === "settings") {
      this.drawSettingsPopup();
      return;
    }
    const panel = this.images.panel_popup;
    // 贴图顶部自带一段深蓝色横条（约前 68px），和圆角面板不同色，看起来像多了一顶
    // "黑帽"、与其他弹窗不统一。裁掉这段再画，只保留明亮的圆角面板本体。
    const CROP_TOP = panel ? Math.round(panel.height * 0.055) : 0;
    const panelH = panel ? panel.height - CROP_TOP : 0;
    let pw = Math.min(W * 0.86, 336);
    let ph = panel ? pw * (panelH / panel.width) : 460;
    const maxH = this.H * 0.78;
    if (ph > maxH) {
      ph = maxH;
      pw = panel ? ph * (panel.width / panelH) : pw;
    }
    const x = (W - pw) / 2;
    const y = (this.H - ph) / 2;
    if (panel) ctx.drawImage(panel, 0, CROP_TOP, panel.width, panelH, x, y, pw, ph);
    else {
      ctx.fillStyle = "#0e3e68";
      roundRect(ctx, x, y, pw, ph, 18);
      ctx.fill();
    }
    if (popup.type === "success") this.drawSuccess(popup, x, y, pw, ph);
    else if (popup.type === "clear") this.drawClear(popup, x, y, pw, ph);
  }

  drawSuccess(popup, x, y, w, h) {
    const ctx = this.ctx;
    // 标题居中放在内框上方的留白带里：按截图红框位置上移到带子上半区，
    // 既不贴卡片顶边，也不会压到内框上沿。
    this.text("钓到了！", x + w / 2, y + h * 0.074, 22, "#fff6d2", "center");

    // 深色/大体型生物先垫一圈柔白光晕，和蓝卡片拉开层次，不再靠黑底板压文字。
    const fx = x + w / 2;
    const fcy = y + h * 0.3;
    const halo = ctx.createRadialGradient(fx, fcy, 4, fx, fcy, w * 0.36);
    halo.addColorStop(0, "rgba(255,255,255,0.28)");
    halo.addColorStop(1, "rgba(255,255,255,0)");
    ctx.save();
    ctx.fillStyle = halo;
    ctx.fillRect(x, y + h * 0.18, w, h * 0.26);
    ctx.restore();
    // 生物图限制在标题与文字区之间：乌贼(624×934)这类竖长图原本会盖到鱼名/金币。
    this.drawPopupFish(popup.fish, x, y, w, h, Math.min(1, 0.45 + popup.age * 2.2), h * 0.21);

    // 文字区用与蓝色卡片同色系的浅色磨砂托底，上下渐隐，不切出黑块/硬边。
    const infoTop = y + h * 0.435;
    const infoH = h * 0.17;
    const ix = x + 18;
    const iw = w - 36;
    ctx.save();
    const plate = ctx.createLinearGradient(0, infoTop, 0, infoTop + infoH);
    plate.addColorStop(0, "rgba(255,255,255,0)");
    plate.addColorStop(0.24, "rgba(255,255,255,0.3)");
    plate.addColorStop(0.76, "rgba(255,255,255,0.3)");
    plate.addColorStop(1, "rgba(255,255,255,0)");
    ctx.fillStyle = plate;
    roundRect(ctx, ix, infoTop, iw, infoH, 12);
    ctx.fill();
    ctx.restore();

    // 文字投影保证白字压在深色生物上也清楚，托底本身保持浅色。
    ctx.save();
    ctx.shadowColor = "rgba(8,48,82,0.55)";
    ctx.shadowBlur = 3;
    ctx.shadowOffsetY = 1;
    this.text(popup.fish.name, x + w / 2, y + h * 0.47, 20, "#fffdf4", "center", iw - 12);
    this.text(`+${popup.amount} 金币`, x + w / 2, y + h * 0.515, 16, "#ffe08a", "center", iw - 12);
    if (!popup.first) {
      this.text(`${popup.fish.tierName} · 已收入图鉴`, x + w / 2, y + h * 0.575, 12, "#eaf9ff", "center", iw - 12);
    }
    ctx.restore();

    if (popup.first) {
      const bw = w - 56;
      const bh = 30;
      const bx = x + (w - bw) / 2;
      const by = y + h * 0.565;
      const glow = ctx.createLinearGradient(bx, 0, bx + bw, 0);
      glow.addColorStop(0, "rgba(255, 210, 92, 0.35)");
      glow.addColorStop(0.5, "rgba(255, 226, 130, 0.9)");
      glow.addColorStop(1, "rgba(255, 210, 92, 0.35)");
      ctx.fillStyle = glow;
      roundRect(ctx, bx, by, bw, bh, bh / 2);
      ctx.fill();
      const fSea = SEA_INFO[popup.fish.sea]?.name || "海洋";
      this.text(`解锁新种「${popup.fish.name}」· 去${fSea}图鉴看`, x + w / 2, by + bh / 2, 13, "#7a3d05", "center", bw - 12);
    }
    this.drawSuccessActions(x, y, w, h);
  }

  /** 钓获弹窗按钮：分享给好友为主按钮（金色高亮），继续/返回收窄并排。 */
  drawSuccessActions(x, y, w, h) {
    // 主按钮：分享给好友
    const sw = Math.min(w - 44, 220);
    const sx = x + (w - sw) / 2;
    const sy = y + h * 0.68;
    const ctx = this.ctx;
    const g = ctx.createLinearGradient(sx, 0, sx + sw, 0);
    g.addColorStop(0, "#f5b942");
    g.addColorStop(0.5, "#ffd983");
    g.addColorStop(1, "#f5b942");
    ctx.fillStyle = g;
    roundRect(ctx, sx, sy, sw, 40, 20);
    ctx.fill();
    ctx.strokeStyle = "#fff2cf";
    ctx.lineWidth = 1.5;
    roundRect(ctx, sx, sy, sw, 40, 20);
    ctx.stroke();
    this.text("分享给好友 · 一起来钓", x + w / 2, sy + 20, 14.5, "#6b3a05", "center", sw - 12);
    this.hit("share", sx, sy, sw, 40);

    // 次按钮：继续垂钓 / 返回首页 并排
    const gap = 10;
    const bw = (w - 44 - gap) / 2;
    const by = sy + 48;
    const bx1 = x + 22;
    const bx2 = x + 22 + bw + gap;
    this.drawTextButton("continue", "继续垂钓", bx1, by, bw, 36);
    this.drawTextButton("home", "返回首页", bx2, by, bw, 36);
  }

  /** 断装备提示：先安慰，再讲清原因和下一步，不让玩家觉得是莫名其妙惩罚。 */
  drawSnapPopup() {
    const ctx = this.ctx;
    const popup = this.popup;
    const w = Math.min(W - 48, 330);
    const h = 384;
    const x = (W - w) / 2;
    const y = (this.H - h) / 2;
    ctx.save();
    ctx.shadowColor = "rgba(3, 18, 40, 0.5)";
    ctx.shadowBlur = 26;
    ctx.shadowOffsetY = 8;
    ctx.fillStyle = this.popupBlueFill(y, h);
    roundRect(ctx, x, y, w, h, 26);
    ctx.fill();
    ctx.restore();
    ctx.strokeStyle = "rgba(255,255,255,0.78)";
    ctx.lineWidth = 2;
    roundRect(ctx, x + 2, y + 2, w - 4, h - 4, 24);
    ctx.stroke();

    // 顶部裂开的鱼钩徽标：一眼看懂是"装备断了"，不是没钓到。
    const badgeY = y + 48;
    ctx.save();
    ctx.fillStyle = "rgba(255,255,255,0.18)";
    ctx.beginPath();
    ctx.arc(W / 2, badgeY, 24, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = "#fff3cc";
    ctx.lineWidth = 2.6;
    ctx.lineCap = "round";
    ctx.beginPath();
    ctx.moveTo(W / 2 - 5, badgeY - 15);
    ctx.lineTo(W / 2 + 1, badgeY + 4);
    ctx.moveTo(W / 2 + 7, badgeY - 12);
    ctx.lineTo(W / 2 + 2, badgeY + 1);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(W / 2 + 1, badgeY + 3);
    ctx.arc(W / 2 - 4, badgeY + 3, 6, 0, Math.PI, true);
    ctx.stroke();
    ctx.restore();

    this.text(`${popup.partName}断了！`, W / 2, y + 96, 21, "#fff8df", "center", w - 30);
    this.text("别灰心，这是大鱼给成长上的一课", W / 2, y + 124, 12, "#eaf6ff", "center", w - 30);

    const sx = x + 20;
    const sy = y + 148;
    const sw = w - 40;
    ctx.fillStyle = "rgba(255,255,255,0.2)";
    roundRect(ctx, sx, sy, sw, 76, 14);
    ctx.fill();
    ctx.strokeStyle = "rgba(255,255,255,0.55)";
    ctx.lineWidth = 1;
    roundRect(ctx, sx, sy, sw, 76, 14);
    ctx.stroke();
    this.text(`刚刚的目标：${popup.fish.name}`, sx + sw / 2, sy + 20, 13, "#ffffff", "center", sw - 20);
    this.text(`${popup.fish.tierName} · ${popup.fish.bodyName || "大型"}`, sx + sw / 2, sy + 42, 12, "#ffe8a8", "center", sw - 20);
    this.text(`鱼竿 Lv.${popup.rodLevel} · 鱼线 Lv.${popup.lineLevel}`, sx + sw / 2, sy + 62, 11, "#e6f6ff", "center", sw - 20);

    const other = popup.part === "rod" ? "鱼线" : "鱼竿";
    this.text(`升级${popup.partName}最有效，顺手提升${other}更稳`, W / 2, y + 244, 12, "#fff8e5", "center", w - 28);
    this.text("金币和已钓到的鱼都会保留", W / 2, y + 264, 10, "#e6f6ff", "center", w - 28);

    this.drawGoldButton("snap-shop", "去商店升级", x + 28, y + 286, w - 56, 42, true);
    ctx.save();
    ctx.fillStyle = "rgba(255,255,255,0.16)";
    roundRect(ctx, x + 28, y + 336, w - 56, 32, 16);
    ctx.fill();
    ctx.strokeStyle = "rgba(255,255,255,0.62)";
    ctx.lineWidth = 1.2;
    roundRect(ctx, x + 28, y + 336, w - 56, 32, 16);
    ctx.stroke();
    ctx.restore();
    this.text("继续垂钓", W / 2, y + 352, 12, "#f2fbff", "center", w - 80);
    this.hit("snap-continue", x + 28, y + 336, w - 56, 32);
  }

  /** 商店兑换二次确认：暖黄卡只说「换什么」，价格和余额留给商店按钮本身。 */
  drawShopBuyPopup() {
    const popup = this.popup;
    const offer = popup.offer || shopOffer(popup.action, this.save);
    const ctx = this.ctx;
    const w = Math.min(W - 48, 330);
    const h = 262;
    const x = (W - w) / 2;
    const y = (this.H - h) / 2;

    ctx.save();
    ctx.shadowColor = "rgba(90,48,8,0.36)";
    ctx.shadowBlur = 24;
    ctx.shadowOffsetY = 8;
    ctx.fillStyle = this.popupGoldFill(y, h);
    roundRect(ctx, x, y, w, h, 26);
    ctx.fill();
    ctx.restore();
    ctx.strokeStyle = "rgba(255,255,255,0.86)";
    ctx.lineWidth = 2;
    roundRect(ctx, x + 2, y + 2, w - 4, h - 4, 24);
    ctx.stroke();

    const badgeY = y + 38;
    ctx.save();
    ctx.fillStyle = "rgba(255,255,255,0.42)";
    ctx.beginPath();
    ctx.arc(W / 2, badgeY, 23, 0, Math.PI * 2);
    ctx.fill();
    const coin = ctx.createLinearGradient(0, badgeY - 14, 0, badgeY + 14);
    coin.addColorStop(0, "#fff6bd");
    coin.addColorStop(1, "#efa72b");
    ctx.fillStyle = coin;
    ctx.beginPath();
    ctx.arc(W / 2, badgeY, 15, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = "rgba(255,255,255,0.9)";
    ctx.lineWidth = 1.5;
    ctx.stroke();
    ctx.restore();
    this.text("¥", W / 2, badgeY + 1, 14, "#8a5610", "center");

    this.text("确认兑换？", W / 2, y + 82, 20, "#6b3d0f", "center", w - 30);
    this.text(offer?.title || "这件商品", W / 2, y + 112, 14, "#8a5618", "center", w - 36);

    this.drawGoldButton("shop-buy-yes", "确认兑换", x + 30, y + 150, w - 60, 42, true);
    ctx.fillStyle = "rgba(255,255,255,0.5)";
    roundRect(ctx, x + 30, y + 204, w - 60, 34, 17);
    ctx.fill();
    ctx.strokeStyle = "rgba(178,120,36,0.4)";
    ctx.lineWidth = 1.2;
    roundRect(ctx, x + 30, y + 204, w - 60, 34, 17);
    ctx.stroke();
    this.text("再想想", W / 2, y + 221, 13, "#8a6031", "center", w - 80);
    this.hit("shop-buy-no", x + 30, y + 204, w - 60, 34);
  }

  /** 首页设置面板：只放玩家真正会改的背景音乐开关，不堆无关选项。 */
  drawSettingsPopup() {
    const ctx = this.ctx;
    const w = Math.min(W - 52, 316);
    const h = 232;
    const x = (W - w) / 2;
    const y = (this.H - h) / 2;
    ctx.save();
    ctx.shadowColor = "rgba(3, 18, 40, 0.45)";
    ctx.shadowBlur = 24;
    ctx.shadowOffsetY = 8;
    ctx.fillStyle = this.popupBlueFill(y, h);
    roundRect(ctx, x, y, w, h, 26);
    ctx.fill();
    ctx.restore();
    ctx.strokeStyle = "rgba(255,255,255,0.78)";
    ctx.lineWidth = 2;
    roundRect(ctx, x + 2, y + 2, w - 4, h - 4, 24);
    ctx.stroke();

    this.text("设置", W / 2, y + 38, 20, "#fff6d2", "center");
    const rowX = x + 18;
    const rowY = y + 64;
    const rowW = w - 36;
    const rowH = 70;
    ctx.fillStyle = "rgba(255,255,255,0.2)";
    roundRect(ctx, rowX, rowY, rowW, rowH, 16);
    ctx.fill();
    ctx.strokeStyle = "rgba(255,255,255,0.55)";
    ctx.lineWidth = 1.2;
    roundRect(ctx, rowX, rowY, rowW, rowH, 16);
    ctx.stroke();

    // 金色音符徽标：一眼看出这行控的是声音，不是金币或关卡。
    const mx = rowX + 32;
    const my = rowY + rowH / 2;
    ctx.save();
    ctx.fillStyle = "rgba(255,255,255,0.2)";
    ctx.beginPath(); ctx.arc(mx, my, 18, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = "#ffe6a3";
    ctx.beginPath(); ctx.arc(mx - 3, my + 5, 4.2, 0, Math.PI * 2); ctx.fill();
    ctx.fillRect(mx + 0.4, my - 7, 2.2, 12);
    ctx.beginPath();
    ctx.moveTo(mx + 2.6, my - 7); ctx.lineTo(mx + 8, my - 4.5); ctx.lineTo(mx + 2.6, my - 2);
    ctx.closePath(); ctx.fill();
    ctx.restore();

    const on = this.save.bgmEnabled !== false;
    this.text("背景音乐", rowX + 58, rowY + 26, 15, "#ffffff", "left");
    this.text(on ? "已开启 · 出海时循环播放" : "已关闭 · 点右侧开启", rowX + 58, rowY + 49, 10, "#d9ecf8", "left");
    const sx = rowX + rowW - 66;
    const sy = rowY + 20;
    const sw = 50;
    const sh = 30;
    ctx.fillStyle = on ? "#5bcf8b" : "rgba(255,255,255,0.32)";
    roundRect(ctx, sx, sy, sw, sh, sh / 2);
    ctx.fill();
    ctx.strokeStyle = "rgba(255,255,255,0.78)";
    ctx.lineWidth = 1.2;
    roundRect(ctx, sx, sy, sw, sh, sh / 2);
    ctx.stroke();
    ctx.fillStyle = "#ffffff";
    ctx.beginPath(); ctx.arc(on ? sx + sw - 15 : sx + 15, sy + sh / 2, 11, 0, Math.PI * 2); ctx.fill();
    this.hit("bgm-toggle", rowX, rowY, rowW, rowH);
    this.drawGoldButton("settings-close", "完成", x + 40, y + 156, w - 80, 42, true);
  }

  /** 退出确认：紧凑卡片 + 本局进度摘要 + 主次分明的两个按钮。 */
  drawExitPopup() {
    const ctx = this.ctx;
    const w = Math.min(W - 52, 316);
    const h = 320;
    const x = (W - w) / 2;
    const y = (this.H - h) / 2;
    ctx.save();
    ctx.shadowColor = "rgba(3, 18, 40, 0.45)";
    ctx.shadowBlur = 24;
    ctx.shadowOffsetY = 8;
    ctx.fillStyle = this.popupBlueFill(y, h);
    roundRect(ctx, x, y, w, h, 26);
    ctx.fill();
    ctx.restore();
    ctx.strokeStyle = "rgba(255,255,255,0.75)";
    ctx.lineWidth = 2;
    roundRect(ctx, x + 2, y + 2, w - 4, h - 4, 24);
    ctx.stroke();

    // 顶部徽标：一枚鱼钩图案，呼应"退出这局"。
    const badgeY = y + 46;
    ctx.save();
    ctx.fillStyle = "rgba(255,255,255,0.18)";
    ctx.beginPath();
    ctx.arc(W / 2, badgeY, 23, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = "#ffe1a0";
    ctx.lineWidth = 2.4;
    ctx.lineCap = "round";
    ctx.beginPath();
    ctx.moveTo(W / 2, badgeY - 15);
    ctx.lineTo(W / 2, badgeY + 6);
    ctx.arc(W / 2 - 5, badgeY + 6, 5, 0, Math.PI, true);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(W / 2, badgeY - 15);
    ctx.lineTo(W / 2 + 5, badgeY - 9);
    ctx.stroke();
    ctx.restore();

    this.text("要离开这片海吗？", W / 2, y + 92, 19, "#fff6d2", "center", w - 30);
    this.text("已钓到的鱼和金币都会保留", W / 2, y + 118, 12, "#d9f0ff", "center", w - 30);

    // 本局进度摘要，填掉原来空旷的中部。
    const sx = x + 22;
    const sy = y + 140;
    const sw = w - 44;
    ctx.fillStyle = "rgba(255,255,255,0.2)";
    roundRect(ctx, sx, sy, sw, 60, 14);
    ctx.fill();
    ctx.strokeStyle = "rgba(255,255,255,0.55)";
    ctx.lineWidth = 1;
    roundRect(ctx, sx, sy, sw, 60, 14);
    ctx.stroke();
    const goal = this.levelDef?.goal || 0;
    const midX = sx + sw / 2;
    this.text("本关进度", midX / 2 + sx / 2, sy + 20, 11, "#eaf6ff", "center", sw / 2 - 16);
    this.text(`${this.runCaught}/${goal} 条`, midX / 2 + sx / 2, sy + 41, 15, "#ffffff", "center", sw / 2 - 16);
    ctx.strokeStyle = "rgba(255,255,255,0.15)";
    ctx.beginPath();
    ctx.moveTo(midX, sy + 12);
    ctx.lineTo(midX, sy + 48);
    ctx.stroke();
    this.text("本局金币", midX + sw / 4, sy + 20, 11, "#eaf6ff", "center", sw / 2 - 16);
    this.text(`+${this.runCoins}`, midX + sw / 4, sy + 41, 15, "#ffe08a", "center", sw / 2 - 16);

    // 主按钮：继续钓鱼（金色高亮）；次按钮：确认退出（低调描边）。
    this.drawGoldButton("exit-no", "继续钓鱼", x + 34, y + 220, w - 68, 42, true);
    ctx.save();
    ctx.fillStyle = "rgba(255,255,255,0.16)";
    roundRect(ctx, x + 34, y + 270, w - 68, 34, 17);
    ctx.fill();
    ctx.strokeStyle = "rgba(255,255,255,0.62)";
    ctx.lineWidth = 1.2;
    roundRect(ctx, x + 34, y + 270, w - 68, 34, 17);
    ctx.stroke();
    ctx.restore();
    this.text("确认退出", W / 2, y + 288, 13, "#d9ecf8", "center", w - 80);
    this.hit("exit-yes", x + 34, y + 270, w - 68, 34);
  }

  /** 通关专属特效： Gold/海区色光晕、扩散环、上浮星屑，强调「升级了」。 */
  drawLevelUpFx(popup, x, y, w, h) {
    const ctx = this.ctx;
    const age = popup.age || 0;
    const cx = x + w / 2;
    const cy = y + h / 2;
    const tint = popup.levelUp?.tint || "#ffd77a";
    const hex = tint.replace("#", "");
    const rgb = [0, 2, 4].map((i) => parseInt(hex.slice(i, i + 2), 16));
    if (rgb.some(Number.isNaN)) rgb.splice(0, 3, 255, 215, 122);
    const rgba = (a) => `rgba(${rgb[0]},${rgb[1]},${rgb[2]},${a})`;
    const fade = Math.max(0, 1 - age / 4.5);
    ctx.save();
    ctx.globalCompositeOperation = "screen";
    const grow = Math.min(1, age / 0.55);
    const glow = ctx.createRadialGradient(cx, cy, 4, cx, cy, w * (0.34 + grow * 0.3));
    glow.addColorStop(0, rgba(0.26 * fade));
    glow.addColorStop(0.55, rgba(0.1 * fade));
    glow.addColorStop(1, rgba(0));
    ctx.fillStyle = glow;
    ctx.fillRect(x - 24, y - 24, w + 48, h + 48);
    for (let i = 0; i < 2; i += 1) {
      const p = (age * 0.5 + i * 0.5) % 1;
      ctx.globalAlpha = (1 - p) * 0.5 * fade;
      ctx.strokeStyle = rgba(0.9);
      ctx.lineWidth = 2.6 * (1 - p) + 0.6;
      ctx.beginPath();
      ctx.ellipse(cx, cy, w * (0.31 + p * 0.26), h * (0.28 + p * 0.2), 0, 0, Math.PI * 2);
      ctx.stroke();
    }
    for (let i = 0; i < 18; i += 1) {
      const seed = i * 1.73;
      const p = (age * 0.28 + i / 18) % 1;
      const spread = w * (0.18 + 0.2 * Math.abs(Math.sin(seed)));
      const px = cx + Math.cos(seed + age * 0.3) * spread;
      const py = cy + h * (0.42 - p * 0.92) + Math.sin(seed * 2.1) * 10;
      const pr = 1.4 + (i % 4) * 0.65;
      ctx.globalAlpha = (1 - p) * 0.82 * fade;
      ctx.fillStyle = i % 3 === 0 ? "rgba(255,252,232,0.95)" : rgba(0.95);
      ctx.beginPath();
      ctx.arc(px, py, pr, 0, Math.PI * 2);
      ctx.fill();
    }
    // 四角星屑：比圆点更像「升级」而不是普通水泡。
    for (let i = 0; i < 5; i += 1) {
      const a = i * 1.26 + Math.PI * 0.25 + age * 0.22;
      const sx = cx + Math.cos(a) * w * 0.42;
      const sy = cy + Math.sin(a) * h * 0.36;
      const sr = 3 + (i % 2) * 2 + Math.sin(age * 3 + i) * 1.2;
      ctx.globalAlpha = (0.35 + 0.45 * Math.abs(Math.sin(age * 2.2 + i))) * fade;
      ctx.fillStyle = i % 2 ? "rgba(255,250,225,0.95)" : rgba(0.9);
      ctx.beginPath();
      ctx.moveTo(sx, sy - sr);
      ctx.lineTo(sx + sr * 0.32, sy);
      ctx.lineTo(sx, sy + sr);
      ctx.lineTo(sx - sr * 0.32, sy);
      ctx.closePath();
      ctx.fill();
      ctx.beginPath();
      ctx.moveTo(sx - sr, sy);
      ctx.lineTo(sx, sy - sr * 0.32);
      ctx.lineTo(sx + sr, sy);
      ctx.lineTo(sx, sy + sr * 0.32);
      ctx.closePath();
      ctx.fill();
    }
    ctx.restore();
  }

  drawClear(popup, x, y, w, h) {
    const ctx = this.ctx;
    if (popup.levelUp) this.drawLevelUpFx(popup, x, y, w, h);
    // 标题放回内框上方的留白带，与「钓到了！」同一条水平线；不再压在内框顶边上。
    this.text("关卡通关！", x + w / 2, y + h * 0.085, 24, "#fff6d2", "center");
    // 生物图放大到接近内框宽度；竖长生物用 maxH 兜底，避免盖住下面的鱼名。
    this.drawPopupFish(popup.fish, x, y + h * 0.005, w, h * 0.75, 1.6, h * 0.22);
    this.text(popup.fish.name, x + w / 2, y + h * 0.42, 16, "#fffaf0", "center");
    if (popup.first) this.text("新鱼种！已收入图鉴", x + w / 2, y + h * 0.465, 12, "#d7fff0", "center");
    this.text(`本关获得 ${this.runCoins} 金币`, x + w / 2, y + h * 0.515, 16, "#ffe08a", "center");
    this.ctx.save();
    this.ctx.globalAlpha = 0.65 + 0.35 * Math.min(1, (popup.age || 0) * 1.8);
    this.text("★".repeat(popup.stars) + "☆".repeat(3 - popup.stars), x + w / 2, y + h * 0.57, 18, "#ffe08a", "center");
    this.ctx.restore();
    const lu = popup.levelUp;
    const hasNext = this.levelDef.id < LEVEL_COUNT;
    let levelText = hasNext ? "解锁下一关" : "全部关卡都通关了";
    if (lu?.to) {
      levelText = `第 ${lu.from} 关 → 第 ${lu.to} 关`;
      levelText += lu.newSea ? ` · 解锁${lu.newSea}` : " · 稀有生物概率提升";
    } else if (lu && !lu.to) {
      levelText = "全部关卡都通关了";
    }
    const pillW = Math.min(w - 34, levelText.length * 14 + 22);
    const pillX = x + (w - pillW) / 2;
    const pillY = y + h * 0.62;
    ctx.fillStyle = "rgba(255,255,255,0.26)";
    roundRect(ctx, pillX, pillY, pillW, 24, 12);
    ctx.fill();
    this.text(levelText, x + w / 2, pillY + 16, 12.5, "#fff6d2", "center", pillW - 12);
    // 通关也保留分享入口：主按钮分享，次按钮继续闯关/返回。
    const sw = Math.min(w - 44, 220);
    const sx = x + (w - sw) / 2;
    const sy = y + h * 0.68;
    const g = ctx.createLinearGradient(sx, 0, sx + sw, 0);
    g.addColorStop(0, "#f5b942");
    g.addColorStop(0.5, "#ffd983");
    g.addColorStop(1, "#f5b942");
    ctx.fillStyle = g;
    roundRect(ctx, sx, sy, sw, 40, 20);
    ctx.fill();
    ctx.strokeStyle = "#fff2cf";
    ctx.lineWidth = 1.5;
    roundRect(ctx, sx, sy, sw, 40, 20);
    ctx.stroke();
    this.text("分享战绩 · 邀请好友", x + w / 2, sy + 20, 14.5, "#6b3a05", "center", sw - 12);
    this.hit("share", sx, sy, sw, 40);
    if (hasNext) {
      const gap = 10;
      const bw = (w - 44 - gap) / 2;
      this.drawTextButton("next", "下一关", x + 22, sy + 48, bw, 36);
      this.drawTextButton("home", "返回首页", x + 22 + bw + gap, sy + 48, bw, 36);
    } else {
      this.drawTextButton("home", "返回首页", x + 22, sy + 48, w - 44, 36);
    }
  }

  drawPopupFish(fish, x, y, w, h, scale, maxH = Infinity) {
    const art = this.images[fish.colorKey];
    if (!art) return;
    let fw = w * 0.38 * scale;
    let fh = fw * (art.height / art.width);
    // 竖长生物（乌贼 624×934 等）按宽度铺开会顶到鱼名/金币文字，
    // 限制最大高度后等比缩放，保证图始终待在顶部图区。
    if (fh > maxH) {
      const k = maxH / fh;
      fh = maxH;
      fw *= k;
    }
    this.ctx.drawImage(art, x + (w - fw) / 2, y + h * 0.22, fw, fh);
  }

  drawPopupActions(x, y, w, h, primaryId, primary, secondaryId, secondary) {
    const bw = Math.min(190, w * 0.62);
    const bx = x + (w - bw) / 2;
    this.drawTextButton(primaryId, primary, bx, y + h * 0.7, bw, 40);
    this.drawTextButton(secondaryId, secondary, bx, y + h * 0.7 + 48, bw, 36);
  }

  drawToast() {
    const ctx = this.ctx;
    const { message: text, kind } = this.toast;
    const warn = kind === "warn";
    const success = kind === "success";
    const width = Math.min(W - 130, Math.max(178, text.length * 13 + 44));
    // 左对齐放在信息区下方，避开右侧的水面/水下切换与中央的咬钩提示。
    const x = 14;
    const y = this.safeTop() + 150;
    // 出现瞬间轻微弹出，失败时略带抖动，强化「跑鱼」的反馈。
    const pop = clamp((this.toast.maxLife - this.toast.life) / 0.18, 0, 1);
    const jitter = warn && this.toast.life > this.toast.maxLife - 0.4 ? Math.sin(this.time * 46) * 2 : 0;
    ctx.save();
    ctx.translate(jitter, (1 - pop) * -8);
    ctx.globalAlpha = clamp(this.toast.life / 0.35, 0, 1);
    ctx.shadowColor = warn ? "rgba(190, 40, 30, 0.6)" : success ? "rgba(40, 150, 80, 0.5)" : "rgba(4, 24, 44, 0.5)";
    ctx.shadowBlur = warn ? 16 : 8;
    ctx.fillStyle = warn ? "rgba(126, 28, 28, 0.95)" : success ? "rgba(22, 84, 58, 0.94)" : "rgba(8, 28, 48, 0.9)";
    roundRect(ctx, x, y, width, 36, 18);
    ctx.fill();
    ctx.shadowBlur = 0;
    // 左侧徽标：失败红色感叹号、成功绿色对勾、普通信息圆点。
    const badgeX = x + 20;
    const badgeY = y + 18;
    ctx.beginPath();
    ctx.arc(badgeX, badgeY, 11, 0, Math.PI * 2);
    ctx.fillStyle = warn ? "#ffd0c4" : success ? "#c9f3d8" : "rgba(255,255,255,0.2)";
    ctx.fill();
    ctx.strokeStyle = warn ? "#7e1c1c" : success ? "#16603c" : "#fffaf0";
    ctx.lineWidth = 2.2;
    ctx.lineCap = "round";
    ctx.beginPath();
    if (warn) {
      ctx.moveTo(badgeX, badgeY - 5);
      ctx.lineTo(badgeX, badgeY + 2);
      ctx.moveTo(badgeX, badgeY + 5.5);
      ctx.lineTo(badgeX, badgeY + 6);
    } else if (success) {
      ctx.moveTo(badgeX - 5, badgeY);
      ctx.lineTo(badgeX - 1, badgeY + 4);
      ctx.lineTo(badgeX + 6, badgeY - 4);
    } else {
      ctx.arc(badgeX, badgeY, 3, 0, Math.PI * 2);
    }
    ctx.stroke();
    this.text(text, x + 39 + (width - 39) / 2, y + 18, 13, "#fffaf0", "center", width - 48);
    ctx.restore();
  }

  drawBubbles() {
    const ctx = this.ctx;
    ctx.save();
    for (const bubble of this.bubbles) {
      ctx.strokeStyle = "rgba(255,255,255,0.45)";
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.arc(bubble.x, bubble.y, bubble.r, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.restore();
  }

  fitContain(image, boxW, boxH) {
    const scale = Math.min(boxW / image.width, boxH / image.height);
    const w = image.width * scale;
    const h = image.height * scale;
    return { x: (boxW - w) / 2, y: (boxH - h) / 2, w, h, scale };
  }

  artPoint(fit, x, y) {
    return { x: fit.x + x * fit.scale, y: fit.y + y * fit.scale };
  }

  artBox(fit, x, y, w, h) {
    return {
      x: fit.x + x * fit.scale,
      y: fit.y + y * fit.scale,
      w: w * fit.scale,
      h: h * fit.scale,
    };
  }

  paintArt(fit, x, y, w, h, color, radius) {
    const box = this.artBox(fit, x, y, w, h);
    this.ctx.fillStyle = color;
    roundRect(this.ctx, box.x, box.y, box.w, box.h, radius * fit.scale);
    this.ctx.fill();
  }

  hitArt(fit, id, x, y, w, h) {
    const box = this.artBox(fit, x, y, w, h);
    this.hit(id, box.x, box.y, box.w, box.h);
  }

  drawArtArrow(id, fit, cx, cy, size, dir, enabled) {
    const center = this.artPoint(fit, cx, cy);
    const radius = (size / 2) * fit.scale;
    const ctx = this.ctx;
    ctx.save();
    ctx.globalAlpha = enabled ? 1 : 0.4;
    ctx.shadowColor = "rgba(18, 70, 110, 0.28)";
    ctx.shadowBlur = 8;
    ctx.shadowOffsetY = 2;
    ctx.fillStyle = "rgba(255, 252, 246, 0.94)";
    ctx.beginPath();
    ctx.arc(center.x, center.y, radius, 0, Math.PI * 2);
    ctx.fill();
    ctx.shadowColor = "transparent";
    ctx.strokeStyle = "rgba(226, 176, 72, 0.95)";
    ctx.lineWidth = 1.4;
    ctx.stroke();
    ctx.strokeStyle = "#1d6ea6";
    ctx.lineWidth = Math.max(1.6, 2.2 * fit.scale);
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    const s = radius * 0.42;
    ctx.beginPath();
    if (dir === "left") {
      ctx.moveTo(center.x + s * 0.35, center.y - s);
      ctx.lineTo(center.x - s * 0.55, center.y);
      ctx.lineTo(center.x + s * 0.35, center.y + s);
    } else {
      ctx.moveTo(center.x - s * 0.35, center.y - s);
      ctx.lineTo(center.x + s * 0.55, center.y);
      ctx.lineTo(center.x - s * 0.35, center.y + s);
    }
    ctx.stroke();
    ctx.restore();
    this.hit(id, center.x - radius - 4, center.y - radius - 6, radius * 2 + 8, radius * 2 + 12);
  }

  drawArtText(value, x, y, size, fill, stroke, maxWidth) {
    const ctx = this.ctx;
    ctx.save();
    ctx.font = `700 ${size}px "PingFang SC", "Microsoft YaHei", sans-serif`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    if (maxWidth && ctx.measureText(value).width > maxWidth) {
      const next = Math.max(8, size * (maxWidth / ctx.measureText(value).width));
      ctx.font = `700 ${next}px "PingFang SC", "Microsoft YaHei", sans-serif`;
    }
    if (stroke) {
      ctx.lineJoin = "round";
      ctx.lineWidth = Math.max(2, size * 0.16);
      ctx.strokeStyle = stroke;
      ctx.strokeText(value, x, y);
    }
    ctx.fillStyle = fill;
    ctx.fillText(value, x, y);
    ctx.restore();
  }

  /** 设计稿里奶油色带淡蓝投影的文案，用于关卡名与副标题。 */
  drawCreamText(value, x, y, size, maxWidth) {
    const ctx = this.ctx;
    ctx.save();
    ctx.font = `600 ${size}px "PingFang SC", "Microsoft YaHei", sans-serif`;
    ctx.textAlign = "left";
    ctx.textBaseline = "middle";
    if (maxWidth && ctx.measureText(value).width > maxWidth) {
      const next = Math.max(9, size * (maxWidth / ctx.measureText(value).width));
      ctx.font = `600 ${next}px "PingFang SC", "Microsoft YaHei", sans-serif`;
    }
    ctx.fillStyle = "rgba(92,58,30,0.42)";
    ctx.fillText(value, x + 0.7, y + 0.9);
    ctx.fillStyle = "#ffe6a0";
    ctx.fillText(value, x, y);
    ctx.restore();
  }

  /** 与原稿一致的左对齐艺术字：文案从 Logo 右侧开始，不压住图标。 */
  drawArtTextLeft(value, x, y, size, fill, stroke, maxWidth) {
    const ctx = this.ctx;
    ctx.save();
    ctx.font = `700 ${size}px "PingFang SC", "Microsoft YaHei", sans-serif`;
    ctx.textAlign = "left";
    ctx.textBaseline = "middle";
    if (maxWidth && ctx.measureText(value).width > maxWidth) {
      const next = Math.max(8, size * (maxWidth / ctx.measureText(value).width));
      ctx.font = `700 ${next}px "PingFang SC", "Microsoft YaHei", sans-serif`;
    }
    if (stroke) {
      ctx.lineJoin = "round";
      ctx.lineWidth = Math.max(2, size * 0.16);
      ctx.strokeStyle = stroke;
      ctx.strokeText(value, x, y);
    }
    ctx.fillStyle = fill;
    ctx.fillText(value, x, y);
    ctx.restore();
  }

  drawCover(image, x, y, w, h) {
    if (!image?.width) return;
    const scale = Math.max(w / image.width, h / image.height);
    const dw = image.width * scale;
    const dh = image.height * scale;
    this.ctx.drawImage(image, x + (w - dw) / 2, y + (h - dh) / 2, dw, dh);
  }

  drawTextButton(id, label, x, y, w, h) {
    const ctx = this.ctx;
    ctx.fillStyle = "rgba(16, 108, 168, 0.92)";
    roundRect(ctx, x, y, w, h, h / 2);
    ctx.fill();
    ctx.strokeStyle = "#f0d48a";
    ctx.lineWidth = 1.5;
    ctx.stroke();
    // text() 用 textBaseline="middle"，这里直接取按钮中线即可正中；
    // 之前额外 +5 会让文字在胶囊里明显偏下。
    this.text(label, x + w / 2, y + h / 2, 15, "#fffaf0", "center", w - 12);
    this.hit(id, x, y, w, h);
  }

  text(value, x, y, size, color, align, maxWidth) {
    const ctx = this.ctx;
    ctx.fillStyle = color;
    ctx.font = `600 ${size}px "PingFang SC", "Microsoft YaHei", sans-serif`;
    ctx.textAlign = align;
    ctx.textBaseline = "middle";
    if (maxWidth && ctx.measureText(value).width > maxWidth) {
      const next = Math.max(10, size * (maxWidth / ctx.measureText(value).width));
      ctx.font = `600 ${next}px "PingFang SC", "Microsoft YaHei", sans-serif`;
    }
    ctx.fillText(value, x, y);
  }

  measure(value, size) {
    const ctx = this.ctx;
    ctx.save();
    ctx.font = `600 ${size}px "PingFang SC", "Microsoft YaHei", sans-serif`;
    const w = ctx.measureText(value).width;
    ctx.restore();
    return w;
  }

  hit(id, x, y, w, h) {
    this.hits.push({ id, x, y, w, h });
  }

  pick(x, y) {
    for (let i = this.hits.length - 1; i >= 0; i -= 1) {
      const box = this.hits[i];
      if (x >= box.x && x <= box.x + box.w && y >= box.y && y <= box.y + box.h) return box.id;
    }
    return null;
  }
}

function emptySave() {
  return { coins: 0, selected: 1, caught: {}, cleared: {}, seenLookHint: false, bgmEnabled: true };
}

/** 水族馆里同一种鱼钓到几条就放几条，每条用独立 key 参与游动计算。 */
function caughtInstances(save, unlocked) {
  const list = [];
  unlocked.forEach((def) => {
    const count = Math.max(0, Math.min(40, Number(save.caught?.[def.id]) || 0));
    for (let i = 0; i < count; i += 1) list.push({ ...def, aquaId: `${def.id}-${i}` });
  });
  return list;
}

/** 水族馆绘制顺序：小鱼在后，神话浮在最前（与图鉴同一套稀有度）。 */
function caughtSorted(list) {
  return [...list].sort((a, b) => (TIER_RANK[a.tier] ?? 0) - (TIER_RANK[b.tier] ?? 0));
}

/**
 * 金币数量显示：万位以内用千分位，1 万起简写成「X.X万」、1 亿起「X.X亿」，
 * 避免大额数字把金币卡撑破边框（开发账号 10 万金币实测会溢出）。
 */
function formatNum(value) {
  const n = Math.max(0, Math.floor(Number(value) || 0));
  if (n < 10000) return n.toString().replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  const short = (unit) => (Math.round((n / unit) * 10) / 10).toFixed(1).replace(/\.0$/, "");
  return n < 100000000 ? `${short(10000)}万` : `${short(100000000)}亿`;
}

/**
 * 商店兑换摘要：只说明"花多少金币、换到什么"，不执行购买。
 * 点击商品先走统一蓝卡二次确认；已拥有的皮肤/边框属于切换，不需要确认。
 */
function shopOffer(id, save) {
  if (!id) return null;
  if (id.startsWith("gear-")) {
    const key = id.slice(5);
    const def = GEAR_DEFS.find((d) => d.id === key);
    const lv = Number(save.gear?.[key]) || 0;
    const cost = gearCost(key, lv);
    if (!def || cost == null) return null;
    return { title: `${def.name} 升到 Lv.${lv + 1}`, detail: def.effect(lv + 1), cost, kind: "gear" };
  }
  if (id.startsWith("item-")) {
    const def = ITEM_DEFS.find((d) => d.id === id.slice(5));
    if (!def) return null;
    return { title: `买入 ${def.name}`, detail: def.desc, cost: def.cost, kind: "item" };
  }
  if (id.startsWith("skin-")) {
    const [setId, skinId] = id.slice(5).split(":");
    const set = SKIN_SETS[setId];
    const skin = set?.skins.find((s) => s.id === skinId);
    if (!skin) return null;
    if (save.skins?.owned?.[setId]?.includes(skinId)) return null;
    return { title: `解锁「${skin.name}」${set.name}`, detail: "纯外观，不影响任何数值", cost: skin.cost, kind: "skin" };
  }
  if (id.startsWith("frame-")) {
    const def = DEX_FRAMES.find((d) => d.id === id.slice(6));
    if (!def || save.dexOwned?.includes(def.id)) return null;
    return { title: `解锁「${def.name}」图鉴边框`, detail: "永久拥有，可随时切换", cost: def.cost, kind: "frame" };
  }
  if (id.startsWith("decor-")) {
    const def = DECOR_DEFS.find((d) => d.id === id.slice(6));
    if (!def || save.tank?.decor?.includes(def.id)) return null;
    return { title: `放入「${def.name}」`, detail: "鱼缸摆件，可长期展示", cost: def.cost, kind: "decor" };
  }
  if (id.startsWith("tankbg-")) {
    const def = TANK_BGS.find((d) => d.id === id.slice(7));
    if (!def || save.tank?.bgs?.includes(def.id) || save.tank?.bg === def.id) return null;
    return { title: `解锁「${def.name}」背景`, detail: "鱼缸背景，可随时切换", cost: def.cost, kind: "tankbg" };
  }
  return null;
}

function nowMs() {
  return globalThis.performance?.now?.() ?? Date.now();
}
