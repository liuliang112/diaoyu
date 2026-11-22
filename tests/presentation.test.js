import test from "node:test";
import assert from "node:assert/strict";
import { BODY_SIZES, bodySizeForWidth, FISH, levelDef } from "../src/config.js";
import { AQUARIUM_SCENES, approachTiming, aquariumPage, aquariumScenes, aquariumSwimmers, biteCenter, canJump, CAST_RELEASE, grabAnchor, introPose, isBottomDweller, isCephalopod, isDirectionalSwimmer, isDragon, isGrabCreature, isJelly, isNoWagLegend, isSidewaysCreature, isSoftWagLegend, jumpCandidates, jumpPose, mouthAnchor, panoramaFrame, reelFishOrientation, ROD_REST_ANGLE, rodBend, rodStrain, snapScene, SUNSET_ANCHOR, swimArtFacing, swimFlip, swingLineOffset, swimSpec } from "../src/presentation.js";

test("环视位移不会露出图片外的空白", () => {
  for (const lookX of [-1, -0.5, 0, 0.5, 1]) {
    for (const lookY of [-0.5, 0, 0.5]) {
      const f = panoramaFrame(lookX, lookY, 900, 1133, 390, 760);
      assert.ok(f.ox <= 0 && f.ox + f.dw >= 390, `横向露白 lookX=${lookX}`);
      assert.ok(f.oy <= 0 && f.oy + f.dh >= 760, `纵向露白 lookY=${lookY}`);
      assert.ok(f.hand.x > 0 && f.hand.x < 390);
      assert.ok(f.horizonY > 0 && f.horizonY < 760);
    }
  }
});

test("向右拖动会看到更右侧的海面，方位读数随之变化", () => {
  const left = panoramaFrame(-0.5, 0, 900, 1133, 390, 760);
  const right = panoramaFrame(0.5, 0, 900, 1133, 390, 760);
  assert.ok(right.ox < left.ox);
  assert.ok(right.degree > left.degree);
});

test("抛竿动作分蓄力、挥出、收势三段且幅度大", () => {
  const wind = introPose(0.2);
  const release = introPose(0.5);
  const finish = introPose(0.97);
  assert.ok(wind.wind < -0.5 && wind.release === 0, "蓄力要明显后仰");
  assert.ok(release.wind > wind.wind && release.sweep > wind.sweep, "前挥要接过蓄力");
  assert.equal(finish.wind, 0);
  assert.ok(finish.release === 1 && finish.sweep < release.sweep, "收势要回落");
  // 整段挥杆幅度足够大（旧版不到 1.0 弧度，这里要求明显的大幅挥杆）。
  const sweeps = Array.from({ length: 101 }, (_, i) => introPose(i / 100).sweep);
  assert.ok(Math.max(...sweeps) - Math.min(...sweeps) > 2.6, "挥杆幅度应明显");
  // 蓄力真的把竿拉到身后（负角度），前挥扫到前方（正角度）。
  assert.ok(Math.min(...sweeps) < -1.1, "蓄力要拉到肩后");
  assert.ok(Math.max(...sweeps) > 1.4, "前挥要甩过头顶到前方");
});

test("抛竿曲线连续不跳变", () => {
  let prev = introPose(0).sweep;
  for (let i = 1; i <= 200; i += 1) {
    const cur = introPose(i / 200).sweep;
    assert.ok(Math.abs(cur - prev) < 0.12, `第 ${i} 帧出现跳变 ${Math.abs(cur - prev)}`);
    prev = cur;
  }
});

test("出手点落在前挥顶点，竿身弹性弯曲在出手前后换向", () => {
  const atRelease = introPose(CAST_RELEASE);
  // 顶点：前挥到最前，sweep 达到峰值。
  assert.ok(atRelease.sweep > 1.4, "出手时竿应在最前方");
  assert.ok(introPose(CAST_RELEASE + 0.02).sweep < atRelease.sweep, "顶点之后开始收势");
  assert.ok(introPose(CAST_RELEASE - 0.02).sweep < atRelease.sweep, "顶点之前还在前挥");
  // 竿的弯曲：前挥与收势角速度反号，bend 也应反号，形成"甩出去—弹回来"。
  assert.ok(rodBend(0.4) > 4, "前挥时竿向一侧弓");
  assert.ok(rodBend(0.8) < -4, "收势时竿回弹到另一侧");
  assert.ok(Math.abs(rodBend(0.95)) < Math.abs(rodBend(0.8)), "收势末尾弯曲回落");
});

