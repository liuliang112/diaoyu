/**
 * 海钓小乐园 — 全局配置。
 * 改广告位、关卡数值、鱼类概率，都从这里改，不要散落到玩法代码里。
 *
 * 金币只做展示和记录：不能消费、不能提现、不能抽奖。
 */

/** 微信流量主广告位。上线前只改这里，不要写死在业务逻辑中。 */
export const AdConfig = {
    /** 激励视频广告位 ID，留空表示还没申请 */
    rewardedVideoId: '',
    /** 插屏广告位 ID，留空表示还没申请 */
    interstitialId: '',
    /**
     * 过关插屏开关。默认关闭。
     * 打开后，也只在玩家主动点「领取奖励」进入下一关时展示，不会定时弹出。
     * 若这一关刚刚看过激励视频，则不再叠一层插屏。
     */
    enableInterstitialOnClear: false,
    /**
     * 广告位还是空的时候，是否直接当广告看完。
     * 编辑器预览（没有微信环境）始终可以玩完整流程。
     * 微信环境里默认不发奖，避免空广告位上线后被白嫖。本地调试可临时改成 true。
     */
    allowBypassWhenIdEmpty: false,
};

export type SeaId = 'shallow' | 'coral' | 'blue' | 'deep' | 'glow';
export type FishTier = 'small' | 'medium' | 'large' | 'rare' | 'epic' | 'legend';

export interface StruggleTune {
    /** 需要在绿色安全区里累计稳住的秒数，到点即钓获 */
    hold: number;
    /** 刻度每秒自动下滑 */
    decay: number;
    /** 点一下向上推多少 */
    tap: number;
    safeMin: number;
    safeMax: number;
    /** 鱼挣一下的间隔（秒） */
    tugEvery: number;
    /** 挣动把刻度甩开的幅度 */
    tug: number;
    /** 连续离开安全区多久判定逃走 */
    grace: number;
}

export interface FishDef {
    id: string;
    name: string;
    tier: FishTier;
    tierName: string;
    /** 基础金币，实际还会加上少量关卡加成 */
    coins: number;
    /** 贴图默认朝右 */
    faceRight: boolean;
    colorKey: string;
    silKey: string;
    /** 游动时的显示宽度 */
    displayWidth: number;
    /** 基础游速（设计分辨率下的像素/秒） */
    speed: number;
    struggle: StruggleTune;
    /** 稀有度文字颜色 */
    color: [number, number, number];
}

export const FISH: FishDef[] = [
    {
        id: 'blue',
        name: '小蓝鱼',
        tier: 'small',
        tierName: '小鱼',
        coins: 12,
        faceRight: false,
        colorKey: 'fish_blue',
        silKey: 'sil_blue',
        displayWidth: 148,
        speed: 118,
        color: [150, 214, 255],
        struggle: { hold: 2.4, decay: 0.22, tap: 0.15, safeMin: 0.28, safeMax: 0.72, tugEvery: 1.35, tug: 0.1, grace: 0.75 },
    },
    {
        id: 'orange',
        name: '暖橙鲷',
        tier: 'medium',
        tierName: '中鱼',
        coins: 26,
        faceRight: true,
        colorKey: 'fish_orange',
        silKey: 'sil_orange',
        displayWidth: 168,
        speed: 136,
        color: [168, 230, 170],
        struggle: { hold: 2.9, decay: 0.28, tap: 0.15, safeMin: 0.32, safeMax: 0.7, tugEvery: 1.15, tug: 0.13, grace: 0.65 },
    },
    {
        id: 'grouper',
        name: '岩灰鲈',
        tier: 'large',
        tierName: '大鱼',
        coins: 48,
        faceRight: false,
        colorKey: 'fish_grouper',
        silKey: 'sil_grouper',
        displayWidth: 196,
        speed: 150,
        color: [255, 214, 120],
        struggle: { hold: 3.4, decay: 0.34, tap: 0.145, safeMin: 0.34, safeMax: 0.68, tugEvery: 1.0, tug: 0.16, grace: 0.58 },
    },
    {
        id: 'red',
        name: '赤焰鱼',
        tier: 'rare',
        tierName: '稀有',
        coins: 100,
        faceRight: true,
        colorKey: 'fish_red',
        silKey: 'sil_red',
        displayWidth: 208,
        speed: 168,
        color: [150, 196, 255],
        struggle: { hold: 4.0, decay: 0.4, tap: 0.14, safeMin: 0.36, safeMax: 0.66, tugEvery: 0.9, tug: 0.18, grace: 0.52 },
    },
    {
        id: 'purple',
        name: '星紫鱼',
        tier: 'epic',
        tierName: '史诗',
        coins: 188,
        faceRight: true,
        colorKey: 'fish_purple',
        silKey: 'sil_purple',
        displayWidth: 220,
        speed: 186,
        color: [214, 170, 255],
        struggle: { hold: 4.6, decay: 0.46, tap: 0.135, safeMin: 0.38, safeMax: 0.64, tugEvery: 0.78, tug: 0.21, grace: 0.48 },
    },
    {
        id: 'gold',
        name: '金鳞龙',
        tier: 'legend',
        tierName: '传说',
        coins: 420,
        faceRight: true,
        colorKey: 'fish_gold',
        silKey: 'sil_gold',
        displayWidth: 248,
        speed: 204,
        color: [255, 196, 90],
        struggle: { hold: 5.4, decay: 0.5, tap: 0.13, safeMin: 0.4, safeMax: 0.62, tugEvery: 0.68, tug: 0.24, grace: 0.42 },
    },
];

