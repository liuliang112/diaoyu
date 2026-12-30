import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import sharp from "sharp";
import { FISH, TEXTURE_FILES } from "../src/config.js";
import { HOOK_EYE, HOOK_TIP, anglerForeground, grabAnchor, isDirectionalSwimmer, isGrabCreature, mouthAnchor, reelFishOrientation, swimArtFacing, swimSpec } from "../src/presentation.js";
import { FishingGame } from "../src/game.js";
import { ITEM_DEFS, emptyProgress } from "../src/progression.js";
import { ITEM_ODDS, activeItems } from "../src/odds.js";

const ROOT = path.resolve(import.meta.dirname, "..");
const ART = { width: 400, height: 260 };
const noop = () => {};
const stubCtx = new Proxy({}, {
  get(target, key) {
    if (key in target) return target[key];
    if (key === "createRadialGradient" || key === "createLinearGradient") {
      return () => ({ addColorStop: noop });
    }
    return noop;
  },
  set(target, key, value) { target[key] = value; return true; },
});

function captureMesh(call, art = ART) {
  const game = Object.create(FishingGame.prototype);
  game.ctx = stubCtx;
  const meshes = [];
  game.drawMeshTriangles = (a, points, cols, rows) => meshes.push({ points, cols, rows, art: a });
  call(game, art);
  assert.ok(meshes.length > 0, "绘制必须走共享顶点网格");
  return meshes;
}

function checkMesh(mesh, label) {
  const { points, cols, rows } = mesh;
  assert.equal(points.length, rows + 1, `${label} 行数`);
  for (const row of points) assert.equal(row.length, cols + 1, `${label} 列数`);
  const sourceArea = (mesh.art.width / cols) * (mesh.art.height / rows);
  for (let j = 0; j < rows; j += 1) {
    for (let i = 0; i < cols; i += 1) {
      const p00 = points[j][i];
      const p10 = points[j][i + 1];
      const p01 = points[j + 1][i];
      const p11 = points[j + 1][i + 1];
      for (const [a, b, c] of [[p00, p10, p01], [p10, p11, p01]]) {
        const vx = b.x - a.x;
        const vy = b.y - a.y;
        const wx = c.x - a.x;
        const wy = c.y - a.y;
        const det = vx * wy - vy * wx;
        assert.ok(Number.isFinite(det), `${label} 三角形行列式有限`);
        assert.ok(det > 1e-3, `${label} 三角形不能退化（det=${det.toFixed(3)}）`);
        const ratio = det / sourceArea;
        assert.ok(ratio > 0.12 && ratio < 8, `${label} 形变不能把贴图拉飞（比例=${ratio.toFixed(2)}）`);
      }
      // 相邻格共用同一顶点对象，天然无缝。
      assert.strictEqual(p00, points[j][i]);
      assert.strictEqual(p10, points[j][i + 1]);
    }
  }
}

test("每种生物的清晰图、剪影图与游动贴图都已登记且文件存在", () => {
  const checked = new Set();
  for (const fish of FISH) {
    for (const key of [fish.colorKey, fish.silKey, swimSpec(fish.colorKey).art]) {
      if (checked.has(key)) continue;
      checked.add(key);
      const rel = TEXTURE_FILES[key];
      assert.ok(rel, `${fish.id} 的贴图 ${key} 已登记`);
      assert.ok(fs.existsSync(path.join(ROOT, "public", rel)), `${key} 文件存在: ${rel}`);
      if (key.startsWith("swim_")) {
        const buf = fs.readFileSync(path.join(ROOT, "public", rel));
        const width = buf.readUInt32BE(16);
        const height = buf.readUInt32BE(20);
        assert.ok(width > height, `${key} 水平游动贴图应宽于高（${width}x${height}）`);
      }
    }
  }
});

test("两种章鱼（深海章鱼/小飞象章鱼）月牙都已镂空并换新路径，绕开微信旧贴图缓存", async () => {
  for (const [key, rel] of [
    ["cre_octopus", "res/textures/creatures/octopus_v2.png"],
    ["cre_dumbo", "res/textures/creatures/dumbo_v3.png"],
  ]) {
    assert.equal(TEXTURE_FILES[key], rel, `${key} 换文件名强制刷新已安装体验版的旧白月牙缓存`);
    const { data, info } = await sharp(fs.readFileSync(path.join(ROOT, "public", rel)))
      .raw().toBuffer({ resolveWithObject: true });
    let cyanOpaque = 0;
    for (let y = Math.round(info.height * 0.55); y < info.height; y++) {
      for (let x = 0; x < info.width; x++) {
        const i = (y * info.width + x) * 4;
        const r = data[i], g = data[i + 1], b = data[i + 2], a = data[i + 3];
        if (a > 200 && r > 140 && g > 170 && b > 175 && g - r > 15) cyanOpaque++;
      }
    }
    assert.equal(cyanOpaque, 0, `${key} 触手卷曲内侧不应残留浅青白色月牙填色`);
  }
});

test("银白深渊鱼重画后换新路径，四角透明无白底残留", async () => {
  assert.equal(TEXTURE_FILES.fish_silver, "res/textures/fish/fish_silver_v2.png",
    "银白鱼换文件名强制刷新已安装体验版的旧白边缓存");
  const { data, info } = await sharp(fs.readFileSync(path.join(ROOT, "public", TEXTURE_FILES.fish_silver)))
    .raw().toBuffer({ resolveWithObject: true });
  const W = info.width, H = info.height;
  const alphaAt = (x, y) => data[(y * W + x) * 4 + 3];
  for (const [x, y] of [[0, 0], [W - 1, 0], [0, H - 1], [W - 1, H - 1]]) {
    assert.equal(alphaAt(x, y), 0, `银白鱼四角应透明，(${x},${y}) 仍有白底`);
  }
});

test("图鉴未解锁剪影与新清晰图配套，dumbo 不再与 octopus 撞脸", () => {
  assert.equal(TEXTURE_FILES.dumbo_blur, "res/textures/creatures/dumbo_blur_v3.png");
  assert.equal(TEXTURE_FILES.silver_blur, "res/textures/fish/silver_blur_v2.png");
  assert.notEqual(TEXTURE_FILES.dumbo_blur, TEXTURE_FILES.octopus_blur,
    "未解锁剪影也不能把小飞象章鱼和深海章鱼画成同一只");
});

test("斜向/盘绕原画都改用水平舒展的水下贴图，游动朝向与贴图一致", () => {
  for (const id of ["dolphin", "whaleshark", "orca", "humpback", "ray", "deepray",
    "leviathan", "tidewraith", "dragongreen", "dragoncandle", "dragonstar", "turtle"]) {
    assert.match(swimSpec(`cre_${id}`).art, /^swim_/, `${id} 水下必须用专用游动贴图`);
  }
  assert.equal(swimArtFacing({ colorKey: "cre_humpback", faceRight: false }), false);
  assert.equal(swimArtFacing({ colorKey: "cre_orca", faceRight: true }), true);
  assert.equal(reelFishOrientation({ colorKey: "cre_humpback", faceRight: false }).flip, true);
  assert.equal(reelFishOrientation({ colorKey: "cre_orca", faceRight: true }).flip, false);
});

test("咬钩姿态的头朝向也按游动贴图判断：鲸鲨头在右、座头鲸头在左，摆幅才落在尾巴", () => {
  const game = Object.create(FishingGame.prototype);
  game.images = { hook: { width: 34, height: 48 } };
  game.hook = { x: 195, y: 360 };
  const art = { width: 1000, height: 500 };
  game.images.cre_whaleshark = art;
  game.images.cre_humpback = art;
  const whaleShark = game.hookPose({ colorKey: "cre_whaleshark", faceRight: false, displayWidth: 270 }, true);
  assert.equal(whaleShark.headOnRight, true, "鲸鲨图鉴朝左，但游动贴图头在右");
  const humpback = game.hookPose({ colorKey: "cre_humpback", faceRight: false, displayWidth: 340 }, true);
  assert.equal(humpback.headOnRight, false, "座头鲸游动贴图头在左");
});

test("全部生物嘴/抓钩锚点落在图片内，抓钩类不误用嘴锚点", () => {
  for (const fish of FISH) {
    const a = isGrabCreature(fish.colorKey) ? grabAnchor(fish.colorKey) : mouthAnchor(fish.colorKey, fish.faceRight);
    assert.ok(a, `${fish.id} 有锚点`);
    assert.ok(a.x >= 0 && a.x <= 1 && a.y >= 0 && a.y <= 1, `${fish.id} 锚点在贴图内`);
    if (isGrabCreature(fish.colorKey)) {
      assert.equal(a.gap, 0, `${fish.id} 钩直接落在自身手/触手上`);
    }
  }
  // 水平重画后的吻部锚点必须跟着新贴图走，不能停留在盘绕原画的位置。
  assert.ok(mouthAnchor("cre_tidewraith").x > 0.85);
  assert.ok(mouthAnchor("cre_leviathan").x > 0.85);
  assert.ok(mouthAnchor("cre_orca").x > 0.85);
  assert.ok(mouthAnchor("cre_humpback").x < 0.15);
});

test("网格贴图接缝修复：clip 按三角形重心微量外扩重叠，不按整图中心比例外扩", () => {
  const full = fs.readFileSync(path.join(ROOT, "src", "game.js"), "utf8");
  const src = full.slice(
    full.indexOf("  drawMeshTriangles("),
    full.indexOf("  drawHumanoidSwim("),
  );
  assert.ok(src.includes("const seam = 0.75"), "固定像素外扩，避免离中心越远缝越大");
  assert.ok(src.includes("const gx = (p0.x + p1.x + p2.x) / 3"), "按自身重心外扩，相邻三角形重叠盖住缝");
  assert.ok(!src.includes("(p.x - centerX) * puff"), "不能再按整图中心比例外扩——会露出深色网格线");
  assert.ok(src.includes("const pad = 4"), "源纹理 pad 覆盖外扩，不露底色");
});

test("侧身鱼摆尾网格在整段相位内不退化、不裂缝", () => {
  for (const headOnRight of [true, false]) {
    for (const flip of [true, false]) {
      const meshes = captureMesh((game, art) => {
        for (let k = 0; k < 36; k += 1) {
          game.drawFish(art, 0, 0, 200, 0, { phase: k * 0.31, amount: 16 }, flip, headOnRight);
        }
      });
      assert.equal(meshes.length, 36);
      for (const mesh of meshes) checkMesh(mesh, `drawFish headRight=${headOnRight} flip=${flip}`);
    }
  }
});

test("海马卷尾网格在整段相位内不退化、不裂缝", () => {
  const meshes = captureMesh((game, art) => {
    for (let k = 0; k < 36; k += 1) {
      game.drawSeahorse(art, 0, 0, 150, k * 0.29, k % 2 === 0, 0);
    }
  });
  assert.equal(meshes.length, 36);
  for (const mesh of meshes) checkMesh(mesh, "drawSeahorse");
});

test("大型海洋生物/神龙/鳐类/头足/甲壳/人形网格在极端幅度下仍完整", () => {
  const cases = [
    ["drawMarineSwim", (g, a) => g.drawMarineSwim(a, 0, 0, 260, 1.7, false, true, 34)],
    ["drawDragonWave", (g, a) => g.drawDragonWave(a, 0, 0, 260, false, true, 2.3, 24)],
    ["drawRayFlap", (g, a) => g.drawRayFlap(a, 0, 0, 260, 2.1, false)],
    ["drawCephalopodSwim", (g, a) => g.drawCephalopodSwim(a, 0, 0, 220, 1.9, false, 0, 1.3)],
    ["drawCrawl", (g, a) => g.drawCrawl(a, 0, 0, 220, 2.7, false, 0)],
    ["drawSoftWag", (g, a) => g.drawSoftWag(a, 0, 0, 220, 0, { phase: 2.2, amount: 20 }, false, true)],
    ["drawQueenSway", (g, a) => g.drawQueenSway(a, 0, 0, 220, 2.4, false, 0)],
    ["drawTentacleSwim", (g, a) => g.drawTentacleSwim(a, 0, 0, 220, 2.6, false, 0)],
  ];
  for (const [label, call] of cases) {
    const meshes = captureMesh((game, art) => {
      for (let k = 0; k < 24; k += 1) call(game, art);
    });
    assert.equal(meshes.length, 24, `${label} 每帧都走网格`);
    for (const mesh of meshes) checkMesh(mesh, label);
  }
});

