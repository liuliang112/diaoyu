/**
 * 图鉴。未钓到显示灰色剪影，钓到后显示彩色图、名字、稀有度和累计数量。
 * 卡片可以上下滑动。底图里原有的示例鱼和占位字，会被真实内容盖住。
 */

import { Color, Layout, Mask, Node, ScrollView, Size, Sprite, UITransform } from 'cc';
import { FISH, FishDef } from '../config/GameConfig';
import { placeCover } from '../core/Effects';
import { save } from '../core/SaveService';
import { tex } from '../core/TextureBook';
import {
    createNode,
    fillRect,
    frameSize,
    makeLabel,
    outlineLabel,
    readSize,
    safeInsets,
    spriteNode,
    stretch,
    textButton,
} from '../core/UiKit';

export class BookScene {
    private root: Node | null = null;
    private header: Node | null = null;
    private scroll: Node | null = null;

    constructor(private onBack: () => void) {}

    mount(parent: Node): void {
        this.root = createNode('Book', parent);
        stretch(this.root);
        createNode('bg', this.root);
        this.header = createNode('header', this.root);
        this.scroll = createNode('scroll', this.root);
        this.buildChrome();
        this.buildCards();
        this.relayout();
    }

    unmount(): void {
        if (this.root && this.root.isValid) this.root.destroy();
        this.root = null;
    }

    update(_dt: number): void {}

    relayout(): void {
        if (!this.root || !this.header || !this.scroll) return;
        const size = readSize(this.root);
        const w = size.width;
        const h = size.height;
        const inset = safeInsets();
        this.root.getComponent(UITransform)!.setContentSize(w, h);

        const bg = this.root.getChildByName('bg');
        if (bg) placeCover(bg, tex('bg_blue'), w, h);

        const headerH = 100;
        this.header.getComponent(UITransform)!.setContentSize(w, headerH);
        this.header.setPosition(0, h / 2 - inset.top - headerH / 2);
        const back = this.header.getChildByName('back');
        if (back) back.setPosition(-w / 2 + 90, 0);
        const title = this.header.getChildByName('title');
        if (title) title.setPosition(36, 0);

        const top = h / 2 - inset.top - headerH - 6;
        const bottom = -h / 2 + inset.bottom;
        const viewH = Math.max(200, top - bottom);
        this.scroll.getComponent(UITransform)!.setContentSize(w, viewH);
        this.scroll.setPosition(0, (top + bottom) / 2);
        const content = this.scroll.getChildByName('content');
        if (content) content.setPosition(0, viewH / 2);
    }

    private buildChrome(): void {
        const header = this.header!;
        const back = textButton(header, '返回', 140, 52, () => this.onBack());
        back.name = 'back';
        const title = makeLabel(header, '鱼类图鉴', 36, new Color(255, 248, 230), 280, 56);
        outlineLabel(title, new Color(12, 58, 110), 3);
        title.node.name = 'title';
    }

    private buildCards(): void {
        const scroll = this.scroll!;
        const mask = scroll.addComponent(Mask);
        mask.type = Mask.Type.GRAPHICS_RECT;

        scroll.getComponent(UITransform)!.setContentSize(750, 1000);
        const content = createNode('content', scroll);
        const contentUi = content.getComponent(UITransform)!;
        contentUi.setAnchorPoint(0.5, 1);
        contentUi.setContentSize(750, 1000);

        const layout = content.addComponent(Layout);
        layout.type = Layout.Type.GRID;
        layout.resizeMode = Layout.ResizeMode.CONTAINER;
        layout.startAxis = Layout.AxisDirection.HORIZONTAL;
        layout.paddingLeft = 18;
        layout.paddingRight = 18;
        layout.paddingTop = 8;
        layout.paddingBottom = 32;
        layout.spacingX = 14;
        layout.spacingY = 14;
        layout.constraint = Layout.Constraint.FIXED_COL;
        layout.constraintNum = 2;

        const cardW = (750 - 18 - 18 - 14) / 2;
        const cardRaw = frameSize(tex('card_book'));
        const cardH = cardW * (cardRaw.height / cardRaw.width);
        layout.cellSize = new Size(cardW, cardH);

        for (let i = 0; i < FISH.length; i++) {
            this.addCard(content, FISH[i], cardW, cardH);
        }
        layout.updateLayout();

        const view = scroll.addComponent(ScrollView);
        view.vertical = true;
        view.horizontal = false;
        view.inertia = true;
        view.elastic = true;
        view.bounceDuration = 0.28;
        view.content = content;
        view.scrollToTop(0);
    }

    private addCard(parent: Node, fish: FishDef, cardW: number, cardH: number): void {
        const count = save.countOf(fish.id);
        const unlocked = count > 0;
        const card = spriteNode(parent, fish.id, tex('card_book'), cardW, cardH);

        const frame = tex(unlocked ? fish.colorKey : fish.silKey);
        const raw = frameSize(frame);
        const fishW = cardW * 0.64;
        let fishH = fishW * (raw.height / raw.width);
        const maxH = cardH * 0.32;
        if (fishH > maxH) fishH = maxH;
        const fishNode = spriteNode(card, 'fish', frame, fishW, fishH);
        fishNode.setPosition(0, cardH * 0.09);
        if (!unlocked) {
            const sprite = fishNode.getComponent(Sprite);
            if (sprite) sprite.color = new Color(145, 158, 172, 255);
        }

        const barW = cardW * 0.74;
        const barH = Math.max(34, cardH * 0.052);
        const nameBar = createNode('nameBar', card);
        nameBar.getComponent(UITransform)!.setContentSize(barW, barH);
        nameBar.setPosition(0, -cardH * 0.24);
        fillRect(nameBar, barW, barH, new Color(22, 112, 172, 235));
        makeLabel(nameBar, unlocked ? fish.name : '未发现', 22, new Color(255, 248, 220), barW - 8, barH - 2);

        const infoW = cardW * 0.74;
        const infoH = cardH * 0.13;
        const info = createNode('info', card);
        info.getComponent(UITransform)!.setContentSize(infoW, infoH);
        info.setPosition(0, -cardH * 0.37);
        fillRect(info, infoW, infoH, new Color(255, 246, 230, 240));
        if (unlocked) {
            const rarity = makeLabel(info, fish.tierName, 18, new Color(fish.color[0], fish.color[1], fish.color[2], 255), infoW - 8, 24);
            rarity.node.setPosition(0, 12);
            const num = makeLabel(info, `钓获 ${count} 条`, 18, new Color(32, 84, 116, 255), infoW - 8, 24);
            num.node.setPosition(0, -12);
        } else {
            makeLabel(info, '钓到后解锁', 18, new Color(96, 116, 136, 255), infoW - 8, infoH - 8);
        }
    }
}
