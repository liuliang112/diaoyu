/**
 * 界面小工具：建节点、贴图、按钮、轻提示。
 * 坐标以父节点中心为原点，y 向上。布局按当前可见区域计算。
 */

import {
    Camera,
    Color,
    EventTouch,
    Graphics,
    HorizontalTextAlignment,
    Label,
    Node,
    Overflow,
    Size,
    Sprite,
    SpriteFrame,
    sys,
    tween,
    UIOpacity,
    UITransform,
    Vec3,
    VerticalTextAlignment,
    view,
    Widget,
} from 'cc';

let playClick: (() => void) | null = null;

/** 按钮点击音效。音频文件不存在时，回调内部会空过。 */
export function bindClickSound(fn: () => void): void {
    playClick = fn;
}

export function createNode(name: string, parent: Node): Node {
    const node = new Node(name);
    node.layer = parent.layer;
    node.setParent(parent);
    const ui = node.addComponent(UITransform);
    ui.setAnchorPoint(0.5, 0.5);
    return node;
}

export function stretch(node: Node): Widget {
    const widget = node.getComponent(Widget) || node.addComponent(Widget);
    widget.isAlignTop = true;
    widget.isAlignBottom = true;
    widget.isAlignLeft = true;
    widget.isAlignRight = true;
    widget.top = 0;
    widget.bottom = 0;
    widget.left = 0;
    widget.right = 0;
    widget.alignMode = Widget.AlignMode.ON_WINDOW_RESIZE;
    widget.updateAlignment();
    return widget;
}

export function readSize(node: Node): Size {
    const widget = node.getComponent(Widget);
    if (widget) widget.updateAlignment();
    const size = node.getComponent(UITransform)!.contentSize;
    if (size.width < 10 || size.height < 10) return view.getVisibleSize();
    return size;
}

/** 刘海和底部横条的留白，单位是设计分辨率像素。 */
export function safeInsets(): { top: number; bottom: number } {
    const visible = view.getVisibleSize();
    const area = sys.getSafeAreaRect();
    let top = visible.height - (area.y + area.height);
    let bottom = area.y;
    const scaleY = view.getScaleY() || 1;
    if (top > visible.height) top /= scaleY;
    if (bottom > visible.height) bottom /= scaleY;
    if (top < 0) top = 0;
    if (bottom < 0) bottom = 0;
    if (top > 96) top = 96;
    if (bottom > 48) bottom = 48;
    return { top: Math.max(top, 12), bottom: Math.max(bottom, 16) };
}

export function spriteOf(node: Node, frame: SpriteFrame, width: number, height: number): Sprite {
    const sprite = node.getComponent(Sprite) || node.addComponent(Sprite);
    sprite.sizeMode = Sprite.SizeMode.CUSTOM;
    sprite.spriteFrame = frame;
    node.getComponent(UITransform)!.setContentSize(width, height);
    return sprite;
}

export function spriteNode(parent: Node, name: string, frame: SpriteFrame, width: number, height: number): Node {
    const node = createNode(name, parent);
    spriteOf(node, frame, width, height);
    return node;
}

export function frameSize(frame: SpriteFrame): Size {
    const width = frame.rect.width || frame.originalSize.width || 1;
    const height = frame.rect.height || frame.originalSize.height || 1;
    return new Size(width, height);
}

export function makeLabel(parent: Node, text: string, fontSize: number, color: Color, width = 520, height = 0): Label {
    const node = createNode('label', parent);
    const h = height > 0 ? height : fontSize + 18;
    node.getComponent(UITransform)!.setContentSize(width, h);
    const label = node.addComponent(Label);
    label.useSystemFont = true;
    label.fontFamily = 'PingFang SC, Microsoft YaHei, sans-serif';
    label.string = text;
    label.fontSize = fontSize;
    label.lineHeight = fontSize + 8;
    label.color = color;
    label.horizontalAlign = HorizontalTextAlignment.CENTER;
    label.verticalAlign = VerticalTextAlignment.CENTER;
    label.overflow = Overflow.SHRINK;
    label.enableWrapText = h > fontSize + 24;
    return label;
}

export function outlineLabel(label: Label, color: Color, width = 2): void {
    label.enableOutline = true;
    label.outlineColor = color;
    label.outlineWidth = width;
}

