const TIER_NAME = { small: "小鱼", mid: "中型鱼", rare: "稀有鱼", legend: "传说", myth: "神话" };

/**
 * 面向玩家的稀有度分类标记。五档：普通 / 高级 / 稀有 / 传说 / 神话。
 * 和内部 tierName（用于收线手感/旧文案）解耦：手感逻辑读 tierName，
 * 图鉴/水族馆的徽章与分类文字读 tierLabel。
 */
export const TIER_LABEL = { small: "普通", mid: "高级", rare: "稀有", legend: "传说", myth: "神话" };

/** 五档稀有度的统一配色，徽章/文字/边框共用，保证各界面一致。 */
export const TIER_COLORS = {
  small:  { main: "#6fbf73", soft: "#e4f5e6" },
  mid:    { main: "#3fa9d8", soft: "#e0f2fb" },
  rare:   { main: "#ef9a24", soft: "#fff1dc" },
  legend: { main: "#b45cd6", soft: "#f3e4fb" },
  myth:   { main: "#e0489c", soft: "#fde4f1" },
};

/**
 * 体型分级按「现实成体大小」划分，和稀有度解耦：
 * 稀有只代表难钓，不代表一定更大（叶海龙、深渊狮子鱼都是稀有但体型不大）。
 * 区间同时约束展示宽度，避免同一海域里小鱼比鲸还宽。
 */
export const BODY_SIZES = {
  mini:     { name: "迷你",   min: 108, max: 128 },
  small:    { name: "小型",   min: 129, max: 150 },
  medium:   { name: "中型",   min: 151, max: 185 },
  large:    { name: "大型",   min: 186, max: 220 },
  giant:    { name: "巨型",   min: 221, max: 280 },
  immense:  { name: "超巨型", min: 281, max: 360 },
  colossal: { name: "海怪级", min: 361, max: 450 },
};

export function bodySizeForWidth(width) {
  const w = Number(width) || 150;
  const found = Object.entries(BODY_SIZES).find(([, range]) => w >= range.min && w <= range.max);
  return found ? found[0] : "small";
}

/** 享受稀有装备加成的等级：稀有 + 传说 + 神话。 */
export const isHighWeight = (tier) => tier === "rare" || tier === "legend" || tier === "myth";

/** 每个场景对应的海洋学分层与典型分布，图鉴详情会展示。 */
const SEA_ZONE = {
  shallow: { zone: "透光层 · 近岸", region: "温带与热带近岸浅海" },
  coral:   { zone: "透光层 · 珊瑚礁", region: "印度洋—太平洋热带珊瑚礁" },
  blue:    { zone: "透光层 · 大陆架", region: "温带与热带大陆架海域" },
  deep:    { zone: "暮光带 · 弱光层", region: "全球中层海域" },
  abyss:   { zone: "午夜带 · 深海层", region: "全球深海洋盆" },
  glow:    { zone: "深渊带—超深渊带", region: "深海海沟与深渊平原" },
};

// 贴图 key 工具：鱼沿用 fish/ 里的清晰图，其它生物在 creatures/ 里。
const CRE = (id) => `cre_${id}`;

/**
 * 定义一种海洋生物。depth 写它真实常见的水深区间，zone 写海洋学分层，
 * region 写主要分布，desc 写有学科依据的习性——图鉴详情会逐条展示。
 */
const F = (id, name, tier, coins, sea, depth, weight, opts = {}) => {
  const displayWidth = opts.displayWidth || 150;
  const bodySize = opts.bodySize || bodySizeForWidth(displayWidth);
  return {
    id, name, coins, sea, depth, weight,
    tier,
    tierName: TIER_NAME[tier] || "小鱼",
    tierLabel: TIER_LABEL[tier] || "普通",
    colorKey: opts.art || `fish_${id}`,
    silKey: `${id}_blur`,
    faceRight: opts.faceRight ?? true,
    displayWidth,
    bodySize,
    bodyName: BODY_SIZES[bodySize].name,
    speed: opts.speed || 120,
    progressBias: opts.progressBias || 0,
    desc: opts.desc || "",
    zone: opts.zone || SEA_ZONE[sea].zone,
    region: opts.region || SEA_ZONE[sea].region,
    kind: opts.kind || ((opts.art || "").startsWith("cre_") ? "creature" : "fish"),
  };
};

