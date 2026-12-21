const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..', '..');
const mp = path.join(root, 'miniprogram');

function walk(dir) {
  const files = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const file = path.join(dir, entry.name);
    if (entry.isDirectory()) files.push(...walk(file));
    else if (file.endsWith('.wxml')) files.push(file);
  }
  return files;
}

test('every page/component WXML event handler has a matching method or component event', () => {
  const missing = [];
  for (const wxml of walk(mp)) {
    if (wxml.includes(`${path.sep}components${path.sep}`)) continue;
    const dir = path.dirname(wxml);
    const jsFile = wxml.replace(/\.wxml$/, '.js');
    if (!fs.existsSync(jsFile)) continue;
    const js = fs.readFileSync(jsFile, 'utf8');
    const xml = fs.readFileSync(wxml, 'utf8');
    for (const match of xml.matchAll(/\b(?:bind|catch)[a-z]+\s*=\s*["']([A-Za-z_$][\w$]*)["']/g)) {
      const handler = match[1];
      const methodPattern = new RegExp(`(?:^|\\n)\\s*(?:async\\s+)?${handler}\\s*\\(`);
      if (!methodPattern.test(js)) missing.push(`${path.relative(mp, wxml)} -> ${handler}`);
    }
  }
  assert.deepEqual(missing, []);
});
