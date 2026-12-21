// cloudfunctions/authPollToken/index.js
const crypto = require('crypto');
const cloud = require('wx-server-sdk');
cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV });
const { requireAllowed } = require('./auth');
const db = cloud.database();

const AZURE_CLIENT_ID = process.env.AZURE_CLIENT_ID || '';
const AZURE_TENANT_ID = process.env.AZURE_TENANT_ID || 'common';
const MS_TOKEN_URL = `https://login.microsoftonline.com/${encodeURIComponent(AZURE_TENANT_ID)}/oauth2/v2.0/token`;

function tokenDocId(owner) {
  return crypto.createHash('sha256').update(`token:${owner}`).digest('hex').slice(0, 32);
}

exports.main = async (event, context) => {
  const auth = requireAllowed(cloud);
  if (!auth.ok) return { code: 403, message: '当前微信用户无权访问该个人知识库' };
  const owner = auth.openid;
  try {
    const authRecord = await db.collection('auth_state')
      .where({ owner_openid: owner })
      .limit(100)
      .get();
    const pending = (authRecord.data || [])
      .filter((item) => item.status === 'pending')
      .sort((a, b) => new Date(b.createdAt || 0).getTime() - new Date(a.createdAt || 0).getTime());

    if (pending.length === 0) {
      return { code: 0, data: { status: 'no_pending' } };
    }

    const record = pending[0];

    if (new Date() > record.expiresAt) {
      await db.collection('auth_state').doc(record._id).update({
        data: { status: 'expired' }
      });
      return { code: 0, data: { status: 'expired' } };
    }

    const params = [
      `client_id=${encodeURIComponent(AZURE_CLIENT_ID)}`,
      'grant_type=urn%3Aietf%3Aparams%3Aoauth%3Agrant-type%3Adevice_code',
      `device_code=${encodeURIComponent(record.deviceCode)}`
    ];
    if (process.env.AZURE_CLIENT_SECRET) {
      params.push(`client_secret=${encodeURIComponent(process.env.AZURE_CLIENT_SECRET)}`);
    }
    const postBody = params.join('&');

    const tokenRes = await fetch(MS_TOKEN_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: postBody
    });

    const tokenData = await tokenRes.json();

    if (tokenData.error === 'authorization_pending') {
      return { code: 0, data: { status: 'pending' } };
    }

    if (tokenData.error === 'slow_down') {
      return { code: 0, data: { status: 'slow_down' } };
    }

    if (tokenData.access_token) {
      const expiresAt = new Date(Date.now() + tokenData.expires_in * 1000);
      await db.collection('ms_graph_token').doc(tokenDocId(owner)).set({
        data: {
          owner_openid: owner,
          accessToken: tokenData.access_token,
          refreshToken: tokenData.refresh_token,
          expiresAt,
          createdAt: new Date()
        }
      });

      await db.collection('auth_state').doc(record._id).update({
        data: { status: 'authorized', authorizedAt: new Date() }
      });

      return { code: 0, data: { status: 'authorized' } };
    }

    await db.collection('auth_state').doc(record._id).update({
      data: { status: 'error', error: tokenData.error || 'unknown_error' }
    });
    return { code: 0, data: { status: 'error', error: tokenData.error } };
  } catch (err) {
    console.error('authPollToken error:', err);
    return { code: 500, message: '轮询异常' };
  }
};
