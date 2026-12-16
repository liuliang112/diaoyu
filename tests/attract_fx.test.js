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

  const hook = src.slice(src.indexOf("  drawHookBait(bx, by) {"), src.indexOf("  /** 诱鱼剂特效"));
  assert.ok(hook.includes("ITEM_DEFS.find") && hook.includes("this.save?.equippedBait"),
    "钩尖饵料读取当前装备的买断钩饵");
  assert.ok(hook.includes("this.drawHookedBait(activeDef)"),
    "水下钩尖走轻量版实物画法（不传 iconMode），与商店同源但更省细节");
  assert.ok(!hook.includes("drawItemIcon"), "不再把商店圆形图标贴到钩尖");
  assert.ok(!hook.includes("ctx.arc(0, 1, 13") && !hook.includes("ctx.arc(0, 0, 12"),
    "钩尖不再套深色圆盘与同色圆环");
  assert.ok(hook.includes('id !== "attract"'), "诱鱼剂是撒粉，不画成钩上挂件");
});

test("五种钩上饵共用精致语言：渐变塑体积、统一描边、点睛高光，轮廓仍各不相同", () => {
  const src = fs.readFileSync(path.join(ROOT, "src", "game.js"), "utf8");
  const fn = src.slice(src.indexOf("  drawHookedBait(def, iconMode"), src.indexOf("  /** 诱鱼剂特效"));
  for (const id of ["redworm", "shrimp", "liver", "minnow"]) {
    assert.ok(fn.includes(`def.id === "${id}"`), `${id} 有独立的钩上画法`);
  }
  assert.ok(fn.includes("quadraticCurveTo") && fn.includes("ellipse") && fn.includes("createLinearGradient"),
    "虫节、虾身与肝叶都用真实曲线/椭圆塑形，而不是同一个圆");
  assert.ok(!fn.includes('ctx.moveTo(1.5, 3)') && !fn.includes('ctx.lineTo(3.5, 10)'),
    "不画钩尖穿入的暗线：鱼钩本体已表达挂住，商店与水下都不留线头");
  // 统一精致语言：五枚都用渐变塑体积，共用 shine 点睛与 iconMode 图标模式。
  assert.ok((fn.match(/createLinearGradient|createRadialGradient/g) || []).length >= 5,
    "红虫/磷虾/肝饵/小鱼/玉米五类都用渐变塑体积，不再纯色平涂");
  assert.ok(fn.includes("const shine =") && (fn.match(/shine\(/g) || []).length >= 5,
    "五处统一点睛高光，34px 图标下也有质感");
  assert.ok(fn.includes("iconMode") && fn.includes("ctx.scale(1.06, 1.06)"),
    "商店图标模式做放大与点睛，水下钩尖走同源轻量版");
});

test("六种鱼饵一眼可辨：虫分节、虾有额剑尾扇、肝分叶、小鱼有鳍眼、玉米是三粒串、剂是喷雾瓶", () => {
  const src = fs.readFileSync(path.join(ROOT, "src", "game.js"), "utf8");
  const hookFn = src.slice(src.indexOf("  drawHookedBait(def, iconMode"), src.indexOf("  /** 诱鱼剂特效"));
  const iconFn = src.slice(src.indexOf("  drawItemIcon(def, cx"), src.indexOf("  drawHookBait(bx, by)"));

  // 红虫：分节虫串 + 头部触须，不再是和虾撞脸的弯曲条。
  assert.ok(hookFn.includes("分节虫串") && hookFn.includes("const segs"),
    "红虫画成一节节虫体串");
  assert.ok(hookFn.includes("触须") && hookFn.includes("小眼"),
    "红虫有头部触须和小眼，语义是虫不是虾");
  // 磷虾：完整明虾——额剑、尾扇、弓形分节身、长须。
  assert.ok(hookFn.includes("额剑") && hookFn.includes("尾扇") && hookFn.includes("长须"),
    "磷虾是带额剑/尾扇/长须的完整明虾");
  assert.ok(hookFn.includes("尾柄") && hookFn.includes("接住尾扇"),
    "尾扇与虾身之间有尾柄搭接，不再断成两截");
  const shrimpTail = hookFn.slice(hookFn.indexOf("完整明虾"), hookFn.indexOf("弓形虾身四节"));
  assert.ok(shrimpTail.includes("同一个根部") && shrimpTail.includes("tailAxis"),
    "三片尾叶同根、沿虾身主轴呈扇形张开，不朝反方向、不像拼接");
  // 肝饵：分叶肝块，不再是气球圆块。
  assert.ok(hookFn.includes("const lobes") && hookFn.includes("沟壑") && hookFn.includes("分叶肝"),
    "肝饵画成分叶肉块，叶间有沟壑");
  assert.ok(!hookFn.includes("圆气球"), "肝饵不再读作圆气球");
  // 小鱼：完整小鱼——纺锤身、分叉尾鳍、背腹鳍、黑眼，与肝饵的紫叶块明显分家。
  assert.ok(hookFn.includes("纺锤身体") && hookFn.includes("分叉尾鳍") && hookFn.includes("黑眼"),
    "小鱼是带尾鳍/背鳍/黑眼的完整小鱼，一眼可辨不是肝块或叶片");
  // 玉米：三粒串起的甜玉米粒——真实素饵，剥好的玉米粒不画须（须会读成虫子触角）。
  const cornStart = hookFn.indexOf('def.id === "corn"');
  const cornFn = hookFn.slice(cornStart, hookFn.indexOf("} else {", cornStart));
  assert.ok(cornFn.includes("const kernels") && cornFn.includes("纵沟"),
    "玉米饵是三粒带纵沟的玉米粒，一眼可辨不是虫虾肝小鱼");
  assert.ok(!cornFn.includes("quadraticCurveTo(-3, -13") && !cornFn.includes("细金丝"),
    "玉米粒不画翘出的须，避免看起来像虫子触角");

  // 诱鱼剂：喷雾瓶——按压喷头 + 液面，和钩上挂件语义分离。
  assert.ok(iconFn.includes("按压喷头") && iconFn.includes("液面") && iconFn.includes("长须") === false,
    "诱鱼剂是带喷头和液面的喷雾瓶，不画成钩上生物");
});

test("钩尖实物饵跟着当前装备的买断钩饵切换，过了倒计时也一直在", () => {
  const g = Object.create(FishingGame.prototype);
  const { ctx } = recordingCtx();
  g.ctx = ctx;
  g.time = 0;
  const drawn = [];
  g.drawHookedBait = (def) => drawn.push(def.id);

  // 买断钩饵永久挂在钩上，itemT 归零也不回退成红饵。
  g.save = { equippedBait: "liver", items: { liver: 1 } };
  g.itemT = { liver: 0 };
  g.drawHookBait(0, 0);
  assert.deepEqual(drawn, ["liver"], "肝饵已装备时钩上画肝饵实物，倒计时归零也不变");

  drawn.length = 0;
  g.save = { equippedBait: "attract", items: { attract: 2 } };
  g.drawHookBait(0, 0);
  assert.deepEqual(drawn, [], "诱鱼剂是撒出去的粉，不画成钩上挂件");

  drawn.length = 0;
  g.save = { equippedBait: null, items: {} };
  g.drawHookBait(0, 0);
  assert.deepEqual(drawn, [], "没设默认钩饵时画朴素空饵，不读假饵装备也不画道具图标");
});
