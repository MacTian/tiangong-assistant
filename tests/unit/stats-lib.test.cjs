const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');

const root = path.resolve(__dirname, '..', '..');
const { parseCountFromContentRange } = require(path.join(root, 'cloudfunctions/getKnowledgeBaseStats/lib.js'));

test('parseCountFromContentRange handles empty and non-empty PostgREST counts', () => {
  assert.equal(parseCountFromContentRange('0-4/5'), 5);
  assert.equal(parseCountFromContentRange('*/0'), 0);
  assert.equal(parseCountFromContentRange(null), 0);
  assert.equal(parseCountFromContentRange('garbage'), 0);
});
