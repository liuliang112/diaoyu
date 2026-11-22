/**
 * 钓鱼关卡。
 * 点海面抛钩，鱼碰到钩进入拉扯；拉扯时刻度要停在绿色区域。
 * 钓获、失败、每 5 关宝箱都在这里弹出。广告只在玩家点按钮后播放。
 */

import {
    Camera,
    Color,
    EventTouch,
    Graphics,
    Label,
    Node,
    Sprite,
    Tween,
    UIOpacity,
    UITransform,
    Vec3,
    tween,
} from 'cc';
import {
    BUFF_SECONDS,
    FISH,
    FishDef,
    SEA_INFO,
    SeaId,
    chestReward,
    coinReward,
    fishCountFor,
    isChestLevel,
    pickIndex,
    rand,
    seaOf,
    speedScale,
    weightsFor,
} from '../config/GameConfig';
import { showInterstitial, showRewarded } from '../core/AdService';
import { AudioService } from '../core/AudioService';
import { BubbleField, WaterLine, flashWhite, placeCover, playRipple, shakeNode } from '../core/Effects';
import { vibrate } from '../core/Platform';
import { save } from '../core/SaveService';
import { tex } from '../core/TextureBook';
import {
    artButton,
    createNode,
    formatNum,
    frameSize,
    makeLabel,
    openPopup,
    outlineLabel,
    pressable,
    readSize,
    safeInsets,
    showToast,
    spriteNode,
    stretch,
    textButton,
    screenToLocal,
} from '../core/UiKit';
import { StruggleController } from '../gameplay/StruggleController';

type Phase = 'idle' | 'casting' | 'waiting' | 'reeling' | 'bite' | 'struggle' | 'result';

interface Swimmer {
    def: FishDef;
    node: Node;
    dir: number;
    speed: number;
    baseY: number;
    phase: number;
    freq: number;
    amp: number;
    radius: number;
}

const SEA_BLUE = new Color(232, 246, 255, 230);
const INK = new Color(255, 255, 255, 255);

export class GameScene {
    private root: Node | null = null;
    private world: Node | null = null;
    private bgBack: Node | null = null;
    private bgFront: Node | null = null;
    private frontOpacity: UIOpacity | null = null;
    private bubbles: BubbleField | null = null;
    private water: WaterLine | null = null;
    private line: Graphics | null = null;
    private fishLayer: Node | null = null;
    private ripple: Node | null = null;
    private hook: Node | null = null;
    private flashOpacity: UIOpacity | null = null;
    private hud: Node | null = null;
    private hint: Node | null = null;
    private struggleRoot: Node | null = null;
    private meter: Graphics | null = null;
    private portrait: Node | null = null;
    private gauge: Node | null = null;
    private levelLabel: Label | null = null;
    private coinLabel: Label | null = null;
    private hookTime: Label | null = null;
    private slowTime: Label | null = null;
    private struggleTitle: Label | null = null;
    private struggleState: Label | null = null;
    private backBtn: Node | null = null;

    private school: Swimmer[] = [];
    private struggle = new StruggleController();
    private phase: Phase = 'idle';
    private sea: SeaId = 'shallow';
    private level = 1;
    private w = 750;
    private h = 1334;
    private insetTop = 12;
    private insetBottom = 16;
    private time = 0;
    private alive = true;
    private castedOnce = false;

    private hookBuff = 0;
    private slowBuff = 0;
    private hooked: FishDef | null = null;
    private heldSnapshot = 0;
    private revived = false;
    private granted = false;
    private adLock = false;
    private watchedAd = false;
    private popup: Node | null = null;
    private later: (() => void) | null = null;
    /** 宝箱打开后停一下，让玩家看见开箱，再进入下一关 */
    private chestPause = 0;

    private castFrom = new Vec3();
    private castTo = new Vec3();
    private castT = 0;
    private castDur = 0.3;
    private waitT = 0;
    private biteLeft = 0;
    private gaugeW = 160;
    private gaugeH = 360;

    constructor(
        private cam: Camera,
        private audio: AudioService,
        private onHome: () => void,
    ) {}

