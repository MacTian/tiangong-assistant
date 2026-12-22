const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { root, loadPage, flush, deferred } = require('../helpers/page-harness.cjs');

function memoryStorage(initial = {}) {
  const store = new Map(Object.entries(initial));
  return {
    store,
    getLastSync() { return store.get('lastSync') || null; },
    saveLastSync(value) { if (value === null || value === undefined) store.delete('lastSync'); else store.set('lastSync', value); },
    getAuthStatus() { return store.get('authStatus') || { connected: false }; },
    saveAuthStatus(value) { store.set('authStatus', value); },
    getConversations() { return store.get('conversations') || []; },
    getConversation(id) { return (store.get('conversations') || []).find((item) => item.id === id) || null; },
    saveConversation(conversation) { store.set('conversations', [conversation]); },
    clearConversations() { store.delete('conversations'); }
  };
}

test('notes page keeps server sections and navigates with real ids', async () => {
  let pageCalls = 0;
  const api = {
    async getNotebooks() {
      return { notebooks: [{ id: 'nb-1', name: '工作笔记', pageCount: 2, sections: [{ id: 'sec-1', name: '授权系统', pageCount: 2 }] }] };
    },
    async getPages() { pageCalls++; return { pages: [] }; }
  };
  const page = loadPage('pages/notes/notes.js', { modules: { '../../utils/api': api } });
  await page.onShow();
  assert.equal(page.data.notebooks[0].sections.length, 1);
  assert.equal(page.data.notebooks[0].sections[0].id, 'sec-1');
  assert.equal(page.data.notebooks[0].expanded, false);
  page.toggleNotebook({ currentTarget: { dataset: { index: 0 } } });
  assert.equal(page.data.notebooks[0].expanded, true);
  assert.equal(pageCalls, 0, 'toggle should not call getPages to load sections');
  page.onSectionTap({ currentTarget: { dataset: { sectionid: 'sec-1', sectionname: '授权系统', notebookid: 'nb-1', notebookname: '工作笔记' } } });
  assert.match(page.__logs.navigation[0], /^\/pages\/note-detail\/note-detail\?/);
  assert.match(page.__logs.navigation[0], /notebookId=nb-1/);
  assert.match(page.__logs.navigation[0], /sectionId=sec-1/);
});

test('note-detail uses the unified page DTO and date field', async () => {
  const pageCalls = [];
  const api = {
    async getPages(notebookId, sectionId) {
      pageCalls.push([notebookId, sectionId]);
      return { pages: [{ id: 'p1', title: '安全设计', modifiedAt: '2026-12-20T00:00:00Z' }] };
    },
    async getPageDetail(id) {
      pageCalls.push(['detail', id]);
      return { id, title: '安全设计', textContent: '正文', attachments: [], modifiedAt: '2026-12-20T00:00:00Z', oneNoteUrl: 'https://onenote.test/p1' };
    }
  };
  const page = loadPage('pages/note-detail/note-detail.js', { modules: { '../../utils/api': api } });
  page.setData({ notebookId: 'nb-1', sectionId: 'sec-1', notebookName: '工作笔记', sectionName: '授权系统' });
  await page.loadPages();
  assert.deepEqual(pageCalls[0], ['nb-1', 'sec-1']);
  assert.equal(page.data.pages[0].id, 'p1');
  assert.notEqual(page.data.pages[0].modifiedDate, '未知');
  await page.onPageTap({ currentTarget: { dataset: { pageid: 'p1', title: '安全设计' } } });
  assert.deepEqual(pageCalls[1], ['detail', 'p1']);
  assert.equal(page.data.currentPage.oneNoteUrl, 'https://onenote.test/p1');
  assert.equal(page.data.pageDetailMode, true);

  const encoded = loadPage('pages/note-detail/note-detail.js', { modules: { '../../utils/api': api } });
  encoded.onLoad({ notebookId: encodeURIComponent('nb/with slash'), sectionId: encodeURIComponent('sec+id'), sectionName: encodeURIComponent('分区'), notebookName: encodeURIComponent('笔记本') });
  await flush();
  assert.deepEqual(pageCalls.at(-1), ['nb/with slash', 'sec+id']);
  assert.equal(encoded.data.sectionName, '分区');
});