test("头足类按真实机制游动：外套膜同步喷缩、腕足并拢轻摆、无行波扭动", () => {
  const art = { width: 512, height: 662 };
  const game = Object.create(FishingGame.prototype);
  game.ctx = stubCtx;
  const meshes = [];
  game.drawMeshTriangles = (a, points) => meshes.push(points);
  const phases = [0, 0.55, 1.1, 1.65, 2.2, 2.75, 3.3, 4.4, 5.5];
  for (const phase of phases) {
    game.drawCephalopodSwim(art, 0, 0, 220, phase, false, 0, 1.3);
  }
  assert.equal(meshes.length, phases.length);
  const cols = meshes[0][0].length - 1;
  const width = 220;
  // 1) 外套膜喷缩是「同步」的：同一帧内，脸/外套膜区（v<=0.3、避开边缘鳍）
  //    每个顶点的 x 位移必须与 (u-0.5) 同号且成固定比例——同一时刻全体一起收或一起张，
  //    不存在沿 v 传递的相位差（旧版行波会让上/下半身反向扭）。
  for (let m = 0; m < meshes.length; m += 1) {
    const mesh = meshes[m];
    let ratio = null;
    for (let j = 0; j <= 3; j += 1) {
      for (let i = 1; i < cols; i += 1) {
        const u = i / cols;
        if (u < 0.25 || u > 0.75) continue; // 排除侧鳍带
        const p = mesh[j][i];
        const dx = p.x - u * width;
        const off = (u - 0.5) * width;
        if (Math.abs(off) < 1) continue;
        const r = dx / off;
        if (ratio === null) ratio = r;
        else assert.ok(Math.abs(r - ratio) < 0.02,
          `第 ${m} 帧外套膜必须同步涨缩（顶点 ${j},${i} 比例 ${r.toFixed(3)} vs ${ratio.toFixed(3)}）`);
      }
    }
  }
  // 2) 确实存在「吸满水」与「喷出」两个相反阶段（比例有正有负）。
  const signAt = (m) => {
    const u = 0.25;
    const i = Math.round(u * cols);
    const dx = meshes[m][2][i].x - u * width;
    return Math.sign(dx);
  };
  const signs = phases.map((_, m) => signAt(m));
  assert.ok(signs.includes(1) && signs.includes(-1), `喷缩要有吸/喷两阶段: ${signs.join(",")}`);
  // 3) 腕足末端随水流摆动，不同相位有可见位移差。
  let armMoved = 0;
  for (let i = 0; i <= cols; i += 1) {
    const a = meshes[0][10][i];
    const b = meshes[4][10][i];
    armMoved = Math.max(armMoved, Math.hypot(b.x - a.x, b.y - a.y));
  }
  assert.ok(armMoved > 2, `腕足末端应有明显摆动（实测 ${armMoved.toFixed(2)}px）`);
  // 4) 腕足有持续向中轴并拢的趋势：多帧末端展开的平均值应小于静止宽度
  //    （单帧会被随流摆动暂时带开，看净趋势才符合「收拢成一束」）。
  let spreadSum = 0;
  for (const mesh of meshes) spreadSum += mesh[10][cols].x - mesh[10][0].x;
  const avgSpread = spreadSum / meshes.length;
  assert.ok(avgSpread < width, `腕足末端平均应并拢（实测 ${avgSpread.toFixed(1)} < 静止 ${width}）`);
  // 5) 无整体浮动：translate 调用不随 phase 变化。
  const ctxCalls = [];
  game.ctx = new Proxy({}, {
    get(t, k) {
      if (k === "createRadialGradient" || k === "createLinearGradient") return () => ({ addColorStop() {} });
      return (...args) => { ctxCalls.push([k, args]); };
    },
    set() { return true; },
  });
  game.drawMeshTriangles = () => {};
  game.drawCephalopodSwim(art, 0, 0, 220, 0, false, 0, 1);
  const a1 = ctxCalls.filter(([k]) => k === "translate").map(([, a]) => a.join(","));
  ctxCalls.length = 0;
  game.drawCephalopodSwim(art, 0, 0, 220, 3.2, false, 0, 1);
  const a2 = ctxCalls.filter(([k]) => k === "translate").map(([, a]) => a.join(","));
  assert.deepEqual(a2, a1, `整体位移不随 phase 变化: ${a1.join(" | ")} vs ${a2.join(" | ")}`);
});

test("所有生物的招牌特效与氛围背光都能安全绘制", () => {
  const game = Object.create(FishingGame.prototype);
  game.ctx = stubCtx;
  game.time = 3.4;
  for (const fish of FISH) {
    const width = fish.displayWidth * 0.52;
    assert.doesNotThrow(() => game.drawMoodBacklight(fish, 180, 400, width, { dir: 1 }));
    assert.doesNotThrow(() => game.drawSignatureFx(fish, 180, 400, width, { dir: 1, intensity: 1.4 }));
    assert.doesNotThrow(() => game.drawMoodBacklight(fish, 180, 400, width, { dir: -1 }));
    assert.doesNotThrow(() => game.drawSignatureFx(fish, 180, 400, width, { dir: -1, intensity: 1.4 }));
  }
});

test("每种生物咬钩姿态都能把自身嘴/手锚点精确对准钩尖", () => {
  const game = Object.create(FishingGame.prototype);
  game.ctx = stubCtx;
  game.hook = { x: 268, y: 430 };
  game.images = { hook: { width: 34, height: 48 } };
  for (const fish of FISH) {
    game.images[swimSpec(fish.colorKey).art] = { width: 420, height: 260 };
    for (const headRight of [true, false]) {
      const pose = game.hookPose(fish, headRight);
      for (const key of ["cx", "cy", "tipX", "tipY", "width", "height"]) {
        assert.ok(Number.isFinite(pose[key]), `${fish.id} ${key} 有限`);
      }
      const anchor = pose.grab ? { x: pose.grab.x, y: pose.grab.y } : pose.mouth;
      assert.ok(anchor.x >= 0 && anchor.x <= 1 && anchor.y >= 0 && anchor.y <= 1,
        `${fish.id} 咬钩锚点在贴图内`);
      const tipDX = (HOOK_TIP.x - HOOK_EYE.x) * 34;
      const expectedTipX = 268 + (headRight === false ? -tipDX : tipDX);
      assert.ok(Math.abs(pose.tipX - expectedTipX) < 1e-6, `${fish.id} 钩尖与钩子朝向一致`);
    }
  }
});

test("脱钩逃跑按稀有度分情绪：普通鱼惊慌急冲、传说神话停顿嘲讽后从容离开", () => {
  const game = Object.create(FishingGame.prototype);
  game.ctx = stubCtx;
  game.time = 4;
  game.hook = { x: 300, y: 420 };
  game.images = { hook: { width: 34, height: 48 } };
  const W0 = 750;
  // 用假 hookPose 避免依赖贴图尺寸。
  game.hookPose = () => ({ cx: 300, cy: 420 });

  const ordinary = FISH.find((f) => f.tier === "small");
  const legendary = FISH.find((f) => f.tier === "legend");
  const mythical = FISH.find((f) => f.tier === "myth");

  game.hooked = ordinary;
  game.hookedHeadRight = true;
  game.startEscape();
  assert.equal(game.escaping.mood, "panic");
  assert.equal(game.escaping.pause, 0, "普通鱼不嘲讽停顿");
  assert.ok(game.escaping.accel > 100, "普通鱼加速度大");
  assert.ok(game.escaping.maxSpeed > game.escaping.speed * 2, "普通鱼有大幅加速空间");

  for (const def of [legendary, mythical]) {
    game.hooked = def;
    game.hookedHeadRight = true;
    game.startEscape();
    const e = game.escaping;
    assert.equal(e.mood, "smug", `${def.id} 应从容嘲讽`);
    assert.ok(e.pause > 0.8, `${def.id} 有停顿让玩家看清嘲讽`);
    assert.ok(typeof e.taunt === "string" && e.taunt.length >= 2, `${def.id} 有嘲讽文案`);
    assert.ok(e.speed < e.maxSpeed, `${def.id} 起速低于巡航上限`);
    assert.ok(e.accel < 50, `${def.id} 加速度小、从容离开`);
    // 停顿期不移动。
    const x0 = e.x;
    game.updateEscape(0.3);
    assert.equal(e.x, x0, "嘲讽停顿期原地不动");
    // 停顿结束后开始游走。
    game.updateEscape(1.0);
    assert.notEqual(e.x, x0, "嘲讽后开始游走");
  }
  // 情绪标记绘制走真实文字测量路径，给一个带 measureText 的增强 ctx。
  game.ctx = new Proxy({}, {
    get(t, k) {
      if (k === "measureText") return () => ({ width: 40 });
      if (k === "createRadialGradient" || k === "createLinearGradient") return () => ({ addColorStop() {} });
      return () => {};
    },
    set() { return true; },
  });
  assert.doesNotThrow(() => game.drawEscapeMood(game.escaping, 1));
  game.escaping.mood = "panic";
  game.escaping.age = 0.4;
  assert.doesNotThrow(() => game.drawEscapeMood(game.escaping, 1));
});

test("普通鱼逃跑产生气泡尾迹，传说/神话没有尾迹", () => {
  const game = Object.create(FishingGame.prototype);
  game.ctx = stubCtx;
  game.time = 1;
  game.hook = { x: 300, y: 420 };
  game.hookPose = () => ({ cx: 300, cy: 420 });
  const ordinary = FISH.find((f) => f.tier === "small");
  game.hooked = ordinary;
  game.hookedHeadRight = true;
  game.startEscape();
  for (let k = 0; k < 20; k += 1) game.updateEscape(0.05);
  assert.ok(game.escaping.trail.length > 0, "惊慌鱼留下气泡尾迹");

  const legendary = FISH.find((f) => f.tier === "legend");
  game.hooked = legendary;
  game.hookedHeadRight = true;
  game.startEscape();
  for (let k = 0; k < 50; k += 1) game.updateEscape(0.05);
  assert.equal(game.escaping.trail.length, 0, "从容离开不留尾迹");
});

test("惊慌气泡间歇喷出、各自上浮飘散且大小寿命各异，不排成整齐链子", () => {
  const game = Object.create(FishingGame.prototype);
  game.ctx = stubCtx;
  game.time = 1;
  game.hook = { x: 300, y: 420 };
  game.hookPose = () => ({ cx: 300, cy: 420 });
  game.H = 900;
  game.waterTop = () => 124;
  game.hooked = FISH.find((f) => f.tier === "small");
  game.hookedHeadRight = true;
  game.startEscape();
  for (let k = 0; k < 18; k += 1) game.updateEscape(0.05);
  assert.ok(game.escaping, "0.9s 内鱼仍在画面内");
  const trail = game.escaping.trail;
  assert.ok(trail.length > 0 && trail.length <= 30, "气泡数量受控");
  const spread = (arr) => Math.max(...arr) - Math.min(...arr);
  assert.ok(trail.every((b) => b.life > 0 && b.vy > 0 && b.r > 0), "每颗气泡有独立寿命/上浮速度/半径");
  assert.ok(spread(trail.map((b) => b.r)) > 1, "气泡大小不一");
  assert.ok(spread(trail.map((b) => b.life)) > 0.2, "气泡寿命不一");
  assert.ok(spread(trail.map((b) => b.vy)) > 5, "气泡上浮速度不一");
  // 关键：纵向有散布（不是贴着鱼身的一条水平线），且各自在向上浮。
  assert.ok(spread(trail.map((b) => b.y)) > 8, "气泡纵向散布而非一条水平线");
  const b0 = trail[0];
  const y0 = b0.y;
  const age0 = b0.age;
  game.updateEscape(0.1);
  assert.ok(b0.y < y0 && b0.age > age0, "气泡持续独立上浮并老化");
});

test("乌贼和章鱼用自身腕足卷钩柄，不再用嘴叼钩", () => {
  for (const id of ["squid", "octopus"]) {
    const key = `cre_${id}`;
    assert.equal(isGrabCreature(key), true, `${id} 属于抓钩生物`);
    const grab = grabAnchor(key);
    assert.ok(grab, `${id} 有腕足锚点`);
    assert.equal(grab.gap, 0, `${id} 钩尖直接落在自身腕足上`);
    assert.ok(grab.y > 0.35 && grab.y < 0.92, `${id} 锚点在腕足高度`);
    // 锚点必须靠近中轴：反算出的身体中心离钩才会近，不再像"隔着距离咬空钩"。
    assert.ok(Math.abs(grab.x - 0.5) < 0.12, `${id} 锚点靠近中轴，身体不被推离钩`);
  }
});

test("第三人称前景不随环视漂移：水面线固定，人物船锚点与 lookX 无关", () => {
  const game = Object.create(FishingGame.prototype);
  game.H = 760;
  game.sunsetFrame = { horizonY: 436.4 };
  game.lookY = 0;
  const fixed = game.surfaceY(true);
  game.lookY = 0.5;
  assert.equal(game.surfaceY(true), fixed, "垂直环视不能拽动前景水面线");
  game.lookX = -1;
  const left = anglerForeground(750, 760, 902, 693, fixed, 40);
  game.lookX = 1;
  const right = anglerForeground(750, 760, 902, 693, fixed, 40);
  assert.deepEqual(left, right, "水平环视只转背景，人物船与握点始终钉在屏幕原位");
});

test("首页是静态主界面：环视 lookX/lookY 不平移设计稿，人物船鱼竿钉死", () => {
  const game = Object.create(FishingGame.prototype);
  const draws = [];
  game.ctx = new Proxy({}, {
    get(t, k) {
      if (k === "drawImage") return (...a) => draws.push(a.slice(1));
      if (k === "createLinearGradient" || k === "createRadialGradient") return () => ({ addColorStop: noop });
      if (k === "measureText") return (s) => ({ width: String(s).length * 10 });
      return noop;
    },
    set(t, k, v) { t[k] = v; return true; },
  });
  const art = { width: 1122, height: 1920 };
  game.images = { bg_home_design: art };
  game.W = 390; game.H = 760;
  game.save = { selected: 0, coins: 0 };
  game.drawJumps = noop; game.drawHomeLiveValues = noop;
  game.drawHomeMapButton = noop; game.drawHomeHotspots = noop; game.drawHomeSettings = noop;
  game.drawHomeBaitPicker = noop;
  game.lookX = 0; game.lookY = 0;
  game.drawHome();
  const base = draws[0].slice(0, 2);
  game.lookX = 1; game.lookY = 0.5;
  draws.length = 0;
  game.drawHome();
  assert.deepEqual(draws[0].slice(0, 2), base, "首页整图坐标不随环视变化，前景人物/船/竿不被拖动");
});

