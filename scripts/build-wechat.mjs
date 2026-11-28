import { build } from "esbuild";
import { cp, mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname } from "node:path";
import process from "node:process";
import sharp from "sharp";
import { TEXTURE_FILES } from "../src/config.js";

const outdir = "dist-wechat";
let appid = process.env.WECHAT_APP_ID || "";
if (!appid) {
  try {
    const previous = JSON.parse(await readFile(`${outdir}/project.config.json`, "utf8"));
    if (previous.appid && previous.appid !== "touristappid") appid = previous.appid;
  } catch {
    // 第一次构建还没有工程配置。
  }
}
if (!appid) appid = "touristappid";

await mkdir(outdir, { recursive: true });
await build({
  entryPoints: ["src/wechat-entry.js"],
  bundle: true,
  format: "iife",
  platform: "browser",
  target: "es2018",
  outfile: `${outdir}/game.js`,
  minify: false,
});

// 贴图整体放进 res 分包：主包 4MB 是微信硬上限，200 多张生物图再怎么压
// 也塞不进主包。分包不占主包额度，总包上限 30MB，压缩后约 9MB 完全够。
await writeFile(`${outdir}/game.json`, `${JSON.stringify({
  deviceOrientation: "portrait",
  showStatusBar: false,
  networkTimeout: { request: 10000, connectSocket: 10000, uploadFile: 10000, downloadFile: 10000 },
  subpackages: [{ name: "res", root: "res/" }],
}, null, 2)}\n`);

await writeFile(`${outdir}/project.config.json`, `${JSON.stringify({
  appid,
  projectname: "huanle-haidiao",
  compileType: "game",
  setting: { es6: true, minified: false, urlCheck: false },
}, null, 2)}\n`);

// 只打包代码里真正会加载的贴图，没用到的美术留在仓库里不进包。
// 每张都压缩：PNG 走调色板量化 + 限宽，JPG 走 mozjpeg 降质，
// 原图 34MB → 约 9MB，透明通道与色阶实测无明显退化。
let srcBytes = 0;
let outBytes = 0;
for (const rel of Object.values(TEXTURE_FILES)) {
  const src = `public/${rel}`;
  const dest = `${outdir}/${rel}`;
  await mkdir(dirname(dest), { recursive: true });
  const input = sharp(src);
  const meta = await input.metadata();
  let output;
  if (rel.includes("pano_") && rel.endsWith(".png")) {
    // 水面全景用无损 PNG 保住首尾完全相等；调色板量化会引入色阶导致接缝细线。
    output = sharp(src).resize({ width: 3200, withoutEnlargement: true })
      .png({ palette: false, compressionLevel: 9 });
  } else if (rel.endsWith(".jpg")) {
    // 全景带保留 3200 宽（高分屏 DPR=2~3 下不能被放大糊掉），其余贴图限到 1400 宽。
    const maxW = rel.includes("pano_") ? 3200 : 1400;
    output = sharp(src).resize({ width: maxW, withoutEnlargement: true })
      .jpeg({ quality: rel.includes("pano_") ? 88 : 78, mozjpeg: true });
  } else {
    // 调色板量化对透明 PNG 同样保留 alpha；质量 92 兼顾色阶与体积。
    const maxW = 1200;
    output = sharp(src).resize({ width: Math.min(maxW, meta.width), withoutEnlargement: true })
      .png({ palette: true, quality: 92, effort: 10 });
  }
  const buf = await output.toBuffer();
  await writeFile(dest, buf);
  srcBytes += (await readFile(src)).length;
  outBytes += buf.length;
}
try {
  await cp("public/res/audio", `${outdir}/res/audio`, { recursive: true });
} catch {
  // 还没有音频文件。
}
console.log(`微信小游戏构建完成：${outdir}`);
console.log(`贴图压缩：${(srcBytes / 1048576).toFixed(1)}MB → ${(outBytes / 1048576).toFixed(1)}MB，已配置为 res 分包`);