test('sync page preserves scope choices and treats partial results as failure', async () => {
  const storage = memoryStorage();
  let syncArgs = null;
  let syncResult = { added: 1, updated: 0, deleted: 0, errors: 1, status: 'partial' };
  const api = {
    async getSyncLogs() { return { logs: [] }; },
    async getNotebooks() {
      return { notebooks: [{ id: 'nb-1', name: '一', pageCount: 1, sections: [] }, { id: 'nb-2', name: '二', pageCount: 1, sections: [] }] };
    },
    async syncNotes(ids) { syncArgs = ids; return syncResult; }
  };
  const page = loadPage('pages/sync/sync.js', { modules: { '../../utils/api': api, '../../utils/storage': storage } });
  await page.loadData();
  assert.deepEqual(page.data.notebooks.map((nb) => nb.syncEnabled), [true, true]);
  page.toggleNotebook({ currentTarget: { dataset: { index: 1 } } });
  assert.equal(page.data.notebooks[1].syncEnabled, false);
  await page.loadData();
  assert.equal(page.data.notebooks[1].syncEnabled, false, 'reload must not reset user selection');
  await page.onSyncTap();
  assert.deepEqual(syncArgs, ['nb-1']);
  assert.equal(storage.getLastSync(), null, 'partial sync must not update successful lastSync');
  assert.ok(page.__logs.modals.some((entry) => /部分|失败|错误/.test(entry.title + entry.content)));
  assert.ok(!page.__logs.toasts.some((entry) => entry.title === '同步完成'));

  syncResult = { added: 1, updated: 0, deleted: 0, errors: 0, status: 'success' };
  page.__logs.modals.length = 0;
  await page.onSyncTap();
  assert.ok(storage.getLastSync() instanceof Date || typeof storage.getLastSync() === 'string');
  assert.ok(page.__logs.toasts.some((entry) => entry.title === '同步完成'));
});

test('sync page can bootstrap from an empty notebook list after first auth or clear', async () => {
  const storage = memoryStorage();
  const calls = [];
  let notebooks = [];
  const api = {
    async getSyncLogs() { return { logs: [] }; },
    async getNotebooks() { return { notebooks }; },
    async syncNotes(ids) { calls.push(ids); notebooks = [{ id: 'nb-1', name: '第一次同步后出现', pageCount: 2, sections: [] }]; return { added: 2, updated: 0, deleted: 0, errors: 0, status: 'success' }; }
  };
  const page = loadPage('pages/sync/sync.js', { modules: { '../../utils/api': api, '../../utils/storage': storage } });
  await page.loadData();
  assert.equal(page.data.notebooks.length, 0);
  await page.onSyncTap();
  assert.equal(calls.length, 1);
  assert.equal(calls[0], undefined, 'empty list must trigger a full sync without notebookIds');
  assert.equal(page.data.notebooks.length, 1);
  assert.ok(storage.getLastSync());
});

test('index shows stats/recent questions after onShow and exposes tool shortcuts', async () => {
  const storage = memoryStorage({
    lastSync: '2026-12-21T00:00:00Z',
    authStatus: { connected: true },
    conversations: [{ id: 'c1', messages: [{ role: 'user', content: 'Q1' }], updatedAt: '2026-12-21T00:00:00Z' }]
  });
  const api = { async getKnowledgeBaseStats() { return { totalChunks: 42 }; } };
  const page = loadPage('pages/index/index.js', { modules: { '../../utils/api': api, '../../utils/storage': storage } });
  await page.onShow();
  assert.equal(page.data.stats.totalChunks, 42);
  assert.equal(page.data.recentQuestions.length, 1);
  for (const method of ['goQuote', 'goFavorites', 'goFinance', 'goAdmin']) {
    assert.equal(typeof page[method], 'function', `${method} shortcut missing`);
    page[method]();
  }
  assert.equal(page.__logs.navigation.length, 4);
});

