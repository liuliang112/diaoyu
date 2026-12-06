import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import {
  BAITFISH_BY_SEA,
  ECOLOGY,
  isBigVisitor,
  isBaitfish,
  isCommunityFish,
  baitfishForSea,
  communityWeight,
  speciesLimit,
  pickBaitfish,
  pickCommunityDef,
  panicVector,
  pickPredatorDef,
  pickShoalDef,
  pickVisitorDef,
  predationEase,
  predationStage,
  rollVisitorTier,
  shoalOffset,
  shoalSpread,
  isShoalSized,
  SCHOOLER_IDS,
} from "../src/ecology.js";
import { FISH, fishForSea, pickFish } from "../src/config.js";

const ROOT = path.resolve(import.meta.dirname, "..");
const src = fs.readFileSync(path.join(ROOT, "src/ecology.js"), "utf8");
const gameSrc = fs.readFileSync(path.join(ROOT, "src/game.js"), "utf8");

test("大稀客 = 稀有 + 传说 + 神话，常驻鱼只留普通 + 高级", () => {
  for (const tier of ["rare", "legend", "myth"]) {
    assert.equal(isBigVisitor({ tier }), true, `${tier} 应走限时访客`);
    assert.equal(isCommunityFish({ tier }), false, `${tier} 不该常驻`);
  }
  for (const tier of ["small", "mid"]) {
    assert.equal(isBigVisitor({ tier }), false);
    assert.equal(isCommunityFish({ tier }), true);
  }
});

test("常驻鱼群只从普通/高级里抽，稀有大生物不会混进开局鱼群", () => {
  assert.ok(gameSrc.includes("fishForSea(this.levelDef.sea).filter(isCommunityFish)"),
    "communityFish 必须过滤掉大稀客");
  assert.ok(gameSrc.includes("this.communityFish(this.communityUsed(list))"),
    "spawnSchool 必须走常驻鱼池，并按同物种限额抽样");
  assert.ok(gameSrc.includes("underwaterCommunityOpts"),
    "水下补鱼也走常驻鱼池，且统一带水层视差坐标");
  for (const sea of ["shallow", "coral", "blue", "deep", "abyss", "glow"]) {
    const pool = fishForSea(sea).filter(isCommunityFish);
    assert.ok(pool.length > 0, `${sea} 应始终有常驻小鱼`);
    assert.ok(pool.every((def) => !isBigVisitor(def)), `${sea} 常驻池不能含稀客`);
  }
});

test("咬钩品种仍由 pickFish 判定，稀有以上钓得到，概率契约不破", () => {
  assert.ok(gameSrc.includes("pickFish(this.levelDef.id, effects)"),
    "咬钩必须用 pickFish 独立判定品种（沉到底后的重抽也走同一入口）");
  // 真实抽一次高稀有加成，确保 pickFish 仍可能产出稀客（未被生态层挡掉）。
  let sawBig = false;
  for (let i = 0; i < 4000; i += 1) {
    if (isBigVisitor(pickFish(30, { rareBonus: 1.2, legendBonus: 0.3, mythBonus: 0.15 }))) {
      sawBig = true;
      break;
    }
  }
  assert.equal(sawBig, true, "带加成时 pickFish 仍能抽到稀有以上");
});

test("小鱼群/捕食者不参与咬钩候选", () => {
  assert.ok(gameSrc.includes('item.role !== "shoal"'), "咬钩候选要排除小鱼群鱼");
  assert.ok(gameSrc.includes("item.swallowT === undefined"), "被吞的小鱼不能被钓");
});

test("限时访客按稀有度分级冷却，同屏至多一条", () => {
  assert.ok(ECOLOGY.visitorCooldown.rare[1] < ECOLOGY.visitorCooldown.legend[1]);
  assert.ok(ECOLOGY.visitorCooldown.legend[1] < ECOLOGY.visitorCooldown.myth[1],
    "神话间隔应长于传说，传说长于稀有");
  assert.ok(gameSrc.includes('fish.role === "visitor" && !fish.gone'), "同屏检查只看限时访客角色");
  const pool = fishForSea("blue");
  assert.equal(pickVisitorDef(pool, "myth").tier, "myth");
  assert.equal(pickVisitorDef(pool, "legend").tier, "legend");
  assert.equal(pickVisitorDef(pool, "rare").tier, "rare");
});