test("抛竿线尾随竿连续甩动，出手点不瞬移", () => {
  const wind = swingLineOffset(0.2); // 蓄力后仰
  const release = swingLineOffset(CAST_RELEASE); // 前挥顶点出手
  const settle = swingLineOffset(0.9); // 收势减速
  // 顶点甩得最远，收势回到接近静止的短垂坠。
  assert.ok(Math.hypot(release.x, release.y) > Math.hypot(settle.x, settle.y) * 1.5, "出手时线尾应甩得最远");
  assert.ok(release.energy > 0.9, "出手时线绷直");
  assert.ok(wind.slack > release.slack * 2, "蓄力时线更松弛");
  // 关键回归：逐帧推进时线尾不能瞬移（旧模型在 omega 过零处跳半个屏幕）。
  let prev = swingLineOffset(0);
  let maxJump = 0;
  for (let i = 1; i <= 300; i += 1) {
    const o = swingLineOffset(i / 300);
    maxJump = Math.max(maxJump, Math.hypot(o.x - prev.x, o.y - prev.y));
    prev = o;
  }
  assert.ok(maxJump < 8, `线尾逐帧位移应平滑，实测最大 ${maxJump.toFixed(1)}px`);
  // 出手点附近尤其不能跳。
  const before = swingLineOffset(CAST_RELEASE - 0.01);
  const after = swingLineOffset(CAST_RELEASE + 0.01);
  assert.ok(Math.hypot(after.x - before.x, after.y - before.y) < 5, "出手瞬间线尾不得瞬移");
  for (const p of [0, 0.3, 0.6, 1]) {
    const o = swingLineOffset(p);
    assert.ok(Number.isFinite(o.x) && Number.isFinite(o.y));
    assert.ok(o.energy >= -1e-9 && o.energy <= 1 + 1e-9);
  }
});

test("收线轨道上的鱼一律头朝右、身体水平", () => {
  // 贴图头在右：不翻转；贴图头在左：必须水平翻转，且都保持水平不倾斜。
  const right = reelFishOrientation(true);
  assert.equal(right.flip, false);
  assert.equal(right.headOnRight, true);
  assert.equal(right.angle, 0);
  const left = reelFishOrientation(false);
  assert.equal(left.flip, true);
  assert.equal(left.headOnRight, false);
  assert.equal(left.angle, 0);
  // 缺省（未配置 faceRight）也按头在右处理。
  assert.equal(reelFishOrientation(undefined).flip, false);
  // 鲸鲨图鉴插画头朝左，但收线轨道用的是头朝右的游动贴图，不能再按图鉴朝向翻转。
  const whaleshark = reelFishOrientation(false, "cre_whaleshark");
  assert.equal(whaleshark.flip, false, "进度条鲸鲨保持头朝右");
  assert.equal(whaleshark.headOnRight, true);
  assert.equal(swimArtFacing({ colorKey: "cre_whaleshark", faceRight: false }), true);
});

test("收线轨道上正面/轴对称生物保持头朝上，且不做切片摆尾", () => {
  for (const key of ["cre_starfish", "cre_scallop", "cre_jellyfish", "cre_octopus", "cre_lobster"]) {
    const orient = reelFishOrientation(true, key);
    assert.equal(orient.wag, false, `${key} 不做切片摆尾`);
    assert.equal(orient.angle, 0, `${key} 头朝上`);
  }
  const crab = reelFishOrientation(true, "cre_hermitcrab");
  assert.equal(crab.wag, false);
  assert.equal(crab.flip, true, "寄居蟹大螯在左，收线轨道要翻到右侧朝前");
  // 侧面鱼仍保持水平、允许摆尾。
  const fish = reelFishOrientation(false, "cre_shark");
  assert.equal(fish.angle, 0);
  assert.equal(fish.wag, true);
  assert.equal(fish.flip, true);
});

test("收线轨道的乌龟改用侧视贴图，头朝右、水平、不旋转不切片", () => {
  const turtle = reelFishOrientation(true, "cre_turtle");
  assert.equal(turtle.angle, 0, "侧视贴图本来就是水平的，不再旋转 90°");
  assert.equal(turtle.wag, false, "不切片摆尾，否则撕开龟壳");
  assert.equal(turtle.flip, false);
  assert.equal(turtle.art, "swim_turtle");
  assert.equal(isSidewaysCreature("cre_turtle"), true);
  assert.equal(isSidewaysCreature("cre_starfish"), false);
});

test("神龙独立识别，用行波摆动而不是整体平移；黑龙鱼是普通鱼不算神话龙", () => {
  assert.equal(isDragon("cre_dragongreen"), true);
  assert.equal(isDragon("cre_dragoncandle"), true);
  assert.equal(isDragon("cre_dragonstar"), true);
  assert.equal(isDragon("cre_blackdragon"), false, "黑龙鱼是水平长条鱼，走普通摆尾");
  assert.equal(isDragon("cre_clownfish"), false);
  // 神话龙不是侧身贴图，不能被当成海龟旋转。
  assert.equal(isSidewaysCreature("cre_dragongreen"), false);
});

