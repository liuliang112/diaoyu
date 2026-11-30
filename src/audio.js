/**
 * 音效与背景音乐挂载点。音频文件放 public/res/audio/：
 * bgm_sea.mp3（35 秒轻响，循环）、sound_bite.mp3、sound_success.mp3、sound_escape.mp3。
 * 旧文件名 bite / success / escape 也能接着用。
 */
const FILES = {
  click: ["click.mp3"],
  bite: ["sound_bite.mp3", "bite.mp3"],
  success: ["sound_success.mp3", "success.mp3"],
  escape: ["sound_escape.mp3", "escape.mp3"],
  bgm: ["bgm_sea.mp3"],
};
const BGM_VOLUME = 0.42;
const clips = {};
let bgmEnabled = true; // 玩家设置：背景音乐是否开启（由存档驱动）
let bgmWanted = false; // 设置开启但音频还没就绪/还没拿到用户手势
let bgmActive = false; // 播放器已收到 play()，避免每次点击都重头播

function urlOf(file) {
  const path = `res/audio/${file}`;
  return globalThis.wx ? path : `/${path}`;
}

/**
 * 探测音频文件是否真实存在，不存在就不要创建播放器。
 * 微信端不能无条件返回 true：给缺失的 src 设进 InnerAudioContext，
 * 开发者工具会刷一屏 "xxx not found" 红字。当前包里只有 bgm_sea.mp3，
 * click/bite/success/escape 四个音效文件尚未产出，探测到缺失就跳过。
 * BGM 确定随分包打包（见 build-wechat.mjs），探测能力不足时仍照常加载，
 * 避免基础库差异导致背景音乐失效。
 */
async function probe(url, name) {
  if (globalThis.wx) {
    const fs = globalThis.wx.getFileSystemManager?.();
    if (typeof fs?.accessSync === "function") {
      try {
        fs.accessSync(url);
        return true;
      } catch {
        return name === "bgm";
      }
    }
    return name === "bgm";
  }
  try {
    const response = await fetch(url, { method: "HEAD" });
    return response.ok;
  } catch {
    return false;
  }
}

export async function primeAudio() {
  await Promise.all(Object.entries(FILES).map(async ([name, files]) => {
    let url = "";
    for (const file of files) {
      const candidate = urlOf(file);
      if (await probe(candidate, name)) {
        url = candidate;
        break;
      }
    }
    if (!url) return;
    try {
      const createInner = globalThis.wx?.createInnerAudioContext;
      if (typeof createInner === "function") {
        const audio = createInner();
        audio.src = url;
        clips[name] = audio;
        return;
      }
      if (typeof Audio === "function") {
        const audio = new Audio(url);
        clips[name] = audio;
      }
    } catch {
      clips[name] = null;
    }
  }));
  // 存档在构造函数里已经写入开关状态；音频就绪后再补一次播放。
  if (bgmWanted) startBgm();
}

function play(name) {
  const clip = clips[name];
  if (!clip) return;
  try {
    if (typeof clip.stop === "function") clip.stop();
    if ("currentTime" in clip) clip.currentTime = 0;
    const result = clip.play?.();
    if (result && typeof result.catch === "function") result.catch(() => {});
  } catch {
    // 没解锁音频或文件坏了时静默跳过。
  }
}

export const playClick = () => play("click");
export const playBite = () => play("bite");
export const playSuccess = () => play("success");
export const playEscape = () => play("escape");

/** 循环播放背景音乐。浏览器禁止无手势自动播放时记下意愿，首次点击会再试。 */
export function startBgm() {
  if (!bgmEnabled) return false;
  bgmWanted = true;
  const clip = clips.bgm;
  if (!clip || bgmActive) return false;
  try {
    clip.loop = true;
    if ("volume" in clip) clip.volume = BGM_VOLUME;
    // 先置位再 play()：HTMLAudio 的 play() 是异步 Promise，等 resolve 再置位会让
    // 首次点击期间重复调用，音乐被反复从 0 秒重播。
    bgmActive = true;
    const result = clip.play?.();
    if (result && typeof result.catch === "function") {
      result.catch(() => { bgmActive = false; });
    }
    return true;
  } catch {
    bgmActive = false;
    return false;
  }
}

/** 停止背景音乐并复位进度，下次开启从头开始。 */
export function stopBgm() {
  bgmWanted = false;
  bgmActive = false;
  const clip = clips.bgm;
  if (!clip) return;
  try {
    clip.pause?.();
    clip.stop?.();
    if ("currentTime" in clip) clip.currentTime = 0;
  } catch {
    // 播放器已释放时静默跳过。
  }
}

/** 设置页切换背景音乐：返回最终状态，调用方写入存档。 */
export function setBgmEnabled(enabled) {
  bgmEnabled = !!enabled;
  if (bgmEnabled) startBgm();
  else stopBgm();
  return bgmEnabled;
}

export function isBgmEnabled() {
  return bgmEnabled;
}
