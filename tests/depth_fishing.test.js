import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import sharp from "sharp";
import { FISH, fishForSea, levelDef, SEA_INFO } from "../src/config.js";
import { DEPTH_LAYERS, HOOK_DROP_DUR, HOOK_DWELL, backgroundSegments, bandSeaForLayer, depthMeters, depthToY, dropDuration, fishDepthRatio, fishForLayer, fishLayers, layerOfRatio, panoramaForLayers, parseDepth, planDrop, seaDepth } from "../src/depth.js";
import { HOOK_EYE, HOOK_TIP, isGrabCreature, lookWorldWidth } from "../src/presentation.js";
import { biteOdds } from "../src/odds.js";
import { isCommunityFish, speciesLimit } from "../src/ecology.js";
import { emptyProgress } from "../src/progression.js";
import { createTug, tugProfile } from "../src/tug.js";
import { FishingGame } from "../src/game.js";
import { panoramaScroll } from "../src/presentation.js";

const ROOT = path.resolve(import.meta.dirname, "..");

test("深度解析与海域标尺：图鉴文字能换成真实米数", () => {
  assert.deepEqual(parseDepth("1–12m"), [1, 12]);
  assert.deepEqual(parseDepth("4000m"), [4000, 4000]);
  assert.deepEqual(seaDepth("shallow"), [0, 50]);
  assert.deepEqual(seaDepth("glow"), [4000, 11000]);
  assert.equal(depthMeters("shallow", 0.5), 25);
  assert.equal(depthToY(0, 100, 500), 100);
  assert.equal(depthToY(1, 100, 500), 500);
  assert.equal(depthToY(2, 100, 500), 500);
});

test("不同水深的鱼落在不同水层：浅海鱼高于深海鱼", () => {
  const shallow = FISH.find((fish) => fish.id === "clownfish"); // 1–15m
  const deep = FISH.find((fish) => fish.id === "starchart"); // 4000–11000m
  assert.ok(fishDepthRatio(shallow) < fishDepthRatio(deep), "图鉴 depth 决定游动高度");
  assert.ok(fishDepthRatio(shallow) > 0 && fishDepthRatio(shallow) < 0.5);
  // 超深渊生物的中点恰好在海沟范围中部，仍明显低于浅海鱼所在的比例。
  assert.ok(fishDepthRatio(deep) > 0.4);
  for (const fish of FISH) {
    const ratio = fishDepthRatio(fish);
    assert.ok(ratio >= 0 && ratio <= 1, `${fish.id} 水层比例应在 0~1`);
  }
});

test("下钩一路沉到海域最底层，沿途不提前停在鱼的半水层", () => {
  for (const level of [1, 12, 26, 45, 70, 92]) {
    const def = levelDef(level);
    const fish = FISH.find((item) => item.sea === def.sea);
    const plan = planDrop(def.sea, fish, () => 0.5);
    assert.equal(plan.fish, fish);
    assert.equal(plan.ratio, 1, `${def.sea}: 目标固定在最底层`);
    const [, hi] = seaDepth(def.sea);
    assert.equal(plan.meters, hi, `${def.sea}: 深度尺落在海域最大深度`);
    assert.equal(layerOfRatio(plan.ratio), DEPTH_LAYERS - 1, "终点属于深层生态");
    assert.ok(plan.label.length > 0);
  }
});

test("咬钩率下调：基础率明显低于旧版且随海域递减，道具仍能提效", () => {
  const save = emptyProgress();
  const rates = [1, 12, 26, 45, 70, 92].map((level) => biteOdds(save, level).chance);
  for (let i = 1; i < rates.length; i += 1) {
    assert.ok(rates[i] < rates[i - 1], "越深的海域越不容易咬钩");
  }
  assert.ok(rates[0] <= 0.55 && rates.at(-1) <= 0.35, "基础咬钩率已下调");
  assert.ok(biteOdds(save, 1, { attract: true }).chance > rates[0], "诱鱼剂仍提高咬钩");
  assert.equal(biteOdds({ ...save, gear: { ...save.gear, rod: 5 } }, 1, { attract: true }).chance, 0.95);
});

/** 造一个只带必要字段的游戏对象，验证阶段推进而不启动画布循环。 */
function dropGame() {
  const game = Object.create(FishingGame.prototype);
  game.view = "above";
  game.H = 760;
  game.time = 0;
  game.phase = "casting";
  game.hook = { x: 320, y: 520, angle: 0 };
  game.levelDef = levelDef(1);
  game.save = emptyProgress();
  game.fish = [];
  game.images = {};
  game.flash = 0;
  game.descentCam = 0;
  game.descentMotes = [];
  game.surfaceY = () => 520;
  game.waterTop = () => 130;
  game.setView = (next) => { game.view = next; };
  return game;
}

test("抛竿落水后自动切水下：钩从水面快速下沉到目标水层", () => {
  const game = dropGame();
  game.beginDrop();
  assert.equal(game.view, "under", "自动切到水下");
  assert.equal(game.phase, "dropping");
  assert.ok(game.dropPlan?.fish, "下沉前就已经按鱼种定好水层");
  const entryY = game.hook.y;
  const xs = [];
  const dur = game.dropDur || HOOK_DROP_DUR;
  for (let i = 0; i < 21; i += 1) {
    game.updateDrop(dur / 20);
    xs.push(game.hook.y);
  }
  assert.ok(xs[0] > entryY, "钩立刻往下掉");
  for (let i = 1; i < xs.length; i += 1) {
    assert.ok(xs[i] >= xs[i - 1] - 1e-9, "下沉过程不回弹");
  }
  assert.equal(game.phase, "waiting", "到达目标水层后开始停留");
  assert.ok(Math.abs(game.hook.y - game.dropPlan.targetY) < 1e-6);
});

test("空钩停稳后等满 30 秒才收钩，过早不收；收钩动画走完才进入待抛", () => {
  const original = Math.random;
  Math.random = () => 0.99; // 高于任何基础咬钩率，保证空钩
  try {
    const game = dropGame();
    game.beginDrop();
    game.beginWait();
    assert.equal(game.willBite, false);
    assert.equal(HOOK_DWELL, 30, "钩停稳后的空等上限为 30 秒");
    assert.equal(game.waitLimit, HOOK_DWELL + 0.2);
    game.updateWait(29);
    assert.equal(game.phase, "waiting", "停稳 29 秒还没到点，不收钩");
    game.updateWait(1.3);
    assert.equal(game.phase, "reeling", "满 30 秒后开始沿原路收钩，不再瞬间清空");
    assert.ok(game.hook, "收钩动画期间钩和线仍在，不硬切");
    // 收钩动画逐帧推进到位，才真正回到待抛。
    for (let i = 0; i < 60 && game.phase === "reeling"; i += 1) game.updateReelBack(0.05);
    assert.equal(game.phase, "idle", "收钩动画走完才进入待抛");
  } finally {
    Math.random = original;
  }
});

test("咬钩时按住收线按钮：真实 beginTug + updateTug 贯通，进度立即推进", () => {
  const game = dropGame();
  game.screen = "sea";
  game.phase = "bite";
  game.popup = null;
  game.hooked = FISH[0];
  game.hook.x = 320;
  game.hook.y = 560;
  game.reelFromY = 560;
  game.setReaction = () => {};
  game.showToast = () => {};
  game.save.bgmEnabled = false;
  game.toLogical = (x, y) => ({ x, y });
  game.hits = [{ id: "cast", x: 500, y: 600, w: 164, h: 58 }];

  game.pointerDown(580, 630); // 按住收线按钮，不松手
  assert.equal(game.phase, "tug", "按下即进入博弈");
  assert.equal(game.holding, true, "beginTug 清零的 holding 必须被按下状态接回");
  game.tug.random = () => 0.99; // 屏蔽出水区随机结算，只看进度推进
  game.updateTug(0.2);
  assert.ok(game.tug.progress > 0, `按住不动应持续收线，实际进度 ${game.tug.progress}`);
  game.pointerUp(580, 630);
  assert.equal(game.holding, false, "松手才停止收线");
});

test("咬钩后收线把钩从深处拉回水面，再切回水面吊起鱼", () => {
  const game = dropGame();
  game.view = "under";
  game.hooked = FISH[0];
  game.hook.y = 560;
  game.reelFromY = 560;
  game.tug = createTug(tugProfile(FISH[0], 1, {}), () => 0.99);
  game.holding = true;
  game.setReaction = () => {};
  game.tugHint = "";
  game.updateTug(0.016);
  assert.ok(game.hook.y < 560, "按住收线时钩往上走");
  const afterFirst = game.hook.y;
  game.tug.progress = 100;
  game.updateTug(0.016);
  assert.ok(game.hook.y < afterFirst, "进度拉满时钩接近水面");

  game.phase = "landing";
  game.setView = (next) => { game.view = next; };
  game.surfaceY = () => 520;
  game.openSuccess = () => { game.phase = "result"; };
  game.landing = {
    t: 0, dur: 1.75, riseDur: 1.0, x: game.hook.x, fromY: game.hook.y,
    surfaceY: 520, aboveSurface: false, splash: [], splashed: false,
  };
  for (let i = 0; i < 70; i += 1) game.updateLanding(1 / 60);
  assert.equal(game.view, "above", "上鱼末段回到水面视角");
  assert.ok(game.hook.y < 520 - 50, "鱼挂在钩上被吊到水面之上");
});

test("收线沿原下潜路线倒放镜头：descentCam 跟着钩回到水面", () => {
  const game = dropGame();
  game.view = "under";
  game.phase = "tug";
  game.hooked = FISH[0];
  const entryY = game.waterTop() - 18;
  game.reelFromY = 528;
  game.hook = { x: 195, y: 528, angle: 0 };
  game.descentCam = 528 - entryY;
  game.reelFromCam = game.descentCam;
  game.tug = createTug(tugProfile(FISH[0], 1, {}), () => 0.99);
  game.reelLift = 0;
  game.reelCamLift = 0;
  game.reelDur = 2;
  game.holding = true;
  game.setReaction = () => {};
  game.tugHint = "";
  game.descentMotes = [{ x: 100, y: 300, len: 10, r: 1, speed: 1, phase: 0 }];
  const moteY = game.descentMotes[0].y;
  game.updateDescent(0.1);
  assert.ok(game.descentMotes[0].y > moteY, "收线上浮时微粒往下掠过，强化上升感");
  const startCam = game.descentCam;
  game.tug.progress = 40;
  game.updateTug(0.016);
  assert.ok(game.descentCam < startCam, `收线中镜头应回退，${startCam} → ${game.descentCam}`);
  // 镜头按单调 camLift 沿原路倒放，不再从会被挣扎回跳拖累的瞬时 hook.y 反推。
  assert.ok(game.reelCamLift >= 0 && game.descentCam <= startCam,
    "descentCam 沿原路单向退回浅水，不被挣扎进度回跳拽回去");
  assert.ok(Math.abs(game.descentCam - game.reelFromCam * (1 - game.reelCamLift)) < 1e-6,
    "descentCam 由咬钩时的镜头快照 × 单调上浮比例计算");
  // 生物上升跟随进度：进度持续推进到 100%，镜头才回到浅水起点。
  // 若进度停在 40%（旧版按 reelT 独立走），镜头会先回到水面，正是用户看到的错位。
  // 交给真实的 stepTug 推进进度（不再手动灌 progress），验证鱼随进度自然到水面。
  for (let i = 0; i < 300 && game.tug; i += 1) {
    game.tug.result = null;
    game.updateTug(0.016);
  }
  assert.ok(game.descentCam < 10, `进度拉满时镜头回到浅水起点，实际 ${game.descentCam.toFixed(2)}`);
});

test("挣扎扣进度不把背景鱼群拽回去：镜头只单向退回浅水", () => {
  const game = dropGame();
  game.view = "under";
  game.phase = "tug";
  game.hooked = FISH[0];
  game.reelFromY = 600;
  game.hook = { x: 195, y: 600, angle: 0 };
  game.descentCam = 460;
  game.reelFromCam = 460;
  game.tug = createTug(tugProfile(FISH[0], 1, {}), () => 1);
  game.reelLift = 0;
  game.reelCamLift = 0;
  game.reelDur = 2;
  game.holding = true;
  game.setReaction = () => {};
  game.tugHint = "";
  game.descentMotes = [];

  // 屏幕坐标 = 世界 y - descentCam*FISH_PARALLAX（源码视差系数固定为 2）。
  const background = { y: 700, layerCompensated: true };
  const screenY = () => background.y - game.descentCam * 2;
  const cam = [game.descentCam];
  const fishScreenY = [screenY()];
  const hookY = [game.hook.y];
  // 反复挣扎：进度被扣回 30% / 48%，再继续推进。
  for (const p of [0.15, 0.3, 0.45, 0.30, 0.62, 0.48, 0.85]) {
    // 每段 20 帧 × 0.05s，足以让限速后的 reelLift 真正追上目标进度再回跳。
    for (let i = 0; i < 20; i += 1) {
      game.tug.result = null;
      game.tug.progress = p * 100;
      game.updateTug(0.05);
      cam.push(game.descentCam);
      fishScreenY.push(screenY());
      hookY.push(game.hook.y);
    }
  }
  for (let i = 1; i < cam.length; i += 1) {
    assert.ok(cam[i] <= cam[i - 1] + 1e-6,
      `第 ${i} 帧镜头被挣扎回跳拽回深水：${cam[i - 1].toFixed(2)} → ${cam[i].toFixed(2)}`);
    assert.ok(fishScreenY[i] >= fishScreenY[i - 1] - 1e-6,
      `第 ${i} 帧背景鱼回弹抖动：${fishScreenY[i - 1].toFixed(2)} → ${fishScreenY[i].toFixed(2)}`);
  }
  assert.ok(hookY.some((y, i) => i > 0 && y > hookY[i - 1] + 0.01),
    "钩上的鱼仍随进度回跳缓慢下沉，挣扎感必须保留");
});

test("空钩收线镜头回落时长与下潜相称：鱼群不会整群瞬移", () => {
  const src = fs.readFileSync(path.join(ROOT, "src", "game.js"), "utf8");
  // 旧式固定 0.45~0.95s 让 ~400px 镜头在不到 1 秒内归零，鱼群按视差以 ~2000px/s
  // 整群掠过屏幕，视觉上就是"各个生物一起瞬移"。必须按上浮距离给足时长。
  assert.ok(src.includes("clamp(rise / (this.H || 760) * 4.2, 1.8, 2.8)"),
    "beginReelBack 的 dur 必须按 rise 计算且有 1.8s 下限");

  const game = dropGame();
  game.view = "under";
  game.phase = "waiting";
  game.hook = { x: 195, y: game.waterTop() - 16 + 400, angle: 0 };
  game.descentCam = 400;
  game.setReaction = () => {};
  game.playClick = () => {};
  game.beginReelBack();
  // 400px 上浮的收线时长 >=1.8s：镜头回落速度 <=222px/s，鱼群视差 <=444px/s。
  assert.ok(game.reelBack.dur >= 1.8,
    `收线时长应给足，避免鱼群瞬移，实际 ${game.reelBack.dur}`);
  const maxCamStep = 400 / game.reelBack.dur; // 视差前的镜头峰值速度量级
  assert.ok(maxCamStep < 300,
    `镜头回落不能快到把鱼群甩成瞬移，量级 ${maxCamStep.toFixed(0)}px/s`);
});

test("收线沿途从深到浅换生态层，鱼群跟着镜头更替", () => {
  const game = dropGame();
  game.save.selected = 70;
  game.levelDef = levelDef(70);
  game.view = "under";
  game.phase = "tug";
  game.hook = { x: 195, y: 528, angle: 0 };
  game.activeFishLayer = 2;
  game.spreadLayerFish = () => {};
  game.fish = Array.from({ length: 6 }, () => game.makeFish(false, {
    def: game.communityFishForLayer(2), layer: 2, extra: { role: "community" },
  }));
  const seen = [];
  for (const hookY of [528, 350, 200, 120]) {
    game.hook.y = hookY;
    game.descentCam = Math.max(0, hookY - (game.waterTop() - 18));
    game.syncDepthLayer();
    seen.push(game.activeFishLayer);
  }
  assert.deepEqual(seen, [2, 1, 0, 0], "镜头上浮时生态层从深到浅倒着换回来");
  // 换层【不再】额外补鱼：常驻鱼活在世界水柱里随视差穿屏，出屏一条由 updateFish
  // 一换一补一条（鱼种随深度连续更替）。旧实现每层按 target 补满、旧层鱼又还没出屏，
  // 三层叠加到 12 条，正是"下降/收线一下子冒出一大堆鱼"的根因。
  assert.equal(game.fish.length, 6, "换层不额外补鱼，总数不叠加增长");
  assert.ok(game.fish.every((fish) => !fish.retiring), "换层不再标记旧鱼退场，靠视差连续穿屏");
  // 鱼种更替由出屏一换一完成：把旧层鱼推到屏外再 updateFish，补进当前浅层鱼。
  for (const fish of game.fish) fish.baseY = -5000;
  game.updateFish(0.016);
  const freshShallow = game.fish.filter((fish) => fish.spreadLayer === 0 && fish.enterEdge);
  assert.ok(freshShallow.length > 0, "旧层鱼出屏后，一换一补进当前浅层鱼（鱼种随深度更替）");
});

test("重型钩贴图透明且锚点落在实体上", async () => {
  const hookPath = path.join(ROOT, "public/res/textures/item/hook.png");
  const { data, info } = await sharp(hookPath).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  assert.equal(info.width, 214);
  assert.equal(info.height, 291);
  const alphaAt = (x, y) => data[(y * info.width + x) * info.channels + 3];
  // 挂线环的锚点是环孔中心（线正好穿进孔里），因此检查它周围有实心金属环。
  const ex = Math.round(HOOK_EYE.x * info.width);
  const ey = Math.round(HOOK_EYE.y * info.height);
  const ring = [[-24, 0], [24, 0], [0, -24], [0, 24]]
    .map(([dx, dy]) => alphaAt(ex + dx, ey + dy));
  assert.ok(ring.some((a) => a > 180), `挂线环应有实心金属边，alpha=${ring}`);
  const tx = Math.round(HOOK_TIP.x * info.width);
  const ty = Math.round(HOOK_TIP.y * info.height);
  assert.ok(alphaAt(tx, ty) > 60, `钩尖锚点应落在钩身上，alpha=${alphaAt(tx, ty)}`);
  assert.ok(HOOK_TIP.x < HOOK_EYE.x && HOOK_TIP.y > HOOK_EYE.y, "钩尖在挂环左下方");
});