test("人物头部锚点落在合理位置，供冒泡标签定位", () => {
  assert.ok(SUNSET_ANCHOR.face.x > 0 && SUNSET_ANCHOR.face.x < 1);
  assert.ok(SUNSET_ANCHOR.face.y > 0 && SUNSET_ANCHOR.face.y < 1);
});

test("每种生物都有正确的游动风格：龟划鳍、龙行波、水母飘须、甲壳横行、海马俯仰、鱼摆尾", () => {
  assert.deepEqual(swimSpec("cre_turtle"), { style: "turtle", art: "swim_turtle" });
  assert.deepEqual(swimSpec("cre_dragongreen"), { style: "dragon", art: "swim_dragongreen" });
  assert.deepEqual(swimSpec("cre_dragonstar"), { style: "dragon", art: "swim_dragonstar" });
  // 斜向/蜷缩原画不能拿来做水下行波，必须换成水平舒展版贴图。
  assert.deepEqual(swimSpec("cre_dolphin"), { style: "marine", art: "swim_dolphin" });
  assert.deepEqual(swimSpec("cre_whaleshark"), { style: "marine", art: "swim_whaleshark" });
  assert.deepEqual(swimSpec("cre_ray"), { style: "ray", art: "swim_ray" });
  assert.deepEqual(swimSpec("cre_deepray"), { style: "ray", art: "swim_deepray" });
  // 水母：伞帽脉动 + 触须飘动，不再是整体平移的 drift。
  for (const key of ["cre_jellyfish", "cre_crownjelly", "cre_glowjelly", "cre_siphonophore"]) {
    assert.equal(swimSpec(key).style, "jelly", `${key} 用伞帽脉动+触须飘动`);
  }
  // 头足类有腕足，不能当水母切伞帽，也不能整体平移当挂饰。
  for (const key of ["cre_squid", "cre_octopus", "cre_vampire", "cre_dumbo"]) {
    assert.equal(swimSpec(key).style, "cephalopod", `${key} 用外套膜喷缩+腕足摆动`);
    assert.equal(isCephalopod(key), true);
    assert.equal(isJelly(key), false, `${key} 不是水母`);
  }
  // 甲壳横行类：螯足划水。
  for (const key of ["cre_lobster", "cre_hermitcrab", "cre_kingcrab"]) {
    assert.equal(swimSpec(key).style, "crawl", `${key} 用螯足横行划水`);
  }
  // 海马：身体俯仰 + 卷尾摆动。
  for (const key of ["cre_seahorse", "cre_seahorse2"]) {
    assert.equal(swimSpec(key).style, "seahorse", `${key} 用俯仰+卷尾摆动`);
  }
  // 其它正面/轴对称生物仍用脉动漂移，不切片摆尾。
  for (const key of ["cre_starfish", "cre_scallop", "cre_urchin"]) {
    assert.equal(swimSpec(key).style, "drift", `${key} 用脉动漂移`);
  }
  // 大型海洋生物用舒缓的尾鳍行波，鳐类用胸鳍扇动，不再像静止插画。
  for (const key of ["cre_shark", "cre_dolphin", "cre_humpback", "cre_whaleshark", "cre_orca"]) {
    assert.equal(swimSpec(key).style, "marine", `${key} 用尾鳍行波`);
  }
  for (const key of ["cre_ray", "cre_deepray"]) {
    assert.equal(swimSpec(key).style, "ray", `${key} 用胸鳍扇动`);
  }
  // 普通侧身鱼走摆尾，黑龙鱼也算普通鱼。
  assert.equal(swimSpec("cre_blackdragon").style, "fish");
  assert.equal(swimSpec("fish_blue").style, "fish");
});

test("嘴锚点在贴图前端而非中心，确保咬钩时嘴贴钩而不是身体中心贴钩", () => {
  // 侧身鱼：头朝右嘴在右端，头朝左嘴在左端，都远离中心 x=0.5。
  const right = mouthAnchor("cre_shark", true);
  assert.ok(right.x > 0.85 && Math.abs(right.x - 0.5) > 0.3);
  const left = mouthAnchor("fish_blue", false);
  assert.ok(left.x < 0.15 && Math.abs(left.x - 0.5) > 0.3);
  // 龟/龙侧视贴图头在右。
  assert.ok(mouthAnchor("cre_turtle", true).x > 0.9);
  assert.ok(mouthAnchor("cre_dragongreen", true).x > 0.9);
  // 正面圆脸生物：锚点落在脸中央偏下的嘴上，不能挂上缘（会把钩扎在"后背"）。
  const front = mouthAnchor("cre_starfish", true);
  assert.equal(front.x, 0.5);
  assert.ok(front.y > 0.5 && front.y < 0.75);
  // 所有锚点都落在贴图内。
  for (const key of ["cre_shark", "cre_turtle", "cre_jellyfish", "cre_dragongreen"]) {
    const m = mouthAnchor(key, true);
    assert.ok(m.x >= 0 && m.x <= 1 && m.y >= 0 && m.y <= 1);
  }
});

