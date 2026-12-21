// miniprogram/app.js
const config = require('./utils/config');

App({
  onLaunch() {
    const savedFavorites = wx.getStorageSync('favorites');
    this.globalData.favorites = Array.isArray(savedFavorites) ? savedFavorites : [];

    // 首次使用先确认隐私声明；未同意前不进入需要联网的功能页。
    if (!wx.getStorageSync('privacyAgreed')) {
      wx.reLaunch({ url: '/pages/privacy/privacy' });
    }

    try {
      wx.cloud.init({
        env: config.cloudEnv,
        traceUser: true
      });
    } catch (err) {
      console.error('wx.cloud.init 失败，请检查 utils/config.js 的 cloudEnv', err);
    }
  },

  globalData: {
    userInfo: null,
    syncStatus: null,
    favorites: []
  },

  addFavorite(quote) {
    const favorites = this.globalData.favorites;
    if (!favorites.some(item => item.hitokoto === quote.hitokoto)) {
      const next = [{ ...quote, savedAt: Date.now() }, ...favorites];
      this.globalData.favorites = next;
      wx.setStorageSync('favorites', next);
      return true;
    }
    return false;
  },

  removeFavorite(hitokoto) {
    this.globalData.favorites = this.globalData.favorites.filter(item => item.hitokoto !== hitokoto);
    wx.setStorageSync('favorites', this.globalData.favorites);
  },

  isFavorite(hitokoto) {
    return this.globalData.favorites.some(item => item.hitokoto === hitokoto);
  }
});
