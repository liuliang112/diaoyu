/**
 * 纯代码特效：气泡、水面波纹、咬钩闪光、轻微震动、落点涟漪。
 * 不生成序列帧。
 */

import { Color, Graphics, Node, SpriteFrame, Tween, UIOpacity, UITransform, Vec3, tween } from 'cc';
import { createNode, spriteOf } from './UiKit';

interface Bubble {
    node: Node;
    speed: number;
    swing: number;
    phase: number;
    baseX: number;
}

export class BubbleField {
    private items: Bubble[] = [];
    private width = 750;
    private height = 1334;
    private time = 0;

    constructor(parent: Node, width: number, height: number, count: number) {
        this.resize(width, height);
        for (let i = 0; i < count; i++) {
            const radius = 5 + Math.random() * 11;
            const node = createNode('bubble', parent);
            node.getComponent(UITransform)!.setContentSize(radius * 2, radius * 2);
            const g = node.addComponent(Graphics);
            const alpha = 70 + Math.floor(Math.random() * 80);
            g.fillColor = new Color(230, 248, 255, alpha);
            g.circle(0, 0, radius);
            g.fill();
            g.strokeColor = new Color(255, 255, 255, Math.min(180, alpha + 40));
            g.lineWidth = 1.5;
            g.circle(0, 0, radius);
            g.stroke();
            const bubble: Bubble = {
                node,
                speed: 36 + Math.random() * 58,
                swing: 8 + Math.random() * 18,
                phase: Math.random() * Math.PI * 2,
                baseX: (Math.random() - 0.5) * width * 0.86,
            };
            node.setPosition(bubble.baseX, (Math.random() - 0.5) * height);
            this.items.push(bubble);
        }
    }

    resize(width: number, height: number): void {
        this.width = width;
        this.height = height;
    }

    update(dt: number): void {
        this.time += dt;
        const top = this.height / 2 + 30;
        const bottom = -this.height / 2 - 20;
        for (let i = 0; i < this.items.length; i++) {
            const item = this.items[i];
            const pos = item.node.position;
            let y = pos.y + item.speed * dt;
            if (y > top) {
                y = bottom;
                item.baseX = (Math.random() - 0.5) * this.width * 0.86;
            }
            const x = item.baseX + Math.sin(this.time * 1.3 + item.phase) * item.swing;
            item.node.setPosition(x, y);
        }
    }
}

/** 一条缓慢起伏的水面高光线，叠在背景上。 */
export class WaterLine {
    private g: Graphics;
    private time = 0;
    private width = 750;
    private y = 0;

    constructor(parent: Node) {
        const node = createNode('waterLine', parent);
        this.g = node.addComponent(Graphics);
    }

    resize(width: number, y: number): void {
        this.width = width;
        this.y = y;
    }

    update(dt: number): void {
        this.time += dt;
        const g = this.g;
        g.clear();
        g.lineWidth = 3;
        g.strokeColor = new Color(255, 255, 255, 78);
        const left = -this.width / 2;
        g.moveTo(left, this.y + Math.sin(this.time * 1.6) * 7);
        for (let x = left; x <= this.width / 2; x += 18) {
            const wave = Math.sin(x * 0.02 + this.time * 1.8) * 8 + Math.sin(x * 0.045 + this.time) * 3;
            g.lineTo(x, this.y + wave);
        }
        g.stroke();
        g.strokeColor = new Color(180, 230, 255, 46);
        g.moveTo(left, this.y - 18);
        for (let x = left; x <= this.width / 2; x += 18) {
            const wave = Math.sin(x * 0.018 + this.time * 1.2 + 1.2) * 6;
            g.lineTo(x, this.y - 18 + wave);
        }
        g.stroke();
    }
}

export function shakeNode(node: Node): void {
    Tween.stopAllByTarget(node);
    node.setPosition(0, 0, 0);
    tween(node)
        .to(0.04, { position: new Vec3(9, -5, 0) })
        .to(0.04, { position: new Vec3(-8, 4, 0) })
        .to(0.04, { position: new Vec3(4, -2, 0) })
        .to(0.04, { position: new Vec3(0, 0, 0) })
        .start();
}

export function flashWhite(opacity: UIOpacity): void {
    Tween.stopAllByTarget(opacity);
    opacity.opacity = 170;
    tween(opacity).to(0.28, { opacity: 0 }).start();
}

/** 钩子入水时扩开一圈。节点需自带 Graphics，锚点在中心。 */
export function playRipple(node: Node, x: number, y: number): void {
    Tween.stopAllByTarget(node);
    const opacity = node.getComponent(UIOpacity) || node.addComponent(UIOpacity);
    Tween.stopAllByTarget(opacity);
    node.active = true;
    node.setPosition(x, y);
    node.setScale(0.25, 0.25, 1);
    opacity.opacity = 200;
    const g = node.getComponent(Graphics) || node.addComponent(Graphics);
    g.clear();
    g.lineWidth = 4;
    g.strokeColor = new Color(220, 245, 255, 255);
    g.circle(0, 0, 36);
    g.stroke();
    tween(node).to(0.45, { scale: new Vec3(2.4, 2.4, 1) }).start();
    tween(opacity).to(0.45, { opacity: 0 }).call(() => {
        node.active = false;
    }).start();
}

export function placeCover(node: Node, frame: SpriteFrame, viewWidth: number, viewHeight: number): void {
    const rawW = frame.rect.width || frame.originalSize.width || 1;
    const rawH = frame.rect.height || frame.originalSize.height || 1;
    const scale = Math.max(viewWidth / rawW, viewHeight / rawH);
    spriteOf(node, frame, rawW * scale, rawH * scale);
}
