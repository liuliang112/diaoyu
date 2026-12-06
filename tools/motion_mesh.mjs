// 量化"固定位置下身体/触手随相位的形变幅度"：捕获网格顶点，测同一顶点跨相位的位移。
import fs from "node:fs";
import { pathToFileURL } from "node:url";

const ART = { width: 640, height: 400 };
const noop = () => {};
const stubCtx = new Proxy({}, {
  get(t, k) {
    if (k in t) return t[k];
    if (k === "createRadialGradient" || k === "createLinearGradient") return () => ({ addColorStop: noop });
    return noop;
  },
  set(t, k, v) { t[k] = v; return true; },
});

async function loadGameModule(file) {
  const url = pathToFileURL(file).href + `?v=${Date.now()}_${Math.random()}`;
  const mod = await import(url);
  return mod.FishingGame;
}

function sample(Game, fn, width = 132) {
  const game = Object.create(Game.prototype);
  game.ctx = stubCtx;
  game.images = new Proxy({}, { get: () => undefined });
  let mesh = null;
  game.drawMeshTriangles = (a, points, cols, rows) => { mesh = { points, cols, rows }; };
  fn(game, ART, width);
  return mesh;
}

function motion(meshA, meshB) {
  if (!meshA || !meshB) return 0;
  let sum = 0, n = 0;
  for (let j = 0; j < meshA.points.length; j += 1) {
    for (let i = 0; i < meshA.points[j].length; i += 1) {
      const a = meshA.points[j][i];
      const b = meshB.points[j][i];
      sum += Math.hypot(a.x - b.x, a.y - b.y);
      n += 1;
    }
  }
  return sum / n; // 平均每顶点位移 px
}

const cases = {
  "金帆鱼(鱼身行波)": (g, a, w) => g.drawMarineSwim(a, 0, 0, w, 0.4, false, true, w * 0.17),
  "北海巨妖(触手独立)": (g, a, w) => g.drawTentacleSwim(a, 0, 0, w, 0.4, false, 0),
  "海龟(划水)": (g, a, w) => g.drawTurtlePaddle(a, 0, 0, w, false, 0.4),
};
const phaseCases = {
  "金帆鱼(鱼身行波)": (g, a, w) => g.drawMarineSwim(a, 0, 0, w, 1.9, false, true, w * 0.17),
  "北海巨妖(触手独立)": (g, a, w) => g.drawTentacleSwim(a, 0, 0, w, 1.9, false, 0),
  "海龟(划水)": (g, a, w) => g.drawTurtlePaddle(a, 0, 0, w, false, 1.9),
};

const oldGame = await loadGameModule(new URL("../src/.game_old_tmp.js", import.meta.url).pathname);
const newGame = await loadGameModule(new URL("../src/game.js", import.meta.url).pathname);

console.log("展示尺寸 width=132px，平均每个网格顶点跨相位位移（px，越大越灵动）：\n");
for (const name of Object.keys(cases)) {
  // 旧版金帆鱼走 drawFish，单独处理
  let oldA, oldB;
  if (name.startsWith("金帆鱼")) {
    oldA = sample(oldGame, (g,a,w)=>g.drawFish(a,0,0,w,0,{phase:0.4,amount:6},false,true));
    oldB = sample(oldGame, (g,a,w)=>g.drawFish(a,0,0,w,0,{phase:1.9,amount:6},false,true));
  } else {
    oldA = sample(oldGame, cases[name]);
    oldB = sample(oldGame, phaseCases[name]);
  }
  const newA = sample(newGame, cases[name]);
  const newB = sample(newGame, phaseCases[name]);
  const o = motion(oldA, oldB), n = motion(newA, newB);
  console.log(name.padEnd(20), `旧 ${o.toFixed(2)}px  →  新 ${n.toFixed(2)}px`, `  ×${(n/o).toFixed(1)}`);
}
