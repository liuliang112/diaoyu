import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { shareTitle, drawShareCard, SHARE_W, SHARE_H } from "../src/share.js";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const gameSrc = fs.readFileSync(path.join(ROOT, "src/game.js"), "utf8");
const libShareSrc = fs.readFileSync(path.join(ROOT, "vendor/wx-canvas-kit/src/share.js"), "utf8");
const libCanvasSrc = fs.readFileSync(path.join(ROOT, "vendor/wx-canvas-kit/src/canvas.js"), "utf8");

test("分享标题按稀有度分档，稀有以上带炫耀词", () => {
  const myth = shareTitle({ name: "深渊巨妖", tier: "myth" });
  assert.ok(myth.includes("超稀有"), `神话应带超稀有：${myth}`);
  assert.ok(myth.includes("深渊巨妖") && myth.includes("神话"), myth);
  const rare = shareTitle({ name: "鲸鲨", tier: "rare" });
  assert.ok(rare.includes("稀有的"), `稀有应带稀有词：${rare}`);
  const common = shareTitle({ name: "小丑鱼", tier: "small" });
  assert.ok(!common.includes("稀有"), `普通不该出现稀有词：${common}`);
  assert.ok(common.includes("小丑鱼") && common.includes("普通"));
});

test("分享卡片尺寸为竖版，绘制需要完整卡面输入", () => {
  assert.equal(SHARE_W, 750);
  assert.equal(SHARE_H, 1000);
  assert.ok(SHARE_H > SHARE_W, "分享图是竖版，适配手机与微信卡片");
  assert.equal(typeof drawShareCard, "function");
});

test("成功弹窗与通关弹窗都接入分享按钮，且点击走分享处理", () => {
  assert.ok(gameSrc.includes('this.hit("share", sx, sy, sw, 40)'), "弹窗注册分享按钮热区");
  assert.ok(gameSrc.includes('if (id === "share")'), "onPopup 处理分享点击");
  assert.ok(gameSrc.includes("this.prepareShare(fish)"), "钓获后预生成分享图（微信同步分享要求）");
  assert.ok(gameSrc.includes("this.shareCatch()"), "分享点击调用 shareCatch");
});

test("平台层封装微信/系统/复制三端分享，且分享图可导出", () => {
  assert.ok(libShareSrc.includes("wx.shareAppMessage"), "微信端用 shareAppMessage");
  assert.ok(libShareSrc.includes("navigator.share"), "Web 端用系统分享");
  assert.ok(libShareSrc.includes('execCommand?.("copy")'), "无系统分享时复制链接兜底");
  assert.ok(libCanvasSrc.includes("wx.canvasToTempFilePath"), "微信端导出分享图为临时文件");
  assert.ok(libCanvasSrc.includes("canvas.toDataURL"), "Web 端导出 dataURL");
});