test("水族馆每条钓获都有独立泳迹，可游出玻璃再从另一侧回来", () => {
  const list = [
    { id: "a", aquaId: "a-0", tier: "small", kind: "fish", displayWidth: 140 },
    { id: "a", aquaId: "a-1", tier: "small", kind: "fish", displayWidth: 140 },
    { id: "b", aquaId: "b-0", tier: "legend", kind: "creature", displayWidth: 220 },
  ];
  const box = { x: 10, y: 80, w: 370, h: 560 };
  const swimmers = aquariumSwimmers(list, box, 5);
  assert.equal(swimmers.length, 3); // 不再截断到 12 条，也不按物种去重
  assert.ok(swimmers[2].width > swimmers[0].width);
  assert.notEqual(swimmers[0].x, swimmers[1].x); // 同种不同个体的位置不同
  for (const s of swimmers) {
    assert.ok(s.x > box.x - 260 && s.x < box.x + box.w + 260);
    assert.ok(s.y >= box.y + 18 && s.y <= box.y + box.h - 30);
  }
  const later = aquariumSwimmers(list, box, 5.5);
  assert.notEqual(later[0].x, swimmers[0].x);
  // 足够长的时间后，鱼会完成一次穿越并回到另一侧
  const muchLater = aquariumSwimmers(list, box, 120);
  assert.ok(muchLater.every((s, i) => s.x > box.x - 260 && s.x < box.x + box.w + 260));
});

test("水族馆分页：同物种只放一只，每页固定数量且页码越界自动收敛", () => {
  const list = [];
  for (let i = 0; i < 58; i += 1) {
    list.push({ id: `fish-${i}`, aquaId: `fish-${i}-0`, tier: "small", displayWidth: 140 });
    list.push({ id: `fish-${i}`, aquaId: `fish-${i}-1`, tier: "small", displayWidth: 140 });
  }
  const first = aquariumPage(list, 0, 10);
  assert.equal(first.total, 58, "钓再多也按物种去重");
  assert.equal(first.items.length, 10);
  assert.equal(first.pages, 6);
  assert.equal(new Set(first.items.map((f) => f.id)).size, 10);
  const last = aquariumPage(list, 99, 10);
  assert.equal(last.page, 5);
  assert.equal(last.items.length, 8);
  assert.equal(aquariumPage([], 3, 10).pages, 1);
});

test("人形/头足类用贴图真实的手拎钩，而不是嘴咬钩", () => {
  for (const id of ["mermaid", "coralfairy", "coralqueen", "kraken", "abyssdemon"]) {
    assert.equal(isGrabCreature(`cre_${id}`), true, `${id} 用手拎钩`);
    const grab = grabAnchor(`cre_${id}`);
    assert.ok(grab && grab.x > 0 && grab.x < 1 && grab.y > 0 && grab.y < 1);
    // gap=0：钩柄直接落在贴图真实的手上，不再画贴图外的手臂（第三只手）。
    assert.equal(grab.gap, 0, `${id} 钩直接落在手上`);
    assert.ok(grab.color);
  }
  assert.equal(isGrabCreature("cre_dragongreen"), false, "神龙仍用嘴咬钩");
  assert.equal(grabAnchor("cre_dragongreen"), null);
  // 水母/头足类也用自己的触手卷钩柄，锚点在垂下的触手上（y>0.6），不落在伞帽顶。
  for (const id of ["jellyfish", "crownjelly", "glowjelly", "siphonophore", "vampire", "dumbo"]) {
    assert.equal(isGrabCreature(`cre_${id}`), true, `${id} 用触手卷钩`);
    const g = grabAnchor(`cre_${id}`);
    assert.ok(g && g.y > 0.6, `${id} 锚点在触手上而非伞帽顶`);
    assert.equal(g.gap, 0);
  }
  // 手锚点必须在贴图真实的手/触手上，不能落回身体中央（否则又要补假手臂）。
  const fairy = grabAnchor("cre_coralfairy");
  assert.ok(fairy.x > 0.6 && fairy.y > 0.6, "珊瑚仙灵锚点在头下方的粉色小手");
  const queen = grabAnchor("cre_coralqueen");
  assert.ok(queen.x > 0.8, "珊瑚女皇锚点在伸向右侧的手");
});