    mount(parent: Node): void {
        this.alive = true;
        this.root = createNode('Game', parent);
        stretch(this.root);
        this.world = createNode('world', this.root);
        this.bgBack = createNode('bgBack', this.world);
        this.bgFront = createNode('bgFront', this.world);
        this.frontOpacity = this.bgFront.addComponent(UIOpacity);
        this.bubbles = new BubbleField(this.world, 750, 1334, 16);
        this.water = new WaterLine(this.world);
        const lineNode = createNode('line', this.world);
        this.line = lineNode.addComponent(Graphics);
        this.fishLayer = createNode('fish', this.world);
        this.ripple = createNode('ripple', this.world);
        this.ripple.active = false;
        this.hook = spriteNode(this.world, 'hook', tex('hook'), 64, 88);
        this.hook.active = false;
        const flash = createNode('flash', this.world);
        const flashG = flash.addComponent(Graphics);
        flashG.fillColor = new Color(255, 255, 255, 255);
        flashG.rect(-375, -667, 750, 1334);
        flashG.fill();
        this.flashOpacity = flash.addComponent(UIOpacity);
        this.flashOpacity.opacity = 0;

        this.buildHud();
        this.buildStruggle();
        this.root.on(Node.EventType.TOUCH_END, this.onTouch, this);
        this.relayout();
        this.beginLevel(false);
        if (save.data.pendingChest > 0) this.openChest();
    }

    unmount(): void {
        this.alive = false;
        this.later = null;
        if (this.root && this.root.isValid) {
            this.root.off(Node.EventType.TOUCH_END, this.onTouch, this);
            this.root.destroy();
        }
        this.root = null;
        this.school.length = 0;
    }

    update(dt: number): void {
        if (!this.alive) return;
        this.time += dt;
        if (this.bubbles) this.bubbles.update(dt);
        if (this.water) this.water.update(dt);
        this.tickBuff(dt, this.hookBuff, (v) => { this.hookBuff = v; }, '强力鱼钩结束了', this.hookTime);
        this.tickBuff(dt, this.slowBuff, (v) => { this.slowBuff = v; }, '减速光环结束了', this.slowTime);
        if (this.phase === 'idle' || this.phase === 'casting' || this.phase === 'waiting' || this.phase === 'reeling') {
            this.updateFish(dt);
        }
        if (this.phase === 'casting') this.updateCast(dt);
        else if (this.phase === 'waiting') this.updateWait(dt);
        else if (this.phase === 'reeling') this.updateReel(dt);
        else if (this.phase === 'bite') this.updateBite(dt);
        else if (this.phase === 'struggle') this.updateStruggle(dt);
        this.drawLine();
        if (this.chestPause > 0) {
            this.chestPause -= dt;
            if (this.chestPause <= 0) this.finishChest(true);
        }
        if (this.later) {
            const fn = this.later;
            this.later = null;
            fn();
        }
    }

    relayout(): void {
        if (!this.root || !this.world) return;
        const size = readSize(this.root);
        this.w = size.width;
        this.h = size.height;
        const inset = safeInsets();
        this.insetTop = inset.top;
        this.insetBottom = inset.bottom;
        this.root.getComponent(UITransform)!.setContentSize(this.w, this.h);
        this.world.getComponent(UITransform)!.setContentSize(this.w, this.h);
        if (this.bubbles) this.bubbles.resize(this.w, this.h);
        if (this.water) this.water.resize(this.w, this.h / 2 - this.insetTop - 150);
        this.resizeFlash();
        this.layoutHud();
        this.layoutStruggle();
        if (this.bgFront) {
            const key = SEA_INFO[this.sea].bg;
            if (this.phase) this.fitBg(this.bgFront, tex(key));
        }
        if (this.bgBack && this.bgFront) {
            const front = this.bgFront.getComponent(Sprite);
            const frame = front?.spriteFrame;
            if (frame) this.fitBg(this.bgBack, frame);
        }
    }

    private buildHud(): void {
        const hud = createNode('hud', this.root!);
        this.hud = hud;
        this.backBtn = textButton(hud, '返回', 132, 50, () => {
            if (this.phase === 'struggle' || this.phase === 'bite' || this.phase === 'result') return;
            this.onHome();
        });
        this.backBtn.name = 'back';

        const level = makeLabel(hud, '第 1 关', 26, INK, 280, 44);
        outlineLabel(level, new Color(16, 72, 120), 2);
        this.levelLabel = level;

        const coinPill = createNode('coin', hud);
        coinPill.getComponent(UITransform)!.setContentSize(196, 50);
        const g = coinPill.addComponent(Graphics);
        g.fillColor = new Color(6, 48, 88, 160);
        g.roundRect(-98, -25, 196, 50, 25);
        g.fill();
        spriteNode(coinPill, 'icon', tex('coin'), 34, 34).setPosition(-62, 0);
        this.coinLabel = makeLabel(coinPill, '0', 22, new Color(255, 232, 160), 110, 40);
        this.coinLabel.node.setPosition(22, 0);
        coinPill.name = 'coinPill';

        this.hookTime = this.makeBuff(hud, 'buffHook', 'buff_hook', '强力鱼钩', () => this.onBuff('hook'));
        this.slowTime = this.makeBuff(hud, 'buffSlow', 'buff_slow', '减速光环', () => this.onBuff('slow'));

        const hint = makeLabel(hud, '点击海面，抛出鱼钩', 26, INK, 520, 44);
        outlineLabel(hint, new Color(18, 70, 110), 2);
        this.hint = hint.node;
    }

