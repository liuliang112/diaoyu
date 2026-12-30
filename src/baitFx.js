/**
 * 鱼饵视觉分级：与价格/强度同序，越贵光晕越亮、流光越密、星芒越多。
 * 只负责外观，不参与任何概率计算（数值统一在 odds.js）。
 * 与诱鱼剂的「下落晶莹粉末」区分：买断钩饵是贴着饵/钩尖的持续辉光与上浮微光。
 */
export const BAIT_FX = {
  // 300 · 入门：一点暖红光，几乎不抢戏。
  redworm: { tier: 1, color: "#ff7a5c", rgb: "255,122,92", glow: 0.12, radius: 16, motes: 2, stars: 0, ring: 0 },
  // 500 · 进阶：柔橙辉光与少量上浮光点。
  shrimp: { tier: 2, color: "#ffb37a", rgb: "255,179,122", glow: 0.16, radius: 19, motes: 4, stars: 1, ring: 0 },
  // 700 · 中坚：金色光环与一枚脉动星芒。
  corn: { tier: 3, color: "#f5c842", rgb: "245,200,66", glow: 0.20, radius: 22, motes: 6, stars: 1, ring: 0 },
  // 900 · 高阶：紫色双层辉光、两枚星芒与缓慢旋转的细光弧。
  liver: { tier: 4, color: "#b08cff", rgb: "176,140,255", glow: 0.24, radius: 25, motes: 8, stars: 2, ring: 1 },
  // 1200 · 顶级：青蓝流光、三枚十字星与双环星辉。
  minnow: { tier: 5, color: "#7fd4e8", rgb: "127,212,232", glow: 0.28, radius: 28, motes: 11, stars: 3, ring: 2 },
};

/** 买断钩饵的特效档位；诱鱼剂走独立撒粉特效，不在表内。 */
export const baitFx = (id) => BAIT_FX[id] || null;

/** 贴着饵料的柔和径向光晕，三处特效共用同一套视觉语言。 */
export function drawBaitHalo(ctx, fx, cx, cy, radius, intensity = 1) {
  const a = fx.glow * intensity;
  const g = ctx.createRadialGradient(cx, cy, 1, cx, cy, radius);
  g.addColorStop(0, `rgba(${fx.rgb},${a.toFixed(3)})`);
  g.addColorStop(0.55, `rgba(${fx.rgb},${(a * 0.45).toFixed(3)})`);
  g.addColorStop(1, `rgba(${fx.rgb},0)`);
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(cx, cy, radius, 0, Math.PI * 2);
  ctx.fill();
}

/** 四角十字星芒，用于高档鱼饵的闪烁点睛。 */
export function drawBaitStar(ctx, x, y, r, color, alpha = 1) {
  ctx.save();
  ctx.globalAlpha = Math.max(0, Math.min(1, alpha));
  ctx.strokeStyle = color;
  ctx.lineWidth = Math.max(0.7, r * 0.24);
  ctx.lineCap = "round";
  ctx.beginPath();
  ctx.moveTo(x - r, y); ctx.lineTo(x + r, y);
  ctx.moveTo(x, y - r); ctx.lineTo(x, y + r);
  ctx.stroke();
  ctx.restore();
}
