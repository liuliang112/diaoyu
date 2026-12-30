import { build } from "esbuild";
import { cp, mkdir, open, readFile, rm, unlink, writeFile } from "node:fs/promises";
import { dirname } from "node:path";
import process from "node:process";
import sharp from "sharp";
import { TEXTURE_FILES } from "../src/config.js";

const outdir = "dist-wechat";
// 本项目（海钓小乐园）的小游戏 AppID，写死避免每次构建后要在开发者工具里重填。
const WECHAT_APP_ID_FIXED = "wx5305bcd24d5b2f87";
let appid = process.env.WECHAT_APP_ID || WECHAT_APP_ID_FIXED;
const lockPath = `${outdir}/.build.lock`;

// 互斥锁：若同时开两个终端/IDE 打包，一个进程的 `rm -rf res` 会把另一个
// 进程刚 mkdir 出来的目录删掉，导致 writeFile 报 ENOENT（如 clownfish.png）。
// 用独占锁文件 + PID 存活校验，确保同一时间只有一个打包流程操作 dist-wechat/res。
async function acquireLock() {
  await mkdir(outdir, { recursive: true });
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const handle = await open(lockPath, "wx");
      await handle.writeFile(String(process.pid));
      return handle;
    } catch (err) {
      if (err.code !== "EEXIST") throw err;
      let stale = false;
      try {
        const oldPid = Number((await readFile(lockPath, "utf8")).trim());
        if (oldPid && oldPid !== process.pid) {
          process.kill(oldPid, 0); // 进程仍在，抛错说明锁有效
        } else {
          stale = true;
        }
      } catch (e) {
        stale = e.code === "ESRCH" || e.code === "ENOENT";
      }
      if (stale) {
        await unlink(lockPath).catch(() => {});
        continue;
      }
      console.error("另一个微信打包进程正在运行，请等它完成后再重试（或关闭多余的终端标签页）。");
      process.exit(1);
    }
  }
  throw new Error("无法获取微信打包锁");
}

const lock = await acquireLock();
try {
  // 先清空旧 res，避免已弃用贴图（如旧版 pano_above.png）残留在分包里撑大体积。
  await rm(`${outdir}/res`, { recursive: true, force: true });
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
    projectname: "haidiaoxiaoleyuan",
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
  // 微信平台要求：每个分包根目录必须存在入口 game.js，否则报
  //「未找到 ["subpackages"][0]["root"] 对应的 /res/game.js 文件」。本分包只装静态资源，写个空入口即可。
  await writeFile(`${outdir}/res/game.js`, "// 贴图分包入口：仅含静态资源，无需执行逻辑（平台要求分包根目录存在 game.js）。\n");
  console.log(`微信小游戏构建完成：${outdir}`);
  console.log(`贴图压缩：${(srcBytes / 1048576).toFixed(1)}MB → ${(outBytes / 1048576).toFixed(1)}MB，已配置为 res 分包`);
} finally {
  await lock.close().catch(() => {});
  await unlink(lockPath).catch(() => {});
}
