// miniprogram/utils/api.js
function callCloudFunction(name, data = {}) {
  return new Promise((resolve, reject) => {
    wx.cloud.callFunction({
      name,
      data,
      success: res => {
        if (res.result && res.result.code === 0) {
          resolve(res.result.data);
        } else {
          reject(new Error(res.result?.message || '请求失败'));
        }
      },
      fail: err => {
        reject(err);
      }
    });
  });
}

module.exports = {
  getNotebooks() {
    return callCloudFunction('getNotebooks');
  },

  getPages(notebookId, sectionId) {
    return callCloudFunction('getPages', { notebookId, sectionId });
  },

  getPageDetail(pageId) {
    return callCloudFunction('getPageDetail', { pageId });
  },

  syncNotes(notebookIds = null) {
    const data = {};
    if (Array.isArray(notebookIds)) {
      data.notebookIds = notebookIds;
    }
    return callCloudFunction('syncNotes', data);
  },

  getSyncLogs(limit = 20) {
    return callCloudFunction('getSyncLogs', { limit });
  },

  askQuestion(question, conversationId = null, history = []) {
    const data = { question };
    if (conversationId) data.conversationId = conversationId;
    if (Array.isArray(history) && history.length > 0) data.history = history;
    return callCloudFunction('askQuestion', data);
  },

  authDeviceCode() {
    return callCloudFunction('authDeviceCode');
  },

  authPollToken() {
    return callCloudFunction('authPollToken');
  },

  clearKnowledgeBase() {
    return callCloudFunction('clearKnowledgeBase');
  },

  getKnowledgeBaseStats() {
    return callCloudFunction('getKnowledgeBaseStats');
  }
};
