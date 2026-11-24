/**
 * 微信小游戏入口。和塔吊叠叠乐一样：微信提供画布，游戏逻辑在 src/game.js。
 * 不登录、不拉起分享、没有支付。
 */
import { primeAudio } from "./audio.js";
import { FishingGame } from "./game.js";

const canvas = globalThis.canvas || wx.createCanvas();
const game = new FishingGame(canvas);
// 暴露实例，开发时可在控制台调用 __game.devUnlockAll() 解锁全部海域并发 10 万金币。
globalThis.__game = game;

function pointOf(event) {
  const touch = event.changedTouches?.[0] || event.touches?.[0];
  if (!touch) return null;
  const x = [touch.clientX, touch.pageX, touch.x].find((value) => Number.isFinite(value));
  const y = [touch.clientY, touch.pageY, touch.y].find((value) => Number.isFinite(value));
  if (!Number.isFinite(x) || !Number.isFinite(y)) return null;
  return { x, y };
}

wx.onTouchStart((event) => {
  const point = pointOf(event);
  if (point) game.pointerDown(point.x, point.y);
});
wx.onTouchMove((event) => {
  const point = pointOf(event);
  if (point) game.pointerMove(point.x, point.y);
});
wx.onTouchEnd((event) => {
  const point = pointOf(event);
  if (point) game.pointerUp(point.x, point.y);
});
// 触摸被系统手势 / 来电打断时，事件不会走 onTouchEnd，必须主动清掉拖动状态，
// 否则回到游戏后手指没碰到屏幕，视线却会跟着上次的位置乱跳。
wx.onTouchCancel?.(() => game.cancelPointer());
wx.onWindowResize?.(() => game.resize());
primeAudio();
