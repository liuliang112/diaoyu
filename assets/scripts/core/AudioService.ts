/**
 * 音效挂载点。
 * 不内置音频文件。把 mp3 放到 assets/resources/res/audio/ 后会自动接上：
 *   click.mp3    点击
 *   bite.mp3     咬钩
 *   success.mp3  钓获
 *   escape.mp3   逃脱
 * 文件不存在时，对应方法什么都不做，也不会弹错误提示。
 */

import { AudioClip, AudioSource, Node, resources } from 'cc';

const NAMES = ['click', 'bite', 'success', 'escape'];

export class AudioService {
    private source: AudioSource;
    private clips: Record<string, AudioClip> = {};

    constructor(host: Node) {
        this.source = host.getComponent(AudioSource) || host.addComponent(AudioSource);
        for (let i = 0; i < NAMES.length; i++) this.tryLoad(NAMES[i]);
    }

    private tryLoad(name: string): void {
        const path = `res/audio/${name}`;
        try {
            // 没有文件时返回 null，不会在控制台刷加载失败
            if (!resources.getInfoWithPath(path, AudioClip)) return;
        } catch (e) {
            return;
        }
        resources.load(path, AudioClip, (err, clip) => {
            if (!err && clip) this.clips[name] = clip;
        });
    }

    private play(name: string): void {
        const clip = this.clips[name];
        if (!clip || !this.source) return;
        this.source.playOneShot(clip, 1);
    }

    playClick(): void { this.play('click'); }
    playBite(): void { this.play('bite'); }
    playSuccess(): void { this.play('success'); }
    playEscape(): void { this.play('escape'); }
}
