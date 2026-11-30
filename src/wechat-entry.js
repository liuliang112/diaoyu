/**
 * 微信小游戏入口。微信提供画布，游戏逻辑在 src/game.js。
 * 不登录、不拉起分享面板、没有支付；钓获后由玩家主动点"分享给好友"发起邀请。
 *
 * 贴图放在 res 分包里（主包 4MB 上限装不下），所以必须先 loadSubpackage
 * 再构造 FishingGame——构造函数里会立刻预加载全部贴图，顺序不能反。
 */
import { primeAudio } from "./audio.js";
import { FishingGame } from "./game.js";

const canvas = globalThis.canvas || wx.createCanvas();
const ctx = canvas.getContext("2d");
let game = null;

/** 分包下载期间的启动画面：纯代码绘制，不依赖任何分包贴图。 */
function drawBoot(text) {
  const w = canvas.width;
  const h = canvas.height;
  ctx.fillStyle = "#0f2e42";
  ctx.fillRect(0, 0, w, h);
  ctx.textAlign = "center";
  ctx.fillStyle = "#ffe7ad";
  ctx.font = `bold ${Math.round(w * 0.05)}px sans-serif`;
  ctx.fillText("海钓小乐园", w / 2, h / 2 - w * 0.04);
  ctx.fillStyle = "#9bc6dd";
  ctx.font = `${Math.round(w * 0.032)}px sans-serif`;
  ctx.fillText(text, w / 2, h / 2 + w * 0.06);
}

function startGame() {
  if (game) return;
  game = new FishingGame(canvas);
  // 暴露实例，开发时可在控制台调用 __game.devUnlockAll() 解锁全部海域并发 10 万金币。
  globalThis.__game = game;
  primeAudio();
}

function pointOf(event) {
  const touch = event.changedTouches?.[0] || event.touches?.[0];
  if (!touch) return null;
  const x = [touch.clientX, touch.pageX, touch.x].find((value) => Number.isFinite(value));
  const y = [touch.clientY, touch.pageY, touch.y].find((value) => Number.isFinite(value));
  if (!Number.isFinite(x) || !Number.isFinite(y)) return null;
  return { x, y };
}

wx.onTouchStart((event) => {
  if (!game) return;
  const point = pointOf(event);
  if (point) game.pointerDown(point.x, point.y);
});
wx.onTouchMove((event) => {
  if (!game) return;
  const point = pointOf(event);
  if (point) game.pointerMove(point.x, point.y);
});
wx.onTouchEnd((event) => {
  if (!game) return;
  const point = pointOf(event);
  if (point) game.pointerUp(point.x, point.y);
});
// 触摸被系统手势 / 来电打断时，事件不会走 onTouchEnd，必须主动清掉拖动状态，
// 否则回到游戏后手指没碰到屏幕，视线却会跟着上次的位置乱跳。
wx.onTouchCancel?.(() => game?.cancelPointer());
wx.onWindowResize?.(() => game?.resize());

// 右上角菜单"转发"的默认内容：没有钓获图时也给一条能拉新好友的邀请。
// 注意：active shareAppMessage（钓获弹窗里点分享）由 platform.share 在点击时同步调用，
// 会覆盖这里的内容；两者不冲突。
try {
  wx.onShareAppMessage?.(() => ({
    title: "我在《海钓小乐园》钓到了大鱼，来陪我一起钓鱼吧～",
    query: "from=menu",
  }));
} catch {
  // 老基础库不支持时忽略，游戏中主动分享仍可用。
}

drawBoot("正在加载资源…");
if (typeof wx.loadSubpackage === "function") {
  const task = wx.loadSubpackage({
    name: "res",
    success: () => startGame(),
    fail: (err) => {
      console.error("res 分包加载失败", err);
      drawBoot("资源加载失败，请退出重进重试");
    },
  });
  task?.onProgressUpdate?.((res) => drawBoot(`正在加载资源 ${res.progress}%`));
} else {
  // 老版本基础库没有分包能力时直接启动（资源在主包的旧构建）。
  startGame();
}