test("访客稀有度抽样：稀有多于传说，传说多于神话", () => {
  const count = { rare: 0, legend: 0, myth: 0 };
  let seed = 12345;
  const rng = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
  for (let i = 0; i < 3000; i += 1) count[rollVisitorTier(rng)] += 1;
  assert.ok(count.rare > count.legend && count.legend > count.myth, JSON.stringify(count));
});

test("鱼群用图鉴外的极小饵鱼，菱形编队按体型收缩", () => {
  const def = pickShoalDef("shallow");
  assert.ok(def && isBaitfish(def), "鱼群必须是图鉴外饵鱼");
  assert.ok(def.displayWidth <= 48, "饵鱼要远小于图鉴小鱼");
  const a = shoalOffset(0, 5, def);
  const mid = shoalOffset(2, 5, def);
  const b = shoalOffset(4, 5, def);
  assert.ok(a.dy < mid.dy && mid.dy < b.dy, "编队按行从上到下排开");
  assert.ok(a.dx < 0 && b.dx < 0, "两翼都拖在头鱼后方");
  const bigA = shoalOffset(0, 5, { displayWidth: 140 });
  assert.ok(Math.abs(a.dy) < Math.abs(bigA.dy), "饵鱼编队应比图鉴小鱼更紧凑");
});

test("捕食者只从真实会追猎小鱼的物种里挑，神话/传说不当猎手", () => {
  const pool = fishForSea("blue");
  const def = pickPredatorDef(pool);
  assert.ok(def, "陆架海域有本地捕食者");
  assert.ok(["shark", "orca", "tuna", "dolphin", "whaleshark", "frilled", "grouper", "mint"].includes(def.id),
    "挑出的是真实捕食者");
  // 陆架海域优先大白鲨/金枪鱼/海豚这类一眼认得出的掠食者，不拿紫纹鲈充数。
  assert.ok(["shark", "orca", "tuna", "dolphin", "whaleshark", "frilled"].includes(def.id),
    `捕食者应是大型掠食者，实际 ${def.id}`);
  assert.equal(pickPredatorDef(fishForSea("shallow")), null, "浅海没有本地捕食者时不硬凑神话");
  // 浅海兜底：大白鲨游进近岸觅食（真实存在的行为），不是青龙/人鱼。
  const shark = { id: "shark", tier: "rare" };
  assert.equal(pickPredatorDef([shark]).id, "shark");
});

test("捕食三段状态连续可复现，受惊方向覆盖全身", () => {
  assert.equal(predationStage(0.2), "approach");
  assert.equal(predationStage(0.5), "strike");
  assert.equal(predationStage(0.8), "scatter");
  assert.equal(predationEase(0), 0);
  assert.equal(predationEase(1), 1);
  assert.ok(predationEase(0.25) < 0.25, "前段慢速逼近");
  for (let i = 0; i < 6; i += 1) {
    const v = panicVector(i, 6);
    assert.ok(Math.hypot(v.x, v.y) > 0.5, `第 ${i} 条小鱼有逃逸方向`);
  }
});

test("捕食表演不写存档、不改金币，且到点自动清场", () => {
  assert.ok(gameSrc.includes("this.predation = null"), "捕食结束要清状态");
  assert.ok(gameSrc.includes("f.shoalId !== p.shoalId && f !== p.victim"), "到点移除整群与被吞小鱼");
  const start = gameSrc.slice(gameSrc.indexOf("  startPredation(shoalId, group) {"), gameSrc.indexOf("  updatePredation(dt) {"));
  const step = gameSrc.slice(gameSrc.indexOf("  updatePredation(dt) {"), gameSrc.indexOf("  beginWait() {"));
  for (const [name, block] of [["startPredation", start], ["updatePredation", step]]) {
    assert.ok(!block.includes("this.save."), `${name} 不能改存档`);
    assert.ok(!block.includes("this.runCoins"), `${name} 不能改本局收益`);
  }
});

