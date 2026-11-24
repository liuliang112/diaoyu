import assert from "node:assert/strict";
import test from "node:test";
import { FISH, levelBand } from "../src/config.js";
import { CRITICAL_AT, createTug, stepTug, tugProfile } from "../src/tug.js";
import { gearEffects } from "../src/progression.js";

const fish = (tierName) => ({ tierName });
const byId = (id) => FISH.find((f) => f.id === id);
const alwaysLand = () => 0; // 随机源恒为 0：每次判定都会触发第一个结果（上鱼）
const neverResolve = () => 0.99; // 随机源恒接近 1：出水区不随机结算

/** 一直按住直到结算，返回经过的秒数。 */
function holdToEnd(tug, maxSeconds = 60) {
  const dt = 0.016;
  let guard = 0;
  let everStruggled = false;
  while (!tug.result && guard < maxSeconds / dt) {
    const state = stepTug(tug, dt, true);
    everStruggled ||= state.struggling;
    guard += 1;
  }
  return { seconds: guard * dt, everStruggled };
}

test("越稀有的鱼上鱼越慢、挣扎越猛、越容易脱钩", () => {
  const small = tugProfile(fish("小鱼"), 1);
  const medium = tugProfile(fish("中型鱼"), 1);
  const rare = tugProfile(fish("稀有鱼"), 1);
  const legend = tugProfile(fish("传说"), 1);
  assert.ok(small.rate > medium.rate && medium.rate > rare.rate && rare.rate > legend.rate);
  assert.ok(small.dip < medium.dip && medium.dip < rare.dip);
  assert.ok(small.every > medium.every && medium.every > rare.every);
  assert.ok(small.unhook < medium.unhook && medium.unhook < rare.unhook && rare.unhook < legend.unhook);
});

test("越往后的海域越难：涨得慢、拽得多、挣扎更频繁、脱钩更高", () => {
  assert.equal(levelBand(1), 0);
  assert.equal(levelBand(11), 1);
  assert.equal(levelBand(100), 5);
  const early = tugProfile(byId("blue"), 1);
  const late = tugProfile(byId("blue"), 100);
  assert.ok(late.rate < early.rate);
  assert.ok(late.dip > early.dip);
  assert.ok(late.every < early.every);
  assert.ok(late.unhook > early.unhook);
});

test("没有上鱼点标记：出水区过半才开启，进度必须拉满才保底上鱼", () => {
  const tug = createTug(tugProfile(byId("blue"), 1), neverResolve);
  assert.equal(tug.target, undefined, "不应再有 target 字段");
  for (let i = 0; i < 900 && tug.progress < CRITICAL_AT - 5; i += 1) stepTug(tug, 0.016, true);
  assert.equal(tug.inZone, false, "未过半不应进入出水区");
  const { seconds } = holdToEnd(tug, 60);
  assert.equal(tug.inZone, true);
  assert.equal(tug.result, "success");
  assert.equal(tug.progress, 100, "随机不结算时应拉满整条轨道");
  assert.ok(seconds >= 2 && seconds <= 15, `单条鱼耗时应在 2~15 秒，实际 ${seconds.toFixed(1)}`);
});

test("出水区每帧随机：可能上鱼，也可能脱钩，位置不固定", () => {
  const landed = createTug(tugProfile(byId("blue"), 1), alwaysLand);
  holdToEnd(landed);
  assert.equal(landed.result, "success");
  assert.ok(landed.progress < 100, "不应该必须拉满才上鱼");
  // 用「只脱钩、不上鱼」的 profile，配合不同的延迟帧数，
  // 让脱钩发生在出水区的不同进度位置。
  const positions = new Set();
  for (let delay = 1; delay <= 30; delay += 5) {
    const profile = tugProfile(byId("shark"), 1);
    profile.land = 0;
    profile.unhook = 1.2;
    let n = 0;
    const rng = () => { n += 1; return n <= delay ? 0.5 : 0.001; };
    const tug = createTug(profile, rng);
    holdToEnd(tug);
    if (tug.result === "unhook") positions.add(Math.round(tug.progress));
  }
  assert.ok(positions.size > 2, `脱钩应发生在多个不同进度点，实际 ${positions.size} 个`);
});