export const FISH = [
  // ── 近岸透光层 0–50m：阳光可直达海底，近岸鱼、底栖无脊椎动物 ──
  F("blue", "蓝雀鲷", "small", 5, "shallow", "1–12m", 30, { faceRight: false, displayWidth: 134, bodySize: "small", speed: 118, desc: "雀鲷科，白天在礁石或海草床成群觅食藻类，夜里躲进缝隙。体色会随光线强弱改变。" }),
  F("clownfish", "小丑鱼", "small", 8, "shallow", "1–15m", 22, { faceRight: false, art: CRE("clownfish"), displayWidth: 124, bodySize: "mini", speed: 116, desc: "与海葵互利共生：体表黏液让它不被海葵蜇伤，海葵提供庇护，它替海葵清理杂物并驱赶天敌。" }),
  F("starfish", "海星", "small", 7, "shallow", "0–30m", 16, { art: CRE("starfish"), displayWidth: 116, bodySize: "mini", speed: 62, desc: "棘皮动物，靠数千根管足缓慢爬行。断掉的腕若带中央盘的一部分，能再生成完整个体。" }),
  F("scallop", "扇贝", "small", 10, "shallow", "5–50m", 12, { progressBias: 0.4, art: CRE("scallop"), displayWidth: 118, bodySize: "mini", speed: 46, desc: "双壳纲软体动物，通过快速开合两片壳喷水游动。外套膜能分泌珍珠质包裹异物。" }),
  F("hermitcrab", "寄居蟹", "small", 9, "shallow", "0–20m", 12, { art: CRE("hermitcrab"), displayWidth: 122, bodySize: "mini", speed: 82, desc: "腹部柔软没有硬壳，必须借用空螺壳保护自己；长大后就换更大的壳，常为壳争斗。" }),
  F("pufferfish", "河豚", "mid", 20, "shallow", "1–30m", 8, { progressBias: 0.8, faceRight: false, art: CRE("pufferfish"), displayWidth: 148, bodySize: "small", speed: 108, desc: "受到威胁会吞水或空气鼓胀身体，让捕食者难以下咽。多数种类体内含河豚毒素，能致命。" }),
  F("turtle", "绿海龟", "rare", 50, "shallow", "0–20m", 5, { progressBias: 3, art: CRE("turtle"), displayWidth: 214, bodySize: "large", speed: 132, desc: "濒危海龟，成年后主要以海草为食。雌龟会回到出生的沙滩产卵，依靠地磁场辨认归途。" }),
  F("sandlance", "银针鱼", "small", 12, "shallow", "1–20m", 22, { art: CRE("sandlance"), displayWidth: 145, bodySize: "small", speed: 150, desc: "细长如银针的小型鱼类，常成群贴近浅滩沙底游动，遇惊便迅速钻入沙中藏身。" }),

  // ── 珊瑚礁 5–40m：透光层里物种最密集的立体栖息地 ──
  F("pink", "粉拟花鮨", "small", 8, "coral", "5–40m", 24, { art: "fish_pink", displayWidth: 126, bodySize: "mini", speed: 128, desc: "珊瑚礁常见的群游小鱼，常悬在礁盘上方捕食随水漂来的浮游动物，受惊立刻缩回礁缝。" }),
  F("butterflyfish", "蝴蝶鱼", "small", 12, "coral", "1–30m", 20, { progressBias: 0.2, faceRight: false, art: CRE("butterflyfish"), displayWidth: 132, bodySize: "small", speed: 126, desc: "蝶鱼科，体侧扁、吻细长，专门啄食珊瑚虫和小型无脊椎动物。多数种类终生成对活动。" }),
  F("parrotfish", "鹦嘴鱼", "mid", 18, "coral", "1–30m", 18, { progressBias: 0.5, faceRight: false, art: CRE("parrotfish"), displayWidth: 166, bodySize: "medium", speed: 138, desc: "上下颌齿愈合成喙状，啃食珊瑚表面的藻类。磨碎的珊瑚碳酸钙排出后成为白色沙滩的重要来源。" }),
  F("seahorse", "海马", "mid", 22, "coral", "1–30m", 14, { progressBias: 0.5, faceRight: false, art: CRE("seahorse"), displayWidth: 112, bodySize: "mini", speed: 54, desc: "用卷曲的尾巴缠住海草或珊瑚固定身体，靠吻部吸食小型甲壳类。受精卵由雄鱼的育儿袋孵化。" }),
  F("urchin", "紫海胆", "mid", 16, "coral", "0–25m", 16, { art: CRE("urchin"), displayWidth: 120, bodySize: "mini", speed: 40, desc: "棘皮动物，用特化的咀嚼器刮食岩石上的海藻。长刺既是防御，也能帮助它在礁石上移动。" }),
  F("lobster", "锦绣龙虾", "rare", 55, "coral", "5–40m", 7, { progressBias: 2.5, art: CRE("lobster"), displayWidth: 184, bodySize: "medium", speed: 96, desc: "夜行性甲壳动物，白天躲在礁洞，夜里用触须和步足上的化学感受器寻找食物与配偶。" }),
  F("seahorse2", "叶海龙", "rare", 60, "coral", "5–30m", 6, { progressBias: 3, faceRight: false, art: CRE("seahorse2"), displayWidth: 140, bodySize: "small", speed: 58, desc: "澳洲南部特有，体表叶片状附肢模仿海藻，是著名的伪装大师；同样由雄性负责孵卵。" }),
  F("crownjelly", "冠水母", "rare", 98, "coral", "20–40m", 7, { progressBias: 2, art: CRE("crownjelly"), displayWidth: 170, bodySize: "medium", speed: 78, desc: "钵水母纲，伞顶有皇冠状沟纹。触手上的刺细胞能捕食浮游动物，人在浅海碰到会感到刺痛。" }),
  F("coralgoby", "珊瑚虾虎", "small", 14, "coral", "5–30m", 20, { art: CRE("coralgoby"), displayWidth: 138, bodySize: "small", speed: 112, desc: "珊瑚礁里最常见的小型鱼之一，喜欢趴在珊瑚枝上，用腹鳍牢牢吸住礁面，不被水流冲走。" }),

  // ── 陆架透光层 50–200m：仍能见到阳光的开阔水域，大型洄游动物 ──
  F("grouper", "岩灰鲈", "mid", 22, "blue", "30–100m", 22, { faceRight: false, art: "fish_grouper", displayWidth: 184, bodySize: "medium", speed: 150, desc: "鮨科石斑鱼类，伏在岩礁上伏击猎物。口大、胃能扩张，可以吞下接近自身体型的鱼。" }),
  F("mint", "紫纹鲈", "mid", 26, "blue", "40–150m", 18, { progressBias: 0.3, faceRight: false, art: "fish_mint", displayWidth: 176, bodySize: "medium", speed: 140, desc: "近海洄游性鲈鱼，常沿等温线成小群巡游，以小鱼和头足类为食。" }),
  F("shark", "大白鲨", "rare", 95, "blue", "0–200m", 9, { progressBias: 2.5, art: CRE("shark"), displayWidth: 250, bodySize: "giant", speed: 176, desc: "大型软骨鱼，能下潜到千米以上。靠洛伦兹壶腹感知猎物肌肉收缩产生的微弱电场。" }),
  F("whaleshark", "鲸鲨", "rare", 110, "blue", "1–190m", 7, { faceRight: false, progressBias: 3, art: CRE("whaleshark"), displayWidth: 270, bodySize: "giant", speed: 132, desc: "世界上最大的鱼，却主要滤食浮游生物和小鱼。身上独特的斑点像指纹，可用来辨认个体。" }),
  F("dolphin", "宽吻海豚", "rare", 80, "blue", "0–60m", 12, { progressBias: 1.5, art: CRE("dolphin"), displayWidth: 222, bodySize: "giant", speed: 196, desc: "用回声定位寻找鱼群：发出高频点击声，再依据回声判断目标的形状、距离和速度。" }),
  F("tuna", "蓝鳍金枪鱼", "rare", 105, "blue", "0–250m", 8, { progressBias: 2.8, art: CRE("tuna"), displayWidth: 228, bodySize: "giant", speed: 210, desc: "温血鱼类，靠肌肉运动产热让体温高于海水，因此能在冷水中长时间高速洄游。" }),
  F("humpback", "座头鲸", "rare", 130, "blue", "0–200m", 5, { faceRight: false, progressBias: 3, art: CRE("humpback"), displayWidth: 340, bodySize: "immense", speed: 118, desc: "会跃出海面并用长达数米的胸鳍拍水捕食磷虾，雄性在繁殖季唱出复杂而规律的「鲸歌」。" }),
  F("jellyfish", "海月水母", "mid", 18, "blue", "0–50m", 18, { art: CRE("jellyfish"), displayWidth: 136, bodySize: "small", speed: 66, desc: "伞状身体由约 95% 的水组成，靠收缩伞缘喷水前进。触手上的刺细胞能麻痹小型浮游动物。" }),
  F("squid", "乌贼", "mid", 30, "blue", "20–200m", 16, { progressBias: 0.8, art: CRE("squid"), displayWidth: 164, bodySize: "medium", speed: 158, desc: "头足类，遇到危险会喷墨掩护逃跑，还能靠色素细胞瞬间改变体色融入背景。" }),
  F("ray", "蝠鲼", "rare", 65, "blue", "5–120m", 8, { faceRight: false, progressBias: 2.5, art: CRE("ray"), displayWidth: 200, bodySize: "large", speed: 146, desc: "胸鳍展开像翅膀，靠上下摆动在水中「飞翔」。性情温和，用头鳍把浮游生物拨进嘴里。" }),
  F("kingcrab", "帝王蟹", "rare", 70, "blue", "30–220m", 6, { progressBias: 3, art: CRE("kingcrab"), displayWidth: 190, bodySize: "large", speed: 88, desc: "生活在寒冷高纬海域的深海蟹，腿跨度可达 1.8 米，能忍受低温和低氧环境。" }),
  F("bluebill", "蓝枪鱼", "mid", 40, "blue", "20–200m", 14, { art: CRE("bluebill"), displayWidth: 180, bodySize: "medium", speed: 206, desc: "旗鱼科的大型洄游鱼，上颚延长成枪状长吻，背鳍高耸如帆，是海洋中最快的游泳者之一。" }),

  // ── 暮光带 200–1000m：光线微弱，生物发光开始普遍 ──
  F("red", "赤焰鱼", "mid", 34, "deep", "200–700m", 20, { art: "fish_red", displayWidth: 164, bodySize: "medium", speed: 168, desc: "深红色在弱光下几乎等同黑色，能帮助它隐藏身形悄悄靠近猎物——这是深海常见的「红色隐身术」。" }),
  F("violet", "紫电鱼", "mid", 36, "deep", "300–900m", 18, { progressBias: 0.3, art: "fish_violet", displayWidth: 168, bodySize: "medium", speed: 172, desc: "体侧有发光器排列成行，发出的冷光可用于识别同伴、迷惑捕食者。" }),
  F("octopus", "深海章鱼", "mid", 30, "deep", "200–1000m", 16, { progressBias: 0.5, art: CRE("octopus"), displayWidth: 180, bodySize: "medium", speed: 108, desc: "八条腕足上有数百个吸盘，能独立抓取和探索。遇到危险时喷墨并迅速改变体色逃生。" }),
  F("siphonophore", "管水母", "mid", 32, "deep", "200–1000m", 14, { progressBias: 0.4, art: CRE("siphonophore"), displayWidth: 170, bodySize: "medium", speed: 60, desc: "看似一条鱼，实际上是由许多功能不同的个体组成的群体；部分种类体长可超过 40 米。" }),
  F("lanternfish", "灯笼鱼", "mid", 26, "deep", "200–1000m", 16, { faceRight: false, art: CRE("lanternfish"), displayWidth: 128, bodySize: "mini", speed: 140, desc: "腹部有一排发光器，能匹配上方海水的亮度消除自己的影子——这叫「反照明伪装」。" }),
  F("oarfish", "皇带鱼", "legend", 300, "deep", "200–1000m", 2.85, { progressBias: 4.5, art: CRE("oarfish"), displayWidth: 355, bodySize: "immense", speed: 150, zone: "传说 · 暮光带", region: "海蛇传说原型", desc: "传说中海蛇的原型：已知最长的硬骨鱼，可超过 8 米。身体细长如带，生活在深层，偶因生病被冲上浅滩。" }),
  F("frilled", "皱鳃鲨", "rare", 75, "deep", "500–1000m", 6, { faceRight: false, progressBias: 2.5, art: CRE("frilled"), displayWidth: 210, bodySize: "large", speed: 156, desc: "十分原始的鲨鱼，牙齿能像折刀一样翻折。鳃裂间有褶皱，缓慢游动伏击猎物。" }),
  F("sternoptyx", "褶胸鱼", "mid", 32, "deep", "400–1000m", 15, { faceRight: false, progressBias: 0.4, art: CRE("sternoptyx"), displayWidth: 116, bodySize: "mini", speed: 146, desc: "身体侧扁如斧，腹部发光器向下照射，用来抹去自己从下方看上去的影子。" }),
  F("orca", "虎鲸", "rare", 125, "deep", "0–1000m", 5, { progressBias: 3, art: CRE("orca"), displayWidth: 265, bodySize: "giant", speed: 186, desc: "海豚科最大的成员，不同族群有各自的方言和捕猎传统，会用回声定位精确锁定猎物。" }),
  F("barreleye", "桶眼鱼", "mid", 44, "deep", "400–900m", 16, { art: CRE("barreleye"), displayWidth: 145, bodySize: "small", speed: 116, desc: "头部是一个完全透明的圆顶，两只绿色管状眼睛藏在里面朝上看，能透过头顶发现猎物。" }),

  // ── 午夜带 1000–4000m：阳光完全消失，生物发光是主要光源 ──
  F("cyan", "琥珀鱼", "mid", 32, "abyss", "1000–2500m", 18, { art: "fish_cyan", displayWidth: 162, bodySize: "medium", speed: 166, desc: "半透明的体表能让微弱生物光穿过，在漆黑水体中只留下模糊轮廓，有助于隐藏。" }),
  F("fangtooth", "尖牙鱼", "mid", 40, "abyss", "1000–4000m", 20, { art: CRE("fangtooth"), displayWidth: 144, bodySize: "small", speed: 150, desc: "按体重比例拥有动物界最长的牙齿，长到闭不上嘴；能咬住比自己大得多的猎物。" }),
  F("gulper", "宽咽鱼", "mid", 42, "abyss", "1000–3000m", 18, { progressBias: 0.3, art: CRE("gulper"), displayWidth: 180, bodySize: "medium", speed: 138, desc: "嘴巴占身体大部分，下颌像口袋一样张开，能吞下比自身更大的猎物；尾尖发微光引诱猎物。" }),
  F("vampire", "吸血乌贼", "mid", 48, "abyss", "600–3000m", 14, { progressBias: 0.8, art: CRE("vampire"), displayWidth: 160, bodySize: "medium", speed: 144, desc: "其实以沉降的有机碎屑为食，并不吸血。受惊时腕足翻转成带刺的「菠萝」姿态防御。" }),
  F("anglerfish", "鮟鱇鱼", "rare", 90, "abyss", "1000–4000m", 8, { faceRight: false, progressBias: 3, art: CRE("anglerfish"), displayWidth: 168, bodySize: "medium", speed: 128, desc: "背鳍特化成发光的「钓竿」，里面共生着发光细菌。深海种类中雄性会寄生在雌性身上。" }),
  F("deepray", "深海鳐", "rare", 88, "abyss", "1000–4000m", 7, { faceRight: false, progressBias: 2.8, art: CRE("deepray"), displayWidth: 210, bodySize: "large", speed: 132, desc: "贴着海底滑行，靠壶腹感应猎物肌肉的电信号，即使全黑也能精准定位藏在泥沙里的动物。" }),
  F("blackswallower", "黑吞鱼", "mid", 42, "abyss", "1000–3000m", 17, { art: CRE("blackswallower"), displayWidth: 148, bodySize: "small", speed: 130, desc: "通体漆黑、嘴巴大得不合比例，能整条吞下比自己还大的鱼，胃会像气球一样鼓起。" }),

  // ── 深渊与海沟 4000–11000m：极高水压、接近冰点，只有少数特化物种 ──
  F("gold", "深渊狮子鱼", "rare", 120, "glow", "6000–8200m", 20, { progressBias: 0.5, art: "fish_gold", displayWidth: 162, bodySize: "medium", speed: 204, desc: "已知栖息最深的鱼类之一，身体半透明、骨骼轻而柔软，靠特殊蛋白质在八百个大气压下维持细胞功能。" }),
  F("silver", "银白深渊鱼", "rare", 115, "glow", "5000–8000m", 20, { progressBias: 0.5, art: "fish_silver", displayWidth: 160, bodySize: "medium", speed: 198, desc: "深渊狮子鱼类，没有鳞片和坚硬骨骼，体内富含抗高压的氧化三甲胺，能忍受极端水压。" }),
  F("glowjelly", "发光水母", "rare", 92, "glow", "4000–9000m", 18, { art: CRE("glowjelly"), displayWidth: 132, bodySize: "small", speed: 74, desc: "伞盖上的发光蛋白在受到机械刺激时发出蓝紫色冷光，可能用来吓退捕食者或吸引猎物。" }),
  F("deepangler", "深海鮟鱇", "rare", 130, "glow", "3000–6000m", 8, { faceRight: false, progressBias: 3, art: CRE("deepangler"), displayWidth: 172, bodySize: "medium", speed: 120, desc: "比浅海同类更依赖发光诱饵；在食物稀少的深渊，能一次吞下接近自身体积的猎物。" }),
  F("dumbo", "小飞象章鱼", "mid", 50, "glow", "3000–7000m", 12, { progressBias: 1, art: CRE("dumbo"), displayWidth: 142, bodySize: "small", speed: 112, desc: "头两侧的鳍状耳能像翅膀一样扇动游泳，是生活在数千米深处的章鱼，以小型甲壳类为食。" }),
  F("blackdragon", "黑龙鱼", "mid", 46, "glow", "1000–5000m", 14, { faceRight: false, progressBias: 0.6, art: CRE("blackdragon"), displayWidth: 170, bodySize: "medium", speed: 158, desc: "黑色体表点缀发光斑点，雌鱼下颌有一根发光的「胡须」，用来引诱好奇的猎物靠近。" }),
  F("hadalgoby", "海沟盲虾虎", "mid", 48, "glow", "6000–8200m", 16, { art: CRE("hadalgoby"), displayWidth: 146, bodySize: "small", speed: 108, desc: "生活在超深渊带的半透明小鱼，眼睛几乎退化，靠侧线感知水流与猎物，是海沟里少见的定居鱼类。" }),

  // ── 神话生物：每个海域一只「海之顶点」，比传说更稀有、奖励更高 ──
  F("dragongreen", "碧海青龙", "myth", 280, "shallow", "0–50m", 1.86, { progressBias: 6, art: CRE("dragongreen"), displayWidth: 360, bodySize: "immense", speed: 172, zone: "神话 · 透光层近岸", region: "东亚沿海神话", desc: "源自东亚海龙传说，被想象成掌管近岸风浪的碧色蛟龙。现实中皇带鱼因细长如带、偶现浅滩，常被视为它的原型。" }),
  F("coralqueen", "珊瑚女皇", "myth", 460, "coral", "5–40m", 1.5, { progressBias: 6, art: CRE("coralqueen"), displayWidth: 340, bodySize: "immense", speed: 124, zone: "神话 · 透光层珊瑚礁", region: "珊瑚海神话", desc: "珊瑚礁的神话女王，冠冕由珍珠与珊瑚枝编成。传说她护着整片礁盘，只有最耐心的渔人能在黄昏的礁盘深处瞥见她。" }),
  F("kraken", "北海巨妖", "myth", 520, "blue", "50–200m", 1.74, { progressBias: 6, art: CRE("kraken"), displayWidth: 440, bodySize: "colossal", speed: 142, zone: "神话 · 透光层大陆架", region: "北欧海洋传说", desc: "传说里足以抱住整艘船的巨型头足类。它其实只是好奇地碰了碰船底，八条腕足上全是闪亮的吸盘。" }),
  F("leviathan", "深渊利维坦", "myth", 580, "deep", "200–1000m", 1.56, { progressBias: 6, art: CRE("leviathan"), displayWidth: 430, bodySize: "colossal", speed: 164, zone: "神话 · 暮光带", region: "古代海怪传说", desc: "古老传说中盘踞深海的巨大海蛇。暮光带的光线刚好照亮它身上的纹路，像一串会游动的古老符文。" }),
  F("dragoncandle", "烛阴冥龙", "myth", 520, "abyss", "1000–4000m", 1.86, { progressBias: 6, art: CRE("dragoncandle"), displayWidth: 372, bodySize: "colossal", speed: 150, zone: "神话 · 午夜带深海", region: "深海神话", desc: "传说中口衔烛火、照亮幽暗深渊的冥龙。深海鮟鱇头顶的发光诱饵，正是这一意象的现实来源。" }),
  F("dragonwhale", "星河龙鲸", "myth", 680, "glow", "4000–11000m", 1.38, { progressBias: 6, art: CRE("dragonwhale"), displayWidth: 445, bodySize: "colossal", speed: 148, zone: "神话 · 超深渊带", region: "星空鲸落传说", desc: "传说里背上驮着一整片星图的温柔巨兽。它慢慢划过海沟时，身上的光点会短暂照亮深渊，像一场移动的星空。" }),
  F("coralkirin", "珊瑚麒麟", "myth", 470, "coral", "5–40m", 1.62, { progressBias: 6, art: CRE("coralkirin"), displayWidth: 350, bodySize: "immense", speed: 126, zone: "神话 · 透光层珊瑚礁", region: "珊瑚海神话", desc: "珊瑚礁里传说中的瑞兽，头上生着珊瑚枝般的角。渔人说它游过的礁盘会重新抽芽，是珊瑚复苏的吉兆。" }),
  F("tridentwhale", "海皇戟鲸", "myth", 540, "blue", "50–200m", 1.5, { progressBias: 6, art: CRE("tridentwhale"), displayWidth: 400, bodySize: "colossal", speed: 138, zone: "神话 · 透光层大陆架", region: "海洋王权传说", desc: "传说中执掌海域的鲸王，肩侧浮着金色三叉戟纹，额上戴珍珠冠。它巡过时，成群的鱼会自觉让出航道。" }),
  F("duskserpent", "幽蓝海鲲", "myth", 560, "deep", "200–1000m", 1.56, { progressBias: 6, art: CRE("duskserpent"), displayWidth: 380, bodySize: "colossal", speed: 150, zone: "神话 · 暮光带", region: "鲲鹏化生传说", desc: "取意「鲲化为鹏」：传说它能在这层微光里展翼，鱼身生羽、扶摇而上。暮光带是它蜕变前停留的地方。" }),
  F("midnightwhale", "冥夜龙鲸", "myth", 540, "abyss", "1000–4000m", 1.68, { progressBias: 6, art: CRE("midnightwhale"), displayWidth: 392, bodySize: "colossal", speed: 142, zone: "神话 · 午夜带深海", region: "烛火引路传说", desc: "传说中额顶悬着一簇不灭烛焰的龙首巨鲸，替迷途的深海生物照亮归路。深海鮟鱇的发光诱饵正是它的现实投影。" }),
  F("echowhale", "回声巨鲸", "myth", 620, "glow", "4000–11000m", 1.44, { progressBias: 6, art: CRE("echowhale"), displayWidth: 420, bodySize: "colossal", speed: 138, zone: "神话 · 超深渊带", region: "鲸歌回声传说", desc: "传说它把一生的鲸歌都凝在身上，化作一圈圈看得见的光纹。它一发声，整条海沟都会跟着轻轻回响。" }),

  // ── 传说生物：各海域次一级的传说精灵，出现率略高于神话、奖励略低 ──
  F("mermaid", "人鱼歌姬", "legend", 260, "shallow", "0–50m", 3.6, { progressBias: 4.5, art: CRE("mermaid"), displayWidth: 310, bodySize: "immense", speed: 152, zone: "传说 · 透光层近岸", region: "世界海洋传说", desc: "海面最温柔的传说，据说会在黄昏用歌声引路。这里的歌姬不会把船带向礁石，只会给晚归的渔人指回港湾。" }),
  F("coralfairy", "珊瑚仙灵", "legend", 300, "coral", "5–40m", 3, { progressBias: 4.5, art: CRE("coralfairy"), displayWidth: 292, bodySize: "immense", speed: 136, zone: "传说 · 透光层珊瑚礁", region: "热带珊瑚礁传说", desc: "珊瑚礁的传说守护灵，身体像抽芽的珊瑚。渔人们相信，看见它说明这片礁盘还年轻、鱼群也还健康。" }),
  F("tidewraith", "潮汐海妖", "legend", 340, "blue", "50–200m", 2.7, { progressBias: 4.5, art: CRE("tidewraith"), displayWidth: 410, bodySize: "colossal", speed: 158, zone: "传说 · 透光层大陆架", region: "风暴海传说", desc: "传说中水手敬畏的潮汐精灵，龙首人身、身缠绕着海流。它掀起风浪，也为迷航的船推开乌云。" }),
  F("abyssdemon", "冥海守望者", "legend", 480, "abyss", "1000–4000m", 2.1, { progressBias: 4.5, art: CRE("abyssdemon"), displayWidth: 330, bodySize: "immense", speed: 128, zone: "传说 · 午夜带深海", region: "深渊守护灵传说", desc: "传说中独眼的深海守望者，额前挂着一枚小灯。它并不危险，只是替人类守着那些永远不会有人到达的海沟。" }),
  F("dragonstar", "星辉海龙", "legend", 380, "glow", "4000–11000m", 2.7, { progressBias: 4.5, art: CRE("dragonstar"), displayWidth: 358, bodySize: "immense", speed: 184, zone: "传说 · 超深渊带", region: "深海星空神话", desc: "传说中身披星尘、游弋于海沟最深处的神龙。它寄托着人们对未知深渊的遐想，真实世界里并没有这种生物。" }),
  F("sunfins", "金帆鱼", "legend", 250, "shallow", "0–50m", 3.15, { progressBias: 4.5, art: CRE("sunfins"), displayWidth: 300, bodySize: "immense", speed: 174, zone: "传说 · 透光层近岸", region: "向日葵海传说", desc: "传说里背帆吸饱阳光的金色灵鱼，游过的地方水面会泛起一片碎金。渔人视它为晴好天气的征兆。" }),
  F("starchart", "星图鱼", "legend", 400, "glow", "4000–11000m", 2.55, { progressBias: 4.5, art: CRE("starchart"), displayWidth: 336, bodySize: "immense", speed: 160, zone: "传说 · 超深渊带", region: "星座海图传说", desc: "身上的鳞片排列成一幅活的海图，点与点相连正是天上的星座。传说它替远航者记住回家的方向。" }),
];

