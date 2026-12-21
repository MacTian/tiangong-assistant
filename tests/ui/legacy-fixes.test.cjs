const test = require('node:test');
const assert = require('node:assert/strict');
const { loadPage } = require('../helpers/page-harness.cjs');

test('offline license activation validates the payload and copies a usable JSON file on mobile', async () => {
  const fileText = '{"code":"ABC","type":0}';
  const base64 = Buffer.from(fileText, 'utf8').toString('base64');
  let clipboard = '';
  let modal = null;
  const licenseApi = {
    async offlineActivate() {
      return { success: true, data: { licenseCode: 'ABC', licenseFileBase64: base64, type: 0 } };
    }
  };
  const page = loadPage('pages/admin/offline/offline.js', {
    modules: {
      '../../../utils/license-api': licenseApi,
      '../../../utils/base64': require('../../miniprogram/utils/base64.js')
    },
    wx: {
      setClipboardData(options) { clipboard = options.data; if (options.success) options.success(); },
      showModal(options) { modal = options; }
    }
  });
  page.setData({ fingerprint: { deviceFingerprint: 'fp', deviceInfo: 'pc', softwareId: 'app' } });
  await page.doOfflineActivate();
  assert.equal(page.data.step, 3);
  assert.equal(page.data.licenseFileText, fileText);
  assert.equal(page.data.errorMsg, '');
  page.downloadLicenseFile();
  assert.equal(clipboard, fileText);
  assert.match(modal.title, /复制|授权文件/);
});

test('offline license activation rejects empty or invalid base64 instead of showing success', async () => {
  const licenseApi = {
    async offlineActivate() {
      return { success: true, data: { licenseCode: 'ABC', licenseFileBase64: '' } };
    }
  };
  const page = loadPage('pages/admin/offline/offline.js', {
    modules: {
      '../../../utils/license-api': licenseApi,
      '../../../utils/base64': require('../../miniprogram/utils/base64.js')
    }
  });
  page.setData({ fingerprint: { deviceFingerprint: 'fp' } });
  await page.doOfflineActivate();
  assert.equal(page.data.licenseResult, null);
  assert.match(page.data.errorMsg, /授权文件|base64|空/i);
});
