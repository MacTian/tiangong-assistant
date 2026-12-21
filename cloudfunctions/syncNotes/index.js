'use strict';
const crypto = require('crypto');
const cloud = require('wx-server-sdk');
cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV });
const { requireAllowed } = require('./auth');
const {
  getEmbeddingConfig,
  graphGetAll,
  graphGetPageHtml,
  htmlToText,
  splitIntoChunks,
  createEmbedding,
  buildChunkRows,
  parseCountFromContentRange
} = require('./lib');

const db = cloud.database();
const SUPABASE_URL = process.env.SUPABASE_URL || '';
const SUPABASE_SERVICE_KEY = process.env.SUPABASE_SERVICE_KEY || '';
const PAGE_SIZE = 100;
const SYNC_VERSION = 2;
const refreshInFlight = new Map();

function hashId(prefix, value) {
  return crypto.createHash('sha256').update(`${prefix}:${value}`).digest('hex').slice(0, 32);
}

function tokenDocId(owner) {
  return hashId('token', owner);
}

function metaDocId(owner, pageId) {
  return hashId('meta', `${owner}:${pageId}`);
}

async function getDocOrNull(docRef) {
  try {
    const res = await docRef.get();
    return res.data || null;
  } catch (err) {
    return null;
  }
}

async function getAllDocs(collectionName, where, fields) {
  const all = [];
  let offset = 0;
  while (true) {
    let query = db.collection(collectionName).where(where);
    if (fields) query = query.field(fields);
    const res = await query.skip(offset).limit(PAGE_SIZE).get();
    const batch = res.data || [];
    all.push(...batch);
    if (batch.length < PAGE_SIZE) break;
    offset += PAGE_SIZE;
  }
  return all;
}

async function refreshToken(owner, refreshTokenValue, fetchImpl) {
  if (refreshInFlight.has(owner)) return refreshInFlight.get(owner);
  const task = (async () => {
    if (!refreshTokenValue) throw new Error('缺少刷新令牌，请重新授权 OneNote');
    const tenant = encodeURIComponent(process.env.AZURE_TENANT_ID || 'common');
    const tokenUrl = `https://login.microsoftonline.com/${tenant}/oauth2/v2.0/token`;
    const params = [
      `client_id=${encodeURIComponent(process.env.AZURE_CLIENT_ID || '')}`,
      'grant_type=refresh_token',
      `refresh_token=${encodeURIComponent(refreshTokenValue)}`,
      `scope=${encodeURIComponent('https://graph.microsoft.com/Notes.Read offline_access')}`
    ];
    if (process.env.AZURE_CLIENT_SECRET) {
      params.push(`client_secret=${encodeURIComponent(process.env.AZURE_CLIENT_SECRET)}`);
    }
    const res = await (fetchImpl || fetch)(tokenUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: params.join('&')
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data.access_token) throw new Error('Token 刷新失败，请重新授权 OneNote');
    const next = {
      owner_openid: owner,
      accessToken: data.access_token,
      refreshToken: data.refresh_token || refreshTokenValue,
      expiresAt: new Date(Date.now() + Number(data.expires_in || 3600) * 1000),
      createdAt: new Date()
    };
    await db.collection('ms_graph_token').doc(tokenDocId(owner)).set({ data: next });
    return next.accessToken;
  })().finally(() => refreshInFlight.delete(owner));
  refreshInFlight.set(owner, task);
  return task;
}

async function getValidToken(owner, fetchImpl) {
  const record = await getDocOrNull(db.collection('ms_graph_token').doc(tokenDocId(owner)));
  if (!record || !record.accessToken) throw new Error('未授权 OneNote，请先在设置页完成授权');
  const expiresAt = record.expiresAt ? new Date(record.expiresAt).getTime() : 0;
  if (expiresAt < Date.now() + 5 * 60 * 1000) {
    return refreshToken(owner, record.refreshToken, fetchImpl);
  }
  return record.accessToken;
}

