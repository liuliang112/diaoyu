import test from "node:test";
import assert from "node:assert/strict";
import { FishingGame } from "../src/game.js";
import { FISH } from "../src/config.js";
import { swimSpec } from "../src/presentation.js";

const noop = () => {};

/** 记录钩贴图绘制次数、鱼线终点与浮漂光环中心，验证「藏钩但线不悬空、光圈不飘走」。 */
function recordingCtx() {
  const calls = { hookImages: 0, lineEnds: [], haloCenters: [] };
  const ctx = new Proxy({}, {
    get(target, key) {
      if (key in target) return target[key];
      if (key === "drawImage") return () => { calls.hookImages += 1; };
      if (key === "quadraticCurveTo") return (_cx, _cy, x, y) => { calls.lineEnds.push({ x, y }); };
      if (key === "arc") return (x, y, r) => { if (r === 11) calls.haloCenters.push({ x, y }); };
      return noop;
    },
    set(target, key, value) { target[key] = value; return true; },
  });
  return { ctx, calls };
}

function drawHook({ tier = null, phase = "bite", grab = null, floatId = null, style = null, aboveSurface = false, colorKey = "small_a" } = {}) {
  const game = Object.create(FishingGame.prototype);
  const { ctx, calls } = recordingCtx();
  game.ctx = ctx;
  game.images = { hook: { width: 68, height: 96 } };
  game.save = floatId ? { skins: { equipped: { float: floatId } } } : {};
  game.phase = phase;
  game.landing = phase === "landing" ? { aboveSurface } : null;
  game.time = 1.2;
  game.hook = { x: 300, y: 260, angle: 0 };
  game.hookFacing = true;
  game.hookedHeadRight = true;
  game.hooked = tier ? { tier, colorKey, faceRight: true } : null;
  game.hookPose = () => ({
    tipX: 250, tipY: 320, grab, spec: style ? { style } : null,
    cx: 250, cy: 320, width: 100, height: 100,
  });
  game.rodTip = () => ({ x: 120, y: 80 });
  game.drawHookBait = noop;
  game.view = "under";
  game.waterTop = () => 60;
  game.drawLineAndHook();
  return calls;
}

test("所有稀有度咬钩上拉时都藏钩，出水后才亮相", () => {
  // 传说/神话的抓钩生物若保留外露钩，钩身会垂到鱼体外下方，像「钩子漏出来」。
  // 上拉途中（含 landing 的水下上升段）一律藏钩；真正出水 landing.aboveSurface
  // 之后才让钩压在鱼嘴前亮相。
  for (const tier of ["small", "mid", "rare", "legend", "myth"]) {
    for (const phase of ["bite", "tug"]) {
      const game = Object.create(FishingGame.prototype);
      game.phase = phase;
      game.hooked = { tier };
      assert.equal(game.hookHiddenByBite(), true, `${tier} 在 ${phase} 阶段藏钩`);
    }
  }
  for (const phase of ["idle", "casting", "waiting"]) {
    const game = Object.create(FishingGame.prototype);
    game.phase = phase;
    game.hooked = { tier: "myth" };
    assert.equal(game.hookHiddenByBite(), false, `${phase} 不触发藏钩`);
  }
  const underwater = Object.create(FishingGame.prototype);
  underwater.phase = "landing";
  underwater.hooked = { tier: "small" };
  underwater.landing = { aboveSurface: false };
  assert.equal(underwater.hookHiddenByBite(), true, "landing 水下上升段继续藏钩");

  const surfaced = Object.create(FishingGame.prototype);
  surfaced.phase = "landing";
  surfaced.hooked = { tier: "small" };
  surfaced.landing = { aboveSurface: true };
  assert.equal(surfaced.hookHiddenByBite(), false, "出水后再让钩亮相");
});

test("藏钩后鱼线落到鱼嘴，钩贴图不再绘制", () => {
  const calls = drawHook({ tier: "small" });
  assert.equal(calls.hookImages, 0, "普通鱼咬钩时不画外露 J 形钩");
  assert.ok(calls.lineEnds.length >= 2, "鱼线明暗两层都画了");
  for (const end of calls.lineEnds) {
    assert.deepEqual(end, { x: 250, y: 320 }, "线延到钩尖所在的鱼嘴，而不是悬在钩环处");
  }
});

test("出水后钩重新亮相，水下 landing 上升段仍不画外露钩", () => {
  for (const tier of ["legend", "myth"]) {
    const calls = drawHook({ tier, phase: "landing", aboveSurface: true });
    assert.equal(calls.hookImages, 1, `${tier} 出水后仍画钩`);
    for (const end of calls.lineEnds) {
      assert.deepEqual(end, { x: 300, y: 258 }, "高档位保持原有线终点");
    }
  }
  // 用户截图：阳光浅滩上鱼提示已弹出、鱼还在水下上升，钩却整枚压在贝壳脸上。
  // 现在水下 landing 与 bite/tug 一样藏钩，线落到嘴尖，钩只在出水后亮相。
  for (const tier of ["small", "rare", "legend", "myth"]) {
    const rising = drawHook({ tier, phase: "landing", aboveSurface: false });
    assert.equal(rising.hookImages, 0, `${tier} 水下上升段不画钩`);
    for (const end of rising.lineEnds) {
      assert.deepEqual(end, { x: 250, y: 320 }, "线延到鱼嘴而不是停在露出的钩环处");
    }
  }
  const empty = drawHook({ tier: null, phase: "waiting" });
  assert.equal(empty.hookImages, 1, "未咬钩的空钩照常显示");
  for (const end of empty.lineEnds) {
    assert.deepEqual(end, { x: 300, y: 258 });
  }
});