    private makeBuff(parent: Node, name: string, key: string, title: string, onClick: () => void): Label {
        const holder = createNode(name, parent);
        holder.getComponent(UITransform)!.setContentSize(96, 140);
        const icon = spriteNode(holder, 'icon', tex(key), 78, 78);
        icon.setPosition(0, 28);
        const nameLabel = makeLabel(holder, title, 16, INK, 96, 24);
        outlineLabel(nameLabel, new Color(12, 50, 90), 2);
        nameLabel.node.setPosition(0, -22);
        const time = makeLabel(holder, '看广告', 16, new Color(255, 220, 130), 96, 22);
        time.node.setPosition(0, -44);
        pressable(holder, onClick);
        return time;
    }

    private buildStruggle(): void {
        const root = createNode('struggle', this.root!);
        root.active = false;
        this.struggleRoot = root;
        const title = makeLabel(root, '连点，让黄点停在绿区', 26, INK, 560, 44);
        outlineLabel(title, new Color(12, 48, 90), 2);
        this.struggleTitle = title;
        const state = makeLabel(root, '稳住还需 2.0 秒', 24, new Color(190, 255, 210), 420, 40);
        outlineLabel(state, new Color(12, 48, 90), 2);
        this.struggleState = state;
        this.portrait = spriteNode(root, 'portrait', tex('fish_blue'), 180, 120);
        const gaugeFrame = tex('gauge_charge');
        const raw = frameSize(gaugeFrame);
        this.gaugeH = 420;
        this.gaugeW = this.gaugeH * (raw.width / raw.height);
        this.gauge = spriteNode(root, 'gauge', gaugeFrame, this.gaugeW, this.gaugeH);
        const meterNode = createNode('meter', this.gauge);
        this.meter = meterNode.addComponent(Graphics);
    }

    private layoutHud(): void {
        if (!this.hud || !this.backBtn || !this.levelLabel || !this.coinLabel || !this.hint) return;
        const y = this.h / 2 - this.insetTop - 36;
        this.backBtn.setPosition(-this.w / 2 + 84, y);
        this.levelLabel.node.setPosition(0, y);
        const pill = this.hud.getChildByName('coinPill');
        if (pill) pill.setPosition(this.w / 2 - 116, y);
        const hook = this.hud.getChildByName('buffHook');
        const slow = this.hud.getChildByName('buffSlow');
        if (hook) hook.setPosition(-this.w / 2 + 62, y - 130);
        if (slow) slow.setPosition(-this.w / 2 + 62, y - 280);
        this.hint.setPosition(0, -this.h / 2 + this.insetBottom + 36);
    }

    private layoutStruggle(): void {
        if (!this.struggleRoot || !this.struggleTitle || !this.struggleState || !this.portrait || !this.gauge) return;
        this.struggleRoot.getComponent(UITransform)!.setContentSize(this.w, this.h);
        this.struggleTitle.node.setPosition(0, 230);
        this.struggleState.node.setPosition(0, 186);
        this.portrait.setPosition(-this.w * 0.16, 10);
        this.gauge.setPosition(this.w * 0.2, -10);
    }

    private resizeFlash(): void {
        const flash = this.world?.getChildByName('flash');
        const g = flash?.getComponent(Graphics);
        if (!flash || !g) return;
        flash.getComponent(UITransform)!.setContentSize(this.w, this.h);
        g.clear();
        g.fillColor = new Color(255, 255, 255, 255);
        g.rect(-this.w / 2, -this.h / 2, this.w, this.h);
        g.fill();
    }

    private beginLevel(animate: boolean): void {
        this.level = save.data.level;
        const nextSea = seaOf(this.level);
        const changed = nextSea !== this.sea && this.bgFront?.getComponent(Sprite)?.spriteFrame;
        this.sea = nextSea;
        this.phase = 'idle';
        this.hooked = null;
        this.revived = false;
        this.granted = false;
        this.adLock = false;
        this.watchedAd = false;
        this.hideHook();
        if (this.struggleRoot) this.struggleRoot.active = false;
        if (this.hud) this.hud.active = true;
        if (this.hint) this.hint.active = !this.castedOnce;
        const frame = tex(SEA_INFO[this.sea].bg);
        if (animate && changed) this.crossfade(frame);
        else this.setBothBg(frame);
        this.spawnSchool();
        this.renderHud();
    }

