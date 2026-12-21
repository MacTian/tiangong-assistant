// miniprogram/pages/sync/sync.js
const api = require('../../utils/api');
const storage = require('../../utils/storage');
const { formatDate, formatTime } = require('../../utils/format');

const DISABLED_KEY = 'syncDisabledNotebookIds';

Page({
  data: {
    syncing: false,
    lastSyncTime: '',
    notebooks: [],
    logs: []
  },

  onShow() {
    return this.loadData();
  },

  getDisabledIds() {
    const stored = wx.getStorageSync(DISABLED_KEY);
    return Array.isArray(stored) ? stored : [];
  },

  async loadData() {
    const sequence = (this._loadSequence || 0) + 1;
    this._loadSequence = sequence;
    const lastSync = storage.getLastSync();
    this.setData({
      lastSyncTime: lastSync ? (formatDate(lastSync) + ' ' + formatTime(lastSync)) : ''
    });

    try {
      const data = await api.getSyncLogs(20);
      if (sequence !== this._loadSequence) return;
      const logs = (data.logs || []).map(l => ({
        ...l,
        time: l.syncTime ? (formatDate(l.syncTime) + ' ' + formatTime(l.syncTime)) : ''
      }));
      this.setData({ logs });
    } catch (e) {
      // Keep the last visible log list rather than hiding a sync error behind an empty screen.
    }

    try {
      const nbData = await api.getNotebooks();
      if (sequence !== this._loadSequence) return;
      const disabledIds = this.getDisabledIds();
      const notebooks = (nbData.notebooks || []).map(nb => ({
        ...nb,
        syncEnabled: !disabledIds.includes(nb.id)
      }));
      this.setData({ notebooks });
    } catch (e) {
      // The next onShow retries. A sync tap below will explain that no notebooks are loaded.
    }
  },

  async onSyncTap() {
    if (this.data.syncing) return;
    const selected = this.data.notebooks.filter(nb => nb.syncEnabled);
    const hasNotebooks = this.data.notebooks.length > 0;
    if (hasNotebooks && selected.length === 0) {
      wx.showToast({ title: '请至少选择一个笔记本', icon: 'none' });
      return;
    }

    this.setData({ syncing: true });
    try {
      // A brand-new or cleared knowledge base has no metadata yet, so the
      // notebook list is empty. Fall back to a full sync so the user is not
      // trapped until somehow metadata appears.
      const result = hasNotebooks ? await api.syncNotes(selected.map(nb => nb.id)) : await api.syncNotes();
      if (result && result.errors > 0) {
        wx.showModal({
          title: '同步部分完成',
          content: `新增 ${result.added || 0} 篇，更新 ${result.updated || 0} 篇，删除 ${result.deleted || 0} 篇，${result.errors} 个错误。请查看同步日志后重试。`,
          showCancel: false
        });
      } else {
        storage.saveLastSync(new Date().toISOString());
        wx.showToast({ title: '同步完成', icon: 'success' });
      }
      await this.loadData();
    } catch (e) {
      wx.showToast({ title: e.message || '同步失败', icon: 'none' });
    } finally {
      this.setData({ syncing: false });
    }
  },

  toggleNotebook(e) {
    const idx = e.currentTarget.dataset.index;
    const key = 'notebooks[' + idx + '].syncEnabled';
    this.setData({ [key]: !this.data.notebooks[idx].syncEnabled });
    const disabledIds = this.data.notebooks.filter(nb => !nb.syncEnabled).map(nb => nb.id);
    wx.setStorageSync(DISABLED_KEY, disabledIds);
  }
});
