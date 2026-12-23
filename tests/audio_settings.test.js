import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { FishingGame } from "../src/game.js";

const ROOT = path.resolve(import.meta.dirname, "..");
const noop = () => {};
const stubCtx = new Proxy({}, {
  get(target, key) {
    if (key in target) return target[key];
    if (key === "createRadialGradient" || key === "createLinearGradient") return () => ({ addColorStop: noop });
    if (key === "measureText") return () => ({ width: 20 });
    return noop;
  },
  set(target, key, value) { target[key] = value; return true; },
});

test("背景音乐预载后循环播放，重复手势不重播，开关能停并复位", async () => {
  const originalAudio = globalThis.Audio;
  const originalFetch = globalThis.fetch;
  const created = [];
  globalThis.fetch = async () => ({ ok: true });
  globalThis.Audio = class FakeAudio {
    constructor(src) {
      this.src = src;
      this.loop = false;
      this.volume = 1;
      this.currentTime = 12;
      this.plays = 0;
      this.pauses = 0;
      created.push(this);
    }
    play() { this.plays += 1; return Promise.resolve(); }
    pause() { this.pauses += 1; }
  };
  try {
    const audio = await import(`../src/sound.js?bgm=${Date.now()}`);
    await audio.primeAudio();
    const bgm = created.find((clip) => clip.src.endsWith("bgm_sea.mp3"));
    assert.ok(bgm, "预载 bgm_sea.mp3");
    assert.equal(audio.isBgmEnabled(), true, "默认开启");
    assert.equal(audio.startBgm(), true);
    assert.equal(bgm.loop, true, "循环播放");
    assert.ok(bgm.volume > 0 && bgm.volume < 1, "背景音乐低于音效音量");
    assert.equal(bgm.plays, 1);
    audio.startBgm();
    assert.equal(bgm.plays, 1, "每次点击补手势时不会从头重播");
    assert.equal(audio.setBgmEnabled(false), false);
    assert.ok(bgm.pauses >= 1, "关闭时暂停播放器");
    assert.equal(bgm.currentTime, 0, "关闭后进度复位");
    assert.equal(audio.startBgm(), false, "关闭状态不再启动");
    assert.equal(audio.setBgmEnabled(true), true);
    assert.equal(bgm.plays, 2, "重新开启后从头播放");
  } finally {
    globalThis.Audio = originalAudio;
    globalThis.fetch = originalFetch;
  }
});

test("首页设置按钮与音乐开关有命中区，切换写回存档并可关闭面板", () => {
  const game = Object.create(FishingGame.prototype);
  game.ctx = stubCtx;
  game.hits = [];
  game.H = 760;
  game.images = {};
  game.save = { bgmEnabled: true, selected: 1 };
  game.drawHomeSettings();
  game.drawHomeHotspots();
  const button = game.hits.find((item) => item.id === "settings");
  const map = game.hits.find((item) => item.id === "map");
  assert.ok(button, "首页有设置热区");
  assert.ok(button.w >= 44 && button.h >= 44, "热区够手指点");
  assert.ok(button.y > map.y + map.h, "设置按钮在地图按钮下方，不重叠");
  assert.equal(button.w, map.w, "与地图球同尺寸，同列节奏");

  game.popup = { type: "settings", age: 0 };
  game.hits = [];
  game.drawSettingsPopup();
  assert.ok(game.hits.some((item) => item.id === "bgm-toggle"), "面板里有背景音乐开关");
  assert.ok(game.hits.some((item) => item.id === "settings-close"), "面板里有完成按钮");

  let persisted = 0;
  game.persist = () => { persisted += 1; };
  game.showToast = noop;
  game.onPopup("bgm-toggle");
  assert.equal(game.save.bgmEnabled, false, "第一次点击关闭音乐");
  assert.equal(persisted, 1, "开关状态立即持久化");
  game.onPopup("bgm-toggle");
  assert.equal(game.save.bgmEnabled, true, "第二次点击重新开启");
  game.onPopup("settings-close");
  assert.equal(game.popup, null, "完成后关闭设置面板");
});