export const SEA_INFO = {
  shallow: { name: "阳光浅滩", bg: "bg_shallow", pano: "pano_shallow", depth: "0–50m", tint: "#2ec6ea", zone: SEA_ZONE.shallow.zone, region: SEA_ZONE.shallow.region, desc: "透光层上部的近岸浅海，阳光可直达海底，藻类与海草生长旺盛" },
  coral:   { name: "珊瑚花园", bg: "bg_coral",   pano: "pano_coral",   depth: "5–40m", tint: "#ff8d86", zone: SEA_ZONE.coral.zone, region: SEA_ZONE.coral.region, desc: "造礁石珊瑚需要的浅暖水域，立体礁体为无数物种提供庇护" },
  blue:    { name: "蔚蓝近海", bg: "bg_blue",    pano: "pano_blue",    depth: "50–200m", tint: "#4aa6ff", zone: SEA_ZONE.blue.zone, region: SEA_ZONE.blue.region, desc: "阳光尚能穿透的大陆架水域，大型洄游动物与软骨鱼出没" },
  deep:    { name: "暮光深海", bg: "bg_deep",    pano: "pano_deep",    depth: "200–1000m", tint: "#6d7dff", zone: SEA_ZONE.deep.zone, region: SEA_ZONE.deep.region, desc: "光线衰减到不足以进行光合作用，生物发光成为主要光源" },
  abyss:   { name: "午夜深渊", bg: "bg_abyss",   pano: "pano_abyss",   depth: "1000–4000m", tint: "#3f6fd8", zone: SEA_ZONE.abyss.zone, region: SEA_ZONE.abyss.region, desc: "终年黑暗、水温约 2–4℃，食物主要来自上层沉降的有机碎屑" },
  glow:    { name: "幽暗海沟", bg: "bg_glow",    pano: "pano_glow",    depth: "4000–11000m", tint: "#c07bff", zone: SEA_ZONE.glow.zone, region: SEA_ZONE.glow.region, desc: "地球最深的水域，水压可达上千个大气压，生命高度特化" },
};

