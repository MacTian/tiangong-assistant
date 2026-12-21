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
      .field({ notebook: true, notebook_id: true, section: true, section_id: true, page_id: true })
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

exports.main = async () => {
  const auth = requireAllowed(cloud);
  if (!auth.ok) return { code: 403, message: '当前微信用户无权访问该个人知识库' };
  const owner = auth.openid;
  try {
    const metadata = await getAllDocs(owner);
    const notebookMap = new Map();
    for (const item of metadata) {
      const notebookId = item.notebook_id || `name:${item.notebook || '未命名'}`;
      const sectionId = item.section_id || `name:${item.section || '未命名'}`;
      if (!notebookMap.has(notebookId)) {
        notebookMap.set(notebookId, {
          id: notebookId,
          name: item.notebook || '未命名笔记本',
          pageCount: 0,
          sectionMap: new Map()
        });
      }
      const notebook = notebookMap.get(notebookId);
      notebook.pageCount++;
      if (!notebook.sectionMap.has(sectionId)) {
        notebook.sectionMap.set(sectionId, {
          id: sectionId,
          name: item.section || '未命名分区',
          pageCount: 0
        });
      }
      notebook.sectionMap.get(sectionId).pageCount++;
    }
    const notebooks = [...notebookMap.values()]
      .map((notebook) => ({
        id: notebook.id,
        name: notebook.name,
        pageCount: notebook.pageCount,
        sections: [...notebook.sectionMap.values()].sort((a, b) => a.name.localeCompare(b.name, 'zh'))
      }))
      .sort((a, b) => a.name.localeCompare(b.name, 'zh'));
    return { code: 0, data: { notebooks } };
  } catch (err) {
    console.error('getNotebooks error:', err);
    return { code: 500, message: '获取笔记本列表失败' };
  }
};
