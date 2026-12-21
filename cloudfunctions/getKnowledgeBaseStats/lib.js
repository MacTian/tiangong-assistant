'use strict';

function parseCountFromContentRange(header) {
  if (!header) return 0;
  const match = String(header).match(/\/(\d+)\s*$/);
  const count = match ? Number(match[1]) : 0;
  return Number.isFinite(count) && count >= 0 ? count : 0;
}

module.exports = { parseCountFromContentRange };
