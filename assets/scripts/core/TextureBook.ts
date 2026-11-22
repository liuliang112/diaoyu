/**
 * 从 resources 包读取 res/textures 下的图片，转成可用的 SpriteFrame。
 * 加载路径形如 res/textures/bg_home，不在代码里画贴图。
 */

import { ImageAsset, Rect, resources, Size, SpriteFrame, Texture2D, Vec2 } from 'cc';
import { REQUIRED_TEXTURES } from '../config/GameConfig';

const frames = new Map<string, SpriteFrame>();

export function makeSpriteFrame(image: ImageAsset): SpriteFrame {
    const texture = new Texture2D();
    texture.image = image;
    const frame = new SpriteFrame();
    frame.texture = texture;
    const width = image.width || texture.width;
    const height = image.height || texture.height;
    frame.rect = new Rect(0, 0, width, height);
    frame.originalSize = new Size(width, height);
    frame.offset = new Vec2(0, 0);
    frame.packable = false;
    return frame;
}

export function loadAllTextures(onProgress: (done: number, total: number) => void): Promise<string[]> {
    return new Promise((resolve) => {
        resources.loadDir(
            'res/textures',
            ImageAsset,
            (finished, total) => onProgress(finished, total),
            (err, assets) => {
                if (err || !assets) {
                    resolve(REQUIRED_TEXTURES.slice());
                    return;
                }
                for (let i = 0; i < assets.length; i++) {
                    const image = assets[i];
                    if (!image || !image.name) continue;
                    frames.set(image.name, makeSpriteFrame(image));
                }
                const missing: string[] = [];
                for (let i = 0; i < REQUIRED_TEXTURES.length; i++) {
                    if (!frames.has(REQUIRED_TEXTURES[i])) missing.push(REQUIRED_TEXTURES[i]);
                }
                resolve(missing);
            },
        );
    });
}

export function tex(name: string): SpriteFrame {
    const frame = frames.get(name);
    if (!frame) {
        throw new Error(`缺少贴图 ${name}`);
    }
    return frame;
}

export function hasTex(name: string): boolean {
    return frames.has(name);
}
