import test from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import sharp from "sharp";

const ROOT = path.resolve(import.meta.dirname, "..");
const BG = path.join(ROOT, "public/res/textures/bg");

// 六个海域各有专属水下全景，环视背景必须都能无缝循环。
const SEAS = ["shallow", "coral", "blue", "deep", "abyss", "glow"];

/**
 * 水下全景是环视背景，必须左右无缝循环。
 * 真正要保证的是：宽度够覆盖环形滚动、比例合适，且贴图左右边缘天然衔接，不留竖缝。
 * 接缝两侧是原图相邻列，天然连续；不做宽羽化，否则会在珊瑚等高频纹理上抹出一条模糊竖带。
 */
for (const sea of SEAS) {
  const file = path.join(BG, `pano_${sea}.jpg`);

  test(`pano_${sea} 宽度够覆盖环视，比例合适`, async () => {
    const meta = await sharp(file).metadata();
    assert.ok(meta.width >= 2000, `全景宽度 ${meta.width} 应足够环形滚动`);
    const ratio = meta.width / meta.height;
    assert.ok(ratio >= 1.8 && ratio <= 2.3, `全景宽高比 ${ratio.toFixed(2)} 应在宽幅范围`);
  });

  test(`pano_${sea} 左右边缘衔接，不留竖缝`, async () => {
    const { data, info } = await sharp(file).raw().toBuffer({ resolveWithObject: true });
    const { width, height, channels } = info;
    let diff = 0;
    for (let y = Math.floor(height * 0.05); y < Math.floor(height * 0.95); y += 1) {
      const left = (y * width) * channels;
      const right = (y * width + width - 1) * channels;
      for (let c = 0; c < 3; c += 1) diff += Math.abs(data[left + c] - data[right + c]);
    }
    const mean = diff / (Math.floor(height * 0.9) * 3);
    assert.ok(mean < 12, `左右边缘平均色差 ${mean.toFixed(2)} 过大，环视会出现竖缝`);
  });
}

test("六个海域的水下全景各不相同，不共用一张图", async () => {
  const hashes = new Set();
  for (const sea of SEAS) {
    const data = await sharp(path.join(BG, `pano_${sea}.jpg`)).resize(32, 16).raw().toBuffer();
    hashes.add(data.toString("base64"));
  }
  assert.equal(hashes.size, SEAS.length, "每个海域应有各自不同的海景全景");
});

test("水面全景首尾完全相等，且没有高斯模糊抹平带", async () => {
  const file = path.join(BG, "pano_above_v2.png");
  const { data, info } = await sharp(file).raw().toBuffer({ resolveWithObject: true });
  const { width, height, channels } = info;

  // 贴图已在最佳切点卷绕，首尾列必须逐行相等（PNG 无损，JPEG 会因块效应破功）。
  let seam = 0;
  for (let y = Math.floor(height * 0.05); y < Math.floor(height * 0.95); y += 1) {
    const left = y * width * channels;
    const right = (y * width + width - 1) * channels;
    for (let c = 0; c < 3; c += 1) seam += Math.abs(data[left + c] - data[right + c]);
  }
  const seamMean = seam / (Math.floor(height * 0.9) * 3);
  assert.ok(seamMean < 12, `水面全景首尾色差 ${seamMean.toFixed(2)} 过大`);

  // 旧版把左右各 10% 压成模糊色，会留下一条竖向糊带；现在边缘纹理必须完整。
  const gradient = (x) => {
    let sum = 0;
    for (let y = 0; y < height; y += 1) {
      const p = y * width * channels + x * channels;
      const q = p + channels;
      for (let c = 0; c < 3; c += 1) sum += Math.abs(data[p + c] - data[q + c]);
    }
    return sum / (height * 3);
  };
  let edge = 0;
  let edgeN = 0;
  for (let x = 0; x < 64; x += 1) { edge += gradient(x) + gradient(width - 2 - x); edgeN += 2; }
  let mid = 0;
  let midN = 0;
  for (let x = Math.floor(width / 2) - 128; x < Math.floor(width / 2) + 128; x += 1) {
    mid += gradient(x); midN += 1;
  }
  const ratio = (edge / edgeN) / (mid / midN);
  assert.ok(ratio > 0.35, `水面全景边缘纹理 ${ratio.toFixed(2)} 过低，接缝被模糊抹平了`);

  // 卷绕会把源图自身的原始边缘搬到贴图内部。逐列扫描整幅图，任何残留的
  // 竖直接缝都会在这一列形成突增（正常云层纹理相邻列差约 1~3）。
  let worst = 0;
  let worstX = -1;
  for (let x = 0; x < width - 1; x += 1) {
    const g = gradient(x);
    if (g > worst) { worst = g; worstX = x; }
  }
  assert.ok(worst < 4.5, `水面全景内部 x=${worstX} 相邻列差 ${worst.toFixed(2)} 过大，仍有竖缝`);
});