test("swimFlip：贴图默认朝向与目标朝向不同才镜像", () => {
  // 缺省 faceRight 视为头朝右。
  assert.equal(swimFlip(true, true), false, "贴图头右、想朝右：不翻");
  assert.equal(swimFlip(true, false), true, "贴图头右、想朝左：翻");
  assert.equal(swimFlip(false, true), true, "贴图头左、想朝右：翻");
  assert.equal(swimFlip(false, false), false, "贴图头左、想朝左：不翻");
  assert.equal(swimFlip(undefined, true), false, "faceRight 缺省按头右处理");
});

test("游动贴图朝向独立于图鉴朝向：龟龙头右、寄居蟹螯左", () => {
  assert.equal(swimArtFacing({ colorKey: "cre_turtle", faceRight: true }), true);
  assert.equal(swimArtFacing({ colorKey: "cre_dragongreen", faceRight: true }), true);
  assert.equal(swimArtFacing({ colorKey: "cre_hermitcrab", faceRight: true }), false, "大螯在左，向右游时要镜像");
  assert.equal(swimArtFacing({ colorKey: "fish_blue", faceRight: false }), false);
  // 鲸鲨图鉴仍用旧插画标 faceRight:false，但水下贴图已重画成头在右。
  assert.equal(swimArtFacing({ colorKey: "cre_whaleshark", faceRight: false }), true);
  // 向右游时，贴图默认朝左的生物必须镜像，才不会倒着游。
  assert.equal(swimFlip(swimArtFacing({ colorKey: "cre_hermitcrab", faceRight: true }), true), true);
});

test("biteCenter：接近与咬钩共用姿态，嘴经 flip+tilt 后精确落在钩尖", () => {
  // 逐种朝向/生物验证：反算出的中心再把嘴变换回去，应当正好回到钩尖。
  const tip = { x: 312.4, y: 487.9 };
  const width = 54;
  const height = 38;
  for (const colorKey of ["clownfish", "cre_turtle", "cre_dragongreen", "cre_starfish"]) {
    for (const faceRight of [true, false]) {
      for (const headRight of [true, false]) {
        const mouth = mouthAnchor(colorKey, faceRight);
        const flip = swimFlip(faceRight, headRight);
        const tilt = flip ? -0.2 : 0.2;
        const { cx, cy } = biteCenter(mouth, width, height, flip, tilt, tip);
        // 复现 draw* 的变换：先按 flip 镜像 x，再旋转 tilt，最后加中心。
        let lx = (mouth.x - 0.5) * width;
        const ly = (mouth.y - 0.5) * height;
        if (flip) lx = -lx;
        const cosT = Math.cos(tilt);
        const sinT = Math.sin(tilt);
        const sx = cx + lx * cosT - ly * sinT;
        const sy = cy + lx * sinT + ly * cosT;
        assert.ok(Math.abs(sx - tip.x) < 1e-6, `${colorKey} 嘴的 x 应贴合钩尖`);
        assert.ok(Math.abs(sy - tip.y) < 1e-6, `${colorKey} 嘴的 y 应贴合钩尖`);
      }
    }
  }
});

test("鱼跃主角只允许侧身鱼和海龙，排除龟蟹贝", () => {
  for (const key of ["fish_blue", "cre_clownfish", "cre_shark", "cre_dragongreen"]) {
    assert.equal(canJump({ colorKey: key }), true, `${key} 可以跃出水面`);
  }
  for (const key of ["cre_turtle", "hermitcrab", "cre_starfish", "cre_scallop", "cre_jellyfish"]) {
    assert.equal(canJump({ colorKey: key }), false, `${key} 不该在空中翻跃`);
  }
  assert.equal(canJump(null), false);
});

test("体型分级统一：展示宽度落在档位内，海域顶点体型逐级放大", () => {
  for (const fish of FISH) {
    const range = BODY_SIZES[fish.bodySize];
    assert.ok(range, `${fish.id} 有合法体型档位`);
    assert.ok(fish.displayWidth >= range.min && fish.displayWidth <= range.max, `${fish.id} 宽度符合体型档位`);
    assert.equal(bodySizeForWidth(fish.displayWidth), fish.bodySize, `${fish.id} 体型可由宽度反推`);
    assert.equal(fish.bodyName, range.name);
  }
  for (const fish of FISH) {
    if (fish.tier === "small") assert.ok(fish.displayWidth <= 150, `${fish.id} 小鱼不该画成中型`);
    if (fish.tier === "mid") assert.ok(fish.displayWidth <= 185, `${fish.id} 中型鱼不该画出大型体型`);
  }
  for (const sea of ["shallow", "coral", "blue", "deep", "abyss", "glow"]) {
    const maxWidth = (tier) => Math.max(...FISH.filter((f) => f.sea === sea && f.tier === tier).map((f) => f.displayWidth));
    assert.ok(maxWidth("myth") > maxWidth("legend"), `${sea} 神话应大于传说`);
    assert.ok(maxWidth("legend") > maxWidth("rare"), `${sea} 传说应大于稀有`);
  }
});

