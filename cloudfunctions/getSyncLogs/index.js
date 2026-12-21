'use strict';
const cloud = require('wx-server-sdk');
cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV });
const { requireAllowed } = require('./auth');
const db = cloud.database();
const PAGE_SIZE = 100;

async function getAllLogs(owner) {
  const all = [];
  let offset = 0;
  while (true) {
    const res = await db.collection('sync_logs')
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
  let limit = Number(event.limit === undefined ? 20 : event.limit);
  if (!Number.isFinite(limit)) limit = 20;
  limit = Math.min(Math.max(Math.floor(limit), 1), 100);
  try {
    const logs = (await getAllLogs(owner))
      .sort((a, b) => new Date(b.syncTime || 0).getTime() - new Date(a.syncTime || 0).getTime())
      .slice(0, limit);
    const latest = logs[0];
    return {
      code: 0,
      data: {
        logs,
        totalChunks: latest && typeof latest.totalChunks === 'number' ? latest.totalChunks : 0,
        lastSyncTime: latest ? latest.syncTime || null : null
      }
    };
  } catch (err) {
    console.error('getSyncLogs error:', err);
    return { code: 500, message: '获取同步日志失败' };
  }
};
