const test = require('node:test');
const assert = require('node:assert/strict');
const { MemoryDb, createCloud, loadCloudFunction, response } = require('../helpers/fake-cloud.cjs');

const envBackup = { ...process.env };

function setup(seed) {
  Object.assign(process.env, {
    SINGLE_USER_OPENID: 'owner-1',
    SUPABASE_URL: 'https://supabase.test',
    SUPABASE_SERVICE_KEY: 'service-key'
  });
  const db = new MemoryDb(seed);
  const cloud = createCloud({ openid: 'owner-1', db });
  return { db, cloud };
}

test('getNotebooks/getPages/getPageDetail serve full owner-scoped DTOs across more than 100 rows', async () => {
  const metadata = [];
  for (let index = 0; index < 105; index++) {
    metadata.push({
      _id: 'meta-' + index,
      owner_openid: 'owner-1',
      page_id: 'page-' + index,
      notebook_id: 'nb-1',
      notebook: '工作笔记',
      section_id: index < 52 ? 'sec-1' : 'sec-2',
      section: index < 52 ? '授权系统' : '流程',
      title: '标题 ' + index,
      text_content: '正文 ' + index,
      modified_at: `2026-12-${String((index % 20) + 1).padStart(2, '0')}T00:00:00Z`,
      page_url: 'https://onenote.test/page-' + index,
      chunk_count: 1,
      sync_version: 2
    });
  }
  metadata.push({
    _id: 'other', owner_openid: 'other-owner', page_id: 'other-page',
    notebook_id: 'nb-x', notebook: '别人的笔记', section_id: 'sec-x', section: '隐私', title: '不应出现'
  });
  const { db, cloud } = setup({ note_metadata: metadata });
  const notebooks = loadCloudFunction('cloudfunctions/getNotebooks/index.js', cloud);
  const pages = loadCloudFunction('cloudfunctions/getPages/index.js', cloud);
  const detail = loadCloudFunction('cloudfunctions/getPageDetail/index.js', cloud);

  let result = await notebooks.main({});
  assert.equal(result.code, 0);
  const nb = result.data.notebooks.find((item) => item.id === 'nb-1');
  assert.equal(nb.pageCount, 105);
  assert.equal(nb.sections.find((item) => item.id === 'sec-1').pageCount, 52);
  assert.equal(nb.sections.find((item) => item.id === 'sec-2').pageCount, 53);
  assert.ok(!result.data.notebooks.some((item) => item.id === 'nb-x'));

  result = await pages.main({ notebookId: 'nb-1', sectionId: 'sec-2' });
  assert.equal(result.code, 0);
  assert.equal(result.data.pages.length, 53);
  assert.ok(result.data.pages.every((page) => page.id.startsWith('page-')));
  assert.ok(result.data.pages.every((page) => typeof page.modifiedAt === 'string' && page.modifiedAt.length > 0));
  assert.equal((await pages.main({})).code, 400);

  result = await detail.main({ pageId: 'page-104' });
  assert.equal(result.code, 0);
  assert.equal(result.data.id, 'page-104');
  assert.equal(result.data.textContent, '正文 104');
  assert.equal(result.data.modifiedAt, '2026-12-05T00:00:00Z');
  assert.equal(result.data.oneNoteUrl, 'https://onenote.test/page-104');
  assert.equal((await detail.main({ pageId: 'other-page' })).code, 404);

  const otherCloud = createCloud({ openid: 'another-wechat-user', db });
  const denied = await loadCloudFunction('cloudfunctions/getNotebooks/index.js', otherCloud).main({});
  assert.equal(denied.code, 403);
});

test('getSyncLogs returns newest owner logs and totalChunks without an orderBy index', async () => {
  const { cloud } = setup({
    sync_logs: [
      { _id: 'log-a', owner_openid: 'owner-1', syncTime: new Date('2026-12-20T00:00:00Z'), totalChunks: 12, status: 'success' },
      { _id: 'log-b', owner_openid: 'owner-1', syncTime: new Date('2026-12-21T00:00:00Z'), totalChunks: 18, status: 'success' },
      { _id: 'log-other', owner_openid: 'other-owner', syncTime: new Date('2026-12-22T00:00:00Z'), totalChunks: 999 }
    ]
  });
  const fn = loadCloudFunction('cloudfunctions/getSyncLogs/index.js', cloud);
  const result = await fn.main({ limit: 1 });
  assert.equal(result.code, 0);
  assert.equal(result.data.logs.length, 1);
  assert.equal(result.data.logs[0]._id, 'log-b');
  assert.equal(result.data.totalChunks, 18);
});

test('clearKnowledgeBase checks Supabase and clears only the owner using bounded pagination', async () => {
  const metadata = Array.from({ length: 130 }, (_, i) => ({ _id: 'm' + i, owner_openid: 'owner-1', page_id: 'p' + i }));
  metadata.push({ _id: 'other-meta', owner_openid: 'other-owner', page_id: 'other' });
  const logs = [
    { _id: 'mine', owner_openid: 'owner-1', syncTime: new Date() },
    { _id: 'other-log', owner_openid: 'other-owner', syncTime: new Date() }
  ];
  const { db, cloud } = setup({ note_metadata: metadata, sync_logs: logs });
  const originalFetch = global.fetch;
  const deletes = [];
  global.fetch = async (url, options) => {
    deletes.push({ url, options });
    return response({ status: 204 });
  };
  try {
    const fn = loadCloudFunction('cloudfunctions/clearKnowledgeBase/index.js', cloud);
    const result = await fn.main({});
    assert.equal(result.code, 0);
    assert.equal(deletes.length, 1);
    assert.match(deletes[0].url, /owner_openid=eq\.owner-1$/);
    assert.equal(deletes[0].options.method, 'DELETE');
    assert.ok(db.rows('note_metadata').every((row) => row.owner_openid !== 'owner-1'));
    assert.ok(db.rows('note_metadata').some((row) => row._id === 'other-meta'));
    assert.ok(db.rows('sync_logs').every((row) => row.owner_openid !== 'owner-1'));
    assert.ok(db.rows('sync_logs').some((row) => row._id === 'other-log'));
  } finally {
    global.fetch = originalFetch;
    Object.assign(process.env, envBackup);
  }
});

test('clearKnowledgeBase refuses to report success when the Supabase delete fails', async () => {
  const { db, cloud } = setup({ note_metadata: [{ _id: 'm', owner_openid: 'owner-1', page_id: 'p' }] });
  const originalFetch = global.fetch;
  global.fetch = async () => response({ status: 503, json: { message: 'down' } });
  try {
    const fn = loadCloudFunction('cloudfunctions/clearKnowledgeBase/index.js', cloud);
    const result = await fn.main({});
    assert.equal(result.code, 502);
    assert.equal(db.rows('note_metadata').length, 1);
    assert.equal(db.rows('sync_logs').length, 0);
  } finally {
    global.fetch = originalFetch;
    Object.assign(process.env, envBackup);
  }
});
