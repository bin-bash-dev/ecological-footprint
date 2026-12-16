/* 年度 canonical 结果的展示转换，不改变原始计算值。 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./land.js'));
  else { root.EF = root.EF || {}; root.EF.core = root.EF.core || {}; root.EF.core.scale = factory(root.EF.core.land); }
}(typeof self !== 'undefined' ? self : this, function (L) {
  'use strict';
  const factor = (period) => period === 'day' ? 1 / 365 : 1;
  const value = (x, period) => L.isNum(x) ? x * factor(period) : null;
  const side = (x, period) => x ? { gha: value(x.gha, period), total_gha: value(x.total_gha, period), per_capita: value(x.per_capita, period), per_capita_deducted: value(x.per_capita_deducted, period), gha_by_land: Object.fromEntries(L.LANDS.map((land) => [land, value(x.gha_by_land && x.gha_by_land[land], period)])), percapita_by_land: x.percapita_by_land ? Object.fromEntries(L.LANDS.map((land) => [land, value(x.percapita_by_land[land], period)])) : null } : null;
  const economicSide = (x, period) => {
    const output = L.clone(x);
    if (output && output.inputs) output.inputs = { gdp_亿元: value(output.inputs.gdp_亿元, period), ef_gha: value(output.inputs.ef_gha, period), bc_gha: value(output.inputs.bc_gha, period) };
    return output;
  };
  function present(result, period = 'year') {
    // 实测活动的期间已经固定，不能转换成年度或再次按天摊分。
    if (result.period === 'observed') return L.clone(result);
    if (period === 'observed') throw new Error('指定实测日需要独立的日期与活动记录。');
    const output = L.clone(result), p = period === 'day' ? 'day' : 'year';
    output.presentation = { period: p, days: 365, label: p === 'day' ? '年平均日（年值 ÷ 365）' : '年度', unit: p === 'day' ? 'gha/人·日' : 'gha/人·年' };
    if (result.by_land) output.display = { total_gha: value(result.total_gha, p), direct_gha: value(result.direct && result.direct.gha, p), planets: result.planets, overshoot_day_of_year: result.overshoot_day_of_year, by_land: Object.fromEntries(L.LANDS.map((land) => { const item = result.by_land[land] || {}; return [land, { direct_gha: value(item.direct_gha, p), allocation_gha: value(item.allocation_gha, p), total_gha: value(item.total_gha, p), share: item.share }]; })) };
    else if (result.ef_production) output.display = { ef_production: side(result.ef_production, p), ef_consumption: side(result.ef_consumption, p), bc: side(result.bc, p), deficit_per_capita: value(result.deficit_per_capita, p), deficit_per_capita_deducted: value(result.deficit_per_capita_deducted, p), deficit_consumption_per_capita: value(result.deficit_consumption_per_capita, p), carbon_share: result.carbon_share };
    if (result.economic) output.display = { ...output.display, economic: { ...L.clone(result.economic), production: economicSide(result.economic.production, p), consumption: economicSide(result.economic.consumption, p) } };
    return output;
  }
  return { present, valueForPeriod: value };
}));
