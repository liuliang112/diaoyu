/**
 * 游戏入口。挂在 Launch 场景的 GameRoot 上。
 * 三个界面由这里切换：首页、钓鱼、图鉴。
 * 画面按代码搭建，避免不同手机上编辑器坐标错位。
 */

import {
    _decorator,
    Camera,
    Color,
    Component,
    Graphics,
    Node,
    ResolutionPolicy,
    UITransform,
    screen,
    view,
} from 'cc';
import { REQUIRED_TEXTURES } from './config/GameConfig';
import { AudioService } from './core/AudioService';
import { save } from './core/SaveService';
import { loadAllTextures } from './core/TextureBook';
import {
    bindClickSound,
    createNode,
    makeLabel,
    outlineLabel,
    readSize,
    stretch,
} from './core/UiKit';
import { BookScene } from './scenes/BookScene';
import { GameScene } from './scenes/GameScene';
import { HomeScene } from './scenes/HomeScene';

const { ccclass } = _decorator;

interface SceneCtrl {
    mount(parent: Node): void;
    unmount(): void;
    update(dt: number): void;
    relayout(): void;
}

@ccclass('AppRoot')
export class AppRoot extends Component {
    private audio: AudioService | null = null;
    private stage: Node | null = null;
    private current: SceneCtrl | null = null;
    private cam: Camera | null = null;
    private loadingLabel: ReturnType<typeof makeLabel> | null = null;

    onLoad(): void {
        save.load();
        view.setDesignResolutionSize(750, 1334, ResolutionPolicy.FIXED_WIDTH);
        const canvas = this.node.parent;
        this.cam = canvas?.getChildByName('Camera')?.getComponent(Camera) ?? null;
        this.audio = new AudioService(this.node);
        bindClickSound(() => {
            if (this.audio) this.audio.playClick();
        });
        this.stage = createNode('stage', this.node);
        stretch(this.stage);
        screen.on('window-resize', this.onResize, this);
        this.showLoading();
        this.scheduleOnce(() => this.loadTextures(), 0);
    }

    onDestroy(): void {
        screen.off('window-resize', this.onResize, this);
        this.current?.unmount();
        this.current = null;
    }

    update(dt: number): void {
        this.current?.update(Math.min(dt, 0.05));
    }

    private onResize(): void {
        this.scheduleOnce(() => {
            if (this.current) this.current.relayout();
        }, 0);
    }

    private showLoading(): void {
        if (!this.stage) return;
        this.stage.removeAllChildren();
        const size = readSize(this.stage);
        const bg = createNode('loadingBg', this.stage);
        bg.getComponent(UITransform)!.setContentSize(size.width, size.height);
        const graphics = bg.addComponent(Graphics);
        graphics.fillColor = new Color(8, 74, 130, 255);
        graphics.rect(-size.width / 2, -size.height / 2, size.width, size.height);
        graphics.fill();
        this.loadingLabel = makeLabel(this.stage, '海域准备中…', 30, new Color(255, 255, 255), 560, 80);
        outlineLabel(this.loadingLabel, new Color(16, 70, 120), 2);
    }

    private loadTextures(): void {
        loadAllTextures((done, total) => {
            if (!this.loadingLabel) return;
            const all = total > 0 ? total : REQUIRED_TEXTURES.length;
            this.loadingLabel.string = `海域准备中 ${done}/${all}`;
        }).then((missing) => {
            if (!this.stage || !this.stage.isValid) return;
            if (missing.length > 0) {
                if (this.loadingLabel) this.loadingLabel.string = `缺少贴图：${missing.join('、')}`;
                return;
            }
            this.showHome();
        });
    }

    private showHome(): void {
        this.switchTo(new HomeScene(() => this.showGame(), () => this.showBook()));
    }

    private showGame(): void {
        if (!this.cam || !this.audio) return;
        const audio = this.audio;
        const cam = this.cam;
        this.switchTo(new GameScene(cam, audio, () => this.showHome()));
    }

    private showBook(): void {
        this.switchTo(new BookScene(() => this.showHome()));
    }

    private switchTo(scene: SceneCtrl): void {
        this.current?.unmount();
        this.current = null;
        if (this.stage) this.stage.removeAllChildren();
        this.current = scene;
        if (this.stage) scene.mount(this.stage);
    }
}