export function pressable(node: Node, onClick: () => void): void {
    node.on(Node.EventType.TOUCH_START, (event: EventTouch) => {
        event.propagationStopped = true;
        node.setScale(0.96, 0.96, 1);
    });
    node.on(Node.EventType.TOUCH_END, (event: EventTouch) => {
        event.propagationStopped = true;
        node.setScale(1, 1, 1);
        if (playClick) playClick();
        onClick();
    });
    node.on(Node.EventType.TOUCH_CANCEL, (event: EventTouch) => {
        event.propagationStopped = true;
        node.setScale(1, 1, 1);
    });
}

/** 使用切好的按钮图，高度按原图比例。 */
export function artButton(parent: Node, frame: SpriteFrame, width: number, onClick: () => void): Node {
    const raw = frameSize(frame);
    const height = width * (raw.height / raw.width);
    const node = spriteNode(parent, 'artBtn', frame, width, height);
    pressable(node, onClick);
    return node;
}

/** 没有独立按钮图的操作：返回、放弃、稍后再说。 */
export function textButton(parent: Node, text: string, width: number, height: number, onClick: () => void): Node {
    const node = createNode('textBtn', parent);
    node.getComponent(UITransform)!.setContentSize(width, height);
    const g = node.addComponent(Graphics);
    g.fillColor = new Color(16, 108, 168, 225);
    g.strokeColor = new Color(255, 220, 130, 255);
    g.lineWidth = 3;
    g.roundRect(-width / 2, -height / 2, width, height, height / 2);
    g.fill();
    g.stroke();
    makeLabel(node, text, Math.min(28, Math.floor(height * 0.42)), new Color(255, 255, 255), width - 16, height - 8);
    pressable(node, onClick);
    return node;
}

/** 全屏层吞掉点击，避免点到后面的海面。 */
export function swallow(node: Node): void {
    node.on(Node.EventType.TOUCH_START, (event: EventTouch) => {
        event.propagationStopped = true;
    });
    node.on(Node.EventType.TOUCH_END, (event: EventTouch) => {
        event.propagationStopped = true;
    });
}

export function fillRect(node: Node, width: number, height: number, color: Color): Graphics {
    const g = node.getComponent(Graphics) || node.addComponent(Graphics);
    g.clear();
    g.fillColor = color;
    g.rect(-width / 2, -height / 2, width, height);
    g.fill();
    return g;
}

export function screenToLocal(camera: Camera, target: Node, event: EventTouch): Vec3 {
    const screen = event.getLocation();
    const world = new Vec3();
    camera.screenToWorld(new Vec3(screen.x, screen.y, 0), world);
    const local = new Vec3();
    target.getComponent(UITransform)!.convertToNodeSpaceAR(world, local);
    return local;
}

export function formatNum(value: number): string {
    return String(Math.floor(value)).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
}

let toastNode: Node | null = null;

export function showToast(parent: Node, text: string): void {
    if (!text) return;
    if (toastNode && toastNode.isValid) toastNode.destroy();
    const size = readSize(parent);
    const node = createNode('toast', parent);
    toastNode = node;
    node.setPosition(0, size.height * 0.28);
    const width = Math.min(560, size.width - 80);
    node.getComponent(UITransform)!.setContentSize(width, 72);
    fillRect(node, width, 72, new Color(8, 36, 64, 210));
    makeLabel(node, text, 24, new Color(255, 248, 230), width - 24, 64);
    const opacity = node.addComponent(UIOpacity);
    opacity.opacity = 255;
    node.setSiblingIndex(parent.children.length - 1);
    tween(opacity).delay(1.15).to(0.35, { opacity: 0 }).call(() => {
        if (node.isValid) node.destroy();
        if (toastNode === node) toastNode = null;
    }).start();
}

/** 半透明遮罩 + 面板图。内容往 panel 上摆。 */
export function openPopup(parent: Node, panelFrame: SpriteFrame): { root: Node; panel: Node; pw: number; ph: number } {
    const size = readSize(parent);
    const root = createNode('popup', parent);
    root.getComponent(UITransform)!.setContentSize(size.width, size.height);
    swallow(root);

    const dim = createNode('dim', root);
    dim.getComponent(UITransform)!.setContentSize(size.width, size.height);
    fillRect(dim, size.width, size.height, new Color(3, 18, 36, 150));

    const raw = frameSize(panelFrame);
    let pw = Math.min(size.width * 0.9, 640);
    let ph = pw * (raw.height / raw.width);
    const maxH = size.height * 0.8;
    if (ph > maxH) {
        ph = maxH;
        pw = ph * (raw.width / raw.height);
    }
    const panel = spriteNode(root, 'panel', panelFrame, pw, ph);
    root.setSiblingIndex(parent.children.length - 1);
    return { root, panel, pw, ph };
}