/** 海域档位：目标条数、咬钩概率、关卡范围。 */
// 咬钩基础率刻意压低：一竿现在包含「下沉 + 30 秒停留 + 收线」，
// 若仍保持过去 64%~84% 的咬钩率，玩家几乎每次刚落钩就中鱼，节奏会太密。
const BANDS = [
  { max: 10,  sea: "shallow", goal: 3, bite: 0.55 },
  { max: 22,  sea: "coral",   goal: 3, bite: 0.50 },
  { max: 40,  sea: "blue",    goal: 4, bite: 0.46 },
  { max: 62,  sea: "deep",    goal: 4, bite: 0.42 },
  { max: 84,  sea: "abyss",   goal: 5, bite: 0.38 },
  { max: 100, sea: "glow",    goal: 5, bite: 0.34 },
];

export const LEVEL_COUNT = 100;

export function levelDef(id) {
  const level = Math.max(1, Math.min(LEVEL_COUNT, Math.floor(id) || 1));
  const band = BANDS.find((item) => level <= item.max) || BANDS[BANDS.length - 1];
  const index = BANDS.indexOf(band);
  const start = index === 0 ? 1 : BANDS[index - 1].max + 1;
  const sea = SEA_INFO[band.sea];
  const pool = fishForSea(band.sea);
  const progress = (level - start) / Math.max(1, band.max - start);
  return {
    id: level,
    sea: band.sea,
    seaName: sea.name,
    seaDepth: sea.depth,
    bg: sea.bg,
    goal: band.goal,
    biteChance: band.bite,
    // 本海域内的进度 0~1，用于让深处出现更稀有的生物。
    progress,
    weights: pool.map((fish) => effectiveWeight(fish, progress)),
  };
}