test("抓钩生物藏钩后线留在手握的钩柄处，不甩到身体外", () => {
  const calls = drawHook({ tier: "small", grab: { x: 0.5, y: 0.6 } });
  assert.equal(calls.hookImages, 0);
  for (const end of calls.lineEnds) {
    assert.deepEqual(end, { x: 300, y: 258 }, "手/触手握住钩柄，线终点保持原位");
  }
});

test("水母藏钩后线末端探进半透明伞帽内，与人鱼钩柄终点区分", () => {
  // 用户反馈：水母线停在钩柄是"贴着"身体不好看，要和水母重叠、没入伞盖里。
  // 水母线终点落在伞帽内偏上（cx+0.1w, cy-0.26h），配合先线后水母的绘制顺序，
  // 半透明伞裙盖住线末端；但只探进伞帽上侧一小截，不落到触手中轴 tipX/tipY，
  // 否则线会从顶端直穿整个伞盖。
  const jelly = drawHook({ tier: "myth", grab: { x: 0.5, y: 0.68 }, style: "jelly" });
  assert.equal(jelly.hookImages, 0);
  for (const end of jelly.lineEnds) {
    assert.deepEqual(end, { x: 260, y: 294 }, "水母线末端探进伞帽内偏上，藏进身体");
  }
  // 人鱼/头足类的手仍握在钩柄上，线终点保持在钩柄，不被水母规则影响。
  const humanoid = drawHook({ tier: "myth", grab: { x: 0.76, y: 0.55 }, style: "soft" });
  for (const end of humanoid.lineEnds) {
    assert.deepEqual(end, { x: 300, y: 258 }, "抓钩生物线终点仍在手握的钩柄处");
  }
});

test("咬钩藏钩后浮漂光圈跟着线落到鱼嘴，不飘在原钩眼处", () => {
  // 荧光绿浮漂的光环此前画在 this.hook.x/y（原始钩眼），藏钩后线已落到鱼嘴 tipX/tipY，
  // 光圈就留在鱼体外右上角像"跑到外面"。必须跟线终点同点。
  const bite = drawHook({ tier: "small", floatId: "glow" });
  assert.ok(bite.haloCenters.length >= 1, "荧光绿浮漂画出了光环");
  for (const c of bite.haloCenters) {
    assert.deepEqual(c, { x: 250, y: 320 }, "光环落在鱼嘴，与线终点一致");
  }
  // 抓钩生物线终点仍在钩柄，光环也应跟随，不能留在别处。
  const grab = drawHook({ tier: "small", grab: { x: 0.5, y: 0.6 }, floatId: "glow" });
  for (const c of grab.haloCenters) {
    assert.deepEqual(c, { x: 300, y: 258 }, "抓钩生物光环落在手握钩柄处");
  }
  // 空钩未藏钩时，光环随钩眼（线终点 y-2），保持原样。
  const waiting = drawHook({ tier: null, phase: "waiting", floatId: "glow" });
  for (const c of waiting.haloCenters) {
    assert.deepEqual(c, { x: 300, y: 258 }, "空钩阶段光环仍在钩眼");
  }
});

test("咬钩/收线阶段鱼仍横着挣扎，只有出水 landing 才立起", () => {
  const game = Object.create(FishingGame.prototype);
  game.hooked = { tier: "small" };
  game.hookedHeadRight = true;
  game.hookFacing = true;
  game.landing = { t: 0.5, riseDur: 1.0 };
  for (const phase of ["bite", "tug", "idle", "casting"]) {
    game.phase = phase;
    assert.equal(game.hangAngle(), 0, `${phase} 阶段不旋转，鱼保持横着游动`);
  }
  game.phase = "landing";
  assert.ok(Math.abs(game.hangAngle()) > 0.01, "landing 阶段开始立起");
});