test("小鱼群离场不补位，避免水里越钓越挤", () => {
  // 分层常驻鱼（layerCompensated + role=community）出屏走 enterEdge/fillView 补位；
  // 水下饵鱼群为了随视差穿屏也带 layerCompensated，但 role=shoal，离场绝不补位——
  // 旧版只看 layerCompensated 把 12 条饵鱼补成 12 条常驻鱼，是"越钓越挤"的根因。
  assert.ok(gameSrc.includes('fish.layerCompensated\n        && fish.role === "community"'),
    "只有分层常驻鱼出屏才补位，带视差的小鱼群不算");
  assert.ok(gameSrc.includes('const visitors = leaving.filter((fish) => fish.role === "visitor"'),
    "只有限时访客离场才走 addSchool 补位");
  assert.ok(!gameSrc.includes("const others = leaving.length - layered"),
    "不能把整群饵鱼当常驻鱼一换一补位");
  assert.ok(gameSrc.includes("for (let i = 0; i < others; i += 1) this.addSchool(1)"),
    "只有 visitor 等常驻离场才走 addSchool 补位，避免越钓越挤");
});

// ── 以下为"生物太挤 / 看不到小鱼群和捕食"的回归测试 ──

test("六个海域都能抽出饵鱼群（旧版只认 tier=small，蓝海以后永远不出现）", () => {
  for (const sea of ["shallow", "coral", "blue", "deep", "abyss", "glow"]) {
    const def = pickBaitfish(sea);
    assert.ok(def && isBaitfish(def), `${sea} 必须能抽出饵鱼，否则鱼群与捕食表演完全不触发`);
    assert.ok(def.displayWidth <= 48 && def.displayWidth >= 36, `${sea} 饵鱼应保持在几十像素：${def.id}`);
    assert.ok(baitfishForSea(sea).length >= 1, `${sea} 应有本地饵鱼种`);
  }
});

test("图鉴里任何生物都不进鱼群：乌贼/章鱼/中大型鱼一律排除", () => {
  const banned = ["squid", "octopus", "dumbo", "vampire", "mint", "parrotfish", "red", "violet", "cyan", "siphonophore"];
  for (const id of banned) {
    assert.equal(isShoalSized({ id, bodySize: "medium", displayWidth: 164 }), false, `${id} 不该进鱼群`);
  }
  for (const sea of ["shallow", "coral", "blue", "deep", "abyss", "glow"]) {
    for (let seed = 0; seed < 200; seed += 1) {
      const def = pickShoalDef(sea, () => (seed % 97) / 97);
      assert.ok(def && isBaitfish(def), `${sea} 只该抽到图鉴外饵鱼`);
      assert.ok(!banned.includes(def.id.replace(/^bait_/, "")), `${sea} 抽到中大型生物 ${def.id}`);
      assert.ok(def.displayWidth <= 48, `${sea} 抽到过大的鱼 ${def.id}`);
    }
  }
});

test("饵鱼完全在图鉴之外：不进 FISH、不进海域池、钓不到，走程序化剪影", () => {
  assert.ok(FISH.every((def) => !isBaitfish(def)), "图鉴里不能有饵鱼");
  for (const sea of ["shallow", "coral", "blue", "deep", "abyss", "glow"]) {
    assert.ok(fishForSea(sea).every((def) => !isBaitfish(def)), `${sea} 海域池不能含饵鱼`);
  }
  for (let i = 0; i < 500; i += 1) {
    assert.equal(isBaitfish(pickFish(30)), false, "饵鱼不能被钓获");
  }
  assert.ok(gameSrc.includes("if (isBaitfish(fish.def))"), "绘制层要为饵鱼分流");
  assert.ok(gameSrc.includes("this.drawBaitfish(fish)"), "饵鱼走程序化剪影，不占贴图资源");
  assert.ok(!gameSrc.includes("pickShoalDef"), "鱼群不再从图鉴池挑鱼");
  const baitBlock = gameSrc.slice(gameSrc.indexOf("  drawBaitfish(fish) {"), gameSrc.indexOf("  drawPredator(p) {"));
  assert.ok(baitBlock.includes("ctx.beginPath()"), "饵鱼用程序化路径画剪影");
  assert.ok(!baitBlock.includes("spec.art"), "饵鱼绘制不能依赖 swimSpec 贴图");
});