    private setBothBg(frame: SpriteFrameLike): void {
        if (this.bgBack) this.fitBg(this.bgBack, frame);
        if (this.bgFront) this.fitBg(this.bgFront, frame);
        if (this.frontOpacity) this.frontOpacity.opacity = 255;
    }

    private crossfade(frame: SpriteFrameLike): void {
        if (!this.bgFront || !this.bgBack || !this.frontOpacity) return;
        const current = this.bgFront.getComponent(Sprite)?.spriteFrame;
        if (current) this.fitBg(this.bgBack, current);
        Tween.stopAllByTarget(this.frontOpacity);
        this.fitBg(this.bgFront, frame);
        this.frontOpacity.opacity = 0;
        tween(this.frontOpacity).to(0.55, { opacity: 255 }).start();
    }

    private fitBg(node: Node, frame: SpriteFrameLike): void {
        placeCover(node, frame, this.w, this.h);
    }

    private spawnSchool(): void {
        this.clearFish();
        if (!this.fishLayer) return;
        const count = fishCountFor(this.level);
        const weights = weightsFor(this.level, this.sea);
        const scale = speedScale(this.level);
        const top = this.h / 2 - this.insetTop - 230;
        const bottom = -this.h / 2 + 110;
        for (let i = 0; i < count; i++) {
            const def = FISH[pickIndex(weights)];
            const frame = tex(def.colorKey);
            const raw = frameSize(frame);
            const width = def.displayWidth;
            const height = width * (raw.height / raw.width);
            const node = spriteNode(this.fishLayer, def.id, frame, width, height);
            const swimmer: Swimmer = {
                def,
                node,
                dir: Math.random() < 0.5 ? 1 : -1,
                speed: def.speed * scale * rand(0.86, 1.14),
                baseY: bottom + Math.random() * Math.max(40, top - bottom),
                phase: Math.random() * Math.PI * 2,
                freq: rand(1.4, 2.3),
                amp: rand(8, 16),
                radius: width * 0.28,
            };
            node.setPosition((Math.random() - 0.5) * this.w * 0.78, swimmer.baseY);
            this.applyFacing(swimmer);
            this.school.push(swimmer);
        }
    }

    private clearFish(): void {
        for (let i = 0; i < this.school.length; i++) {
            const node = this.school[i].node;
            if (node.isValid) node.destroy();
        }
        this.school.length = 0;
    }

    private applyFacing(fish: Swimmer): void {
        const face = fish.def.faceRight ? 1 : -1;
        fish.node.setScale(face * fish.dir, 1, 1);
    }

    private updateFish(dt: number): void {
        const slow = this.slowBuff > 0 ? 0.55 : 1;
        const limit = this.w / 2 + 170;
        for (let i = 0; i < this.school.length; i++) {
            const fish = this.school[i];
            const pos = fish.node.position;
            let x = pos.x + fish.dir * fish.speed * slow * dt;
            if (fish.dir > 0 && x > limit) x = -this.w / 2 - 130;
            if (fish.dir < 0 && x < -limit) x = this.w / 2 + 130;
            const y = fish.baseY + Math.sin(this.time * fish.freq + fish.phase) * fish.amp;
            fish.node.setPosition(x, y);
        }
        for (let i = 0; i < this.school.length; i++) {
            for (let j = i + 1; j < this.school.length; j++) {
                if (this.school[j].node.position.y > this.school[i].node.position.y) {
                    const tmp = this.school[i];
                    this.school[i] = this.school[j];
                    this.school[j] = tmp;
                }
            }
        }
        for (let i = 0; i < this.school.length; i++) this.school[i].node.setSiblingIndex(i);
    }

    private onTouch(event: EventTouch): void {
        if (!this.alive || !this.world || !this.root) return;
        if (this.popup && this.popup.isValid) return;
        if (this.phase === 'struggle') {
            this.struggle.tap();
            return;
        }
        if (this.phase !== 'idle') return;
        const local = screenToLocal(this.cam, this.world, event);
        if (local.y > this.h / 2 - this.insetTop - 120) return;
        this.castTo(local.x, local.y);
    }

