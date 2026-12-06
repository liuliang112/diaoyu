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
  game.itemT = { attract: attractT };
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
  const fxAt = under.indexOf("this.drawBaitFx()");
  const fxCount = (sea.match(/this\.drawBaitFx\(\)/g) || []).length;
  assert.ok(behind > 0 && behind < fishAt, "光效统一画在鱼群之前");
  assert.equal(fxCount, 1, "只保留一处绘制，不再有压在鱼之上的第二层");
  assert.ok(fxAt > 0 && fxAt < hookedAt, "光效早于咬钩生物");
  assert.ok(fxAt < hookAt, "光效早于鱼钩");
  assert.ok(src.includes("this.itemT.attract = Math.min(this.itemT.attract, 0.32)"),
    "咬钩瞬间诱鱼粉快速收尾");
});

test("只有诱鱼剂撒粉，其余鱼饵改成钩尖上的实物，不再冒同款粒子", () => {
  const src = fs.readFileSync(path.join(ROOT, "src", "game.js"), "utf8");
  const fx = src.slice(src.indexOf("  drawBaitFx() {"), src.indexOf("  drawPill("));
  assert.ok(fx.includes("this.drawAttractFx()"), "诱鱼剂保留晶莹粉层");
  assert.ok(!fx.includes("ITEM_DEFS") && !fx.includes("ctx.fillStyle = def.color"),
    "其它鱼饵不再画绕钩粒子，避免看起来跟诱鱼剂一样");

  const hook = src.slice(src.indexOf("  drawHookBait(bx, by) {"), src.indexOf("  /** 商店假饵卡"));
  assert.ok(hook.includes("ITEM_DEFS.find") && hook.includes("this.itemT"),
    "钩尖饵料读取当前生效的消耗鱼饵");
  assert.ok(hook.includes("this.drawHookedBait(activeDef)"), "生效饵改由专门的钩上实物画法绘制");
  assert.ok(!hook.includes("drawItemIcon"), "不再把商店圆形图标贴到钩尖");
  assert.ok(!hook.includes("ctx.arc(0, 1, 13") && !hook.includes("ctx.arc(0, 0, 12"),
    "钩尖不再套深色圆盘与同色圆环");
  assert.ok(hook.includes('def.id !== "attract"'), "诱鱼剂是撒粉，不画成钩上挂件");
});

test("四种钩上饵各有实物轮廓：红虫缠绕、磷虾分节、肝块高光、锁钩亮片", () => {
  const src = fs.readFileSync(path.join(ROOT, "src", "game.js"), "utf8");
  const fn = src.slice(src.indexOf("  drawHookedBait(def) {"), src.indexOf("  /** 商店假饵卡"));
  for (const id of ["redworm", "shrimp", "liver"]) {
    assert.ok(fn.includes(`def.id === "${id}"`), `${id} 有独立的钩上画法`);
  }
  assert.ok(fn.includes("bezierCurveTo") && fn.includes("ellipse") && fn.includes("createLinearGradient"),
    "虫身弯曲、虾节与肝块高光都用真实形状，而不是同一个圆");
  assert.ok(fn.includes('ctx.moveTo(1.5, 3)') && fn.includes('ctx.lineTo(3.5, 10)'),
    "饵体下方有钩尖穿入的短线，读作挂在钩上");
});

test("钩尖实物饵跟着当前生效鱼饵切换，没饵时回退假饵外观", () => {
  const g = Object.create(FishingGame.prototype);
  const { ctx } = recordingCtx();
  g.ctx = ctx;
  g.time = 0;
  g.save = {};
  const drawn = [];
  g.drawHookedBait = (def) => drawn.push(def.id);

  g.itemT = { liver: 8 };
  g.drawHookBait(0, 0);
  assert.deepEqual(drawn, ["liver"], "肝饵生效时钩上画肝饵实物");

  drawn.length = 0;
  g.itemT = { attract: 9 };
  g.drawHookBait(0, 0);
  assert.deepEqual(drawn, [], "诱鱼剂是撒出去的粉，不画成钩上挂件");

  drawn.length = 0;
  g.itemT = {};
  g.drawHookBait(0, 0);
  assert.deepEqual(drawn, [], "没有生效鱼饵时回到假饵外观，不画道具图标");
});