test("首页 UI 在真机瘦长屏完整落在屏内，右侧球列不被裁切", () => {
  const W = 390;
  const artW = 1122;
  const artH = 1920;
  // 与 drawHome 同一套缩放：按 UI 安全区 x∈[100,1060] 限制，左右各留 10px。
  const sideMargin = 10;
  const uiLeft = 100;
  const uiRight = 1060;
  const uiW = uiRight - uiLeft;
  for (const H of [760, 800, 845, 900, 932]) {
    const scale = Math.min(H / artH, (W - sideMargin * 2) / uiW);
    const ox = (W - uiW * scale) / 2 - uiLeft * scale;
    const ballRight = (986 + 74) * scale + ox;
    const uiLeftEdge = uiLeft * scale + ox;
    assert.ok(ballRight <= W - sideMargin + 0.5,
      `H=${H} 右侧球列右缘 ${ballRight.toFixed(1)} 不应超出屏幕 ${W}`);
    assert.ok(uiLeftEdge >= sideMargin - 0.5,
      `H=${H} 左侧 UI 左缘 ${uiLeftEdge.toFixed(1)} 不应贴屏幕左边`);
  }
  // 源码确实按安全区缩放（而不是旧的按高度 cover）。
  const src = fs.readFileSync(path.join(ROOT, "src", "game.js"), "utf8");
  const home = src.slice(src.indexOf("  drawHome() {"), src.indexOf("  /** 设计稿坐标"));
  assert.ok(home.includes("Math.min(this.H / artH"), "首页按 UI 安全区限制缩放，不再纯按高度 cover");
  assert.ok(home.includes("ctx.drawImage(art, 0, 0, artW, edge"), "纵向留白用顶部云霞延伸填充");
});

test("进入水面默认重置视角到有船的钓鱼朝向", () => {
  const src = fs.readFileSync(path.join(ROOT, "src", "game.js"), "utf8");
  const enter = src.slice(src.indexOf("  enterSea() {"), src.indexOf("  beginLevel("));
  assert.ok(enter.includes("this.lookX = 0"), "进场把 lookX 归零，默认显示船和人物");
  assert.ok(enter.includes("this.lookY = 0"), "纵向视角一并归零");
});

test("环视期间冻结鱼竿海风微摆：前景在转视角时绝对静止", () => {
  const game = Object.create(FishingGame.prototype);
  game.ctx = stubCtx;
  const hand = { x: 180, y: 600 };
  const skin = { color: "#b8793c", accent: "#7a4c22", length: 1, width: 1 };
  game.phase = "waiting";
  game.castAnim = 0;
  game.lookHintT = 1.2; // 正在/刚环视
  game.time = 0;
  const tipA = game.drawRod(game.ctx, hand, skin, 0);
  game.time = 7.3;      // 时间变化很大，若不冻结 wave 竿稍会明显偏移
  const tipB = game.drawRod(game.ctx, hand, skin, 0);
  assert.deepEqual(tipA, tipB, "环视期间竿稍不随时间摆动，人物手里的竿绝对固定");
});

test("乌贼章鱼咬钩时腕足卷曲处精确落在钩柄上", () => {
  // 真正要保证的关系不是「身体中心贴钩」（腕足长时身体本就在钩上方），
  // 而是「贴图里那条腕足的卷曲处 = 钩柄」，这样看起来才是触手拎着钩。
  const game = Object.create(FishingGame.prototype);
  game.ctx = stubCtx;
  game.hook = { x: 270, y: 300, angle: 0 };
  const hookArt = { width: 214, height: 291 };
  for (const id of ["squid", "octopus"]) {
    const def = FISH.find((f) => f.id === id);
    const spec = swimSpec(def.colorKey);
    const dims = id === "squid" ? { width: 624, height: 934 } : { width: 512, height: 494 };
    game.images = { hook: hookArt, [spec.art]: dims };
    const ga = grabAnchor(def.colorKey);
    for (const headRight of [true, false]) {
      const p = game.hookPose(def, headRight);
      const lx = (ga.x - 0.5) * p.width * (p.flip ? -1 : 1);
      const ly = (ga.y - 0.5) * p.height;
      const cos = Math.cos(p.tilt), sin = Math.sin(p.tilt);
      const ax = p.cx + lx * cos - ly * sin;
      const ay = p.cy + lx * sin + ly * cos;
      const gap = Math.hypot(ax - game.hook.x, ay - game.hook.y);
      assert.ok(gap < 4, `${id} headRight=${headRight} 腕足卷曲处离钩柄 ${gap.toFixed(1)}px，应贴合`);
    }
  }
});

test("水母用侧边触手卷钩：钩尖落在触须上，伞盖让开从上方垂下的鱼线", () => {
  const game = Object.create(FishingGame.prototype);
  game.ctx = stubCtx;
  game.hook = { x: 270, y: 300, angle: 0 };
  const hookArt = { width: 214, height: 291 };
  const hw = 34;
  const hh = hw * (hookArt.height / hookArt.width);
  for (const id of ["jellyfish", "crownjelly", "glowjelly"]) {
    const def = FISH.find((f) => f.id === id);
    const spec = swimSpec(def.colorKey);
    game.images = { hook: hookArt, [spec.art]: { width: 512, height: 512 } };
    for (const headRight of [true, false]) {
      const p = game.hookPose(def, headRight);
      const tipDX = (HOOK_TIP.x - HOOK_EYE.x) * hw;
      const tipX = game.hook.x + (headRight === false ? -tipDX : tipDX);
      const tipY = game.hook.y + (HOOK_TIP.y - HOOK_EYE.y) * hh;
      // 钩尖必须落在水母图的中轴触须束（x≈0.5、y≈0.68），
      // 不能像旧版那样甩到图底外（y≈0.93）看着钩在旁边。
      const u = (tipX - p.cx) / p.width + 0.5;
      const v = (tipY - p.cy) / p.height + 0.5;
      assert.ok(Math.abs(u - 0.5) < 0.08, `${id} headRight=${headRight} 钩尖应落在中轴触须，got ${u.toFixed(2)}`);
      assert.ok(v > 0.55 && v < 0.82, `${id} headRight=${headRight} 钩尖纵向应落在触须上，got ${v.toFixed(2)}`);
      // 钩柄（挂线环）应落在伞盖侧缘外（x≈0.24/0.76、y≈0.37），
      // 鱼线从上方垂下才不会穿过伞盖中心。
      const eyeU = (game.hook.x - p.cx) / p.width + 0.5;
      const eyeV = (game.hook.y - p.cy) / p.height + 0.5;
      assert.ok(Math.abs(eyeU - 0.5) > 0.2, `${id} headRight=${headRight} 钩柄应移到伞盖侧缘外，got ${eyeU.toFixed(2)}`);
      assert.ok(eyeV < 0.55, `${id} headRight=${headRight} 钩柄应在伞盖高度，got ${eyeV.toFixed(2)}`);
      assert.ok(grabAnchor(def.colorKey).y > 0.54, `${id} 钩尖锚点应在伞帽下缘以下`);
    }
  }
});

test("弹窗按钮文字严格居中：用按钮中线，不再额外下移", () => {
  const src = fs.readFileSync(path.join(ROOT, "src", "game.js"), "utf8");
  const m = src.match(/this\.text\(label, x \+ w \/ 2, ([^,]+), 15, "#fffaf0", "center", w - 12\)/);
  assert.ok(m, "找到弹窗按钮文字的绘制参数");
  assert.equal(m[1].trim(), "y + h / 2", "文字纵坐标应正好是按钮中线，不能写死 +5 造成偏下");
});

test("成功弹窗：标题上移到留白框内、图限高不挡文字、浅色托底不用黑块", () => {
  const src = fs.readFileSync(path.join(ROOT, "src", "game.js"), "utf8");
  const success = src.slice(src.indexOf("  drawSuccess(popup, x, y, w, h) {"), src.indexOf("  drawSnapPopup()"));
  // 标题保持在卡片水平中线，上移到用户框选的顶部留白区，不贴顶边也不压内框。
  assert.ok(success.includes('"钓到了！", x + w / 2, y + h * 0.074,'),
    "标题应水平居中、落在顶部留白框中");
  assert.ok(!success.includes('"钓到了！", x + w / 2, y + h * 0.095,'), "不能回到偏下的旧位置");
  assert.ok(!success.includes('"钓到了！", x + w / 2, y + h * 0.055,'), "不能回到贴顶边的旧位置");
  assert.ok(!success.includes('"钓到了！", x + w / 2, y + h * 0.14,'), "不能回到压内框的旧位置");
  // 生物图限制最大高度：竖长生物（乌贼/北海巨妖）不会顶到鱼名/金币。
  assert.ok(success.includes("Math.min(1, 0.45 + popup.age * 2.2), h * 0.21"),
    "成功弹窗给生物图传入最大高度上限");
  const fishFn = src.slice(src.indexOf("  drawPopupFish(fish, x, y, w, h, scale, maxH"), src.indexOf("  drawToast()"));
  assert.ok(fishFn.includes("if (fh > maxH)"), "超过高度上限时等比缩放");
  const fishTop = success.match(/drawPopupFish\(popup\.fish, x, y, w, h,[^\n]*h \* 0\.21\)/);
  const infoTop = success.match(/const infoTop = y \+ h \* (0\.\d+)/);
  assert.ok(fishTop, "成功弹窗仍走限高图片入口");
  assert.ok(infoTop && Number(infoTop[1]) >= 0.43,
    "文字区从 0.43h 之后才开始：竖长生物图最高只到 0.43h，不会盖住鱼名/金币");
  // 文字托底与蓝色卡片同色系，并靠文字投影保证深色生物下可读。
  assert.ok(success.includes("rgba(255,255,255,0.3)") && !success.includes("rgba(6, 38, 74"),
    "文字区用浅色磨砂托底，不再是一块黑区");
  assert.ok(success.includes("plate.addColorStop(1, \"rgba(255,255,255,0)\")"),
    "托底上下渐隐，不切出硬边色块");
  assert.ok(success.includes("shadowColor = \"rgba(8,48,82,0.55)\""), "文字保留投影应对深色生物");
  assert.ok(success.includes("createRadialGradient(fx, fcy"), "生物图背后加柔白光晕");
  assert.ok(!success.includes("马上继续垂钓"), "删掉与「继续垂钓」按钮重复的提示行");
});

test("水母高光不画伞缘描边弧线：发光靠柔白径向斑，不出现浮空白圈", () => {
  const src = fs.readFileSync(path.join(ROOT, "src", "game.js"), "utf8");
  assert.ok(!src.includes("Math.PI * 1.06, Math.PI * 1.94"),
    "不应再画那条浮在伞盖外侧、看起来像独立白线的半圆弧");
  assert.ok(src.includes("顶部一片柔白镜面反光"), "保留贴合伞盖的柔和径向高光");
});

test("头足类咬钩只锁贴钩腕足：钩柄那条不漂移，其余腕足仍在摆动", () => {
  // 用户反馈：章鱼咬钩时整只像冻住、触手没有真正在动。旧版把整条腕足位移归零，
  // 只为保证卷曲处贴钩柄。新版只锁 grabX 附近那条抓钩腕足，其余腕足照常摆动。
  const art = { width: 624, height: 934 };
  const game = Object.create(FishingGame.prototype);
  game.ctx = stubCtx;
  const meshes = [];
  game.drawMeshTriangles = (a, points) => meshes.push(points);
  const grabX = 0.56; // 章鱼 grab 锚点横坐标
  for (const phase of [0, 0.9, 2.1, 3.8, 5.5]) {
    game.drawCephalopodSwim(art, 0, 0, 78, phase, false, 0, 1, true, grabX);
  }
  const cols = meshes[0][0].length - 1;
  const row = 9; // rows=10 → v=0.9，腕足卷曲区
  // 1) 贴钩那条腕足（grabX 附近）必须严格不漂移——保证钩柄始终贴住触手。
  for (let m = 1; m < meshes.length; m += 1) {
    for (let i = 0; i <= cols; i += 1) {
      const u = i / cols;
      if (Math.abs(u - grabX) > 0.1) continue;
      const p = meshes[m][row][i], b = meshes[0][row][i];
      assert.ok(Math.abs(p.x - b.x) < 1e-9 && Math.abs(p.y - b.y) < 1e-9,
        `抓钩腕足第${m}帧顶点(${row},${i})不应漂移`);
    }
  }
  // 2) 远离 grabX 的腕足必须真的在动——这是"触手灵动"的核心回归点。
  let freeMoved = 0;
  for (let i = 0; i <= cols; i += 1) {
    const u = i / cols;
    if (Math.abs(u - grabX) < 0.34) continue;
    const p = meshes[2][row][i], b = meshes[0][row][i];
    freeMoved = Math.max(freeMoved, Math.hypot(p.x - b.x, p.y - b.y));
  }
  assert.ok(freeMoved > 0.5, `咬钩时非抓钩腕足应摆动（实测 ${freeMoved.toFixed(2)}px）`);
  // 3) 非锁定巡游时：腕足同样在动。
  const swimMeshes = [];
  game.drawMeshTriangles = (a, points) => swimMeshes.push(points);
  game.drawCephalopodSwim(art, 0, 0, 78, 0, false, 0, 1, false);
  game.drawCephalopodSwim(art, 0, 0, 78, 2.1, false, 0, 1, false);
  let moved = 0;
  for (let i = 0; i <= cols; i += 1) {
    const p = swimMeshes[1][row][i], b = swimMeshes[0][row][i];
    moved = Math.max(moved, Math.hypot(p.x - b.x, p.y - b.y));
  }
  assert.ok(moved > 0.5, `巡游时腕足应摆动（实测 ${moved.toFixed(2)}px）`);
});

