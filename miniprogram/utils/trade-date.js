// Trading-day helpers. Holiday data is optional; a failed/slow request never blocks the UI.
const config = require('./config');

const DEFAULT_HOLIDAY_URL = 'https://x2rr.github.io/funds/holiday.json';
const HOLIDAY_KEY = 'finance_holiday_v2';
const HOLIDAY_CACHE_DAYS = 30;
const CHINA_OFFSET_MS = 8 * 60 * 60 * 1000;

let holidayData = null;

function chinaParts(date) {
  const china = new Date(date.getTime() + CHINA_OFFSET_MS);
  return {
    year: china.getUTCFullYear(),
    month: china.getUTCMonth() + 1,
    day: china.getUTCDate(),
    weekday: china.getUTCDay(),
    hours: china.getUTCHours(),
    minutes: china.getUTCMinutes(),
    dateStr: `${china.getUTCFullYear()}-${String(china.getUTCMonth() + 1).padStart(2, '0')}-${String(china.getUTCDate()).padStart(2, '0')}`
  };
}

function cacheIsValid(cached, now) {
  if (!cached || !cached.data || !cached.timestamp) return false;
  const age = now.getTime() - cached.timestamp;
  if (age < 0 || age >= HOLIDAY_CACHE_DAYS * 24 * 60 * 60 * 1000) return false;
  return Number(cached.year) === chinaParts(now).year;
}

function requestHoliday(url, timeoutMs, wxApi) {
  return new Promise((resolve, reject) => {
    let done = false;
    let timer = null;
    let task = null;
    const finish = (fn, value) => {
      if (done) return;
      done = true;
      if (timer) clearTimeout(timer);
      fn(value);
    };
    timer = setTimeout(() => {
      if (task && typeof task.abort === 'function') task.abort();
      finish(reject, new Error('节假日数据请求超时'));
    }, timeoutMs);
    try {
      task = wxApi.request({
        url,
        timeout: timeoutMs,
        success(res) {
          if (res.statusCode === 200 && res.data && typeof res.data === 'object') finish(resolve, res.data);
          else finish(reject, new Error('节假日数据请求失败'));
        },
        fail(err) { finish(reject, err || new Error('节假日数据请求失败')); }
      });
    } catch (err) {
      finish(reject, err);
    }
  });
}

async function loadHoliday(options = {}) {
  const wxApi = options.wx || wx;
  const now = options.now || new Date();
  const timeoutMs = Number(options.timeoutMs) > 0 ? Number(options.timeoutMs) : 5000;
  const url = options.url || config.holidayUrl || DEFAULT_HOLIDAY_URL;
  if (!url) return null;
  try {
    const cached = wxApi.getStorageSync(HOLIDAY_KEY);
    if (!options.force && cacheIsValid(cached, now)) {
      holidayData = cached.data;
      return holidayData;
    }
    const data = await requestHoliday(url, timeoutMs, wxApi);
    holidayData = data;
    wxApi.setStorageSync(HOLIDAY_KEY, { data, timestamp: now.getTime(), year: chinaParts(now).year });
    return holidayData;
  } catch (err) {
    console.error('加载节假日数据失败，使用降级策略:', err && err.message ? err.message : err);
    return holidayData;
  }
}

function isHoliday(dateStr) {
  if (!holidayData) return false;
  const yearData = holidayData[dateStr.slice(0, 4)];
  if (!yearData) return false;
  const days = yearData.holiday || yearData.holidays || [];
  return Array.isArray(days) && days.includes(dateStr);
}

function isTradeDay(date) {
  const target = date || new Date();
  const parts = chinaParts(target);
  if (parts.weekday === 0 || parts.weekday === 6) return false;
  if (isHoliday(parts.dateStr)) return false;
  return true;
}

function isDuringTrading(date) {
  const target = date || new Date();
  if (!isTradeDay(target)) return false;
  const parts = chinaParts(target);
  const minutes = parts.hours * 60 + parts.minutes;
  return (minutes >= 570 && minutes <= 695) || (minutes >= 780 && minutes <= 905);
}

function setHolidayDataForTests(data) {
  holidayData = data;
}

module.exports = {
  loadHoliday,
  isTradeDay,
  isDuringTrading,
  isHoliday,
  setHolidayDataForTests
};