test("老存档与首次点击都会补上背景音乐状态", () => {
  const src = fs.readFileSync(path.join(ROOT, "src", "game.js"), "utf8");
  assert.ok(src.includes("save.bgmEnabled = raw.bgmEnabled !== false;"), "老存档默认开启音乐");
  assert.ok(src.includes("bgmEnabled: true"), "空存档带默认开关");
  assert.ok(src.includes("if (this.save?.bgmEnabled !== false) startBgm();"), "首次用户手势解锁自动播放");
  assert.ok(src.includes('if (popup.type === "settings")'), "设置面板走独立弹窗分支");
  const settings = src.slice(src.indexOf("  drawHomeSettings() {"), src.indexOf("  /** 首页海域地图入口"));
  assert.ok(settings.includes("this.drawCrystalOrb(p.x, p.y, r)"), "设置入口复用水晶球底");
  assert.ok(settings.includes('const r = 74 * scale;'), "球半径与其余入口一致");
  assert.ok(settings.includes('ctx.fillText("设置"'), "球内白字与其余入口同款");
  assert.ok(!settings.includes("this.hit("), "热区统一在 drawHomeHotspots 登记");
});

test("微信端只给真实存在的音频建播放器，缺失音效不再刷 not found", async () => {
  const originalWx = globalThis.wx;
  const created = [];
  // 模拟真实包内容：只有 bgm_sea.mp3，其余音效文件不存在。
  const present = new Set(["res/audio/bgm_sea.mp3"]);
  globalThis.wx = {
    getFileSystemManager: () => ({
      accessSync(path) {
        if (!present.has(path)) throw new Error(`not found: ${path}`);
      },
    }),
    createInnerAudioContext: () => {
      const clip = { src: "", loop: false, volume: 1, play: () => {}, stop: () => {}, pause: () => {} };
      created.push(clip);
      return clip;
    },
  };
  try {
    const audio = await import(`../src/sound.js?wx=${Date.now()}`);
    await audio.primeAudio();
    assert.equal(created.length, 1, "只给存在的 bgm 建播放器，缺失的 4 个音效一律跳过");
    assert.ok(created[0].src.endsWith("bgm_sea.mp3"), "创建的是背景音乐");
  } finally {
    globalThis.wx = originalWx;
  }
});

test("微信端缺少文件探测能力时仍加载 BGM，不因基础库差异丢音乐", async () => {
  const originalWx = globalThis.wx;
  const created = [];
  globalThis.wx = {
    // 故意不提供 getFileSystemManager：老基础库可能没有。
    createInnerAudioContext: () => {
      const clip = { src: "", loop: false, volume: 1, play: () => {}, stop: () => {}, pause: () => {} };
      created.push(clip);
      return clip;
    },
  };
  try {
    const audio = await import(`../src/sound.js?wxfallback=${Date.now()}`);
    await audio.primeAudio();
    assert.equal(created.length, 1, "兜底只加载 BGM");
    assert.ok(created[0].src.endsWith("bgm_sea.mp3"));
  } finally {
    globalThis.wx = originalWx;
  }
});

test("背景音乐文件随 Web 与微信分包一起打包", () => {
  const bgm = path.join(ROOT, "public", "res", "audio", "bgm_sea.mp3");
  assert.ok(fs.statSync(bgm).size > 100000, "音乐文件存在且不是占位文件");
  assert.ok(fs.statSync(bgm).size < 1048576, "压到 1MB 以内，不挤占微信包额度");
  const build = fs.readFileSync(path.join(ROOT, "scripts", "build-wechat.mjs"), "utf8");
  assert.ok(build.includes('cp("public/res/audio", `${outdir}/res/audio`'), "音频随 res 分包复制");
  assert.ok(fs.readFileSync(path.join(ROOT, "src", "sound.js"), "utf8").includes('bgm: ["bgm_sea.mp3"]'),
    "播放器预载同名文件");
});
