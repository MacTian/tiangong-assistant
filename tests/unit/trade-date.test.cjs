const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');

const root = path.resolve(__dirname, '..', '..');
const modulePath = path.join(root, 'miniprogram/utils/trade-date.js');

function loadTradeDate(wx) {
  const previous = global.wx;
  global.wx = wx;
  delete require.cache[require.resolve(modulePath)];
  const api = require(modulePath);
  return { api, restore() { global.wx = previous; delete require.cache[require.resolve(modulePath)]; } };
}

test('holiday cache is reused within the year and invalidated across New Year', async () => {
  let requests = 0;
  const cache = new Map();
  const wx = {
    getStorageSync(key) { return cache.get(key); },
    setStorageSync(key, value) { cache.set(key, value); },
    request(options) {
      requests++;
      options.success({ statusCode: 200, data: { '2026': { holiday: ['2026-10-01'] }, '2027': { holiday: ['2027-01-01'] } } });
      return { abort() {} };
    }
  };
  const { api, restore } = loadTradeDate(wx);
  try {
    const dec = new Date('2026-12-20T04:00:00Z');
    const first = await api.loadHoliday({ now: dec });
    assert.ok(first && first['2026']);
    assert.equal(requests, 1);
    await api.loadHoliday({ now: new Date('2026-12-21T04:00:00Z') });
    assert.equal(requests, 1);
    await api.loadHoliday({ now: new Date('2027-01-02T04:00:00Z') });
    assert.equal(requests, 2, 'a cached holiday table must not leak into the next year');
    assert.equal(api.isTradeDay(new Date('2026-12-20T04:00:00Z')), false, 'Sunday is never a trading day');
  } finally {
    restore();
  }
});

test('holiday timeout returns null and does not block or mark a weekday holiday as trading', async () => {
  const wx = {
    getStorageSync() { return null; },
    setStorageSync() {},
    request() { return { abort() {} }; }
  };
  const { api, restore } = loadTradeDate(wx);
  try {
    const result = await api.loadHoliday({ now: new Date('2026-12-21T04:00:00Z'), timeoutMs: 10 });
    assert.equal(result, null);
    // 2026-12-21 is a Monday; without holiday data we fall back to weekday judgement.
    const monday = new Date('2026-12-21T02:00:00Z');
    assert.equal(api.isTradeDay(monday), true);
    api.setHolidayDataForTests({ '2026': { holiday: ['2026-12-21'] } });
    assert.equal(api.isTradeDay(monday), false);
  } finally {
    restore();
  }
});
