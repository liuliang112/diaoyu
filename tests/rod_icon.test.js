import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

const ROOT = path.resolve(import.meta.dirname, "..");
const gameSrc = fs.readFileSync(path.join(ROOT, "src/game.js"), "utf8");
const progression = fs.readFileSync(path.join(ROOT, "src/progression.js"), "utf8");

const rodBlock = gameSrc.slice(
  gameSrc.indexOf("  shopRodGlyph(skin, x, y, w, h, color, dark, accent) {"),
  gameSrc.indexOf("  /** 四角星光形"),
);

test("6 款鱼竿各有专属造型分支，不再只换颜色", () => {
  for (const id of ["classic", "bamboo", "coral", "abyss", "gold", "star"]) {
    assert.ok(rodBlock.includes(`id === "${id}"`) || rodBlock.includes(`${id}:`),
      `${id} 应有独立造型分支`);
  }
  // 每款一个标志性识别元素
  assert.ok(rodBlock.includes("竹节"), "青竹有竹节");
  assert.ok(rodBlock.includes("珊瑚枝"), "珊瑚有分叉枝");
  assert.ok(rodBlock.includes("发光珠"), "深海有发光珠");
  assert.ok(rodBlock.includes("宝石"), "鎏金有宝石");
  assert.ok(rodBlock.includes("魔法星"), "星河有魔法星");
});

test("深海是圆珠、星河是尖角星，形状一眼可分", () => {
  const abyss = rodBlock.slice(rodBlock.indexOf("// 深海发光珠"), rodBlock.indexOf("// 鎏金宝石"));
  const star = rodBlock.slice(rodBlock.indexOf("// 星河魔法星"), rodBlock.indexOf("// 原木：朴素"));
  assert.ok(abyss.includes("arc(tx, ty") && abyss.includes("RadialGradient"),
    "深海顶端是圆形发光珠 + 径向光晕");
  assert.ok(star.includes("shopStar"), "星河顶端是四角星");
  assert.ok(!star.includes("arc(tx, ty"), "星河不发圆珠，避免和深海撞形");
});

test("竿身弧度按款式区分", () => {
  assert.ok(rodBlock.includes("const bend = {"), "有按 id 配置的弯曲度表");
  const defs = ["classic", "bamboo", "coral", "abyss", "gold", "star"];
  const bendBlock = rodBlock.slice(rodBlock.indexOf("const bend = {"), rodBlock.indexOf("};"));
  for (const id of defs) assert.ok(bendBlock.includes(`${id}:`), `${id} 有独立弧度`);
});

test("握把有锥形手柄 + 卷线轮，一眼是鱼竿", () => {
  assert.ok(rodBlock.includes("锥形手柄"), "握把注释标明锥形");
  assert.ok(rodBlock.includes("ellipse(0, 0, 3.1, 2.2"), "画出卷线轮圆盘");
  assert.ok(rodBlock.includes("rotate(Math.atan2(dyh, dxh))"), "卷线轮跟随握把角度");
});

test("外观卡不再画色章，避免盖住顶端装饰", () => {
  const card = gameSrc.slice(gameSrc.indexOf("  shopSkinCard(kind, skin"), gameSrc.indexOf("  /** 每类外观的迷你实物图"));
  assert.ok(!card.includes("shopColorChip"), "四类外观统一去掉冗余色章");
  assert.ok(!gameSrc.includes("  shopColorChip(color,"), "色章方法本体已移除");
});

test("星河魔法星绘制函数存在且用填充路径", () => {
  const starFn = gameSrc.slice(gameSrc.indexOf("  shopStar(ctx, cx, cy, r, fill) {"), gameSrc.indexOf("  drawShopTank(viewY, viewH) {"));
  assert.ok(starFn.includes("quadraticCurveTo") && starFn.includes("closePath()") && starFn.includes("ctx.fill()"),
    "四角星用二次曲线勾边并填充");
});

test("鱼竿款式配置仍是 6 款且价格递增", () => {
  const rod = progression.slice(
    progression.indexOf('rod: {'),
    progression.indexOf('line: {'),
  );
  const costs = [...rod.matchAll(/cost: (\d+)/g)].map((m) => Number(m[1]));
  assert.equal(costs.length, 6, "6 款鱼竿");
  for (let i = 1; i < costs.length; i += 1) {
    assert.ok(costs[i] > costs[i - 1], `第 ${i + 1} 款应比前一款贵`);
  }
});