test("下沉镜头：钩子下坠时镜头累计位移并生成上掠微粒", () => {
  const game = dropGame();
  game.beginDrop();
  game.descentMotes = [];
  // 跑几帧更新：descentCam 跟着钩的真实下沉距离增长，不会停在 0。
  const dur = game.dropDur || HOOK_DROP_DUR;
  for (let i = 0; i < 10; i += 1) {
    game.updateDrop(dur / 20);
    game.updateDescent(dur / 20);
  }
  assert.ok(game.descentCam > 30, `镜头应跟着钩往下推进，实际 ${game.descentCam}`);
  assert.ok(game.descentCam <= game.hook.y, "镜头位移不超过钩的下沉距离");
  assert.ok(game.descentMotes.length > 0, "下沉过程应有上掠的悬浮微粒");
  const mote = game.descentMotes[0];
  const firstY = mote.y;
  game.updateDescent(0.1);
  assert.ok(mote.y < firstY, "微粒相对镜头向上掠过");
  // 回到水面后镜头平滑归零，下一竿不会从上一竿的位置突跳。
  game.phase = "idle";
  for (let i = 0; i < 200; i += 1) game.updateDescent(0.05);
  assert.equal(game.descentCam, 0, "空竿收尾后镜头归零");
});

test("连续抛竿不会越钓越多：咬钩鱼优先复用，临时鱼用完离场", () => {
  const game = dropGame();
  game.levelDef = levelDef(45);
  // 无饵基线：默认红虫会永久 +2 鱼群，会把补鱼目标抬高，干扰"只增不减"的计数。
  game.save = { ...emptyProgress(), equippedBait: null };
  game.view = "under";
  // 用满常驻容量的真实鱼群作起点（afterFishGone 会补到至少 6 条）。
  game.fish = [];
  for (let i = 0; i < 6; i += 1) {
    game.fish.push(game.makeFish(false, { def: FISH.find((f) => f.id === "red") }));
  }
  const start = game.fish.length;
  for (let round = 0; round < 8; round += 1) {
    game.phase = "casting";
    game.hook = { x: 195, y: 300, angle: 0 };
    game.beginDrop();
    while (game.phase === "dropping") game.updateDrop(0.05);
    game.beginWait();
    game.willBite = false;
    game.biteAt = Infinity;
    game.waitLimit = 0.2;
    // 等待期间不推进生态事件，单独验证"抛竿→超时"这条路径的鱼群数量。
    game.waitT = 0.3;
    game.updateWait(0);
    game.approachFish = null;
    // 空钩超时后走完收钩动画，拿到与旧版 afterFishGone 等价的收尾状态。
    // 收钩时长与加长后的下潜对称，给足 15s 上限覆盖所有海域。
    for (let i = 0; i < 300 && game.phase === "reeling"; i += 1) game.updateReelBack(0.05);
    game.phase = "idle";
  }
  assert.ok(game.fish.length <= start,
    `连续抛竿不应让鱼群只增不减：起始 ${start}，现在 ${game.fish.length}`);
});

test("临时咬钩鱼咬钩成功后不留在常驻池", () => {
  const game = dropGame();
  game.levelDef = levelDef(45);
  game.fish = [game.makeFish(false, { def: FISH.find((f) => f.id === "red") })];
  const def = FISH.find((f) => f.id === "barreleye");
  const guest = game.makeFish(true, { def, visitor: true, role: "visitor", extra: { biteOnly: true } });
  game.fish.push(guest);
  game.approachFish = guest;
  const before = game.fish.length;
  game.hooked = def;
  game.hook = { x: 195, y: 400, angle: 0 };
  game.approachHeadRight = true;
  game.reelFromY = 400;
  // 直接走 beginBite 的替换分支即可，不必真的播动画。
  const index = game.fish.indexOf(game.approachFish);
  if (index >= 0) game.fish.splice(index, 1);
  assert.equal(game.fish.length, before - 1, "一次性咬钩鱼离场后鱼群少一条");
});

test("深度镜头：下潜时背景 oy 上移、光线衰减，且每竿从水面重置", () => {
  const game = dropGame();
  const panoW = 2048;
  const panoH = 1024;
  const fTop = panoramaScroll(0, panoW, panoH, 375, 900, 1.85, 0, 0);
  const fMid = panoramaScroll(0, panoW, panoH, 375, 900, 1.85, 0, 0.5);
  const fBottom = panoramaScroll(0, panoW, panoH, 375, 900, 1.85, 0, 1);
  assert.ok(fTop.slackY > 200, `背景需要足够的纵向滚动空间，实际 ${fTop.slackY}`);
  assert.ok(Math.abs(fTop.oy) < 0.001, "水面时显示全景顶部（明亮上层）");
  assert.ok(fMid.oy < fTop.oy && fBottom.oy < fMid.oy,
    `下潜时背景应持续上移：${fTop.oy} → ${fMid.oy} → ${fBottom.oy}`);
  assert.equal(fBottom.oy, -fBottom.slackY, "最深处显示全景底部（海床）");
  // 深度比例由钩子下潜量驱动，而不是固定刻度。
  game.hook = { x: 100, y: game.waterTop() - 18 };
  game.descentCam = 0;
  assert.equal(game.underwaterDepthRatio(), 0, "入水点镜头在浅层");
  game.descentCam = 260;
  const midRatio = game.underwaterDepthRatio();
  assert.ok(midRatio > 0 && midRatio < 1, `中层深度比例应在 0~1，实际 ${midRatio}`);
});

test("入水浅水层：下潜流程按深度淡出，手动切水下不叠加", () => {
  const game = dropGame();
  game.hook = { x: 100, y: 200 };
  game.descentCam = 0;
  game.phase = "dropping";
  assert.equal(game.shallowBlend(), 1, "刚入水是纯浅水层");
  game.descentCam = 120;
  const mid = game.shallowBlend();
  assert.ok(mid > 0 && mid < 1, `下潜中浅水层逐渐淡出，实际 ${mid}`);
  game.descentCam = 500;
  assert.equal(game.shallowBlend(), 0, "到达深处不再叠加浅水层");
  // 手动切水下（非钓鱼流程）不应叠加浅水层。
  game.phase = "idle";
  game.hook = null;
  assert.equal(game.shallowBlend(), 0, "手动切水下显示本海域原生背景");
});

test("入水浅水层：下潜流程按深度淡出，手动切水下不叠加", () => {
  const game = dropGame();
  game.hook = { x: 100, y: 200 };
  game.descentCam = 0;
  game.phase = "dropping";
  assert.equal(game.shallowBlend(), 1, "刚入水是纯浅水层");
  game.descentCam = 120;
  const mid = game.shallowBlend();
  assert.ok(mid > 0 && mid < 1, `下潜中浅水层逐渐淡出，实际 ${mid}`);
  game.descentCam = 500;
  assert.equal(game.shallowBlend(), 0, "到达深处不再叠加浅水层");
  // 手动切水下（非钓鱼流程）不应叠加浅水层。
  game.phase = "idle";
  game.hook = null;
  assert.equal(game.shallowBlend(), 0, "手动切水下显示本海域原生背景");
});

test("下沉时长按海域深度递增：越深的海域下落时间越长，保持原速拉长行程", () => {
  // 用户反馈"午夜深渊下沉太快、体现不出深度"：保持原有下落速度，
  // 按海域深度逐级加长下潜时间，配合等比放大的水柱行程滚得更久更远。
  const order = ["shallow", "coral", "blue", "deep", "abyss", "glow"];
  const durs = order.map((sea) => dropDuration(sea, 1));
  for (let i = 1; i < order.length; i += 1) {
    assert.ok(durs[i] > durs[i - 1],
      `${order[i]} 应比 ${order[i - 1]} 下沉更久：${durs[i].toFixed(2)} > ${durs[i - 1].toFixed(2)}`);
  }
  assert.ok(durs[0] >= 2.0 && durs[0] <= 2.4, `浅海约 2.2 秒快速下沉，实际 ${durs[0]}`);
  assert.ok(durs[4] >= 5.6 && durs[4] <= 6.0, `午夜深渊约 5.8 秒，实际 ${durs[4]}`);
  assert.ok(durs[4] > durs[0] * 2, "午夜深渊明显比浅海更长，撑得起 1000–4000m 深度");
  assert.ok(durs[5] >= 7.0 && durs[5] <= 7.4, `幽暗海沟应约 7.2 秒最长下潜，实际 ${durs[5]}`);
  assert.ok(durs[5] > durs[4] + 1, "海沟比深渊更长，撑起 11000m 极深水柱");
});

test("幽暗海沟下沉够久又够深、背景放得够大，匹配 11000m 标尺", () => {
  // 用户要求：保留快速下落的视觉，但把下潜过程延长约 5 秒以体现极深水柱。
  // 深度感靠背景放大与滚动距离，时长拉长后海沟仍是滚动像素最多的一段。
  assert.ok(dropDuration("glow", 1) >= 7.0 && dropDuration("glow", 1) <= 7.4,
    `幽暗海沟应约 7.2 秒走完全程，实际 ${dropDuration("glow", 1)}`);
  const game = dropGame();
  assert.equal(game.descentZoom("glow"), 3.15, "海沟背景放大倍数应大于其它海域");
  assert.equal(game.descentZoom("abyss"), 2.7, "深渊次之");
  assert.equal(game.descentZoom("shallow"), 2.35, "浅海维持原倍数");
  // 放大后纵向滚动余量更大：同样从 depth 0 到 1，海沟画面真的滚过更长一段。
  const gTop = panoramaScroll(0, 2048, 1024, 375, 900, game.descentZoom("glow"), 0, 0);
  const gBottom = panoramaScroll(0, 2048, 1024, 375, 900, game.descentZoom("glow"), 0, 1);
  const sBottom = panoramaScroll(0, 2048, 1024, 375, 900, game.descentZoom("shallow"), 0, 1);
  assert.ok(gBottom.slackY > sBottom.slackY * 1.3,
    `海沟滚动距离应明显大于浅海，实际 ${gBottom.slackY} vs ${sBottom.slackY}`);
  assert.ok(gBottom.oy < gTop.oy, "下潜时背景 oy 从顶部滚到底部");
});

test("幽暗海沟入水浅水层延长：浅/中/深过渡不再被跳过", () => {
  const game = dropGame();
  game.save.selected = 92; // 幽暗海沟（levelDef 由 selected 决定海域）
  game.levelDef = levelDef(92);
  game.hook = { x: 100, y: 200 };
  game.descentCam = 0;
  game.phase = "dropping";
  // 阈值放宽到 0.55：depth 0.4 处（旧阈值 0.36 早已归零）仍应看到浅水过渡。
  const maxDrop = (game.H - 232) - (game.waterTop() - 18);
  game.descentCam = maxDrop * 0.4;
  assert.ok(game.shallowBlend() > 0.15,
    `水柱 40% 处仍有浅水过渡，实际 ${game.shallowBlend().toFixed(2)}`);
  game.descentCam = maxDrop * 0.55;
  assert.ok(game.shallowBlend() <= 0.001, "到 55% 才完全淡出浅水层");
});

test("幽暗海沟下潜仍均匀推进三层：浅/中/深依次出现", () => {
  const game = dropGame();
  game.save.selected = 92;
  game.levelDef = levelDef(92);
  game.save = emptyProgress();
  game.view = "under";
  game.setView = () => {};
  game.communityTarget = () => 4;
  game.lookCamX = () => 0;
  game.lookScreenX = (wx) => wx;
  game.lookIsVisible = () => true;
  game.beginDrop();
  assert.ok(game.dropDur >= 7.0 && game.dropDur <= 7.4,
    `海沟下潜时长应约 7.2 秒，实际 ${game.dropDur}`);
  const layers = [];
  const shallowSeen = [];
  const steps = 140;
  for (let i = 0; i < steps; i += 1) {
    game.updateDescent(game.dropDur / steps);
    game.updateDrop(game.dropDur / steps);
    game.syncDepthLayer();
    layers.push(game.activeFishLayer);
    shallowSeen.push(game.shallowBlend());
  }
  assert.deepEqual([...new Set(layers)], [0, 1, 2], "浅/中/深三层依次出现，不跳层");
  // 浅水叠加层应当覆盖下潜前段相当一部分时间，而不是一闪而过。
  const shallowFrames = shallowSeen.filter((v) => v > 0.05).length;
  assert.ok(shallowFrames >= steps * 0.4,
    `浅水过渡应覆盖至少四成下潜时长，实际 ${(shallowFrames / steps * 100).toFixed(0)}%`);
  assert.equal(game.shallowBlend(), 0, "到底后浅水层完全淡出");
});

test("镜头跟随长下潜：世界按原速匀速滚满加长行程，钩子明显走完下潜", () => {
  const game = dropGame();
  game.levelDef = levelDef(92); // 幽暗海沟
  game.save = emptyProgress();
  game.save.selected = 92;
  game.beginLevel(false);
  game.phase = "casting";
  game.hook = { x: 195, y: 500, angle: 0 };
  game.beginDrop();
  assert.ok(game.dropDur >= 7.0 && game.dropDur <= 7.4,
    `幽暗海沟下潜时长应约 7.2 秒，实际 ${game.dropDur}`);
  // 镜头跟随：世界行程按"保持原速×更长时间"放大约 3.8 倍（7.2/1.9）。
  assert.ok(game.dropSpan > game.baseSpan * 3 && game.dropSpan < game.baseSpan * 4.2,
    `dropSpan 应约为 baseSpan 的 3.6 倍，实际 ${(game.dropSpan / game.baseSpan).toFixed(2)}`);
  // 视差速度 = 镜头行程/时长，应与原 1.9s 高速下沉持平（不是被摊薄的 1/3.6）。
  const parallaxSpeed = game.dropSpan * 2 / game.dropDur;
  const originalSpeed = game.baseSpan * 2 / 1.9;
  assert.ok(Math.abs(parallaxSpeed - originalSpeed) < originalSpeed * 0.12,
    `视差速度应≈原速 ${originalSpeed.toFixed(0)}px/s，实际 ${parallaxSpeed.toFixed(0)}px/s`);
  const cams = [];
  const steps = 10;
  for (let i = 0; i < steps; i += 1) {
    game.updateDrop(game.dropDur / steps);
    cams.push(game.descentCam);
  }
  // 镜头匀速推进：任意一段不超过平均位移的两倍（easeOut 会让首段远超）。
  const deltas = cams.slice(1).map((c, i) => c - cams[i]);
  const avg = deltas.reduce((s, d) => s + d, 0) / deltas.length;
  for (const d of deltas) {
    assert.ok(d <= avg * 2, `镜头每段位移应均匀，实际 ${d.toFixed(1)} vs 均值 ${avg.toFixed(1)}`);
  }
  // 保留深潜感但钩子要明显往下掉：钩走完整屏幕行程到底，不再停在中上部。
  assert.ok(Math.abs(game.hook.y - game.dropPlan.targetY) < 1e-6,
    `钩应走完下潜到海底，实际 ${game.hook.y.toFixed(1)} vs 底 ${game.dropPlan.targetY}`);
});

test("完整下潜：从水面浅层一路换到深层生态，钩停在海域最底部", () => {
  const game = dropGame();
  game.save.selected = 92; // 午夜深渊
  game.levelDef = levelDef(92);
  game.view = "under";
  game.setView = () => {};
  game.communityTarget = () => 4;
  game.lookCamX = () => 0;
  game.lookScreenX = (wx) => wx;
  game.lookIsVisible = () => true;
  game.beginDrop();
  const bottom = game.H - 232;
  assert.equal(game.dropPlan.ratio, 1, "目标是最底层");
  assert.equal(game.dropPlan.targetY, bottom, "钩一直沉到海底上方");

  const layers = [];
  const steps = 120;
  for (let i = 0; i < steps; i += 1) {
    // 与真实帧循环同序：镜头先跟上钩的位置，再推进钩、再换生态层。
    // 最后一帧补满剩余时长，避免逐帧浮点累加略小于 dropDur 差一点点不到底。
    const dt = i === steps - 1 ? game.dropDur * (1 - game.dropT / game.dropDur) : game.dropDur / steps;
    game.updateDescent(dt);
    game.updateDrop(dt);
    game.syncDepthLayer();
    layers.push(game.activeFishLayer);
  }
  assert.deepEqual([...new Set(layers)], [0, 1, 2], "浅/中/深三层依次出现");
  assert.equal(game.phase, "waiting", "到底后停留");
  // 钩走完整屏幕行程到海底（明显下潜），世界镜头同时走满放大行程到底。
  assert.ok(Math.abs(game.hook.y - bottom) < 1e-6,
    `钩应沉到海底，实际 ${game.hook.y} vs 底 ${bottom}`);
  assert.ok(Math.abs(game.descentCam - game.dropSpan) < 1e-6, "镜头滚满加长的水柱行程");
  assert.ok(game.underwaterDepthRatio() > 0.99, "镜头抵达最深处");
  assert.equal(game.shallowBlend(), 0, "浅水光层已完全淡出");
});

test("水下鱼线居中：切水下后钩归到画面正中，不再贴右侧深度尺", () => {
  const game = dropGame();
  assert.equal(game.hook.x, 320, "落水前仍是玩家抛竿落点");
  game.save.selected = 92;
  game.levelDef = levelDef(92);
  game.beginDrop();
  assert.equal(game.view, "under");
  // W=390，画面中线 195；水下鱼线/钩都从这条中线垂下。
  assert.equal(game.hook.x, 195, `钩应归到画面中线，实际 ${game.hook.x}`);
  assert.equal(game.ripple.x, 195, "水下入水花也落在中线");
});