export const FISH_MAP: Record<string, FishDef> = {};
FISH.forEach((fish) => {
    FISH_MAP[fish.id] = fish;
});

export const SEA_INFO: Record<SeaId, { name: string; bg: string }> = {
    shallow: { name: '浅海', bg: 'bg_shallow' },
    coral: { name: '珊瑚海湾', bg: 'bg_coral' },
    blue: { name: '蔚蓝近海', bg: 'bg_blue' },
    deep: { name: '幽暗深海', bg: 'bg_deep' },
    glow: { name: '神秘夜光海', bg: 'bg_glow' },
};

/**
 * 各海域出鱼权重，顺序与 FISH 数组一致。
 * 传说鱼在它会出现的海域里，权重始终低于史诗鱼。
 * 浅海不出稀有以上，避免第一关就面对最难的拉扯。
 */
const WEIGHTS: Record<SeaId, number[]> = {
    shallow: [58, 32, 10, 0, 0, 0],
    coral: [26, 32, 26, 13, 3, 0],
    blue: [10, 20, 28, 26, 12, 4],
    deep: [5, 12, 22, 28, 23, 10],
    glow: [4, 8, 16, 26, 30, 16],
};

/** 1~100 关按进度换海域，100 关之后五片海域轮换，同一关卡号背景固定。 */
export function seaOf(level: number): SeaId {
    if (level <= 10) return 'shallow';
    if (level <= 20) return 'coral';
    if (level <= 40) return 'blue';
    if (level <= 70) return 'deep';
    if (level <= 100) return 'glow';
    const order: SeaId[] = ['shallow', 'coral', 'blue', 'deep', 'glow'];
    return order[(level - 101) % order.length];
}

/** 100 关之后背景仍在轮换，鱼群保持夜光海的难度，避免回到浅海就突然变简单。 */
export function weightsFor(level: number, sea: SeaId): number[] {
    if (level > 100) return WEIGHTS.glow;
    return WEIGHTS[sea];
}

export function fishCountFor(level: number): number {
    return Math.min(7, 4 + Math.floor((level - 1) / 18));
}

/** 关卡越后鱼越快，但设了上限，避免后期完全点不到。 */
export function speedScale(level: number): number {
    return 1 + Math.min(level, 100) * 0.006;
}

export function coinReward(fish: FishDef, level: number): number {
    return fish.coins + Math.floor(level * 0.5);
}

/** 每 5 关宝箱。数额由关卡决定，不是随机开箱。 */
export function chestReward(clearedLevel: number): number {
    return 160 + clearedLevel * 12;
}

export function isChestLevel(clearedLevel: number): boolean {
    return clearedLevel > 0 && clearedLevel % 5 === 0;
}

export const BUFF_SECONDS = 10;

export function pickIndex(weights: number[]): number {
    let sum = 0;
    for (let i = 0; i < weights.length; i++) sum += weights[i];
    if (sum <= 0) return 0;
    let roll = Math.random() * sum;
    for (let i = 0; i < weights.length; i++) {
        roll -= weights[i];
        if (roll <= 0) return i;
    }
    return weights.length - 1;
}

export function rand(min: number, max: number): number {
    return min + Math.random() * (max - min);
}

/** 启动时逐个核对，缺图会在加载页写出来。 */
export const REQUIRED_TEXTURES = [
    'bg_home', 'bg_shallow', 'bg_coral', 'bg_blue', 'bg_deep', 'bg_glow',
    'logo', 'game_icon',
    'btn_start', 'btn_claim', 'btn_double', 'btn_ad',
    'panel_popup', 'card_book', 'gauge_charge',
    'fish_blue', 'fish_orange', 'fish_grouper', 'fish_red', 'fish_purple', 'fish_gold',
    'sil_blue', 'sil_orange', 'sil_grouper', 'sil_red', 'sil_purple', 'sil_gold',
    'hook', 'chest', 'chest_open', 'coin', 'buff_hook', 'buff_slow',
];
