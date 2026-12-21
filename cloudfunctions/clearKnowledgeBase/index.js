'use strict';
const cloud = require('wx-server-sdk');
cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV });
const { requireAllowed } = require('./auth');
const db = cloud.database();

const SUPABASE_URL = process.env.SUPABASE_URL || '';
const SUPABASE_SERVICE_KEY = process.env.SUPABASE_SERVICE_KEY || '';
const BATCH_SIZE = 100;

async function clearCloudCollection(name, owner) {
  while (true) {
    const batch = await db.collection(name).where({ owner_openid: owner }).limit(BATCH_SIZE).get();
    const rows = batch.data || [];
    if (rows.length === 0) break;
    for (const item of rows) {
      await db.collection(name).doc(item._id).remove();
    }
    if (rows.length < BATCH_SIZE) break;
  }
}

exports.main = async () => {
  const auth = requireAllowed(cloud);
  if (!auth.ok) return { code: 403, message: '当前微信用户无权访问该个人知识库' };
  const owner = auth.openid;
  if (!SUPABASE_URL || !SUPABASE_SERVICE_KEY) return { code: 500, message: 'Supabase 服务端配置缺失' };

  try {
    const res = await fetch(
      `${SUPABASE_URL}/rest/v1/note_chunks?owner_openid=eq.${encodeURIComponent(owner)}`,
      {
        method: 'DELETE',
        headers: {
          apikey: SUPABASE_SERVICE_KEY,
          Authorization: `Bearer ${SUPABASE_SERVICE_KEY}`,
          Prefer: 'return=minimal'
        }
      }
    );
    if (!res.ok) {
      console.error('clearKnowledgeBase supabase delete error:', res.status);
      return { code: 502, message: '清空向量库失败，知识库未删除任何本地数据' };
    }

    await clearCloudCollection('note_metadata', owner);
    await clearCloudCollection('sync_logs', owner);
    return { code: 0, data: null, message: '知识库已清空' };
  } catch (err) {
    console.error('clearKnowledgeBase error:', err);
    return { code: 500, message: '清空未完全成功，请稍后重试' };
  }
};
