const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');

const root = path.resolve(__dirname, '..', '..');
const { decodeBase64Utf8 } = require(path.join(root, 'miniprogram/utils/base64.js'));

test('decodeBase64Utf8 decodes Chinese JSON and handles BOM/data URL padding', () => {
  const json = '{"name":"天工助手","note":"测试"}';
  const encoded = Buffer.from(json, 'utf8').toString('base64');
  assert.equal(decodeBase64Utf8(encoded), json);
  assert.equal(decodeBase64Utf8('data:application/json;base64,' + encoded), json);
  assert.equal(decodeBase64Utf8(''), '');
  assert.equal(decodeBase64Utf8(Buffer.from('\ufeff' + json, 'utf8').toString('base64')), json);
});

test('decodeBase64Utf8 rejects malformed input', () => {
  assert.throws(() => decodeBase64Utf8('not base64 !!!'), /base64/i);
  assert.throws(() => decodeBase64Utf8(null), /base64/i);
});
