/**
 * 音频配置：文件名、音量与「探测不到也照常加载」的策略属于本游戏，
 * 播放与背景音乐状态机由公共库 wx-canvas-kit 提供。
 */
import { createAudioKit } from "../vendor/wx-canvas-kit/src/audio.js";

const FILES = {
  click: ["click.mp3"],
  bite: ["sound_bite.mp3", "bite.mp3"],
  success: ["sound_success.mp3", "success.mp3"],
  escape: ["sound_escape.mp3", "escape.mp3"],
  bgm: ["bgm_sea.mp3"],
};
const BGM_VOLUME = 0.42;

const kit = createAudioKit({
  files: FILES,
  bgm: "bgm",
  bgmVolume: BGM_VOLUME,
  // 微信端用包内相对路径，浏览器端用站点根路径。
  resolveUrl: (file) => {
    const path = `res/audio/${file}`;
    return globalThis.wx ? path : `/${path}`;
  },
  // 背景音乐确定随分包打包：老基础库没有文件探测能力时也要加载。
  fallbackLoad: ["bgm"],
});

export const primeAudio = () => kit.prime();
export const playClick = () => kit.play("click");
export const playBite = () => kit.play("bite");
export const playSuccess = () => kit.play("success");
export const playEscape = () => kit.play("escape");

/** 循环播放背景音乐。浏览器禁止无手势自动播放时由公共库记住意愿，首次点击会再试。 */
export const startBgm = () => kit.startBgm();
export const stopBgm = () => kit.stopBgm();

/** 设置页切换背景音乐：返回最终状态，调用方写入存档。 */
export const setBgmEnabled = (enabled) => kit.setEnabled(enabled);
export const isBgmEnabled = () => kit.isEnabled();
