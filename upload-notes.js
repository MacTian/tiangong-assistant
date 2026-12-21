#!/usr/bin/env node
'use strict';
/**
 * 天工助手 - OneNote/Markdown 笔记批量导入工具
 * 用法：node upload-notes.js <markdown文件夹路径>
 * 先运行 `npm install`，并配置 .env.local（或同名环境变量）。需要 Node 18+。
 */
require('dotenv').config({ path: '.env.local' });
const fs = require('fs-extra');
const path = require('path');
const {
  getEmbeddingConfig,
  splitIntoChunks,
  createEmbedding,
  buildChunkRows
} = require('./cloudfunctions/syncNotes/lib');
const { parseMetadata, normalizedRelPath, resolveImportOwner, replacePageRows } = require('./scripts/import-notes-lib.cjs');

const SUPABASE_URL = process.env.SUPABASE_URL || '';
const SUPABASE_SERVICE_KEY = process.env.SUPABASE_SERVICE_KEY || '';
let SINGLE_USER_OPENID = '';
let OWNER_CONFIG_ERROR = '';
try {
  SINGLE_USER_OPENID = resolveImportOwner(process.env);
} catch (err) {
  OWNER_CONFIG_ERROR = err.message;
}
const EMBEDDING = getEmbeddingConfig(process.env);

function getAllMarkdownFiles(dir) {
  const files = [];
  function scan(currentDir, relPath = '') {
    const items = fs.readdirSync(currentDir).sort();
    for (const item of items) {
      const fullPath = path.join(currentDir, item);
      const stat = fs.statSync(fullPath);
      if (stat.isDirectory()) scan(fullPath, path.join(relPath, item));
      else if (item.toLowerCase().endsWith('.md')) files.push({ path: fullPath, relPath: path.join(relPath, item) });
    }
  }
  scan(dir);
  return files;
}

async function uploadMarkdownFile(file) {
  const content = fs.readFileSync(file.path, 'utf8');
  const chunks = splitIntoChunks(content);
  if (chunks.length === 0) return 0;
  const metadata = parseMetadata(file.relPath);
  const embeddings = [];
  for (const chunk of chunks) embeddings.push(await createEmbedding(chunk, EMBEDDING));
  const rel = normalizedRelPath(file.relPath);
  const pageId = `manual:${rel}`;
  const rows = buildChunkRows({
    owner: SINGLE_USER_OPENID,
    pageId,
    chunks,
    embeddings,
    notebook: metadata.notebook,
    notebookId: `manual:${metadata.notebook}`,
    section: metadata.section,
    sectionId: `manual:${metadata.notebook}/${metadata.section}`,
    pageTitle: metadata.title,
    pageUrl: '',
    modifiedAt: new Date().toISOString()
  });
  return replacePageRows({ supabaseUrl: SUPABASE_URL, serviceKey: SUPABASE_SERVICE_KEY, owner: SINGLE_USER_OPENID, pageId, rows });
}

async function main() {
  const notesDir = process.argv[2];
  if (!notesDir) {
    console.error('❌ 用法: node upload-notes.js <markdown文件夹路径>');
    process.exitCode = 1;
    return null;
  }
  if (!fs.existsSync(notesDir)) {
    console.error(`❌ 目录不存在: ${notesDir}`);
    process.exitCode = 1;
    return null;
  }
  const missing = [];
  if (!SUPABASE_URL) missing.push('SUPABASE_URL');
  if (!SUPABASE_SERVICE_KEY) missing.push('SUPABASE_SERVICE_KEY');
  if (!SINGLE_USER_OPENID) missing.push(OWNER_CONFIG_ERROR || 'SINGLE_USER_OPENID');
  if (!EMBEDDING.apiKey) missing.push('OPENAI_API_KEY（或 EMBEDDING_API_KEY）');
  if (missing.length) {
    console.error('❌ 缺少环境变量: ' + missing.join(', '));
    console.error('请复制 .env.example 为 .env.local 并填写；云函数环境变量需在微信云开发控制台另行配置。');
    process.exitCode = 1;
    return null;
  }

  const files = getAllMarkdownFiles(notesDir);
  console.log(`🚀 开始导入 ${files.length} 个 Markdown 文件（Embedding: ${EMBEDDING.model}）`);
  let totalChunks = 0;
  let failedFiles = 0;
  let processedFiles = 0;
  for (const file of files) {
    processedFiles++;
    console.log(`[${processedFiles}/${files.length}] ${normalizedRelPath(file.relPath)}`);
    try {
      const count = await uploadMarkdownFile(file);
      totalChunks += count;
      if (count === 0) console.log('  ⏭ 无有效内容，跳过');
      else console.log(`  ✅ 写入 ${count} 个片段`);
    } catch (err) {
      failedFiles++;
      console.error(`  ❌ 失败: ${err.message}`);
    }
  }
  console.log('📊 ===== 导入完成 =====');
  console.log(`📄 文件总数: ${files.length}`);
  console.log(`✅ 成功片段: ${totalChunks}`);
  console.log(`❌ 失败文件: ${failedFiles}`);
  if (failedFiles > 0) process.exitCode = 1;
  return { totalChunks, failedFiles, files: files.length };
}

if (require.main === module) {
  main().catch((err) => {
    console.error('Fatal error:', err);
    process.exitCode = 1;
  });
}

module.exports = { getAllMarkdownFiles, uploadMarkdownFile, main };
