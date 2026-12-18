// miniprogram/utils/format.js
function formatDate(dateStr) {
  if (!dateStr) return '未知';
  const d = new Date(dateStr);
  if (isNaN(d.getTime())) return '未知';

  const now = new Date();
  const diff = now.getTime() - d.getTime();

  // 使用绝对值避免负数（服务器时间可能略快于本地）
  const absDiff = Math.abs(diff);

  if (absDiff < 60000) return '刚刚';
  if (absDiff < 3600000) return Math.floor(absDiff / 60000) + ' 分钟前';
  if (absDiff < 86400000) return Math.floor(absDiff / 3600000) + ' 小时前';
  if (d.getFullYear() === now.getFullYear()) {
    return (d.getMonth() + 1) + '月' + d.getDate() + '日';
  }
  return d.getFullYear() + '年' + (d.getMonth() + 1) + '月' + d.getDate() + '日';
}

function formatTime(dateStr) {
  if (!dateStr) return '';
  const d = new Date(dateStr);
  if (isNaN(d.getTime())) return '';
  return d.getHours().toString().padStart(2, '0') + ':' + d.getMinutes().toString().padStart(2, '0');
}

function truncate(str, len = 60) {
  if (!str) return '';
  return str.length > len ? str.slice(0, len) + '...' : str;
}

function generateId() {
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
}

module.exports = { formatDate, formatTime, truncate, generateId };