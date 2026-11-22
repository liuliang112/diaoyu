/**
 * 收线博弈的纯逻辑。Canvas 只负责把 state 画出来，不在这里碰绘图。
 * 只有一条上鱼进度：按住收线就上涨，鱼会周期性挣扎把进度往回拽，
 * 松太久会跑鱼。进度过半后进入「出水区」：每一帧都随机判定——
 * 可能直接上鱼，也可能脱钩跑鱼；越稀有的鱼越容易脱钩。
 * 装备、鱼饵、诱鱼剂、声呐提高上鱼率、降低脱钩率。
 * 画面不显示任何「上鱼点」标记，过半后的任意一个位置都可能结算。
 */
import { levelBand } from "./config.js";

const clamp = (v, min, max) => Math.max(min, Math.min(max, v));

/**
 * 鱼种手感。
 * rate   按住时进度上涨速度（%/秒）
 * dip    每次挣扎开始时被往回拽的量
 * every  挣扎间隔（秒）
 * len    每次挣扎持续时间（秒）
 * slack  松手多久鱼会跑（秒）
 * unhook 过半后每秒的基础脱钩概率，越稀有越高
 */
const TIER_PROFILES = {
  小鱼: { rate: 27, dip: 4, every: 2.8, len: 0.5, slack: 6, unhook: 0.18 },
  中型鱼: { rate: 21, dip: 6, every: 2.4, len: 0.6, slack: 5, unhook: 0.5 },
  稀有鱼: { rate: 18, dip: 7, every: 2.0, len: 0.7, slack: 4.2, unhook: 0.95 },
  传说: { rate: 15, dip: 8, every: 1.8, len: 0.75, slack: 3.8, unhook: 1.5 },
  神话: { rate: 13, dip: 9, every: 1.65, len: 0.8, slack: 3.5, unhook: 1.8 },
};

/** 出水区起点：过半后随时可能上鱼或脱钩。 */
export const CRITICAL_AT = 50;

/**
 * @param effects 装备/道具加成：
 *   rateFactor/dipFactor/slackBonus/struggleFactor 控制手感；
 *   escapeResist 降低脱钩率，catchBoost 提高上鱼率。
 */
export function tugProfile(fish, levelId, effects = {}) {
  const base = TIER_PROFILES[fish?.tierName] || TIER_PROFILES["小鱼"];
  const band = levelBand(levelId);
  const rateFactor = Math.max(0.5, Number(effects.rateFactor) || 1);
  const dipFactor = clamp(Number(effects.dipFactor) || 1, 0.4, 1.2);
  const everyFactor = clamp(Number(effects.struggleFactor) || 1, 0.6, 1.6);
  const slackBonus = clamp(Number(effects.slackBonus) || 0, 0, 4);
  const escapeResist = clamp(Number(effects.escapeResist) || 0, 0, 0.8);
  const catchBoost = clamp(Number(effects.catchBoost) || 0, 0, 1.2);
  return {
    rate: base.rate * (1 - band * 0.03) * rateFactor,
    dip: base.dip * (1 + band * 0.05) * dipFactor,
    every: base.every * (1 - band * 0.03) * everyFactor,
    len: base.len,
    slack: base.slack + slackBonus,
    // 过半后每秒的基础脱钩/上鱼概率，越深入海域越容易脱钩。
    unhook: base.unhook * (1 + band * 0.12) * (1 - escapeResist),
    land: 0.9 * (1 + catchBoost),
    // 挣扎时更容易脱钩。
    struggleUnhook: 1.7,
    struggleFactor: 0.16,
  };
}

/**
 * 创建一次拉扯。没有固定的上鱼点标记，进度拉满或在出水区随机结算。
 * @param {object} profile tugProfile 的结果
 * @param {function} random 可注入的随机源，便于测试；默认 Math.random
 */
export function createTug(profile, random = Math.random) {
  return {
    profile,
    random: typeof random === "function" ? random : Math.random,
    time: 0,
    progress: 0,
    struggling: false,
    everHeld: false,
    idle: 0, // 没按住的累计时间
    inZone: false, // 是否已进入出水区
    lastStruggle: -1, // 上一次挣扎的序号，用来只在挣扎开始时扣一次进度
    result: null, // "success" | "slack" | "unhook"
  };
}

/**
 * 推进一帧。
 * @returns {{ struggling: boolean, hint: string|null }} 供画面显示状态与提示。
 */
export function stepTug(tug, dt, holding) {
  if (tug.result) return { struggling: tug.struggling, hint: null };
  const p = tug.profile;

  tug.time += dt;
  const index = Math.floor(tug.time / p.every);
  tug.struggling = tug.time - index * p.every < p.len;
  const newStruggle = index > tug.lastStruggle;
  tug.lastStruggle = index;

  if (holding) {
    tug.everHeld = true;
    tug.idle = 0;
    // 每次进入新的挣扎，先被往回拽一点，给「鱼在较劲」的手感。
    if (newStruggle && index > 0) tug.progress = Math.max(0, tug.progress - p.dip);
    const rate = tug.struggling ? p.rate * p.struggleFactor : p.rate;
    tug.progress = clamp(tug.progress + rate * dt, 0, 100);
  } else {
    tug.idle += dt;
    if (tug.idle >= p.slack) tug.result = "slack";
  }

  // 出水区：过半后每帧随机结算。上鱼与脱钩相互竞争，
  // 都不是必然事件，越接近满进度上鱼机会越大、脱钩也越急。
  tug.inZone = tug.progress >= CRITICAL_AT;
  if (!tug.result && tug.inZone) {
    const depth = clamp((tug.progress - CRITICAL_AT) / (100 - CRITICAL_AT), 0, 1);
    const ramp = 0.35 + depth * 0.65;
    const landChance = p.land * ramp * dt;
    const unhookChance = p.unhook * ramp * (tug.struggling ? p.struggleUnhook : 1) * dt;
    const roll = tug.random();
    if (roll < landChance) tug.result = "success";
    else if (roll < landChance + unhookChance) tug.result = "unhook";
  }
  // 拉满整条轨道保底上鱼，避免极端运气下永远不结算。
  if (!tug.result && tug.progress >= 100) tug.result = "success";

  let hint = null;
  if (tug.result === "slack") hint = "松太久，鱼跑了！";
  else if (tug.result === "unhook") hint = "鱼脱钩了！";
  else if (tug.result === "success") hint = "上鱼了！";
  else if (!tug.everHeld) hint = "按住收线，把鱼拉上来";
  else if (tug.inZone && tug.struggling && holding) hint = "出水区！鱼在拼命挣，稳住";
  else if (tug.struggling && holding) hint = "鱼在使劲！继续按住别松手";
  else if (tug.struggling && !holding) hint = "快按住！鱼要跑了";
  else if (!holding) hint = "松太久鱼会跑，快按住收线";
  else if (tug.inZone) hint = "出水区，随时可能上鱼或脱钩";
  else hint = "稳住，鱼快上来了";
  return { struggling: tug.struggling, hint };
}