/** 当前关卡属于第几个海域档位（0~5），拉扯难度随它递增。 */
export function levelBand(id) {
  const level = Math.max(1, Math.min(LEVEL_COUNT, Math.floor(id) || 1));
  const index = BANDS.findIndex((item) => level <= item.max);
  return index < 0 ? BANDS.length - 1 : index;
}

export function highestCleared(cleared) {
  let max = 0;
  if (!cleared) return 0;
  for (const key of Object.keys(cleared)) {
    const level = Number(key);
    if (level > max && Number(cleared[key]) > 0) max = level;
  }
  return max;
}

/** 通关 N 关才解锁 N+1。第 1 关默认开放。 */
export function unlockedThrough(cleared) {
  return Math.min(LEVEL_COUNT, highestCleared(cleared) + 1);
}

export function isLevelOpen(cleared, id) {
  return id >= 1 && id <= unlockedThrough(cleared);
}

/**
 * 生物在本海域内的有效权重：progressBias>0 的稀有生物随关卡推进更容易出现。
 * 于是同一片海域，前期以常见小鱼为主，越往后越能遇到稀有物种。
 */
export function effectiveWeight(fish, progress) {
  return fish.weight * (1 + (fish.progressBias || 0) * progress);
}

/**
 * 从当前关卡所属海域按权重抽一条生物。
 * bonus 来自装备与鱼饵加成：只会改变本海域内稀有/中型/小型鱼的相对权重，绝不跨海域串味。
 */
