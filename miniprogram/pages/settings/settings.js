// miniprogram/pages/settings/settings.js
const api = require('../../utils/api');
const storage = require('../../utils/storage');

Page({
  data: {
    authConnected: false
  },

  onShow() {
    this._visible = true;
    this.checkAuth();
    if (this._authPending && !this._pollTimer) this.schedulePoll();
  },

  onHide() {
    this._visible = false;
    this.clearPollTimer();
  },

  onUnload() {
    this._visible = false;
    this._authPending = false;
    this.clearPollTimer();
  },

  checkAuth() {
    const status = storage.getAuthStatus();
    this.setData({ authConnected: !!status.connected });
  },

  clearPollTimer() {
    if (this._pollTimer) {
      clearTimeout(this._pollTimer);
      this._pollTimer = null;
    }
  },

  schedulePoll() {
    this.clearPollTimer();
    if (!this._authPending || !this._visible) return;
    if (this._authDeadline && Date.now() > this._authDeadline) {
      this._authPending = false;
      wx.showToast({ title: '设备码已过期，请重新授权', icon: 'none' });
      return;
    }
    const wait = Math.max(5, Number(this._pollInterval) || 5) * 1000;
    this._pollTimer = setTimeout(() => this.pollAuth(), wait);
  },

  async pollAuth() {
    this._pollTimer = null;
    if (!this._authPending) return;
    try {
      const data = await api.authPollToken();
      if (!this._authPending || !this._visible) return;
      if (data.status === 'authorized') {
        this._authPending = false;
        this.clearPollTimer();
        storage.saveAuthStatus({ connected: true });
        this.setData({ authConnected: true });
        wx.showToast({ title: 'OneNote 已连接', icon: 'success' });
        return;
      }
      if (data.status === 'expired' || data.status === 'error' || data.status === 'no_pending') {
        this._authPending = false;
        this.clearPollTimer();
        wx.showToast({ title: data.status === 'expired' ? '设备码已过期，请重新授权' : '授权未完成，请重试', icon: 'none' });
        return;
      }
      if (data.status === 'slow_down') {
        this._pollInterval = Math.min((Number(this._pollInterval) || 5) + 5, 60);
      }
      this.schedulePoll();
    } catch (e) {
      if (!this._authPending || !this._visible) return;
      this._pollFailures = (this._pollFailures || 0) + 1;
      if (this._pollFailures >= 3) {
        this._authPending = false;
        wx.showToast({ title: '授权状态查询失败，请稍后重试', icon: 'none' });
        return;
      }
      this.schedulePoll();
    }
  },

  async onAuthTap() {
    if (this.data.authConnected) {
      wx.showModal({
        title: '重新授权',
        content: '确定要重新连接 OneNote 吗？',
        success: async (res) => {
          if (res.confirm) await this.startAuth();
        }
      });
    } else {
      await this.startAuth();
    }
  },

  async startAuth() {
    this._authPending = false;
    this._visible = true;
    this.clearPollTimer();
    this._pollFailures = 0;
    try {
      wx.showLoading({ title: '正在获取授权码...' });
      const data = await api.authDeviceCode();
      wx.hideLoading();

      if (!data || !data.userCode) {
        wx.showModal({
          title: '授权失败',
          content: '云函数返回数据异常，请确认 authDeviceCode 已部署且云环境 ID 正确。',
          showCancel: false
        });
        return;
      }

      this._authPending = true;
      this._pollInterval = Number(data.interval) || 5;
      this._authDeadline = Date.now() + (Number(data.expiresIn) || 600) * 1000;
      wx.showModal({
        title: '请在浏览器中授权',
        content: '设备码：' + data.userCode + '\n\n请在浏览器打开：' + data.verificationUrl + '\n完成授权后返回本页，应用会自动确认。',
        confirmText: '复制设备码',
        success: (res) => {
          if (res.confirm) wx.setClipboardData({ data: data.userCode });
        },
        complete: () => {
          this.schedulePoll();
        }
      });
    } catch (e) {
      wx.hideLoading();
      const errMsg = e.message || (e.errMsg ? e.errMsg : '授权请求失败');
      wx.showModal({
        title: '授权请求失败',
        content: errMsg + '\n\n请确认 authDeviceCode 已部署、云环境 ID 正确且网络可用。',
        showCancel: false
      });
    }
  },

  onClearTap() {
    wx.showModal({
      title: '清空知识库',
      content: '确定要清空所有已同步的笔记数据吗？此操作还会清空本地问答记录，且不可恢复。',
      confirmText: '确认清空',
      confirmColor: '#fa5151',
      success: async (res) => {
        if (!res.confirm) return;
        try {
          await api.clearKnowledgeBase();
          storage.saveLastSync(null);
          storage.clearConversations();
          wx.showToast({ title: '已清空', icon: 'success' });
        } catch (e) {
          wx.showToast({ title: '操作失败', icon: 'none' });
        }
      }
    });
  },

  goPrivacy() {
    wx.navigateTo({ url: '/pages/privacy/privacy' });
  },

  goAdmin() {
    wx.navigateTo({ url: '/pages/admin/index/index' });
  },

  onAboutTap() {
    wx.showModal({
      title: '关于天工助手',
      content: '天工助手 v2.0.0\n\nOneNote 个人知识库问答 · 每日一言与收藏 · 基金追踪 · License 管理\n\n技术栈：微信小程序 + 微信云开发 + Supabase pgvector + Microsoft Graph（OneNote）+ DeepSeek Chat + OpenAI 兼容 Embedding（默认 OpenAI）\n\n首次使用请阅读隐私政策；云函数与第三方服务由部署者自行配置。',
      showCancel: false
    });
  }
});
