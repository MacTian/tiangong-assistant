const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');

const root = path.resolve(__dirname, '..', '..');
const lib = require(path.join(root, 'cloudfunctions/syncNotes/lib.js'));

test('embedding config defaults to OpenAI while chat defaults to a current DeepSeek model', () => {
  const embed = lib.getEmbeddingConfig({ OPENAI_API_KEY: 'embed-key' });
  assert.equal(embed.url, 'https://api.openai.com/v1/embeddings');
  assert.equal(embed.model, 'text-embedding-3-small');
  assert.equal(embed.apiKey, 'embed-key');

  const chat = lib.getChatConfig({ DEEPSEEK_API_KEY: 'chat-key' });
  assert.equal(chat.url, 'https://api.deepseek.com/chat/completions');
  assert.equal(chat.model, 'deepseek-flash');
  assert.notEqual(chat.model, 'deepseek-chat');
});

test('htmlToText keeps readable structure and decodes entities without script content', () => {
  const html = '<script>alert(1)</script><h1>标题 &amp; 更多</h1><p>A &lt; B</p><ul><li>One</li></ul>' +
    '<a href="https://example.test/n?a=1&amp;b=2">Link</a><style>.x{display:none}</style>';
  const text = lib.htmlToText(html);
  assert.match(text, /# 标题 & 更多/);
  assert.match(text, /A < B/);
  assert.match(text, /- One/);
  assert.match(text, /Link: https:\/\/example\.test\/n\?a=1&b=2/);
  assert.doesNotMatch(text, /alert|display:none/);
});

test('splitIntoChunks windows long text with overlap and never drops short sections', () => {
  const text = '长'.repeat(1100);
  const chunks = lib.splitIntoChunks(text, 500, 50);
  assert.deepEqual(chunks.map((chunk) => chunk.length), [500, 500, 200]);
  assert.equal(chunks[0].slice(-50), chunks[1].slice(0, 50));
  assert.equal(chunks[1].slice(-50), chunks[2].slice(0, 50));

  const marked = '# 标题\n\n短段落\n\n## 第二节\n\n' + '中'.repeat(700) + '\n\n尾部';
  const fromMarked = lib.splitIntoChunks(marked, 500, 50);
  assert.ok(fromMarked.some((chunk) => chunk.includes('短段落')));
  assert.ok(fromMarked.some((chunk) => chunk.includes('尾部')));
  assert.ok(fromMarked.every((chunk) => chunk.length <= 500));
});

test('graphGetAll follows @odata.nextLink and refuses an unexpected host', async () => {
  const seen = [];
  const fetchImpl = async (url, options) => {
    seen.push({ url, auth: options.headers.Authorization });
    if (!url.includes('page=2')) {
      return { ok: true, json: async () => ({ value: [{ id: 'a' }], '@odata.nextLink': 'https://graph.microsoft.com/v1.0/me/onenote/sections/s/pages?page=2' }) };
    }
    return { ok: true, json: async () => ({ value: [{ id: 'b' }] }) };
  };
  const items = await lib.graphGetAll('/me/onenote/sections/s/pages', 'token', fetchImpl);
  assert.deepEqual(items.map((x) => x.id), ['a', 'b']);
  assert.equal(seen.length, 2);
  assert.equal(seen[0].auth, 'Bearer token');
  await assert.rejects(
    () => lib.graphGetAll('/me/onenote/notebooks', 'token', async () => ({ ok: true, json: async () => ({ value: [], '@odata.nextLink': 'https://evil.example/next' }) })),
    /nextLink|Graph/i
  );
});

test('graphGetPageHtml reads text/html rather than JSON', async () => {
  let request;
  const fetchImpl = async (url, options) => {
    request = { url, options };
    return { ok: true, text: async () => '<h1>note</h1>', json: async () => { throw new Error('must not parse HTML as JSON'); } };
  };
  const html = await lib.graphGetPageHtml('page-1', 'token', fetchImpl);
  assert.equal(html, '<h1>note</h1>');
  assert.equal(request.options.headers.Accept, 'text/html');
  assert.match(request.url, /\/content$/);
  await assert.rejects(() => lib.graphGetPageHtml('page-1', 'token', async () => ({ ok: false, status: 503 })), /Graph API 503/);
});

test('createEmbedding uses the configured provider and surfaces failures', async () => {
  let request;
  const fetchImpl = async (url, options) => {
    request = { url, body: JSON.parse(options.body), auth: options.headers.Authorization };
    return { ok: true, json: async () => ({ data: [{ embedding: [0.1, 0.2] }] }) };
  };
  const config = { url: 'https://api.openai.com/v1/embeddings', model: 'text-embedding-3-small', apiKey: 'k', dimensions: 2 };
  const vector = await lib.createEmbedding('hello', config, fetchImpl);
  assert.deepEqual(vector, [0.1, 0.2]);
  assert.equal(request.body.model, 'text-embedding-3-small');
  await assert.rejects(() => lib.createEmbedding('x', { ...config, apiKey: '' }, fetchImpl), /Embedding API Key/);
  await assert.rejects(() => lib.createEmbedding('x', config, async () => ({ ok: false, status: 503 })), /Embedding.*503/);
});

test('buildChunkRows keeps every index for a page with more than 50 chunks', () => {
  const chunks = Array.from({ length: 60 }, (_, index) => 'chunk-' + index);
  const rows = lib.buildChunkRows({
    owner: 'openid-owner', pageId: 'page-1', chunks, embeddings: chunks.map((_, i) => [i, 0]),
    notebook: 'N', notebookId: 'nb-1', section: 'S', sectionId: 'sec-1', pageTitle: 'T', pageUrl: 'https://onenote.test/p', modifiedAt: '2026-12-21T00:00:00Z'
  });
  assert.equal(rows.length, 60);
  assert.equal(rows[0].chunk_index, 0);
  assert.equal(rows[59].chunk_index, 59);
  assert.equal(rows[59].owner_openid, 'openid-owner');
  assert.equal(rows[59].page_id, 'page-1');
});
