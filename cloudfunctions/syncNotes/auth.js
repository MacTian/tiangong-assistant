'use strict';

function getAllowedOpenIds(env) {
  return String((env || process.env).SINGLE_USER_OPENID || '')
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean);
}

function getOpenId(cloud) {
  try {
    const context = cloud.getWXContext() || {};
    return context.OPENID || context.FROM_OPENID || '';
  } catch (err) {
    return '';
  }
}

function requireAllowed(cloud, env) {
  const openid = getOpenId(cloud);
  const allowlist = getAllowedOpenIds(env);
  if (!openid) return { ok: false, reason: 'missing_openid' };
  if (allowlist.length === 0) return { ok: false, reason: 'allowlist_not_configured' };
  if (!allowlist.includes(openid)) return { ok: false, reason: 'openid_not_allowed' };
  return { ok: true, openid };
}

module.exports = { getAllowedOpenIds, getOpenId, requireAllowed };
