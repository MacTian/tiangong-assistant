const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');

const root = path.resolve(__dirname, '..', '..');
const lib = require(path.join(root, 'scripts/import-notes-lib.cjs'));

test('parseMetadata maps notebook/section/page from the relative markdown path', () => {
  const rel = ['工作笔记', '授权系统', '安全设计.md'].join(path.sep);
  assert.deepEqual(lib.parseMetadata(rel), { notebook: '工作笔记', section: '授权系统', title: '安全设计' });
});

test('resolveImportOwner rejects a multi-openid allowlist unless one explicit owner is chosen', () => {
  assert.equal(lib.resolveImportOwner({ SINGLE_USER_OPENID: 'openid-1' }), 'openid-1');
  assert.equal(lib.resolveImportOwner({ SINGLE_USER_OPENID: 'openid-1, openid-2', IMPORT_OWNER_OPENID: 'openid-2' }), 'openid-2');
  assert.throws(() => lib.resolveImportOwner({ SINGLE_USER_OPENID: 'openid-1,openid-2' }), /IMPORT_OWNER_OPENID/);
  assert.throws(() => lib.resolveImportOwner({ SINGLE_USER_OPENID: 'openid-1', IMPORT_OWNER_OPENID: 'openid-other' }), /白名单/);
  assert.throws(() => lib.resolveImportOwner({}), /SINGLE_USER_OPENID/);
});

test('replacePageRows sends every chunk for a long page in one owner-scoped atomic RPC', async () => {
  let call;
  const rows = Array.from({ length: 60 }, (_, index) => ({ chunk_index: index, content: 'c' + index, embedding: [0.1, 0.2] }));
  const count = await lib.replacePageRows({
    supabaseUrl: 'https://supabase.test', serviceKey: 'service', owner: 'owner-1', pageId: 'long-page', rows,
    fetchImpl: async (url, options) => { call = { url, body: JSON.parse(options.body), options }; return { ok: true, json: async () => 60 }; }
  });
  assert.equal(count, 60);
  assert.equal(call.url, 'https://supabase.test/rest/v1/rpc/replace_note_chunks');
  assert.equal(call.options.method, 'POST');
  assert.equal(call.body.p_owner, 'owner-1');
  assert.equal(call.body.p_page_id, 'long-page');
  assert.equal(call.body.p_chunks.length, 60);
  assert.equal(call.body.p_chunks[59].chunk_index, 59);
});

test('replacePageRows surfaces non-2xx so a file is reported as failed, not as succeeded', async () => {
  await assert.rejects(
    () => lib.replacePageRows({
      supabaseUrl: 'https://supabase.test', serviceKey: 'service', owner: 'owner-1', pageId: 'p', rows: [],
      fetchImpl: async () => ({ ok: false, status: 503, text: async () => 'db down' })
    }),
    /写入向量失败.*503/
  );
});
