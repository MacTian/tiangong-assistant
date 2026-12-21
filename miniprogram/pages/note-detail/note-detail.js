// miniprogram/pages/note-detail/note-detail.js
const api = require('../../utils/api');
const { formatDate } = require('../../utils/format');

Page({
  data: {
    loading: true,
    pageDetailMode: false,
    sectionId: '',
    notebookId: '',
    sectionName: '',
    notebookName: '',
    pages: [],
    currentPage: null
  },

  onLoad(options) {
    this.setData({
      sectionId: decodeURIComponent(options.sectionId || ''),
      notebookId: decodeURIComponent(options.notebookId || ''),
      sectionName: decodeURIComponent(options.sectionName || ''),
      notebookName: decodeURIComponent(options.notebookName || '')
    });
    this.loadPages();
  },

  async loadPages() {
    this.setData({ loading: true });
    try {
      const data = await api.getPages(this.data.notebookId, this.data.sectionId);
      const pages = (data.pages || []).map(p => ({
        ...p,
        modifiedDate: formatDate(p.modifiedAt)
      }));
      this.setData({ pages, loading: false });
    } catch (e) {
      this.setData({ loading: false });
      wx.showToast({ title: '加载失败', icon: 'none' });
    }
  },

  async onPageTap(e) {
    const pageId = e.currentTarget.dataset.pageid;
    const title = e.currentTarget.dataset.title;
    try {
      const data = await api.getPageDetail(pageId);
      this.setData({
        pageDetailMode: true,
        currentPage: {
          title: data.title || title,
          textContent: data.textContent || '（无文本内容）',
          attachments: data.attachments || [],
          modifiedDate: formatDate(data.modifiedAt || data.lastModified),
          oneNoteUrl: data.oneNoteUrl || ''
        }
      });
      wx.setNavigationBarTitle({ title: data.title || title });
    } catch (err) {
      wx.showToast({ title: '加载失败', icon: 'none' });
    }
  },

  onAttachmentTap(e) {
    const url = e.currentTarget.dataset.url;
    wx.setClipboardData({
      data: url,
      success() {
        wx.showToast({ title: '链接已复制', icon: 'success' });
      }
    });
  },

  openInOneNote() {
    const url = this.data.currentPage?.oneNoteUrl;
    if (url) {
      wx.setClipboardData({
        data: url,
        success() {
          wx.showToast({ title: 'OneNote 链接已复制', icon: 'success' });
        }
      });
    } else {
      wx.showToast({ title: '无法打开', icon: 'none' });
    }
  },

  onBackToList() {
    this.setData({ pageDetailMode: false });
    wx.setNavigationBarTitle({ title: this.data.sectionName || '笔记详情' });
  }
});