export function pickFish(level, bonus = {}) {
  const def = levelDef(level);
  const pool = fishForSea(def.sea);
  const rareBonus = Math.max(0, Number(bonus.rareBonus) || 0);
  const legendBonus = Math.max(0, Number(bonus.legendBonus) || 0);
  const mythBonus = Math.max(0, Number(bonus.mythBonus) || 0);
  const midBonus = Math.max(0, Number(bonus.midBonus) || 0);
  const smallBonus = Math.max(0, Number(bonus.smallBonus) || 0);
  const weights = pool.map((fish) => {
    let weight = effectiveWeight(fish, def.progress);
    if (fish.tier === "rare") weight *= 1 + rareBonus;
    else if (fish.tier === "legend") weight *= 1 + rareBonus + legendBonus;
    else if (fish.tier === "myth") weight *= 1 + rareBonus + mythBonus;
    else if (fish.tier === "mid") weight *= 1 + midBonus;
    else if (fish.tier === "small") weight *= 1 + smallBonus;
    return weight;
  });
  return pool[pickIndex(weights)];
}

/** 某个海域会出现的生物：只按自身的 sea 归属过滤，图鉴与钓场绝不串味。 */
export function fishForSea(seaId) {
  if (seaId === "all") return FISH.slice();
  return FISH.filter((fish) => fish.sea === seaId);
}