test("鱼跃候选跟随当前海域，不会在蔚蓝近海跳出浅滩的小丑鱼", () => {
  const blue = jumpCandidates(FISH, levelDef(23).sea);
  assert.ok(blue.length > 0);
  assert.ok(blue.every((def) => def.sea === "blue"), "候选全部来自当前海域");
  assert.equal(blue.some((def) => def.colorKey === "cre_clownfish"), false);
  const shallow = jumpCandidates(FISH, "shallow");
  assert.ok(shallow.some((def) => def.colorKey === "cre_clownfish"), "浅滩仍可跳小丑鱼");
});

test("鱼跃是连贯抛物线，起落俯仰相反且两端淡入淡出", () => {
  const opts = { x: 200, y: 500, span: 120, height: 60, dir: 1 };
  const start = jumpPose(0, opts);
  const top = jumpPose(0.5, opts);
  const end = jumpPose(1, opts);
  assert.equal(start.y, 500);
  assert.ok(Math.abs(top.y - 440) < 1e-6, "顶点要高出水平面 60px");
  assert.equal(end.y, 500);
  assert.ok(start.x < top.x && top.x < end.x, "向右跃出");
  assert.ok(start.angle < -0.4 && end.angle > 0.4, "出水抬头、入水低头");
  assert.equal(start.alpha, 0);
  assert.equal(end.alpha, 0);
  assert.equal(top.alpha, 1);
  const left = jumpPose(0, { ...opts, dir: -1 });
  assert.ok(left.x > jumpPose(1, { ...opts, dir: -1 }).x, "向左跃出");
});

test("鱼竿静止角与背景贴图里双手的握竿方向对齐", () => {
  assert.ok(ROD_REST_ANGLE < -0.7 && ROD_REST_ANGLE > -1, "竿身朝右上方");
  // 贴图里手握竿的点：鱼竿轴线从 (285,948) 指向 (307,922)。
  const slope = (922 - 948) / (307 - 285);
  assert.ok(Math.abs(Math.atan(slope) - ROD_REST_ANGLE) < 0.12, "角度与贴图轴线一致");
  assert.ok(Math.abs(SUNSET_ANCHOR.hand.x - 282 / 900) < 1e-9);
});

test("上钩后竿线受力：静止不弯，收线向上抬竿且挣扎时更强", () => {
  const idle = rodStrain({ phase: "waiting", time: 1 });
  assert.deepEqual(idle, { angleDelta: 0, bend: 0, lineBow: 0, lineWave: 0 });

  const bite = rodStrain({ phase: "bite", time: 0 });
  const tug = rodStrain({ phase: "tug", holding: true, time: 0 });
  const struggle = rodStrain({ phase: "tug", holding: true, struggling: true, time: 0 });
  // 收线是向上拉：angleDelta 为负，竿角抬得更高；bend 只表示弓起幅度。
  assert.ok(bite.angleDelta < 0 && bite.bend > 0 && bite.lineBow > 0, "鱼咬钩时竿被抬起、线绷紧");
  assert.ok(tug.angleDelta <= bite.angleDelta, "收线抬竿幅度不小于咬钩瞬间");
  assert.ok(struggle.bend > tug.bend && Math.abs(struggle.lineWave) >= Math.abs(tug.lineWave), "挣扎时竿颤、线抖更明显");
  // 同一状态下时间推进会改变抖动量，保证画面不是僵住的。
  const later = rodStrain({ phase: "tug", holding: true, struggling: true, time: 0.2 });
  assert.notEqual(later.lineWave, struggle.lineWave);
});