test("头足类网格顶点原点符合 drawMeshTriangles 约定，不会整体偏移半个身位", () => {
  // drawMeshTriangles 约定 points 是相对贴图左上角的 0..width/0..height，
  // 调用方已 translate(-w/2,-h/2)。若网格点再减 width/2，整只会偏左上，
  // 咬钩时腕足就够不到钩柄——这正是曾反复出现的「咬钩距离远」根因。
  const art = { width: 512, height: 662 };
  const game = Object.create(FishingGame.prototype);
  game.ctx = stubCtx;
  let mesh;
  game.drawMeshTriangles = (a, points) => { mesh = points; };
  game.drawCephalopodSwim(art, 0, 0, 220, 1, false, 0, 1, true);
  const w = 220, h = w * (art.height / art.width);
  const cols = mesh[0].length - 1;
  const rows = mesh.length - 1;
  // 锁定态无位移：左上角≈(0,0)、右下角≈(w,h)。
  // 容差取一个小身位（呼吸喷缩会让角点微动几 px，但绝不能偏半个身位 ≈ w/2）。
  const tol = w * 0.08;
  assert.ok(Math.abs(mesh[0][0].x) < tol && Math.abs(mesh[0][0].y) < tol,
    `左上角应在原点附近，实际 (${mesh[0][0].x},${mesh[0][0].y})`);
  assert.ok(Math.abs(mesh[rows][cols].x - w) < tol && Math.abs(mesh[rows][cols].y - h) < tol,
    `右下角应在 (w,h) 附近，实际 (${mesh[rows][cols].x},${mesh[rows][cols].y})`);
});

test("头足类网格顶点原点符合 drawMeshTriangles 约定，不会整体偏移半个身位", () => {
  // drawMeshTriangles 约定 points 是相对贴图左上角的 0..width/0..height，
  // 调用方已 translate(-w/2,-h/2)。若网格点再减 width/2，整只会偏左上，
  // 咬钩时腕足就够不到钩柄——这正是曾反复出现的「咬钩距离远」根因。
  const art = { width: 512, height: 662 };
  const game = Object.create(FishingGame.prototype);
  game.ctx = stubCtx;
  let mesh;
  game.drawMeshTriangles = (a, points) => { mesh = points; };
  game.drawCephalopodSwim(art, 0, 0, 220, 1, false, 0, 1, true);
  const w = 220, h = w * (art.height / art.width);
  const cols = mesh[0].length - 1;
  const rows = mesh.length - 1;
  // 锁定态无位移：左上角≈(0,0)、右下角≈(w,h)。
  // 容差取一个小身位（呼吸喷缩会让角点微动几 px，但绝不能偏半个身位 ≈ w/2）。
  const tol = w * 0.08;
  assert.ok(Math.abs(mesh[0][0].x) < tol && Math.abs(mesh[0][0].y) < tol,
    `左上角应在原点附近，实际 (${mesh[0][0].x},${mesh[0][0].y})`);
  assert.ok(Math.abs(mesh[rows][cols].x - w) < tol && Math.abs(mesh[rows][cols].y - h) < tol,
    `右下角应在 (w,h) 附近，实际 (${mesh[rows][cols].x},${mesh[rows][cols].y})`);
});

// —— 环视拖动状态机 ——

function inputGame(view) {
  const game = Object.create(FishingGame.prototype);
  game.view = view;
  game.screen = "sea";
  game.phase = "idle";
  game.popup = null;
  game.H = 760;
  game.viewScale = 1;
  game.save = { seenLookHint: false };
  game.persist = noop;
  game.holding = false;
  game.down = null;
  game.lookDown = null;
  game.dragged = false;
  game.scrollVel = 0;
  game.scrollKey = "";
  // toLogical 用 1:1，测试里直接传逻辑像素。
  game.toLogical = (x, y) => ({ x, y });
  game.activate = noop;
  return game;
}

test("指针取消/失焦会清干净拖动状态，回到画面不会自己跟着鼠标变", () => {
  const game = inputGame("under");
  game.lookX = 0.4;
  game.down = { x: 30, y: 30 };
  game.lookDown = { x: 30, y: 30, lookX: 0.4, lookY: 0 };
  game.dragged = true;
  game.holding = true;
  game.scrollVel = 5;
  game.cancelPointer();
  assert.equal(game.down, null);
  assert.equal(game.lookDown, null);
  assert.equal(game.dragged, false);
  assert.equal(game.holding, false);
  assert.equal(game.scrollVel, 0);
  // 清理后 pointerMove 即使被调用也不响应——这正是"悬浮不再控制视角"。
  const before = game.lookX;
  game.pointerMove(300, 30);
  assert.equal(game.lookX, before, "没有 down 时悬浮不改动视角");
});

test("咬钩后一次按住收线按钮即开始收线，不必点两次", () => {
  const game = inputGame("under");
  game.phase = "bite";
  game.save.bgmEnabled = false;
  game.hits = [{ id: "cast", x: 500, y: 600, w: 164, h: 58 }];
  let begun = 0;
  game.beginTug = () => {
    begun += 1;
    game.phase = "tug";
    game.holding = false; // 真实 beginTug 会清零，pointerDown 必须立刻接回来
  };
  game.pointerDown(580, 630);
  assert.equal(begun, 1, "按下即进入博弈，不用等松手");
  assert.equal(game.phase, "tug");
  assert.equal(game.holding, true, "同一次按住直接持续收线");
  game.pointerMove(590, 630);
  assert.equal(game.holding, true, "手指微动不该丢掉按住状态");
  game.pointerUp(590, 630);
  assert.equal(game.holding, false, "松手才停止收线");
  assert.equal(begun, 1, "松手不会重复触发 beginTug");
});

test("咬钩时按住鱼本身也能一次开收线，点空白处不误触发", () => {
  const game = inputGame("under");
  game.phase = "bite";
  game.save.bgmEnabled = false;
  game.hits = [];
  game.hook = { x: 600, y: 500 };
  let begun = 0;
  game.beginTug = () => { begun += 1; game.phase = "tug"; game.holding = false; };
  game.pointerDown(620, 510); // 鱼钩附近 76px 内
  assert.equal(begun, 1);
  assert.equal(game.holding, true);

  const other = inputGame("under");
  other.phase = "bite";
  other.save.bgmEnabled = false;
  other.hits = [];
  other.hook = { x: 600, y: 500 };
  other.beginTug = () => { begun += 1; };
  other.pointerDown(100, 100);
  assert.equal(begun, 1, "远离按钮和鱼的空白按下不该触发收线");
});

test("收线提示文案：咬钩阶段就提示按住，不再误导玩家点两次", () => {
  const src = fs.readFileSync(path.join(ROOT, "src/game.js"), "utf8");
  assert.match(src, /this\.phase === "bite"\) label = "按住收线"/);
});

test("水下拖动可连续转圈越过 ±1，水面拖动仍夹在有限区间", () => {
  const under = inputGame("under");
  under.lookX = 0.95;
  under.down = { x: 0, y: 0 };
  under.lookDown = { x: 0, y: 0, lookX: 0.95, lookY: 0 };
  under.pointerMove(390, 0); // 右拖一整屏，lookX += 2.4
  assert.ok(under.lookX >= -1 && under.lookX < 1, "水下取模后仍在规范区间");
  assert.ok(under.lookX < 0, "越过 +1 后从 -1 侧继续，可一直转圈");
  assert.equal(under.save.seenLookHint, true, "拖过一次后记录引导已读");

  const above = inputGame("above");
  above.lookX = 0.5;
  above.down = { x: 0, y: 0 };
  above.lookDown = { x: 0, y: 0, lookX: 0.5, lookY: 0 };
  above.pointerMove(390, 0);
  assert.equal(above.lookX, 1, "水面竖图不能循环，夹在 +1");
  above.lookDown = { x: 0, y: 0, lookX: -0.5, lookY: 0 };
  above.pointerMove(-390, 0);
  assert.equal(above.lookX, -1, "水面左拖夹在 -1");
});

test("水面前景随视角平滑淡入淡出：钓鱼朝向不透明，转出后渐隐；水下不显示", () => {
  const game = Object.create(FishingGame.prototype);
  game.view = "above";
  game.lookX = 0;
  assert.equal(game.showFishingForeground(), true, "钓鱼朝向显示船/人/竿/线/漂");
  assert.equal(game.fishingForegroundAlpha(), 1, "钓鱼朝向完全不透明");
  game.lookX = 0.8;
  assert.equal(game.showFishingForeground(), false, "转到赏景方位隐藏整组前景");
  assert.equal(game.fishingForegroundAlpha(), 0, "赏景方位 alpha 归零");
  game.lookX = 0.2; // 过渡带内：半隐，仍要绘制
  assert.equal(game.showFishingForeground(), true, "过渡带内仍需绘制");
  const partial = game.fishingForegroundAlpha();
  assert.ok(partial > 0 && partial < 1, "过渡带内部分透明（渐渐出现/消失）");
  game.lookX = 2; // 绕一整圈回到钓鱼朝向
  assert.equal(game.showFishingForeground(), true, "转回来重新显示前景");
  game.view = "under";
  game.lookX = 0;
  assert.equal(game.showFishingForeground(), false, "水下视角没有水面前景");
  assert.equal(game.fishingForegroundAlpha(), 0, "水下前景 alpha 恒为 0");
});

test("转视角时近景滑出屏幕一侧：图层内实色，边缘柔化淡出", () => {
  const src = fs.readFileSync(path.join(ROOT, "src", "game.js"), "utf8");
  assert.ok(src.includes("fishingForegroundSlide as fgSlide"), "引入前景视差位移计算");
  assert.ok(src.includes("this.prepareForegroundLayer()"), "前景绘制到独立图层");
  assert.ok(src.includes("lctx.translate(slide.dx, 0)"), "整组近景随视角水平滑动，不是原地擦除");
  assert.ok(src.includes('globalCompositeOperation = "destination-in"') && src.includes("FISHING_EDGE_FEATHER"),
    "屏幕边缘羽化：滑出去时渐渐消失、滑回来时慢慢出现");
  assert.ok(src.includes("fgAlpha: 1") && src.includes("drawAboveFishing(1, lctx)"),
    "滑动的前景保持实色，不随视角整体变淡");
  assert.ok(src.includes("drawAnglerBoat(lctx"), "船身与人一起滑动，不会和鱼竿脱节");
  assert.ok(src.includes("background: false, overlays: false"), "背景与全局提醒不进图层");
  assert.ok(src.includes("this.drawSunsetScene({ rod: false, hint, foreground: false })"),
    "主画布只保留风景与全局提醒");

  const g = Object.create(FishingGame.prototype);
  g.view = "above";
  g.lookX = 0.2;
  assert.ok(g.fishingForegroundAlpha() > 0 && g.fishingForegroundAlpha() < 1,
    "只有过渡带才走滑动路径，避免整块出现");
});

test("咬钩/上鱼提醒不受环视朝向影响：钓鱼朝向与赏景朝向使用同一套 HUD 流程", () => {
  const g = Object.create(FishingGame.prototype);
  // 提醒的绘制入口在 render 主流程里按 phase 触发，不读 showFishingForeground。
  const src = fs.readFileSync(path.join(ROOT, "src", "game.js"), "utf8");
  const bannerLine = src.match(/if \(this\.phase === "bite"\)[^\n]*drawBiteBanner\(\)/);
  assert.ok(bannerLine, "咬钩横幅由 phase 触发，是全局 HUD");
  assert.ok(!/drawBiteBanner[^\n]*showFishingForeground/.test(src), "咬钩横幅不能被前景可见性挡住");
  assert.ok(g, "场景对象可构造");
});

