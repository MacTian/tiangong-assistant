const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const path = require('node:path');
const { MemoryDb, createCloud, response, loadCloudFunction } = require('../helpers/fake-cloud.cjs');

const root = path.resolve(__dirname, '..', '..');
const envBackup = { ...process.env };

function tokenDocId(owner) {
  return crypto.createHash('sha256').update(`token:${owner}`).digest('hex').slice(0, 32);
}

function setup() {
  Object.assign(process.env, {
    SINGLE_USER_OPENID: 'owner-1',
    SUPABASE_URL: 'https://supabase.test',
    SUPABASE_SERVICE_KEY: 'service-key',
    OPENAI_API_KEY: 'embed-key',
    EMBEDDING_DIMENSIONS: '2',
    DEEPSEEK_API_KEY: 'deepseek-key',
    AZURE_CLIENT_ID: 'azure-client'
  });

  const state = {
    notebooks: [
      { id: 'nb-1', displayName: '工作笔记' },
      { id: 'nb-2', displayName: '生活笔记' }
    ],
    sections: [
      { id: 'sec-1', displayName: '授权系统', parentNotebook: { id: 'nb-1', displayName: '工作笔记' } },
      { id: 'sec-2', displayName: '日记', parentNotebook: { id: 'nb-2', displayName: '生活笔记' } }
    ],
    pages: {
      'sec-1': [
        { id: 'page-1', title: '安全设计', lastModifiedDateTime: '2026-12-20T00:00:00Z', links: { oneNoteWebUrl: { href: 'https://onenote.test/page-1' } } },
        { id: 'page-2', title: '长笔记', lastModifiedDateTime: '2026-12-20T00:00:00Z', links: { oneNoteWebUrl: { href: 'https://onenote.test/page-2' } } }
      ],
      'sec-2': [
        { id: 'page-3', title: '日记一', lastModifiedDateTime: '2026-12-20T00:00:00Z', links: { oneNoteWebUrl: { href: 'https://onenote.test/page-3' } } }
      ]
    },
    contents: {
      'page-1': '<h1>安全设计</h1><p>设备指纹绑定说明。</p>',
      'page-2': '<h1>长笔记</h1><p>' + '长'.repeat(600) + '</p>',
      'page-3': '<p>今天是晴天。</p>'
    },
    chunks: [],
    embedCalls: 0,
    failPage: null,
    graphCalls: []
  };

  const db = new MemoryDb({
    ms_graph_token: [{
      _id: tokenDocId('owner-1'),
      owner_openid: 'owner-1',
      accessToken: 'graph-token',
      refreshToken: 'refresh-token',
      expiresAt: new Date(Date.now() + 60 * 60 * 1000)
    }]
  });
  const cloud = createCloud({ openid: 'owner-1', db });

  function graphJson(value, nextLink) {
    return response({ json: nextLink ? { value, '@odata.nextLink': nextLink } : { value } });
  }

  async function fetchImpl(url, options = {}) {
    if (url.startsWith('https://graph.microsoft.com/v1.0/me/onenote/notebooks')) {
      state.graphCalls.push(url);
      return graphJson(state.notebooks);
    }
    if (url.startsWith('https://graph.microsoft.com/v1.0/me/onenote/sections?')) {
      state.graphCalls.push(url);
      return graphJson(state.sections);
    }
    if (url.includes('/me/onenote/notebooks/') && url.includes('/sections')) {
      state.graphCalls.push(url);
      const nbId = url.match(/notebooks\/([^/]+)\/sections/)[1];
      return graphJson(state.sections.filter((s) => s.parentNotebook.id === nbId));
    }
    const pagesMatch = url.match(/\/me\/onenote\/sections\/([^/]+)\/pages/);
    if (pagesMatch) {
      state.graphCalls.push(url);
      const pages = state.pages[pagesMatch[1]] || [];
      if (pagesMatch[1] === 'sec-1' && !url.includes('page=2')) {
        return graphJson(pages.slice(0, 1), 'https://graph.microsoft.com/v1.0/me/onenote/sections/sec-1/pages?page=2&$select=id,title,lastModifiedDateTime,createdDateTime,links');
      }
      return graphJson(url.includes('page=2') ? pages.slice(1) : pages);
    }
    const contentMatch = url.match(/\/me\/onenote\/pages\/([^/]+)\/content/);
    if (contentMatch) {
      state.graphCalls.push(url);
      const id = decodeURIComponent(contentMatch[1]);
      if (state.failPage === id) return response({ status: 503, text: 'temporary failure' });
      return response({ text: state.contents[id] || '' });
    }
    if (url === 'https://api.openai.com/v1/embeddings') {
      state.embedCalls++;
      assert.equal(JSON.parse(options.body).model, 'text-embedding-3-small');
      return response({ json: { data: [{ embedding: [0.1, 0.2] }] } });
    }
    if (url === 'https://supabase.test/rest/v1/rpc/replace_note_chunks') {
      const body = JSON.parse(options.body);
      state.chunks = state.chunks.filter((row) => !(row.owner_openid === body.p_owner && row.page_id === body.p_page_id));
      for (const row of body.p_chunks) {
        state.chunks.push({ ...row, owner_openid: body.p_owner, page_id: body.p_page_id });
      }
      return response({ json: body.p_chunks.length });
    }
    if (url.startsWith('https://supabase.test/rest/v1/note_chunks?owner_openid=eq.') && options.method === 'HEAD') {
      const count = state.chunks.length;
      return response({ status: 200, headers: { 'content-range': count ? `0-${count - 1}/${count}` : '*/0' } });
    }
    throw new Error('unexpected fetch in sync test: ' + url);
  }

  const previousFetch = global.fetch;
  global.fetch = fetchImpl;
  const fn = loadCloudFunction('cloudfunctions/syncNotes/index.js', cloud);
  return {
    state, db, cloud, fn,
    restore() { global.fetch = previousFetch; }
  };
}

