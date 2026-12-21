const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { root, loadPage, flush, deferred } = require('../helpers/page-harness.cjs');

function memoryWxStorage() {
  const data = new Map();
  return {
    getStorageSync(key) { return data.get(key); },
    setStorageSync(key, value) { data.set(key, value); }
  };
}

test('finance page marks failed holdings unavailable and never shows a false zero total', async () => {
  const storage = memoryWxStorage();
  storage.setStorageSync('finance_holdings', [
    { code: '000001', name: '好基金', num: 100, cost: 1, sectors: [] },
    { code: '000002', name: '断网基金', num: 10, cost: 2, sectors: [] }
  ]);
  const api = {
    async getFundData() {
      return {
        items: [{ fundcode: '000001', name: '好基金', dwjz: '1.0000', gsz: '1.0500', gszzl: '5.00', jzrq: '2026-12-18', gztime: '2026-12-21 10:30' }],
        failures: [{ code: '000002', error: 'timeout' }]
      };
    }
  };
  const trade = {
    async loadHoliday() { return null; },
    isDuringTrading() { return true; }
  };
  const page = loadPage('pages/finance/index/index.js', {
    modules: { '../../../utils/fund-api': api, '../../../utils/trade-date': trade },
    wx: { ...storage, createSelectorQuery() { throw new Error('not used'); } }
  });
  await page.onShow();
  const byCode = Object.fromEntries(page.data.list.map((item) => [item.fundcode, item]));
  assert.equal(byCode['000001'].hasQuote, true);
  assert.equal(byCode['000001'].amount, 105);
  assert.equal(byCode['000002'].hasQuote, false);
  assert.equal(byCode['000002'].amount, null);
  assert.equal(page.data.summary.totalAmount, '--');
  assert.equal(page.data.summary.todayGains, '--');
  assert.match(page.data.errorMsg, /1|失败|行情/);
  const wxml = fs.readFileSync(path.join(root, 'miniprogram/pages/finance/index/index.wxml'), 'utf8');
  assert.match(wxml, /item\.hasQuote/);
  page.onHide();
});

test('finance detail ignores an older chart response and clears the old chart on failure', async () => {
  const calls = [];
  const api = {
    async getFundData() { return { items: [], failures: [] }; },
    getFundNavHistory(code, days) {
      const pending = deferred();
      calls.push({ code, days, pending });
      return pending.promise;
    }
  };
  const chart = { drawLineChart() {} };
  const page = loadPage('pages/finance/detail/detail.js', {
    modules: { '../../../utils/fund-api': api, '../../../utils/canvas-chart': chart },
    wx: {
      createSelectorQuery() {
        return { in() { return this; }, select() { return this; }, fields() { return this; }, exec(cb) { cb([null]); } };
      }
    }
  });
  page.setData({ chartDays: 7 });
  const first = page.loadChart();
  page.setData({ chartDays: 365 });
  const second = page.loadChart();
  assert.equal(calls.length, 2);
  calls[1].pending.resolve([
    { date: '2025-12-21', nav: 1.0 }, { date: '2026-12-21', nav: 1.2 }
  ]);
  await second;
  calls[0].pending.resolve([
    { date: '2026-12-14', nav: 1.0 }, { date: '2026-12-21', nav: 1.1 }
  ]);
  await first;
  assert.equal(page.data.chartDays, 365);
  assert.equal(page.data.chartData.at(-1).nav, 1.2);
  assert.equal(page.data.trendRate, 20);

  page.setData({ chartDays: 90 });
  const third = page.loadChart();
  calls[2].pending.reject(new Error('network'));
  await third;
  assert.deepEqual(Array.from(page.data.chartData), []);
  assert.equal(page.data.trendRate, '');
  assert.match(page.data.chartError, /失败|重试|网络/);
});

test('fund search ignores a late response for an older keyword', async () => {
  const calls = [];
  const api = {
    searchFund(keyword) {
      const pending = deferred();
      calls.push({ keyword, pending });
      return pending.promise;
    }
  };
  const page = loadPage('pages/finance/add/add.js', { modules: { '../../../utils/fund-api': api } });
  page.setData({ keyword: 'A' });
  const first = page.doSearch('A');
  page.setData({ keyword: 'B' });
  const second = page.doSearch('B');
  calls[1].pending.resolve([{ code: 'B1', name: 'B基金', sectors: [] }]);
  await second;
  assert.equal(page.data.searchResult[0].code, 'B1');
  calls[0].pending.resolve([{ code: 'A1', name: 'A基金', sectors: [] }]);
  await first;
  assert.equal(page.data.searchResult[0].code, 'B1');
  assert.equal(page.data.keyword, 'B');
});
