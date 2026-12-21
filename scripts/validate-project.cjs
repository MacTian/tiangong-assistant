#!/usr/bin/env node
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const cp = require('node:child_process');

const root = path.resolve(__dirname, '..');
const failures = [];
const fail = (message) => failures.push(message);

function walk(dir, predicate) {
  const out = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const file = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...walk(file, predicate));
    else if (predicate(file)) out.push(file);
  }
  return out;
}

for (const file of [...walk(root, (file) => file.endsWith('.json') && !file.includes(`${path.sep}node_modules${path.sep}`))]) {
  try { JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, '')); }
  catch (err) { fail(`invalid JSON: ${path.relative(root, file)}: ${err.message}`); }
}

for (const file of [...walk(path.join(root, 'miniprogram'), (f) => f.endsWith('.js')), ...walk(path.join(root, 'cloudfunctions'), (f) => f.endsWith('.js')), path.join(root, 'upload-notes.js')]) {
  const result = cp.spawnSync(process.execPath, ['--check', file], { encoding: 'utf8' });
  if (result.status !== 0) fail(`syntax: ${path.relative(root, file)}: ${(result.stderr || '').trim().split('\n').slice(-1)[0]}`);
}

const app = JSON.parse(fs.readFileSync(path.join(root, 'miniprogram/app.json'), 'utf8'));
if (app.tabBar.list.length > 5) fail('tabBar has more than 5 entries');
for (const page of app.pages) {
  for (const ext of ['.js', '.json', '.wxml', '.wxss']) {
    if (!fs.existsSync(path.join(root, 'miniprogram', page + ext))) fail(`missing page file: ${page}${ext}`);
  }
}

for (const name of fs.readdirSync(path.join(root, 'cloudfunctions'), { withFileTypes: true }).filter((entry) => entry.isDirectory()).map((entry) => entry.name)) {
  const dir = path.join(root, 'cloudfunctions', name);
  for (const file of ['index.js', 'auth.js', 'package.json']) {
    if (!fs.existsSync(path.join(dir, file))) fail(`cloudfunction ${name} missing ${file}`);
  }
  const index = fs.readFileSync(path.join(dir, 'index.js'), 'utf8');
  if (!index.includes('requireAllowed') || !index.includes("require('./auth')")) fail(`cloudfunction ${name} has no allowlist guard`);
  const pkg = JSON.parse(fs.readFileSync(path.join(dir, 'package.json'), 'utf8').replace(/^\uFEFF/, ''));
  if (!pkg.dependencies || !pkg.dependencies['wx-server-sdk']) fail(`cloudfunction ${name} lacks wx-server-sdk dependency`);
}

for (const file of walk(path.join(root, 'miniprogram'), (f) => f.endsWith('.js'))) {
  const source = fs.readFileSync(file, 'utf8');
  for (const match of source.matchAll(/require\(['"]([^'"]+)['"]\)/g)) {
    if (!match[1].startsWith('.')) continue;
    let resolved = path.resolve(path.dirname(file), match[1]);
    if (!path.extname(resolved)) resolved += '.js';
    if (!fs.existsSync(resolved)) fail(`unresolved require in ${path.relative(root, file)}: ${match[1]}`);
  }
}

const codeFiles = [
  ...walk(path.join(root, 'miniprogram'), (f) => /\.(js|json|wxml)$/.test(f)),
  ...walk(path.join(root, 'cloudfunctions'), (f) => /\.(js|json)$/.test(f)),
  path.join(root, 'upload-notes.js'),
  path.join(root, '.env.example'),
  path.join(root, 'README.md')
];
for (const file of codeFiles) {
  const source = fs.readFileSync(file, 'utf8');
  if (file.endsWith('.js') && !file.endsWith('upload-notes-demo.js') && source.includes('api.deepseek.com/v1/embeddings')) fail(`stale DeepSeek embeddings URL in ${path.relative(root, file)}`);
  if (file.endsWith('.js') && /model:\s*['"]deepseek-chat['"]/.test(source)) fail(`retired deepseek-chat model in ${path.relative(root, file)}`);
}
const envExample = fs.readFileSync(path.join(root, '.env.example'), 'utf8');
if (!/^SUPABASE_SERVICE_KEY=/m.test(envExample)) fail('.env.example lacks SUPABASE_SERVICE_KEY');
if (!/^SINGLE_USER_OPENID=/m.test(envExample)) fail('.env.example lacks SINGLE_USER_OPENID');
if (/^SUPABASE_SERVICE_ROLE_KEY=/m.test(envExample)) fail('.env.example still uses mismatched service-role var name');
for (const configFile of ['project.config.json', 'miniprogram/project.config.json']) {
  const config = JSON.parse(fs.readFileSync(path.join(root, configFile), 'utf8').replace(/^\uFEFF/, ''));
  if (!config.setting || config.setting.urlCheck !== true) fail(`${configFile} must keep urlCheck: true`);
}

if (failures.length) {
  console.error('Validation failed:');
  for (const message of failures) console.error(' - ' + message);
  process.exit(1);
}
console.log(`Validation passed: ${app.pages.length} pages in ${app.tabBar.list.length} tabs, ${fs.readdirSync(path.join(root, 'cloudfunctions'), { withFileTypes: true }).filter((e) => e.isDirectory()).length} cloud functions.`);
