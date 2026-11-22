/**
 * 咬钩后的拉扯。
 * 刻度会自己往下掉，玩家连点把它推回绿色区域。
 * 鱼还会不定时挣一下。离开绿区太久就逃走，在绿区里累计够时间就钓上来。
 */

import { StruggleTune } from '../config/GameConfig';

export class StruggleController {
    value = 0.52;
    held = 0;
    danger = 0;
    private tune: StruggleTune | null = null;
    private tugLeft = 0;
    private immune = 0;
    private levelScale = 1;

    start(tune: StruggleTune, level: number, keepHeld = 0): void {
        this.tune = tune;
        this.value = 0.52;
        this.held = keepHeld;
        this.danger = 0;
        this.immune = keepHeld > 0 ? 0.9 : 0;
        this.tugLeft = 0.45;
        this.levelScale = 1 + Math.min(Math.max(level, 1), 80) * 0.005;
    }

    tap(): void {
        if (!this.tune) return;
        this.value = Math.min(1, this.value + this.tune.tap);
    }

    update(dt: number): 'play' | 'win' | 'lose' {
        const tune = this.tune;
        if (!tune) return 'play';
        this.value -= tune.decay * dt;
        if (this.immune > 0) {
            this.immune -= dt;
        } else {
            this.tugLeft -= dt;
            if (this.tugLeft <= 0) {
                const sign = Math.random() < 0.5 ? -1 : 1;
                this.value += sign * tune.tug * this.levelScale;
                this.tugLeft = tune.tugEvery * (0.75 + Math.random() * 0.5);
            }
        }
        if (this.value < 0) this.value = 0;
        if (this.value > 1) this.value = 1;

        const safe = this.inSafe;
        if (safe) {
            this.danger = Math.max(0, this.danger - dt * 2);
            this.held += dt;
            if (this.held >= tune.hold) return 'win';
        } else if (this.immune <= 0) {
            this.danger += dt;
            if (this.danger >= tune.grace) return 'lose';
        }
        return 'play';
    }

    get inSafe(): boolean {
        const tune = this.tune;
        if (!tune) return true;
        return this.value >= tune.safeMin && this.value <= tune.safeMax;
    }

    get remain(): number {
        if (!this.tune) return 0;
        return Math.max(0, this.tune.hold - this.held);
    }

    get safeMin(): number { return this.tune ? this.tune.safeMin : 0.3; }
    get safeMax(): number { return this.tune ? this.tune.safeMax : 0.7; }
}
