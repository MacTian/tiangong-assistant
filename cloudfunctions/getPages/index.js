'use strict';
const cloud = require('wx-server-sdk');
cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV });
const { requireAllowed } = require('./auth');
const db = cloud.database();
const PAGE_SIZE = 100;

async function getAllDocs(owner) {
  const all = [];
  let offset = 0;
  while (true) {
    const res = await db.collection('note_metadata')
      .where({ owner_openid: owner })
      .field({ page_id: true, title: true, modified_at: true, notebook_id: true, section_id: true })
      .skip(offset)
      .limit(PAGE_SIZE)
      .get();
    const batch = res.data || [];
    all.push(...batch);
    if (batch.length < PAGE_SIZE) break;
    offset += PAGE_SIZE;
  }
  return all;
}

exports.main = async (event = {}) => {
  const auth = requireAllowed(cloud);
  if (!auth.ok) return { code: 403, message: '当前微信用户无权访问该个人知识库' };
  const owner = auth.openid;
  const { notebookId, sectionId } = event;
  if (!notebookId || !sectionId) return { code: 400, message: '缺少 notebookId 或 sectionId' };
  try {
    const docs = await getAllDocs(owner);
    const pages = docs
      .filter((doc) => doc.notebook_id === String(notebookId) && doc.section_id === String(sectionId))
      .map((doc) => ({
        id: doc.page_id,
        title: doc.title || '无标题',
        modifiedAt: doc.modified_at || ''
      }))
      .sort((a, b) => String(b.modifiedAt).localeCompare(String(a.modifiedAt)));
    return { code: 0, data: { pages } };
  } catch (err) {
    console.error('getPages error:', err);
    return { code: 500, message: '获取页面列表失败' };
  }
};
