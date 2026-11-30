// 用 Chrome CDP 截取游戏画面：等待资源加载 → 进入指定场景 → 可选注入 JS → 截图。
import { spawn } from "node:child_process";
import { writeFileSync } from "node:fs";

const CHROME = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const PORT = 9333;
const URL = "http://127.0.0.1:5174/?dev=1";
const OUT = process.argv[2] || "output/cdp_shot.png";
const INJECT = process.argv[3] || "";

const chrome = spawn(CHROME, [
  "--headless=new", "--disable-gpu", "--no-sandbox",
  `--remote-debugging-port=${PORT}`, `--user-data-dir=/tmp/cdp-profile-diaoyu-${Date.now()}`,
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
function evaluate(expression) {
  return send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true });
}

await send("Page.enable");
await sleep(3500); // 等图片资源与首帧
if (INJECT) {
  const res = await evaluate(INJECT);
  const val = res.result?.result?.value;
  if (val !== undefined) console.log("inject:", val);
  await sleep(Number(process.env.SHOT_WAIT || 1200));
}
const shot = await send("Page.captureScreenshot", { format: "png", captureBeyondViewport: false });
writeFileSync(OUT, Buffer.from(shot.result.data, "base64"));
console.log("saved", OUT);
ws.close();
chrome.kill("SIGTERM");
process.exit(0);