    private castTo(x: number, y: number): void {
        const top = this.h / 2 - this.insetTop - 150;
        const bottom = -this.h / 2 + this.insetBottom + 70;
        const cx = Math.max(-this.w / 2 + 36, Math.min(this.w / 2 - 36, x));
        const cy = Math.max(bottom, Math.min(top, y));
        this.castFrom.set(0, top, 0);
        this.castTo.set(cx, cy, 0);
        this.castT = 0;
        const dist = Math.hypot(cx - 0, cy - top);
        this.castDur = Math.max(0.16, Math.min(0.5, dist / 1500));
        if (this.hook) {
            this.hook.active = true;
            this.hook.setPosition(this.castFrom);
        }
        this.phase = 'casting';
        this.castedOnce = true;
        if (this.hint) this.hint.active = false;
    }

    private updateCast(dt: number): void {
        this.castT += dt;
        const k = Math.min(1, this.castT / this.castDur);
        const e = 1 - (1 - k) * (1 - k);
        const x = this.castFrom.x + (this.castTo.x - this.castFrom.x) * e;
        const y = this.castFrom.y + (this.castTo.y - this.castFrom.y) * e;
        this.hook?.setPosition(x, y, 0);
        if (this.tryBite()) return;
        if (k >= 1) {
            this.phase = 'waiting';
            this.waitT = 0;
            if (this.ripple) playRipple(this.ripple, x, y);
        }
    }

    private updateWait(dt: number): void {
        this.waitT += dt;
        if (this.hook) {
            const sway = Math.sin(this.time * 6) * 6;
            this.hook.angle = sway;
        }
        if (this.tryBite()) return;
        const limit = this.hookBuff > 0 ? 1.5 : 1.12;
        if (this.waitT >= limit) this.phase = 'reeling';
    }

    private updateReel(dt: number): void {
        if (!this.hook) { this.phase = 'idle'; return; }
        const pos = this.hook.position;
        const tipY = this.h / 2 - this.insetTop - 150;
        const dx = 0 - pos.x;
        const dy = tipY - pos.y;
        const dist = Math.hypot(dx, dy);
        const step = 900 * dt;
        if (dist <= step + 8) {
            this.hideHook();
            this.phase = 'idle';
            return;
        }
        this.hook.setPosition(pos.x + dx / dist * step, pos.y + dy / dist * step, 0);
    }

    private updateBite(dt: number): void {
        this.biteLeft -= dt;
        if (this.biteLeft <= 0) this.enterStruggle(0);
    }

    private tryBite(): boolean {
        const caught = this.pickFishAtHook();
        if (!caught || !this.hook) return false;
        this.hooked = caught.def;
        const idx = this.school.indexOf(caught);
        if (idx >= 0) this.school.splice(idx, 1);
        caught.node.destroy();
        this.phase = 'bite';
        this.biteLeft = 0.18;
        this.audio.playBite();
        vibrate('heavy');
        if (this.flashOpacity) flashWhite(this.flashOpacity);
        if (this.world) shakeNode(this.world);
        if (this.ripple) playRipple(this.ripple, this.hook.position.x, this.hook.position.y);
        return true;
    }

    private pickFishAtHook(): Swimmer | null {
        if (!this.hook) return null;
        const hp = this.hook.position;
        const bonus = this.hookBuff > 0 ? 34 : 0;
        let best: Swimmer | null = null;
        let bestD = 1e9;
        for (let i = 0; i < this.school.length; i++) {
            const fish = this.school[i];
            const dx = fish.node.position.x - hp.x;
            const dy = fish.node.position.y - hp.y;
            const reach = 44 + bonus + fish.radius * 0.32;
            const dist = Math.sqrt(dx * dx + dy * dy);
            if (dist < reach && dist < bestD) {
                best = fish;
                bestD = dist;
            }
        }
        return best;
    }

    private enterStruggle(keepHeld: number): void {
        if (!this.hooked) return;
        this.phase = 'struggle';
        this.hideHook();
        if (this.hud) this.hud.active = false;
        if (this.struggleRoot) this.struggleRoot.active = true;
        this.struggle.start(this.hooked.struggle, this.level, keepHeld);
        this.refreshPortrait();
        this.drawMeter();
    }

    private refreshPortrait(): void {
        if (!this.portrait || !this.hooked) return;
        const frame = tex(this.hooked.colorKey);
        const raw = frameSize(frame);
        const width = 210;
        const height = width * (raw.height / raw.width);
        const sprite = this.portrait.getComponent(Sprite);
        if (sprite) sprite.spriteFrame = frame;
        this.portrait.getComponent(UITransform)!.setContentSize(width, height);
        if (this.struggleTitle) this.struggleTitle.string = `${this.hooked.name} 咬钩了`;
    }

