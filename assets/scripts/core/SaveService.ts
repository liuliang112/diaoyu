/**
 * 本地存档。只记金币、关卡、图鉴数量和待领宝箱。
 * 金币没有消费入口。
 */

import { sys } from 'cc';

const SAVE_KEY = 'huanle_haidiao_v1';

export interface SaveData {
    coins: number;
    /** 当前要挑战的关卡，从 1 开始 */
    level: number;
    caught: Record<string, number>;
    /** 通关 5 的倍数后还没处理的宝箱关卡，0 表示没有 */
    pendingChest: number;
}

function emptySave(): SaveData {
    return { coins: 0, level: 1, caught: {}, pendingChest: 0 };
}

export class SaveService {
    data: SaveData = emptySave();

    constructor() {
        this.load();
    }

    load(): void {
        try {
            const raw = sys.localStorage.getItem(SAVE_KEY);
            if (!raw) {
                this.data = emptySave();
                return;
            }
            const parsed = JSON.parse(raw) as Partial<SaveData>;
            const base = emptySave();
            base.coins = Math.max(0, Math.floor(parsed.coins || 0));
            base.level = Math.max(1, Math.floor(parsed.level || 1));
            base.pendingChest = Math.max(0, Math.floor(parsed.pendingChest || 0));
            if (parsed.caught && typeof parsed.caught === 'object') {
                const caught = parsed.caught as Record<string, number>;
                for (const key of Object.keys(caught)) {
                    const n = Math.floor(caught[key] || 0);
                    if (n > 0) base.caught[key] = n;
                }
            }
            this.data = base;
        } catch (e) {
            this.data = emptySave();
        }
    }

    save(): void {
        try {
            sys.localStorage.setItem(SAVE_KEY, JSON.stringify(this.data));
        } catch (e) {
            /* 存储不可用时，这一局只留在内存里 */
        }
    }

    addCoins(amount: number): void {
        if (amount <= 0) return;
        this.data.coins += Math.floor(amount);
        this.save();
    }

    /** 返回这次之后的累计条数 */
    addFish(id: string): number {
        const next = (this.data.caught[id] || 0) + 1;
        this.data.caught[id] = next;
        this.save();
        return next;
    }

    countOf(id: string): number {
        return this.data.caught[id] || 0;
    }

    setLevel(level: number): void {
        this.data.level = Math.max(1, Math.floor(level));
        this.save();
    }

    setPendingChest(clearedLevel: number): void {
        this.data.pendingChest = clearedLevel;
        this.save();
    }

    clearPendingChest(): void {
        this.data.pendingChest = 0;
        this.save();
    }
}

export const save = new SaveService();
