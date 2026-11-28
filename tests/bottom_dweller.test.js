import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

const ROOT = path.resolve(import.meta.dirname, "..");
const gameSrc = fs.readFileSync(path.join(ROOT, "src/game.js"), "utf8");
const presSrc = fs.readFileSync(path.join(ROOT, "src/presentation.js"), "utf8");

test("龙虾/寄居蟹/帝王蟹被判定为底栖，沿缸底爬行", () => {
  const pres = presSrc.slice(presSrc.indexOf("export function isBottomDweller"), presSrc.indexOf("export function aquariumSwimmers"));
  assert.ok(pres.includes('style === "crawl"'), "crawl 风格算底栖");
  const crawls = presSrc.slice(presSrc.indexOf("const CRAWL_KEYS"), presSrc.indexOf("const CRAWL_KEYS") + 120);
  for (const id of ["lobster", "hermitcrab", "kingcrab"]) {
    assert.ok(crawls.includes(id), `${id} 在 crawl 列表里`);
  }
});

test("底栖生物被按下缘埋进沙里定位，不再整个浮在缸底上方", () => {
  const tank = gameSrc.slice(gameSrc.indexOf("  drawFarmTank(box, list, scene) {"), gameSrc.indexOf("  drawFarmTank(") + 6000);
  assert.ok(tank.includes("const buried = swim.bottom ? Math.min(height * 0.3, 16) : 0"),
    "底栖生物身体下缘下陷一截");
  assert.ok(tank.includes("floorY - height / 2 + buried"), "下陷量参与 y 定位");
});

test("底栖叠加贴地阴影 + 刨沙浑浊 + 前景沙堆，做出在泥里爬的埋没感", () => {
  const fn = gameSrc.slice(gameSrc.indexOf("  drawBuriedInSand("), gameSrc.indexOf("  /** 正视玻璃缸"));
  assert.ok(fn.includes("贴地接触阴影") && fn.includes("ctx.ellipse"), "有贴地阴影");
  assert.ok(fn.includes("爬行扬起的浑浊沙云"), "有爬行扬起的泥沙");
  assert.ok(fn.includes("前景沙堆") && fn.includes("ridgeTop"), "有前景沙堆盖住下缘");
  assert.ok(fn.includes("ctx.globalAlpha = 0.55"), "沙堆半透明，避免盖出补丁");
  assert.ok(fn.includes("scene.floor") && fn.includes("scene.floorDark"), "沙色取自场景泥沙色，与背景同源");
});

test("埋沙效果只对底栖生物调用，不影响游动的鱼", () => {
  const tank = gameSrc.slice(gameSrc.indexOf("  drawFarmTank(box, list, scene) {"), gameSrc.indexOf("  /** 正面玻璃"));
  assert.ok(tank.includes("if (swim.bottom) this.drawBuriedInSand("), "只有 bottom 生物埋沙");
});