test("饵鱼数量放大到十几条，抵消体型缩小，鱼群才有存在感", () => {
  assert.ok(ECOLOGY.shoalCount[0] >= 12, "一群至少 12 条才像饵鱼群");
  assert.ok(ECOLOGY.shoalCount[1] <= 20, "也不能多到糊住整个画面");
  assert.ok(gameSrc.includes("const raw = shoalOffset(i, count, def)"), "编队必须按饵鱼体型缩放");
  const minWidth = Math.min(...Object.values(BAITFISH_BY_SEA).flat().map((d) => d.displayWidth));
  const dexMinWidth = Math.min(...FISH.map((d) => d.displayWidth));
  assert.ok(minWidth < dexMinWidth / 2, `饵鱼(${minWidth})应远小于图鉴最小鱼(${dexMinWidth})`);
});

test("鱼群游向跟随贴图头朝向，不让大型生物倒退着闪过", () => {
  assert.ok(gameSrc.includes('const facing = isDirectionalSwimmer(def.colorKey) ? (def.faceRight !== false ? 1 : -1) : 0'),
    "群游方向必须由贴图朝向决定");
  assert.ok(gameSrc.includes("const dir = facing || (Math.random() < 0.5 ? 1 : -1)"));
  const block = gameSrc.slice(gameSrc.indexOf("  updateShoals(dt) {"), gameSrc.indexOf("  startPredation(shoalId, group) {"));
  assert.ok(!block.includes("const dir = Math.random()"), "鱼群不能再纯随机给方向");
});

test("大体型群游物种的编队间距放大，水母/乌贼不叠成一坨", () => {
  assert.ok(shoalSpread({ displayWidth: 250 }) > shoalSpread({ displayWidth: 120 }));
  assert.ok(shoalSpread(null) >= 0.9);
  assert.ok(shoalSpread({ displayWidth: 9999 }) <= 2.1);
  assert.ok(gameSrc.includes("const off = { dx: raw.dx * spread, dy: raw.dy * spread }"));
});

test("补鱼/切视角只补常驻小鱼，稀有大生物不会越钓越多", () => {
  assert.ok(gameSrc.includes("this.communityFish(this.communityUsed())")
    && gameSrc.includes("underwaterCommunityOpts"),
  "咬钩补位也走常驻鱼池；水下补位统一带水层视差坐标");
  assert.ok(gameSrc.includes("this.fish.push(this.makeFish(false, { def: this.communityFish(this.communityUsed()) }))"));
  assert.ok(!gameSrc.includes("while (this.fish.length < target) this.fish.push(this.makeFish(false));"));
  assert.ok(gameSrc.includes("const cap = this.communityTarget()"), "补鱼上限严格等于目标条数，不再 +3 放宽导致超限");
});

test("常驻密度与稀客频率下调，小鱼群/捕食仍常见", () => {
  assert.ok(ECOLOGY.visitorCooldown.rare[0] >= 20, "稀有访客冷却应明显拉长");
  assert.ok(ECOLOGY.shoalInterval[0] >= 8, "小鱼群间隔拉开，避免同屏堆好几波");
  assert.ok(ECOLOGY.shoalPredationChance >= 0.7, "多数小鱼群应引来捕食者");
  // 水下不再按世界带放大成十来条：无饵时沿途 4 条、停稳 6 条；
  // 现在以鱼群基数为起点换算，鱼饵加的鱼才不会被写死的 4/6 吃掉。
  assert.ok(gameSrc.includes("want = Math.max(2, Math.min(base + (settled ? -3 : -5), 14))"),
    "水下常驻密度按沿途/目标层换算，且保留鱼饵加成");
  assert.ok(gameSrc.includes("this.legendCooldown = rand(20, 34)"), "首次登场留足间隔");
});

