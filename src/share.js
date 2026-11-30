/**
 * 钓获分享卡片：在离屏 canvas 上画一张竖版邀请图，微信分享给好友时作为卡片图。
 * 视觉是阳光穿透海水的水下光景：明亮青蓝水面、斜射丁达尔光柱、浮游微粒。
 * 只依赖传入的 ctx 与鱼资料，不直接读游戏实例，便于单独测试与复用。
 */

import { TIER_COLORS, TIER_LABEL } from "./config.js";

export const SHARE_W = 750;
export const SHARE_H = 1000;

function roundRect(ctx, x, y, w, h, r) {
  const rr = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rr, y);
  ctx.arcTo(x + w, y, x + w, y + h, rr);
  ctx.arcTo(x + w, y + h, x, y + h, rr);
  ctx.arcTo(x, y + h, x, y, rr);
  ctx.arcTo(x, y, x + w, y, rr);
  ctx.closePath();
}

function setFont(ctx, size, weight = "600") {
  ctx.font = `${weight} ${size}px "PingFang SC", "Microsoft YaHei", sans-serif`;
}

function centerText(ctx, text, x, y, size, color, weight = "600") {
  setFont(ctx, size, weight);
  ctx.fillStyle = color;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(text, x, y);
}

/** 阳光穿透海水的水下光景：明亮青蓝水面、斜射丁达尔光束、浮游微粒。 */
function drawSky(ctx, tierColor) {
  // 海水纵向渐变：顶部是被阳光照亮的水面，越往下越深蓝通透。
  const g = ctx.createLinearGradient(0, 0, 0, SHARE_H);
  g.addColorStop(0, "#8fe3ee");
  g.addColorStop(0.14, "#4dbcd9");
  g.addColorStop(0.4, "#1c8cb8");
  g.addColorStop(0.72, "#0d5c88");
  g.addColorStop(1, "#073c60");
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, SHARE_W, SHARE_H);

  // 水面透下的顶光：正上方一片明亮的光晕。
  const sun = ctx.createRadialGradient(SHARE_W * 0.5, -60, 20, SHARE_W * 0.5, -60, 520);
  sun.addColorStop(0, "rgba(240,253,255,0.9)");
  sun.addColorStop(0.55, "rgba(190,240,250,0.28)");
  sun.addColorStop(1, "rgba(190,240,250,0)");
  ctx.fillStyle = sun;
  ctx.fillRect(0, 0, SHARE_W, 620);

  // 丁达尔光束：每道光拆成多条细带、按高斯分布叠加，横向羽化、纵向渐隐。
  // 不用硬边梯形——那像插了几块三角板；细带叠加的光边缘是柔的、会融进水里。
  ctx.save();
  ctx.globalCompositeOperation = "screen";
  const rays = [
    { x: 105, wTop: 30, wBottom: 170, lean: 58, alpha: 0.13 },
    { x: 300, wTop: 22, wBottom: 125, lean: -42, alpha: 0.16 },
    { x: 485, wTop: 36, wBottom: 200, lean: 74, alpha: 0.11 },
    { x: 655, wTop: 26, wBottom: 150, lean: -58, alpha: 0.14 },
  ];
  const DEPTH = 760;
  const SLICES = 14;
  for (const r of rays) {
    const grad = ctx.createLinearGradient(0, 0, 0, DEPTH);
    grad.addColorStop(0, "rgba(232,251,255,1)");
    grad.addColorStop(0.5, "rgba(198,242,255,0.55)");
    grad.addColorStop(1, "rgba(178,232,255,0)");
    for (let i = 0; i < SLICES; i += 1) {
      const t = (i + 0.5) / SLICES - 0.5;          // -0.5 ~ 0.5
      const falloff = Math.exp(-(t * t) / 0.045);  // 高斯权重，中心亮、边缘淡
      ctx.globalAlpha = r.alpha * falloff;
      const topX = r.x + t * r.wTop;
      const botX = r.x + r.lean + t * r.wBottom;
      const swT = r.wTop / SLICES + 0.6;
      const swB = r.wBottom / SLICES + 0.6;
      ctx.fillStyle = grad;
      const bend = 16; // 中段轻微右弯，模拟水流里光束的自然扭动
      ctx.beginPath();
      ctx.moveTo(topX - swT / 2, 0);
      ctx.lineTo(topX + swT / 2, 0);
      ctx.quadraticCurveTo(botX + swB / 2 + bend, DEPTH * 0.55, botX + swB / 2, DEPTH);
      ctx.lineTo(botX - swB / 2, DEPTH);
      ctx.quadraticCurveTo(botX - swB / 2 + bend, DEPTH * 0.55, topX - swT / 2, 0);
      ctx.closePath();
      ctx.fill();
    }
  }
  ctx.restore();

  // 水面焦散：波峰折射出的细碎亮斑，让水面像真的在透光而不是一根直线。
  ctx.save();
  ctx.globalCompositeOperation = "screen";
  const caustics = [[60, 22, 34, 7], [180, 40, 26, 5], [320, 18, 44, 8], [450, 44, 30, 6],
    [570, 24, 38, 7], [700, 38, 28, 5], [110, 74, 22, 4], [380, 82, 28, 5], [640, 76, 24, 4]];
  for (const [cx, cy, cw, ch] of caustics) {
    const cg = ctx.createRadialGradient(cx, cy, 0, cx, cy, cw);
    cg.addColorStop(0, "rgba(235,253,255,0.34)");
    cg.addColorStop(1, "rgba(235,253,255,0)");
    ctx.fillStyle = cg;
    ctx.save();
    ctx.translate(cx, cy);
    ctx.scale(1, ch / cw);
    ctx.translate(-cx, -cy);
    ctx.beginPath();
    ctx.arc(cx, cy, cw, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }
  ctx.restore();

  // 稀有度氛围光：传说的紫、神话的粉在鱼身后淡淡透出，不抢阳光。
  const glow = ctx.createRadialGradient(SHARE_W / 2, 470, 20, SHARE_W / 2, 470, 320);
  glow.addColorStop(0, `${tierColor}3a`);
  glow.addColorStop(1, `${tierColor}00`);
  ctx.fillStyle = glow;
  ctx.fillRect(0, 220, SHARE_W, 520);

  // 水面波光：断续的柔和亮带，模拟阳光在水面碎成的一片片反光。
  ctx.save();
  ctx.globalCompositeOperation = "screen";
  for (let i = 0; i < 5; i += 1) {
    const y = 34 + i * 15;
    ctx.strokeStyle = `rgba(255,255,255,${0.22 - i * 0.035})`;
    ctx.lineWidth = 3 - i * 0.4;
    for (let seg = 0; seg < 7; seg += 1) {
      const x0 = (seg * 113 + i * 47) % SHARE_W;
      const len = 45 + ((seg * 37 + i * 19) % 60);
      ctx.beginPath();
      for (let x = x0; x <= x0 + len; x += 6) {
        const yy = y + Math.sin(x * 0.045 + i * 1.7) * 3;
        if (x === x0) ctx.moveTo(x, yy);
        else ctx.lineTo(x, yy);
      }
      ctx.stroke();
    }
  }
  ctx.restore();

  // 浮游微粒与气泡：阳光里悬浮的小亮点，增加水下通透感。
  ctx.save();
  const motes = [[92, 240, 5], [648, 300, 7], [150, 420, 4], [600, 470, 5], [540, 200, 3],
    [210, 560, 6], [690, 620, 4], [330, 640, 3], [430, 300, 4], [760, 150, 5]];
  ctx.fillStyle = "rgba(240,253,255,0.5)";
  for (const [bx, by, br] of motes) {
    ctx.beginPath();
    ctx.arc(bx, by, br, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

/** 底部信息卡：半透明深海玻璃，放鱼名、稀有度、战绩与邀请语。 */
function drawInfoCard(ctx, fish, seaName) {
  const cardX = 52;
  const cardY = 672;
  const cardW = SHARE_W - 104;
  const cardH = 208;
  ctx.save();
  ctx.fillStyle = "rgba(6,40,66,0.72)";
  roundRect(ctx, cardX, cardY, cardW, cardH, 26);
  ctx.fill();
  ctx.strokeStyle = "rgba(255,224,160,0.55)";
  ctx.lineWidth = 2.5;
  roundRect(ctx, cardX + 2, cardY + 2, cardW - 4, cardH - 4, 24);
  ctx.stroke();
  ctx.restore();

  const color = TIER_COLORS[fish.tier] || TIER_COLORS.small;
  const tierLabel = TIER_LABEL[fish.tier] || "普通";

  // 稀有度徽章
  const badgeY = cardY + 46;
  const badgeW = 108;
  const badgeH = 34;
  const bx = SHARE_W / 2 - badgeW / 2;
  ctx.fillStyle = color.main;
  roundRect(ctx, bx, badgeY - badgeH / 2, badgeW, badgeH, badgeH / 2);
  ctx.fill();
  centerText(ctx, tierLabel, SHARE_W / 2, badgeY, 18, "#ffffff", "700");

  // 鱼名
  centerText(ctx, fish.name || "神秘海物", SHARE_W / 2, cardY + 90, 38, "#fffdf4", "700");

  // 海域 · 金币
  centerText(ctx, `${seaName || "海洋"}  ·  +${fish.coins || 0} 金币`, SHARE_W / 2, cardY + 128, 19, "#ffe0a0");

  // 分隔线
  ctx.strokeStyle = "rgba(255,255,255,0.18)";
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(cardX + 40, cardY + 150);
  ctx.lineTo(cardX + cardW - 40, cardY + 150);
  ctx.stroke();

  // 邀请语
  centerText(ctx, "我在这里钓到了它，来陪我一起钓鱼吧！", SHARE_W / 2, cardY + 178, 18, "#eaf7ff");
}

/** 顶部标题条与底部行动条。 */
function drawBars(ctx) {
  // 顶部游戏名
  ctx.save();
  ctx.fillStyle = "rgba(14,58,88,0.42)";
  roundRect(ctx, SHARE_W / 2 - 150, 34, 300, 62, 31);
  ctx.fill();
  ctx.restore();
  centerText(ctx, "海钓小乐园", SHARE_W / 2, 66, 34, "#fff8e6", "700");

  // 底部行动条
  const barY = SHARE_H - 104;
  const g = ctx.createLinearGradient(SHARE_W / 2 - 210, 0, SHARE_W / 2 + 210, 0);
  g.addColorStop(0, "#f7c25b");
  g.addColorStop(0.5, "#ffe6a6");
  g.addColorStop(1, "#f7c25b");
  ctx.fillStyle = g;
  roundRect(ctx, SHARE_W / 2 - 210, barY, 420, 66, 33);
  ctx.fill();
  centerText(ctx, "点击进来一起钓鱼  🎣", SHARE_W / 2, barY + 33, 24, "#6b3a05", "700");
}

/**
 * 绘制完整分享卡片到给定 ctx。
 * @param {CanvasRenderingContext2D} ctx 目标画布上下文（尺寸应为 SHARE_W × SHARE_H）
 * @param {object} fish 鱼资料：{ name, tier, coins, colorKey }
 * @param {HTMLImageElement|object} art 鱼的立绘图片（有 width/height 与 drawImage 可用）
 * @param {string} seaName 海域名
 */
export function drawShareCard(ctx, fish, art, seaName) {
  const color = (TIER_COLORS[fish?.tier] || TIER_COLORS.small).main;
  ctx.clearRect(0, 0, SHARE_W, SHARE_H);
  drawSky(ctx, color);

  // 中央鱼立绘：按宽度铺开、限制高度，落在图区中段。
  if (art && art.width && art.height) {
    const maxW = SHARE_W * 0.62;
    const maxH = 430;
    let fw = maxW;
    let fh = fw * (art.height / art.width);
    if (fh > maxH) {
      const k = maxH / fh;
      fh = maxH;
      fw *= k;
    }
    // 立绘下方柔和投影，和背景拉开层次。
    ctx.save();
    ctx.shadowColor = "rgba(6,32,54,0.45)";
    ctx.shadowBlur = 28;
    ctx.shadowOffsetY = 14;
    ctx.drawImage(art, (SHARE_W - fw) / 2, 470 - fh / 2, fw, fh);
    ctx.restore();
  }

  // 先画信息卡，再画顶部/底部条——底部行动条要压在信息卡下方留白处，不能被盖住。
  drawInfoCard(ctx, fish || {}, seaName);
  drawBars(ctx);
}

/** 生成分享标题文案：稀有度越高越有炫耀感。 */
export function shareTitle(fish) {
  const tierLabel = TIER_LABEL[fish?.tier] || "普通";
  const parts = ["我在《海钓小乐园》钓到了"];
  if (fish?.tier === "legend" || fish?.tier === "myth") parts.push("超稀有的");
  else if (fish?.tier === "rare") parts.push("稀有的");
  parts.push(`${fish?.name || "大鱼"}！`);
  return `${parts.join("")}（${tierLabel}）来陪我一起钓鱼吧～`;
}
