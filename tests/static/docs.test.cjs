const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..', '..');
const read = (name) => fs.readFileSync(path.join(root, name), 'utf8');

test('environment example and import guide use the names the code actually reads', () => {
  const example = read('.env.example');
  const importGuide = read('README-导入笔记.md');
  assert.match(example, /^SUPABASE_SERVICE_KEY=/m);
  assert.match(example, /^SINGLE_USER_OPENID=/m);
  assert.match(example, /^OPENAI_API_KEY=/m);
  assert.match(example, /^EMBEDDING_API_URL=/m);
  assert.match(example, /^EMBEDDING_MODEL=/m);
  assert.match(example, /^DEEPSEEK_CHAT_MODEL=/m);
  assert.doesNotMatch(example, /SUPABASE_SERVICE_ROLE_KEY=/);
  assert.match(importGuide, /SUPABASE_SERVICE_KEY/);
  assert.doesNotMatch(importGuide, /SUPABASE_SERVICE_ROLE_KEY=/);
});

test('README covers every migrated feature and does not claim unimplemented automatic sync', () => {
  const readme = read('README.md');
  for (const keyword of ['OneNote', 'RAG', '每日一言', '收藏', '基金', 'License', 'SINGLE_USER_OPENID', 'OpenAI']) {
    assert.ok(readme.includes(keyword), `README missing ${keyword}`);
  }
  assert.doesNotMatch(readme, /每天\s*03:00|自动同步/);
  assert.doesNotMatch(readme, /deepseek-chat/);
  assert.match(readme, /x2rr\.github\.io/);
  assert.match(readme, /003_security_and_chunks\.sql/);
});

test('tracked project configuration enables URL checks and links both roots', () => {
  const project = JSON.parse(read('project.config.json'));
  assert.equal(project.miniprogramRoot, 'miniprogram/');
  assert.equal(project.cloudfunctionRoot, 'cloudfunctions/');
  assert.equal(project.setting.urlCheck, true);
  const mini = JSON.parse(read('miniprogram/project.config.json'));
  assert.equal(mini.setting.urlCheck, true);
  assert.doesNotMatch(read('miniprogram/project.config.json'), /"urlCheck"\s*:\s*false/);
});

test('historical implementation summary no longer claims every task is complete', () => {
  const summary = read('IMPLEMENTATION_SUMMARY.md');
  assert.doesNotMatch(summary, /14\s*个开发任务全部完成/);
  assert.doesNotMatch(summary, /自动\/定时同步/);
});

test('deployment docs instruct creating the four cloud database collections and clearing legacy no-owner data', () => {
  const guide = read('docs/setup-guide.md');
  for (const collection of ['auth_state', 'ms_graph_token', 'note_metadata', 'sync_logs']) {
    assert.ok(guide.includes(collection), `setup guide does not mention collection ${collection}`);
  }
  assert.match(guide, /-502005/);
  assert.match(guide, /先执行 `003_security_and_chunks\.sql`/);
});
