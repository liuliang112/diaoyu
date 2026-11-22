/**
 * 音效挂载点。不内置音频文件。
 * 放到 public/res/audio/：sound_bite.mp3、sound_success.mp3、sound_escape.mp3。
 * 旧文件名 bite / success / escape 也能接着用。
 */
const FILES = {
  click: ["click.mp3"],
  bite: ["sound_bite.mp3", "bite.mp3"],
  success: ["sound_success.mp3", "success.mp3"],
  escape: ["sound_escape.mp3", "escape.mp3"],
};
const clips = {};

function urlOf(file) {
  const path = `res/audio/${file}`;
  return globalThis.wx ? path : `/${path}`;
}

async function probe(url) {
  if (globalThis.wx) return true;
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
      if (await probe(candidate)) {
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
