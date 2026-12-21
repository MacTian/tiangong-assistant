const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');

const root = path.resolve(__dirname, '..', '..');
const modulePath = path.join(root, 'miniprogram/utils/license-api.js');

function freshApi(wx) {
  const previous = global.wx;
  global.wx = wx;
  delete require.cache[require.resolve(modulePath)];
  const api = require(modulePath);
  return { api, restore() { global.wx = previous; delete require.cache[require.resolve(modulePath)]; } };
}

test('license token stays in module memory and legacy storage token is removed', () => {
  const stored = new Map([['admin_token', 'legacy-token']]);
  const wx = {
    getStorageSync(key) { return stored.get(key); },
    setStorageSync(key, value) { stored.set(key, value); },
    removeStorageSync(key) { stored.delete(key); },
    request() { throw new Error('not expected'); }
  };
  const { api, restore } = freshApi(wx);
  try {
    assert.equal(api.getToken(), '');
    assert.equal(stored.has('admin_token'), false);
    api.setToken('memory-token');
    assert.equal(api.getToken(), 'memory-token');
    assert.equal(api.isLoggedIn(), true);
    assert.equal(stored.size, 0);
    api.clearToken();
    assert.equal(api.isLoggedIn(), false);
  } finally {
    restore();
  }
});

test('a 2xx response with success:false is rejected and surfaces the server message', async () => {
  let requestOptions;
  const wx = {
    getStorageSync() { return ''; },
    setStorageSync() {},
    removeStorageSync() {},
    request(options) {
      requestOptions = options;
      options.success({ statusCode: 200, data: { success: false, message: '授权码仍有效' } });
    }
  };
  const { api, restore } = freshApi(wx);
  try {
    await assert.rejects(() => api.revokeLicense('CODE'), /请先登录/);
    api.setToken('memory-token');
    await assert.rejects(() => api.revokeLicense('CODE'), /授权码仍有效/);
    assert.match(requestOptions.header.Cookie, /auth_token=memory-token/);
  } finally {
    restore();
  }
});

test('an HTTP 401 clears the in-memory token and reports expiry', async () => {
  const wx = {
    getStorageSync() { return ''; },
    setStorageSync() {},
    removeStorageSync() {},
    request(options) { options.success({ statusCode: 401, data: { message: 'expired' } }); }
  };
  const { api, restore } = freshApi(wx);
  try {
    api.setToken('memory-token');
    await assert.rejects(() => api.getRequests(), /登录|过期/);
    assert.equal(api.isLoggedIn(), false);
  } finally {
    restore();
  }
});
