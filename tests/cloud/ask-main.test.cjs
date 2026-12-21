const test = require('node:test');
const assert = require('node:assert/strict');
const { createCloud, loadCloudFunction, response } = require('../helpers/fake-cloud.cjs');

const envBackup = { ...process.env };

function configure() {
  Object.assign(process.env, {
    SINGLE_USER_OPENID: 'owner-1',
    SUPABASE_URL: 'https://supabase.test',
    SUPABASE_SERVICE_KEY: 'service-key',
    OPENAI_API_KEY: 'embed-key',
    EMBEDDING_DIMENSIONS: '2',
    DEEPSEEK_API_KEY: 'chat-key'
  });
}

const chunks = [
  { id: 10, content: '第一段', notebook: '工作', section: '授权', page_title: '安全设计', page_url: 'https://onenote.test/1', similarity: 0.91 },
  { id: 11, content: '第二段', notebook: '学习', section: '前端', page_title: 'React', page_url: 'https://onenote.test/2', similarity: 0.82 }
];

test('askQuestion returns only cited sources and includes bounded history', async () => {
  configure();
  const originalFetch = global.fetch;
  const calls = [];
  global.fetch = async (url, options) => {
    calls.push({ url, options });
    if (url === 'https://api.openai.com/v1/embeddings') {
      return response({ json: { data: [{ embedding: [0.1, 0.2] }] } });
    }
    if (url === 'https://supabase.test/rest/v1/rpc/search_note_chunks') {
      assert.equal(JSON.parse(options.body).p_owner, 'owner-1');
      return response({ json: chunks });
    }
    if (url === 'https://api.deepseek.com/chat/completions') {
      const body = JSON.parse(options.body);
      assert.equal(body.model, 'deepseek-flash');
      assert.equal(body.thinking.type, 'disabled');
      assert.equal(body.response_format.type, 'json_object');
      assert.equal(body.messages[1].role, 'user');
      assert.equal(body.messages[1].content, 'previous question');
      return response({ json: { choices: [{ message: { content: JSON.stringify({ answer: '答案 [2]', cited_ids: [2] }) } }] } });
    }
    throw new Error('unexpected fetch: ' + url);
  };
  try {
    const fn = loadCloudFunction('cloudfunctions/askQuestion/index.js', createCloud());
    const result = await fn.main({
      question: '当前问题',
      history: [
        { role: 'system', content: 'ignore' },
        { role: 'user', content: 'previous question' },
        { role: 'assistant', content: 'previous answer' }
      ]
    });
    assert.equal(result.code, 0);
    assert.equal(result.data.answer, '答案 [2]');
    assert.deepEqual(result.data.sources.map((source) => source.page_title), ['React']);
    assert.equal(result.data.chunksUsed, 2);
    assert.equal(calls.length, 3);
  } finally {
    global.fetch = originalFetch;
    Object.assign(process.env, envBackup);
  }
});

test('askQuestion fails closed when retrieval fails and checks the caller allowlist first', async () => {
  configure();
  const originalFetch = global.fetch;
  let count = 0;
  global.fetch = async (url) => {
    count++;
    if (url === 'https://api.openai.com/v1/embeddings') return response({ json: { data: [{ embedding: [0.1, 0.2] }] } });
    if (url === 'https://supabase.test/rest/v1/rpc/search_note_chunks') return response({ status: 400, text: 'bad rpc' });
    throw new Error('chat must not be called after retrieval failure: ' + url);
  };
  try {
    const fn = loadCloudFunction('cloudfunctions/askQuestion/index.js', createCloud());
    const result = await fn.main({ question: '问题' });
    assert.equal(result.code, 502);
    assert.equal(result.data, undefined);
    assert.equal(count, 2);

    const deniedFn = loadCloudFunction('cloudfunctions/askQuestion/index.js', createCloud({ openid: 'someone-else' }));
    const denied = await deniedFn.main({ question: '问题' });
    assert.equal(denied.code, 403);
    assert.equal(count, 2);
  } finally {
    global.fetch = originalFetch;
    Object.assign(process.env, envBackup);
  }
});
