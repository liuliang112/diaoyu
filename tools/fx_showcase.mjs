// 传说/神话特效演示墙：临时工具，把所有鱼设为已钓到，进入水族馆逐展缸截图，
// 再拼成一张对照图，方便直观审视 19 款传说/神话生物的招牌特效。
import { spawn } from "node:child_process";
import { writeFileSync } from "node:fs";
import { FISH } from "../src/config.js";

const CHROME = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const PORT = 9334;
const URL = "http://127.0.0.1:5174/?dev=1";
const OUT = process.argv[2] || "output/fx_showcase.png";
const ONLY_HIGH = process.env.ONLY_HIGH === "1"; // 只展示传说/神话，放大看特效细节
const FISH_IDS = (ONLY_HIGH ? FISH.filter((f) => f.tier === "legend" || f.tier === "myth") : FISH)
  .map((f) => f.id);

const chrome = spawn(CHROME, [
  "--headless=new", "--disable-gpu", "--no-sandbox",
  `--remote-debugging-port=${PORT}`, `--user-data-dir=/tmp/cdp-profile-fx-${Date.now()}`,
  "--window-size=430,900", "--hide-scrollbars", URL,
], { stdio: "ignore" });

function sleep(ms) { return new Promise((r) => setTimeout(r, ms)); }
async function getWs() {
  for (let i = 0; i < 40; i += 1) {
    try {
      const r = await fetch(`http://127.0.0.1:${PORT}/json`);
      const tabs = await r.json();
      const page = tabs.find((t) => t.type === "page");
      if (page) return page.webSocketDebuggerUrl;
    } catch {}
    await sleep(250);
  }
  throw new Error("CDP not ready");
}

const ws = new WebSocket(await getWs());
await new Promise((r) => ws.addEventListener("open", r, { once: true }));
let id = 0;
const pending = new Map();
ws.addEventListener("message", (e) => {
  const m = JSON.parse(e.data);
  if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); }
});
function send(method, params = {}) {
  return new Promise((resolve) => {
    const n = ++id;
    pending.set(n, resolve);
    ws.send(JSON.stringify({ id: n, method, params }));
  });
}
const evaluate = (expression) => send("Runtime.evaluate", {
  expression, awaitPromise: true, returnByValue: true,
});

await send("Page.enable");
await sleep(3500);

// 全解锁 + 进入水族馆，冻结自动轮播（farmAutoPageT 不再推进）。
await evaluate(`(()=>{
  const g=window.__game;
  const ids=${JSON.stringify(FISH_IDS)};
  g.save.caught={}; for(const k of ids) g.save.caught[k]=1;
  g.screen="farm"; g.farmPage=0;
  g.time=2.4; // 固定动画相位，截图稳定
  g.__fxFreeze=true;
  return JSON.stringify({screen:g.screen, page:g.farmPage});
})()`);

const frames = [];
for (let page = 0; page < 6; page += 1) {
  await evaluate(`(()=>{const g=window.__game;g.farmPage=${page};g.time=2.4;return 1})()`);
  // 冻结自动轮播：每次截图前把计时器清零。
  await evaluate(`(()=>{const g=window.__game;g.farmAutoPageT=0;return 1})()`);
  await sleep(500);
  const shot = await send("Page.captureScreenshot", { format: "png", captureBeyondViewport: false });
  const buf = Buffer.from(shot.result.data, "base64");
  const path = `output/.fx_page_${page}.png`;
  writeFileSync(path, buf);
  frames.push(path);
  console.log("shot", path, buf.length);
}

// 拼接：2 列 × 3 行。用 sharp 读取尺寸，统一缩放后拼图。
const sharp = (await import("sharp")).default;
const meta = await sharp(frames[0]).metadata();
const cw = meta.width;
const ch = meta.height;
const cols = 3;
const rows = 2;
const W = cw * cols;
const H = ch * rows;
const composites = [];
for (let i = 0; i < frames.length; i += 1) {
  composites.push({ input: frames[i], left: (i % cols) * cw, top: Math.floor(i / cols) * ch });
}
await sharp({ create: { width: W, height: H, channels: 4, background: "#0b1830" } })
  .composite(composites)
  .png()
  .toFile(OUT);
console.log("saved", OUT, W + "x" + H);
ws.close();
chrome.kill("SIGTERM");
process.exit(0);