test("装备与道具降低脱钩率、提高上鱼率", () => {
  const bare = tugProfile(byId("shark"), 1, gearEffects({}));
  const geared = tugProfile(byId("shark"), 1, {
    escapeResist: gearEffects({ gear: { hook: 10, line: 10, rod: 10 } }).escapeResist + 0.4,
    catchBoost: gearEffects({ gear: { lure: 10 } }).catchBoost + 0.52,
  });
  assert.ok(geared.unhook < bare.unhook, "装备应降低脱钩概率");
  assert.ok(geared.land > bare.land, "道具应提高上鱼概率");
});

test("稀有鱼比小鱼更容易脱钩（相同随机序列）", () => {
  const rngFor = (seed) => {
    let n = 0;
    return () => { n += 1; return ((seed * 11 + n * 7) % 45) / 1000; };
  };
  let smallEscapes = 0;
  let legendEscapes = 0;
  for (let seed = 1; seed <= 60; seed += 1) {
    const s = createTug(tugProfile(fish("小鱼"), 1), rngFor(seed));
    holdToEnd(s);
    if (s.result === "unhook") smallEscapes += 1;
    const l = createTug(tugProfile(fish("传说"), 1), rngFor(seed));
    holdToEnd(l);
    if (l.result === "unhook") legendEscapes += 1;
  }
  assert.ok(legendEscapes > smallEscapes, `传说脱钩 ${legendEscapes} 应多于小鱼 ${smallEscapes}`);
});

test("挣扎时进度会被往回拽一点，但不会归零或变负", () => {
  const tug = createTug(tugProfile(byId("blue"), 1), neverResolve);
  let progressBefore = 0;
  let sawDip = false;
  for (let i = 0; i < 900 && !tug.result; i += 1) {
    progressBefore = tug.progress;
    stepTug(tug, 0.016, true);
    if (tug.progress < progressBefore) sawDip = true;
    assert.ok(tug.progress >= 0, "进度不能为负");
  }
  assert.ok(sawDip, "应该能看到挣扎把进度往回拽");
});

test("一直松手会跑鱼，但短暂松开再按住不会", () => {
  const tug = createTug(tugProfile(byId("blue"), 1), neverResolve);
  for (let i = 0; i < 60; i += 1) stepTug(tug, 0.016, true);
  for (let i = 0; i < 40; i += 1) stepTug(tug, 0.016, false);
  assert.equal(tug.result, null, "短按松开不该跑鱼");
  for (let i = 0; i < 3000 && !tug.result; i += 1) stepTug(tug, 0.016, false);
  assert.equal(tug.result, "slack");
});

test("提示文案随状态变化：起手、出水区、脱钩", () => {
  const tug = createTug(tugProfile(byId("blue"), 1), neverResolve);
  assert.match(stepTug(tug, 0.016, false).hint, /按住收线/);
  let zoneHint = null;
  for (let i = 0; i < 900 && !tug.result; i += 1) {
    const state = stepTug(tug, 0.016, true);
    if (tug.inZone && !zoneHint) zoneHint = state.hint;
  }
  assert.match(zoneHint, /出水区/);
  const unhookOnly = tugProfile(byId("blue"), 1);
  unhookOnly.land = 0;
  unhookOnly.unhook = 2;
  const escaped = createTug(unhookOnly, () => 0.001);
  let escapeHint = null;
  for (let i = 0; i < 900 && !escaped.result; i += 1) {
    const state = stepTug(escaped, 0.016, true);
    if (escaped.result) escapeHint = state.hint;
  }
  assert.equal(escaped.result, "unhook");
  assert.match(escapeHint, /脱钩/);
});

test("神话鱼比传说更难收线：更慢、更易脱钩，且装备能缓解", () => {
  const legend = tugProfile(fish("传说"), 1);
  const myth = tugProfile(fish("神话"), 1);
  assert.ok(myth.rate < legend.rate && myth.unhook > legend.unhook, "神话更慢更易脱钩");
  const withGear = tugProfile(fish("神话"), 1, { rateFactor: 1.2, escapeResist: 0.4 });
  assert.ok(withGear.rate > myth.rate && withGear.unhook < myth.unhook, "装备加成对神话同样生效");
});