    private updateStruggle(dt: number): void {
        if (this.portrait) {
            const bob = Math.sin(this.time * 9) * 7;
            this.portrait.setPosition(-this.w * 0.16, 10 + bob);
        }
        const state = this.struggle.update(dt);
        this.heldSnapshot = this.struggle.held;
        this.drawMeter();
        if (this.struggleState) {
            if (this.struggle.inSafe) {
                this.struggleState.string = `稳住还需 ${this.struggle.remain.toFixed(1)} 秒`;
                this.struggleState.color = new Color(190, 255, 210);
            } else {
                this.struggleState.string = '快回到绿区';
                this.struggleState.color = new Color(255, 150, 140);
            }
        }
        if (state === 'win') this.openCatch();
        else if (state === 'lose') this.openFail();
    }

    private drawMeter(): void {
        const g = this.meter;
        if (!g) return;
        g.clear();
        const trackX = -this.gaugeW * 0.2;
        const trackW = Math.max(18, this.gaugeW * 0.16);
        const trackH = this.gaugeH * 0.66;
        const bottom = -this.gaugeH * 0.34;
        const y0 = bottom + trackH * this.struggle.safeMin;
        const y1 = bottom + trackH * this.struggle.safeMax;
        g.fillColor = new Color(90, 220, 150, 110);
        g.roundRect(trackX - trackW / 2, y0, trackW, Math.max(8, y1 - y0), 6);
        g.fill();
        const knobY = bottom + trackH * this.struggle.value;
        g.fillColor = this.struggle.inSafe ? new Color(255, 228, 120, 255) : new Color(255, 90, 90, 255);
        g.circle(trackX, knobY, trackW * 0.62);
        g.fill();
    }

    private drawLine(): void {
        if (!this.line || !this.hook) return;
        this.line.clear();
        if (!this.hook.active) return;
        if (this.phase !== 'casting' && this.phase !== 'waiting' && this.phase !== 'reeling') return;
        const tipY = this.h / 2 - this.insetTop - 148;
        const pos = this.hook.position;
        const hookH = this.hook.getComponent(UITransform)!.contentSize.height;
        this.line.lineWidth = 3;
        this.line.strokeColor = SEA_BLUE;
        this.line.moveTo(0, tipY);
        this.line.lineTo(pos.x, pos.y + hookH * 0.42);
        this.line.stroke();
    }

    private hideHook(): void {
        if (this.hook) {
            this.hook.active = false;
            this.hook.angle = 0;
        }
        this.line?.clear();
    }

    private renderHud(): void {
        const info = SEA_INFO[this.sea];
        if (this.levelLabel) this.levelLabel.string = `第 ${this.level} 关  ${info.name}`;
        if (this.coinLabel) this.coinLabel.string = formatNum(save.data.coins);
    }

    private tickBuff(dt: number, value: number, set: (v: number) => void, done: string, label: Label | null): void {
        if (value > 0) {
            value -= dt;
            if (value <= 0) {
                value = 0;
                if (this.root) showToast(this.root, done);
            }
            set(value);
        }
        if (label) label.string = value > 0 ? `${Math.ceil(value)}s` : '看广告';
    }

    private onBuff(kind: 'hook' | 'slow'): void {
        if (this.phase === 'result' || this.phase === 'struggle' || this.adLock) return;
        if (kind === 'hook' && this.hookBuff > 0) {
            if (this.root) showToast(this.root, '强力鱼钩持续中');
            return;
        }
        if (kind === 'slow' && this.slowBuff > 0) {
            if (this.root) showToast(this.root, '减速光环持续中');
            return;
        }
        this.adLock = true;
        showRewarded().then((res) => {
            this.adLock = false;
            if (!this.alive || !this.root) return;
            if (!res.ok) {
                if (res.message) showToast(this.root, res.message);
                return;
            }
            if (res.message) showToast(this.root, res.message);
            if (kind === 'hook') this.hookBuff = BUFF_SECONDS;
            else this.slowBuff = BUFF_SECONDS;
            this.watchedAd = true;
        });
    }

