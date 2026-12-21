// cloudfunctions/getPages/index.js
const cloud = require('wx-server-sdk');
cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV });
const { requireAllowed } = require('./auth');
const db = cloud.database();

exports.main = async (event, context) => {
  const auth = requireAllowed(cloud);
  if (!auth.ok) return { code: 403, message: '当前微信用户无权访问该个人知识库' };
  const owner = auth.openid;
  const { sectionId, notebookName, sectionName } = event;

  try {
    const query = {};
    if (notebookName) query.notebook = notebookName;
    if (sectionName) query.section = sectionName;

    const pages = await db.collection('note_metadata')
      .where(query)
      .field({
        page_id: true,
        notebook: true,
        section: true,
        title: true,
        modified_at: true
      })
      .orderBy('modified_at', 'desc')
      .get();

    return { code: 0, data: { pages: pages.data } };
  } catch (err) {
    console.error('getPages error:', err);
    return { code: 500, message: '获取页面列表失败' };
  }
};
