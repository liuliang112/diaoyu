// 19 款传说/神话「咬钩特写」演示：逐条设为咬钩目标，进入水下收线阶段，
// 截取单条生物在水下被钓时的真实特效（占屏大、intensity 1.5），拼成对照墙。
import { spawn } from "node:child_process";
import { writeFileSync } from "node:fs";
import sharp from "sharp";
import { FISH } from "../src/config.js";

const CHROME = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const PORT = 9335;
const URL = "http://127.0.0.1:5174/?dev=1";
const OUT = process.argv[2] || "output/fx_bite_showcase.png";
const HIGH = FISH.filter((f) => f.tier === "legend" || f.tier === "myth");
const FISH_IDS = FISH.map((f) => f.id);

const chrome = spawn(CHROME, [
  "--headless=new", "--disable-gpu", "--no-sandbox",
  `--remote-debugging-port=${PORT}`, `--user-data-dir=/tmp/cdp-profile-fxb-${Date.now()}`,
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

// 进入游戏水下、备好一个咬钩场景。
await evaluate(`(()=>{
  const g=window.__game;
  const ids=${JSON.stringify(FISH_IDS)};
  g.save.caught={}; for(const k of ids) g.save.caught[k]=1;
  // 冻结状态推进：只保留 render，避免 update 把注入的咬钩状态改回 intro/above。
  g.update=function(){};
  g.screen="sea"; g.view="under"; g.phase="tug";
  g.hook={x:215,y:470,angle:0};
  g.descentCam=g.fishWorldScroll();
  g.fish=[];
  g.tug={progress:35,stage:"reel",dip:0};
  g.holding=false;
  g.time=2.4;
  g.popup=null;
  return JSON.stringify({screen:g.screen,view:g.view,phase:g.phase});
})()`);

const frames = [];
for (let i = 0; i < HIGH.length; i += 1) {
  const def = HIGH[i];
  const info = await evaluate(`(()=>{
    const g=window.__game;
    const def=${JSON.stringify(def)};
    g.hooked=def; g.hookedHeadRight=true;
    g.phase="tug";
    g.tug={progress:35,stage:"reel",dip:0};
    g.hook={x:215,y:470,angle:0};
    g.time=2.4;
    g.popup=null;
    return JSON.stringify({name:def.name,tier:def.tier,screen:g.screen,view:g.view,phase:g.phase});
  })()`);
  console.log("state", i, info.result?.result?.value);
  await sleep(180);
  const shot = await send("Page.captureScreenshot", { format: "png", captureBeyondViewport: false });
  const buf = Buffer.from(shot.result.data, "base64");
  const path = `output/.fx_bite_${i}.png`;
  writeFileSync(path, buf);
  frames.push({ path, name: def.name, tier: def.tier });
  console.log("shot", i, def.name, def.tier, buf.length);
}

// 拼接：从每张图中央裁出生物区域（430x900 → 裁中间 430x430），4 列排列。
const cropW = 430;
const cropH = 460;
const y0 = 200;
const cols = 5;
const rows = Math.ceil(frames.length / cols);
const cellW = 300;
const cropOutH = Math.round(cropH * (cellW / cropW));
const cellH = cropOutH + 26;
const W = cellW * cols;
const H = cellH * rows;
const sharpMod = (await import("sharp")).default;
const composites = [];
for (let i = 0; i < frames.length; i += 1) {
  const tile = await sharpMod(frames[i].path)
    .extract({ left: 0, top: y0, width: cropW, height: cropH })
    .resize(cellW, cropOutH)
    .png().toBuffer();
  composites.push({ input: tile, left: (i % cols) * cellW, top: Math.floor(i / cols) * cellH + 26 });
}
await sharpMod({ create: { width: W, height: H, channels: 4, background: "#0b1830" } })
  .composite(composites)
  .png()
  .toFile(OUT);
console.log("saved", OUT, W + "x" + H, "frames", frames.map(f => f.name).join(","));
ws.close();
chrome.kill("SIGTERM");
process.exit(0);
