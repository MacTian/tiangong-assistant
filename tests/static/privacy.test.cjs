const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..', '..');
const wxml = fs.readFileSync(path.join(root, 'miniprogram/pages/privacy/privacy.wxml'), 'utf8');

test('the privacy notice names every actual third party and sensitive data flow', () => {
  for (const keyword of [
    'OpenAI', 'DeepSeek', 'Supabase', 'Microsoft',
    'v1.hitokoto.cn', 'fundgz.1234567.com.cn', 'fundsuggest.eastmoney.com',
    'fund.eastmoney.com', 'x2rr.github.io', 'mylicense.up.railway.app',
    '设备指纹', '用户名', '密码', '管理员', '仅保存在本机内存'
  ]) {
    assert.ok(wxml.includes(keyword), `privacy notice missing: ${keyword}`);
  }
});

test('the privacy notice has both agree and disagree choices', () => {
  assert.match(wxml, /bindtap="onAgree"/);
  assert.match(wxml, /bindtap="onDisagree"/);
  const js = fs.readFileSync(path.join(root, 'miniprogram/pages/privacy/privacy.js'), 'utf8');
  assert.match(js, /onDisagree/);
});
