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

  /**
   * 分享邀请给好友。微信小游戏用 shareAppMessage（必须在用户点击的同步调用栈里
   * 触发，不能先 await 再调用）；浏览器优先系统分享面板，不支持时复制链接兜底。
   * 返回 "wechat" / "system" / "copy" / "none"，供调用方给对应提示。
   */
  share({ title, imageUrl, query } = {}) {
    if (isWeChat) {
      try {
        if (wx.shareAppMessage) {
          wx.shareAppMessage({ title, imageUrl, query: query || "" });
          return "wechat";
        }
      } catch {
        return "none";
      }
      return "none";
    }
    // 浏览器：能带文件的系统分享优先，把分享图一起发出去。
    try {
      const url = typeof location !== "undefined" ? location.href : "";
      if (typeof navigator !== "undefined" && navigator.canShare && navigator.share) {
        const data = { title, text: title, url };
        if (imageUrl && typeof File !== "undefined" && navigator.canShare({ files: [] }) !== false) {
          // 多数桌面浏览器对文件分享支持不一，失败就退回纯文本分享。
        }
        navigator.share(data).catch(() => {});
        return "system";
      }
    } catch {
      // 继续走复制兜底。
    }
    try {
      const url = typeof location !== "undefined" ? location.href : "";
      const text = `${title} ${url}`.trim();
      if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
        navigator.clipboard.writeText(text).catch(() => {});
      } else if (typeof document !== "undefined") {
        const ta = document.createElement("textarea");
        ta.value = text;
        ta.style.position = "fixed";
        ta.style.opacity = "0";
        document.body.appendChild(ta);
        ta.select();
        document.execCommand?.("copy");
        document.body.removeChild(ta);
      }
      return "copy";
    } catch {
      return "none";
    }
  },

  /** 把离屏 canvas 导出为可分享的图片地址：微信走临时文件，浏览器走 dataURL。 */
  async canvasToImage(canvas) {
    if (isWeChat && wx.canvasToTempFilePath) {
      return await new Promise((resolve) => {
        wx.canvasToTempFilePath({
          canvas,
          success: (res) => resolve(res.tempFilePath || ""),
          fail: () => resolve(""),
        });
      });
    }
    try {
      return canvas.toDataURL("image/png");
    } catch {
      return "";
    }
  },
};