async function replaceChunks(owner, pageId, rows, fetchImpl) {
  if (!SUPABASE_URL || !SUPABASE_SERVICE_KEY) throw new Error('Supabase 服务端配置缺失');
  const res = await (fetchImpl || fetch)(`${SUPABASE_URL}/rest/v1/rpc/replace_note_chunks`, {
    method: 'POST',
    headers: {
      apikey: SUPABASE_SERVICE_KEY,
      Authorization: `Bearer ${SUPABASE_SERVICE_KEY}`,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify({ p_owner: owner, p_page_id: pageId, p_chunks: rows })
  });
  if (!res.ok) throw new Error(`向量写入失败: ${res.status}`);
  return rows.length;
}

async function countChunks(owner, fetchImpl) {
  const res = await (fetchImpl || fetch)(
    `${SUPABASE_URL}/rest/v1/note_chunks?owner_openid=eq.${encodeURIComponent(owner)}&select=id`,
    {
      method: 'HEAD',
      headers: {
        apikey: SUPABASE_SERVICE_KEY,
        Authorization: `Bearer ${SUPABASE_SERVICE_KEY}`,
        Prefer: 'count=exact'
      }
    }
  );
  if (!res.ok) throw new Error(`知识库统计失败: ${res.status}`);
  return parseCountFromContentRange(res.headers.get('content-range'));
}

async function getSectionsForNotebooks(owner, notebooks, token, fetchImpl) {
  const allSections = await graphGetAll(
    '/me/onenote/sections?$expand=parentNotebook&$top=100',
    token,
    fetchImpl
  );
  const selectedIds = new Set(notebooks.map((notebook) => notebook.id));
  const sections = allSections.filter((section) => section.parentNotebook && selectedIds.has(section.parentNotebook.id));
  for (const notebook of notebooks) {
    if (sections.some((section) => section.parentNotebook && section.parentNotebook.id === notebook.id)) continue;
    const direct = await graphGetAll(
      `/me/onenote/notebooks/${encodeURIComponent(notebook.id)}/sections?$top=100`,
      token,
      fetchImpl
    );
    sections.push(...direct.map((section) => ({
      ...section,
      parentNotebook: { id: notebook.id, displayName: notebook.displayName || '' }
    })));
  }
  const unique = new Map();
  for (const section of sections) unique.set(section.id, section);
  return [...unique.values()];
}

exports.main = async (event = {}) => {
  const auth = requireAllowed(cloud);
  if (!auth.ok) return { code: 403, message: '当前微信用户无权访问该个人知识库' };
  const owner = auth.openid;
  const startTime = Date.now();
  let added = 0;
  let updated = 0;
  let deleted = 0;
  let errors = 0;
  const errorDetails = [];

  try {
    if (!SUPABASE_URL || !SUPABASE_SERVICE_KEY) return { code: 500, message: 'Supabase 服务端配置缺失' };
    const embedConfig = getEmbeddingConfig(process.env);
    if (!embedConfig.apiKey) return { code: 500, message: '未配置 Embedding API Key（OPENAI_API_KEY / EMBEDDING_API_KEY）' };

    const token = await getValidToken(owner);
    const allNotebooks = await graphGetAll('/me/onenote/notebooks?$select=id,displayName&$top=100', token);
    const requestedIds = Array.isArray(event.notebookIds)
      ? new Set(event.notebookIds.filter((id) => typeof id === 'string' && id.trim()).map((id) => id.trim()))
      : null;
    const notebooks = requestedIds ? allNotebooks.filter((notebook) => requestedIds.has(notebook.id)) : allNotebooks;
    if (requestedIds && requestedIds.size > 0 && notebooks.length === 0) {
      return { code: 400, message: '所选笔记本不存在或无权访问' };
    }

    const sections = await getSectionsForNotebooks(owner, notebooks, token);
    const existingDocs = await getAllDocs('note_metadata', { owner_openid: owner });
    const existingByPage = new Map(existingDocs.map((doc) => [doc.page_id, doc]));
    const selectedNotebookIds = new Set(notebooks.map((notebook) => notebook.id));
    const scopedExisting = requestedIds
      ? existingDocs.filter((doc) => selectedNotebookIds.has(doc.notebook_id))
      : existingDocs;
    const seenPageIds = new Set();

    for (const section of sections) {
      const notebook = section.parentNotebook || {};
      const notebookName = notebook.displayName || '未命名笔记本';
      const pages = await graphGetAll(
        `/me/onenote/sections/${encodeURIComponent(section.id)}/pages?$select=id,title,lastModifiedDateTime,createdDateTime,links&$top=100`,
        token
      );
      for (const page of pages) {
        try {
          const existing = existingByPage.get(page.id) || null;
          if (
            existing &&
            existing.sync_version === SYNC_VERSION &&
            existing.modified_at === page.lastModifiedDateTime &&
            typeof existing.chunk_count === 'number'
          ) {
            seenPageIds.add(page.id);
            continue;
          }

          const html = await graphGetPageHtml(page.id, token);
          const textContent = htmlToText(html);
          const chunks = splitIntoChunks(textContent);
          const embeddings = [];
          for (const chunk of chunks) embeddings.push(await createEmbedding(chunk, embedConfig));

          const pageUrl = page.links && page.links.oneNoteWebUrl ? page.links.oneNoteWebUrl.href || '' : '';
          const rows = buildChunkRows({
            owner,
            pageId: page.id,
            chunks,
            embeddings,
            notebook: notebookName,
            notebookId: notebook.id || '',
            section: section.displayName || '未命名分区',
            sectionId: section.id || '',
            pageTitle: page.title || '无标题',
            pageUrl,
            modifiedAt: page.lastModifiedDateTime || null
          });

          await replaceChunks(owner, page.id, rows);
          await db.collection('note_metadata').doc(metaDocId(owner, page.id)).set({
            data: {
              owner_openid: owner,
              page_id: page.id,
              notebook_id: notebook.id || '',
              notebook: notebookName,
              section_id: section.id || '',
              section: section.displayName || '未命名分区',
              title: page.title || '无标题',
              page_url: pageUrl,
              text_content: textContent,
              modified_at: page.lastModifiedDateTime || '',
              synced_at: new Date(),
              chunk_count: rows.length,
              sync_version: SYNC_VERSION
            }
          });
          seenPageIds.add(page.id);
          if (existing) updated++;
          else added++;
        } catch (pageErr) {
          console.error(`Page ${page.id} sync error:`, pageErr.message);
          errors++;
          errorDetails.push({ pageId: page.id, title: page.title || '', error: pageErr.message || '未知错误' });
        }
      }
    }

    for (const stale of scopedExisting) {
      if (!stale.page_id || seenPageIds.has(stale.page_id)) continue;
      try {
        await replaceChunks(owner, stale.page_id, []);
        await db.collection('note_metadata').doc(stale._id).remove();
        deleted++;
      } catch (staleErr) {
        console.error(`Stale page ${stale.page_id} cleanup error:`, staleErr.message);
        errors++;
        errorDetails.push({ pageId: stale.page_id, title: stale.title || '', error: staleErr.message || '删除旧页失败' });
      }
    }

    let totalChunks = null;
    try {
      totalChunks = await countChunks(owner);
    } catch (countErr) {
      console.error('countChunks error:', countErr.message);
    }

    const duration = Math.round((Date.now() - startTime) / 1000);
    const status = errors > 0 ? 'partial' : 'success';
    await db.collection('sync_logs').add({
      data: {
        owner_openid: owner,
        syncTime: new Date(),
        type: 'incremental',
        added,
        updated,
        deleted,
        errors,
        totalChunks,
        errorDetails: errorDetails.slice(0, 20),
        duration,
        status
      }
    });

    return {
      code: 0,
      data: { added, updated, deleted, errors, duration, totalChunks, status },
      message: errors > 0 ? `同步部分完成：新增 ${added} 篇，更新 ${updated} 篇，${errors} 个错误` : '同步完成'
    };
  } catch (err) {
    console.error('syncNotes error:', err);
    return { code: 500, message: `同步失败：${err.message}` };
  }
};