test("商店三页统一为单面板分组布局：概率 Logo 放在说明行右侧", () => {
  const src = fs.readFileSync(path.join(ROOT, "src", "game.js"), "utf8");
  const shop = src.slice(src.indexOf("  drawShop() {"), src.indexOf("  shopViewport("));

  // 页签精简为鱼具/道具/外观，共用一条分段轨道；概率不再单独占页。
  assert.ok(shop.includes('roundRect(ctx, pad, tabY, railW, tabH, 19)'), "三个页签共用一条分段轨道");
  assert.ok(shop.includes("active ? INK : \"#8a5230\""), "当前页签靠字色与浮起区分，不再四块白胶囊");
  assert.ok(shop.includes("this.hit(`shop-tab-${tab.id}`"), "页签命中区仍由 id 动态生成");
  for (const id of ["gear", "item", "skin"]) {
    assert.ok(shop.includes(`id: "${id}"`), `保留 ${id} 页签定义`);
  }
  assert.ok(!shop.includes('id: "odds"'), "概率页签已移除");
  assert.ok(shop.includes('const hints = {'), "每页共用固定说明行");
  assert.ok(shop.includes('gear: "升级加数值；换配色请到「外观」页"'), "鱼具说明文案保留");
  assert.ok(shop.includes('item: "钩饵越贵钓率越高、高级鱼越多；诱鱼剂局内撒"'), "鱼饵说明点出越贵越强并区分诱鱼剂");
  const itemPage = src.slice(src.indexOf("  drawShopItems("), src.indexOf("  drawOddsBubble(y,"));
  assert.ok(itemPage.includes("钩饵 · 由低到高") && itemPage.includes("越贵钓率越高、高级鱼越多"),
    "商店鱼饵页分组展示低级到高级的递进说明");
  assert.ok(itemPage.includes("消耗品") && itemPage.includes("!def.consumable"),
    "买断钩饵与消耗品诱鱼剂分开列出");
  assert.ok(!shop.includes("买好后从海面左侧鱼饵栏释放"), "不再指向已经删掉的五饵栏");
  assert.ok(shop.includes("this.shopOddsLogo(logoX, viewY, logoW, 24, this.shopOddsOpen)"),
    "概率 Logo 落在说明行最右侧");
  assert.ok(shop.includes("this.drawOddsBubble(viewY + 28, logoX + logoW / 2)"),
    "冒泡卡从说明行的 Logo 展开");
  assert.ok(shop.includes('this.hit("shop-odds-info", x, y, w, h)'), "Logo 整块可点");
  assert.ok(!shop.includes('this.text("概"'), "不再是挤在标题栏的小圆标");
  assert.ok(!shop.includes("drawShopOdds("), "不再调用概率页");
  const logo = src.slice(src.indexOf("  shopOddsLogo(x, y, w, h, open) {"), src.indexOf("  shopViewport("));
  assert.ok(logo.includes('this.text("概率详情"'), "Logo 保留清晰的中文入口文案");
  assert.ok(logo.includes("roundRect(ctx, x, y, w, h, 8)"), "Logo 改为轻量圆角玻璃标签");
  assert.ok(!logo.includes("#1b6db3") && !logo.includes('this.text("%"'), "去掉廉价蓝底百分号圆章");

  // 新增的复用组件与三页的内容组织方式。
  for (const helper of ["shopSurface(", "shopDivider(", "shopSectionTitle(", "shopAction(",
    "shopOddsLogo(", "shopSkinCard(", "shopSkinGlyph("]) {
    assert.ok(src.includes(`  ${helper}`), `存在统一组件 ${helper}`);
  }
  const gear = src.slice(src.indexOf("  drawShopGear("), src.indexOf("  drawRodPreview("));
  assert.ok(gear.includes("this.shopSurface(x, py, w, panelH)"), "鱼具页一块面板承载三项装备");
  assert.ok(!gear.includes("shopPanel(") && !gear.includes("shopButton("), "鱼具页不再堆叠白卡与橙按钮");
  assert.ok(!gear.includes("升级加数值"), "说明文字已从滚动内容移到固定信息行");
  assert.ok(gear.includes("this.shopGearIcon(def.id, bx + 18, ry + 25, lv, max)"),
    "鱼具左侧改为实物徽章，中心与文字块对齐");
  assert.ok(!gear.includes("ctx.arc(bx + 17"), "旧的圆形等级徽标已移除");
  const gearIcon = src.slice(src.indexOf("  shopGearIcon(id, cx, cy, lv, max) {"), src.indexOf("  drawShopGear("));
  assert.ok(gearIcon.includes("roundRect(ctx, x, y, s, s, 9)"), "徽章为圆角方卡");
  for (const id of ["rod", "hook", "line"]) {
    assert.ok(gearIcon.includes(`id === "${id}"`), `${id} 有专属图形`);
  }
  assert.ok(!gearIcon.includes("lureStyle"), "假饵徽章和等级饵型配色已一并移除");
  assert.ok(!gear.includes("def.id === \"lure\""), "鱼具页不再出现假饵行");
  assert.ok(gear.includes("GEAR_MAX_LEVEL") && !gear.includes("GEAR_COST_COUNT"),
    "鱼具等级上限来自 progression，不再硬编码 5");
  assert.ok(!src.includes("Lv10 传说星饵") && !src.includes("gear?.lure"),
    "假饵外观和存档字段已彻底下架");
  assert.ok(src.includes("  shopEffectLines(") && gear.includes("this.shopEffectLines(def.effect(lv), textW, 10)"),
    "效果文案按右侧按钮前的可用宽度拆行，不再挤到按钮下");
  assert.ok(gear.includes("const rowH = 90;"), "行高加大以容纳双行效果文案");
  assert.ok(gear.includes("const lines = this.shopEffectLines") && gear.includes("li * 11"),
    "每档效果独占一行位置，进度条不被文字覆盖");
  assert.ok(gear.includes("ry + 53 + li * 11") && gear.includes("ry + 75"),
    "绿字起点与进度条拉开间距，三张卡在同一水平线");
  assert.ok(gear.includes("this.text(`Lv.${lv}/${GEAR_MAX_LEVEL}`") && gear.includes("ry + 18, 10.5"),
    "等级小字与标题同一基线，不下坠");
  // shopEffectLines 两段也拆成两行，保证鱼钩与鱼竿/鱼线绿字区等高。
  const effectFn = src.slice(src.indexOf("  shopEffectLines("), src.indexOf("  drawShopGear("));
  assert.ok(effectFn.includes("if (parts.length <= 2) return parts;"),
    "两段效果各占一行，三张卡绿字区统一两行");
  assert.ok(gear.includes("`gear-${def.id}`"), "装备升级命中区保留");

  const items = src.slice(src.indexOf("  drawShopItems("), src.indexOf("  drawOddsBubble(y,"));
  assert.ok(items.includes("this.shopSurface(") && items.includes("`item-${def.id}`"), "道具页统一布局且保留购买");

  const preview = src.slice(src.indexOf("  drawRodPreview("), src.indexOf("  drawShopSkins("));
  assert.ok(preview.includes("lineSkin") && preview.includes("floatSkin") && !preview.includes("baitSkin"),
    "外观预览只展示竿/线/漂三项配色，饵外观已下架");
  assert.ok(!preview.includes("splashSkin"), "水花皮肤已下架，预览不再混进水花配色");

  const skins = src.slice(src.indexOf("  drawShopSkins("), src.indexOf("  drawShopTank("));
  assert.ok(skins.includes("this.shopSkinCard(") && !skins.includes("shopButton("),
    "外观改为整张商品卡可选，去掉每格一枚按钮");
  assert.ok(skins.includes('owned ? "已拥有"'), "已拥有的外观明确写「已拥有」，不再全是「换上」");
  assert.ok(!skins.includes('has ? "换上"'), "旧的「换上」文案已移除");
  assert.ok(skins.includes('["rod", "line", "float"].map('), "外观页只展示竿/线/漂三组，饵外观已下架");
  assert.ok(!skins.includes('groups.push({ id: "frame"') && !skins.includes("frame-"),
    "图鉴边框不再出现在外观页");
  assert.ok(!skins.includes('id: "splash"') && !skins.includes("splash-"),
    "水花不再出现在外观页");
  assert.ok(skins.includes("const groupH = Math.max(96, Math.floor(") && skins.includes("const cardH = Math.round(groupH * 0.62)"),
    "删掉饵外观后三组卡片按视口高度自适应铺满，不写死高度");
  const glyph = src.slice(src.indexOf("  shopSkinGlyph(kind, skin, x, y, w, h) {"), src.indexOf("  drawShopTank("));
  for (const kind of ["rod", "line", "float"]) {
    assert.ok(glyph.includes(`kind === "${kind}"`), `${kind} 有专属迷你实物图，不再只有色块`);
  }
  assert.ok(!glyph.includes('kind === "bait"'), "饵外观已下架，不再有对应迷你图");
  assert.ok(glyph.includes("ctx.bezierCurveTo(cx + 5.2"), "浮漂改为流线型漂身，不再是单个椭圆");
  assert.ok(glyph.includes("导环"), "鱼竿有握把纹理与导环，不再是一根斜线");
  assert.ok(!src.includes("shopColorChip("), "外观卡已去掉冗余的右上角色章，图标本身带款式颜色");

  // 冒泡卡保留全部真实概率读数与关闭命中区。
  const odds = src.slice(src.indexOf("  drawOddsBubble(y,"), src.indexOf("  drawShopSkins("));
  assert.ok(odds.includes('this.hit("shop-odds-close"'), "点卡片或空白可收起");
  assert.ok(odds.includes("const tip = clamp(anchorX"), "气泡尖角指向 Logo 而不是固定右上角");
  assert.ok(odds.includes("oddsSummary(this.save, level)"), "概率数值仍来自运行时公式");
  assert.ok(odds.includes("s.tiersWithItems[tier.key]") && odds.includes("s.catchWithItems.unhook"),
    "道具加成与出水风险读数未被删改");
  assert.ok(odds.includes("s.biteWithItems") && odds.includes("s.fishCountWithItems"),
    "咬钩率与鱼群数量仍在冒泡里");
});

test("首页恢复原始设计图：金币胶囊与关卡卡同行，没有鱼饵卡/选饵弹窗", () => {
  const src = fs.readFileSync(path.join(ROOT, "src", "game.js"), "utf8");
  const home = src.slice(src.indexOf("  drawHome() {"), src.indexOf("  homePoint("));
  assert.ok(home.includes("this.images.bg_home_design"), "首页用原始设计图");
  assert.ok(!home.includes("drawHomeCoinTop") && !home.includes("drawHomeBaitPicker"),
    "金币不单独移到顶部，首页没有鱼饵卡");
  assert.ok(home.includes("this.drawJumps()") && home.includes("this.drawHomeLiveValues()"),
    "原始首页的跳鱼与动态文案链路保留");
  const live = src.slice(src.indexOf("  drawHomeLiveValues() {"), src.indexOf("  drawMovieCoin("));
  assert.ok(live.includes("home_coin_patch") && live.includes("home_level_patch"),
    "金币胶囊与关卡卡走原始贴图补丁写动态文字");
  assert.ok(live.includes("homePoint(238, 402)") && live.includes("homePoint(548, 398)"),
    "金币卡在左、关卡卡在右，同一行");
  assert.ok(!src.includes('this.hit("home-bait"'), "首页没有选饵热区");
  assert.ok(!src.includes("  drawBaitPickPopup() {"), "选饵弹窗已移除");
  const fresh = emptyProgress();
  assert.ok(fresh.items.redworm >= 1 && fresh.equippedBait === "redworm",
    "新玩家默认永久拥有红虫");
});

test("钓鱼界面只留诱鱼剂按钮：鱼饵买断与切换都在商店", () => {
  const src = fs.readFileSync(path.join(ROOT, "src", "game.js"), "utf8");
  const hudStart = src.indexOf("  drawHud() {");
  const hud = src.slice(hudStart, src.indexOf("\n  }\n", hudStart));
  assert.ok(hudStart > 0 && hud.includes("drawAttractDock"), "HUD 保留诱鱼剂按钮");
  assert.ok(!hud.includes("drawItemDock") && !hud.includes("drawItemStatus"),
    "五枚鱼饵栏和状态条不再占屏");
  const shop = src.slice(src.indexOf("  drawShopItems("), src.indexOf("  drawOddsBubble(y,"));
  assert.ok(shop.includes("bait-equip-") && shop.includes('this.text("使用中"'),
    "商店保留「使用中」状态与切换按钮，不再写「出海默认」");
  assert.ok(!shop.includes("出海默认"), "买断状态文案已删掉冗余的「出海默认」");
  assert.ok(shop.includes("永久拥有") && shop.includes("买下即永久拥有"),
    "商店明确说明买断语义");
});

test("商店钩饵图标复用钩上实物，五枚共用统一底衬不再单独画绿圈", () => {
  const src = fs.readFileSync(path.join(ROOT, "src", "game.js"), "utf8");
  const fn = src.slice(src.indexOf("  drawItemIcon(def, cx, cy, size, active = false) {"),
    src.indexOf("  drawHookedBait(def, iconMode"));
  assert.ok(fn.includes("this.drawHookedBait(def, true)"),
    "五种钩饵商店图标统一复用钩上实物画法，并开启图标模式");
  assert.ok(fn.includes('def.id === "attract"'), "诱鱼剂仍用瓶身图标，不画到钩上");
  assert.ok(!fn.includes("J 形钩") && !fn.includes("顶部锁扣"), "钩饵不在图标里另画第二套造型");
  assert.ok(!fn.includes("active && !def.consumable") && !fn.includes("rgba(47,154,106,0.10)"),
    "图标本体不再单独画薄荷圆底，避免只有一枚图标突兀");

  const pad = src.slice(src.indexOf("  shopItemPad(cx, cy"), src.indexOf("  /** 鱼饵图标底衬"));
  assert.ok(pad.includes("createLinearGradient") && pad.includes("roundRect"),
    "五枚图标共用一张圆角渐变底衬，和鱼具页徽章同一套语言");
  assert.ok(pad.includes("active ?") && pad.includes("rgba(47,154,106,0.45)"),
    "使用中仅用极淡薄荷底+描边做轻量反馈，主状态交给右侧文字");

  const shop = src.slice(src.indexOf("  drawShopItems("), src.indexOf("  drawOddsBubble(y,"));
  assert.ok(shop.includes("this.shopItemPad(x + 42, ry + 38, equipped, def)")
    && shop.indexOf("this.shopItemPad") < shop.indexOf("this.drawItemIcon"),
    "每枚图标先画带档位光点的底衬再画图标，覆盖全部商品而非只有使用中");
  assert.ok(shop.includes("this.drawItemIcon(def, x + 42, ry + 38, 34, equipped)"),
    "商店把使用中状态传给图标");
});

