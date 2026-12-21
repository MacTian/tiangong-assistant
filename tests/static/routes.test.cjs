const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..', '..');
const mp = path.join(root, 'miniprogram');
const app = JSON.parse(fs.readFileSync(path.join(mp, 'app.json'), 'utf8'));

function walk(dir, extension) {
  const files = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const file = path.join(dir, entry.name);
    if (entry.isDirectory()) files.push(...walk(file, extension));
    else if (file.endsWith(extension)) files.push(file);
  }
  return files;
}

test('all registered pages and tab icons exist and the tab bar stays at four entries', () => {
  assert.equal(app.tabBar.list.length, 4);
  for (const page of app.pages) {
    for (const extension of ['.js', '.json', '.wxml', '.wxss']) {
      assert.ok(fs.existsSync(path.join(mp, page + extension)), `missing ${page}${extension}`);
    }
  }
  for (const tab of app.tabBar.list) {
    assert.ok(fs.existsSync(path.join(mp, tab.iconPath)), `missing tab icon ${tab.iconPath}`);
    assert.ok(fs.existsSync(path.join(mp, tab.selectedIconPath)), `missing selected tab icon ${tab.selectedIconPath}`);
  }
});

test('all branch features are registered under the unified miniprogram root', () => {
  for (const page of [
    'pages/quote/quote',
    'pages/favorites/favorites',
    'pages/privacy/privacy',
    'pages/finance/index/index',
    'pages/finance/add/add',
    'pages/finance/detail/detail',
    'pages/finance/edit/edit',
    'pages/admin/index/index',
    'pages/admin/login/login',
    'pages/admin/offline/offline'
  ]) {
    assert.ok(app.pages.includes(page), `${page} is not registered`);
  }
  assert.ok(fs.existsSync(path.join(mp, 'components/quote-card/index.js')));
  assert.ok(fs.existsSync(path.join(mp, 'utils/license-api.js')));
  assert.ok(fs.existsSync(path.join(mp, 'utils/fund-api.js')));
});

test('every relative require in miniprogram resolves after the migration', () => {
  for (const file of walk(mp, '.js')) {
    const source = fs.readFileSync(file, 'utf8');
    for (const match of source.matchAll(/require\(['"]([^'"]+)['"]\)/g)) {
      const request = match[1];
      if (!request.startsWith('.')) continue;
      let resolved = path.resolve(path.dirname(file), request);
      if (!path.extname(resolved)) resolved += '.js';
      assert.ok(fs.existsSync(resolved), `${path.relative(mp, file)} cannot resolve ${request}`);
    }
  }
});

test('legacy navigation and share paths were updated to the quote route', () => {
  const quote = fs.readFileSync(path.join(mp, 'pages/quote/quote.js'), 'utf8');
  const favorites = fs.readFileSync(path.join(mp, 'pages/favorites/favorites.js'), 'utf8');
  assert.match(quote, /path:\s*['"]\/pages\/quote\/quote['"]/);
  assert.match(favorites, /\/pages\/quote\/quote/);
  assert.doesNotMatch(favorites, /switchTab\(\{\s*url:\s*['"]\/pages\/index\/index/);
});
