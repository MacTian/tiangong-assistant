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
  if (!event.pageId || typeof event.pageId !== 'string') return { code: 400, message: '缺少 pageId' };

  try {
    const docs = await getAllDocs(owner);
    const page = docs.find((doc) => doc.page_id === event.pageId);
    if (!page) return { code: 404, message: '页面不存在' };

    const textContent = page.text_content || '';
    const attachments = [];
    const linkRegex = /([^:\n]+):\s*(https?:\/\/[^\s]+)/g;
    let match;
    while ((match = linkRegex.exec(textContent)) !== null) {
      const label = match[1].trim();
      if (!label.startsWith('#') && /onenote/i.test(match[2])) {
        attachments.push({ name: label, url: match[2].trim() });
      }
    }
    return {
      code: 0,
      data: {
        id: page.page_id,
        title: page.title || '无标题',
        notebook: page.notebook || '',
        section: page.section || '',
        textContent,
        attachments,
        modifiedAt: page.modified_at || '',
        oneNoteUrl: page.page_url || ''
      }
    };
  } catch (err) {
    console.error('getPageDetail error:', err);
    return { code: 500, message: '获取页面详情失败' };
  }
};
