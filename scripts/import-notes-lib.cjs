'use strict';

function parseMetadata(relPath) {
  const parts = String(relPath).split(/[\\/]+/).filter(Boolean);
  let title = '未命名页面';
  let section = '未命名分区';
  let notebook = '未命名笔记本';
  if (parts.length >= 1) title = parts[parts.length - 1].replace(/\.md$/i, '').trim() || title;
  if (parts.length >= 2) section = parts[parts.length - 2].trim() || section;
  if (parts.length >= 3) notebook = parts[parts.length - 3].trim() || notebook;
  return { notebook, section, title };
}

function normalizedRelPath(relPath) {
  return String(relPath).replace(/\\/g, '/').replace(/^\.\//, '');
}

function resolveImportOwner(env) {
  const source = env || process.env;
  const allowlist = String(source.SINGLE_USER_OPENID || '').split(',').map((item) => item.trim()).filter(Boolean);
  if (allowlist.length === 0) throw new Error('缺少 SINGLE_USER_OPENID');
  const preferred = String(source.IMPORT_OWNER_OPENID || '').trim();
  if (preferred) {
    if (!allowlist.includes(preferred)) throw new Error('IMPORT_OWNER_OPENID 必须属于 SINGLE_USER_OPENID 白名单');
    return preferred;
  }
  if (allowlist.length !== 1) throw new Error('SINGLE_USER_OPENID 包含多个 owner，请设置 IMPORT_OWNER_OPENID 指定导入到哪一个');
  return allowlist[0];
}

async function replacePageRows({ supabaseUrl, serviceKey, owner, pageId, rows, fetchImpl }) {
  if (!supabaseUrl || !serviceKey) throw new Error('Supabase 配置缺失');
  if (!owner) throw new Error('缺少 SINGLE_USER_OPENID');
  if (!pageId) throw new Error('缺少 pageId');
  const res = await (fetchImpl || fetch)(`${supabaseUrl}/rest/v1/rpc/replace_note_chunks`, {
    method: 'POST',
    headers: {
      apikey: serviceKey,
      Authorization: `Bearer ${serviceKey}`,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify({ p_owner: owner, p_page_id: pageId, p_chunks: rows || [] })
  });
  if (!res.ok) {
    const detail = await res.text().catch(() => '');
    throw new Error(`写入向量失败: ${res.status}${detail ? ' ' + detail.slice(0, 200) : ''}`);
  }
  return (rows || []).length;
}

module.exports = { parseMetadata, normalizedRelPath, resolveImportOwner, replacePageRows };
