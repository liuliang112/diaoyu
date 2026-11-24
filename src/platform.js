/**
 * 浏览器和微信小游戏的差异都收在这里：存档、震动。
 * 没有充值、内购、付费按钮。
 */

const isWeChat = typeof wx !== "undefined";

export const platform = {
  isWeChat,

  load(key, fallback = null) {
    try {
      if (isWeChat) {
        const value = wx.getStorageSync(key);
        if (value === "" || value === undefined || value === null) return fallback;
        return typeof value === "string" ? JSON.parse(value) : value;
      }
      const value = localStorage.getItem(key);
      return value === null ? fallback : JSON.parse(value);
    } catch {
      return fallback;
    }
  },

  save(key, value) {
    try {
      if (isWeChat) wx.setStorageSync(key, value);
      else localStorage.setItem(key, JSON.stringify(value));
    } catch {
      // 存档失败时这一局仍然能玩。
    }
  },

  /** 离屏画布：浏览器用 DOM canvas，微信小游戏必须用 wx.createCanvas()。 */
  createCanvas() {
    if (isWeChat && wx.createCanvas) return wx.createCanvas();
    return document.createElement("canvas");
  },

  vibrate(kind) {
    const type = kind === "heavy" || kind === "medium" ? kind : "light";
    try {
      if (isWeChat && wx.vibrateShort) {
        wx.vibrateShort({ type });
        return;
      }
      const ms = type === "heavy" ? 40 : type === "medium" ? 24 : 14;
      navigator?.vibrate?.(ms);
    } catch {
      // 设备不支持震动时跳过。
    }
  },
};
