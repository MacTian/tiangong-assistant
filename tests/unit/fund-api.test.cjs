const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');

const root = path.resolve(__dirname, '..', '..');
const modulePath = path.join(root, 'miniprogram/utils/fund-api.js');
const previousWx = global.wx;

test('getFundData returns successful quotes and explicit failures instead of dropping them', async () => {
  global.wx = {
    request(options) {
      if (options.url.includes('000001')) {
        options.success({ statusCode: 200, data: 'jsonpgz({"fundcode":"000001","name":"好基金","dwjz":"1.0","gsz":"1.1","gszzl":"10.00","jzrq":"2026-12-18","gztime":"2026-12-21 10:00"});' });
      } else if (options.url.includes('000002')) {
        options.success({ statusCode: 200, data: 'bad jsonpgz data' });
      } else {
        options.fail({ errMsg: 'request:fail timeout' });
      }
    }
  };
  delete require.cache[require.resolve(modulePath)];
  const api = require(modulePath);
  try {
    const result = await api.getFundData('000001,000002,000003');
    assert.equal(result.items.length, 1);
    assert.equal(result.items[0].fundcode, '000001');
    assert.equal(result.failures.length, 2);
    assert.deepEqual(result.failures.map((item) => item.code), ['000002', '000003']);
    assert.ok(result.failures.every((item) => item.error));
  } finally {
    global.wx = previousWx;
    delete require.cache[require.resolve(modulePath)];
  }
});