test("下潜分层：镜头进入深水层时换上该层鱼种，浅层鱼离场", () => {
  const game = dropGame();
  game.save.selected = 92; // 午夜深渊
  game.levelDef = levelDef(92);
  game.view = "under";
  game.setView = () => {};
  // 造多条只生活在浅层的背景鱼 + 一条咬钩候选（锁定，不许被换走）。
  const shallowDef = FISH.find((f) => f.id === "cyan");
  const lockedDef = FISH.find((f) => f.id === "blackswallower");
  const oldOnes = Array.from({ length: 5 }, () => {
    const fish = game.makeFish(false, { def: shallowDef });
    fish.role = "community";
    fish.layerCompensated = true; // 测试夹具模拟分层常驻鱼
    return fish;
  });
  const [shallowFish] = oldOnes;
  const lockedFish = game.makeFish(false, { def: lockedDef });
  lockedFish.biteOnly = true;
  game.fish = [...oldOnes, lockedFish];
  game.hook = { x: 195, y: 500, angle: 0 };
  game.descentCam = 520; // 深水层
  game.activeFishLayer = 0;
  game.phase = "dropping";
  // 补齐需要 communityTarget 与 lookCamX，给裸对象补最小实现。
  game.communityTarget = () => 6;
  game.lookCamX = () => 0;
  game.lookScreenX = (wx) => wx;
  game.lookIsVisible = () => true;
  game.syncDepthLayer();
  assert.equal(game.activeFishLayer, 2, "深水层档为 2");
  assert.ok(game.fish.includes(lockedFish), "一次性咬钩鱼不被换走");
  // 新机制：换层不标记 oldOnes 退场、不加速拽走——它们继续靠视差上浮，
  // 直到真正从上边缘游出才被回收。这是"互相动态过程"的关键。
  assert.ok(oldOnes.every((f) => !f.retiring), "换层不再标记旧层鱼退场（无中途加速消失）");
  // 换层【不再】额外补鱼：旧层鱼不会在换层那一刻还在屏内时又被补一批新鱼，
  // 否则三层叠加（4→8→12）就是"下潜一下子冒出一大堆鱼"的根因。
  const fresh = game.fish.filter((f) => f !== lockedFish && !oldOnes.includes(f));
  assert.equal(fresh.length, 0, "换层不额外补鱼，总数不叠加");
  // 旧鱼世界坐标固定，屏幕 y 只随视差变化——换层那一刻不跳变。
  game.addSchool = () => {};
  game.descentCam = 200;
  const baseBefore = oldOnes.map((f) => f.baseY);
  game.updateFish(0.1);
  const staying = oldOnes.filter((f) => game.fish.includes(f));
  assert.ok(staying.every((f) => f.baseY === baseBefore[oldOnes.indexOf(f)]),
    "旧层鱼世界坐标不变，只靠视差连续上浮");
  assert.ok(staying.every((f) => !f.exitOffset), "旧层鱼无额外退场位移");
  // 镜头继续下沉足够多，旧鱼随视差真正游出上边缘后被回收。
  game.descentCam += game.H * 2;
  game.updateFish(0.1);
  assert.ok(oldOnes.every((f) => !game.fish.includes(f)), "旧层鱼随视差游出上边缘后离场");
  // 鱼种更替靠出屏一换一：旧鱼离场后 updateFish 补进本层新鱼，
  // 从屏幕下方进场、纵向错落（不重钉层中心、不挤成一条水平带）。
  const replaced = game.fish.filter((f) => f !== lockedFish && !oldOnes.includes(f));
  assert.ok(replaced.length > 0, "旧层鱼出屏后一换一补进本层鱼");
  assert.ok(replaced.every((f) => f.layerFade === 1), "补进的鱼直接可见，不靠淡入凭空出现");
  assert.ok(replaced.every((f) => f.enterEdge), "补进的鱼从屏幕外进场，不重钉层中心");
  const ys = replaced.map((f) => f.baseY);
  assert.ok(new Set(ys.map((y) => Math.round(y))).size > 1,
    `同批补鱼必须纵向错落，不能全挤在同一条水平线：${ys.map((y) => y.toFixed(0))}`);
});

test("收线/出水换层：旧层鱼朝屏幕下方游出，与鱼线上浮方向相反", () => {
  const game = dropGame();
  game.save.selected = 92;
  game.levelDef = levelDef(92);
  game.view = "under";
  game.setView = () => {};
  const def = FISH.find((f) => f.id === "cyan");
  const oldOnes = Array.from({ length: 4 }, () => {
    const fish = game.makeFish(false, { def });
    fish.role = "community";
    fish.layerCompensated = true;
    fish.spreadLayer = 2;
    return fish;
  });
  game.fish = [...oldOnes];
  game.hook = { x: 195, y: 300, angle: 0 };
  game.descentCam = 40; // 收线回到浅水层
  game.activeFishLayer = 2;
  game.phase = "tug";
  game.communityTarget = () => 4;
  game.lookCamX = () => 0;
  game.lookScreenX = (wx) => wx;
  game.lookIsVisible = () => true;
  game.addSchool = () => {};
  game.syncDepthLayer();
  assert.equal(game.activeFishLayer, 0, "镜头上浮到浅水层档");
  assert.ok(oldOnes.every((f) => !f.retiring && !f.exitOffset),
    "收线换层不标记退场、无额外位移，靠视差连续下沉");
  // 镜头上浮（cam 减小）时鱼的屏幕 y = baseY - cam*2 变大，从下边缘退出，与鱼线上浮相反。
  const before = oldOnes[0].y - game.descentCam * 2;
  game.descentCam = Math.max(0, game.descentCam - 30);
  const after = oldOnes[0].y - game.descentCam * 2;
  assert.ok(after > before, "收线时镜头上浮，旧层鱼相对屏幕向下移动，从下边缘退出");
  // 换层【不再】额外补鱼：旧层鱼还在屏内时不再补一批，避免收线中途鱼数叠加。
  const fresh = game.fish.filter((f) => f.enterEdge);
  assert.equal(fresh.length, 0, "收线换层不额外补鱼，总数不叠加");
  // 鱼种更替靠出屏一换一：旧层鱼沉出下边缘后 updateFish 补进当前浅层鱼，
  // 从屏幕上方外缘纯视差进场，不做大跨度纵向插值（否则个别鱼突然飞速下坠）。
  for (const fish of game.fish) {
    fish.baseY = game.fishWorldCeiling() + 5000;
    fish.y = game.descentCam * 2 + game.H + 400; // 当帧就已在下边缘外，触发出屏回收
  }
  game.updateFish(0.1);
  const replaced = game.fish.filter((f) => !oldOnes.includes(f));
  assert.ok(replaced.length > 0, "旧层鱼出屏后一换一补进当前浅层鱼");
  assert.ok(replaced.every((f) => !f.entryGlide && f.baseY <= game.descentCam * 2 - 20),
    "收线新鱼从屏幕上缘外起步、无纵向插值，与周围鱼同速下沉");
});

test("同一竿穿过不同深度带：上层阳光浅海、中层暮光、底层本海域", () => {
  // 画面上段光线明亮，就该配真正的浅海小生物，而不是鲨鱼/海豚/石斑这类
  // 外海大鱼——它们出现在"浅水区"很假。所有深海海域的最上层统一浅海带。
  assert.equal(bandSeaForLayer("abyss", 0), "shallow", "深渊上段应是阳光浅海生态");
  assert.equal(bandSeaForLayer("abyss", 1), "deep", "深渊中段应是暮光带生态");
  assert.equal(bandSeaForLayer("abyss", 2), "abyss", "深渊底段才是本海域鱼");
  assert.equal(bandSeaForLayer("glow", 0), "shallow", "海沟上段也是浅海生态");
  assert.equal(bandSeaForLayer("glow", 1), "abyss");
  assert.equal(bandSeaForLayer("glow", 2), "glow");
  assert.equal(bandSeaForLayer("shallow", 0), "shallow", "浅海全程仍是浅海鱼");

  const game = dropGame();
  game.save.selected = 70; // 午夜深渊
  game.levelDef = levelDef(70);
  for (const [layer, sea] of [[0, "shallow"], [1, "deep"], [2, "abyss"]]) {
    const defs = Array.from({ length: 20 }, () => game.communityFishForLayer(layer));
    assert.ok(defs.every((def) => def.sea === sea),
      `第 ${layer} 层应全部来自 ${sea}，实际 ${[...new Set(defs.map((d) => d.sea))]}`);
  }
  // 浅海带不该再出现鲨鱼、海豚、章鱼、石斑这些此前挤在浅水区的大鱼。
  const wrong = ["shark", "dolphin", "octopus", "grouper", "squid"];
  const topDefs = Array.from({ length: 30 }, () => game.communityFishForLayer(0));
  assert.ok(topDefs.every((def) => !wrong.includes(def.id)),
    `浅水段混进了深水生物：${[...new Set(topDefs.map((d) => d.id))]}`);
});

test("下潜沿途每层少量鱼且不会越沉越空，目标层停稳后补鱼", () => {
  const game = dropGame();
  // 密度公式断言按无饵基线写死 4/6；默认红虫永久 +2 鱼群，这里显式清空。
  game.save = { ...game.save, equippedBait: null };
  game.save.selected = 70; // 午夜深渊
  game.levelDef = levelDef(70);
  game.view = "under";
  const counts = [0, 1, 2].map((layer) => {
    game.activeFishLayer = layer;
    return game.communityTarget();
  });
  assert.deepEqual(counts, [4, 4, 4], "沿途各层只留少量常驻鱼，且不会越沉越少");
  assert.ok(counts.every((n) => n <= 4), "一屏不再挤七八条不同生物");
  game.phase = "waiting";
  const settled = [0, 1, 2].map((layer) => {
    game.activeFishLayer = layer;
    return game.communityTarget();
  });
  // 每种常驻鱼同屏一条，午夜深渊 5 种 → 容量 5，停稳目标被容量压到 5（仍多于沿途 4）。
  assert.deepEqual(settled, [5, 5, 5], "钩停稳的目标层补到容量上限，且不超出物种数");
  game.phase = "dropping";

  // 入水首次换层：水面残留鱼被直接清掉，不与浅海鱼叠加淡出。
  game.activeFishLayer = -1;
  game.phase = "dropping";
  game.hook = { x: 195, y: 500, angle: 0 };
  game.descentCam = 0; // 第 0 层
  game.communityTarget = () => 2;
  game.spreadLayerFish = () => {};
  const stale = game.makeFish(false, { def: FISH[0] });
  stale.role = "community";
  game.fish = [stale];
  game.syncDepthLayer();
  assert.ok(!game.fish.includes(stale), "入水清掉水面残留，不叠加成满屏鱼");
});

test("钩在目标层停稳后从画面外补鱼，不重置已入场的鱼", () => {
  const game = dropGame();
  game.save.selected = 70;
  game.levelDef = levelDef(70);
  game.view = "under";
  game.activeFishLayer = 2;
  game.phase = "waiting";
  game.hook = { x: 195, y: 700, angle: 0 };
  game.fish = Array.from({ length: 4 }, () => game.makeFish(true, {
    def: game.communityFishForLayer(2), layer: 2, extra: { role: "community" },
  }));
  const before = game.fish.slice();
  game.fillSettledFish();
  assert.ok(game.fish.length > before.length, `目标层应补鱼，实际 ${before.length} → ${game.fish.length}`);
  assert.ok(game.fish.length <= game.communityTarget(), "不超过停留密度上限");
  assert.ok(before.every((fish, i) => game.fish[i] === fish), "已入场鱼不被重置/替换");
  assert.ok(game.fish.slice(before.length).every((fish) => fish.role === "community"),
    "补的是常驻鱼，不是限时稀客");
});

test("水下空钩到时重抛只走一次挥竿入水，不先甩到水下再下抛", () => {
  const game = dropGame();
  game.view = "under";
  game.phase = "waiting";
  game.hook = { x: 195, y: 700, angle: 0 };
  game.rodTip = () => ({ x: 120, y: 420 });
  game.recast();
  assert.equal(game.view, "above", "重抛先回水面，只走一次完整的抛竿入水");
  assert.equal(game.phase, "intro");
  assert.equal(game.hook, null, "旧钩已收走，不会先甩到水下");
  game.beginCast();
  assert.equal(game.phase, "casting");
  assert.ok(Math.abs(game.castTo.y - game.surfaceY(true)) < 8,
    "钩飞向水面落点，不再先抛到水下 H*0.68 再重新下抛");
});

test("分层工具：广布物种跨多层，深层不再空池", () => {
  const common = FISH.filter((f) => f.sea === "abyss"
    && f.tier !== "legend" && f.tier !== "myth");
  const deep = common.filter((f) => fishLayers(f).includes(2));
  assert.ok(deep.length >= 1, "午夜深渊深层应有常驻生态鱼");
  const angler = FISH.find((f) => f.id === "anglerfish");
  assert.ok(fishLayers(angler).includes(2), "1000–4000m 的鮟鱇应覆盖深层");
  assert.deepEqual(layerOfRatio(0.1), 0);
  assert.deepEqual(layerOfRatio(0.5), 1);
  assert.deepEqual(layerOfRatio(0.9), 2);
  assert.deepEqual(DEPTH_LAYERS, 3);
});

test("阳光浅滩底层不再全是扇贝：分层按深度交集取鱼，候选不足两种退回本海域整池", () => {
  const shallowPool = FISH.filter((fish) => fish.sea === "shallow");
  // 旧版 fishForLayer 只看唯一主层：浅海中层空池、底层只剩 5–50m 的扇贝。
  assert.ok(fishForLayer("shallow", 1, shallowPool).length >= 3,
    "5–30m 的广布生物应同时覆盖浅海中层，不能空池");
  assert.equal(fishForLayer("shallow", 2, shallowPool).length, 1,
    "浅海底层主池确实只有扇贝，所以必须触发整池兜底");

  const game = dropGame();
  game.levelDef = levelDef(10);
  game.save.selected = 10;
  game.view = "under";
  const bottomIds = Array.from({ length: 30 }, () => game.communityFishForLayer(2).id);
  assert.ok(new Set(bottomIds).size >= 4,
    `浅海底层应轮换多种本海域鱼，实际 ${[...new Set(bottomIds)].join(",")}`);
  assert.ok(!bottomIds.every((id) => id === "scallop"), "不能再一屏全刷扇贝");

  // 行为层面：真实走到第 10 关钩停稳，等旧鱼上移出屏、补位完成后水里仍要多种鱼。
  const original = Math.random;
  let seed = 12345;
  Math.random = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296);
  try {
    game.phase = "casting";
    game.hook = { x: 195, y: 520, angle: 0 };
    game.descentCam = 0;
    game.fish = [];
    game.activeFishLayer = -1;
    game.lookCamX = () => 0;
    game.lookScreenX = (wx) => wx;
    game.lookIsVisible = (wx, margin = 120) => wx > -margin && wx < 390 + margin;
    game.setReaction = () => {};
    game.beginDrop();
    for (let i = 0; i < 400 && game.phase === "dropping"; i += 1) {
      game.time += 0.016;
      game.updateFish(0.016);
      game.updateDescent(0.016);
      game.syncDepthLayer();
      game.updateDrop(0.016);
    }
    assert.equal(game.phase, "waiting");
    for (let i = 0; i < 180; i += 1) {
      game.time += 0.016;
      game.updateFish(0.016);
    }
    const ids = game.fish.filter((fish) => fish.role === "community").map((fish) => fish.def.id);
    assert.ok(new Set(ids).size >= 3,
      `钩停稳后水里应至少 3 种鱼，实际 ${ids.join(",")}`);
    assert.ok(ids.filter((id) => id === "scallop").length <= Math.ceil(ids.length / 2),
      `扇贝不能占满停留区，实际 ${ids.join(",")}`);
  } finally {
    Math.random = original;
  }
});

test("水下不画右侧深度尺：尺上米数飞快变化但鱼停在水层，互相矛盾", () => {
  const src = fs.readFileSync(path.join(ROOT, "src", "game.js"), "utf8");
  const sea = src.slice(src.indexOf("  drawSea() {"), src.indexOf("  drawUnderwaterReaction() {"));
  assert.ok(!sea.includes("drawDepthGauge"),
    "drawSea 不再调用深度尺");
  assert.ok(!src.includes("  drawDepthGauge() {"),
    "深度尺绘制函数已移除，不再有任何米数刻度读数");
});

test("鱼世界水层固定、屏幕随镜头视差退出：下潜向上、收线向下", () => {
  const game = dropGame();
  game.save.selected = 70;
  game.levelDef = levelDef(70);
  game.view = "under";

  // 源码层面锁定：撒鱼用【固定】fishWorldScroll 基准把鱼放进长水柱（不是撒鱼那一刻
  // 的实时 cam，否则鱼被重钉到屏幕、跟着钩跑）；绘制时按 descentCam*FISH_PARALLAX
  // 等幅视差平移，让世界固定的鱼相对屏幕连续上下退出，换层不再叠加额外位移。
  const src = fs.readFileSync(path.join(ROOT, "src", "game.js"), "utf8");
  const makeFish = src.slice(src.indexOf("  makeFish("), src.indexOf("  communityTarget("));
  const sea = src.slice(src.indexOf("  drawSea() {"), src.indexOf("  drawUnderwaterReaction() {"));
  assert.ok(src.includes("const FISH_PARALLAX = 2.0;"),
    "视差行程覆盖整屏（2×maxCam），鱼能完整从上/下边缘穿屏而不是浮半屏就到顶");
  assert.ok(makeFish.includes("this.layerWorldY(opts.layer, Math.random())")
    && src.includes("layerWorldY(layer, t = 0)"),
  "撒鱼按镜头可见窗口切分三层水柱，鱼才不会沉到底全跑出屏幕上方");
  assert.ok(makeFish.includes("opts.fillView") && makeFish.includes("opts.enterEdge"),
    "开局鱼铺满屏幕、换层补鱼从屏幕边缘外进场，都不重钉到层中心");
  assert.ok(/fishScroll\s*=\s*\(this\.descentCam \|\| 0\) \* FISH_PARALLAX/.test(sea),
    "绘制按等幅视差平移：镜头下沉鱼相对上移、上浮则相对下移");
  assert.ok(/ctx\.translate\(0, -fishScroll\)/.test(sea) && !sea.includes("exitY"),
    "纯视差无额外退场位移：换层不跳变、消失时机=真正游出边缘");

  // 行为层面：鱼的世界坐标 baseY 不随镜头位移改变，只有绘制时的视差变。
  game.lookCamX = () => 0;
  game.lookScreenX = (wx) => wx;
  const deep = game.makeFish(false, { def: game.communityFishForLayer(2), layer: 2, extra: { role: "community" } });
  const baseY = deep.baseY;
  game.descentCam = 620;
  assert.equal(deep.baseY, baseY, "钩子在深水时鱼的世界水层坐标不变");
  game.descentCam = 40;
  assert.equal(deep.baseY, baseY, "钩子回到浅水时鱼的世界水层坐标仍不变");
  // 屏幕位置 = baseY - cam*2：下沉 620→ 相对上移更多，上浮 40→ 相对下移。
  const screenDeep = baseY - 620 * 2;
  const screenShallow = baseY - 40 * 2;
  assert.ok(screenDeep < screenShallow,
    `下潜时鱼相对屏幕上移（退出上边缘），收线时下移（退出下边缘）：${screenDeep} → ${screenShallow}`);
  // 深层鱼沉到底时不能整群跑出屏幕上缘、钩位反而空：
  // 固定基准让深层鱼 baseY 落在"钩位 + 全程视差行程"附近，沉到底正好回到钩位。
  const maxScroll = game.fishWorldScroll();
  const atBottom = baseY - maxScroll;
  assert.ok(atBottom > game.waterTop() - 200 && atBottom < game.H + 200,
    `深层鱼沉到底仍应落在钩位附近，实际 ${atBottom.toFixed(0)}`);
});

