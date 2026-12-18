// miniprogram/app.js
const config = require('./utils/config');

App({
  onLaunch() {
    wx.cloud.init({
      env: config.cloudEnv,
      traceUser: true
    });
  },

  globalData: {
    userInfo: null,
    syncStatus: null
  }
});
