const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');

const root = path.resolve(__dirname, '..', '..');
const model = require(path.join(root, 'miniprogram/utils/fund-model.js'));

const holding = { code: '000001', name: '测试基金', num: 100, cost: 1 };

test('intraday valuation uses current NAV consistently for amount, cost gain and today return', () => {
  const fund = model.mergeFundData({
    fundcode: '000001', name: '测试基金', dwjz: '1.0000', gsz: '1.0500', gszzl: '5.00',
    jzrq: '2026-12-18', gztime: '2026-12-21 10:30'
  }, holding);
  assert.equal(fund.hasReplace, false);
  assert.equal(fund.hasQuote, true);
  assert.equal(fund.currentNav, 1.05);
  assert.equal(fund.amount, 105);
  assert.equal(fund.costGains, 5);
  assert.equal(fund.costGainsRate, 5);
  assert.equal(fund.gains, 5);
  assert.equal(fund.gsz, 1.05);
  assert.equal(fund.hasTodayGain, true);
});

test('after the official NAV replaces the estimate, it uses dwjz as the current NAV', () => {
  const fund = model.mergeFundData({
    fundcode: '000001', name: '测试基金', dwjz: '1.0200', gsz: '1.0500', gszzl: '2.00',
    jzrq: '2026-12-21', gztime: '2026-12-21 15:00'
  }, holding);
  assert.equal(fund.hasReplace, true);
  assert.equal(fund.currentNav, 1.02);
  assert.equal(fund.gsz, 1.02);
  assert.equal(fund.amount, 102);
  assert.equal(fund.costGains, 2);
  assert.equal(fund.gains, 2);
  assert.equal(fund.hasTodayGain, true);
});

test('missing estimates are not turned into a fake +0% gain', () => {
  const fund = model.mergeFundData({
    fundcode: '000001', name: '测试基金', dwjz: '1.0200', gsz: '--', gszzl: '--',
    jzrq: '2026-12-21', gztime: '2026-12-21 15:00'
  }, holding);
  assert.equal(fund.hasQuote, true);
  assert.equal(fund.amount, 102);
  assert.equal(fund.hasTodayGain, false);
  assert.equal(fund.gains, 0);
  assert.equal(model.mergeFundData({ fundcode: '000001', dwjz: '--', gsz: '--', gszzl: '--' }, holding).hasQuote, false);
  const unavailable = model.unavailableFundView(holding, '网络错误');
  assert.equal(unavailable.hasQuote, false);
  assert.equal(unavailable.amount, null);
  assert.equal(unavailable.quoteError, '网络错误');
});

test('summary shares one valuation basis and marks incomplete totals instead of showing a misleading number', () => {
  const fund1 = model.mergeFundData({
    fundcode: '000001', name: 'A', dwjz: '1.0000', gsz: '1.0500', gszzl: '5.00',
    jzrq: '2026-12-18', gztime: '2026-12-21 10:30'
  }, { code: '000001', num: 100, cost: 1 });
  const fund2 = model.mergeFundData({
    fundcode: '000002', name: 'B', dwjz: '2.0000', gsz: '2.0200', gszzl: '1.00',
    jzrq: '2026-12-18', gztime: '2026-12-21 10:30'
  }, { code: '000002', num: 10, cost: 2 });
  const summary = model.calcSummary([fund1, fund2], { incomplete: false });
  assert.equal(summary.totalAmount, '125.20');
  assert.equal(summary.totalGains, '5.20');
  assert.equal(summary.totalGainsRate, '4.33');
  assert.equal(summary.todayGains, '5.20');
  assert.equal(summary.todayGainsRate, '4.33');

  const partial = model.calcSummary([fund1, model.unavailableFundView(holding, 'timeout')], { incomplete: true });
  assert.equal(partial.totalAmount, '--');
  assert.equal(partial.todayGains, '--');
  assert.equal(partial.fundCount, 2);
});