/** 稀有度由低到高。图鉴、水族馆、概率页共用：传说在前、神话压轴。 */
export const TIER_RANK = { small: 0, mid: 1, rare: 2, legend: 3, myth: 4 };
const SEA_RANK = { shallow: 0, coral: 1, blue: 2, deep: 3, abyss: 4, glow: 5 };
/** 图鉴排序：先按稀有度递增（普通→高级→稀有→传说→神话），同级再按海域分组、保留配置原始顺序。 */
export function sortForBook(list) {
  return [...list].sort((a, b) => {
    const tierDiff = (TIER_RANK[a.tier] ?? 0) - (TIER_RANK[b.tier] ?? 0);
    if (tierDiff !== 0) return tierDiff;
    return (SEA_RANK[a.sea] ?? 0) - (SEA_RANK[b.sea] ?? 0);
  });
}

/** 海域覆盖的关卡区间 { start, end }，海域地图入口用它显示关卡范围。 */
export function seaLevelRange(seaId) {
  const index = BANDS.findIndex((item) => item.sea === seaId);
  if (index < 0) return null;
  return { start: index === 0 ? 1 : BANDS[index - 1].max + 1, end: BANDS[index].max };
}

/** 海域对应的首个关卡，图鉴页签和关卡选择都用它。 */
export function seaStartLevel(seaId) {
  return seaLevelRange(seaId)?.start ?? 1;
}

/**
 * 通关星级看这一轮里跑鱼和空钩有多少。
 * 失败次数不超过目标的一半是 3 星，不超过目标是 2 星，再多是 1 星。
 */
export function starsFor(fails, goal) {
  if (fails <= Math.ceil(goal * 0.5)) return 3;
  if (fails <= goal) return 2;
  return 1;
}