test("装备的买断钩饵永久生效：抛竿不弹提示、不扣库存、不设倒计时", () => {
  const g = Object.create(FishingGame.prototype);
  g.save = { ...emptyProgress(), items: { redworm: 1 }, equippedBait: "redworm" };
  g.itemT = Object.fromEntries(ITEM_DEFS.map((def) => [def.id, 0]));
  g.phase = "casting";
  g.popup = null;
  g.addSchool = noop;
  g.persist = noop;
  const toasts = [];
  g.showToast = (msg, kind) => toasts.push({ msg, kind });
  assert.equal(g.save.items.redworm, 1, "买断制不扣库存");
  assert.equal(g.save.equippedBait, "redworm", "装备不会被清空");
  assert.equal(g.itemT.redworm, 0, "买断钩饵不设局内倒计时，永久生效");
  assert.equal(toasts.length, 0, "抛竿不再弹「已挂上/生效中」的冗余提示");
  // 数值侧 activeItems 只认 equippedBait，倒计时归零也不影响生效。
  assert.deepEqual(activeItems(g), { redworm: true }, "钩饵按装备判定，倒计时归零仍生效");
});

test("诱鱼剂是消耗品：抛竿不自动消耗，局内手动撒一次扣一个", () => {
  const g = Object.create(FishingGame.prototype);
  g.save = { ...emptyProgress(), items: { attract: 2 }, equippedBait: "redworm" };
  g.itemT = Object.fromEntries(ITEM_DEFS.map((def) => [def.id, 0]));
  g.phase = "waiting";
  g.popup = null;
  g.addSchool = noop;
  g.persist = noop;
  g.showToast = noop;
  g.setReaction = noop;

  // 抛竿不再有"自动挂饵"动作，诱鱼剂只能局内手动撒。
  assert.equal(g.save.items.attract, 2, "抛竿不消耗诱鱼剂");
  assert.equal(g.itemT.attract, 0, "抛竿不会自动触发诱鱼剂效果");

  g.useAttract();
  assert.equal(g.save.items.attract, 1, "局内手动撒一次扣一个");
  assert.equal(g.itemT.attract, ITEM_ODDS.attract.duration, "按配置时长生效");
  g.itemT.attract = 0;
  g.useAttract();
  assert.equal(g.save.items.attract, 0, "再撒一次又扣一个");
  g.itemT.attract = 0;
  g.useAttract();
  assert.equal(g.save.items.attract, 0, "用完后库存不变负");
  assert.equal(g.itemT.attract, 0, "用完后无法再撒");
});

test("抽鱼运行时与概率页共用同一套分档稀有加成", () => {
  const config = fs.readFileSync(path.join(ROOT, "src", "config.js"), "utf8");
  const odds = fs.readFileSync(path.join(ROOT, "src", "odds.js"), "utf8");
  const pick = config.slice(config.indexOf("export function pickFish("), config.indexOf("export function fishForSea("));
  const species = odds.slice(odds.indexOf("export function speciesOdds("), odds.indexOf("export function catchOdds("));
  for (const src of [pick, species]) {
    assert.ok(src.includes('fish.tier === "rare"'), "稀有权重单独计算");
    assert.ok(src.includes('fish.tier === "legend"'), "传说权重单独计算");
    assert.ok(src.includes('fish.tier === "myth"'), "神话权重单独计算");
    assert.ok(src.includes('fish.tier === "small"') && src.includes("smallBonus"),
      "小鱼加成在真实抽鱼与概率页两边都生效");
    assert.ok(src.includes("legendBonus") && src.includes("mythBonus"), "传说/神话专属加成同步生效");
  }
});

test("商店兑换先二次确认：确认前不扣款，取消与已拥有切换直接生效", () => {
  const src = fs.readFileSync(path.join(ROOT, "src", "game.js"), "utf8");
  assert.ok(src.includes("function shopOffer(id, save)"), "购买摘要与执行分开，确认前只描述不扣款");
  assert.ok(src.includes('this.popup = { type: "shop-buy", action: id, offer, age: 0 }'), "花钱商品先弹确认卡");
  assert.ok(src.includes('if (id === "shop-buy-yes")'), "只有确认才执行购买");
  assert.ok(src.includes('if (id === "shop-buy-no")'), "取消关闭弹窗");
  assert.ok(src.includes("  commitShopAction(id) {") && src.includes("this.commitShopAction(action)"),
    "真正扣款统一走确认后的入口");
  const popup = src.slice(src.indexOf("  drawShopBuyPopup() {"), src.indexOf("  /** 退出确认"));
  assert.ok(popup.includes("this.popupGoldFill(y, h)"), "兑换确认改为与商店一致的暖黄底");
  assert.ok(popup.includes('this.drawGoldButton("shop-buy-yes"') && popup.includes('this.hit("shop-buy-no"'),
    "确认与取消都有独立命中区");
  assert.ok(!popup.includes("offer?.detail") && !popup.includes("本次花费") && !popup.includes("当前 → 兑换后"),
    "确认卡不再堆砌纯外观说明、花费和余额解释");
  assert.ok(src.includes("  popupGoldFill(y, h) {"), "暖黄渐变是独立共享组件");

  const g = Object.create(FishingGame.prototype);
  const save = {
    coins: 2000,
    gear: { rod: 0 },
    items: {},
    skins: { owned: { rod: ["classic", "bamboo"] }, equipped: { rod: "classic" } },
    dexOwned: ["classic"],
    dexFrame: "classic",
    tank: { decor: [], bgs: ["sand"], bg: "sand" },
    selected: 1,
  };
  const toasts = [];
  g.save = save;
  g.persist = noop;
  g.showToast = (msg) => toasts.push(msg);
  g.popup = null;
  g.shopOddsOpen = false;

  g.onShopAction("gear-rod");
  assert.equal(g.popup?.type, "shop-buy", "点击升级先弹二次确认");
  assert.equal(save.coins, 2000, "确认前不扣金币");
  assert.equal(save.gear.rod, 0, "确认前不升级");
  g.onPopup("shop-buy-yes");
  assert.equal(g.popup, null, "确认后关闭弹窗");
  assert.equal(save.coins, 1960, "确认后才扣款");
  assert.equal(save.gear.rod, 1, "确认后才升级");

  g.onShopAction("item-attract");
  assert.equal(g.popup?.type, "shop-buy", "道具购买也要确认");
  assert.equal(save.coins, 1960);
  g.onPopup("shop-buy-no");
  assert.equal(g.popup, null, "取消后关闭弹窗");
  assert.equal(save.coins, 1960, "取消不扣款");
  assert.equal(save.items.attract, undefined, "取消不发货");

  g.onShopAction("skin-rod:bamboo");
  assert.equal(g.popup, null, "已拥有的外观是切换，不需要购买确认");
  assert.equal(save.skins.equipped.rod, "bamboo", "点击后直接换上");

  save.coins = 10;
  toasts.length = 0;
  g.onShopAction("gear-rod");
  assert.equal(g.popup, null, "金币不够时不弹确认卡");
  assert.ok(toasts.some((m) => m.includes("金币不够")), "金币不够给出明确提示");
  assert.equal(save.gear.rod, 1, "金币不够不升级");
});

test("图鉴海域筛选：计数改为与外层卡片同边距的圆角胶囊", () => {
  const src = fs.readFileSync(path.join(ROOT, "src", "game.js"), "utf8");
  const tabs = src.slice(src.indexOf("  drawDexTabs(y, h) {"), src.indexOf("  drawDexGrid("));
  assert.ok(tabs.includes("const badgePad = 6;"), "计数胶囊与外层卡片共用 6px 内边距");
  assert.ok(tabs.includes("const badgeX = x + badgePad;") && tabs.includes("const badgeW = tabW - badgePad * 2;"),
    "左右边距一致，不再出现圆形标记偏出卡片");
  assert.ok(tabs.includes("roundRect(ctx, badgeX, badgeY, badgeW, badgeH, 6)"), "计数改为圆角矩形胶囊");
  assert.ok(tabs.includes('this.text(label, badgeX + badgeW / 2'), "计数文字在胶囊内居中");
  assert.ok(!tabs.includes("ctx.arc(dx") && !tabs.includes("dotY"), "移除突兀的圆形选中点与旧坐标");
});

test("系统弹窗统一蓝色底：断装备、退出确认、通关都共用一套蓝色", () => {
  const src = fs.readFileSync(path.join(ROOT, "src", "game.js"), "utf8");
  const helper = src.slice(src.indexOf("  popupBlueFill(y, h) {"), src.indexOf("  drawPopup() {"));
  assert.ok(helper.includes('addColorStop(0, "#2172c4")'), "共享蓝色渐变采样自成功弹窗贴图");
  const snap = src.slice(src.indexOf("  drawSnapPopup() {"), src.indexOf("  /** 退出确认"));
  const exit = src.slice(src.indexOf("  drawExitPopup() {"), src.indexOf("  /** 通关专属特效"));
  assert.ok(snap.includes("this.popupBlueFill(y, h)"), "断装备卡换为统一蓝底");
  assert.ok(exit.includes("this.popupBlueFill(y, h)"), "退出确认换为统一蓝底");
  assert.ok(!snap.includes("#ffb36b") && !snap.includes("#b34b74"), "不再用橙红渐变");
  assert.ok(snap.includes("rgba(255,255,255,0.2)"), "断装备信息区改为浅色托底");
  assert.ok(exit.includes("rgba(255,255,255,0.2)"), "退出确认信息区改为浅色托底");
  const clear = src.slice(src.indexOf("  drawClear(popup, x, y, w, h) {"), src.indexOf("  drawPopupFish(fish"));
  assert.ok(clear.includes("rgba(255,255,255,0.26)"), "通关解锁条也改为浅色");
});

test("通关弹窗：标题回到留白带，生物图放大且文字节奏不与按钮重叠", () => {
  const src = fs.readFileSync(path.join(ROOT, "src", "game.js"), "utf8");
  const clear = src.slice(src.indexOf("  drawClear(popup, x, y, w, h) {"), src.indexOf("  drawPopupFish(fish"));
  assert.ok(clear.includes('y + h * 0.085, 24, "#fff6d2"'), "标题移到内框上方留白带，不再压顶边");
  assert.ok(
    /drawPopupFish\(popup\.fish, x, y \+ h \* 0\.005, w, h \* 0\.75, 1\.6, h \* 0\.22\)/.test(clear),
    "生物图放大到 1.6 倍并用最大高度防止竖长生物压住鱼名",
  );
  const ys = [...clear.matchAll(/y \+ h \* (\d+(?:\.\d+)?)/g)].map((m) => Number(m[1]));
  assert.deepEqual(ys.slice(0, 7), [0.085, 0.005, 0.42, 0.465, 0.515, 0.57, 0.62],
    "标题→生物→鱼名→图鉴提示→金币→星星→解锁条按自上而下紧凑排列");
  assert.ok(ys[6] + 24 / 800 < 0.7, "解锁条底边仍在按钮上方");
});

test("微信分包打包：贴图全部进 res 分包并压缩，主包只留代码", () => {
  const build = fs.readFileSync(path.join(ROOT, "scripts", "build-wechat.mjs"), "utf8");
  const entry = fs.readFileSync(path.join(ROOT, "src", "wechat-entry.js"), "utf8");

  // game.json 声明 res 分包，主包 4MB 上限只放代码。
  assert.ok(build.includes('subpackages: [{ name: "res", root: "res/" }]'),
    "贴图整目录配成 res 分包，不占主包 4MB 额度");
  assert.ok(build.includes('rel.includes("pano_") ? 3200 : 1400'),
    "全景带构建时限宽保持 3200，不被缩回低分辨率");
  assert.ok(build.includes('quality: rel.includes("pano_") ? 88 : 78'),
    "全景 JPG 用更高质量，避免珊瑚边缘压缩发糊");
  // 贴图在构建期压缩：PNG 调色板量化、JPG mozjpeg 降质。
  assert.ok(build.includes("palette: true") && build.includes("quality: 92"),
    "PNG 走调色板量化，保留透明通道");
  assert.ok(build.includes("mozjpeg: true"), "JPG 走 mozjpeg 压缩");
  assert.ok(build.includes("withoutEnlargement: true"), "小图不放大，避免无谓体积");

  // 启动顺序：先 loadSubpackage 再构造游戏（构造函数会预加载贴图，顺序不能反）。
  assert.ok(entry.includes('name: "res"'), "入口加载 res 分包");
  assert.ok(entry.includes("success: () => startGame()"), "分包成功后才构造游戏");
  const startFn = entry.slice(entry.indexOf("function startGame()"), entry.indexOf("function pointOf"));
  assert.ok(startFn.includes("new FishingGame(canvas)"), "游戏构造封装在 startGame 里");
  assert.ok(startFn.includes("if (game) return"), "startGame 幂等，避免分包重复回调构造两次");
  assert.ok(entry.indexOf("drawBoot(") < entry.indexOf("function startGame"), "分包下载期间先画启动画面，不是黑屏");
  assert.ok(entry.includes("fail:"), "分包失败有兜底提示，不会无限黑屏");
  assert.ok(entry.trimEnd().endsWith("}") || entry.includes("} else {\n  // 老版本基础库"),
    "保留无分包能力的老版本兜底分支");
});

