const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..', '..');
const migrations = path.join(root, 'supabase', 'migrations');
const read = (name) => fs.readFileSync(path.join(migrations, name), 'utf8');

test('migrations revoke public table access and never create a PUBLIC USING(true) policy', () => {
  const init = read('001_init.sql');
  const upgrade = read('003_security_and_chunks.sql');
  assert.doesNotMatch(init, /CREATE POLICY/i);
  assert.match(init, /REVOKE ALL ON TABLE note_chunks FROM PUBLIC, anon, authenticated/);
  assert.match(init, /owner_openid/);
  assert.match(init, /chunk_index/);
  assert.match(upgrade, /DROP POLICY IF EXISTS "service_role_all"/);
  assert.match(upgrade, /REVOKE ALL ON TABLE note_chunks FROM PUBLIC, anon, authenticated/);
  assert.match(upgrade, /DELETE FROM note_chunks WHERE owner_openid = ''/);
});

test('RPC migration scopes both vector search and replacement to the owner', () => {
  const rpc = read('002_rpc.sql');
  assert.match(rpc, /p_owner text/);
  assert.match(rpc, /nc\.owner_openid = p_owner/);
  assert.match(rpc, /replace_note_chunks/);
  assert.match(rpc, /DELETE FROM note_chunks WHERE owner_openid = p_owner AND page_id = p_page_id/);
  assert.match(rpc, /REVOKE ALL ON FUNCTION search_note_chunks[\s\S]*?FROM PUBLIC/);
  assert.match(rpc, /GRANT EXECUTE ON FUNCTION replace_note_chunks[\s\S]*?TO service_role/);
});
