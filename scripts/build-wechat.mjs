import { build } from "esbuild";
import { cp, mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname } from "node:path";
import process from "node:process";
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

await writeFile(`${outdir}/game.json`, `${JSON.stringify({
  deviceOrientation: "portrait",
  showStatusBar: false,
  networkTimeout: { request: 10000, connectSocket: 10000, uploadFile: 10000, downloadFile: 10000 },
}, null, 2)}\n`);

await writeFile(`${outdir}/project.config.json`, `${JSON.stringify({
  appid,
  projectname: "huanle-haidiao",
  compileType: "game",
  setting: { es6: true, minified: false, urlCheck: false },
}, null, 2)}\n`);

// 只打包代码里真正会加载的贴图，没用到的美术留在仓库里不进包。
for (const rel of Object.values(TEXTURE_FILES)) {
  const dest = `${outdir}/${rel}`;
  await mkdir(dirname(dest), { recursive: true });
  await cp(`public/${rel}`, dest);
}
try {
  await cp("public/res/audio", `${outdir}/res/audio`, { recursive: true });
} catch {
  // 还没有音频文件。
}
console.log(`微信小游戏构建完成：${outdir}`);