test('chat is single-flight and replaces the pending placeholder by stable id', async () => {
  const storage = memoryStorage({ conversations: [{ id: 'c1', messages: [{ role: 'user', content: 'Q1', time: '2026-12-21T00:00:00Z' }], updatedAt: '2026-12-21T00:00:00Z' }] });
  const asks = [];
  const api = {
    askQuestion(question, conversationId, previous) {
      const pending = deferred();
      asks.push({ question, conversationId, history: previous, pending });
      return pending.promise;
    }
  };
  const page = loadPage('pages/chat/chat.js', { modules: { '../../utils/api': api, '../../utils/storage': storage } });
  page.onLoad({ id: 'c1' });
  await flush();
  assert.equal(asks.length, 1);
  assert.equal(page.data.loading, true);
  assert.equal(page.data.messages.at(-1).role, 'assistant');
  page.onInputChange({ detail: { value: 'Q2' } });
  assert.equal(page.data.canSend, true);
  const chatWxml = fs.readFileSync(path.join(root, 'miniprogram/pages/chat/chat.wxml'), 'utf8');
  assert.doesNotMatch(chatWxml, /inputText\.trim\(\)/, 'WXML must not rely on method calls in mustache expressions');
  assert.match(chatWxml, /canSend/);
  page.onSend();
  assert.equal(asks.length, 1, 'second question must be rejected while the first request is pending');
  assert.equal(page.data.inputText, 'Q2');

  asks[0].pending.resolve({ answer: 'A1', sources: [{ page_title: '来源' }] });
  await flush();
  await flush();
  assert.equal(page.data.loading, false);
  assert.deepEqual(Array.from(page.data.messages, (message) => message.content), ['Q1', 'A1']);
  assert.ok(page.data.messages.every((message) => typeof message.id === 'string' && message.id));
  assert.equal(page.data.messages.at(-1).sources.length, 1);

  page.onSend();
  await flush();
  assert.equal(page.data.canSend, false);
  assert.equal(asks.length, 2);
  assert.equal(asks[1].question, 'Q2');
  assert.deepEqual(Array.from(asks[1].history, (message) => message.content), ['Q1', 'A1']);
  asks[1].pending.resolve({ answer: 'A2', sources: [] });
  await flush();
  await flush();
  assert.deepEqual(Array.from(page.data.messages, (message) => message.content), ['Q1', 'A1', 'Q2', 'A2']);
  assert.equal(page.data.loading, false);

  page.onFeedback({ currentTarget: { dataset: { index: 1, value: '1' } } });
  assert.equal(page.data.messages[1].feedback, 1);
  assert.equal(storage.getConversation('c1').messages[1].feedback, 1);

  const wxml = fs.readFileSync(path.join(root, 'miniprogram/pages/chat/chat.wxml'), 'utf8');
  assert.match(wxml, /wx:key="id"/);
  assert.match(wxml, /id="msg-\{\{item\.id\}\}"/);
  assert.match(wxml, /bindtap="onRetry"/);
});

test('chat resumes a persisted trailing user question and restores prior context', async () => {
  const storage = memoryStorage({ conversations: [{
    id: 'c1',
    messages: [
      { role: 'user', content: 'Q1', time: '2026-12-21T00:00:00Z' },
      { role: 'assistant', content: 'A1', time: '2026-12-21T00:01:00Z' },
      { role: 'user', content: 'Q2', time: '2026-12-21T00:02:00Z' }
    ],
    updatedAt: '2026-12-21T00:02:00Z'
  }] });
  const asks = [];
  const api = {
    askQuestion(question, conversationId, history) {
      const pending = deferred();
      asks.push({ question, conversationId, history, pending });
      return pending.promise;
    }
  };
  const page = loadPage('pages/chat/chat.js', { modules: { '../../utils/api': api, '../../utils/storage': storage } });
  page.onLoad({ id: 'c1' });
  await flush();
  assert.equal(asks.length, 1);
  assert.equal(asks[0].question, 'Q2');
  assert.deepEqual(Array.from(asks[0].history, (message) => message.content), ['Q1', 'A1']);
  asks[0].pending.resolve({ answer: 'A2', sources: [] });
  await flush();
  await flush();
  assert.equal(page.data.messages.at(-1).content, 'A2');
  assert.equal(storage.getConversation('c1').messages.at(-1).content, 'A2');
});

