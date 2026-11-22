import { primeAudio } from "../src/audio.js";
import { FishingGame } from "../src/game.js";

const canvas = document.querySelector("#game");
const game = new FishingGame(canvas);
// 暴露实例，方便开发与自动化测试驱动画布状态。
globalThis.__game = game;
// 开发账号：?dev=1 打开即解锁全部海域、图鉴并发 10 万金币，可在控制台调用
// __game.devUnlockAll() 查看返回值；正常入口不会触发。
if (new URLSearchParams(location.search).get("dev") === "1") game.devUnlockAll();
primeAudio();

window.addEventListener("keydown", (event) => {
  if (event.code !== "Space") return;
  const rect = canvas.getBoundingClientRect();
  const x = rect.left + rect.width / 2;
  const y = rect.top + rect.height * 0.62;
  game.pointerDown(x, y);
  game.pointerUp(x, y);
});
