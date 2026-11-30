import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { FishingGame } from "../src/game.js";

const ROOT = path.resolve(import.meta.dirname, "..");
const noop = () => {};

/** 记录 arc / 光晕调用，用来判断诱鱼粉末到底有没有画出来。 */
function recordingCtx() {
  const calls = { arcs: 0, glows: 0 };
  const ctx = new Proxy({}, {
    get(target, key) {
      if (key in target) return target[key];
      if (key === "createRadialGradient") return () => { calls.glows += 1; return { addColorStop: noop }; };
      if (key === "createLinearGradient") return () => ({ addColorStop: noop });
      if (key === "arc") return () => { calls.arcs += 1; };
      return noop;
    },
    set(target, key, value) { target[key] = value; return true; },
  });
  return { ctx, calls };
}

function gameAtPhase(phase, attractT) {
  const game = Object.create(FishingGame.prototype);
  const { ctx, calls } = recordingCtx();
  game.ctx = ctx;
  game.phase = phase;
  game.attractT = attractT;
  game.hook = { x: 200, y: 300 };
  game.time = 1.3;
  return { game, calls };
}

test("诱鱼光效贯穿等待、咬钩、收线：倒计时未到就继续在钩边闪", () => {
  for (const phase of ["idle", "casting", "waiting", "bite", "tug"]) {
    const { game, calls } = gameAtPhase(phase, 8);
    game.drawAttractFx();
    assert.ok(calls.glows > 0, `${phase} 阶段仍有钩边光晕`);
    assert.ok(calls.arcs > 26, `${phase} 阶段粉末粒子仍在绘制（arc=${calls.arcs}）`);
  }
});

test("倒计时到零或鱼钩离水后不再闪：状态与底部读秒一致", () => {
  const expired = gameAtPhase("tug", 0);
  expired.game.drawAttractFx();
  assert.equal(expired.calls.glows, 0, "读秒结束后立刻熄灭");

  const noHook = gameAtPhase("waiting", 8);
  noHook.game.hook = null;
  noHook.game.drawAttractFx();
  assert.equal(noHook.calls.glows, 0, "鱼出水、钩不在水里时不画");
});

test("诱鱼光效始终画在鱼和钩之下，不再糊住咬钩生物", () => {
  const src = fs.readFileSync(path.join(ROOT, "src", "game.js"), "utf8");
  const sea = src.slice(src.indexOf("  drawSea() {"), src.indexOf("  drawToast()"));
  const under = sea.slice(sea.indexOf("this.drawUnderwaterPanorama()"), sea.indexOf("this.drawUnderwaterReaction()"));
  const behind = under.indexOf("const attractBehindFish = true");
  const fishAt = under.indexOf("this.drawSwimmer(fish)");
  const hookAt = under.indexOf("this.drawLineAndHook()");
  const hookedAt = under.indexOf("this.drawHookedFish()");
  const fxAt = under.indexOf("this.drawAttractFx()");
  const fxCount = (sea.match(/this\.drawAttractFx\(\)/g) || []).length;
  assert.ok(behind > 0 && behind < fishAt, "光效统一画在鱼群之前");
  assert.equal(fxCount, 1, "只保留一处绘制，不再有压在鱼之上的第二层");
  assert.ok(fxAt > 0 && fxAt < hookedAt, "光效早于咬钩生物");
  assert.ok(fxAt < hookAt, "光效早于鱼钩");
  assert.ok(src.includes("this.attractT = Math.min(this.attractT, 0.32)"),
    "咬钩瞬间诱鱼粉快速收尾");
});