test("传说生物按形态分类：龙行波、人鱼柔和摆尾、正面/头足类整体绘制", () => {
  for (const id of ["leviathan", "dragonwhale", "tidewraith"]) {
    assert.equal(isDragon(`cre_${id}`), true);
    assert.equal(swimSpec(`cre_${id}`).art, `swim_${id}`);
    assert.equal(swimSpec(`cre_${id}`).style, "dragon");
    assert.equal(canJump({ colorKey: `cre_${id}` }), true);
  }
  // 有鱼尾的传说精灵要摆尾，不能再像贴图纸片一样整体平移。
  for (const id of ["mermaid", "coralfairy"]) {
    assert.equal(isSoftWagLegend(`cre_${id}`), true);
    assert.equal(swimSpec(`cre_${id}`).style, "soft");
    const orient = reelFishOrientation(true, `cre_${id}`);
    assert.equal(orient.wag, true, `${id} 会柔和摆尾`);
    assert.equal(orient.flip, false, `${id} 保持贴图头朝右`);
    assert.equal(canJump({ colorKey: `cre_${id}` }), true, `${id} 有鱼尾可以跃出水面`);
  }
  assert.equal(isNoWagLegend("cre_coralqueen"), true);
  assert.equal(swimSpec("cre_coralqueen").style, "queen", "女皇用网格让头发与裙摆流动");
  for (const id of ["kraken", "abyssdemon"]) {
    assert.equal(isNoWagLegend(`cre_${id}`), true);
    assert.equal(swimSpec(`cre_${id}`).style, "tentacle", "头足神话腕足随水流飘动，不再静止");
    const orient = reelFishOrientation(true, `cre_${id}`);
    assert.equal(orient.wag, false, `${id} 不切片摆尾`);
    assert.equal(orient.flip, false, `${id} 保持贴图头朝右`);
    assert.equal(canJump({ colorKey: `cre_${id}` }), false, `${id} 不参加鱼跃`);
  }
  const queenGrab = grabAnchor("cre_coralqueen");
  assert.ok(queenGrab.gap <= 0.06, "女皇的手就在钩边，不生成跨越屏幕的长手臂");
});

test("传说/神话嘴锚点按贴图实测，人鱼不会和钩尖离得很远", () => {
  assert.deepEqual(mouthAnchor("cre_mermaid"), { x: 0.70, y: 0.33 });
  // 水平重画后嘴锚点跟到真正的吻部，不再落在盘绕贴图的身体中段。
  assert.deepEqual(mouthAnchor("cre_tidewraith"), { x: 0.92, y: 0.43 });
  assert.deepEqual(mouthAnchor("cre_leviathan"), { x: 0.94, y: 0.34 });
  assert.deepEqual(mouthAnchor("cre_humpback"), { x: 0.07, y: 0.42 });
  assert.deepEqual(mouthAnchor("cre_orca"), { x: 0.94, y: 0.52 });
  // 普通侧身鱼仍用通用嘴位。
  assert.deepEqual(mouthAnchor("fish_clownfish", false), { x: 0.08, y: 0.42 });
});

test("水族馆按海域分成六个展缸，物种各归其位且同物种只出现一次", () => {
  const list = [
    { id: "a", sea: "shallow", tier: "small", displayWidth: 140 },
    { id: "a", sea: "shallow", tier: "small", displayWidth: 140 },
    { id: "b", sea: "coral", tier: "rare", displayWidth: 180 },
    { id: "c", sea: "glow", tier: "myth", displayWidth: 300 },
  ];
  const scenes = aquariumScenes(list);
  assert.equal(scenes.length, 6);
  assert.deepEqual(scenes.map((s) => s.id), AQUARIUM_SCENES.map((s) => s.id));
  assert.deepEqual(scenes[0].items.map((f) => f.id), ["a"]);
  assert.deepEqual(scenes[1].items.map((f) => f.id), ["b"]);
  assert.deepEqual(scenes[5].items.map((f) => f.id), ["c"]);
  assert.equal(scenes[2].total, 0, "没有住客的展缸也会保留");
});

test("龙虾寄居蟹等底栖生物在缸底爬行，不浮在水层中间", () => {
  for (const key of ["cre_lobster", "cre_hermitcrab", "cre_kingcrab", "cre_starfish", "cre_urchin"]) {
    assert.equal(isBottomDweller(key), true, `${key} 是底栖生物`);
  }
  assert.equal(isBottomDweller("fish_blue"), false);
  const box = { x: 10, y: 80, w: 370, h: 560 };
  const swimmers = aquariumSwimmers([
    { id: "crab", colorKey: "cre_hermitcrab", tier: "small", displayWidth: 140 },
    { id: "fish", colorKey: "fish_blue", tier: "small", displayWidth: 140 },
  ], box, 7);
  assert.equal(swimmers[0].bottom, true);
  assert.equal(swimmers[1].bottom, false);
  assert.ok(swimmers[0].y > box.y + box.h * 0.8, "底栖轨迹贴近缸底");
  const later = aquariumSwimmers([
    { id: "crab", colorKey: "cre_hermitcrab", tier: "small", displayWidth: 140 },
  ], box, 12);
  assert.notEqual(later[0].x, swimmers[0].x, "底栖生物沿泥面往返爬行");
  assert.ok(later[0].x >= box.x && later[0].x <= box.x + box.w, "不会爬出玻璃缸");
});