test('syncNotes reads HTML, follows nextLink, replaces chunks atomically, stays incremental, and deletes stale pages', async () => {
  const env = setup();
  try {
    let result = await env.fn.main({});
    assert.equal(result.code, 0, result.message);
    assert.deepEqual(
      { added: result.data.added, updated: result.data.updated, deleted: result.data.deleted, errors: result.data.errors },
      { added: 3, updated: 0, deleted: 0, errors: 0 }
    );
    assert.equal(result.data.totalChunks, env.state.chunks.length);
    assert.equal(env.state.embedCalls, 4);
    assert.ok(env.state.graphCalls.some((url) => url.includes('page=2')));
    assert.ok(env.state.graphCalls.some((url) => /\/me\/onenote\/pages\/page-1\/content$/.test(url)));

    const page2Rows = env.state.chunks.filter((row) => row.page_id === 'page-2');
    assert.equal(page2Rows.length, 2);
    assert.deepEqual(page2Rows.map((row) => row.chunk_index).sort((a, b) => a - b), [0, 1]);
    assert.ok(page2Rows.every((row) => row.owner_openid === 'owner-1'));
    const meta = env.db.rows('note_metadata');
    assert.equal(meta.length, 3);
    assert.equal(meta.find((row) => row.page_id === 'page-1').page_url, 'https://onenote.test/page-1');
    assert.ok(meta.find((row) => row.page_id === 'page-2').text_content.length > 600);
    assert.equal(env.db.rows('sync_logs').at(-1).totalChunks, env.state.chunks.length);

    const logCountBefore = env.db.rows('sync_logs').length;
    result = await env.fn.main({});
    assert.equal(result.code, 0);
    assert.deepEqual(
      { added: result.data.added, updated: result.data.updated, deleted: result.data.deleted, errors: result.data.errors },
      { added: 0, updated: 0, deleted: 0, errors: 0 }
    );
    assert.equal(env.state.embedCalls, 4, 'unchanged pages must not be re-embedded');
    assert.equal(env.db.rows('sync_logs').length, logCountBefore + 1);

    env.state.pages['sec-1'][1].lastModifiedDateTime = '2026-12-21T01:00:00Z';
    env.state.contents['page-2'] = '<p>新内容</p>';
    result = await env.fn.main({});
    assert.equal(result.code, 0);
    assert.equal(result.data.updated, 1);
    assert.equal(result.data.added, 0);
    assert.equal(result.data.errors, 0);
    assert.equal(env.state.chunks.filter((row) => row.page_id === 'page-2').length, 1);
    assert.equal(env.db.rows('note_metadata').find((row) => row.page_id === 'page-2').text_content, '新内容');

    // A failed refresh must keep the previous vectors/metadata; it must not be
    // mistaken for a deleted OneNote page by the stale-page cleanup.
    env.state.pages['sec-1'][1].lastModifiedDateTime = '2026-12-21T02:00:00Z';
    env.state.contents['page-2'] = '<p>failing refresh</p>';
    env.state.failPage = 'page-2';
    result = await env.fn.main({});
    assert.equal(result.code, 0);
    assert.equal(result.data.errors, 1);
    assert.equal(env.state.chunks.filter((row) => row.page_id === 'page-2').length, 1);
    assert.equal(env.db.rows('note_metadata').find((row) => row.page_id === 'page-2').text_content, '新内容');
    env.state.failPage = null;

    env.state.pages['sec-2'] = [];
    result = await env.fn.main({});
    assert.equal(result.code, 0);
    assert.equal(result.data.deleted, 1);
    assert.equal(env.state.chunks.some((row) => row.page_id === 'page-3'), false);
    assert.equal(env.db.rows('note_metadata').some((row) => row.page_id === 'page-3'), false);
  } finally {
    env.restore();
    Object.assign(process.env, envBackup);
  }
});

test('syncNotes honours notebookIds, deletes a vanished selected notebook, and tolerates unknown ids', async () => {
  const env = setup();
  try {
    let result = await env.fn.main({ notebookIds: ['nb-1'] });
    assert.equal(result.code, 0, result.message);
    assert.equal(result.data.added, 2);
    assert.ok(env.db.rows('note_metadata').every((row) => row.notebook_id === 'nb-1'));
    assert.equal(env.state.chunks.some((row) => row.page_id === 'page-3'), false);
    assert.ok(!env.state.graphCalls.some((url) => url.includes('sec-2/pages')));

    // After a full sync, removing an entire notebook from OneNote must remove its
    // metadata/chunks when the client sends that now-vanished notebook id.
    result = await env.fn.main({});
    assert.equal(result.code, 0);
    assert.ok(env.db.rows('note_metadata').some((row) => row.notebook_id === 'nb-2'));
    env.state.notebooks = env.state.notebooks.filter((notebook) => notebook.id !== 'nb-2');
    env.state.sections = env.state.sections.filter((section) => section.parentNotebook.id !== 'nb-2');
    env.state.pages['sec-2'] = [];
    result = await env.fn.main({ notebookIds: ['nb-2'] });
    assert.equal(result.code, 0, result.message);
    assert.equal(result.data.deleted, 1);
    assert.equal(env.db.rows('note_metadata').some((row) => row.notebook_id === 'nb-2'), false);
    assert.equal(env.state.chunks.some((row) => row.page_id === 'page-3'), false);

    result = await env.fn.main({ notebookIds: ['nb-unknown'] });
    assert.equal(result.code, 0);
    assert.equal(result.data.errors, 0);
  } finally {
    env.restore();
    Object.assign(process.env, envBackup);
  }
}, { concurrency: false });
