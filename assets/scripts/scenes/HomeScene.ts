/**
 * 首页：logo、金币、当前关卡、开始钓鱼、鱼类图鉴。
 * 背景用首页海面，气泡持续上浮。
 */

import { Color, Graphics, Node, UITransform } from 'cc';
import { save } from '../core/SaveService';
import { BubbleField, placeCover } from '../core/Effects';
import { tex } from '../core/TextureBook';
import {
    artButton,
    createNode,
    formatNum,
    frameSize,
    makeLabel,
    outlineLabel,
    pressable,
    readSize,
    safeInsets,
    spriteNode,
    stretch,
} from '../core/UiKit';

export class HomeScene {
    private root: Node | null = null;
    private bubbles: BubbleField | null = null;
    private bg: Node | null = null;
    private logo: Node | null = null;
    private coinPill: Node | null = null;
    private levelNode: Node | null = null;
    private startBtn: Node | null = null;
    private bookBtn: Node | null = null;

    constructor(private onStart: () => void, private onBook: () => void) {}

    mount(parent: Node): void {
        this.root = createNode('Home', parent);
        stretch(this.root);
        this.bg = createNode('bg', this.root);
        this.bubbles = new BubbleField(this.root, 750, 1334, 14);
        this.buildUi();
        this.relayout();
    }

    unmount(): void {
        if (this.root && this.root.isValid) this.root.destroy();
        this.root = null;
        this.bubbles = null;
    }

    update(dt: number): void {
        if (this.bubbles) this.bubbles.update(dt);
    }

    relayout(): void {
        if (!this.root || !this.bg || !this.logo || !this.coinPill || !this.levelNode || !this.startBtn || !this.bookBtn) return;
        const size = readSize(this.root);
        const w = size.width;
        const h = size.height;
        const inset = safeInsets();
        this.root.getComponent(UITransform)!.setContentSize(w, h);
        placeCover(this.bg, tex('bg_home'), w, h);
        if (this.bubbles) this.bubbles.resize(w, h);

        const logoRaw = frameSize(tex('logo'));
        const logoW = Math.min(640, w - 36);
        const logoH = logoW * (logoRaw.height / logoRaw.width);
        this.logo.getComponent(UITransform)!.setContentSize(logoW, logoH);
        this.logo.setPosition(0, h / 2 - inset.top - 16 - logoH / 2);

        this.coinPill.setPosition(0, this.logo.position.y - logoH / 2 - 48);
        this.levelNode.setPosition(0, this.coinPill.position.y - 54);

        const bookH = this.bookBtn.getComponent(UITransform)!.contentSize.height;
        const startH = this.startBtn.getComponent(UITransform)!.contentSize.height;
        this.bookBtn.setPosition(0, -h / 2 + inset.bottom + bookH / 2);
        this.startBtn.setPosition(0, this.bookBtn.position.y + bookH / 2 + 18 + startH / 2);
    }

    private buildUi(): void {
        const root = this.root!;
        const logoRaw = frameSize(tex('logo'));
        this.logo = spriteNode(root, 'logo', tex('logo'), 640, 640 * logoRaw.height / logoRaw.width);

        this.coinPill = createNode('coinPill', root);
        this.coinPill.getComponent(UITransform)!.setContentSize(250, 60);
        const pill = this.coinPill.addComponent(Graphics);
        pill.fillColor = new Color(6, 48, 88, 150);
        pill.strokeColor = new Color(255, 220, 140, 180);
        pill.lineWidth = 2;
        pill.roundRect(-125, -30, 250, 60, 30);
        pill.fill();
        pill.stroke();
        const coin = spriteNode(this.coinPill, 'coin', tex('coin'), 42, 42);
        coin.setPosition(-78, 0);
        const coinLabel = makeLabel(this.coinPill, formatNum(save.data.coins), 28, new Color(255, 236, 170), 150, 48);
        coinLabel.node.setPosition(24, 0);

        const level = makeLabel(root, `第 ${save.data.level} 关`, 32, new Color(255, 255, 255), 420, 48);
        outlineLabel(level, new Color(18, 78, 130), 3);
        this.levelNode = level.node;

        this.startBtn = artButton(root, tex('btn_start'), Math.min(540, 560), () => this.onStart());

        const cardRaw = frameSize(tex('card_book'));
        const cardW = 124;
        const cardH = cardW * cardRaw.height / cardRaw.width;
        this.bookBtn = createNode('bookEntry', root);
        this.bookBtn.getComponent(UITransform)!.setContentSize(cardW + 24, cardH + 46);
        const cardNode = spriteNode(this.bookBtn, 'card', tex('card_book'), cardW, cardH);
        cardNode.setPosition(0, 18);
        const bookLabel = makeLabel(this.bookBtn, '鱼类图鉴', 24, new Color(255, 255, 255), 180, 36);
        outlineLabel(bookLabel, new Color(16, 70, 120), 2);
        bookLabel.node.setPosition(0, -cardH / 2 + 2);
        pressable(this.bookBtn, () => this.onBook());
    }
}
