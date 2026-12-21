const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..', '..');

test('admin data pages reload onShow and send logged-out users to login', () => {
  for (const page of ['requests', 'licenses', 'logs', 'history']) {
    const file = path.join(root, 'miniprogram/pages/admin', page, page + '.js');
    const source = fs.readFileSync(file, 'utf8');
    assert.match(source, /onShow\s*\(\s*\)\s*\{[\s\S]*?isLoggedIn\(\)[\s\S]*?navigateTo\(\{\s*url:\s*['"]\/pages\/admin\/login\/login['"]/s, `${page} must guard/reload in onShow`);
    assert.doesNotMatch(source, /onLoad\s*\(\s*\)\s*\{\s*this\.loadData\(\)/, `${page} must not rely only on onLoad`);
  }
});