export function pickIndex(weights) {
  let sum = 0;
  for (let i = 0; i < weights.length; i += 1) sum += weights[i];
  if (sum <= 0) return 0;
  let roll = Math.random() * sum;
  for (let i = 0; i < weights.length; i += 1) {
    roll -= weights[i];
    if (roll <= 0) return i;
  }
  return weights.length - 1;
}

export function rand(min, max) {
  return min + Math.random() * (max - min);
}

/**
 * 运行时要加载的贴图。少一张就卡在 loading。
 * 每种生物登记清晰版 + 模糊版（图鉴未解锁时显示朦胧样貌）。
 */
export const TEXTURE_FILES = {
  bg_shallow: "res/textures/bg/bg_shallow.jpg",
  bg_coral: "res/textures/bg/bg_coral.jpg",
  bg_blue: "res/textures/bg/bg_blue.jpg",
  bg_deep: "res/textures/bg/bg_deep.jpg",
  bg_abyss: "res/textures/bg/bg_abyss.jpg",
  bg_glow: "res/textures/bg/bg_glow.jpg",
  bg_sunset: "res/textures/bg/bg_sunset.jpg",
  // 水下 360° 环视宽幅全景带：每个海域一张专属海景，进关后按 SEA_INFO.pano 取用。
  pano_shallow: "res/textures/bg/pano_shallow.jpg",
  pano_coral: "res/textures/bg/pano_coral.jpg",
  pano_blue: "res/textures/bg/pano_blue.jpg",
  pano_deep: "res/textures/bg/pano_deep.jpg",
  pano_abyss: "res/textures/bg/pano_abyss.jpg",
  pano_glow: "res/textures/bg/pano_glow.jpg",
  pano_under: "res/textures/bg/pano_under.jpg", // 兼容旧引用（等同 pano_shallow）
  pano_above: "res/textures/bg/pano_above_v2.png", // 水面 360° 环视宽幅全景带（落日海湾，左右无缝）
  houseboat: "res/textures/bg/houseboat.png", // 水面环视中景楼船：绑定全景方位，只在特定角度进入视野
  angler: "res/textures/bg/angler.png", // 水面环视固定在前景的钓鱼人+小船（透明抠图）
  bg_home_design: "res/textures/bg/bg_home_design.jpg",
  bg_home_clean: "res/textures/bg/bg_home_clean.jpg", // 抹掉烘焙旧卡后的干净首页底图
  bg_home_v2: "res/textures/bg/bg_home_v2.jpg", // 重做首页：浅蓝透玻璃双卡+金钩红饵logo，代码只写动态文字
  panel_popup: "res/textures/ui/panel_popup.jpg",
  home_coin_patch: "res/textures/ui/home_coin_patch.png",
  home_coin_logo: "res/textures/ui/home_coin_logo.png",
  home_level_patch: "res/textures/ui/home_level_patch.png",
  home_farm_patch: "res/textures/ui/home_farm_patch.png",
  home_card_level: "res/textures/ui/home_card_level.png", // 宽卡：关卡卡（带左右箭头），中部留白写动态文字
  home_card_bait: "res/textures/ui/home_card_bait.png", // 窄卡：出钓饵卡（无箭头），中部留白写动态文字
  home_orb_ring: "res/textures/ui/home_orb_ring.png",
  aquarium_keeper: "res/textures/ui/aquarium_keeper.png",
  hook: "res/textures/item/hook.png",
  coin: "res/textures/item/coin.png",
};

for (const fish of FISH) {
  const isCre = fish.colorKey.startsWith("cre_");
  TEXTURE_FILES[fish.colorKey] = isCre
    ? `res/textures/creatures/${fish.colorKey.slice(4)}.png`
    : `res/textures/fish/${fish.colorKey}.png`;
  TEXTURE_FILES[fish.silKey] = isCre
    ? `res/textures/creatures/${fish.silKey}.png`
    : `res/textures/fish/${fish.silKey}.png`;
}
// 章鱼触手月牙镂空重做后换文件名：微信小游戏会按原路径缓存贴图，
// 沿用旧路径会让已安装的体验版继续显示旧的白月牙，换路径强制刷新。
// octopus（暮光深海的深海章鱼）与 dumbo（幽暗海沟的小飞象章鱼）是两张独立原画，
// 外形几乎一样，必须分别镂空、分别换路径，漏掉一张就会出现"某个海域没扣干净"。
TEXTURE_FILES.cre_octopus = "res/textures/creatures/octopus_v2.png";
// dumbo（小飞象章鱼）重画成带耳状鳍的独立形象，与深海章鱼区分开，换新路径绕缓存。
TEXTURE_FILES.cre_dumbo = "res/textures/creatures/dumbo_v3.png";
// 银白深渊鱼重画成无鳞片、无白边的半透明深渊狮子鱼，换新路径绕缓存。
TEXTURE_FILES.fish_silver = "res/textures/fish/fish_silver_v2.png";
// 图鉴未解锁剪影同步重做，与新清晰图轮廓一致（否则 dumbo 未解锁还显示旧章鱼剪影）。
TEXTURE_FILES.dumbo_blur = "res/textures/creatures/dumbo_blur_v3.png";
TEXTURE_FILES.silver_blur = "res/textures/fish/silver_blur_v2.png";

// 水下/渔场游动专用的侧视贴图：原图鉴头像是正面/俯视或盘绕姿态，
// 直接旋转会「竖着游」。这里给乌龟和三条神龙准备水平游动版。
for (const key of ["turtle", "dragongreen", "dragoncandle", "dragonstar", "leviathan", "dragonwhale", "tidewraith", "dolphin", "whaleshark", "orca", "humpback", "ray", "deepray"]) {
  TEXTURE_FILES[`swim_${key}`] = `res/textures/creatures/swim_${key}.png`;
}

export const REQUIRED_TEXTURES = Object.keys(TEXTURE_FILES);
