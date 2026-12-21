'use strict';
const cloud = require('wx-server-sdk');
cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV });
const { requireAllowed } = require('./auth');
const { parseCountFromContentRange } = require('./lib');

const SUPABASE_URL = process.env.SUPABASE_URL || '';
const SUPABASE_SERVICE_KEY = process.env.SUPABASE_SERVICE_KEY || '';

exports.main = async () => {
  const auth = requireAllowed(cloud);
  if (!auth.ok) return { code: 403, message: '当前微信用户无权访问该个人知识库' };
  const owner = auth.openid;
  if (!SUPABASE_URL || !SUPABASE_SERVICE_KEY) {
    return { code: 500, message: '知识库统计服务未配置' };
  }
  try {
    const res = await fetch(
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
    if (!res.ok) {
      console.error('getKnowledgeBaseStats error:', res.status);
      return { code: 502, message: '获取知识库统计失败' };
    }
    return { code: 0, data: { totalChunks: parseCountFromContentRange(res.headers.get('content-range')) } };
  } catch (err) {
    console.error('getKnowledgeBaseStats error:', err);
    return { code: 502, message: '获取知识库统计失败' };
  }
};
