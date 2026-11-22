/**
 * 微信官方广告封装。
 * 激励视频：复活、双倍金币、宝箱、关卡增益。全部由玩家点击触发。
 * 插屏：仅当 AdConfig.enableInterstitialOnClear 为 true，且玩家点了继续时才调用。
 */

import { AdConfig } from '../config/GameConfig';
import { getWx, isWeChatGame } from './Platform';

export interface AdResult {
    /** true 才会发奖 */
    ok: boolean;
    /** 需要告诉玩家的一句话，空字符串表示不用提示 */
    message: string;
    simulated: boolean;
}

let busy = false;
let rewarded: any = null;
let interstitial: any = null;

function finish(result: AdResult, resolve: (value: AdResult) => void): void {
    busy = false;
    resolve(result);
}

export function showRewarded(): Promise<AdResult> {
    if (busy) {
        return Promise.resolve({ ok: false, message: '广告还在播放', simulated: false });
    }
    const unitId = (AdConfig.rewardedVideoId || '').trim();
    if (!isWeChatGame()) {
        return Promise.resolve({ ok: true, message: '预览模式，已模拟观看广告', simulated: true });
    }
    if (!unitId) {
        if (AdConfig.allowBypassWhenIdEmpty) {
            return Promise.resolve({ ok: true, message: '广告位为空，调试模式已跳过', simulated: true });
        }
        return Promise.resolve({ ok: false, message: '请先在 GameConfig.ts 填写激励视频广告位', simulated: false });
    }

    busy = true;
    return new Promise((resolve) => {
        const wx = getWx();
        try {
            if (!rewarded) {
                rewarded = wx.createRewardedVideoAd({ adUnitId: unitId });
            }
        } catch (e) {
            finish({ ok: false, message: '广告暂时不可用', simulated: false }, resolve);
            return;
        }

        const onClose = (res: any) => {
            rewarded.offClose(onClose);
            rewarded.offError(onError);
            const ended = !res || res.isEnded === undefined || res.isEnded === true;
            if (ended) finish({ ok: true, message: '', simulated: false }, resolve);
            else finish({ ok: false, message: '需要看完广告才能领取', simulated: false }, resolve);
        };
        const onError = () => {
            rewarded.offClose(onClose);
            rewarded.offError(onError);
            finish({ ok: false, message: '广告暂时不可用', simulated: false }, resolve);
        };
        rewarded.onClose(onClose);
        rewarded.onError(onError);
        const show = () => rewarded.show().catch(() => {
            rewarded.load().then(() => rewarded.show()).catch(onError);
        });
        if (typeof rewarded.load === 'function') {
            rewarded.load().then(show).catch(show);
        } else {
            show();
        }
    });
}

/** 失败也不影响继续游戏。开关关闭或没有广告位时直接返回。 */
export function showInterstitial(): void {
    if (!AdConfig.enableInterstitialOnClear) return;
    const unitId = (AdConfig.interstitialId || '').trim();
    if (!unitId || !isWeChatGame()) return;
    const wx = getWx();
    try {
        if (!interstitial) {
            interstitial = wx.createInterstitialAd({ adUnitId: unitId });
        }
        interstitial.show().catch(() => { /* 插屏失败直接继续 */ });
    } catch (e) { /* 忽略 */ }
}
