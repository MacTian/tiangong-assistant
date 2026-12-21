const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');

const root = path.resolve(__dirname, '..', '..');
const auth = require(path.join(root, 'cloudfunctions/syncNotes/auth.js'));

test('requireAllowed accepts only explicit allowlisted OPENIDs', () => {
  const cloud = { getWXContext: () => ({ OPENID: 'openid-owner' }) };
  assert.deepEqual(auth.requireAllowed(cloud, { SINGLE_USER_OPENID: 'openid-owner, openid-second' }), {
    ok: true,
    openid: 'openid-owner'
  });
  assert.equal(auth.requireAllowed(cloud, { SINGLE_USER_OPENID: 'openid-other' }).ok, false);
  assert.equal(auth.requireAllowed(cloud, {}).ok, false);
  assert.equal(auth.requireAllowed({ getWXContext: () => ({}) }, { SINGLE_USER_OPENID: 'openid-owner' }).ok, false);
});

test('requireAllowed fails closed when the platform context is unavailable', () => {
  const cloud = { getWXContext: () => { throw new Error('no context'); } };
  assert.equal(auth.requireAllowed(cloud, { SINGLE_USER_OPENID: 'openid-owner' }).ok, false);
});
