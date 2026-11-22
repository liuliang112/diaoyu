/**
 * 微信环境探测、震动。
 * 编辑器预览里没有 wx，所有调用都会安全地什么都不做。
 */

export function getWx(): any | null {
    const host = globalThis as any;
    if (host && typeof host.wx !== 'undefined') return host.wx;
    return null;
}

export function isWeChatGame(): boolean {
    const wx = getWx();
    return !!(wx && typeof wx.createRewardedVideoAd === 'function');
}

/** 咬钩用 heavy，钓获用 medium。不支持时静默跳过。 */
export function vibrate(kind: 'light' | 'medium' | 'heavy'): void {
    const wx = getWx();
    if (wx && typeof wx.vibrateShort === 'function') {
        try {
            wx.vibrateShort({ type: kind });
            return;
        } catch (e) {
            try {
                wx.vibrateShort();
                return;
            } catch (err) {
                /* 基础库太旧时忽略 */
            }
        }
    }
    const nav = (globalThis as any).navigator;
    if (nav && typeof nav.vibrate === 'function') {
        nav.vibrate(kind === 'heavy' ? 45 : kind === 'medium' ? 25 : 12);
    }
}