test("出水鱼头朝上竖直、嘴咬钩：旋转角随上浮平滑到 ±90°，方向随头朝向", () => {
  const game = Object.create(FishingGame.prototype);
  game.hooked = { tier: "small" };
  game.phase = "landing";
  game.landing = { t: 0, riseDur: 1.0 };
  game.hookFacing = true;
  const halfPi = Math.PI / 2;

  // 头朝右：绕鱼嘴逆时针 90°（canvas y 向下时 -π/2 让头转到上方）。
  game.hookedHeadRight = true;
  assert.ok(Math.abs(game.hangAngle()) < 1e-6, "出水起点还没转，鱼仍横着");
  game.landing.t = 0.5;
  const mid = game.hangAngle();
  assert.ok(mid < 0 && Math.abs(mid) < halfPi, "上浮途中平滑立起，介于 0 与 -90°");
  game.landing.t = 1.0;
  assert.ok(Math.abs(game.hangAngle() + halfPi) < 1e-6, "出水完成时头朝上竖直 -90°");

  // 头朝左：方向相反，同样立到 +90°。
  game.hookedHeadRight = false;
  game.landing.t = 1.0;
  assert.ok(Math.abs(game.hangAngle() - halfPi) < 1e-6, "头朝左时立到 +90°");

  // 旋转应绕钩尖（鱼嘴）进行：过渡连续、无跳变。
  game.hookedHeadRight = true;
  let prev = 0;
  for (let t = 0; t <= 1.0001; t += 0.05) {
    game.landing.t = t;
    const a = game.hangAngle();
    assert.ok(Math.abs(a - prev) < halfPi * 0.25, "相邻帧角度无突变");
    prev = a;
  }
});

test("正面圆脸生物出水正立、藏钩不压脸，鱼线吊在身体上缘", () => {
  // 用户截图：扇贝吊出水面的一瞬间，J 形钩横压整张笑脸，还被绕嘴侧翻 90°，难截图。
  // 正面/轴对称生物（扇贝/海星/海胆/蟹/龙虾）贴图本就正立朝前、脸在中央，
  // 应全程不旋转、不亮相钩，线落到身体上缘中央吊起；侧视鱼行为完全不变。
  const frontKeys = ["cre_scallop", "cre_starfish", "cre_urchin", "cre_kingcrab", "cre_hermitcrab", "cre_lobster"];
  for (const key of frontKeys) {
    const game = Object.create(FishingGame.prototype);
    game.phase = "landing";
    game.landing = { t: 1.75, riseDur: 1.0, aboveSurface: true };
    game.hooked = { tier: "small", colorKey: key };
    assert.equal(game.hangAngle(), 0, `${key} 出水保持正立，不侧翻`);
    assert.equal(game.hookHiddenByBite(), true, `${key} 出水仍藏钩，钩不压脸`);
  }
  // 藏钩时线落到身体上缘（cx, cy - 0.4h），不是脸中央的钩尖 (250,320)。
  const surfaced = drawHook({
    tier: "small", phase: "landing", aboveSurface: true, colorKey: "cre_scallop",
  });
  assert.equal(surfaced.hookImages, 0, "扇贝出水不画外露 J 钩");
  for (const end of surfaced.lineEnds) {
    assert.deepEqual(end, { x: 250, y: 280 }, "线吊在身体上缘中央，不穿笑脸");
  }
  // 侧视鱼仍按原样：出水亮相钩、旋转立起。
  const side = Object.create(FishingGame.prototype);
  side.phase = "landing";
  side.landing = { t: 1.0, riseDur: 1.0, aboveSurface: true };
  side.hooked = { tier: "small", colorKey: "small_a" };
  side.hookedHeadRight = true;
  side.hookFacing = true;
  assert.equal(side.hookHiddenByBite(), false, "侧视鱼出水仍让钩亮相");
  assert.ok(Math.abs(side.hangAngle() + Math.PI / 2) < 1e-6, "侧视鱼出水仍竖直立起");
});

test("本来就正立/竖直的生物（水母、头足、海马、人鱼、正面传说）出水不再侧翻 90°", () => {
  // 用户反馈"为什么还有生物能垂直 90 度"：此前 hangAngle 只放行正面圆脸 6 种，
  // 水母/章鱼/乌贼/海马/人鱼/珊瑚女皇/北海巨妖等贴图本就正立或竖直，却被硬转 90° 侧躺。
  // 现在按绘制风格判定，只有原本水平侧视的风格才立起 90°，其余一律保持正立。
  const sideStyles = new Set(["fish", "marine", "dragon", "turtle", "ray"]);
  const seen = new Set();
  let uprightCount = 0, sideCount = 0;
  for (const def of FISH) {
    if (!def.colorKey || seen.has(def.colorKey)) continue;
    seen.add(def.colorKey);
    const game = Object.create(FishingGame.prototype);
    game.phase = "landing";
    game.landing = { t: 1.0, riseDur: 1.0, aboveSurface: true };
    game.hooked = def;
    game.hookedHeadRight = true;
    game.hookFacing = true;
    const a = game.hangAngle();
    if (sideStyles.has(swimSpec(def.colorKey).style)) {
      assert.ok(Math.abs(Math.abs(a) - Math.PI / 2) < 1e-6,
        `${def.name}(${def.colorKey}) 水平侧视贴图应立起 90°，实际 ${a}`);
      sideCount += 1;
    } else {
      assert.equal(a, 0, `${def.name}(${def.colorKey}) 本就正立/竖直，出水不该转 90°`);
      uprightCount += 1;
    }
  }
  assert.ok(uprightCount >= 20 && sideCount >= 45, `覆盖全部生物：正立 ${uprightCount}、侧视立起 ${sideCount}`);
});
