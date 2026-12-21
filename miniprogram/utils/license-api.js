// License Server API wrapper. The admin token lives only in module memory.
const BASE_URL = 'https://mylicense.up.railway.app';

let adminToken = '';
let legacyStorageCleared = false;

function cleanupLegacyStorage() {
  if (legacyStorageCleared) return;
  legacyStorageCleared = true;
  try { wx.removeStorageSync('admin_token'); } catch (err) { /* ignore */ }
}

function getToken() {
  cleanupLegacyStorage();
  return adminToken;
}

function setToken(token) {
  cleanupLegacyStorage();
  adminToken = typeof token === 'string' ? token : '';
}

function clearToken() {
  adminToken = '';
  cleanupLegacyStorage();
  try { wx.removeStorageSync('admin_token'); } catch (err) { /* ignore */ }
}

function isLoggedIn() {
  return !!getToken();
}

function unwrapEnvelope(data) {
  if (data && data.success === false) throw new Error(data.message || '请求失败');
  if (data === undefined || data === null) throw new Error('服务端返回空响应');
  return data;
}

function request(options) {
  const token = getToken();
  if (!token) return Promise.reject(new Error('请先登录'));
  return new Promise((resolve, reject) => {
    wx.request({
      url: BASE_URL + options.url,
      method: options.method || 'GET',
      data: options.data || {},
      header: {
        'Content-Type': 'application/json',
        Cookie: 'auth_token=' + token
      },
      success(res) {
        if (res.statusCode >= 200 && res.statusCode < 300) {
          try { resolve(unwrapEnvelope(res.data)); } catch (err) { reject(err); }
        } else if (res.statusCode === 401) {
          clearToken();
          reject(new Error('登录已过期，请重新登录'));
        } else {
          reject(new Error((res.data && res.data.message) || ('请求失败: ' + res.statusCode)));
        }
      },
      fail(err) {
        reject(new Error((err && err.errMsg) || '网络错误'));
      }
    });
  });
}

function login(username, password) {
  return new Promise((resolve, reject) => {
    wx.request({
      url: BASE_URL + '/api/admin/login',
      method: 'POST',
      data: { Username: username, Password: password },
      header: { 'Content-Type': 'application/json' },
      success(res) {
        if (res.statusCode >= 200 && res.statusCode < 300) {
          try { resolve(unwrapEnvelope(res.data)); } catch (err) { reject(err); }
        } else {
          reject(new Error((res.data && res.data.message) || ('登录失败: ' + res.statusCode)));
        }
      },
      fail(err) {
        reject(new Error((err && err.errMsg) || '网络错误'));
      }
    });
  });
}

function getRequests() { return request({ url: '/api/admin/requests' }); }
function approveRequest(data) { return request({ url: '/api/admin/approve', method: 'POST', data }); }
function rejectRequest(requestCode) { return request({ url: '/api/admin/reject', method: 'POST', data: { RequestCode: requestCode } }); }
function getLicenses() { return request({ url: '/api/admin/licenses' }); }
function revokeLicense(code) { return request({ url: '/api/admin/revoke', method: 'POST', data: { Code: code } }); }
function getLogs() { return request({ url: '/api/admin/logs' }); }
function getHistory() { return request({ url: '/api/admin/history' }); }
function offlineActivate(fingerprintData) { return request({ url: '/api/admin/offline-activate', method: 'POST', data: fingerprintData }); }
function verifyLicenseFile(licenseFileBase64) {
  return request({ url: '/api/admin/verify-license-file', method: 'POST', data: { LicenseFileBase64: licenseFileBase64 } });
}

module.exports = {
  BASE_URL,
  getToken,
  setToken,
  clearToken,
  isLoggedIn,
  login,
  getRequests,
  approveRequest,
  rejectRequest,
  getLicenses,
  revokeLicense,
  getLogs,
  getHistory,
  offlineActivate,
  verifyLicenseFile
};