    private openCatch(): void {
        if (!this.root || !this.hooked) return;
        this.phase = 'result';
        if (this.struggleRoot) this.struggleRoot.active = false;
        const fish = this.hooked;
        const coins = coinReward(fish, this.level);
        const isNew = save.countOf(fish.id) === 0;
        const popup = openPopup(this.root, tex('panel_popup'));
        this.popup = popup.root;
        const panel = popup.panel;
        let y = popup.ph * 0.28;
        const title = makeLabel(panel, '钓上来了', 40, new Color(255, 248, 230), popup.pw * 0.7, 56);
        outlineLabel(title, new Color(20, 80, 140), 2);
        title.node.setPosition(0, y);
        y -= 48;
        if (isNew) {
            const fresh = makeLabel(panel, '新图鉴', 22, new Color(255, 220, 120), 200, 32);
            fresh.node.setPosition(0, y);
            y -= 28;
        }
        const frame = tex(fish.colorKey);
        const raw = frameSize(frame);
        const fishW = 200;
        const fishH = fishW * (raw.height / raw.width);
        const fishNode = spriteNode(panel, 'fish', frame, fishW, fishH);
        fishNode.setPosition(0, y - fishH / 2);
        fishNode.setScale(0.4, 0.4, 1);
        tween(fishNode).to(0.35, { scale: new Vec3(1, 1, 1) }, { easing: 'backOut' }).start();
        y -= fishH + 12;
        const name = makeLabel(panel, fish.name, 32, new Color(255, 255, 255), popup.pw * 0.7, 42);
        name.node.setPosition(0, y);
        y -= 36;
        const rarity = makeLabel(panel, fish.tierName, 24, new Color(fish.color[0], fish.color[1], fish.color[2], 255), 240, 34);
        rarity.node.setPosition(0, y);
        y -= 36;
        const reward = makeLabel(panel, `获得 ${formatNum(coins)} 金币`, 28, new Color(255, 228, 140), popup.pw * 0.7, 40);
        reward.node.setPosition(0, y);
        y -= 34;
        const note = makeLabel(panel, '金币只做记录，不能消费或提现', 18, new Color(220, 236, 245), popup.pw * 0.72, 28);
        note.node.setPosition(0, y);
        y -= 46;
        const doubleBtn = artButton(panel, tex('btn_double'), Math.min(420, popup.pw * 0.72), () => this.onDouble(coins));
        const doubleH = doubleBtn.getComponent(UITransform)!.contentSize.height;
        doubleBtn.setPosition(0, y - doubleH / 2);
        y -= doubleH + 8;
        const claim = artButton(panel, tex('btn_claim'), Math.min(420, popup.pw * 0.72), () => this.onClaim(coins));
        const claimH = claim.getComponent(UITransform)!.contentSize.height;
        claim.setPosition(0, y - claimH / 2);
        this.audio.playSuccess();
        vibrate('medium');
    }

    private onClaim(coins: number): void {
        if (this.granted || this.adLock) return;
        this.grantCatch(coins);
        this.later = () => this.afterCatch();
    }

    private onDouble(coins: number): void {
        if (this.granted || this.adLock || !this.root) return;
        this.adLock = true;
        showRewarded().then((res) => {
            this.adLock = false;
            if (!this.alive || !this.root) return;
            if (!res.ok) {
                if (res.message) showToast(this.root, res.message);
                return;
            }
            if (res.message) showToast(this.root, res.message);
            this.watchedAd = true;
            this.grantCatch(coins * 2);
            this.later = () => this.afterCatch();
        });
    }

    private grantCatch(coins: number): void {
        if (this.granted || !this.hooked) return;
        this.granted = true;
        const cleared = save.data.level;
        save.addFish(this.hooked.id);
        save.addCoins(coins);
        save.setLevel(cleared + 1);
        if (isChestLevel(cleared)) save.setPendingChest(cleared);
    }

    private afterCatch(): void {
        this.closePopup();
        if (save.data.pendingChest > 0) {
            this.openChest();
            return;
        }
        if (!this.watchedAd) showInterstitial();
        this.beginLevel(true);
    }

