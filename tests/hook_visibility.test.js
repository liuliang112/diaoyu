import test from "node:test";
import assert from "node:assert/strict";
import { FishingGame } from "../src/game.js";

const noop = () => {};

/** 记录钩贴图绘制次数与鱼线终点，验证「藏钩但线不悬空」。 */
function recordingCtx() {
  const calls = { hookImages: 0, lineEnds: [] };
  const ctx = new Proxy({}, {
    get(target, key) {
      if (key in target) return target[key];
      if (key === "drawImage") return () => { calls.hookImages += 1; };
      if (key === "quadraticCurveTo") return (_cx, _cy, x, y) => { calls.lineEnds.push({ x, y }); };
      return noop;
    },
    set(target, key, value) { target[key] = value; return true; },
  });
  return { ctx, calls };
}

function drawHook({ tier = null, phase = "bite", grab = null } = {}) {
  const game = Object.create(FishingGame.prototype);
  const { ctx, calls } = recordingCtx();
  game.ctx = ctx;
  game.images = { hook: { width: 68, height: 96 } };
  game.save = {};
  game.phase = phase;
  game.time = 1.2;
  game.hook = { x: 300, y: 260, angle: 0 };
  game.hookFacing = true;
  game.hookedHeadRight = true;
  game.hooked = tier ? { tier, colorKey: "small_a", faceRight: true } : null;
  game.hookPose = () => ({ tipX: 250, tipY: 320, grab });
  game.rodTip = () => ({ x: 120, y: 80 });
  game.drawHookBait = noop;
  game.drawLineAndHook();
  return calls;
}

test("普通/中型/稀有咬钩藏钩，传说/神话保留外露钩", () => {
  for (const tier of ["small", "mid", "rare"]) {
    for (const phase of ["bite", "tug"]) {
      const game = Object.create(FishingGame.prototype);
      game.phase = phase;
      game.hooked = { tier };
      assert.equal(game.hookHiddenByBite(), true, `${tier} 在 ${phase} 阶段藏钩`);
    }
  }
  for (const tier of ["legend", "myth"]) {
    const game = Object.create(FishingGame.prototype);
    game.phase = "tug";
    game.hooked = { tier };
    assert.equal(game.hookHiddenByBite(), false, `${tier} 保留外露钩`);
  }
  for (const phase of ["idle", "casting", "waiting", "landing"]) {
    const game = Object.create(FishingGame.prototype);
    game.phase = phase;
    game.hooked = { tier: "small" };
    assert.equal(game.hookHiddenByBite(), false, `${phase} 不触发藏钩`);
  }
});

test("藏钩后鱼线落到鱼嘴，钩贴图不再绘制", () => {
  const calls = drawHook({ tier: "small" });
  assert.equal(calls.hookImages, 0, "普通鱼咬钩时不画外露 J 形钩");
  assert.ok(calls.lineEnds.length >= 2, "鱼线明暗两层都画了");
  for (const end of calls.lineEnds) {
    assert.deepEqual(end, { x: 250, y: 320 }, "线延到钩尖所在的鱼嘴，而不是悬在钩环处");
  }
});

test("传说/神话与空钩正常显示，线仍落在挂线环", () => {
  for (const tier of ["legend", "myth"]) {
    const calls = drawHook({ tier });
    assert.equal(calls.hookImages, 1, `${tier} 仍画钩`);
    for (const end of calls.lineEnds) {
      assert.deepEqual(end, { x: 300, y: 258 }, "高档位保持原有线终点");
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
