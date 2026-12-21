// miniprogram/pages/chat/chat.js
const api = require('../../utils/api');
const storage = require('../../utils/storage');

function newMessageId(prefix) {
  return prefix + '-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 8);
}

function normalizeMessages(list) {
  return (Array.isArray(list) ? list : []).map(message => ({
    ...message,
    id: message.id || newMessageId(message.role === 'assistant' ? 'a' : 'u')
  }));
}

Page({
  data: {
    messages: [],
    inputText: '',
    canSend: false,
    loading: false,
    scrollToId: '',
    conversationId: null
  },

  onLoad(options) {
    const convId = options && options.id;
    this.data.conversationId = convId;
    this._inFlight = false;
    this._unloaded = false;

    const conv = storage.getConversation(convId);
    if (conv && Array.isArray(conv.messages) && conv.messages.length > 0) {
      const messages = normalizeMessages(conv.messages);
      this.setData({ messages });
      const last = messages[messages.length - 1];
      if (last && last.role === 'user') {
        // Recover a question that was persisted just before leaving the page.
        this.doAsk(last.content, this.buildHistory(messages.slice(0, -1)));
      }
    }
  },

  onUnload() {
    this._unloaded = true;
  },

  onInputChange(e) {
    const value = e.detail.value;
    this.setData({ inputText: value, canSend: value.trim().length > 0 });
  },

  buildHistory(messages) {
    return (messages || [])
      .filter(message => message && !message.pending && (message.role === 'user' || message.role === 'assistant') && message.content)
      .slice(-8)
      .map(message => ({ role: message.role, content: String(message.content).slice(0, 2000) }));
  },

  onSend() {
    const text = this.data.inputText.trim();
    if (!text || this.data.loading || this._inFlight) return;

    const history = this.buildHistory(this.data.messages);
    const userMsg = {
      id: newMessageId('u'),
      role: 'user',
      content: text,
      time: new Date().toISOString()
    };
    const messages = [...this.data.messages, userMsg];
    this.setData({
      messages,
      inputText: '',
      canSend: false,
      loading: true
    });
    this.saveMessages(messages);
    this.doAsk(text, history);
  },

  async doAsk(question, history) {
    if (this._inFlight) return;
    this._inFlight = true;
    const loadingMsg = {
      id: newMessageId('loading'),
      role: 'assistant',
      content: '',
      pending: true,
      time: new Date().toISOString()
    };
    const messages = [...this.data.messages, loadingMsg];
    this.setData({ messages, loading: true });

    try {
      const result = await api.askQuestion(question, this.data.conversationId, history || []);
      if (this._unloaded) return;
      const current = this.data.messages;
      if (!current.some(message => message.id === loadingMsg.id)) return;
      const aiMsg = {
        id: newMessageId('a'),
        role: 'assistant',
        content: result.answer || '抱歉，我没有找到相关信息。',
        sources: result.sources || [],
        time: new Date().toISOString()
      };
      const finalMessages = current.map(message => message.id === loadingMsg.id ? aiMsg : message);
      this.setData({
        messages: finalMessages,
        loading: false,
        scrollToId: 'msg-' + aiMsg.id
      });
      this.saveMessages(finalMessages);
    } catch (e) {
      if (this._unloaded) return;
      const current = this.data.messages;
      if (!current.some(message => message.id === loadingMsg.id)) return;
      const errorMsg = {
        id: loadingMsg.id,
        role: 'assistant',
        content: '请求失败，请稍后重试。',
        error: true,
        retryQuestion: question,
        time: new Date().toISOString()
      };
      const finalMessages = current.map(message => message.id === loadingMsg.id ? errorMsg : message);
      this.setData({ messages: finalMessages, loading: false });
      this.saveMessages(finalMessages);
    } finally {
      this._inFlight = false;
      if (!this._unloaded) this.setData({ loading: false });
    }
  },

  onRetry(e) {
    const index = Number(e.currentTarget.dataset.index);
    const messages = this.data.messages;
    const failed = messages[index];
    if (!failed || !failed.retryQuestion || this._inFlight || this.data.loading) return;
    if (index !== messages.length - 1) return;
    const userIndex = messages.slice(0, index).map(message => message.role).lastIndexOf('user');
    const history = userIndex >= 0 ? this.buildHistory(messages.slice(0, userIndex)) : [];
    const remaining = messages.filter((message, i) => i !== index);
    this.setData({ messages: remaining });
    this.saveMessages(remaining);
    this.doAsk(failed.retryQuestion, history);
  },

  saveMessages(messages) {
    const conv = storage.getConversation(this.data.conversationId) || {
      id: this.data.conversationId,
      messages: [],
      createdAt: new Date().toISOString()
    };
    conv.messages = messages;
    conv.updatedAt = new Date().toISOString();
    storage.saveConversation(conv);
  },

  onFeedback(e) {
    const index = Number(e.currentTarget.dataset.index);
    const value = Number(e.currentTarget.dataset.value);
    if (value !== 1 && value !== -1) return;
    if (!this.data.messages[index]) return;
    const messages = this.data.messages.map((message, i) => i === index ? { ...message, feedback: value } : message);
    this.setData({ messages });
    this.saveMessages(messages);
  },

  onSourceTap(e) {
    const url = e.currentTarget.dataset.url;
    if (url) {
      wx.setClipboardData({
        data: url,
        success() {
          wx.showToast({ title: '链接已复制', icon: 'success' });
        }
      });
    }
  }
});