    private openFail(): void {
        if (!this.root || !this.hooked) return;
        this.phase = 'result';
        if (this.struggleRoot) this.struggleRoot.active = false;
        this.audio.playEscape();
        vibrate('light');
        const fish = this.hooked;
        const popup = openPopup(this.root, tex('panel_popup'));
        this.popup = popup.root;
        const panel = popup.panel;
        let y = popup.ph * 0.24;
        const title = makeLabel(panel, '鱼逃走了', 40, new Color(255, 236, 230), popup.pw * 0.7, 56);
        title.node.setPosition(0, y);
        y -= 70;
        const frame = tex(fish.colorKey);
        const raw = frameSize(frame);
        const fishW = 180;
        const fishH = fishW * (raw.height / raw.width);
        const fishNode = spriteNode(panel, 'fish', frame, fishW, fishH);
        fishNode.setPosition(0, y - fishH / 2);
        tween(fishNode)
            .to(0.06, { angle: 8 })
            .to(0.08, { angle: -8 })
            .to(0.06, { angle: 0 })
            .start();
        y -= fishH + 16;
        const tip = makeLabel(panel, this.revived ? '这条鱼还是跑了' : '看完广告可以再拉一次', 24, new Color(230, 242, 250), popup.pw * 0.72, 40);
        tip.node.setPosition(0, y);
        y -= 56;
        if (!this.revived) {
            const ad = artButton(panel, tex('btn_ad'), Math.min(420, popup.pw * 0.72), () => this.onRevive());
            const adH = ad.getComponent(UITransform)!.contentSize.height;
            ad.setPosition(0, y - adH / 2);
            y -= adH + 16;
        }
        const giveUp = textButton(panel, '放弃本关', 220, 52, () => {
            this.later = () => this.onHome();
        });
        giveUp.setPosition(0, y - 26);
    }

    private onRevive(): void {
        if (this.adLock || this.revived || !this.hooked) return;
        this.adLock = true;
        showRewarded().then((res) => {
            this.adLock = false;
            if (!this.alive || !this.root) return;
            if (!res.ok) {
                if (res.message) showToast(this.root, res.message);
                return;
            }
            if (res.message) showToast(this.root, res.message);
            this.watchedAd = true;
            this.revived = true;
            const keep = this.heldSnapshot;
            this.later = () => {
                this.closePopup();
                this.enterStruggle(keep);
            };
        });
    }

    private openChest(): void {
        if (!this.root) return;
        this.phase = 'result';
        const cleared = save.data.pendingChest;
        const amount = chestReward(cleared);
        const popup = openPopup(this.root, tex('panel_popup'));
        this.popup = popup.root;
        const panel = popup.panel;
        let y = popup.ph * 0.26;
        const title = makeLabel(panel, `第 ${cleared} 关宝箱`, 36, new Color(255, 236, 170), popup.pw * 0.72, 52);
        title.node.setPosition(0, y);
        y -= 36;
        const chestFrame = tex('chest');
        const chestRaw = frameSize(chestFrame);
        const chestW = 210;
        const chestH = chestW * (chestRaw.height / chestRaw.width);
        const chest = spriteNode(panel, 'chest', chestFrame, chestW, chestH);
        chest.setPosition(0, y - chestH / 2);
        y -= chestH + 16;
        const tip = makeLabel(panel, `看完广告领取 ${formatNum(amount)} 金币`, 24, new Color(230, 244, 255), popup.pw * 0.74, 64);
        tip.node.setPosition(0, y);
        y -= 60;
        const ad = artButton(panel, tex('btn_ad'), Math.min(420, popup.pw * 0.72), () => this.onChest(chest, title, tip, amount));
        const adH = ad.getComponent(UITransform)!.contentSize.height;
        ad.setPosition(0, y - adH / 2);
        y -= adH + 16;
        const skip = textButton(panel, '稍后再说', 220, 52, () => {
            if (this.adLock || this.granted) return;
            this.later = () => this.finishChest(false);
        });
        skip.setPosition(0, y - 26);
    }

    private onChest(chest: Node, title: Label, tip: Label, amount: number): void {
        if (this.adLock || this.granted) return;
        this.adLock = true;
        showRewarded().then((res) => {
            this.adLock = false;
            if (!this.alive || !this.root) return;
            if (!res.ok) {
                if (res.message) showToast(this.root, res.message);
                return;
            }
            this.watchedAd = true;
            this.granted = true;
            save.addCoins(amount);
            save.clearPendingChest();
            const open = tex('chest_open');
            const openRaw = frameSize(open);
            const openW = 230;
            const sprite = chest.getComponent(Sprite);
            if (sprite) sprite.spriteFrame = open;
            chest.getComponent(UITransform)!.setContentSize(openW, openW * (openRaw.height / openRaw.width));
            title.string = '领取成功';
            tip.string = `+${formatNum(amount)} 金币`;
            this.audio.playSuccess();
            this.renderHud();
            if (res.message) showToast(this.root, res.message);
            this.chestPause = 0.9;
        });
    }

    private finishChest(claimed: boolean): void {
        if (!claimed) save.clearPendingChest();
        this.granted = false;
        this.closePopup();
        if (!this.watchedAd) showInterstitial();
        this.beginLevel(true);
    }

    private closePopup(): void {
        if (this.popup && this.popup.isValid) this.popup.destroy();
        this.popup = null;
    }
}

type SpriteFrameLike = import('cc').SpriteFrame;
