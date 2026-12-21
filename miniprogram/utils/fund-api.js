// Eastmoney/Tiantian fund API wrappers. Network failures are returned as data so the UI can show them.
const model = require('./fund-model');

const TIMEOUT_MS = 15000;

function parseJsonp(text) {
  const source = String(text || '').trim();
  const match = source.match(/^jsonpgz\(([\s\S]*)\)\s*;?\s*$/);
  if (!match) throw new Error('基金估值响应格式异常');
  return JSON.parse(match[1]);
}

function fetchSingleFund(fundCode) {
  return new Promise((resolve) => {
    try {
      wx.request({
        url: `https://fundgz.1234567.com.cn/js/${encodeURIComponent(fundCode)}.js?rt=${Date.now()}`,
        dataType: 'text',
        timeout: TIMEOUT_MS,
        success(res) {
          if (res.statusCode !== 200 || typeof res.data !== 'string') {
            resolve({ ok: false, code: fundCode, error: '基金行情返回异常' });
            return;
          }
          try {
            resolve({ ok: true, code: fundCode, data: parseJsonp(res.data) });
          } catch (err) {
            resolve({ ok: false, code: fundCode, error: err.message || '基金行情解析失败' });
          }
        },
        fail(err) {
          resolve({ ok: false, code: fundCode, error: (err && err.errMsg) || '基金行情请求失败' });
        }
      });
    } catch (err) {
      resolve({ ok: false, code: fundCode, error: err.message || '基金行情请求失败' });
    }
  });
}

async function getFundData(fundCodes) {
  const raw = Array.isArray(fundCodes) ? fundCodes : String(fundCodes || '').split(',');
  const codes = raw.map((code) => String(code).trim()).filter(Boolean);
  const results = await Promise.all(codes.map(fetchSingleFund));
  return {
    items: results.filter((result) => result.ok).map((result) => result.data),
    failures: results.filter((result) => !result.ok).map((result) => ({ code: result.code, error: result.error }))
  };
}

function searchFund(keyword) {
  return new Promise((resolve, reject) => {
    wx.request({
      url: 'https://fundsuggest.eastmoney.com/FundSearch/api/FundSearchAPI.ashx',
      timeout: TIMEOUT_MS,
      data: { m: 9, key: keyword, _: Date.now() },
      success(res) {
        if (res.statusCode !== 200 || !res.data || !Array.isArray(res.data.Datas)) {
          resolve([]);
          return;
        }
        resolve(res.data.Datas.map((item) => ({
          code: item.CODE,
          name: item.NAME,
          type: item.FundBaseInfo ? item.FundBaseInfo.FTYPE : '',
          sectors: (item.ZTJJInfo || []).map((sector) => sector.TTYPENAME).filter(Boolean)
        })));
      },
      fail(err) {
        reject(new Error((err && err.errMsg) || '搜索失败'));
      }
    });
  });
}

function getFundNavHistory(fundCode, days) {
  return new Promise((resolve, reject) => {
    wx.request({
      url: `https://fund.eastmoney.com/pingzhongdata/${encodeURIComponent(fundCode)}.js`,
      dataType: 'text',
      timeout: TIMEOUT_MS,
      success(res) {
        if (res.statusCode !== 200 || !res.data) {
          resolve([]);
          return;
        }
        try {
          const match = String(res.data).match(/Data_netWorthTrend\s*=\s*(\[.*?\]);/s);
          if (!match) { resolve([]); return; }
          const cutoff = Date.now() - days * 24 * 60 * 60 * 1000;
          resolve(JSON.parse(match[1])
            .filter((item) => item.x >= cutoff)
            .map((item) => ({ date: formatDate(item.x), nav: item.y })));
        } catch (err) {
          resolve([]);
        }
      },
      fail(err) {
        reject(new Error((err && err.errMsg) || '历史净值请求失败'));
      }
    });
  });
}

function formatDate(timestamp) {
  const date = new Date(timestamp);
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${month}-${day}`;
}

module.exports = {
  getFundData,
  searchFund,
  getFundNavHistory,
  mergeFundData: model.mergeFundData,
  parseJsonp
};
