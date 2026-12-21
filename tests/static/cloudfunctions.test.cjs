const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..', '..');
const functions = [
  'askQuestion',
  'authDeviceCode',
  'authPollToken',
  'clearKnowledgeBase',
  'getNotebooks',
  'getPageDetail',
  'getPages',
  'getSyncLogs',
  'syncNotes',
  'getKnowledgeBaseStats'
];

test('every cloud function ships an auth helper, a package manifest, and an entry guard', () => {
  let canonical = null;
  for (const name of functions) {
    const dir = path.join(root, 'cloudfunctions', name);
    for (const file of ['index.js', 'auth.js', 'package.json']) {
      assert.ok(fs.existsSync(path.join(dir, file)), `${name} missing ${file}`);
    }
    const auth = fs.readFileSync(path.join(dir, 'auth.js'), 'utf8');
    if (canonical === null) canonical = auth;
    assert.equal(auth, canonical, `${name}/auth.js drifted from the canonical helper`);
    const index = fs.readFileSync(path.join(dir, 'index.js'), 'utf8');
    assert.match(index, /require\(['"]\.\/auth['"]\)/, `${name}/index.js must import ./auth`);
    assert.match(index, /requireAllowed\s*\(/, `${name}/index.js must call requireAllowed`);
    const pkg = JSON.parse(fs.readFileSync(path.join(dir, 'package.json'), 'utf8'));
    assert.ok(pkg.dependencies && pkg.dependencies['wx-server-sdk'], `${name}/package.json lacks wx-server-sdk`);
  }
});