test("水族馆里传说/神话明显大于普通鱼", () => {
  const list = [
    { id: "small", tier: "small", kind: "fish", displayWidth: 140 },
    { id: "legend", tier: "legend", kind: "creature", displayWidth: 300 },
    { id: "myth", tier: "myth", kind: "creature", displayWidth: 420 },
  ];
  const swimmers = aquariumSwimmers(list, { x: 10, y: 80, w: 370, h: 560 }, 5);
  assert.ok(swimmers[1].width > swimmers[0].width * 1.8, "传说至少接近普通鱼两倍");
  assert.ok(swimmers[2].width > swimmers[1].width, "神话比传说更大");
  assert.ok(swimmers[2].width > 100, "神话能撑起水族馆画面");
});

test("有明确头朝向的生物巡游方向必须跟随头部", () => {
  // 鲸/豚/鲨/鳐/神龙等侧视或俯视生物：贴图哪边是头就往哪边游，不能随机反向。
  for (const key of ["cre_humpback", "cre_whaleshark", "cre_dolphin", "cre_ray",
    "cre_deepray", "cre_dragongreen", "cre_leviathan", "cre_tidewraith", "cre_seahorse"]) {
    assert.equal(isDirectionalSwimmer(key), true, `${key} 行进方向跟随头部`);
  }
  // 正面轴对称/无前后之分的生物不强制方向，仍可随机巡游。
  for (const key of ["cre_starfish", "cre_scallop", "cre_jellyfish", "cre_crownjelly"]) {
    assert.equal(isDirectionalSwimmer(key), false, `${key} 无明确前后`);
  }
});

test("断线场景按视角区分：水面炸水花、水下冒气泡，物理方向相反", () => {
  const tip = { x: 120, y: 140 };
  const hook = { x: 260, y: 460 };
  const surfaceY = 400;

  const above = snapScene("above", tip, hook, surfaceY);
  assert.equal(above.view, "above");
  // 水面：线从竿稍连到水面浮漂，断口也在水面高度附近。
  assert.deepEqual(above.anchorA, tip);
  assert.equal(above.anchorB.x, hook.x);
  assert.equal(above.anchorB.y, surfaceY, "水面断在浮漂所在的水面高度");
  assert.equal(above.particle, "splash");
  assert.equal(above.gravity, 1, "水面水花受重力下落");
  assert.equal(above.showBrokenRod, true, "水面能看到竿身折断");

  const under = snapScene("under", tip, hook, surfaceY);
  assert.equal(under.view, "under");
  // 水下：竿在画面外，线从画面顶端入水连到钩，断口在钩的深度。
  assert.deepEqual(under.anchorA, tip);
  assert.equal(under.anchorB.x, hook.x);
  assert.equal(under.anchorB.y, hook.y, "水下断在钩所在的深度，不是水面");
  assert.equal(under.particle, "bubble");
  assert.equal(under.gravity, -1, "水下气泡上浮，方向与水花相反");
  assert.equal(under.showBrokenRod, false, "水下看不到竿身，不画断竿裂口");

  // 两种视角都把断口放在同一条线的中段，回弹方向一致。
  assert.equal(above.breakRatio, under.breakRatio);
  assert.ok(above.breakRatio > 0.3 && above.breakRatio < 0.8);
});

test("断线场景在没有钩时也有合理兜底锚点，不会出现 NaN", () => {
  const tip = { x: 200, y: 150 };
  for (const view of ["above", "under"]) {
    const scene = snapScene(view, tip, null, 400);
    for (const key of ["anchorA", "anchorB"]) {
      assert.ok(Number.isFinite(scene[key].x), `${view} ${key}.x 有限`);
      assert.ok(Number.isFinite(scene[key].y), `${view} ${key}.y 有限`);
    }
  }
  // 缺省视角按水面处理。
  assert.equal(snapScene(undefined, tip, null, 400).view, "above");
});

test("远距离咬钩候选也会先游到位再咬钩，不会半路咬空钩", () => {
  for (const dist of [40, 120, 300, 600, 900]) {
    for (const biteAt of [1.2, 2.0, 2.6]) {
      const t = approachTiming(biteAt, dist);
      // 接近从 start=biteAt-approachDur 开始；咬钩时进度 t 必须达到 1（鱼嘴到位）。
      const start = Math.max(0, t.biteAt - t.approachDur);
      const progressAtBite = Math.min(1, (t.biteAt - start) / t.approachDur);
      assert.ok(progressAtBite >= 0.999,
        `dist=${dist} biteAt=${biteAt}: 咬钩时接近进度应=1，实际=${progressAtBite.toFixed(3)}`);
      // 等待超时必须晚于咬钩，否则还没游到位就超时走了。
      assert.ok(t.waitLimit > t.biteAt, `dist=${dist}: 等待上限应晚于咬钩`);
      assert.ok(t.approachDur > 0 && Number.isFinite(t.approachDur));
    }
  }
  // 近距离时可保持原节奏，不被无故拖长。
  const near = approachTiming(2.6, 60);
  assert.equal(near.biteAt, 2.6, "近鱼不延长等待");
});