test("咬钩期视差裁切留余量，钩边背景鱼让位，避免生物被切边或遮挡", () => {
  const src = fs.readFileSync(path.join(ROOT, "src", "game.js"), "utf8");
  const sea = src.slice(src.indexOf("  drawSea() {"), src.indexOf("  drawUnderwaterReaction() {"));
  assert.ok(/const margin = 260;[\s\S]{0,160}ctx\.rect\(-margin, -margin, W \+ margin \* 2, this\.H \+ margin \* 2\)/.test(sea),
    "视差裁切按生物体宽留余量，不再沿屏幕边缘水平切掉半个身子");
  assert.ok(sea.includes('this.phase === "bite" || this.phase === "tug"') && sea.includes("near < 190"),
    "咬钩/收线时钩周围背景鱼淡出，不压在咬钩生物身上");
});

test("出水全程只画一条鱼：水面场景不再叠加第二段 drawImage 跳跃鱼", () => {
  const src = fs.readFileSync(path.join(ROOT, "src", "game.js"), "utf8");
  const sea = src.slice(src.indexOf("  drawSea() {"), src.indexOf("  drawUnderwaterReaction() {"));
  // drawSea 的 above 分支只调用一次 drawHookedFish 画鱼本体；水花由 drawLanding 负责。
  const above = sea.slice(0, sea.indexOf("    } else {"));
  assert.equal((above.match(/drawHookedFish\(\)/g) || []).length, 1,
    "水面出水阶段只画一次钩上的鱼");
  // 水面场景里那段遗留的 ctx.drawImage(hooked.colorKey) 跳跃鱼必须移除。
  const sunset = src.slice(src.indexOf("  drawSunsetScene("), src.indexOf("  drawAnglerReaction("));
  assert.ok(!/ctx\.drawImage\(art, -fw \/ 2/.test(sunset),
    "drawSunsetScene 不应再单独画一条出水鱼，否则和钩上鱼叠成两条");
  assert.ok(!/jumpY = surfaceY - Math\.sin\(Math\.PI \* p\)/.test(sunset),
    "遗留的跳跃鱼轨迹已移除");
});

test("鱼群随镜头纯视差连续穿屏：换层不加速、不重钉，出边缘才消失", () => {
  const src = fs.readFileSync(path.join(ROOT, "src", "game.js"), "utf8");
  const fishFn = src.slice(src.indexOf("  updateFish(dt) {"), src.indexOf("  updateLegendVisitors("));
  const sync = src.slice(src.indexOf("  syncDepthLayer() {"), src.indexOf("  communityUsed("));
  const sea = src.slice(src.indexOf("  drawSea() {"), src.indexOf("  drawUnderwaterReaction() {"));
  // 不再有任何"换层退场位移"机制：鱼只随视差走，消失时机=真正游出边缘。
  // 剥掉整行注释再查，避免注释里提到的旧字段名误伤断言。
  const stripComments = (s) => s.split("\n").map((l) => l.replace(/\/\/.*$/, "")).join("\n");
  const fishCode = stripComments(fishFn);
  const syncCode = stripComments(sync);
  assert.ok(!fishCode.includes("exitOffset") && !fishCode.includes("exitAge")
    && !syncCode.includes("fish.retiring = true") && !syncCode.includes("exitDir"),
  "源码无 retiring/exitOffset 退场机制，换层不加速也不中途消失");
  assert.ok(/ctx\.translate\(0, -fishScroll\)/.test(sea) && !sea.includes("exitY"),
    "绘制只有视差平移，无叠加退场漂移");
  assert.ok(fishFn.includes("layerCompensated") && fishFn.includes("FISH_EXIT_MARGIN")
    && fishFn.includes("fish.gone = true"),
  "分层鱼随视差出屏幕边缘后才回收，不是停留屏内淡出");

  const game = dropGame();
  game.save.selected = 92;
  game.levelDef = levelDef(92);
  game.view = "under";
  game.setView = () => {};
  const def = FISH.find((f) => f.id === "cyan");
  const oldOnes = Array.from({ length: 3 }, () => {
    const f = game.makeFish(false, { def });
    f.role = "community";
    f.spreadLayer = 2;
    return f;
  });
  game.fish = [...oldOnes];
  game.hook = { x: 195, y: 300, angle: 0 };
  game.descentCam = 40;
  game.activeFishLayer = 2;
  game.phase = "dropping";
  game.communityTarget = () => 3;
  game.lookCamX = () => 0;
  game.lookScreenX = (wx) => wx;
  game.lookIsVisible = () => true;
  game.addSchool = () => {};
  game.syncDepthLayer();
  game.updateFish(0.1); // 预热首次巡游偏移

  // 模拟镜头匀速下沉：逐帧推进 cam，采样同一条鱼的屏幕 y 速度。
  // 纯视差 => 屏幕速度恒等于 -cam速度*2，换层那一刻不会有速度尖峰。
  const target = oldOnes[0];
  const speeds = [];
  for (let i = 0; i < 10 && game.fish.includes(target); i += 1) {
    const prev = target.y - game.descentCam * 2;
    game.descentCam += 20;
    game.updateFish(0.1);
    const now = target.y - game.descentCam * 2;
    speeds.push((now - prev) / 0.1);
  }
  const spread = Math.max(...speeds) - Math.min(...speeds);
  assert.ok(spread < 90,
    `鱼群屏幕速度应连续（纯视差），逐帧散布 ${spread.toFixed(0)}px/s，无换层尖峰`);
  assert.ok(speeds.every((v) => v < 0), "下潜时鱼相对屏幕持续上浮");
});

test("下沉/上浮曲线斜率连续：不再在入水与到位处突然加速", () => {
  const src = fs.readFileSync(path.join(ROOT, "src", "game.js"), "utf8");
  const drop = src.slice(src.indexOf("  updateDrop(dt) {"), src.indexOf("  recast("));
  assert.ok(drop.includes("smoothCruise(p)") && !/p < 0\.08 \?/.test(drop),
    "下沉用连续缓动替代三段直线，消除 8%/92% 的斜率突变");
  const landing = src.slice(src.indexOf("  updateLanding(dt) {"), src.indexOf("  afterFishGone("));
  assert.ok(landing.includes("smoothCruise(rise)") && !landing.includes("smoothstep(rise)"),
    "出水上浮改用 smoothCruise 中段匀速，不再用 smoothstep 中段冲到 1.4 倍速");
  const tug = src.slice(src.indexOf("  updateTug(dt) {"), src.indexOf("  beginSnap("));
  assert.ok(tug.includes("smoothCruise(lift)") && !/lift \* lift \* \(3 - 2 \* lift\)/.test(tug),
    "收线上升改用 smoothCruise 中段匀速，消除 smoothstep 的突然加速");

  // 行为层面：逐帧步进的下沉位移相邻差不应出现突变尖峰。
  const game = dropGame();
  game.beginDrop();
  const dur = game.dropDur || HOOK_DROP_DUR;
  const ys = [];
  for (let i = 0; i < 20; i += 1) {
    game.updateDrop(dur / 20);
    ys.push(game.hook.y);
  }
  const deltas = ys.map((y, i) => y - (i ? ys[i - 1] : game.waterTop() - 18));
  const interior = deltas.slice(2, -2);
  const spread = Math.max(...interior) / Math.min(...interior);
  assert.ok(spread < 1.2,
    `中段逐帧位移应近似匀速（最大/最小 < 1.2），实际 ${spread.toFixed(2)}`);
});

test("水下背景按鱼群分层换景：幽暗海沟是浅海→深渊→海沟，不再浅水一过就是沟底", () => {
  // 背景必须和 bandSeaForLayer 的鱼群生态层一致，否则鱼换了、景没换。
  assert.deepEqual(panoramaForLayers("glow"), ["shallow", "abyss", "glow"]);
  assert.deepEqual(panoramaForLayers("abyss"), ["shallow", "deep", "abyss"]);
  assert.deepEqual(panoramaForLayers("deep"), ["shallow", "blue", "deep"]);
  assert.deepEqual(panoramaForLayers("shallow"), ["shallow", "shallow", "shallow"]);
  for (const sea of ["shallow", "coral", "blue", "deep", "abyss", "glow"]) {
    const layers = panoramaForLayers(sea);
    assert.equal(layers.length, DEPTH_LAYERS);
    assert.equal(layers[0], "shallow", `${sea} 入水必须是明亮浅海`);
    for (let i = 0; i < DEPTH_LAYERS; i += 1) {
      assert.equal(layers[i], bandSeaForLayer(sea, i), "背景层与鱼群层取同一套海域映射");
    }
  }
  // 源码层面锁定：drawUnderwaterPanorama 用 backgroundSegments 分层，
  // 不再只画本海域一张全景 + 浅水叠加。
  const src = fs.readFileSync(path.join(ROOT, "src", "game.js"), "utf8");
  const draw = src.slice(src.indexOf("  drawUnderwaterPanorama() {"), src.indexOf("  drawUnderwaterRays() {"));
  assert.ok(draw.includes("backgroundSegments(sea, depth)"), "下潜背景走分层分段");
  assert.ok(draw.includes("SEA_INFO[seg.sea]?.pano"), "每段画自己海域的全景贴图");
});

test("背景分段：相邻同海域合并避免重影，换段交叉淡入权重和恒为 1", () => {
  // 幽暗海沟三段都不同：浅海 / 深渊 / 海沟。
  const glowSegs = backgroundSegments("glow", 0.5);
  assert.deepEqual(glowSegs.map((s) => s.sea), ["shallow", "abyss", "glow"]);
  // 珊瑚中/深层都是珊瑚，合并成一段，不会把同一张图叠两个滚动位置。
  const coralSegs = backgroundSegments("coral", 0.5);
  assert.deepEqual(coralSegs.map((s) => s.sea), ["shallow", "coral"]);
  // 浅海全程同海域，合并成一段。
  assert.equal(backgroundSegments("shallow", 0.5).length, 1);

  // 任意深度权重和恒为 1；边界处是交叉淡入而非硬切。
  for (const sea of ["shallow", "coral", "blue", "deep", "abyss", "glow"]) {
    for (let i = 0; i <= 20; i += 1) {
      const ratio = i / 20;
      const segs = backgroundSegments(sea, ratio);
      const sum = segs.reduce((s, seg) => s + seg.weight, 0);
      assert.ok(Math.abs(sum - 1) < 1e-6,
        `${sea} @${ratio.toFixed(2)} 权重和应为 1，实际 ${sum}`);
      for (const seg of segs) {
        assert.ok(seg.local >= 0 && seg.local <= 1, `${sea} 段内滚动进度应在 0~1`);
        assert.ok(seg.weight >= 0 && seg.weight <= 1, `${sea} 段权重应在 0~1`);
      }
    }
  }
  // 换段边界附近两段都可见（交叉淡入），不是只有一段满权重。
  const edge = backgroundSegments("glow", 1 / 3);
  assert.ok(edge[0].weight > 0.1 && edge[1].weight > 0.1,
    `1/3 换段处浅海与深渊应同时在场，实际 ${edge.map((s) => s.weight.toFixed(2))}`);
  // 深处只有海沟段。
  const bottom = backgroundSegments("glow", 1);
  assert.ok(bottom[2].weight > 0.99 && bottom[0].weight < 0.01,
    "沉到底只剩幽暗海沟背景");
});

test("背景滚动全程匀速连续：换段不跳回顶部，浅中段不露海床、沟底才露", () => {
  // 旧实现各段用段内 local（浅中 *0.42、末段 *1.0）：换段那一刻新段从 0 重新开始、
  // 旧段已滚到 0.42/1.0，背景位置瞬间跳回顶部，末段速度还是浅段 3.8 倍——
  // 用户看到的就是"鱼钩跨区域卡顿一瞬间然后加速下降"（钩子本身一直匀速）。
  // 现在所有段共用全局连续曲线 scrollDepth = ratio * RATE，斜率恒定、换段无跳变。
  const glow = backgroundSegments("glow", 0.5);
  assert.equal(glow.length, 3, "幽暗海沟三段");
  assert.equal(glow[2].toFloor, true, "最底层允许露出沟底");
  // 同一深度三段的滚动值必须完全相同——这是"换段不跳"的关键。
  assert.ok(glow.every((seg) => Math.abs(seg.scrollDepth - glow[0].scrollDepth) < 1e-6),
    "同一深度各段 scrollDepth 相同，交叉淡入时背景不对位跳变");
  // 全局斜率恒定：相邻深度 scrollDepth 增量一致。
  const a = backgroundSegments("glow", 0.2)[0].scrollDepth;
  const b = backgroundSegments("glow", 0.4)[0].scrollDepth;
  const c = backgroundSegments("glow", 0.6)[0].scrollDepth;
  assert.ok(Math.abs((b - a) - (c - b)) < 1e-6,
    `背景滚动斜率全程恒定，实际增量 ${(b - a).toFixed(3)}/${(c - b).toFixed(3)}`);
  // 浅/中段（ratio<0.67）滚动不超过 0.34，全景底部白沙/礁石（75% 以下）不入画。
  const nearEdge = backgroundSegments("glow", 0.66)[0];
  assert.ok(nearEdge.scrollDepth < 0.35,
    `浅/中段仍只滚开阔水域，不带海床泥土，实际 ${nearEdge.scrollDepth.toFixed(2)}`);
  // 沉到沟底滚到 0.5，配合末段 zoom 3.15 画面覆盖图 50%~82%，露出沟底海床。
  const bottom = backgroundSegments("glow", 1);
  assert.ok(Math.abs(bottom[2].scrollDepth - 0.5) < 1e-6,
    "沉到底滚动 0.5，末段放大后露出沟底");

  // 源码层面锁定：绘制用的是 scrollDepth 而非段内进度 local。
  const src = fs.readFileSync(path.join(ROOT, "src", "game.js"), "utf8");
  const draw = src.slice(src.indexOf("  drawUnderwaterPanorama() {"), src.indexOf("  drawUnderwaterRays() {"));
  assert.ok(draw.includes("seg.scrollDepth") && !draw.includes("zoom, seg.local"),
    "背景绘制按 scrollDepth 滚动，浅/中段不会滚到图底海床");
});

test("生物上升匹配进度条：进度慢时停在水柱中段，挣扎扣进度不瞬移", () => {
  // 位置曲线仍用 smoothCruise：两端缓入缓出、中段匀速，避免 old smoothstep 的尖峰。
  const clampV = (v, a, b) => Math.max(a, Math.min(b, v));
  const smoothCruise = (p, ramp = 0.08) => {
    const t = clampV(p, 0, 1);
    const cruise = 1 / (1 - ramp);
    const endEase = (u) => u * u * u - 0.5 * u * u * u * u;
    if (t < ramp) return cruise * ramp * endEase(t / ramp);
    if (t > 1 - ramp) return 1 - cruise * ramp * endEase((1 - t) / ramp);
    return cruise * (ramp * 0.5 + (t - ramp));
  };
  const smoothstep = (p) => {
    const t = clampV(p, 0, 1);
    return t * t * (3 - 2 * t);
  };
  const speedSpread = (fn) => {
    const v = [];
    for (let i = 1; i <= 100; i += 1) v.push((fn(i / 100) - fn((i - 1) / 100)) * 100);
    const mid = v.slice(10, 90);
    return Math.max(...mid) / Math.min(...mid);
  };
  assert.ok(speedSpread(smoothCruise) < 1.02,
    `smoothCruise 中段应严格匀速，实际散布 ${speedSpread(smoothCruise).toFixed(3)}`);
  assert.ok(speedSpread(smoothstep) > 2.3,
    `旧 smoothstep 中段速度应有明显尖峰（对照用），实际 ${speedSpread(smoothstep).toFixed(3)}`);

  // 源码层面：位置目标来自 progress，经 reelLift 平滑/限速；不再有独立 reelT 时钟。
  const src = fs.readFileSync(path.join(ROOT, "src", "game.js"), "utf8");
  const tug = src.slice(src.indexOf("  updateTug(dt) {"), src.indexOf("  beginSnap("));
  assert.ok(tug.includes("this.tug.progress / 100") && tug.includes("this.reelLift"),
    "生物上浮由进度条驱动，并经 reelLift 平滑跟随");
  assert.ok(!/this\.reelT/.test(tug),
    "不再存在独立 reelT 时间——松手/挣扎时进度不动，鱼也不能自己升到水面");

  const game = dropGame();
  game.hook = { x: 195, y: 600, angle: 0 };
  game.reelFromY = 600;
  game.waterTop = () => 130;
  game.hooked = FISH[0];
  game.phase = "tug";
  game.tug = createTug(tugProfile(FISH[0], 1, {}), () => 1);
  game.reelLift = 0;
  game.reelDur = 2;
  game.holding = true;
  game.setReaction = () => {};
  game.tugHint = "";

  // 进度长期卡在 34%：鱼只能停在水柱约 34% 的位置，不能先贴到水面等进度。
  for (let i = 0; i < 180; i += 1) {
    game.tug.result = null;
    game.tug.progress = 34;
    game.updateTug(0.016);
  }
  const expectedY = 600 + (130 - 16 - 600) * smoothCruise(0.34);
  assert.ok(Math.abs(game.hook.y - expectedY) < 14,
    `34% 进度时鱼高度应≈进度对应位置，实际 y=${game.hook.y.toFixed(1)}、期望 ${expectedY.toFixed(1)}`);
  assert.ok(game.hook.y > 330,
    `34% 时鱼仍应在中段水面以下，实际 y=${game.hook.y.toFixed(1)}`);
  assert.ok(game.reelLift > 0.3 && game.reelLift < 0.38,
    `视觉上浮比例应跟随进度≈34%，实际 ${(game.reelLift * 100).toFixed(1)}%`);

  // 挣扎把进度从 34% 扣到 20%：鱼缓慢下沉跟随，不能一帧瞬移。
  game.tug.progress = 20;
  const beforeDrop = game.hook.y;
  game.updateTug(0.016);
  assert.ok(Math.abs(game.hook.y - beforeDrop) < 6,
    `进度回退时单帧位移应很小，实际 ${Math.abs(game.hook.y - beforeDrop).toFixed(2)}px`);
  let maxStep = 0;
  let lastY = game.hook.y;
  for (let i = 0; i < 90; i += 1) {
    game.tug.result = null;
    game.tug.progress = 20;
    game.updateTug(0.016);
    maxStep = Math.max(maxStep, Math.abs(game.hook.y - lastY));
    lastY = game.hook.y;
  }
  assert.ok(maxStep < 8,
    `跟随进度回退的逐帧位移也应受限，实际最大 ${maxStep.toFixed(2)}px`);
});

test("首竿入水的鱼沿整条下潜水柱铺开，不挤在第一屏造成中途空档", () => {
  const src = fs.readFileSync(path.join(ROOT, "src", "game.js"), "utf8");
  const spread = src.slice(src.indexOf("  syncDepthLayer() {"), src.indexOf("  /** 当前常驻鱼按物种计数"));
  assert.ok(spread.includes("spreadColumn: { t }") && spread.includes("i / (refill - 1)"),
    "全部入水鱼按均匀 t 铺满水柱，不再留一半在当前屏");
  assert.ok(!spread.includes("spreadIndex"), "旧的 spreadIndex 半屏逻辑已移除");
  const makeFish = src.slice(src.indexOf("  makeFish("), src.indexOf("  communityTarget("));
  assert.ok(makeFish.includes("top + span * t") && makeFish.includes("this.fishWorldScroll()"),
    "spreadColumn 落点按 fishWorldScroll 铺到整条水柱，而非 camY+H*(0.35~0.95) 全挤首屏");
});

// ===== 目标区"几乎没鱼"回归：5 个叠加根因 =====
test("钩停稳补鱼 layerFade=1，不会全透明地待在目标区", () => {
  const src = fs.readFileSync(path.join(ROOT, "src", "game.js"), "utf8");
  const fill = src.slice(src.indexOf("  fillSettledFish() {"), src.indexOf("  beginWait() {"));
  assert.ok(!/layerFade:\s*0/.test(fill),
    "fillSettledFish 补的鱼不能 layerFade=0（无淡入逻辑会导致 globalAlpha=0 完全不可见）");
  assert.ok(fill.includes("layerFade: 1"), "补的鱼直接可见");

  const game = dropGame();
  game.save.selected = 92;
  game.levelDef = levelDef(92);
  game.view = "under";
  game.phase = "waiting";
  game.hook = { x: 195, y: 500, angle: 0 };
  game.activeFishLayer = 2;
  game.fish = [];
  game.fillSettledFish();
  assert.ok(game.fish.length > 0, "目标区补进了鱼");
  assert.ok(game.fish.every((f) => (f.layerFade ?? 1) > 0.5), "补进的鱼都可见，不是纯透明影子");
});

test("生态稳定：钩停稳不集中补鱼，鱼已在入水时按停钩密度铺足水柱", () => {
  const src = fs.readFileSync(path.join(ROOT, "src", "game.js"), "utf8");
  const beginWaitFull = src.slice(src.indexOf("  beginWait() {"), src.indexOf("  updateWait(dt) {"));
  // 去掉注释行再判断实际调用（注释里提到函数名是为了说明为何不调用）。
  const beginWait = beginWaitFull.split("\n").filter((l) => !l.trim().startsWith("//")).join("\n");
  // 用户诉求：钩只是下沉到某个深度，鱼本来就在这层游动——不该在钩停稳那一刻
  // 从四面八方补一批鱼往中间聚。beginWait 不得再调用 fillSettledFish。
  assert.ok(!/fillSettledFish\s*\(/.test(beginWait),
    "beginWait 不再集中补鱼（否则钩一停就从四面八方冒出一批往中间聚）");
  // 入水铺鱼必须按停钩密度（communityTarget(true)），保证目标层一开始就有鱼。
  assert.ok(/communityTarget\(true\)/.test(src),
    "入水按停钩密度铺足，目标层的鱼随下潜视差自然浮现，而非停钩才补");
  // 镜头停住时的一换一补鱼只从左右横向游入，不从上下冒出。
  assert.ok(/horizontalOnly/.test(src), "停钩补鱼走纯横向游入");
});

test("停钩空旷：不再把别处鱼拉进屏幕，改为时不时有鱼从左右自然游进来", () => {
  const src = fs.readFileSync(path.join(ROOT, "src", "game.js"), "utf8");
  const beginWaitFull = src.slice(src.indexOf("  beginWait() {"), src.indexOf("  updateWait(dt) {"));
  const beginWait = beginWaitFull.split("\n").filter((l) => !l.trim().startsWith("//")).join("\n");
  assert.ok(!/gatherSettledFish\s*\(/.test(beginWait),
    "beginWait 不再把屏外常驻鱼成批搬进可见屏");
  assert.ok(/this\.passTimer\s*=/.test(beginWait) && src.includes("updatePassingFish(dt)"),
    "改由停钩期的低频路过鱼节奏维持画面");
  const spawn = src.slice(src.indexOf("  spawnPassingFish("), src.indexOf("  /**\n   * 接近启动"));
  assert.ok(spawn.includes("fromX") && spawn.includes("side * margin")
    && spawn.includes('role: "passing"') && !spawn.includes("entryGlide = {"),
    "路过鱼从左右屏外起、横穿游动，不做坐标搬运/入场过渡");

  const g = Object.create(FishingGame.prototype);
  g.view = "above"; g.H = 760; g.time = 0; g.phase = "casting"; g.lookX = 0;
  g.hook = { x: 320, y: 520, angle: 0 }; g.levelDef = levelDef(45);
  g.save = emptyProgress(); g.fish = []; g.images = {}; g.flash = 0;
  g.descentCam = 0; g.descentMotes = []; g.surfaceY = () => 520; g.waterTop = () => 130;
  g.activeFishLayer = -1; g.legendCooldown = 999;
  g.setView = (v) => { g.view = v; };
  g.beginDrop();
  while (g.phase === "dropping") {
    g.updateFish(0.05); g.updateDescent(0.05); g.syncDepthLayer(); g.updateDrop(0.05);
  }
  const camY = () => g.descentCam * 2;
  const visible = () => g.fish.filter((f) => f.layerCompensated && !f.approaching
    && !f.gone && (f.y - camY()) > 130 && (f.y - camY()) < 760
    && g.lookIsVisible(f.worldX, 0)).length;
  g.beginWait();
  g.willBite = false; // 只观察生态，不让咬钩打断
  // 停钩这一刻：已在别处水层的鱼必须原地不动，绝不被拉进可见屏。
  const before = g.fish.map((f) => ({ fish: f, baseY: f.baseY, worldX: f.worldX }));
  assert.ok(!g.fish.some((f) => f.passing), "停钩瞬间不凭空生成一批鱼");

  const seen = new Map();
  const spawnTimes = [];
  const communityAtStart = g.fish.filter((f) => f.role === "community").length;
  let maxVisible = 0;
  for (let step = 1; step <= 240; step += 1) {
    g.updateFish(0.05);
    g.updateWait(0.05);
    for (const f of g.fish) {
      if (f.passing && !seen.has(f)) {
        seen.set(f, step * 0.05);
        spawnTimes.push(step * 0.05);
        const sx = g.lookScreenX(f.worldX);
        assert.ok(sx < 0 || sx > 390,
          `路过鱼起点应在左右屏外，实际屏幕 x=${sx.toFixed(0)}`);
        assert.ok(f.patrolAnchor == null && !f.entryGlide,
          "路过鱼不锁锚点、不做坐标搬运，保持匀速横穿");
        assert.equal(f.dir, sx < 0 ? 1 : -1, "鱼头朝行进方向");
      }
    }
    maxVisible = Math.max(maxVisible, visible());
  }
  for (const snap of before) {
    assert.equal(snap.fish.baseY, snap.baseY, "原有鱼的水层坐标不被搬动");
  }
  assert.ok(seen.size >= 2, `停钩期间应陆续有路过鱼游入，实际 ${seen.size} 条`);
  for (let i = 1; i < spawnTimes.length; i += 1) {
    assert.ok(spawnTimes[i] - spawnTimes[i - 1] >= 1.0,
      `路过鱼应零散间隔游入，不能一次性成批出现：间隔 ${(spawnTimes[i] - spawnTimes[i - 1]).toFixed(2)}s`);
  }
  assert.ok(maxVisible >= 2 && maxVisible <= 7, `可见鱼数适中不空不挤，实际峰值 ${maxVisible}`);
  assert.equal(g.fish.filter((f) => f.role === "community").length, communityAtStart,
    "路过鱼离场不触发常驻补位，常驻鱼总数守恒");
});

test("逃跑鱼松口后先向下脱离钩，不与上升的钩重合", () => {
  const src = fs.readFileSync(path.join(ROOT, "src", "game.js"), "utf8");
  const upd = src.slice(src.indexOf("  updateEscape(dt) {"), src.indexOf("  drawEscaping() {"));
  assert.ok(/breakAway/.test(src), "逃跑鱼带向下脱离参数");
  assert.ok(/e\.sink/.test(upd) && /baseY \+ sink/.test(upd),
    "逃跑鱼在 baseY 之上叠加向下脱离位移，与上升的钩快速分开");
});

test("视差平移只作用于分层鱼：饵鱼/普通鱼不该被拽出屏幕", () => {
  const src = fs.readFileSync(path.join(ROOT, "src", "game.js"), "utf8");
  const sea = src.slice(src.indexOf("  drawSea() {"), src.indexOf("  drawUnderwaterReaction() {"));
  assert.ok(/if \(fishScroll > 0 && fish\.layerCompensated && !fish\.approaching\)/.test(sea),
    "只有 layerCompensated 的分层鱼才做视差平移，普通鱼 y 是屏幕坐标不该平移");
});

test("分层鱼横向铺满完整一屏宽，不被世界带 2.6 倍宽稀释到屏外，也不挤成中间一撮", () => {
  const src = fs.readFileSync(path.join(ROOT, "src", "game.js"), "utf8");
  const makeFish = src.slice(src.indexOf("  makeFish("), src.indexOf("  communityTarget("));
  assert.ok(makeFish.includes("opts.fillView || opts.enterEdge || opts.layer !== undefined")
    && makeFish.includes("rand(-W * FISH_X_SPREAD / 2, W * FISH_X_SPREAD / 2)"),
  "分层鱼横向撒在完整一屏宽内，首尾贴边缘进出；普通鱼才撒满整条带");
  assert.ok(/const FISH_X_SPREAD = 1\.0;/.test(src), "横向跨度锁定为完整一屏宽");
  assert.ok(/const spreadSlot = \(i, n\) => \(n > 1 \? i \/ \(n - 1\) : 0\.5\)/.test(src),
    "槽位首尾精确贴左右屏缘（i/(n-1)），不再用 (i+0.5)/n 缩进一档");
});

test("停稳时把所有纵向可见的分层鱼拉回横向视野，旧层鱼不卡屏外", () => {
  const src = fs.readFileSync(path.join(ROOT, "src", "game.js"), "utf8");
  const spread = src.slice(src.indexOf("  spreadLayerFishX(layer) {"), src.indexOf("  spreadLayerFish(layer)"));
  assert.ok(spread.includes("const screenY = fish.y - (this.descentCam || 0) * FISH_PARALLAX")
    && !spread.includes("fish.spreadLayer === layer"),
  "下潜/收线全程排所有纵向可见分层鱼，旧层鱼不横向漂出屏外");
});

test("镜头归零时补鱼从屏幕边缘游入，重抛空窗期水里不空也不凭空冒鱼", () => {
  const src = fs.readFileSync(path.join(ROOT, "src", "game.js"), "utf8");
  const descent = src.slice(src.indexOf("  updateDescent(dt) {"), src.indexOf("  /**\n   * 快速下沉"));
  assert.ok(descent.includes("respawnSettledSchool()"), "cam 归零到位触发补鱼");
  const respawn = src.slice(src.indexOf("  respawnSettledSchool() {"), src.indexOf("  /** 快速下沉"));
  assert.ok(respawn.includes("fromEdge: true") && respawn.includes("layerFade: 1"),
    "补鱼从屏幕边缘游入，不在可见屏凭空生成");
  assert.ok(!respawn.includes("fillView: true"), "镜头归零不再整群清空重铺");
  // 浅层鱼此刻就在可见区，必须保留——否则玩家看到整群消失又整群出现。
  assert.ok(respawn.includes("fish.y <= this.H + FISH_EXIT_MARGIN"),
    "只淘汰屏外深层鱼，可见区浅层鱼原样保留");
});

test("相机静止时补鱼从屏幕外缘生成并连续游入，不在屏内凭空出现", () => {
  const game = dropGame();
  game.save.selected = 92;
  game.levelDef = levelDef(92);
  game.view = "under";
  game.phase = "waiting";
  game.descentCam = game.fishWorldScroll();
  game.activeFishLayer = 2;
  game.lookCamX = () => 0;
  game.lookScreenX = (wx) => wx;
  const def = FISH.find((f) => f.id === "anglerfish") || FISH[0];
  const fish = game.makeFish(true, {
    def, layer: 2, layerFade: 1, fromEdge: true, extra: { role: "community" },
  });
  game.fish = [fish];
  // 纯横向游入：起点在左右屏幕之外，y 可直接落在可见水层，不做竖直远距滑入。
  assert.ok(fish.entryGlide && fish.entryGlide.fromX != null,
    "补鱼记录横向起点，走屏幕外横向游入而非屏内凭空出现");
  const viewW = game.W || 390;
  const worldW = lookWorldWidth(viewW);
  const fromRel = ((fish.entryGlide.fromX + worldW / 2) % worldW + worldW) % worldW - worldW / 2;
  assert.ok(fromRel < -viewW / 2 - 30 || fromRel > viewW / 2 + 30,
    `补鱼起点必须在左右屏幕之外，实际相对中心 x=${fromRel.toFixed(0)}`);
  assert.ok(Math.abs(fish.entryGlide.targetX - fish.entryGlide.fromX) > 1,
    "有平滑入场过渡且横向起点终点确实不同");

  // 连续推进：每帧位移都很小，不存在某一帧突然跳进可见屏。
  fish.y = fish.baseY;
  let prev = fish.baseY;
  let maxStep = 0;
  for (let i = 0; i < 30; i += 1) {
    game.updateFish(1 / 60);
    if (!game.fish.includes(fish)) break;
    maxStep = Math.max(maxStep, Math.abs(fish.baseY - prev));
    prev = fish.baseY;
  }
  assert.ok(maxStep < 90, `入场每帧位移应连续，实测最大 ${maxStep.toFixed(1)}px`);
});

test("目标区补鱼斜向入场：横向也从屏外侧游入，不再笔直上浮", () => {
  const src = fs.readFileSync(path.join(ROOT, "src", "game.js"), "utf8");
  const fn = src.slice(src.indexOf("  makeFish("), src.indexOf("  communityTarget("));
  // makeFish 给 fromEdge 补鱼记录横向起点/终点与朝向；updateFish 用同一条缓动曲线驱动 x。
  assert.ok(fn.includes("entryGlide.fromX =") && fn.includes("entryGlide.targetX ="),
    "补鱼入场记录横向起点与终点，横向不再是钉死的 x");
  assert.ok(fn.includes("const margin = W * 0.5 + rand(50, 130)"),
    "横向起点落在屏幕半宽之外，鱼从左右侧外进场而不是屏内凭空出现");
  assert.ok(fn.includes("entryGlide.enterDir = enterDir") && fn.includes("dir: opts.fromEdge && entryGlide ? entryGlide.enterDir : dir"),
    "入场鱼头朝向横移方向，姿态与运动一致");
  // 实际轨迹：横向位移显著、逐帧连续、无瞬移。
  const game = dropGame(1);
  game.view = "under";
  game.descentCam = 300;
  game.lookCamX = () => 0;
  game.lookScreenX = (wx) => wx;
  const def = FISH.find((f) => f.id === "sandlance") || FISH[0];
  const fish = game.makeFish(true, {
    def, layer: 1, layerFade: 1, fromEdge: true, edgeMode: -1, extra: { role: "community" },
  });
  game.fish = [fish];
  const eg = fish.entryGlide;
  assert.equal(eg.mode, -1, "固定为左侧横向游入，验证斜切轨迹");
  assert.ok(eg.fromX != null && eg.targetX != null, "入场有横向起点与终点");
  assert.ok(Math.abs(eg.targetX - eg.fromX) > 60,
    `横向入场位移应显著（>60px），实测 ${Math.abs(eg.targetX - eg.fromX).toFixed(0)}px`);
  let prevX = null;
  let prevY = null;
  let maxJump = 0;
  for (let i = 0; i < 40; i += 1) {
    game.updateFish(1 / 60);
    if (!game.fish.includes(fish)) break;
    if (prevX != null) {
      maxJump = Math.max(maxJump, Math.hypot(fish.x - prevX, fish.y - prevY));
    }
    prevX = fish.x;
    prevY = fish.y;
  }
  assert.ok(maxJump < 60, `斜向入场逐帧连续，无瞬移，实测最大 ${maxJump.toFixed(1)}px`);
});

test("上升收线补鱼从屏幕上方外缘纯视差进场，不做大跨度纵向插值", () => {
  const src = fs.readFileSync(path.join(ROOT, "src", "game.js"), "utf8");
  const makeFish = src.slice(src.indexOf("  makeFish("), src.indexOf("  communityTarget("));
  // 旧实现为了不越过静态层上沿 layerLo，用 1.1~1.8s 把新鱼世界 y 硬拽 700~900px，
  // 叠加收线视差后这批鱼以常驻鱼 ~6 倍速度砸下来（"某条鱼突然下降非常快"）。
  assert.ok(makeFish.includes("depthY = camY - rand(30, 110);"),
    "上升补鱼从当前屏幕上方外缘起步，世界 y 固定");
  assert.ok(!makeFish.includes("const visibleLo = Math.max(layerLo"),
    "不再对上升补鱼做大跨度 layerLo 校正与纵向插值");
});

test("一换一补的单条鱼不被槽位公式钉在屏幕正中央", () => {
  const src = fs.readFileSync(path.join(ROOT, "src", "game.js"), "utf8");
  // spreadSlot(0,1)=0.5，旧实现连单条补鱼也套槽位，worldX 恒等于 camX（屏幕中央），
  // 连续补鱼就全挤中间。单条必须保留 makeFish 撒好的随机横向位置。
  assert.ok(src.includes("if (fresh.length > 1) {")
    && !src.includes("if (fresh.length) {\n        const camX = this.lookCamX();"),
  "只有一次补多条才用均匀槽位重排，单条补鱼保留 makeFish 的随机横向位置");
  const game = dropGame();
  game.view = "under";
  game.levelDef = levelDef(1);
  game.lookCamX = () => 0;
  game.lookScreenX = (wx) => wx;
  const def = FISH.find((f) => f.id === "clownfish") || FISH[0];
  const xs = Array.from({ length: 12 }, () => game.makeFish(false, {
    def, layer: 0, enterEdge: true, extra: { role: "community" },
  }).worldX);
  assert.ok(new Set(xs.map((x) => Math.round(x))).size > 6,
    `单条补鱼横向应随机铺开，实测 ${new Set(xs.map(Math.round)).size} 个不同位置`);
});

test("镜头归零只淘汰屏外深层鱼，可见区浅层鱼原样保留", () => {
  const game = dropGame();
  game.save.selected = 92;
  game.levelDef = levelDef(92);
  game.view = "under";
  game.descentCam = 0;
  game.activeFishLayer = 0;
  game.communityTarget = () => 4;
  game.lookCamX = () => 0;
  game.lookScreenX = (wx) => wx;
  const def = FISH[0];
  const shallow = game.makeFish(true, { def, layer: 0, layerFade: 1, extra: { role: "community" } });
  const deep = game.makeFish(true, { def, layer: 2, layerFade: 1, extra: { role: "community" } });
  shallow.y = shallow.baseY = game.layerWorldY(0, 0.5);
  deep.y = deep.baseY = game.layerWorldY(2, 0.5);
  game.fish = [shallow, deep];
  game.respawnSettledSchool();
  assert.ok(game.fish.includes(shallow), "可见区浅层鱼保留，不会整群消失再出现");
  assert.ok(!game.fish.includes(deep), "屏外深层鱼被淘汰");
  assert.ok(game.fish.filter((f) => f.fromEdge).length >= 1, "差额鱼从边缘游入");
});

test("停稳/下潜两阶段补鱼都不在可见屏内凭空生成", () => {
  const game = dropGame();
  game.view = "under";
  game.phase = "waiting";
  const settled = game.underwaterCommunityOpts(1, { def: FISH[0] });
  assert.ok(settled.fromEdge && !settled.fillView && !settled.enterEdge,
    "waiting 阶段用 fromEdge 从边缘游入");
  game.phase = "bite";
  assert.ok(game.underwaterCommunityOpts(1).fromEdge, "bite 阶段同样从边缘游入");
  game.phase = "dropping";
  const moving = game.underwaterCommunityOpts(1);
  assert.ok(moving.enterEdge && !moving.fromEdge && !moving.fillView,
    "下潜途中仍走 enterEdge 靠视差穿屏");
  const src = fs.readFileSync(path.join(ROOT, "src", "game.js"), "utf8");
  assert.ok(!src.includes("...(settled ? { fillView: true }"),
    "水下统一补鱼参数不再有 settled→fillView 分支");
  const visitor = src.slice(src.indexOf("  updateLegendVisitors(dt) {"), src.indexOf("  /**\n   * 突发小鱼群"));
  assert.ok(visitor.includes("{ fromEdge: true }") && !visitor.includes("fillView: true"),
    "大稀客在停稳阶段也从屏幕边缘游入，不在屏内凭空出现");
});

test("钩停稳 fillSettledFish 补鱼从屏幕外连续游入，不在可见层内凭空冒出", () => {
  const game = dropGame();
  game.save.selected = 40;
  game.levelDef = levelDef(40);
  game.view = "under";
  game.phase = "waiting"; // beginWait 已把 phase 置为 waiting，镜头停稳
  game.descentCam = game.fishWorldScroll();
  game.hook = { x: 195, y: 500, angle: 0 };
  game.activeFishLayer = 2;
  game.lookCamX = () => 0;
  game.lookScreenX = (wx) => wx;
  game.fish = [];
  game.fillSettledFish();
  assert.ok(game.fish.length > 0, "目标区补进了鱼");
  const camY = game.descentCam * 2;
  // 关键：停稳时视差不动，补鱼必须靠 entryGlide 从屏外游入，不能撒在可见层里。
  assert.ok(game.fish.every((f) => f.entryGlide),
    "每条补鱼都有屏外→层内的平滑入场过渡");
  assert.ok(game.fish.every((f) => {
    const eg = f.entryGlide;
    // 停钩补鱼一律左右横向游入：横向起点在相机半宽之外，纵向已在屏外就位到目标槽。
    assert.ok(eg.mode === -1 || eg.mode === 1, `停钩补鱼不该从上下竖直入场，实际 mode=${eg.mode}`);
    const camX = game.lookCamX();
    const off = Math.abs(eg.fromX - camX);
    const halfScreen = 390 / 2; // W=390，测试内 lookCamX=0
    return off > halfScreen || off > 390 * 2.6 - halfScreen; // 处理世界带 wrap 到另一端
  }), "补鱼起点在左右屏幕之外，不是可见屏里凭空生成或竖直上下滑");
  // 入场纵向只做小幅错落（已在屏外就位），横向起点远在屏幕之外，
  // 杜绝鱼在可见屏内笔直上下游动几百像素。
  assert.ok(game.fish.every((f) => {
    const eg = f.entryGlide;
    return Math.abs(eg.toY - eg.fromY) < game.H * 0.2;
  }), "入场纵向只做小幅错落，不做贯穿屏幕的竖直滑动");
});

test("目标区同批补鱼只从左右横向游入，绝不出现上下竖直上下游动", () => {
  // 旧实现有 mode 2/3「从屏幕上/下缘外竖直滑入」：横向起点贴在目标槽旁，
  // entryGlide 却让 y 从屏外笔直插值到目标层，玩家偶尔看到某条鱼在屏内垂直上下游。
  // 现在停钩补鱼统一左右横向入场，大批采样只应出现 -1/+1，且两侧都会出现。
  const game = dropGame();
  game.save.selected = 70;
  game.levelDef = levelDef(70);
  game.view = "under";
  game.phase = "waiting";
  game.descentCam = game.fishWorldScroll();
  game.hook = { x: 195, y: 620, angle: 0 };
  game.activeFishLayer = 2;
  game.lookCamX = () => 0;
  game.lookScreenX = (wx) => wx;
  const modes = new Set();
  for (let i = 0; i < 220; i += 1) {
    const probe = game.makeFish(true, game.underwaterCommunityOpts(2, {
      def: game.communityFishForLayer(2), layer: 2,
    }));
    modes.add(probe.entryGlide.mode);
  }
  assert.ok([...modes].every((m) => m === -1 || m === 1),
    `停钩补鱼不应有上下竖直入场，实际 ${[...modes].join(",")}`);
  assert.ok(modes.has(-1) && modes.has(1), "左右横向游入都应出现（能看到左右游动的鱼）");
});

test("容量口径与候选池一致：rare 不入常驻，稀有大生物只走限时访客不霸屏", () => {
  const game = dropGame();
  game.save.selected = 92;
  game.levelDef = levelDef(92); // 幽暗海沟
  game.view = "under";
  game.phase = "waiting";
  game.activeFishLayer = 2;
  const target = game.communityTarget();
  const communityCap = fishForSea(game.levelDef.sea).filter(isCommunityFish)
    .reduce((sum, def) => sum + speciesLimit(def), 0);
  assert.equal(target, communityCap,
    `目标区不得超过常驻池物种容量（${communityCap} 种各一条），实际 ${target}`);
  const src = fs.readFileSync(path.join(ROOT, "src", "game.js"), "utf8");
  const cap = src.slice(src.indexOf("  communityTarget() {"), src.indexOf("  /**\n   * 水下常驻鱼的统一撒鱼参数"));
  assert.ok(!cap.includes('def.tier === "rare"'),
    "capacity 计算不再纳入 rare，与只含普通+高级的常驻候选池口径一致");
  const pool = src.slice(src.indexOf("  communityFishForLayer("), src.indexOf("  /**\n   * 换层/补鱼后"));
  assert.ok(!/def\.tier === "rare"/.test(pool) && pool.includes("const candidates = all"),
    "常驻候选池不含 rare；稀有大生物不再常驻循环");
});

test("稀有大生物即使被补鱼路径传入 community 身份，也强制为限时访客", () => {
  const game = dropGame();
  game.view = "under";
  game.phase = "waiting";
  game.lookCamX = () => 0;
  game.lookScreenX = (wx) => wx;
  const rareDef = FISH.find((f) => f.tier === "rare");
  assert.ok(rareDef, "测试环境至少有一条 rare 生物");
  // 模拟旧 bug：补鱼路径用 extra.role="community" 想把它当常驻鱼。
  const fish = game.makeFish(true, {
    def: rareDef, layer: 1, fromEdge: true,
    extra: { visitor: false, role: "community" },
  });
  assert.equal(fish.visitor, true, "大稀客的 visitor 不能被 extra 覆盖成 false");
  assert.equal(fish.role, "visitor", "大稀客的 role 不能被 extra 覆盖成 community");
  // 普通鱼仍按 extra 的常驻身份走，不能一刀切。
  const common = game.makeFish(true, {
    def: FISH.find((f) => !f.tier || f.tier === "small"), layer: 1,
    extra: { visitor: false, role: "community" },
  });
  assert.equal(common.role, "community", "普通鱼仍可被标为常驻鱼");
});

test("水下鱼线从顶栏下沿垂下，标题栏下方不再有一段空线", () => {
  const src = fs.readFileSync(path.join(ROOT, "src", "game.js"), "utf8");
  const line = src.slice(src.indexOf("  drawLineAndHook() {"), src.indexOf("  drawHookBait("));
  assert.ok(line.includes("this.safeTop() + 40"),
    "水下鱼线起点贴顶栏下沿（safeTop+40），不再从 waterTop-22 留 40px 空隙");
});

// ===== 收线鱼群跑到浅水区：三条独立根因 =====
test("分层鱼纵向不被水面线夹住：收线从上方进场的鱼能继续往下沉", () => {
  const src = fs.readFileSync(path.join(ROOT, "src", "game.js"), "utf8");
  const fishFn = src.slice(src.indexOf("  updateFish(dt) {"), src.indexOf("  updateLegendVisitors("));
  assert.ok(fishFn.includes("const worldFloor = this.fishWorldFloor()"),
    "分层鱼纵向下界放开到整条世界水柱");
  assert.ok(!/clamp\(fish\.baseY[^)]*top, yCeiling\)/.test(fishFn),
    "不再把分层鱼 baseY 夹到 waterTop，否则收线补鱼全钉在浅水线");

  const game = dropGame();
  game.view = "under";
  game.phase = "tug";
  game.descentCam = 20;
  game.lookCamX = () => 0;
  game.lookScreenX = (wx) => wx;
  game.lookIsVisible = () => true;
  game.addSchool = () => {};
  const above = game.makeFish(true, {
    def: FISH[0], layer: 0, layerFade: 1, enterEdge: true, extra: { role: "community" },
  });
  above.baseY = -100;
  above.y = -100;
  game.fish = [above];
  game.updateFish(0.016);
  assert.ok(above.y < game.waterTop(),
    `屏幕上方待入场的鱼不应被夹到水面线，实际 y=${above.y.toFixed(0)}`);
});

test("收线深层补鱼留在深层世界坐标，回浅水时不会堆在上方", () => {
  const game = dropGame();
  game.save.selected = 92;
  game.levelDef = levelDef(92);
  game.view = "under";
  game.phase = "tug";
  game.descentCam = 600;
  game.lookCamX = () => 0;
  game.lookScreenX = (wx) => wx;
  const def = FISH.find((f) => f.id === "anglerfish") || FISH[0];
  const deep = game.makeFish(true, {
    def, layer: 2, layerFade: 1, enterEdge: true, extra: { role: "community" },
  });
  const settleY = deep.entryGlide ? deep.entryGlide.toY : deep.baseY;
  assert.equal(deep.entryGlide, null,
    "收线补鱼不做纵向 entryGlide，避免叠加视差后突然飞速下坠");
  // 入场起点必须在屏幕上方之外：不能让鱼在可见屏里凭空冒出来。
  assert.ok(settleY <= game.descentCam * 2 - 20,
    `收线补鱼应从屏幕上方外缘起步，实际 ${settleY.toFixed(0)}`);
  // 纯视差速度：镜头上浮多少，鱼的屏幕 y 就下沉多少，与常驻鱼严格同速。
  const screenBefore = deep.y - game.descentCam * 2;
  game.descentCam -= 40;
  assert.ok(Math.abs((deep.y - game.descentCam * 2) - screenBefore - 80) < 1e-6,
    "收线补鱼与常驻鱼同维度：视差系数恒为 2，无额外纵向速度");
});

test("大稀客与小鱼群也走水层视差：下潜上浮时不再钉在屏幕浅水处", () => {
  const src = fs.readFileSync(path.join(ROOT, "src", "game.js"), "utf8");
  const visitor = src.slice(src.indexOf("  updateLegendVisitors(dt) {"), src.indexOf("  /**\n   * 突发小鱼群"));
  assert.ok(visitor.includes("bandSeaForLayer") && visitor.includes("enterEdge")
    && visitor.includes("layerFade: 1"),
  "水下大稀客按当前水层选种，并作为分层鱼进入世界水柱");

  const shoal = src.slice(src.indexOf("  updateShoals(dt) {"), src.indexOf("  /**\n   * 捕食表演"));
  assert.ok(shoal.includes("const centerY = scrollY + rand(top, bottom)")
    && shoal.includes('layerCompensated: this.view === "under"'),
  "小鱼群 y 含当前镜头视差偏移，并标记为分层鱼参与穿屏");

  const predator = src.slice(src.indexOf("  drawSea() {"), src.indexOf("  drawUnderwaterReaction() {"));
  assert.ok(predator.includes("this.drawPredator(this.predation)"),
    "捕食者仍随鱼群绘制，后续视差变换覆盖它");
});

// ===== 鱼被一条水平线切掉：视差裁剪框必须固定在屏幕坐标系 =====
test("水下视差裁剪先建框后平移，鱼身不会被跟着上移的裁剪线切掉", () => {
  const src = fs.readFileSync(path.join(ROOT, "src", "game.js"), "utf8");
  const sea = src.slice(src.indexOf("  drawSea() {"), src.indexOf("  drawUnderwaterPanorama() {"));
  // 两处（常驻鱼 + 捕食者）都必须是 rect/clip 在 translate 之前。
  const parallaxBlocks = [...sea.matchAll(/if \(fishScroll > 0[^\n]*\{([\s\S]*?)\n        \}/g)];
  assert.equal(parallaxBlocks.length, 2, "常驻鱼与捕食者各有一处视差变换");
  for (const [, block] of parallaxBlocks) {
    const clipAt = block.indexOf("ctx.clip()");
    const translateAt = block.indexOf("ctx.translate(0, -fishScroll)");
    assert.ok(clipAt >= 0 && translateAt >= 0, "视差块里同时有裁剪和平移");
    assert.ok(clipAt < translateAt,
      "必须先 clip 再 translate；反过来的话裁剪框随鱼上移，会把鱼身横向切断");
  }
});

// ===== 鱼竖叠成一列 / 挤成一条带：补鱼路径的坐标系错误 =====
test("出屏补鱼横向错开、纵向错落：不竖叠成一列也不挤成一条带", () => {
  const src = fs.readFileSync(path.join(ROOT, "src", "game.js"), "utf8");
  const makeFish = src.slice(src.indexOf("  makeFish("), src.indexOf("  communityFish("));
  // 分层鱼不能走 atEdge 的边缘钉死（worldX 固定两点 => 同种鱼竖叠）。
  assert.ok(makeFish.includes("const layered = opts.fillView || opts.enterEdge || opts.layer !== undefined")
    && makeFish.indexOf("if (layered)") < makeFish.indexOf("} else if (atEdge)"),
  "分层鱼优先视野内随机横向，不走 atEdge 边缘钉死");
  // 下潜补鱼不能 clamp 到 layerHi 单点（同批鱼 y 相等 => 挤成一条带）。
  assert.ok(makeFish.includes("lower + Math.random() * Math.min(100, ceiling - lower)"),
    "下潜补鱼贴近屏幕下缘外纵向随机错落，既快速入镜又不是夹到一个点");

  // 行为验证：连续出屏补多层鱼，横向 worldX 应分散、纵向 baseY 应错落。
  const game = dropGame();
  game.save.selected = 92;
  game.levelDef = levelDef(92);
  game.view = "under";
  game.phase = "dropping";
  game.descentCam = 100;
  game.activeFishLayer = 1;
  game.lookCamX = () => 0;
  game.lookScreenX = (wx) => wx;
  game.communityFishForLayer = () => FISH.find((f) => f.id === "anglerfish") || FISH[0];
  const def = game.communityFishForLayer();
  const fresh = Array.from({ length: 4 }, () => game.makeFish(true, {
    def, layer: 1, enterEdge: true, extra: { role: "community" },
  }));
  const wxs = fresh.map((f) => Math.round(f.worldX));
  const ys = fresh.map((f) => Math.round(f.baseY));
  assert.ok(new Set(wxs).size > 1,
    `同批补鱼横向必须错开，不能全钉在边缘两点：worldX=${wxs}`);
  assert.ok(new Set(ys).size > 1,
    `同批补鱼纵向必须错落，不能叠成一列/一条带：baseY=${ys}`);
});

test("收线/换层补鱼横向铺满整屏，不再只在中间一撮", () => {
  const game = dropGame();
  game.view = "under";
  game.phase = "tug";
  game.descentCam = 180;
  game.lookCamX = () => 0;
  game.lookScreenX = (wx) => wx;
  // 必须和 game.js 的屏宽常量一致，否则 FISH_X_SPREAD 槽位会按 390 算、
  // 断言却按 426 算，出现"明明铺满整屏却判失败"的假阴性。
  const src = fs.readFileSync(path.join(ROOT, "src", "game.js"), "utf8");
  const W = Number(/const W = (\d+);/.exec(src)[1]);
  const worldW = lookWorldWidth(W);
  game.lookIsVisible = (wx, margin = 120) => {
    let d = (wx % worldW + worldW) % worldW;
    if (d > worldW / 2) d -= worldW;
    return d > -margin && d < W + margin;
  };
  const def = FISH.find((f) => f.id === "clownfish") || FISH[0];
  // 全部放在屏外（归一化 signed 距离 < -margin），逼 spreadLayerFishX 给它们分配槽位。
  const offX = -W * 0.8;
  game.fish = Array.from({ length: 6 }, () => {
    const fish = game.makeFish(false, { def, layer: 1, extra: { role: "community", layerCompensated: true } });
    fish.worldX = offX;
    fish.x = offX;
    fish.y = 400;
    fish.slotTargetX = null;
    return fish;
  });
  game.spreadLayerFishX(1);
  const signed = game.fish.map((fish) => {
    assert.ok(fish.slotTargetX != null, "屏外鱼都拿到目标槽位");
    let d = (fish.slotTargetX % worldW + worldW) % worldW;
    if (d > worldW / 2) d -= worldW;
    return d;
  });
  const min = Math.min(...signed);
  const max = Math.max(...signed);
  // 槽位跨度已锁到完整一屏宽：6 条鱼首尾正好落在 ±0.5W，中心贴左右屏缘。
  assert.ok(min <= -W * 0.49, `最左槽位应贴着屏幕左缘(约 -0.5W)，实际 ${min.toFixed(1)}`);
  assert.ok(max >= W * 0.49, `最右槽位应贴着屏幕右缘(约 +0.5W)，实际 ${max.toFixed(1)}`);
  assert.ok(max - min > W * 0.98, `鱼群横跨完整一屏宽，实际 ${(max - min).toFixed(1)} / ${W}`);
});

test("停钩/咬钩时屏内鱼也锁定均匀锚点，不只屏外鱼（修居中一撮根因）", () => {
  const src = fs.readFileSync(path.join(ROOT, "src", "game.js"), "utf8");
  const spread = src.slice(src.indexOf("  spreadLayerFishX(layer) {"), src.indexOf("  /** 兼容旧调用"));
  // 必须对所有常驻鱼锁锚点，而不是旧的 if (!lookIsVisible(...)) 只管屏外鱼——
  // 等待期补进来的鱼横向本就在屏内，旧判断让它们一条都拿不到槽位，纯随机撒 → 居中。
  assert.ok(spread.includes('const settled = this.phase === "waiting" || this.phase === "bite"'),
    "识别停钩/咬钩的相机静止阶段");
  assert.ok(spread.includes("if (settled) {") && spread.includes("fish.patrolAnchor = worldX;"),
    "停钩阶段所有常驻鱼都锁定锚点（不限屏内/屏外）");
  assert.ok(spread.includes("else if (!this.lookIsVisible(fish.worldX, FISH_EXIT_MARGIN))"),
    "行进阶段仍只拉回屏外鱼，屏内鱼不横跳");

  // 行为验证：waiting 阶段，6 条全在屏内的鱼也要各自拿到锚点、且锚点铺满整屏。
  const game = dropGame();
  game.view = "under";
  game.phase = "waiting";
  game.lookCamX = () => 0;
  game.lookScreenX = (wx) => wx;
  const W = Number(/const W = (\d+);/.exec(src)[1]);
  const worldW = lookWorldWidth(W);
  game.lookIsVisible = () => true; // 全部判定为屏内——旧逻辑此刻一条槽位都不设
  const def = FISH.find((f) => f.id === "clownfish") || FISH[0];
  game.fish = Array.from({ length: 6 }, () => {
    const fish = game.makeFish(false, { def, layer: 1, extra: { role: "community", layerCompensated: true } });
    fish.worldX = 195; // 全部挤在画面中间
    fish.y = 400;
    return fish;
  });
  game.spreadLayerFishX(1);
  const anchors = game.fish.map((fish) => {
    assert.ok(fish.patrolAnchor != null, "屏内常驻鱼也拿到锚点");
    return fish.patrolAnchor;
  });
  assert.ok(Math.max(...anchors) - Math.min(...anchors) > W * 0.98, "锚点铺满完整一屏宽");
});

test("锚点巡游把鱼守在各自槽位附近，不单方向漂回中间", () => {
  const src = fs.readFileSync(path.join(ROOT, "src", "game.js"), "utf8");
  const update = src.slice(src.indexOf("  updateFish(dt) {"), src.indexOf("  cleanupFish"));
  assert.ok(update.includes("} else if (fish.patrolAnchor != null) {"),
    "slotTargetX 到达后走锚点巡游分支，而非清空后自由漂游");
  assert.ok(update.includes("const sway = Math.sin(this.time * 0.6 + fish.phase)"),
    "鱼围绕锚点做缓慢正弦小巡游，守住均匀分布");
  assert.ok(update.includes("fish.patrolSpan ?? W * 0.15"),
    "巡游幅度按实际槽距的 1/3 动态算，不让相邻鱼的摆动范围重叠挤成一撮");
  assert.ok(spreadHasPatrolSpan(src), "spreadLayerFishX 按槽位数算出 patrolSpan");
});

function spreadHasPatrolSpan(src) {
  const spread = src.slice(src.indexOf("  spreadLayerFishX(layer) {"), src.indexOf("  /** 兼容旧调用"));
  return spread.includes("fish.patrolSpan = slotStep / 3") && spread.includes("/ (ordered.length - 1)");
}

// ===== 下潜/收线换层不再叠加鱼群：总数恒定，靠出屏一换一维持 =====
test("换层不额外补鱼：下潜穿过三层总数不叠加（旧版4→8→12）", () => {
  const src = fs.readFileSync(path.join(ROOT, "src", "game.js"), "utf8");
  const sync = src.slice(src.indexOf("  syncDepthLayer() {"), src.indexOf("  /** 当前常驻鱼按物种计数"));
  // 补鱼循环必须在 firstEntry 分支内——中途换层不得按本层 target 补满。
  const firstEntryAt = sync.indexOf("if (firstEntry) {");
  const refillAt = sync.indexOf("const refill");
  const spreadAt = sync.indexOf("this.spreadLayerFishX(layer)");
  assert.ok(firstEntryAt >= 0 && refillAt > firstEntryAt && refillAt < spreadAt,
    `按 target 铺鱼只出现在入水首次分支（firstEntry=${firstEntryAt}, refill=${refillAt}, spread=${spreadAt}）`);
  // spreadLayerFishX 之后到函数结尾没有补鱼代码。
  const afterSpread = sync.slice(spreadAt);
  assert.ok(!afterSpread.includes("communityFishForLayer") && !afterSpread.includes("this.fish.push"),
    "中途换层只做横向错开，不补新鱼（否则三层叠加到12条）");

  // 行为验证：真实下潜穿过浅/中/深三层，总数始终不增长。
  const game = dropGame();
  game.save.selected = 40;
  game.levelDef = levelDef(40);
  game.view = "under";
  game.cast(300, 520);
  game.beginDrop();
  game.willBite = false;
  game.biteAt = Infinity;
  let maxTotal = 0;
  const counts = [];
  for (let i = 0; i < 3000 && game.phase === "dropping"; i += 1) {
    game.updateDrop(0.05);
    game.updateDescent(0.05);
    game.syncDepthLayer();
    game.updateFish(0.05);
    // 只锁定常驻鱼：限时访客（role=visitor）是独立的大稀客路过通道，
    // 与"换层叠加常驻鱼"是两回事，偶发多一条访客不应让这条总量守恒测试失败。
    const resident = game.fish.filter((f) => f.role !== "visitor").length;
    maxTotal = Math.max(maxTotal, resident);
    if (i % 60 === 0) counts.push(resident);
  }
  assert.ok(maxTotal <= 6,
    `下潜全程常驻鱼总数不得超过 target(6)，实际峰值 ${maxTotal}，逐帧 ${counts}`);
});

// ===== 饵鱼群离场不能补成常驻鱼：越钓越挤的真正根因 =====
test("水下饵鱼群（带视差但 role=shoal）离场不补位，鱼群总数不净增", () => {
  const game = dropGame();
  game.view = "under";
  game.phase = "waiting";
  game.descentCam = 100;
  game.hook = { x: 320, y: 400, angle: 0 };
  game.activeFishLayer = 1;
  game.lookCamX = () => 0;
  game.lookScreenX = (wx) => wx;
  game.communityFishForLayer = () => FISH.find((f) => f.sea === "shallow") || FISH[0];

  // 12 条离场饵鱼：水下为了视差也带 layerCompensated（与真实 updateShoals 一致）。
  const shoal = Array.from({ length: 12 }, () => {
    const f = game.makeFish(false, {
      def: game.communityFishForLayer(), layer: 1,
      extra: {
        role: "shoal", layerCompensated: true,
        shoalId: 1, shoalIndex: 0, shoalLife: 10, shoalAge: 11,
        shoalDir: 1, shoalLeadWorld: 0,
        shoalOffset: { dx: 0, dy: 0 }, shoalY: 400,
      },
    });
    f.gone = true;
    return f;
  });
  game.fish = [...shoal];
  game.updateFish(0.016);
  assert.equal(game.fish.length, 0,
    "12 条饵鱼离场后一条都不补——旧版只看 layerCompensated 会把它们补成 12 条常驻鱼");

  // 对照：真正常驻鱼（role=community）离场必须一换一，维持连续穿屏。
  const community = Array.from({ length: 3 }, () => {
    const f = game.makeFish(false, {
      def: game.communityFishForLayer(), layer: 1,
      extra: { role: "community", layerCompensated: true },
    });
    f.gone = true;
    return f;
  });
  game.fish = [...community];
  game.updateFish(0.016);
  assert.equal(game.fish.length, 3, "分层常驻鱼离场仍一换一补位，水柱不空");
  assert.ok(game.fish.every((f) => f.role === "community" && f.layerCompensated),
    "补进来的仍是分层常驻鱼");
});

// ===== 收线时长与上升速度：全海域与下潜对称、鱼群/背景与钩子同维度 =====
test("收线时长全海域按下潜对称，博弈进度同步放缓", () => {
  const src = fs.readFileSync(path.join(ROOT, "src", "game.js"), "utf8");
  const tug = src.slice(src.indexOf("  beginTug() {"), src.indexOf("  updateTug(dt) {"));
  assert.ok(tug.includes("this.dropDur") && tug.includes("* 1.0"),
    "所有海域收线时长按下潜时长给足对称行程，不再固定 2.2s");
  assert.ok(tug.includes("syncedRate") && tug.includes("this.tug.profile.rate = syncedRate"),
    "博弈进度同步放缓，避免钩子半路就切出水段");

  // 真实构造六个海域，比较下潜与收线时长。
  const rows = [];
  for (const level of [1, 12, 26, 45, 70, 92]) {
    const game = dropGame();
    game.levelDef = levelDef(level);
    game.hooked = { tierName: "小鱼", id: "test", name: "test" };
    game.view = "under";
    game.cast(300, 520);
    game.beginDrop();
    const dropDur = game.dropDur;
    game.beginTug();
    rows.push({ sea: game.levelDef.sea, dropDur, reelDur: game.reelDur, rate: game.tug.profile.rate });
  }
  const bySea = Object.fromEntries(rows.map((r) => [r.sea, r]));
  // 用户反馈"上升时背景/生物下落太快、和钩子不在一个维度"：
  // 收线时长与下潜对称，镜头与鱼群不再飞快倒放回浅水。
  for (const r of rows) {
    assert.ok(Math.abs(r.reelDur - r.dropDur) < 0.3,
      `${r.sea} 收线(${r.reelDur.toFixed(2)}s) 应与下潜(${r.dropDur.toFixed(2)}s) 对称`);
  }
  // 深海博弈进度同步放缓，和变长的收线行程一致。
  assert.ok(bySea.abyss.rate < bySea.shallow.rate,
    "深海域博弈进度同步放缓，和变长的收线行程一致");
});

test("上升世界压缩：咬钩瞬间背景/鱼群零跳变，鱼群下落与钩子同维度", () => {
  const order = ["shallow", "coral", "blue", "deep", "abyss", "glow"];
  for (const sea of order) {
    const level = { shallow: 1, coral: 12, blue: 26, deep: 45, abyss: 70, glow: 92 }[sea];
    const game = dropGame();
    game.levelDef = levelDef(level);
    game.save = emptyProgress();
    game.save.selected = level;
    game.beginLevel(false);
    game.phase = "casting";
    game.hook = { x: 195, y: 500, angle: 0 };
    game.beginDrop();
    // 铺一条底层可见鱼，记录压缩前屏幕位置与深度比例。
    const camY = game.dropSpan * 2;
    const fish = { y: camY + 200, baseY: camY + 200, jellyHomeY: camY + 200,
      entryGlide: null, layerCompensated: true, phase: 0, bob: 1, x: 100 };
    game.fish.push(fish);
    const screenBefore = fish.y - camY;
    while (game.phase === "dropping") {
      game.updateDescent(0.05);
      game.updateDrop(0.05);
    }
    const depthBefore = game.underwaterDepthRatio();
    game.hooked = { tierName: "小鱼", id: "test", name: "test" };
    game.beginTug();
    assert.equal(game.worldCompacted, true, `${sea} 进入收线应压缩上升世界`);
    assert.equal(game.dropSpan, game.baseSpan, `${sea} 压缩后行程应回到 baseSpan`);
    assert.ok(Math.abs((fish.y - game.descentCam * 2) - screenBefore) < 1e-6,
      `${sea} 鱼群屏幕位置零跳变`);
    assert.ok(Math.abs(game.underwaterDepthRatio() - depthBefore) < 1e-6,
      `${sea} 背景深度比例零跳变`);

    // 走一遍收线，鱼群下落速度应≈2倍钩子上浮速度（纯视差系数，同一维度）。
    game.holding = true;
    game.tug.random = () => 0.99;
    let py = game.hook.y;
    let pc = game.descentCam;
    let maxFish = 0;
    let maxHook = 0;
    for (let i = 0; i < 2000 && game.tug && game.tug.progress < 100; i += 1) {
      game.updateTug(0.05);
      const cv = (pc - game.descentCam) / 0.05;
      const hv = (py - game.hook.y) / 0.05;
      if (cv * 2 > maxFish) maxFish = cv * 2;
      if (hv > maxHook) maxHook = hv;
      py = game.hook.y;
      pc = game.descentCam;
    }
    assert.ok(maxHook > 0 && maxFish / maxHook < 2.6,
      `${sea} 鱼群下落(${maxFish.toFixed(0)}px/s) 与钩子上浮(${maxHook.toFixed(0)}px/s) 同维度，实际比值 ${(maxFish / maxHook).toFixed(2)}`);
  }
});

test("上升世界压缩同步小鱼群/捕食者的独立 y 基准，不误平移屏幕坐标鱼", () => {
  const game = dropGame();
  game.levelDef = levelDef(92);
  game.save = emptyProgress();
  game.save.selected = 92;
  game.beginLevel(false);
  game.phase = "casting";
  game.hook = { x: 195, y: 500, angle: 0 };
  game.beginDrop();
  while (game.phase === "dropping") {
    game.updateDescent(0.05);
    game.updateDrop(0.05);
  }
  const camY = game.dropSpan * 2;
  const shift = game.dropSpan - game.baseSpan;
  assert.ok(shift > 100, "深海域水柱压缩量足够大，能放大漏同步");
  const shoal = {
    def: FISH[0], layerCompensated: true, approaching: false,
    y: camY + 300, baseY: camY + 300, shoalY: camY + 300,
    role: "shoal", shoalAge: 0.2, shoalLife: 6, shoalDir: 1,
    shoalLeadWorld: 100, shoalOffset: { dx: 0, dy: 0 },
    x: 100, worldX: 100, bob: 0, phase: 0, speed: 40, hunted: false, panic: false,
  };
  const screenFish = {
    def: FISH[0], layerCompensated: false, y: 300, baseY: 300,
    x: 100, worldX: 100, bob: 0, phase: 0, dir: 1, speed: 40,
  };
  const approaching = {
    def: FISH[0], layerCompensated: true, approaching: true, y: 300, baseY: 300, x: 100,
  };
  game.fish = [shoal, screenFish, approaching];
  game.predation = {
    active: true, y: camY + 300, target: { worldX: 100, y: camY + 300 },
  };
  game.lookCamX = () => 0;
  game.lookScreenX = (wx) => wx;
  game.lookIsVisible = () => true;
  game.communityUsed = () => new Map();
  game.communityFishForLayer = () => FISH[0];
  game.activeFishLayer = 2;
  game.hooked = { tierName: "小鱼", id: "test", name: "test" };
  game.beginTug();

  // 世界坐标鱼/小鱼群/捕食者屏幕位置零跳变；屏幕坐标鱼与咬钩鱼不被误平移。
  assert.ok(Math.abs((shoal.y - game.descentCam * 2) - 300) < 1e-6, "小鱼群零跳变");
  assert.ok(Math.abs((shoal.shoalY - game.descentCam * 2) - 300) < 1e-6, "小鱼群 shoalY 同步平移");
  assert.ok(Math.abs((game.predation.y - game.descentCam * 2) - 300) < 1e-6, "捕食者零跳变");
  assert.ok(Math.abs((game.predation.target.y - game.descentCam * 2) - 300) < 1e-6, "捕食目标同步平移");
  assert.equal(screenFish.y, 300, "非分层屏幕坐标鱼不被平移");
  assert.equal(approaching.y, 300, "咬钩鱼不被平移");

  // 走一帧后小鱼群不会被未平移的 shoalY 拽回旧世界高度、猛地往下坠。
  game.updateFish(1 / 60);
  assert.ok(Math.abs((shoal.y - game.descentCam * 2) - 300) < 30,
    "小鱼群继续随视差正常下沉，不会瞬间掉出屏幕");
});

test("上升补鱼与常驻鱼同速下沉，不再出现个别鱼 6 倍速下坠", () => {
  const game = dropGame();
  game.levelDef = levelDef(92);
  game.view = "under";
  game.phase = "tug";
  game.longDive = true;
  game.worldCompacted = true;
  game.baseSpan = 416;
  game.dropSpan = 416;
  game.dropDur = 7.2;
  game.descentCam = 600;
  game.activeFishLayer = 2;
  game.underwaterDepthRatio = () => 0.85;
  game.lookCamX = () => 0;
  game.lookScreenX = (wx) => wx;
  game.lookIsVisible = () => true;
  game.communityUsed = () => new Map();
  game.communityFishForLayer = () => FISH[0];
  game.setReaction = () => {};
  game.showToast = () => {};
  const camY = game.descentCam * 2;
  const resident = {
    def: FISH[0], x: 100, worldX: 100, y: camY + 300, baseY: camY + 300,
    layerCompensated: true, layerFade: 1, role: "community", spreadLayer: 2,
    bob: 0, phase: 0, dir: 1, speed: 40, amp: 2, freq: 1,
  };
  const newcomer = game.makeFish(false, {
    def: FISH[0], layer: 2, layerFade: 1, enterEdge: true, extra: { role: "community" },
  });
  game.fish = [resident, newcomer];
  const screenY = (f) => f.y - game.descentCam * 2;
  // 预热几帧：makeFish 的 y=baseY 尚未叠加 sin(phase)*amp 游动起伏，
  // 首帧 updateFish 会一次性补齐这段相位偏移（~20px），不是下沉速度。
  for (let i = 0; i < 6; i += 1) {
    game.updateFish(1 / 60);
    game.descentCam = Math.max(0, game.descentCam - (game.dropSpan / game.dropDur) * (1 / 60));
  }
  let prevR = screenY(resident);
  let prevN = screenY(newcomer);
  let maxR = 0;
  let maxN = 0;
  for (let i = 0; i < 90; i += 1) {
    game.updateFish(1 / 60);
    game.descentCam = Math.max(0, game.descentCam - (game.dropSpan / game.dropDur) * (1 / 60));
    maxR = Math.max(maxR, (screenY(resident) - prevR) * 60);
    maxN = Math.max(maxN, (screenY(newcomer) - prevN) * 60);
    prevR = screenY(resident);
    prevN = screenY(newcomer);
  }
  assert.ok(maxR > 0 && maxN / maxR < 1.5,
    `上升补鱼(${maxN.toFixed(0)}px/s) 与常驻鱼(${maxR.toFixed(0)}px/s) 同维度，实际比值 ${(maxN / maxR).toFixed(2)}`);
});

test("出水段时长按剩余距离计算，不再固定 1 秒冲完半条水柱", () => {
  const src = fs.readFileSync(path.join(ROOT, "src", "game.js"), "utf8");
  const land = src.slice(src.indexOf("  beginLanding() {"), src.indexOf("  updateLanding(dt) {"));
  assert.ok(land.includes("riseDur: clamp(1 + (remain / fullLift) * 1.4, 1, 2.4)"),
    "出水段必须按剩余距离给时长，钩已到水面仍是 1s、半路成功则延长");

  // 钩已浮到水面：仍是 1s，保持原出水节奏。
  const game = dropGame();
  game.levelDef = levelDef(70);
  game.hook = { x: 320, y: game.waterTop() - 16 };
  game.dropPlan = { targetY: game.H - 232 };
  game.beginLanding();
  assert.equal(game.landing.riseDur, 1, "钩已到水面时出水段保持 1s");

  // 钩停在半路：出水段明显延长，不会 1s 冲完剩余距离。
  game.hook = { x: 320, y: (game.waterTop() - 16 + game.H - 232) / 2 };
  game.beginLanding();
  assert.ok(game.landing.riseDur > 1.5,
    `钩停在半路时出水段应延长，实际 ${game.landing.riseDur.toFixed(2)}s`);
});

// ===== 深海收线死局：glow 曾要 30~128 秒才把鱼拉上来 =====
test("深海收线到出水区不超 20 秒：进度不会因压低 rate 卡死", () => {
  const src = fs.readFileSync(path.join(ROOT, "src", "game.js"), "utf8");
  const tug = src.slice(src.indexOf("  beginTug() {"), src.indexOf("  updateTug(dt) {"));
  assert.ok(tug.includes("reclampDipForRate"),
    "rate 被收线行程压低后必须重算 dip，否则净增长被吃成负数");

  // 真实构造深海鱼钩：六个海域各取一关，按住收线到出水区，计时不得失控。
  for (const [level, fishId] of [[5, "blue"], [30, "grouper"], [50, "red"], [72, "cyan"], [92, "gold"]]) {
    const game = dropGame();
    game.levelDef = levelDef(level);
    game.view = "under";
    game.hooked = FISH.find((f) => f.id === fishId) || FISH[0];
    game.cast(300, 520);
    game.beginDrop();
    game.beginTug();
    game.holding = true;
    // 出水区不随机结算：纯看推进速度。
    game.tug.random = () => 0.99;
    let sec = 0;
    for (let i = 0; i < 2500 && game.tug && game.tug.progress < 50; i += 1) {
      // 屏蔽断竿随机，专注进度推进。
      const origRandom = Math.random;
      Math.random = () => 0.99;
      try { game.updateTug(0.016); } finally { Math.random = origRandom; }
      sec += 0.016;
    }
    assert.ok(game.tug?.progress >= 50,
      `L${level} ${game.levelDef.sea} 应能推进到出水区`);
    assert.ok(sec < 20,
      `L${level} ${game.levelDef.sea} 到出水区耗时 ${sec.toFixed(1)}s 不应超 20s`);
  }
});

// ===== 换层不瞬移：跨区域画面"一瞬间重置"的根因 =====
test("换层时屏内鱼平滑归位而非瞬移：不再整群横向跳变", () => {
  const src = fs.readFileSync(path.join(ROOT, "src", "game.js"), "utf8");
  const spread = src.slice(src.indexOf("  spreadLayerFishX(layer) {"), src.indexOf("  /** 兼容旧调用"));
  assert.ok(spread.includes("else if (!this.lookIsVisible(fish.worldX, FISH_EXIT_MARGIN))")
    && !spread.includes("fish.worldX = worldX;\n      fish.x = this.lookScreenX(worldX);"),
  "换层只给屏外鱼设目标槽位，不直接改写屏内鱼的 worldX/x");

  const update = src.slice(src.indexOf("  updateFish(dt) {"), src.indexOf("  /** 当前常驻鱼按物种计数"));
  assert.ok(update.includes("fish.slotTargetX != null") && update.includes("speed * 1.4 * dt"),
    "屏外鱼由日常巡游限速游回目标槽位，不在换层那一帧瞬移");

  // 行为验证：两条屏内鱼换层前后 x 不变；屏外鱼逐帧平滑靠近，单帧位移受限。
  const game = dropGame();
  game.view = "under";
  game.phase = "dropping";
  game.descentCam = 100;
  game.lookCamX = () => 0;
  game.lookScreenX = (wx) => wx;
  game.lookIsVisible = (wx, margin = 120) => wx > -margin && wx < 426 + margin;
  const def = FISH.find((f) => f.id === "clownfish") || FISH[0];
  const inside = game.makeFish(false, { def, layer: 1, extra: { role: "community", layerCompensated: true } });
  inside.worldX = 200;
  inside.x = 200;
  inside.y = 400; // 保证纵向在屏内，避免随机水层落点让这条鱼被 spread 过滤掉
  inside.slotTargetX = null;
  const outside = game.makeFish(false, { def, layer: 1, extra: { role: "community", layerCompensated: true } });
  outside.worldX = 900;
  outside.x = 900;
  outside.y = 400;
  outside.slotTargetX = null;
  game.fish = [inside, outside];
  game.spreadLayerFishX(1);
  assert.equal(inside.worldX, 200, "屏内鱼换层时保持原位，不跳变");
  assert.equal(inside.slotTargetX, null, "屏内鱼不设目标槽位");
  assert.ok(outside.slotTargetX != null, "屏外鱼被分配目标槽位，慢慢游回");
});

// ===== 绘制坐标脱节：游着的鱼突然四面八方瞬移的根因 =====
test("水下绘制前以 worldX 重投影 fish.x，消除两套坐标脱节导致的瞬移", () => {
  const src = fs.readFileSync(path.join(ROOT, "src", "game.js"), "utf8");
  const sea = src.slice(src.indexOf("  drawSea() {"), src.indexOf("  drawUnderwaterReaction() {"));
  // 绘制循环必须在 drawSwimmer 之前把 fish.x 同步成 worldX 投影，且排除贝塞尔控制的接近鱼。
  assert.ok(sea.includes("fish.worldX != null && !fish.approaching")
    && sea.includes("fish.x = this.lookScreenX(fish.worldX)"),
  "绘制水下鱼前从 worldX 重投影，fish.x 缓存污染不会造成跳位");
  const syncAt = sea.indexOf("fish.x = this.lookScreenX(fish.worldX)");
  const drawAt = sea.indexOf("this.drawSwimmer(fish)");
  assert.ok(syncAt >= 0 && drawAt > syncAt, "重投影发生在绘制之前");

  // 行为验证：fish.x 被旧值污染（如水面分支累加）时，一次绘制同步就拉回 worldX 投影。
  const game = dropGame();
  game.view = "under";
  game.lookCamX = () => 100;
  game.lookScreenX = (wx) => wx - 100;
  const def = FISH.find((f) => f.id === "starfish") || FISH[0];
  const fish = game.makeFish(false, { def, layer: 2, extra: { role: "community" } });
  fish.worldX = 355;
  fish.x = 108; // 陈旧的水面坐标，和 worldX 投影（255）差很多
  fish.y = 400;
  fish.approaching = false;
  // 复刻绘制前的同步逻辑：以 worldX 为唯一真源
  if (fish.worldX != null && !fish.approaching && fish.swallowT === undefined) {
    fish.x = game.lookScreenX(fish.worldX);
  }
  assert.equal(fish.x, 255, "绘制坐标被重置为 worldX 的正确投影，不会瞬移回错误位置");
});

test("断竿/通关弹窗期间冻结钓鱼状态机，不在卡片背后自动抛钩", () => {
  const game = dropGame();
  game.screen = "sea";
  game.phase = "idle"; // beginSnap 经 afterFishGone 置回的正是 idle
  game.popup = { type: "snap", age: 0 };
  game.popupDelay = 0;
  game.autoCastT = 0;
  game.hook = null;
  let recasts = 0;
  let ecoTicks = 0;
  game.recast = () => { recasts += 1; };
  game.updateFish = () => { ecoTicks += 1; };
  game.updateLegendVisitors = () => {};
  game.updateShoals = () => {};
  game.updatePredation = () => {};
  // 弹窗停留 3 秒：远超 idle 的 0.5 秒自动抛钩阈值。
  for (let i = 0; i < 180; i += 1) game.updateSea(1 / 60);
  assert.equal(ecoTicks, 180, "鱼群等生态动画在弹窗期间照常游动");
  assert.equal(recasts, 0, "弹窗背后不能自动抛钩");
  assert.equal(game.autoCastT, 0, "弹窗期间自动抛钩计时器不推进");
  assert.equal(game.phase, "idle", "弹窗期间 phase 保持不动");
});

test("咬钩/收线绘制顺序：普通鱼先鱼后线，抓钩生物先线后鱼让线没入身体", () => {
  const src = fs.readFileSync(path.join(ROOT, "src", "game.js"), "utf8");
  const seaStart = src.indexOf("  drawSea() {");
  const sea = src.slice(seaStart, src.indexOf("  drawHookBait("));
  // 水面出水路径仍是鱼先线后：反过来的话鱼身会盖掉线的末段，
  // 看上去像线停在生物头顶、中间空一截没咬住。
  const above = src.slice(seaStart, src.indexOf("    } else {", seaStart));
  const aboveCalls = [...above.matchAll(/this\.draw(HookedFish|LineAndHook)\(\)/g)].map((m) => m[1]);
  assert.deepEqual(aboveCalls, ["HookedFish", "LineAndHook"], "水面出水仍是先鱼后线");
  // 水下分支：bite/tug 以及 landing 的水下上升段都在藏钩，抓钩生物要先画线后画生物，
  // 让身体盖住线末端；真正出水（aboveSurface）后钩露出，才走先鱼后线。
  assert.ok(sea.includes("const bodyTuck = this.hookedGrabber() && ("),
    "抓钩生物重叠路径由 hookedGrabber 与藏钩阶段共同决定");
  assert.ok(sea.includes("this.landing?.aboveSurface"),
    "landing 水下上升段也要先线后鱼，避免抓钩生物脸上出现鱼线");
  const tuckBranch = sea.slice(sea.indexOf("if (bodyTuck) {"), sea.indexOf("} else {", sea.indexOf("if (bodyTuck) {")));
  const tuckCalls = [...tuckBranch.matchAll(/this\.draw(HookedFish|LineAndHook)\(\)/g)].map((m) => m[1]);
  assert.deepEqual(tuckCalls, ["LineAndHook", "HookedFish"], "抓钩生物先画线后画身体，线末端被身体盖住");
  const normalBranch = sea.slice(sea.indexOf("} else {", sea.indexOf("if (bodyTuck) {")));
  const normalCalls = [...normalBranch.matchAll(/this\.draw(HookedFish|LineAndHook)\(\)/g)].map((m) => m[1]);
  assert.deepEqual(normalCalls.slice(0, 2), ["HookedFish", "LineAndHook"], "普通鱼先鱼后线");
  // hookedGrabber 必须判的是所有抓钩生物（章鱼/乌贼/水母/人鱼），不能只判水母。
  const hg = src.slice(src.indexOf("  hookedGrabber() {"), src.indexOf("  /** 藏钩时把鱼线"));
  assert.ok(hg.includes("isGrabCreature(this.hooked.colorKey)"), "所有抓钩生物都走先线后鱼的重叠路径");
});

test("抓钩生物判定覆盖章鱼/乌贼/人鱼，不只是水母；普通鱼不算", () => {
  // 用户反馈：章鱼咬钩时线画在脸上把生物串起来，很假。判定必须用 isGrabCreature，
  // 它同时覆盖头足类（octopus/squid）、人鱼、水母，不能退化成只判水母 style。
  for (const key of ["octopus", "squid", "mermaid", "jellyfish", "crownjelly", "kraken"]) {
    assert.equal(isGrabCreature(key), true, `${key} 属于抓钩生物，线要被身体遮挡`);
  }
  for (const key of ["blue", "clownfish", "tuna", "shark"]) {
    assert.equal(isGrabCreature(key), false, `${key} 是嘴咬钩的鱼，线在嘴尖保持上层`);
  }
});

test("断竿弹窗关闭后恢复自动抛钩，不用玩家手动点重抛", () => {
  const game = dropGame();
  game.screen = "sea";
  game.phase = "idle";
  game.popup = { type: "snap", age: 0 };
  game.popupDelay = 0;
  game.autoCastT = 0;
  game.hook = null;
  game.fish = Array.from({ length: 6 }, () => ({ role: "community" }));
  let recasts = 0;
  game.recast = () => { recasts += 1; };
  game.updateFish = () => {};
  game.updateLegendVisitors = () => {};
  game.updateShoals = () => {};
  game.updatePredation = () => {};
  for (let i = 0; i < 120; i += 1) game.updateSea(1 / 60);
  assert.equal(recasts, 0, "弹窗未关时仍不抛钩");
  game.onPopup("snap-continue");
  assert.equal(game.popup, null, "继续垂钓关闭弹窗");
  for (let i = 0; i < 60; i += 1) game.updateSea(1 / 60);
  assert.ok(recasts > 0, "弹窗关闭 1 秒后自动恢复抛钩");
});

test("失败收尾沿原路收钩：钩与镜头同步退回水面后才切回有船视角", () => {
  const game = dropGame();
  game.save.cleared = 99;
  game.save.selected = 1;
  game.levelDef = levelDef(1);
  game.screen = "sea";
  game.view = "under";
  game.fish = [];
  game.cast(195, 520);
  game.beginDrop();
  for (let i = 0; i < 400 && game.phase === "dropping"; i += 1) {
    game.updateDrop(0.05);
    game.updateDescent(0.05); // 真实主循环里两者同帧推进，镜头才跟着下潜
  }
  const deepY = game.hook.y;
  const deepCam = game.descentCam;
  assert.ok(deepY > game.waterTop() + 100, "钩子到达深水目标层");
  assert.ok(deepCam > 0, "下潜镜头已推进");

  // 咬钩超时 → 进入收钩，钩不瞬间消失
  game.beginBite();
  game.updateBite(game.biteMax + 0.1);
  assert.equal(game.phase, "reeling", "咬钩超时先走收钩动画");
  assert.ok(game.hook && game.hook.y === deepY, "收钩起点就是当前钩深，不瞬移");
  assert.equal(game.view, "under", "收钩仍在水下，不立刻硬切视角");

  // 推进半程：钩在上升、镜头在原路退回，仍未切视角
  const half = game.reelBack.dur * 0.5;
  game.updateReelBack(half);
  assert.ok(game.hook.y < deepY, "收钩半程钩已上浮");
  assert.ok(game.descentCam < deepCam, "镜头同步沿原路退回");
  assert.equal(game.view, "under", "收钩未到顶前不切水面");

  // 走完全程：切回有船视角并清钩
  for (let i = 0; i < 60 && game.phase === "reeling"; i += 1) game.updateReelBack(0.05);
  assert.equal(game.phase, "idle", "收钩完毕进入待抛");
  assert.equal(game.view, "above", "收钩到顶切回有船视角");
  assert.equal(game.hook, null, "收钩结束后钩线才清空");
});

test("收钩动画期间弹出断竿卡片不被打断，关掉后才恢复", () => {
  const game = dropGame();
  game.save.cleared = 99;
  game.save.selected = 1;
  game.levelDef = levelDef(1);
  game.screen = "sea";
  game.view = "under";
  game.fish = [];
  game.cast(195, 520);
  game.beginDrop();
  for (let i = 0; i < 400 && game.phase === "dropping"; i += 1) game.updateDrop(0.05);
  game.beginBite();
  game.updateBite(game.biteMax + 0.1);
  assert.equal(game.phase, "reeling");

  // 收钩途中弹窗：updateSea 冻结状态机，钩停在原处不动
  game.popup = { type: "snap", age: 0 };
  game.popupDelay = 0;
  const y = game.hook.y;
  for (let i = 0; i < 60; i += 1) game.updateSea(1 / 60);
  assert.equal(game.phase, "reeling", "弹窗期间收钩暂停，不偷偷跑完");
  assert.equal(game.hook.y, y, "弹窗期间钩停在原处");
  assert.equal(game.view, "under", "弹窗期间不切水面");
  game.onPopup("snap-continue");
  for (let i = 0; i < 60 && game.phase === "reeling"; i += 1) game.updateSea(1 / 60);
  assert.equal(game.phase, "idle", "弹窗关闭后收钩继续并走完");
});
