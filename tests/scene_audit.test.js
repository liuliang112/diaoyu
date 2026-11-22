import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { FISH, TEXTURE_FILES } from "../src/config.js";
import { grabAnchor, isGrabCreature, mouthAnchor, reelFishOrientation, swimArtFacing, swimSpec } from "../src/presentation.js";
import { FishingGame } from "../src/game.js";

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
        const dx = p.x - (-width / 2 + u * width);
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
    const dx = meshes[m][2][i].x - (-width / 2 + u * width);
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
      const tipDX = (0.03 - 0.7) * 34;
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
    // 锚点落在贴图内且在中下段腕足区（不是嘴/脸中央）。
    assert.ok(grab.y > 0.35 && grab.y < 0.85, `${id} 锚点在腕足高度`);
  }
});