test("捕食者贴近鱼群才叼走小鱼，不是一冲入就瞬移到嘴边", () => {
  const step = gameSrc.slice(gameSrc.indexOf("  updatePredation(dt) {"), gameSrc.indexOf("  beginWait() {"));
  assert.ok(step.includes("p.swallowAt = t"), "记录真正叼住的时刻");
  assert.ok(step.includes("lookWorldDist(p.worldX, aimX, LOOK_WORLD_W)) < 70"), "贴近鱼群才吞");
  assert.ok(step.includes('p.stage === "strike" ? Math.min(1, dt * 12)'), "strike 阶段明显加速冲入");
});

test("捕食者用带符号环形位移，不倒退着闪过屏幕", () => {
  const step = gameSrc.slice(gameSrc.indexOf("  updatePredation(dt) {"), gameSrc.indexOf("  beginWait() {"));
  assert.ok(step.includes("let delta = (desired - p.worldX + LOOK_WORLD_W) % LOOK_WORLD_W"),
    "必须用带符号位移，不能用无符号的 lookWorldDist 当增量");
  assert.ok(step.includes("if (delta > LOOK_WORLD_W / 2) delta -= LOOK_WORLD_W"), "取最短环形方向");
  assert.ok(!step.includes("lookWorldDist(p.worldX, desired, LOOK_WORLD_W) * follow"), "旧的倒退写法已移除");
});

test("捕食必须等鱼群游进画面中央才激活，否则永远在屏外发生", () => {
  const start = gameSrc.slice(gameSrc.indexOf("  startPredation(shoalId, group) {"), gameSrc.indexOf("  updatePredation(dt) {"));
  const step = gameSrc.slice(gameSrc.indexOf("  updatePredation(dt) {"), gameSrc.indexOf("  beginWait() {"));
  assert.ok(start.includes("active: false"), "捕食先挂起，不立即计时");
  assert.ok(step.includes("if (!p.active) {"), "未激活时走等待分支");
  assert.ok(step.includes("sx > W * 0.28 && sx < W * 0.72"), "领头鱼进中央区间才激活");
  assert.ok(step.includes("p.wait > 9"), "等太久放弃，避免捕食者滞留屏外");
  assert.ok(step.includes("p.active = true") && step.includes("p.t = 0"), "激活瞬间重置计时");
  assert.ok(step.includes("fish.hunted = true"), "激活时标记鱼群被盯上");
  assert.ok(gameSrc.includes("this.predation && this.predation.active"), "挂起态不绘制捕食者");
  const fishBlock = gameSrc.slice(gameSrc.indexOf('if (fish.role === "shoal" && !fish.panic) {'), gameSrc.indexOf("// 受惊四散"));
  assert.ok(fishBlock.includes("fish.hunted ? fish.speed * 0.26 : fish.speed"), "被盯上的鱼群减速聚团留在视野");
});

