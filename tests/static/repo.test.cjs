const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..', '..');
const readJson = (name) => JSON.parse(fs.readFileSync(path.join(root, name), 'utf8'));

test('root package declares the test and validation commands', () => {
  const pkg = readJson('package.json');
  assert.equal(typeof pkg.scripts.test, 'string');
  assert.match(pkg.scripts.test, /node --test/);
  assert.equal(typeof pkg.scripts.validate, 'string');
});

test('the unified master keeps the four RAG tabs and stays within the WeChat tab limit', () => {
  const app = readJson('miniprogram/app.json');
  assert.ok(app.tabBar.list.length <= 5);
  for (const page of ['pages/index/index', 'pages/notes/notes', 'pages/sync/sync', 'pages/settings/settings']) {
    assert.ok(app.pages.includes(page), `missing original RAG tab page: ${page}`);
    assert.ok(app.tabBar.list.some((tab) => tab.pagePath === page), `missing original RAG tab: ${page}`);
  }
});

test('the master unification plan exists and names the hardening scope', () => {
  const plan = fs.readFileSync(path.join(root, 'docs/superpowers/plans/2026-12-21-master-full-suite.md'), 'utf8');
  assert.match(plan, /SINGLE_USER_OPENID/);
  assert.match(plan, /replace_note_chunks/);
  assert.match(plan, /finance/i);
});