test('chat failure keeps the question, offers retry, and does not persist a pending placeholder', async () => {
  const storage = memoryStorage({ conversations: [{ id: 'c1', messages: [{ role: 'user', content: 'Q1', time: '2026-12-21T00:00:00Z' }], updatedAt: '2026-12-21T00:00:00Z' }] });
  let attempt = 0;
  const api = {
    async askQuestion() {
      attempt++;
      if (attempt === 1) throw new Error('network');
      return { answer: 'A1', sources: [] };
    }
  };
  const page = loadPage('pages/chat/chat.js', { modules: { '../../utils/api': api, '../../utils/storage': storage } });
  page.onLoad({ id: 'c1' });
  await flush();
  await flush();
  const failed = page.data.messages.at(-1);
  assert.equal(failed.error, true);
  assert.equal(failed.retryQuestion, 'Q1');
  assert.equal(page.data.loading, false);
  assert.equal(storage.getConversation('c1').messages.some((message) => message.pending), false);
  page.onRetry({ currentTarget: { dataset: { index: page.data.messages.length - 1 } } });
  await flush();
  await flush();
  assert.equal(attempt, 2);
  assert.equal(page.data.messages.at(-1).content, 'A1');
  assert.equal(page.data.messages.at(-1).error, undefined);
});

test('settings completes OneNote auth polling and clears local conversations with the knowledge base', async () => {
  const storage = memoryStorage({ conversations: [{ id: 'c1', messages: [] }], lastSync: '2026-12-21T00:00:00Z' });
  let pollCalls = 0;
  let clearCalls = 0;
  const api = {
    async authDeviceCode() {
      return { userCode: 'CODE', verificationUrl: 'https://microsoft.com/devicelogin', interval: 1, expiresIn: 600 };
    },
    async authPollToken() {
      pollCalls++;
      return { status: 'authorized' };
    },
    async clearKnowledgeBase() { clearCalls++; return null; }
  };
  const page = loadPage('pages/settings/settings.js', {
    modules: { '../../utils/api': api, '../../utils/storage': storage },
    wx: {
      showModal(options) {
        page.__logs.modals.push(options);
        if (options.complete) options.complete();
        if (options.success && /清空知识库/.test(options.title)) options.success({ confirm: true });
      }
    }
  });
  await page.startAuth();
  assert.equal(pollCalls, 0, 'should not poll before the device-code modal is dismissed');
  assert.equal(page._authPending, true);
  page.clearPollTimer();
  await page.pollAuth();
  assert.equal(pollCalls, 1);
  assert.equal(page.data.authConnected, true);
  assert.equal(storage.getAuthStatus().connected, true);
  assert.equal(page.__logs.toasts.some((entry) => entry.title === 'OneNote 已连接'), true);

  page.onClearTap();
  await flush();
  await flush();
  assert.equal(clearCalls, 1);
  assert.equal(storage.getLastSync(), null);
  assert.equal(storage.getConversations().length, 0);
});

test('settings does not reschedule auth polling after the page was hidden mid-request', async () => {
  const storage = memoryStorage();
  const poll = deferred();
  let pollCalls = 0;
  const api = {
    async authDeviceCode() {
      return { userCode: 'CODE', verificationUrl: 'https://microsoft.com/devicelogin', interval: 5, expiresIn: 600 };
    },
    async authPollToken() { pollCalls++; return poll.promise; }
  };
  const page = loadPage('pages/settings/settings.js', {
    modules: { '../../utils/api': api, '../../utils/storage': storage },
    wx: {
      showModal(options) {
        page.__logs.modals.push(options);
        if (options.complete) options.complete();
      }
    }
  });
  page.onShow();
  await page.startAuth();
  page.clearPollTimer();
  const result = page.pollAuth();
  page.onHide();
  poll.resolve({ status: 'pending' });
  await result;
  assert.equal(pollCalls, 1);
  assert.equal(page._pollTimer, null, 'hidden page must not schedule another poll');
  assert.equal(storage.getAuthStatus().connected, false);
  page.onShow();
  assert.ok(page._pollTimer, 'coming back should resume polling');
  page.onUnload();
});

test('the About modal is synchronized with the unified v2 feature set and stack', () => {
  const page = loadPage('pages/settings/settings.js', {
    modules: { '../../utils/api': {}, '../../utils/storage': {} }
  });
  page.onAboutTap();
  const content = page.__logs.modals.at(-1).content;
  for (const keyword of ['v2.0.0', 'OneNote', '每日一言', '基金', 'License', 'Microsoft Graph', 'Supabase pgvector', 'OpenAI', 'DeepSeek']) {
    assert.ok(content.includes(keyword), `About modal missing ${keyword}`);
  }
});
