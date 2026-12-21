// cloudfunctions/authDeviceCode/index.js
const cloud = require('wx-server-sdk');
cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV });
const { requireAllowed } = require('./auth');
const db = cloud.database();

const AZURE_CLIENT_ID = process.env.AZURE_CLIENT_ID || '';
const AZURE_TENANT_ID = process.env.AZURE_TENANT_ID || 'common';
const MS_DEVICE_CODE_URL = `https://login.microsoftonline.com/${encodeURIComponent(AZURE_TENANT_ID)}/oauth2/v2.0/devicecode`;

exports.main = async (event, context) => {
  const auth = requireAllowed(cloud);
  if (!auth.ok) return { code: 403, message: '当前微信用户无权访问该个人知识库' };
  const owner = auth.openid;
  try {
    const params = [
      `client_id=${encodeURIComponent(AZURE_CLIENT_ID)}`,
      `scope=${encodeURIComponent('https://graph.microsoft.com/Notes.Read offline_access')}`
    ];
    if (process.env.AZURE_CLIENT_SECRET) {
      params.push(`client_secret=${encodeURIComponent(process.env.AZURE_CLIENT_SECRET)}`);
    }
    const postBody = params.join('&');

    const response = await fetch(MS_DEVICE_CODE_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: postBody
    });

    const deviceCodeData = await response.json();

    if (deviceCodeData.error) {
      return { code: 500, message: deviceCodeData.error_description || '获取设备码失败' };
    }

    // There should be only one live device-code attempt for this owner.
    // Mark old pending attempts superseded so polling can never select an
    // expired code from a long history of retries.
    const oldPending = await db.collection('auth_state')
      .where({ status: 'pending' })
      .limit(100)
      .get();
    for (const item of oldPending.data || []) {
      if (item.owner_openid === owner) {
        await db.collection('auth_state').doc(item._id).update({ data: { status: 'superseded' } });
      }
    }

    await db.collection('auth_state').add({
      data: {
        owner_openid: owner,
        deviceCode: deviceCodeData.device_code,
        userCode: deviceCodeData.user_code,
        verificationUrl: deviceCodeData.verification_uri,
        expiresAt: new Date(Date.now() + deviceCodeData.expires_in * 1000),
        pollInterval: deviceCodeData.interval || 5,
        status: 'pending',
        createdAt: new Date()
      }
    });

    return {
      code: 0,
      data: {
        userCode: deviceCodeData.user_code,
        verificationUrl: deviceCodeData.verification_uri,
        interval: deviceCodeData.interval || 5,
        expiresIn: deviceCodeData.expires_in,
        message: deviceCodeData.message
      }
    };
  } catch (err) {
    console.error('authDeviceCode error:', err);
    return { code: 500, message: '授权服务异常' };
  }
};