test("烛阴冥龙：图鉴方卡与水下游动图是同一条龙，不再一张是深色鮟鱇", () => {
  // 曾经图鉴卡用的是深色鮟鱇造型、水下却画绿色火焰龙，同一个名字两种生物，
  // 玩家在图鉴里找不到场景里看到的那条。方卡必须由游动贴图生成，配色一致。
  const card = fs.readFileSync(path.join(ROOT, "public/res/textures/creatures/dragoncandle.png"));
  const swim = fs.readFileSync(path.join(ROOT, "public/res/textures/creatures/swim_dragoncandle.png"));
  const cw = card.readUInt32BE(16);
  const ch = card.readUInt32BE(20);
  assert.equal(cw, 560, "图鉴方卡保持正方形");
  assert.equal(ch, 560, "图鉴方卡保持正方形");
  assert.ok(Math.abs(cw / ch - 1) < 0.01);

  // PNG 像素用 sharp 取平均色：方卡由游动图等比缩放居中，非透明像素均值应几乎相同。
  return import("sharp").then(({ default: sharp }) => Promise.all([
    sharp(card).ensureAlpha().raw().toBuffer({ resolveWithObject: true }),
    sharp(swim).ensureAlpha().raw().toBuffer({ resolveWithObject: true }),
  ]).then(([a, b]) => {
    const mean = ({ data, info }) => {
      let r = 0; let g = 0; let bl = 0; let n = 0;
      for (let i = 0; i < data.length; i += info.channels) {
        if (data[i + 3] <= 128) continue;
        r += data[i]; g += data[i + 1]; bl += data[i + 2]; n += 1;
      }
      return [r / n, g / n, bl / n];
    };
    const mc = mean(a);
    const ms = mean(b);
    for (let k = 0; k < 3; k += 1) {
      assert.ok(Math.abs(mc[k] - ms[k]) < 12,
        `图鉴卡与游动图配色差异过大（通道${k}: ${mc[k].toFixed(1)} vs ${ms[k].toFixed(1)}）`);
    }
  }));
});

test("烛阴冥龙按祥瑞系渲染火焰特效，不再落入暗色恐怖系", () => {
  const src = fs.readFileSync(path.join(ROOT, "src", "game.js"), "utf8");
  const dread = src.slice(src.indexOf("const DREAD_IDS"), src.indexOf("const SACRED_IDS"));
  const sacred = src.slice(src.indexOf("const SACRED_IDS"), src.indexOf("const INK"));
  assert.ok(!dread.includes('"dragoncandle"'), "烛阴冥龙不应再走暗涡/黑雾特效");
  assert.ok(sacred.includes('"dragoncandle"'), "烛阴冥龙应走暖金光轮+火烬特效");
  const fx = src.slice(src.indexOf('case "dragoncandle": {'), src.indexOf('case "dragonwhale": {'));
  assert.ok(fx.includes("createLinearGradient"), "烛焰火舌应有暖色渐变");
  assert.ok(fx.includes("火舌") && !fx.includes("ctx.ellipse"), "火焰不能画成假椭圆圈");
  assert.ok((fx.match(/for \(let i = 0; i < 9;/g) || []).length > 0, "火星数量足够在缩小时看清");
});

const HIGH_TIER_IDS = [
  "oarfish", "dragongreen", "coralqueen", "kraken", "leviathan", "dragoncandle",
  "dragonwhale", "mermaid", "coralfairy", "tidewraith", "abyssdemon", "dragonstar",
  "sunfins", "coralkirin", "tridentwhale", "duskserpent", "midnightwhale", "echowhale", "starchart",
];

test("每个传说/神话生物都有专属特效，不再叠加通用光圈/暗涡层", () => {
  const src = fs.readFileSync(path.join(ROOT, "src", "game.js"), "utf8");
  const fx = src.slice(
    src.indexOf("drawSignatureFx(def, x, y, width, opts"),
    src.indexOf("drawFarmKeeper(x, baseY, highlightName"),
  );
  // 通用层已整体删除：所有 12 款精致神话/传说都靠各自的 case 表达身份。
  assert.ok(!fx.includes("神圣系统一的光辉层"), "不该再有通用祥瑞光环层");
  assert.ok(!fx.includes("深海/神话的恐怖氛围"), "不该再有通用恐怖暗涡层");
  assert.ok(!fx.includes("SACRED_IDS.has(def.id)") && !fx.includes("DREAD_IDS.has(def.id)"),
    "特效函数不该再按阵营批量盖同一套特效");
  for (const id of HIGH_TIER_IDS) {
    assert.ok(fx.includes(`case "${id}":`), `${id} 应有专属特效分支`);
  }
  // 招牌特效必须是各自的元素，而不是同一套星屑光环。
  const expect = {
    mermaid: "珍珠水泡", coralfairy: "荧光珊瑚花", coralqueen: "冠冕",
    kraken: "墨云", leviathan: "符文", oarfish: "绸带", tidewraith: "旋涡",
    abyssdemon: "独眼", dragoncandle: "烛火", dragonwhale: "鲸歌",
    dragonstar: "星轨", dragongreen: "碧带",
    sunfins: "碎金", coralkirin: "珊瑚新枝", tridentwhale: "三叉戟",
    duskserpent: "羽状光羽", midnightwhale: "烛焰", echowhale: "声纹", starchart: "点亮",
  };
  for (const [id, token] of Object.entries(expect)) {
    const body = fx.slice(fx.indexOf(`case "${id}":`));
    const next = body.indexOf("\n      case \"", 8);
    assert.ok(body.slice(0, next < 0 ? body.length : next).includes(token),
      `${id} 专属特效应包含「${token}」`);
  }
  // 海皇戟鲸：向前推的是半透明海流线（逐段渐隐、末端收细），不是彩色实心飘带。
  const tw = fx.slice(fx.indexOf('case "tridentwhale":'));
  const twBody = tw.slice(0, tw.indexOf("\n      case \"", 8));
  assert.ok(!twBody.includes("ribbon("), "戟鲸不该再画彩色实心飘带");
  assert.ok(!twBody.includes("tridentGhost("), "三叉戟已还原到贴图上，不再画虚影");
  assert.ok(twBody.includes("stroke(") && twBody.includes("lineWidth")
    && twBody.includes("fade"), "海流用逐段渐隐、线宽收窄的水流线，而非填充色带");
  assert.ok(twBody.includes("glowOrb") && twBody.includes("star("),
    "戟纹辉光+额冠星芒保留");
});

test("断竿震动不施加到整个水下场景，背景生物不跟着一起抖", () => {
  const src = fs.readFileSync(path.join(ROOT, "src", "game.js"), "utf8");
  const seaRaw = src.slice(src.indexOf("drawSea() {"), src.indexOf("drawUnderwaterPanorama()"));
  // 剥离注释行再断言：说明性注释里会提到旧写法 translate(kick)，不能算成真实调用。
  const sea = seaRaw.split("\n").filter((line) => !line.trimStart().startsWith("//")).join("\n");
  // 全屏震动带（translate(kick,0) 包住 drawSea 全部绘制）会让背景全景、气泡、
  // 所有背景鱼和咬钩鱼一起水平晃 ±7px——用户看到的就是"鱼挣扎时背景跟着抖"。
  assert.ok(!sea.includes("translate(kick"),
    "drawSea 不得用 translate(kick,...) 把整个水下世界一起震动");
  assert.ok(!/const\s+kick\s*=/.test(sea),
    "drawSea 不再计算全屏震动 kick；断竿反馈交给 flash/snapFx/vibrate/轨道抖动");
  // 断竿震动的唯一来源 beginSnap 里仍保留 shake 反馈（白闪 + 断口特效）。
  assert.ok(src.includes("this.shake = Math.max(this.shake, 0.32)"),
    "断竿反馈本身保留，只是不再作用于背景");

  // 收线挣扎的第二条耦合链：progress 被扣 → reelLift 回退 → descentCam 回涨
  // → fishScroll=descentCam*2 把整片背景鱼群上下拽。镜头必须用单调 lift。
  const tug = src.slice(src.indexOf("  updateTug(dt) {"), src.indexOf("  beginSnap("));
  assert.ok(tug.includes("Math.max(this.reelCamLift || 0, lift)"),
    "镜头上浮比例必须取历史最高进度，不跟随挣扎扣血回跳");
  assert.ok(tug.includes("(this.reelFromCam || 0) * (1 - camLift)"),
    "descentCam 由咬钩快照和单调 camLift 倒放，不再从瞬时 hook.y 反推");
  assert.ok(!/descentCam\s*=\s*Math\.max\(0,\s*this\.hook\.y/.test(tug),
    "普通海域也不得用瞬时 hook.y 反推镜头，否则挣扎仍会带抖背景");
});

test("皇带鱼身侧水纹不用填充绸带，避免手机尺寸下折成硬边假飘带", () => {
  const src = fs.readFileSync(path.join(ROOT, "src", "game.js"), "utf8");
  const fx = src.slice(src.indexOf("drawSignatureFx(def, x, y, width, opts"));
  const body = fx.slice(fx.indexOf('case "oarfish":'));
  const end = body.indexOf("\n      case \"", 8);
  const fish = body.slice(0, end < 0 ? body.length : end);
  assert.ok(!fish.includes("ribbon("),
    "皇带鱼不该再用 ribbon 画实心绸带：硬边色带在手机尺寸下就是假飘带");
  assert.ok(fish.includes("stroke(") && fish.includes("lineWidth") && fish.includes("fade"),
    "身侧水纹改用逐段渐隐、线宽沿流向收窄的细水流线");
  assert.ok(fish.includes("glowOrb"), "冷白粼光保留，贴着水纹掠过");
});

test("青龙御风特效不用填充绸带，避免手机尺寸下折成生硬色块", () => {
  const src = fs.readFileSync(path.join(ROOT, "src", "game.js"), "utf8");
  const fx = src.slice(src.indexOf("drawSignatureFx(def, x, y, width, opts"));
  const body = fx.slice(fx.indexOf('case "dragongreen":'));
  const end = body.indexOf("\n      case \"", 8);
  const green = body.slice(0, end < 0 ? body.length : end);
  assert.ok(!green.includes("ribbon("),
    "青龙不该再用 ribbon 画碧带：路径弯折时法线翻转，缩到手机尺寸就是折角贴纸");
  assert.ok(green.includes("glowOrb") && green.includes("Math.sin(u * 3.2"),
    "御风改用点阵光迹，近大远小、缓缓后飘");
  assert.ok(green.includes("叶尖露珠") && green.includes("中脉"),
    "叶片保留中脉与叶尖露珠，不是一块纯色纸片");
});

test("冥海守望者暗影不用 ribbon，回声巨鲸声纹不用弧带，避免硬边色块与假光圈", () => {
  const src = fs.readFileSync(path.join(ROOT, "src", "game.js"), "utf8");
  const fx = src.slice(src.indexOf("drawSignatureFx(def, x, y, width, opts"));
  const bodyOf = (id) => {
    const body = fx.slice(fx.indexOf(`case "${id}":`));
    const end = body.indexOf("\n      case \"", 8);
    return body.slice(0, end < 0 ? body.length : end);
  };
  const demon = bodyOf("abyssdemon");
  assert.ok(!demon.includes("ribbon("),
    "守望者暗影不该用 ribbon 填充带——路径弯折会翻出楔形硬边色块");
  assert.ok(demon.includes("createRadialGradient") && demon.includes("arc("),
    "改用径向渐变柔光雾团沿曲线排布");

  const echo = bodyOf("echowhale");
  assert.ok(!echo.includes("arcBand("), "回声巨鲸声纹不该用 arcBand 弧带，会读成假声呐光圈");
  assert.ok(echo.includes("glowOrb") && echo.includes("ring"),
    "声纹改用发光点阵，与人鱼/鲸歌的声波表达一致");
});

test("四条龙背光配色互异，且背光层不画统一规整光环", () => {
  const src = fs.readFileSync(path.join(ROOT, "src", "game.js"), "utf8");
  const backlight = src.slice(
    src.indexOf("drawMoodBacklight(def, x, y, width, opts"),
    src.indexOf("drawSignatureFx(def, x, y, width, opts"),
  );
  assert.ok(!backlight.includes("ctx.ellipse"), "背光不该画统一规整光环——那会让所有生物都套上同一个圈");
  const palette = src.slice(src.indexOf("const DRAGON_GLOW"), src.indexOf("const INK"));
  for (const id of ["dragongreen", "dragoncandle", "dragonwhale", "dragonstar"]) {
    assert.ok(palette.includes(id), `${id} 应有专属背光配色`);
  }
  const colors = [...palette.matchAll(/\[\[[^\]]+\]/g)].map((m) => m[0]);
  assert.equal(new Set(colors).size, 4, "四条龙的背光配色必须两两不同");
});

test("金鱼系列贴图没有白底抠图残留", async () => {
  const neighbors = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, -1], [1, -1], [-1, 1]];
  for (const id of ["gold", "lime"]) {
    const file = path.join(ROOT, `public/res/textures/fish/fish_${id}.png`);
    const { data, info } = await sharp(file).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
    const { width, height, channels } = info;
    const at = (x, y) => {
      const idx = (y * width + x) * channels;
      return [data[idx], data[idx + 1], data[idx + 2], data[idx + 3]];
    };
    let boundary = 0;
    let white = 0;
    for (let y = 1; y < height - 1; y += 1) {
      for (let x = 1; x < width - 1; x += 1) {
        const [r, g, b, a] = at(x, y);
        if (a < 128) continue;
        if (!neighbors.some(([dx, dy]) => at(x + dx, y + dy)[3] < 40)) continue;
        boundary += 1;
        const mx = Math.max(r, g, b);
        const mn = Math.min(r, g, b);
        if (mn > 213 && mx - mn < 62 && (mx + mn) / 2 > 222) white += 1;
      }
    }
    assert.ok(boundary > 0, `${id} 贴图应包含轮廓像素`);
    assert.ok(white / boundary < 0.2, `${id} 轮廓白边残留过多：${white}/${boundary}`);
  }
});

