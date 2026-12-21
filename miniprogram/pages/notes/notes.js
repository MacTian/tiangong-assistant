// miniprogram/pages/notes/notes.js
const api = require('../../utils/api');

Page({
  data: {
    loading: true,
    notebooks: []
  },

  onShow() {
    return this.loadNotebooks();
  },

  async loadNotebooks() {
    this.setData({ loading: true });
    try {
      const data = await api.getNotebooks();
      const notebooks = (data.notebooks || []).map(nb => ({
        ...nb,
        expanded: false,
        sections: nb.sections || []
      }));
      this.setData({ notebooks, loading: false });
    } catch (e) {
      this.setData({ loading: false });
      wx.showToast({ title: '加载失败', icon: 'none' });
    }
  },

  toggleNotebook(e) {
    const idx = e.currentTarget.dataset.index;
    const key = 'notebooks[' + idx + '].expanded';
    this.setData({ [key]: !this.data.notebooks[idx].expanded });
  },

  onSectionTap(e) {
    const { sectionid, notebookid, sectionname, notebookname } = e.currentTarget.dataset;
    wx.navigateTo({
      url: '/pages/note-detail/note-detail'
        + '?notebookId=' + encodeURIComponent(notebookid)
        + '&sectionId=' + encodeURIComponent(sectionid)
        + '&sectionName=' + encodeURIComponent(sectionname)
        + '&notebookName=' + encodeURIComponent(notebookname)
    });
  }
});
