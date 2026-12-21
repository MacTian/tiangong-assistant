function toNumber(value) {
  if (value === null || value === undefined || value === '' || value === '--') return null;
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
}

function round2(value) {
  return Number(Math.round((value + Number.EPSILON) * 100) / 100);
}

function mergeFundData(apiItem, holding) {
  const item = apiItem || {};
  const dwjz = toNumber(item.dwjz) || 0;
  const estimate = toNumber(item.gsz) || 0;
  const estimateRate = toNumber(item.gszzl);
  const num = Number(holding.num) || 0;
  const cost = Number(holding.cost) || 0;
  const gztime = item.gztime || '';
  const jzrq = item.jzrq || '';
  const hasReplace = !!(jzrq && gztime && jzrq === gztime.slice(0, 10) && dwjz > 0);
  const currentNav = hasReplace ? dwjz : (estimate > 0 ? estimate : dwjz);
  const hasQuote = currentNav > 0;
  const amount = hasQuote ? round2(currentNav * num) : null;
  const costGains = hasQuote && cost > 0 ? round2((currentNav - cost) * num) : (hasQuote ? 0 : null);
  const costGainsRate = hasQuote && cost > 0 ? round2((currentNav - cost) / cost * 100) : null;

  let gains = hasQuote ? 0 : null;
  let hasTodayGain = false;
  if (hasQuote && !hasReplace && estimate > 0 && dwjz > 0) {
    gains = round2((estimate - dwjz) * num);
    hasTodayGain = true;
  } else if (hasQuote && hasReplace && estimateRate !== null && estimateRate !== -100) {
    const previousNav = dwjz / (1 + estimateRate / 100);
    if (previousNav > 0) {
      gains = round2((dwjz - previousNav) * num);
      hasTodayGain = true;
    }
  }

  return {
    fundcode: item.fundcode || holding.code,
    name: item.name || holding.name,
    dwjz,
    gsz: currentNav,
    gszzl: estimateRate === null ? 0 : estimateRate,
    rawGszzl: estimateRate,
    jzrq,
    gztime,
    hasReplace,
    hasQuote,
    hasTodayGain,
    currentNav,
    num,
    cost,
    amount,
    gains,
    costGains,
    costGainsRate
  };
}

function unavailableFundView(holding, error) {
  return {
    fundcode: holding.code,
    name: holding.name,
    dwjz: 0,
    gsz: 0,
    gszzl: 0,
    rawGszzl: null,
    jzrq: '',
    gztime: '',
    hasReplace: false,
    hasQuote: false,
    hasTodayGain: false,
    currentNav: 0,
    num: Number(holding.num) || 0,
    cost: Number(holding.cost) || 0,
    amount: null,
    gains: null,
    costGains: null,
    costGainsRate: null,
    sectors: holding.sectors || [],
    quoteError: error || '行情暂不可用'
  };
}

function calcSummary(list, options) {
  const items = Array.isArray(list) ? list : [];
  const valued = items.filter((item) => item && item.hasQuote);
  const empty = {
    totalAmount: '--', totalGains: '--', totalGainsRate: '--',
    todayGains: '--', todayGainsRate: '--', fundCount: items.length
  };
  if (valued.length === 0 || (options && options.incomplete)) return empty;

  let totalAmount = 0;
  let totalCost = 0;
  let totalGains = 0;
  let todayGains = 0;
  let allTodayKnown = true;
  for (const item of valued) {
    totalAmount += item.amount || 0;
    totalCost += (item.cost || 0) * (item.num || 0);
    totalGains += item.costGains || 0;
    if (item.hasTodayGain) todayGains += item.gains || 0;
    else allTodayKnown = false;
  }
  const totalGainsRate = totalCost > 0 ? round2(totalGains / totalCost * 100) : null;
  const todayBase = totalAmount - todayGains;
  const todayGainsRate = allTodayKnown && todayBase > 0 ? round2(todayGains / todayBase * 100) : null;
  return {
    totalAmount: totalAmount.toFixed(2),
    totalGains: totalGains.toFixed(2),
    totalGainsRate: totalGainsRate === null ? '--' : totalGainsRate.toFixed(2),
    todayGains: allTodayKnown ? todayGains.toFixed(2) : '--',
    todayGainsRate: todayGainsRate === null ? '--' : todayGainsRate.toFixed(2),
    fundCount: items.length
  };
}

module.exports = { toNumber, round2, mergeFundData, unavailableFundView, calcSummary };
