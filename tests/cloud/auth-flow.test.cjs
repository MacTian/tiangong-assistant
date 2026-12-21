const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const { MemoryDb, createCloud, loadCloudFunction, response } = require('../helpers/fake-cloud.cjs');

const envBackup = { ...process.env };

test('device-code flow supersedes old pending codes, polls the owner token, and stores it under a deterministic doc id', async () => {
  Object.assign(process.env, {
    SINGLE_USER_OPENID: 'owner-1',
    AZURE_CLIENT_ID: 'azure-client',
    AZURE_TENANT_ID: 'common'
  });
  const db = new MemoryDb({
    auth_state: [{ _id: 'old', owner_openid: 'owner-1', status: 'pending', deviceCode: 'old-code', createdAt: new Date(0) }]
  });
  const cloud = createCloud({ openid: 'owner-1', db });
  const originalFetch = global.fetch;
  const calls = [];
  global.fetch = async (url, options) => {
    calls.push({ url, body: options.body || '' });
    if (url.includes('/devicecode')) {
      return response({ json: { device_code: 'new-code', user_code: 'USER', verification_uri: 'https://microsoft.com/devicelogin', expires_in: 600, interval: 5 } });
    }
    if (url.endsWith('/oauth2/v2.0/token')) {
      return response({ json: { access_token: 'access', refresh_token: 'refresh', expires_in: 3600 } });
    }
    throw new Error('unexpected fetch ' + url);
  };
  try {
    const device = loadCloudFunction('cloudfunctions/authDeviceCode/index.js', cloud);
    const poll = loadCloudFunction('cloudfunctions/authPollToken/index.js', cloud);
    let result = await device.main({});
    assert.equal(result.code, 0, result.message);
    assert.equal(result.data.userCode, 'USER');
    assert.equal(result.data.interval, 5);
    const states = db.rows('auth_state');
    assert.equal(states.find((row) => row._id === 'old').status, 'superseded');
    const pending = states.filter((row) => row.owner_openid === 'owner-1' && row.status === 'pending');
    assert.equal(pending.length, 1);
    assert.equal(pending[0].deviceCode, 'new-code');

    result = await poll.main({});
    assert.equal(result.code, 0, result.message);
    assert.equal(result.data.status, 'authorized');
    const tokenId = crypto.createHash('sha256').update('token:owner-1').digest('hex').slice(0, 32);
    const token = db.rows('ms_graph_token').find((row) => row._id === tokenId);
    assert.equal(token.owner_openid, 'owner-1');
    assert.equal(token.accessToken, 'access');
    assert.equal(db.rows('auth_state').find((row) => row._id === pending[0]._id).status, 'authorized');
    assert.equal((await poll.main({})).data.status, 'no_pending');
    assert.match(calls[1].body, /device_code=new-code/);
  } finally {
    global.fetch = originalFetch;
    Object.assign(process.env, envBackup);
  }
});