test("常驻鱼按体型加权：小体型略高，但一种鱼不能霸屏", () => {
  // 小体型（迷你/小、贴图≤150px）仍比中大型常见一点，但权重差从 6:0.5 收到 2:0.5，
  // 否则蓝海只有水母一种小体型时，80% 常驻鱼都是白水母。
  assert.ok(communityWeight({ tier: "small", bodySize: "small", displayWidth: 130 }) > communityWeight({ tier: "mid", bodySize: "medium", displayWidth: 170 }),
    "小体型权重应高于中大型");
  assert.ok(communityWeight({ tier: "mid", bodySize: "small", displayWidth: 136 }) > communityWeight({ tier: "mid", bodySize: "medium", displayWidth: 176 }),
    "同为高级，小体型水母比中大型乌贼常见");
  // 海沟里 dumbo 是唯一 small 常驻鱼，继续压权重，避免整屏章鱼。
  assert.ok(communityWeight({ id: "dumbo", tier: "mid", bodySize: "small", displayWidth: 142 })
    < communityWeight({ id: "jellyfish", tier: "mid", bodySize: "small", displayWidth: 136 }),
    "独居头足类不该像群游小鱼一样高频霸屏");

  // 蓝海常驻池全是 mid：小体型水母的单体权重比任一中大型高，
  // 但中大型种类变多后总量会追上它，只要不出现一种水母霸屏即可。
  const blue = fishForSea("blue").filter(isCommunityFish);
  const mediumCount = blue.filter((f) => f.bodySize === "medium").length;
  let jelly = 0, big = 0;
  for (let i = 0; i < 2000; i += 1) {
    const def = pickCommunityDef(blue, () => i / 2000 % 1);
    if (def.id === "jellyfish") jelly += 1;
    if (def.bodySize === "medium") big += 1;
  }
  assert.ok(jelly > big / mediumCount, `小体型水母(${jelly})应比任一中大型(${Math.round(big / mediumCount)})常见`);
  assert.ok(jelly < big * 2, `水母(${jelly})不该像旧版那样压过全部中大型(${big})成为绝对霸屏`);

  const community = gameSrc.slice(gameSrc.indexOf("  communityFish(used = null) {"), gameSrc.indexOf("  /** 当前常驻鱼按物种计数"));
  assert.ok(community.includes("pickCommunityDef(pool, Math.random, used, 99)"), "communityFish 走加权 + 按物种限额（speciesLimit 内部判定）");
  assert.ok(community.includes("communityFish(used = null)"), "常驻鱼抽样接受已出场计数");
  assert.ok(!community.includes("pool[Math.floor(Math.random() * pool.length)]"), "常驻池旧的均匀抽样已移除");
});

test("同物种限额：蓝海常驻鱼不会刷成满屏水母", () => {
  const blue = fishForSea("blue").filter(isCommunityFish);
  const used = new Map();
  const count = {};
  // 模拟一屏幕的常驻鱼：game.js 的 communityTarget() 会把数量压到本海域
  // "物种限额总容量"以内，超过容量时抽样兜底才会重新放行，那不是真实场景。
  const capacity = blue.reduce((sum, def) => sum + speciesLimit(def), 0);
  for (let i = 0; i < capacity; i += 1) {
    let seed = i * 7919 + 17;
    const rng = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
    const def = pickCommunityDef(blue, rng, used, 2);
    count[def.id] = (count[def.id] || 0) + 1;
    used.set(def.id, (used.get(def.id) || 0) + 1);
  }
  assert.ok((count.jellyfish || 0) <= 2, `水母最多 2 条，实际 ${JSON.stringify(count)}`);
  assert.ok(Object.keys(count).length >= 3, `常驻鱼应覆盖至少 3 个物种，实际 ${JSON.stringify(count)}`);
  assert.ok(gameSrc.includes("this.communityUsed(list)"), "开局撒鱼要带同物种计数");
});

test("物种限额：独居头足类和中大型一次只出一条，小体型最多两条", () => {
  assert.equal(speciesLimit({ id: "octopus", bodySize: "medium" }), 1, "章鱼独居，最多一条");
  assert.equal(speciesLimit({ id: "squid", bodySize: "medium" }), 1, "乌贼独居，最多一条");
  assert.equal(speciesLimit({ id: "dumbo", bodySize: "small" }), 1, "小飞象章鱼也是独居");
  assert.equal(speciesLimit({ id: "grouper", bodySize: "medium" }), 1, "中大型一次一条");
  assert.equal(speciesLimit({ id: "jellyfish", bodySize: "small" }), 2, "小体型水母最多两条，避免同屏三条一模一样");
  assert.equal(speciesLimit({ id: "lanternfish", bodySize: "mini" }), 2, "迷你鱼两条封顶，成群交给饵鱼");

  // 独居物种即便权重再高、循环很多次，也不会超过一条。
  const deep = fishForSea("deep").filter(isCommunityFish);
  const used = new Map([["octopus", 1]]);
  for (let i = 0; i < 50; i += 1) {
    const def = pickCommunityDef(deep, () => (i % 7) / 7, used, 99);
    assert.notEqual(def.id, "octopus", "已有一条章鱼时不能再抽到章鱼");
  }
});
