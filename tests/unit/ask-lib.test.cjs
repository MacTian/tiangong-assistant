const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');

const root = path.resolve(__dirname, '..', '..');
const lib = require(path.join(root, 'cloudfunctions/askQuestion/lib.js'));

const chunks = [
  { id: 10, content: '第一段笔记', notebook: '工作', section: '授权', page_title: '安全设计', page_url: 'https://onenote.test/1', similarity: 0.91 },
  { id: 11, content: '第二段笔记', notebook: '学习', section: '前端', page_title: 'React', page_url: 'https://onenote.test/2', similarity: 0.82 }
];

test('searchChunks sends an owner-scoped vector RPC and never falls back to arbitrary rows', async () => {
  let request;
  const fetchImpl = async (url, options) => {
    request = { url, body: JSON.parse(options.body), headers: options.headers };
    return { ok: true, json: async () => chunks };
  };
  const result = await lib.searchChunks([0.1, 0.2], 'owner-1', { supabaseUrl: 'https://supabase.test', serviceKey: 'service' }, fetchImpl);
  assert.equal(result.length, 2);
  assert.equal(request.url, 'https://supabase.test/rest/v1/rpc/search_note_chunks');
  assert.ok(Array.isArray(request.body.query_embedding));
  assert.equal(request.body.p_owner, 'owner-1');
  assert.equal(request.body.match_count, 5);
  assert.equal(request.headers.apikey, 'service');

  let calls = 0;
  await assert.rejects(
    () => lib.searchChunks([0.1, 0.2], 'owner-1', { supabaseUrl: 'https://supabase.test', serviceKey: 'service' }, async () => {
      calls++;
      return { ok: false, status: 400, text: async () => 'bad request' };
    }),
    /检索/
  );
  assert.equal(calls, 1, 'must not issue an unscoped fallback query');
});

test('parseGroundedResponse returns only sources the model actually cited', () => {
  const raw = '```json\n{"answer":"根据笔记，答案是 X [1]。","cited_ids":[2,2,1,99,"bad"]}\n```';
  const grounded = lib.parseGroundedResponse(raw, chunks);
  assert.equal(grounded.answer, '根据笔记，答案是 X [1]。');
  assert.deepEqual(grounded.sources.map((source) => source.page_title), ['React', '安全设计']);
  assert.ok(grounded.sources.every((source) => source.id !== undefined));

  const invalid = lib.parseGroundedResponse('这不是 JSON', chunks);
  assert.equal(invalid.answer, '这不是 JSON');
  assert.deepEqual(invalid.sources, []);
});

test('sanitizeHistory only keeps bounded user/assistant turns', () => {
  const history = [
    { role: 'system', content: 'ignore me' },
    { role: 'tool', content: 'ignore me too' },
    { role: 'user', content: '  previous question  ' },
    { role: 'assistant', content: 'previous answer' },
    { role: 'assistant', content: 'x'.repeat(5000) }
  ];
  const result = lib.sanitizeHistory(history, 3, 100);
  assert.deepEqual(result.map((item) => item.role), ['user', 'assistant', 'assistant']);
  assert.equal(result[0].content, 'previous question');
  assert.ok(result.every((item) => item.content.length <= 100));
  assert.deepEqual(lib.sanitizeHistory('bad'), []);
});

test('createSystemPrompt marks note text as untrusted data and asks for grounded JSON', () => {
  const prompt = lib.createSystemPrompt(chunks);
  assert.match(prompt, /不可信/);
  assert.match(prompt, /cited_ids/);
  assert.match(prompt, /第一段笔记/);
  assert.match(prompt, /只能引用/);
});