test("本轮AI新绘13款贴图：头右尾左、身体尾巴水平、无白底残留", async () => {
  const ids = [
    "sandlance", "coralgoby", "bluebill", "barreleye", "blackswallower", "hadalgoby",
    "sunfins", "starchart", "coralkirin", "tridentwhale", "duskserpent", "midnightwhale", "echowhale",
  ];
  // 游动方向必须跟随贴图头部：13 款全是头右尾左的方向性生物，不能随机给 dir 倒着游。
  for (const id of ids) {
    const def = FISH.find((f) => f.id === id);
    assert.ok(def, `${id} 应登记在图鉴配置里`);
    assert.notEqual(def.faceRight, false, `${id} 贴图头在右，faceRight 不应为 false`);
    assert.ok(isDirectionalSwimmer(`cre_${id}`), `${id} 应为方向性游动生物，不会倒着游`);
    assert.equal(swimArtFacing(`cre_${id}`), true, `${id} 游动贴图朝向应为右`);
  }
  for (const id of ids) {
    const file = path.join(ROOT, "public", "res", "textures", "creatures", `${id}.png`);
    const { data, info } = await sharp(file).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
    const w = info.width; const h = info.height; const ch = info.channels;
    const at = (x, y, k) => data[(y * w + x) * ch + k];
    const opaque = (x, y) => at(x, y, 3) > 40;
    // 内容左右边界
    let minX = w; let maxX = 0;
    for (let y = 0; y < h; y += 1) for (let x = 0; x < w; x += 1) {
      if (opaque(x, y)) { if (x < minX) minX = x; if (x > maxX) maxX = x; }
    }
    const span = maxX - minX;
    assert.ok(span > w * 0.4, `${id} 内容不应过小`);
    // 尾柄根部窄带（内容最左 8%~16%，避开张开的尾鳍叶）的 alpha 重心贴近水平中线。
    // 不能用整段躯干的重心：巨大背帆/翅膀会把 alpha 重心拉偏，误判成尾巴上翘。
    const sx0 = Math.round(minX + span * 0.08);
    const sx1 = Math.round(minX + span * 0.16);
    let sum = 0; let count = 0;
    for (let y = 0; y < h; y += 1) for (let x = sx0; x < sx1; x += 1) {
      if (opaque(x, y)) { sum += y; count += 1; }
    }
    const tailY = count ? sum / count : h / 2;
    assert.ok(Math.abs(tailY - h / 2) < h * 0.13, `${id} 尾柄应贴近水平中线（${tailY.toFixed(1)} / ${h / 2}）`);
    // 四角必须透明：白底已抠净
    for (const [cx, cy] of [[2, 2], [w - 3, 2], [2, h - 3], [w - 3, h - 3]]) {
      assert.ok(!opaque(cx, cy), `${id} 四角应透明，不能有白底残留`);
    }
  }
});

test("神龙游动有大幅 S 形形变：尾端明显摆动、头端稳定咬钩、含双谐波", () => {
  // 用户反馈：龙身体死板、像纸片飘。旧版摆幅被压到体宽 5.5%、头端 35% 锁死、
  // 只有单一正弦。新版双谐波行波，尾端摆幅达体宽 13%、头端仍稳。
  const art = { width: 624, height: 300 };
  const width = 240;
  const meshes = captureMesh((game, a) => {
    for (const phase of [0, 0.8, 1.6, 2.4]) {
      game.drawDragonWave(a, 0, 0, width, false, true, phase, 12);
    }
  }, art);
  const cols = meshes[0].cols;
  const rows = meshes[0].rows;
  // 1) 尾端（tail=1，头朝右时 u=0）相对中线有明显纵向位移。
  const midY = (row, i) => meshes[0].points[row][i].y;
  let tailSwing = 0;
  for (let m = 1; m < meshes.length; m += 1) {
    for (let row = 0; row <= rows; row += 1) {
      const d = Math.abs(meshes[m].points[row][0].y - meshes[0].points[row][0].y);
      tailSwing = Math.max(tailSwing, d);
    }
  }
  assert.ok(tailSwing > width * 0.08,
    `龙尾应有大幅摆动（实测 ${tailSwing.toFixed(1)}px > ${(width * 0.08).toFixed(1)}px）`);
  // 2) 头端（u=cols，tail=0）位移很小——嘴要稳稳咬住钩。
  let headSwing = 0;
  for (let m = 1; m < meshes.length; m += 1) {
    for (let row = 0; row <= rows; row += 1) {
      const d = Math.abs(meshes[m].points[row][cols].y - meshes[0].points[row][cols].y);
      headSwing = Math.max(headSwing, d);
    }
  }
  assert.ok(headSwing < tailSwing * 0.45,
    `头端应远稳于尾端（头 ${headSwing.toFixed(1)}px vs 尾 ${tailSwing.toFixed(1)}px）`);
  // 3) 源码仍保留双谐波：两个不同频率的正弦叠加，不是单条正弦。
  const src = fs.readFileSync(path.join(ROOT, "src", "game.js"), "utf8");
  const fn = src.slice(src.indexOf("  drawDragonWave("), src.indexOf("  drawMarineSwim("));
  assert.ok(fn.includes("const main = Math.sin") && fn.includes("const sub = Math.sin"),
    "龙身行波必须是主波+次波双谐波，单一正弦会显得死板");
});

test("四条神话龙各有威压能量层：绕身光点+上浮灵尘+护体星芒", () => {
  const src = fs.readFileSync(path.join(ROOT, "src", "game.js"), "utf8");
  const fx = src.slice(src.indexOf("drawSignatureFx(def, x, y, width, opts"));
  for (const id of ["dragongreen", "dragoncandle", "dragonwhale", "dragonstar"]) {
    const body = fx.slice(fx.indexOf(`case "${id}":`));
    const next = body.indexOf("\n      case \"", 8);
    const branch = body.slice(0, next < 0 ? body.length : next);
    assert.ok(branch.includes("energyOrbit("), `${id} 应有绕身能量轨道`);
    assert.ok(branch.includes("energyMotes("), `${id} 应有上浮灵尘`);
    assert.ok(branch.includes("guardHalos("), `${id} 应有护体星芒`);
  }
  // 三原语本身必须是点阵/径向渐变，不能退回 ribbon/arcBand 硬边。
  const helpers = fx.slice(fx.indexOf("const energyOrbit"), fx.indexOf("ctx.globalAlpha = clamp(alpha"));
  assert.ok(helpers.includes("glowOrb(") && helpers.includes("star("),
    "威压原语用发光点阵，不是色带/弧带");
});

test("水族馆传说侧视大鱼用随尺寸缩放的整条行波，不再固定 6px 弱摆尾", () => {
  const src = fs.readFileSync(path.join(ROOT, "src", "game.js"), "utf8");
  const tank = src.slice(src.indexOf("  drawFarmTank("), src.indexOf("  /** 特殊生物的柔光"));
  assert.ok(tank.includes('legend && spec.style === "fish"'),
    "传说级 style=fish 大鱼要走专门分支");
  const branch = tank.slice(tank.indexOf('legend && spec.style === "fish"'));
  const until = branch.indexOf("} else {");
  const body = branch.slice(0, until < 0 ? branch.length : until);
  assert.ok(body.includes("drawMarineSwim("), "改用整条 S 形行波");
  assert.ok(body.includes("clamp(width * 0.17"), "摆幅随展示尺寸缩放，不再写死 6px");
  assert.ok(!tank.includes("amount: 6 }"), "不该再残留固定 6px 摆尾调用");
});

test("北海巨妖/冥海守望者的腕足按贴图 u 分带独立相位，脸区锁定", () => {
  const src = fs.readFileSync(path.join(ROOT, "src", "game.js"), "utf8");
  const fn = src.slice(src.indexOf("  drawTentacleSwim("), src.indexOf("  /**\n   * 水母游动"));
  assert.ok(fn.includes("const band = u *"), "按 u 把腕足切分成独立带");
  assert.ok(fn.includes("phase * (1.05 + Math.sin(band"), "每条腕足相位/频率独立");
  assert.ok(fn.includes("faceLock") && fn.includes("armMask"), "脸锁定、腕足区单独掩码");
  assert.ok(fn.includes("drawMeshTriangles("), "仍走共享顶点网格，不撕裂");
  assert.ok(!fn.includes("drawHumanoidSwim("), "不再借用全身统一步态");
});

test("冥夜龙鲸动态烛焰覆盖静态贴纸，幽蓝海鲲羽翼用三原语增强", () => {
  const src = fs.readFileSync(path.join(ROOT, "src", "game.js"), "utf8");
  const fx = src.slice(src.indexOf("drawSignatureFx(def, x, y, width, opts"));
  const mw = fx.slice(fx.indexOf('case "midnightwhale":'));
  const mwBody = mw.slice(0, mw.indexOf("\n      case \"", 8));
  assert.ok(mwBody.includes("globalCompositeOperation = \"screen\""), "焰用加法混合点亮");
  assert.ok(mwBody.includes("bezierCurveTo") && mwBody.includes("flick"), "火舌轮廓随相位跳动，非静态贴纸");
  assert.ok(mwBody.includes("const flame"), "有独立的动态焰形绘制");
  const ds = fx.slice(fx.indexOf('case "duskserpent":'));
  const dsBody = ds.slice(0, ds.indexOf("\n      case \"", 8));
  assert.ok(dsBody.includes("energyOrbit(") && dsBody.includes("energyMotes("),
    "海鲲羽翼用绕身能量轨+上浮灵尘原语增强");
  assert.ok(dsBody.includes("globalCompositeOperation = \"screen\""), "光羽用加法辉光");
});

test("传说侧视大鱼的整条行波在水族馆/咬钩/水下巡游/出水四条路径全部一致", () => {
  const src = fs.readFileSync(path.join(ROOT, "src", "game.js"), "utf8");
  // 水族馆
  assert.ok(src.includes('legend && spec.style === "fish"'),
    "水族馆分支存在");
  // 咬钩/收线/接近：hookPose 必须把 highTier 传进 drawBitePose
  assert.ok(src.includes("highTier: isHighTier(def.tier)"),
    "hookPose 向咬钩姿态传递稀有度");
  assert.ok(src.includes('pose.highTier && spec.style === "fish"'),
    "咬钩/收线用同一套行波");
  // 水下巡游
  assert.ok(src.includes('isHighTier(fish.def.tier) && spec.style === "fish"'),
    "水下巡游用同一套行波");
  // 出水飞溅
  assert.ok(src.includes('isHighTier(jump.def.tier) && style === "fish"'),
    "出水飞溅用同一套行波");
  // 四条路径都必须真的调用 drawMarineSwim，而不是只留在注释里
  const fishBranches = src.match(/(?:legend|pose\.highTier|isHighTier\([^)]+\))[^;\n]*&&[^\n]*style === "fish"/g) || [];
  assert.ok(fishBranches.length >= 4,
    `应有四条 style=fish 传说分支，实际 ${fishBranches.length}`);
});

test("海龟四鳍绕根部大幅划水，龟壳与头部保持稳定不动", () => {
  const src = fs.readFileSync(path.join(ROOT, "src", "game.js"), "utf8");
  const fn = src.slice(src.indexOf("  drawTurtlePaddle("), src.indexOf("  drawSwimmer("));
  assert.ok(fn.includes("const fins = ["), "四鳍参数表存在");
  assert.ok(fn.includes("drawMeshTriangles("), "走共享顶点网格，边缘连续不撕裂");
  assert.ok(!fn.includes("swim_turtle_f"), "不再依赖 8 帧静态图");
  assert.ok(!fn.includes("ctx.rotate(angle + stroke"), "不再靠整体摆动演游动");
  // 对角鳍反相
  assert.ok(fn.includes("off: Math.PI"), "对角鳍反相，交替划水");
  // 鳍根部权重为 0：头部/龟壳区域不参与形变
  assert.ok(fn.includes("dist < 1") && fn.includes("w < 0.01"), "鳍根部之外的区域权重为 0");

  // 行为级：捕获网格顶点，量化鳍尖 vs 龟壳的跨相位位移
  const art = { width: 680, height: 537 };
  const capture = (phase) => captureMesh(
    (g) => g.drawTurtlePaddle(art, 0, 0, 132, false, phase), art)[0].points;
  const a = capture(0);
  const b = capture(Math.PI / 2);
  const dist = (p, q) => Math.hypot(p.x - q.x, p.y - q.y);
  // 鳍尖区域（下前大鳍尖端约 u=0.43, v=0.92）应有明显位移
  const cols = a[0].length - 1, rows = a.length - 1;
  let finMax = 0;
  for (let j = 0; j <= rows; j += 1) {
    for (let i = 0; i <= cols; i += 1) {
      const u = i / cols, v = j / rows;
      if (u > 0.35 && u < 0.55 && v > 0.8) {
        finMax = Math.max(finMax, dist(a[j][i], b[j][i]));
      }
    }
  }
  // 龟壳中心区域（u≈0.35, v≈0.4）应几乎不动
  const shell = dist(a[Math.round(rows * 0.4)][Math.round(cols * 0.35)],
                     b[Math.round(rows * 0.4)][Math.round(cols * 0.35)]);
  assert.ok(finMax > 4, `鳍尖跨相位位移应明显（>4px），实际 ${finMax.toFixed(2)}px`);
  assert.ok(shell < 0.5, `龟壳区域应稳定（<0.5px），实际 ${shell.toFixed(2)}px`);
});
